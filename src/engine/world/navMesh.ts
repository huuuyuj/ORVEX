import { terrainHeightAt } from '../physics/physicsWorld';
import {
  EntityData,
  NavMeshBakeData,
  NavMeshOffMeshLink,
  NavMeshPolygonRegion,
  SceneDocument,
  Vec3,
} from '../core/types';

interface GridNode {
  gx: number;
  gz: number;
  g: number;
  f: number;
  parentIdx: number;
}

function buildPolygonRegions(
  walkable: number[],
  heights: number[],
  gridWidth: number,
  gridDepth: number,
  originX: number,
  originZ: number,
  cellSize: number,
): NavMeshPolygonRegion[] {
  const visited = new Uint8Array(gridWidth * gridDepth);
  const regions: NavMeshPolygonRegion[] = [];
  let polyIdx = 1;

  for (let gz = 0; gz < gridDepth; gz++) {
    for (let gx = 0; gx < gridWidth; gx++) {
      const startIdx = gz * gridWidth + gx;
      if (walkable[startIdx] !== 1 || visited[startIdx]) continue;

      // Expand greedy maximal rectangle for convex polygon region merging
      let w = 1;
      while (gx + w < gridWidth) {
        const idx = gz * gridWidth + (gx + w);
        if (walkable[idx] !== 1 || visited[idx]) break;
        w++;
      }

      let h = 1;
      while (gz + h < gridDepth) {
        let rowOk = true;
        for (let dx = 0; dx < w; dx++) {
          const idx = (gz + h) * gridWidth + (gx + dx);
          if (walkable[idx] !== 1 || visited[idx]) {
            rowOk = false;
            break;
          }
        }
        if (!rowOk) break;
        h++;
      }

      let avgY = 0;
      for (let dz = 0; dz < h; dz++) {
        for (let dx = 0; dx < w; dx++) {
          const idx = (gz + dz) * gridWidth + (gx + dx);
          visited[idx] = 1;
          avgY += heights[idx] ?? 0;
        }
      }
      avgY /= Math.max(1, w * h);

      const minX = originX + gx * cellSize;
      const maxX = originX + (gx + w) * cellSize;
      const minZ = originZ + gz * cellSize;
      const maxZ = originZ + (gz + h) * cellSize;
      regions.push({
        id: polyIdx++,
        cx: Number(((minX + maxX) * 0.5).toFixed(3)),
        cz: Number(((minZ + maxZ) * 0.5).toFixed(3)),
        minX,
        maxX,
        minZ,
        maxZ,
        avgY: Number(avgY.toFixed(3)),
      });
    }
  }

  return regions;
}

export function bakeNavMesh(
  scene: SceneDocument,
  options?: {
    halfExtent?: number;
    cellSize?: number;
    maxSlopeDeg?: number;
    offMeshLinks?: NavMeshOffMeshLink[];
    includeDynamicObstacles?: boolean;
  },
): NavMeshBakeData {
  const cellSize = Math.max(0.4, options?.cellSize ?? 0.75);
  const halfExtent = Math.max(8, options?.halfExtent ?? 24);
  const maxSlopeDeg = Math.max(5, Math.min(75, options?.maxSlopeDeg ?? 42));
  const maxSlopeTan = Math.tan((maxSlopeDeg * Math.PI) / 180);

  const gridWidth = Math.max(8, Math.floor((halfExtent * 2) / cellSize));
  const gridDepth = gridWidth;
  const originX = -halfExtent;
  const originZ = -halfExtent;

  const total = gridWidth * gridDepth;
  const walkable = new Array<number>(total).fill(1);
  const heights = new Array<number>(total).fill(0);

  // Collect static non-trigger obstacles (excluding terrain/water)
  const obstacles: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; minY: number; maxY: number }> = [];
  for (const ent of scene.entities) {
    if (!ent.active) continue;
    if (ent.meshRenderer?.meshType === 'Terrain' || ent.meshRenderer?.meshType === 'WaterPlane') continue;
    if (!ent.collider?.enabled || ent.collider.isTrigger) continue;
    if (ent.rigidbody?.enabled && ent.rigidbody.bodyType !== 'Static') continue;

    const p = ent.transform.position;
    const s = ent.transform.scale;
    const c = ent.collider.center;
    const cx = p[0] + c[0] * s[0];
    const cy = p[1] + c[1] * s[1];
    const cz = p[2] + c[2] * s[2];
    const hx =
      ent.collider.shape === 'Box'
        ? (ent.collider.size[0] * Math.abs(s[0])) * 0.5 + 0.35
        : ent.collider.radius * Math.max(Math.abs(s[0]), Math.abs(s[2])) + 0.35;
    const hz =
      ent.collider.shape === 'Box'
        ? (ent.collider.size[2] * Math.abs(s[2])) * 0.5 + 0.35
        : ent.collider.radius * Math.max(Math.abs(s[0]), Math.abs(s[2])) + 0.35;
    const hy =
      ent.collider.shape === 'Box'
        ? (ent.collider.size[1] * Math.abs(s[1])) * 0.5
        : ent.collider.height * 0.5 * Math.abs(s[1]);

    // Ignore thin floor planes
    if (hy < 0.25 && hx > 4 && hz > 4) continue;

    obstacles.push({
      minX: cx - hx,
      maxX: cx + hx,
      minZ: cz - hz,
      maxZ: cz + hz,
      minY: cy - hy,
      maxY: cy + hy,
    });
  }

  const waterLevel = scene.environment?.water.enabled ? scene.environment.water.waterLevel : -999;

  for (let gz = 0; gz < gridDepth; gz++) {
    for (let gx = 0; gx < gridWidth; gx++) {
      const idx = gz * gridWidth + gx;
      const wx = originX + (gx + 0.5) * cellSize;
      const wz = originZ + (gz + 0.5) * cellSize;
      const h = terrainHeightAt(wx, wz, scene);
      heights[idx] = Number(h.toFixed(3));

      if (h < waterLevel - 0.15) {
        walkable[idx] = 0;
        continue;
      }

      const hx1 = terrainHeightAt(wx + cellSize * 0.5, wz, scene);
      const hx0 = terrainHeightAt(wx - cellSize * 0.5, wz, scene);
      const hz1 = terrainHeightAt(wx, wz + cellSize * 0.5, scene);
      const hz0 = terrainHeightAt(wx, wz - cellSize * 0.5, scene);
      const slopeX = Math.abs(hx1 - hx0) / cellSize;
      const slopeZ = Math.abs(hz1 - hz0) / cellSize;
      if (Math.hypot(slopeX, slopeZ) > maxSlopeTan) {
        walkable[idx] = 0;
        continue;
      }

      for (const ob of obstacles) {
        if (wx >= ob.minX && wx <= ob.maxX && wz >= ob.minZ && wz <= ob.maxZ && ob.maxY > h + 0.1) {
          walkable[idx] = 0;
          break;
        }
      }
    }
  }

  const offMeshLinks = options?.offMeshLinks
    ? options.offMeshLinks.map((l) => ({ ...l, start: [...l.start] as Vec3, end: [...l.end] as Vec3 }))
    : scene.navMesh?.offMeshLinks
    ? scene.navMesh.offMeshLinks.map((l) => ({ ...l, start: [...l.start] as Vec3, end: [...l.end] as Vec3 }))
    : [];

  let baked: NavMeshBakeData = {
    version: 2,
    cellSize,
    gridWidth,
    gridDepth,
    originX,
    originZ,
    walkable,
    heights,
    walkableCount: walkable.reduce((acc, v) => acc + (v === 1 ? 1 : 0), 0),
    offMeshLinks,
    polygons: buildPolygonRegions(walkable, heights, gridWidth, gridDepth, originX, originZ, cellSize),
    bakedAt: new Date().toISOString(),
  };

  if (options?.includeDynamicObstacles) {
    baked = applyDynamicNavObstacles(baked, scene);
  }
  return baked;
}

/**
 * Carves active Entity.navObstacle bounds dynamically into a NavMesh view
 * without losing the underlying baked geometry.
 */
export function applyDynamicNavObstacles(
  nav: NavMeshBakeData,
  scene: SceneDocument,
): NavMeshBakeData {
  const activeObstacles = scene.entities.filter(
    (e) => e.active && e.navObstacle?.enabled,
  );
  if (activeObstacles.length === 0) return nav;

  const walkable = [...nav.walkable];
  const W = nav.gridWidth;
  const D = nav.gridDepth;

  for (const ent of activeObstacles) {
    const ob = ent.navObstacle!;
    const p = ent.transform.position;
    const s = ent.transform.scale;
    const pad = 0.2;
    const hx =
      ob.shape === 'Cylinder'
        ? ob.radius * Math.max(Math.abs(s[0]), Math.abs(s[2])) + pad
        : (ob.size[0] * Math.abs(s[0])) * 0.5 + pad;
    const hz =
      ob.shape === 'Cylinder'
        ? ob.radius * Math.max(Math.abs(s[0]), Math.abs(s[2])) + pad
        : (ob.size[2] * Math.abs(s[2])) * 0.5 + pad;

    const minGx = Math.max(0, Math.floor((p[0] - hx - nav.originX) / nav.cellSize));
    const maxGx = Math.min(W - 1, Math.floor((p[0] + hx - nav.originX) / nav.cellSize));
    const minGz = Math.max(0, Math.floor((p[2] - hz - nav.originZ) / nav.cellSize));
    const maxGz = Math.min(D - 1, Math.floor((p[2] + hz - nav.originZ) / nav.cellSize));

    for (let gz = minGz; gz <= maxGz; gz++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        if (ob.shape === 'Cylinder') {
          const wx = nav.originX + (gx + 0.5) * nav.cellSize;
          const wz = nav.originZ + (gz + 0.5) * nav.cellSize;
          if (Math.hypot(wx - p[0], wz - p[2]) > hx) continue;
        }
        walkable[gz * W + gx] = 0;
      }
    }
  }

  const walkableCount = walkable.reduce((acc, v) => acc + (v === 1 ? 1 : 0), 0);
  return {
    ...nav,
    walkable,
    walkableCount,
  };
}

function worldToGrid(nav: NavMeshBakeData, wx: number, wz: number): { gx: number; gz: number } {
  const gx = Math.max(0, Math.min(nav.gridWidth - 1, Math.floor((wx - nav.originX) / nav.cellSize)));
  const gz = Math.max(0, Math.min(nav.gridDepth - 1, Math.floor((wz - nav.originZ) / nav.cellSize)));
  return { gx, gz };
}

function findNearestWalkable(nav: NavMeshBakeData, startGx: number, startGz: number): { gx: number; gz: number } | null {
  if (nav.walkable[startGz * nav.gridWidth + startGx] === 1) {
    return { gx: startGx, gz: startGz };
  }
  for (let r = 1; r <= 6; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = startGx + dx;
        const nz = startGz + dz;
        if (nx >= 0 && nx < nav.gridWidth && nz >= 0 && nz < nav.gridDepth) {
          if (nav.walkable[nz * nav.gridWidth + nx] === 1) return { gx: nx, gz: nz };
        }
      }
    }
  }
  return null;
}

export function findNavPath(
  nav: NavMeshBakeData,
  start: Vec3,
  goal: Vec3,
  sceneForDynamicObstacles?: SceneDocument,
): Vec3[] {
  const effectiveNav = sceneForDynamicObstacles
    ? applyDynamicNavObstacles(nav, sceneForDynamicObstacles)
    : nav;

  const sRaw = worldToGrid(effectiveNav, start[0], start[2]);
  const gRaw = worldToGrid(effectiveNav, goal[0], goal[2]);
  const s = findNearestWalkable(effectiveNav, sRaw.gx, sRaw.gz);
  const g = findNearestWalkable(effectiveNav, gRaw.gx, gRaw.gz);
  if (!s || !g) return [];

  const W = effectiveNav.gridWidth;
  const D = effectiveNav.gridDepth;
  const total = W * D;
  const startIdx = s.gz * W + s.gx;
  const goalIdx = g.gz * W + g.gx;
  if (startIdx === goalIdx) {
    return [[goal[0], effectiveNav.heights[goalIdx] ?? goal[1], goal[2]]];
  }

  // Build Off-Mesh Link graph edges keyed by cell index
  const offMeshPortals = new Map<
    number,
    Array<{ targetIdx: number; targetGx: number; targetGz: number; cost: number; link: NavMeshOffMeshLink; reversed: boolean }>
  >();
  if (effectiveNav.offMeshLinks && effectiveNav.offMeshLinks.length > 0) {
    for (const link of effectiveNav.offMeshLinks) {
      const aGrid = worldToGrid(effectiveNav, link.start[0], link.start[2]);
      const bGrid = worldToGrid(effectiveNav, link.end[0], link.end[2]);
      const aWalk = findNearestWalkable(effectiveNav, aGrid.gx, aGrid.gz);
      const bWalk = findNearestWalkable(effectiveNav, bGrid.gx, bGrid.gz);
      if (!aWalk || !bWalk) continue;
      const aIdx = aWalk.gz * W + aWalk.gx;
      const bIdx = bWalk.gz * W + bWalk.gx;
      const distCells = Math.max(1, Math.hypot(bWalk.gx - aWalk.gx, bWalk.gz - aWalk.gz) * Math.max(0.5, link.costMultiplier ?? 1));
      if (!offMeshPortals.has(aIdx)) offMeshPortals.set(aIdx, []);
      offMeshPortals.get(aIdx)!.push({
        targetIdx: bIdx,
        targetGx: bWalk.gx,
        targetGz: bWalk.gz,
        cost: distCells,
        link,
        reversed: false,
      });
      if (link.bidirectional !== false) {
        if (!offMeshPortals.has(bIdx)) offMeshPortals.set(bIdx, []);
        offMeshPortals.get(bIdx)!.push({
          targetIdx: aIdx,
          targetGx: aWalk.gx,
          targetGz: aWalk.gz,
          cost: distCells,
          link,
          reversed: true,
        });
      }
    }
  }

  const closed = new Uint8Array(total);
  const gScore = new Float32Array(total).fill(Infinity);
  const parent = new Int32Array(total).fill(-1);
  const viaLink = new Map<number, { link: NavMeshOffMeshLink; reversed: boolean }>();
  gScore[startIdx] = 0;

  const open: GridNode[] = [
    {
      gx: s.gx,
      gz: s.gz,
      g: 0,
      f: Math.hypot(g.gx - s.gx, g.gz - s.gz),
      parentIdx: -1,
    },
  ];

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [-1, 1, 1.414],
    [1, -1, 1.414],
    [-1, -1, 1.414],
  ];

  let found = false;
  let iterations = 0;
  const maxIter = total * 2;

  while (open.length > 0 && iterations++ < maxIter) {
    let bestPos = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestPos].f) bestPos = i;
    }
    const curr = open.splice(bestPos, 1)[0];
    const currIdx = curr.gz * W + curr.gx;
    if (currIdx === goalIdx) {
      found = true;
      break;
    }
    if (closed[currIdx]) continue;
    closed[currIdx] = 1;

    for (const [dx, dz, stepCost] of dirs) {
      const nx = curr.gx + dx;
      const nz = curr.gz + dz;
      if (nx < 0 || nx >= W || nz < 0 || nz >= D) continue;
      const nIdx = nz * W + nx;
      if (closed[nIdx] || effectiveNav.walkable[nIdx] !== 1) continue;

      if (dx !== 0 && dz !== 0) {
        if (effectiveNav.walkable[curr.gz * W + nx] !== 1 || effectiveNav.walkable[nz * W + curr.gx] !== 1) {
          continue;
        }
      }

      const tentativeG = curr.g + stepCost;
      if (tentativeG < gScore[nIdx]) {
        gScore[nIdx] = tentativeG;
        parent[nIdx] = currIdx;
        viaLink.delete(nIdx);
        const h = Math.hypot(g.gx - nx, g.gz - nz);
        open.push({ gx: nx, gz: nz, g: tentativeG, f: tentativeG + h, parentIdx: currIdx });
      }
    }

    const portals = offMeshPortals.get(currIdx);
    if (portals) {
      for (const p of portals) {
        if (closed[p.targetIdx] || effectiveNav.walkable[p.targetIdx] !== 1) continue;
        const tentativeG = curr.g + p.cost;
        if (tentativeG < gScore[p.targetIdx]) {
          gScore[p.targetIdx] = tentativeG;
          parent[p.targetIdx] = currIdx;
          viaLink.set(p.targetIdx, { link: p.link, reversed: p.reversed });
          const h = Math.hypot(g.gx - p.targetGx, g.gz - p.targetGz);
          open.push({
            gx: p.targetGx,
            gz: p.targetGz,
            g: tentativeG,
            f: tentativeG + h,
            parentIdx: currIdx,
          });
        }
      }
    }
  }

  if (!found) return [];

  const rawPath: Vec3[] = [];
  let trace = goalIdx;
  while (trace !== -1 && trace !== startIdx) {
    const gx = trace % W;
    const gz = Math.floor(trace / W);
    const wx = effectiveNav.originX + (gx + 0.5) * effectiveNav.cellSize;
    const wz = effectiveNav.originZ + (gz + 0.5) * effectiveNav.cellSize;
    const wy = effectiveNav.heights[trace] ?? 0;
    const linkInfo = viaLink.get(trace);
    if (linkInfo) {
      const a = linkInfo.reversed ? linkInfo.link.end : linkInfo.link.start;
      const b = linkInfo.reversed ? linkInfo.link.start : linkInfo.link.end;
      rawPath.push([b[0], b[1], b[2]]);
      if (linkInfo.link.kind === 'Jump') {
        rawPath.push([
          (a[0] + b[0]) * 0.5,
          Math.max(a[1], b[1]) + 1.25,
          (a[2] + b[2]) * 0.5,
        ]);
      }
      rawPath.push([a[0], a[1], a[2]]);
    } else {
      rawPath.push([wx, wy, wz]);
    }
    trace = parent[trace];
  }
  rawPath.reverse();
  if (rawPath.length > 0) {
    rawPath[rawPath.length - 1] = [goal[0], effectiveNav.heights[goalIdx] ?? goal[1], goal[2]];
  }
  return rawPath;
}

export function stepNavMeshAgents(scene: SceneDocument, dt: number): void {
  if (dt <= 0) return;
  const navWithDynamic = scene.navMesh ? applyDynamicNavObstacles(scene.navMesh, scene) : undefined;
  const activeAgents = scene.entities.filter(
    (e) => e.active && e.navMeshAgent?.enabled,
  );
  const dynamicObstacles = scene.entities.filter(
    (e) => e.active && e.navObstacle?.enabled,
  );

  for (const entity of activeAgents) {
    const agent = entity.navMeshAgent!;
    if (!agent.destination) {
      agent.remainingDistance = 0;
      continue;
    }

    if (!agent.currentPath || agent.currentPath.length === 0) {
      agent.currentPath = navWithDynamic
        ? findNavPath(navWithDynamic, entity.transform.position, agent.destination)
        : [[...agent.destination]];
      if (agent.currentPath.length === 0) {
        agent.currentPath = [[...agent.destination]];
      }
    }

    const waypoint = agent.currentPath[0];
    const dx = waypoint[0] - entity.transform.position[0];
    const dy = waypoint[1] - entity.transform.position[1];
    const dz = waypoint[2] - entity.transform.position[2];
    const dist = Math.hypot(dx, dz);

    const destDx = agent.destination[0] - entity.transform.position[0];
    const destDz = agent.destination[2] - entity.transform.position[2];
    const totalDist = Math.hypot(destDx, destDz);
    agent.remainingDistance = totalDist;

    if (totalDist <= Math.max(0.1, agent.stoppingDistance)) {
      agent.currentPath = [];
      agent.remainingDistance = 0;
      continue;
    }

    if (dist < 0.35 && Math.abs(dy) < 1.2 && agent.currentPath.length > 1) {
      agent.currentPath.shift();
      continue;
    }

    if (dist > 0.001 || Math.abs(dy) > 0.05) {
      const horizLen = Math.max(1e-4, dist);
      let desiredVx = (dx / horizLen) * Math.max(0.1, agent.speed);
      let desiredVz = (dz / horizLen) * Math.max(0.1, agent.speed);

      // RVO (Reciprocal Velocity Obstacle) Local Avoidance steering
      if (agent.avoidanceEnabled !== false) {
        const myRadius = Math.max(0.25, agent.avoidanceRadius ?? 0.6);
        const maxForce = Math.max(0.5, agent.maxAvoidanceForce ?? 4.5);
        let avoidX = 0;
        let avoidZ = 0;

        for (const other of activeAgents) {
          if (other.id === entity.id) continue;
          const ox = entity.transform.position[0] - other.transform.position[0];
          const oz = entity.transform.position[2] - other.transform.position[2];
          const sep = Math.hypot(ox, oz);
          const otherRadius = Math.max(0.25, other.navMeshAgent?.avoidanceRadius ?? 0.6);
          const combinedR = (myRadius + otherRadius) * 1.35;
          if (sep > 1e-4 && sep < combinedR) {
            const strength = ((combinedR - sep) / combinedR) * maxForce;
            avoidX += (ox / sep) * strength;
            avoidZ += (oz / sep) * strength;
          }
        }

        for (const obs of dynamicObstacles) {
          const ox = entity.transform.position[0] - obs.transform.position[0];
          const oz = entity.transform.position[2] - obs.transform.position[2];
          const sep = Math.hypot(ox, oz);
          const obsR =
            obs.navObstacle!.shape === 'Cylinder'
              ? obs.navObstacle!.radius
              : Math.max(obs.navObstacle!.size[0], obs.navObstacle!.size[2]) * 0.5;
          const combinedR = myRadius + obsR + 0.3;
          if (sep > 1e-4 && sep < combinedR) {
            const strength = ((combinedR - sep) / combinedR) * maxForce * 1.4;
            avoidX += (ox / sep) * strength;
            avoidZ += (oz / sep) * strength;
          }
        }

        desiredVx += avoidX;
        desiredVz += avoidZ;
      }

      const speedMag = Math.hypot(desiredVx, desiredVz);
      const clampedSpeed = Math.min(Math.max(0.1, agent.speed) * 1.25, speedMag);
      const scale = speedMag > 1e-4 ? clampedSpeed / speedMag : 0;
      const moveVx = desiredVx * scale;
      const moveVz = desiredVz * scale;

      entity.transform.position[0] += moveVx * dt;
      entity.transform.position[2] += moveVz * dt;

      const groundY = terrainHeightAt(entity.transform.position[0], entity.transform.position[2], scene);
      const halfH = entity.collider ? entity.collider.height * 0.5 : 0;
      const targetY = Math.max(groundY + halfH * 0.5, waypoint[1] > groundY + 0.25 ? waypoint[1] : groundY + halfH * 0.5);
      entity.transform.position[1] += (targetY - entity.transform.position[1]) * Math.min(1, dt * 8);

      if (speedMag > 1e-3) {
        const targetYawDeg = (Math.atan2(moveVx, moveVz) * 180) / Math.PI;
        const currYaw = entity.transform.rotation[1];
        let diff = ((targetYawDeg - currYaw + 540) % 360) - 180;
        const maxTurn = Math.max(30, agent.angularSpeed) * dt;
        if (Math.abs(diff) > maxTurn) diff = Math.sign(diff) * maxTurn;
        entity.transform.rotation[1] = currYaw + diff;
      }
    }
  }
}

export function setNavMeshAgentDestination(entity: EntityData, scene: SceneDocument, dest: Vec3): void {
  if (!entity.navMeshAgent) return;
  entity.navMeshAgent.destination = [...dest];
  entity.navMeshAgent.currentPath = scene.navMesh
    ? findNavPath(scene.navMesh, entity.transform.position, dest, scene)
    : [[...dest]];
}

