import { terrainHeightAt } from './physicsWorld';
import { EntityData, NavMeshBakeData, SceneDocument, Vec3 } from './types';

interface GridNode {
  gx: number;
  gz: number;
  g: number;
  f: number;
  parentIdx: number;
}

export function bakeNavMesh(
  scene: SceneDocument,
  options?: {
    halfExtent?: number;
    cellSize?: number;
    maxSlopeDeg?: number;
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

  const walkableCount = walkable.reduce((acc, v) => acc + (v === 1 ? 1 : 0), 0);
  return {
    version: 1,
    cellSize,
    gridWidth,
    gridDepth,
    originX,
    originZ,
    walkable,
    heights,
    walkableCount,
    bakedAt: new Date().toISOString(),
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

export function findNavPath(nav: NavMeshBakeData, start: Vec3, goal: Vec3): Vec3[] {
  const sRaw = worldToGrid(nav, start[0], start[2]);
  const gRaw = worldToGrid(nav, goal[0], goal[2]);
  const s = findNearestWalkable(nav, sRaw.gx, sRaw.gz);
  const g = findNearestWalkable(nav, gRaw.gx, gRaw.gz);
  if (!s || !g) return [];

  const W = nav.gridWidth;
  const D = nav.gridDepth;
  const total = W * D;
  const startIdx = s.gz * W + s.gx;
  const goalIdx = g.gz * W + g.gx;
  if (startIdx === goalIdx) {
    return [[goal[0], nav.heights[goalIdx] ?? goal[1], goal[2]]];
  }

  const closed = new Uint8Array(total);
  const gScore = new Float32Array(total).fill(Infinity);
  const parent = new Int32Array(total).fill(-1);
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
      if (closed[nIdx] || nav.walkable[nIdx] !== 1) continue;

      if (dx !== 0 && dz !== 0) {
        if (nav.walkable[curr.gz * W + nx] !== 1 || nav.walkable[nz * W + curr.gx] !== 1) {
          continue;
        }
      }

      const tentativeG = curr.g + stepCost;
      if (tentativeG < gScore[nIdx]) {
        gScore[nIdx] = tentativeG;
        parent[nIdx] = currIdx;
        const h = Math.hypot(g.gx - nx, g.gz - nz);
        open.push({ gx: nx, gz: nz, g: tentativeG, f: tentativeG + h, parentIdx: currIdx });
      }
    }
  }

  if (!found) return [];

  const rawPath: Vec3[] = [];
  let trace = goalIdx;
  while (trace !== -1 && trace !== startIdx) {
    const gx = trace % W;
    const gz = Math.floor(trace / W);
    const wx = nav.originX + (gx + 0.5) * nav.cellSize;
    const wz = nav.originZ + (gz + 0.5) * nav.cellSize;
    const wy = nav.heights[trace] ?? 0;
    rawPath.push([wx, wy, wz]);
    trace = parent[trace];
  }
  rawPath.reverse();
  if (rawPath.length > 0) {
    rawPath[rawPath.length - 1] = [goal[0], nav.heights[goalIdx] ?? goal[1], goal[2]];
  }
  return rawPath;
}

export function stepNavMeshAgents(scene: SceneDocument, dt: number): void {
  if (dt <= 0) return;
  const nav = scene.navMesh;

  for (const entity of scene.entities) {
    if (!entity.active || !entity.navMeshAgent?.enabled) continue;
    const agent = entity.navMeshAgent;
    if (!agent.destination) {
      agent.remainingDistance = 0;
      continue;
    }

    if (!agent.currentPath || agent.currentPath.length === 0) {
      agent.currentPath = nav
        ? findNavPath(nav, entity.transform.position, agent.destination)
        : [[...agent.destination]];
      if (agent.currentPath.length === 0) {
        agent.currentPath = [[...agent.destination]];
      }
    }

    const waypoint = agent.currentPath[0];
    const dx = waypoint[0] - entity.transform.position[0];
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

    if (dist < 0.35 && agent.currentPath.length > 1) {
      agent.currentPath.shift();
      continue;
    }

    if (dist > 0.001) {
      const dirX = dx / dist;
      const dirZ = dz / dist;
      const step = Math.min(dist, Math.max(0.1, agent.speed) * dt);
      entity.transform.position[0] += dirX * step;
      entity.transform.position[2] += dirZ * step;
      const groundY = terrainHeightAt(entity.transform.position[0], entity.transform.position[2], scene);
      const halfH = entity.collider ? entity.collider.height * 0.5 : 0;
      entity.transform.position[1] = groundY + halfH * 0.5;

      const targetYawDeg = (Math.atan2(dirX, dirZ) * 180) / Math.PI;
      let currYaw = entity.transform.rotation[1];
      let diff = ((targetYawDeg - currYaw + 540) % 360) - 180;
      const maxTurn = Math.max(30, agent.angularSpeed) * dt;
      if (Math.abs(diff) > maxTurn) diff = Math.sign(diff) * maxTurn;
      entity.transform.rotation[1] = currYaw + diff;
    }
  }
}

export function setNavMeshAgentDestination(entity: EntityData, scene: SceneDocument, dest: Vec3): void {
  if (!entity.navMeshAgent) return;
  entity.navMeshAgent.destination = [...dest];
  entity.navMeshAgent.currentPath = scene.navMesh
    ? findNavPath(scene.navMesh, entity.transform.position, dest)
    : [[...dest]];
}
