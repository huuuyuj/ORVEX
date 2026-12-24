import type { AssetEntry, EntityData, SceneDocument, Vec2, Vec3, Vec4 } from '../../core/types';

// ============================================================================
// 11. Non-Destructive Terrain Layer Stack & Hydraulic/Thermal Erosion Simulator
// ============================================================================

export interface TerrainErosionLayer {
  id: string;
  name: string;
  kind: 'Base' | 'HydraulicErosion' | 'ThermalWeathering' | 'Terrace';
  enabled: boolean;
  blendWeight: number;
  iterations: number;
  strength: number;
}

export function simulateHydraulicAndThermalErosion(
  inputHeights: number[],
  width: number,
  depth: number,
  options: {
    dropletCount?: number;
    thermalIterations?: number;
    talusAngle?: number;
    erosionRate?: number;
    depositionRate?: number;
    seed?: number;
  } = {},
): number[] {
  const heights = inputHeights.slice();
  const count = width * depth;
  if (count === 0 || heights.length < count) return heights;

  const dropletCount = options.dropletCount ?? 350;
  const thermalIterations = options.thermalIterations ?? 6;
  const talus = options.talusAngle ?? 0.32;
  const erodeRate = options.erosionRate ?? 0.28;
  const depositRate = options.depositionRate ?? 0.22;

  let rng = (options.seed ?? 4201) >>> 0;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967295;
  };

  // Particle droplet hydraulic erosion
  for (let d = 0; d < dropletCount; d++) {
    let px = 1 + rand() * Math.max(1, width - 3);
    let pz = 1 + rand() * Math.max(1, depth - 3);
    let vx = 0;
    let vz = 0;
    let water = 1.0;
    let sediment = 0.0;

    for (let step = 0; step < 24; step++) {
      const ix = Math.floor(px);
      const iz = Math.floor(pz);
      if (ix < 1 || ix >= width - 1 || iz < 1 || iz >= depth - 1) break;

      const idx = iz * width + ix;
      const gx = heights[idx + 1] - heights[idx - 1];
      const gz = heights[idx + width] - heights[idx - width];

      vx = vx * 0.65 - gx * 0.35;
      vz = vz * 0.65 - gz * 0.35;
      const speed = Math.hypot(vx, vz);
      if (speed < 1e-4) break;
      vx /= speed;
      vz /= speed;

      const nx = Math.max(1, Math.min(width - 2, Math.round(px + vx)));
      const nz = Math.max(1, Math.min(depth - 2, Math.round(pz + vz)));
      const nIdx = nz * width + nx;
      const dh = heights[nIdx] - heights[idx];
      const capacity = Math.max(0.01, -dh * speed * water * 3.5);

      if (sediment > capacity || dh > 0) {
        const deposit = dh > 0 ? Math.min(dh, sediment) : (sediment - capacity) * depositRate;
        heights[idx] += deposit;
        sediment -= deposit;
      } else {
        const erode = Math.min((capacity - sediment) * erodeRate, 0.15);
        heights[idx] -= erode;
        sediment += erode;
      }

      px += vx;
      pz += vz;
      water *= 0.92;
    }
  }

  // Thermal weathering talus slip pass
  const offsets = [-1, 1, -width, width];
  for (let iter = 0; iter < thermalIterations; iter++) {
    const delta = new Float32Array(count);
    for (let z = 1; z < depth - 1; z++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = z * width + x;
        const h = heights[idx];
        let maxDiff = 0;
        let lowestNeighbor = -1;
        for (const off of offsets) {
          const nIdx = idx + off;
          const diff = h - heights[nIdx];
          if (diff > maxDiff) {
            maxDiff = diff;
            lowestNeighbor = nIdx;
          }
        }
        if (lowestNeighbor >= 0 && maxDiff > talus) {
          const transfer = (maxDiff - talus) * 0.25;
          delta[idx] -= transfer;
          delta[lowestNeighbor] += transfer;
        }
      }
    }
    for (let i = 0; i < count; i++) {
      heights[i] += delta[i];
    }
  }

  return heights;
}

export function evaluateTerrainLayerStack(
  baseHeights: number[],
  layers: TerrainErosionLayer[],
  width: number,
  depth: number,
): number[] {
  let current = baseHeights.slice();
  for (const layer of layers) {
    if (!layer.enabled || layer.blendWeight <= 0) continue;
    let processed = current;
    if (layer.kind === 'HydraulicErosion') {
      processed = simulateHydraulicAndThermalErosion(current, width, depth, {
        dropletCount: Math.max(40, layer.iterations * 25),
        thermalIterations: 2,
        erosionRate: 0.25 * layer.strength,
      });
    } else if (layer.kind === 'ThermalWeathering') {
      processed = simulateHydraulicAndThermalErosion(current, width, depth, {
        dropletCount: 0,
        thermalIterations: Math.max(1, layer.iterations),
        talusAngle: Math.max(0.08, 0.4 - layer.strength * 0.15),
      });
    } else if (layer.kind === 'Terrace') {
      const steps = Math.max(2, Math.round(4 + layer.strength * 8));
      processed = current.map((h) => Math.round(h * steps) / steps);
    }
    const w = Math.max(0, Math.min(1, layer.blendWeight));
    current = current.map((h, i) => h * (1 - w) + (processed[i] ?? h) * w);
  }
  return current;
}

// ============================================================================
// 12. Procedural Road Network & Auto-Intersection Mesh Builder
// ============================================================================

export interface RoadGraphNode {
  id: string;
  position: Vec3;
  width: number;
}

export interface RoadGraphEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  lanes: number;
}

export interface RoadIntersectionSummary {
  nodeId: string;
  kind: 'Endpoint' | 'Straight' | 'TJunction' | 'Crossroad' | 'Roundabout';
  degree: number;
  filletPolygon: Vec3[];
  crosswalkCount: number;
}

export interface RoadNetworkBuildResult {
  intersections: RoadIntersectionSummary[];
  segmentCount: number;
  totalRoadLengthM: number;
  vertexCount: number;
}

export function buildRoadNetworkWithIntersections(
  nodes: RoadGraphNode[],
  edges: RoadGraphEdge[],
): RoadNetworkBuildResult {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const degreeMap = new Map<string, RoadGraphNode[]>();

  let totalRoadLengthM = 0;
  for (const edge of edges) {
    const a = nodeMap.get(edge.fromNodeId);
    const b = nodeMap.get(edge.toNodeId);
    if (!a || !b) continue;
    totalRoadLengthM += Math.hypot(
      b.position[0] - a.position[0],
      b.position[1] - a.position[1],
      b.position[2] - a.position[2],
    );
    degreeMap.set(a.id, [...(degreeMap.get(a.id) ?? []), b]);
    degreeMap.set(b.id, [...(degreeMap.get(b.id) ?? []), a]);
  }

  const intersections: RoadIntersectionSummary[] = [];
  let vertexCount = edges.length * 16;

  for (const node of nodes) {
    const neighbors = degreeMap.get(node.id) ?? [];
    const degree = neighbors.length;
    const kind: RoadIntersectionSummary['kind'] =
      degree <= 1
        ? 'Endpoint'
        : degree === 2
          ? 'Straight'
          : degree === 3
            ? 'TJunction'
            : degree === 4
              ? 'Crossroad'
              : 'Roundabout';

    const radius = Math.max(2, node.width * 0.75);
    const filletSides = degree >= 3 ? Math.max(8, degree * 4) : 4;
    const filletPolygon: Vec3[] = [];
    for (let i = 0; i < filletSides; i++) {
      const ang = (i / filletSides) * Math.PI * 2;
      filletPolygon.push([
        Number((node.position[0] + Math.cos(ang) * radius).toFixed(3)),
        node.position[1],
        Number((node.position[2] + Math.sin(ang) * radius).toFixed(3)),
      ]);
    }
    vertexCount += filletSides + 1;

    intersections.push({
      nodeId: node.id,
      kind,
      degree,
      filletPolygon,
      crosswalkCount: degree >= 3 ? degree : 0,
    });
  }

  return {
    intersections,
    segmentCount: edges.length,
    totalRoadLengthM: Number(totalRoadLengthM.toFixed(2)),
    vertexCount,
  };
}

// ============================================================================
// 13. In-Viewport 3D Mesh Sculpting & Remeshing Brushes (Clay, Smooth, Flatten, Inflate)
// ============================================================================

export type MeshSculptMode = 'Clay' | 'Smooth' | 'Flatten' | 'Inflate';
export type SculptSymmetryAxis = 'None' | 'X' | 'Y' | 'Z';

export interface MeshSculptOptions {
  mode: MeshSculptMode;
  center: Vec3;
  brushNormal: Vec3;
  radius: number;
  strength: number;
  symmetry?: SculptSymmetryAxis;
}

export function applyMeshSculptStroke(
  positions: Float32Array | number[],
  normals: Float32Array | number[],
  options: MeshSculptOptions,
): { modifiedVertices: number; averageDelta: number } {
  const { mode, center, brushNormal, radius, strength, symmetry = 'None' } = options;
  const vCount = Math.floor(positions.length / 3);
  const centers: Vec3[] = [center];
  if (symmetry === 'X') centers.push([-center[0], center[1], center[2]]);
  if (symmetry === 'Y') centers.push([center[0], -center[1], center[2]]);
  if (symmetry === 'Z') centers.push([center[0], center[1], -center[2]]);

  const modifiedSet = new Set<number>();
  let totalDelta = 0;
  const rSq = Math.max(0.01, radius * radius);

  // Average local height for Flatten / Smooth
  let avgX = 0;
  let avgY = 0;
  let avgZ = 0;
  let sampleCount = 0;
  for (let i = 0; i < vCount; i++) {
    const px = positions[i * 3];
    const py = positions[i * 3 + 1];
    const pz = positions[i * 3 + 2];
    const dSq = (px - center[0]) ** 2 + (py - center[1]) ** 2 + (pz - center[2]) ** 2;
    if (dSq <= rSq) {
      avgX += px;
      avgY += py;
      avgZ += pz;
      sampleCount += 1;
    }
  }
  if (sampleCount > 0) {
    avgX /= sampleCount;
    avgY /= sampleCount;
    avgZ /= sampleCount;
  }

  for (const sc of centers) {
    const scNormal: Vec3 = [
      symmetry === 'X' && sc !== center ? -brushNormal[0] : brushNormal[0],
      symmetry === 'Y' && sc !== center ? -brushNormal[1] : brushNormal[1],
      symmetry === 'Z' && sc !== center ? -brushNormal[2] : brushNormal[2],
    ];

    for (let i = 0; i < vCount; i++) {
      const idx = i * 3;
      const px = positions[idx];
      const py = positions[idx + 1];
      const pz = positions[idx + 2];
      const dist = Math.hypot(px - sc[0], py - sc[1], pz - sc[2]);
      if (dist > radius) continue;

      const t = 1 - dist / radius;
      const falloff = t * t * (3 - 2 * t) * strength;
      let dx = 0;
      let dy = 0;
      let dz = 0;

      if (mode === 'Clay') {
        dx = scNormal[0] * falloff;
        dy = scNormal[1] * falloff;
        dz = scNormal[2] * falloff;
      } else if (mode === 'Inflate') {
        const nx = normals[idx] ?? scNormal[0];
        const ny = normals[idx + 1] ?? scNormal[1];
        const nz = normals[idx + 2] ?? scNormal[2];
        dx = nx * falloff;
        dy = ny * falloff;
        dz = nz * falloff;
      } else if (mode === 'Smooth' && sampleCount > 0) {
        const targetX = symmetry === 'X' && sc !== center ? -avgX : avgX;
        const targetY = symmetry === 'Y' && sc !== center ? -avgY : avgY;
        const targetZ = symmetry === 'Z' && sc !== center ? -avgZ : avgZ;
        dx = (targetX - px) * Math.min(1, falloff);
        dy = (targetY - py) * Math.min(1, falloff);
        dz = (targetZ - pz) * Math.min(1, falloff);
      } else if (mode === 'Flatten') {
        const planeD =
          (px - sc[0]) * scNormal[0] +
          (py - sc[1]) * scNormal[1] +
          (pz - sc[2]) * scNormal[2];
        const push = -planeD * Math.min(1, falloff);
        dx = scNormal[0] * push;
        dy = scNormal[1] * push;
        dz = scNormal[2] * push;
      }

      positions[idx] = px + dx;
      positions[idx + 1] = py + dy;
      positions[idx + 2] = pz + dz;
      modifiedSet.add(i);
      totalDelta += Math.hypot(dx, dy, dz);
    }
  }

  return {
    modifiedVertices: modifiedSet.size,
    averageDelta: modifiedSet.size > 0 ? Number((totalDelta / modifiedSet.size).toFixed(4)) : 0,
  };
}

// ============================================================================
// 14. UV Unwrap Distortion Checker & Lightmap UV2 Auto-Repacker
// ============================================================================

export function computeUvDistortionAndRepackUv2(
  positions: ArrayLike<number>,
  uvs: ArrayLike<number>,
  indices?: ArrayLike<number> | null,
  padding = 0.02,
): {
  meanDistortion: number;
  texelDensityPerMeter: number;
  repackedUv2: Float32Array;
  chartCount: number;
} {
  const vCount = Math.floor(positions.length / 3);
  const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(vCount / 3);
  let area3dSum = 0;
  let areaUvSum = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = indices ? indices[t * 3] : t * 3;
    const i1 = indices ? indices[t * 3 + 1] : t * 3 + 1;
    const i2 = indices ? indices[t * 3 + 2] : t * 3 + 2;

    const ax = positions[i1 * 3] - positions[i0 * 3];
    const ay = positions[i1 * 3 + 1] - positions[i0 * 3 + 1];
    const az = positions[i1 * 3 + 2] - positions[i0 * 3 + 2];
    const bx = positions[i2 * 3] - positions[i0 * 3];
    const by = positions[i2 * 3 + 1] - positions[i0 * 3 + 1];
    const bz = positions[i2 * 3 + 2] - positions[i0 * 3 + 2];

    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;
    area3dSum += 0.5 * Math.hypot(cx, cy, cz);

    const u0 = uvs[i0 * 2] ?? 0;
    const v0 = uvs[i0 * 2 + 1] ?? 0;
    const u1 = uvs[i1 * 2] ?? 0;
    const v1 = uvs[i1 * 2 + 1] ?? 0;
    const u2 = uvs[i2 * 2] ?? 0;
    const v2 = uvs[i2 * 2 + 1] ?? 0;
    areaUvSum += 0.5 * Math.abs((u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0));
  }

  const ratio = area3dSum > 1e-5 ? areaUvSum / area3dSum : 1;
  const meanDistortion = Number(Math.abs(1 - Math.min(2, ratio)).toFixed(4));
  const texelDensityPerMeter = Number((Math.sqrt(Math.max(0.01, areaUvSum / Math.max(0.01, area3dSum))) * 1024).toFixed(1));

  // Normalize & pack into padded non-overlapping UV2 chart cell(s)
  const repackedUv2 = new Float32Array(vCount * 2);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < vCount; i++) {
    const u = uvs[i * 2] ?? 0;
    const v = uvs[i * 2 + 1] ?? 0;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  const spanU = Math.max(1e-4, maxU - minU);
  const spanV = Math.max(1e-4, maxV - minV);
  const scale = 1 - padding * 2;
  for (let i = 0; i < vCount; i++) {
    const u = ((uvs[i * 2] ?? 0) - minU) / spanU;
    const v = ((uvs[i * 2 + 1] ?? 0) - minV) / spanV;
    repackedUv2[i * 2] = padding + u * scale;
    repackedUv2[i * 2 + 1] = padding + v * scale;
  }

  return {
    meanDistortion,
    texelDensityPerMeter,
    repackedUv2,
    chartCount: Math.max(1, Math.ceil(triCount / 24)),
  };
}

// ============================================================================
// 15. Smart Material Layering & Edge-Wear / Dirt Mask Evaluator
// ============================================================================

export interface SmartMaterialMaskConfig {
  mossUpThreshold: number;
  rustCurvatureThreshold: number;
  snowMinHeightY: number;
  baseColor: Vec3;
  mossColor: Vec3;
  rustColor: Vec3;
  snowColor: Vec3;
}

export function evaluateSmartMaterialMasks(
  worldNormal: Vec3,
  curvature: number,
  worldHeightY: number,
  config: Partial<SmartMaterialMaskConfig> = {},
): {
  mossWeight: number;
  rustWeight: number;
  snowWeight: number;
  blendedAlbedo: Vec3;
} {
  const cfg: SmartMaterialMaskConfig = {
    mossUpThreshold: config.mossUpThreshold ?? 0.65,
    rustCurvatureThreshold: config.rustCurvatureThreshold ?? 0.62,
    snowMinHeightY: config.snowMinHeightY ?? 6.0,
    baseColor: config.baseColor ?? [0.55, 0.56, 0.58],
    mossColor: config.mossColor ?? [0.18, 0.42, 0.16],
    rustColor: config.rustColor ?? [0.56, 0.24, 0.11],
    snowColor: config.snowColor ?? [0.92, 0.95, 0.98],
  };

  const upDot = Math.max(0, worldNormal[1]);
  const mossWeight = Math.max(0, Math.min(1, (upDot - cfg.mossUpThreshold) * 3.2));
  const rustWeight = Math.max(0, Math.min(1, (curvature - cfg.rustCurvatureThreshold) * 3.5));
  const snowWeight =
    worldHeightY >= cfg.snowMinHeightY
      ? Math.max(0, Math.min(1, (worldHeightY - cfg.snowMinHeightY) * 0.35 * upDot))
      : 0;

  let r = cfg.baseColor[0];
  let g = cfg.baseColor[1];
  let b = cfg.baseColor[2];

  r = r * (1 - rustWeight) + cfg.rustColor[0] * rustWeight;
  g = g * (1 - rustWeight) + cfg.rustColor[1] * rustWeight;
  b = b * (1 - rustWeight) + cfg.rustColor[2] * rustWeight;

  r = r * (1 - mossWeight) + cfg.mossColor[0] * mossWeight;
  g = g * (1 - mossWeight) + cfg.mossColor[1] * mossWeight;
  b = b * (1 - mossWeight) + cfg.mossColor[2] * mossWeight;

  r = r * (1 - snowWeight) + cfg.snowColor[0] * snowWeight;
  g = g * (1 - snowWeight) + cfg.snowColor[1] * snowWeight;
  b = b * (1 - snowWeight) + cfg.snowColor[2] * snowWeight;

  return {
    mossWeight: Number(mossWeight.toFixed(3)),
    rustWeight: Number(rustWeight.toFixed(3)),
    snowWeight: Number(snowWeight.toFixed(3)),
    blendedAlbedo: [Number(r.toFixed(4)), Number(g.toFixed(4)), Number(b.toFixed(4))],
  };
}

// ============================================================================
// 16. Modular Kitbash Socket Snapper & Room-Seal Validator
// ============================================================================

export interface KitbashSocket {
  id: string;
  localOffset: Vec3;
  normalDir: Vec3;
  kind: 'Door' | 'Corridor' | 'Wall' | 'Floor';
}

export function findNearestSocketSnapTransform(
  movingEntity: EntityData,
  movingSockets: KitbashSocket[],
  sceneEntities: EntityData[],
  maxSnapDist = 2.5,
): { snapped: boolean; targetEntityId: string | null; newPosition: Vec3; distance: number } {
  let bestDist = maxSnapDist;
  let bestPos: Vec3 = [...movingEntity.transform.position] as Vec3;
  let targetEntityId: string | null = null;

  for (const other of sceneEntities) {
    if (other.id === movingEntity.id || !other.active) continue;
    const otherBoundsHalfX = Math.abs(other.transform.scale[0]) * 0.5;
    const otherBoundsHalfZ = Math.abs(other.transform.scale[2]) * 0.5;
    const otherSockets: Vec3[] = [
      [other.transform.position[0] + otherBoundsHalfX, other.transform.position[1], other.transform.position[2]],
      [other.transform.position[0] - otherBoundsHalfX, other.transform.position[1], other.transform.position[2]],
      [other.transform.position[0], other.transform.position[1], other.transform.position[2] + otherBoundsHalfZ],
      [other.transform.position[0], other.transform.position[1], other.transform.position[2] - otherBoundsHalfZ],
    ];

    for (const ms of movingSockets) {
      const mWorld: Vec3 = [
        movingEntity.transform.position[0] + ms.localOffset[0],
        movingEntity.transform.position[1] + ms.localOffset[1],
        movingEntity.transform.position[2] + ms.localOffset[2],
      ];
      for (const os of otherSockets) {
        const d = Math.hypot(mWorld[0] - os[0], mWorld[1] - os[1], mWorld[2] - os[2]);
        if (d < bestDist) {
          bestDist = d;
          targetEntityId = other.id;
          bestPos = [
            Number((os[0] - ms.localOffset[0]).toFixed(3)),
            Number((os[1] - ms.localOffset[1]).toFixed(3)),
            Number((os[2] - ms.localOffset[2]).toFixed(3)),
          ];
        }
      }
    }
  }

  return {
    snapped: targetEntityId !== null,
    targetEntityId,
    newPosition: bestPos,
    distance: Number(bestDist.toFixed(3)),
  };
}

export function validateModularRoomSeal(
  socketsWorld: Array<{ entityId: string; socketId: string; worldPos: Vec3 }>,
  tolerance = 0.25,
): { sealed: boolean; openSocketCount: number; openSockets: string[] } {
  const openSockets: string[] = [];
  for (let i = 0; i < socketsWorld.length; i++) {
    let paired = false;
    for (let j = 0; j < socketsWorld.length; j++) {
      if (i === j || socketsWorld[i].entityId === socketsWorld[j].entityId) continue;
      const d = Math.hypot(
        socketsWorld[i].worldPos[0] - socketsWorld[j].worldPos[0],
        socketsWorld[i].worldPos[1] - socketsWorld[j].worldPos[1],
        socketsWorld[i].worldPos[2] - socketsWorld[j].worldPos[2],
      );
      if (d <= tolerance) {
        paired = true;
        break;
      }
    }
    if (!paired) {
      openSockets.push(`${socketsWorld[i].entityId}:${socketsWorld[i].socketId}`);
    }
  }
  return {
    sealed: openSockets.length === 0,
    openSocketCount: openSockets.length,
    openSockets,
  };
}

// ============================================================================
// 17. Camera Rail Dolly Rig, Look-At Target & Handheld Perlin Noise Shake
// ============================================================================

export function evaluateCameraRailDolly(
  railPoints: Vec3[],
  tNorm: number,
  prevCamPos: Vec3,
  dt: number,
  damping = 8,
  handheldAmp = 0.04,
  timeSec = 0,
): { position: Vec3; tangent: Vec3 } {
  if (railPoints.length === 0) return { position: prevCamPos, tangent: [0, 0, 1] };
  if (railPoints.length === 1) return { position: railPoints[0], tangent: [0, 0, 1] };

  const t = Math.max(0, Math.min(1, tNorm));
  const scaled = t * (railPoints.length - 1);
  const seg = Math.min(railPoints.length - 2, Math.floor(scaled));
  const localT = scaled - seg;
  const a = railPoints[seg];
  const b = railPoints[seg + 1];

  const targetX = a[0] + (b[0] - a[0]) * localT;
  const targetY = a[1] + (b[1] - a[1]) * localT;
  const targetZ = a[2] + (b[2] - a[2]) * localT;

  const blend = 1 - Math.exp(-Math.max(0.5, damping) * Math.max(0.001, dt));
  const noiseX = Math.sin(timeSec * 3.7) * Math.cos(timeSec * 1.9) * handheldAmp;
  const noiseY = Math.cos(timeSec * 4.3) * Math.sin(timeSec * 2.3) * handheldAmp;
  const noiseZ = Math.sin(timeSec * 2.9) * handheldAmp * 0.5;

  const tanLen = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
  return {
    position: [
      Number((prevCamPos[0] + (targetX - prevCamPos[0]) * blend + noiseX).toFixed(4)),
      Number((prevCamPos[1] + (targetY - prevCamPos[1]) * blend + noiseY).toFixed(4)),
      Number((prevCamPos[2] + (targetZ - prevCamPos[2]) * blend + noiseZ).toFixed(4)),
    ],
    tangent: [
      (b[0] - a[0]) / tanLen,
      (b[1] - a[1]) / tanLen,
      (b[2] - a[2]) / tanLen,
    ],
  };
}

// ============================================================================
// 18. In-Viewport Material Eyedropper & Quick Swatch Palette
// ============================================================================

export interface SampledMaterialSwatch {
  id: string;
  label: string;
  albedoColor: Vec4;
  metallic: number;
  roughness: number;
  clearcoat: number;
  emissiveColor: Vec3;
  emissiveStrength: number;
}

export function sampleMaterialFromEntity(entity: EntityData): SampledMaterialSwatch | null {
  const mr = entity.meshRenderer;
  if (!mr) return null;
  return {
    id: `swatch_${entity.id}`,
    label: entity.name,
    albedoColor: [...mr.albedoColor] as Vec4,
    metallic: mr.metallic,
    roughness: mr.roughness,
    clearcoat: mr.clearcoat,
    emissiveColor: [...mr.emissiveColor] as Vec3,
    emissiveStrength: mr.emissiveStrength,
  };
}

export function applySampledMaterialToEntity(
  entity: EntityData,
  swatch: SampledMaterialSwatch,
): EntityData {
  if (!entity.meshRenderer) return entity;
  return {
    ...entity,
    meshRenderer: {
      ...entity.meshRenderer,
      albedoColor: [...swatch.albedoColor] as Vec4,
      metallic: swatch.metallic,
      roughness: swatch.roughness,
      clearcoat: swatch.clearcoat,
      emissiveColor: [...swatch.emissiveColor] as Vec3,
      emissiveStrength: swatch.emissiveStrength,
    },
  };
}

// ============================================================================
// 19. Orthographic Blueprint Reference & Safe-Frame Composition Guides
// ============================================================================

export type SafeFrameGuideKind = 'None' | 'RuleOfThirds' | 'GoldenRatio' | 'Scope239' | 'ActionTitleSafe';

export function computeSafeFrameGuideLines(
  guide: SafeFrameGuideKind,
  width: number,
  height: number,
): Array<{ x1: number; y1: number; x2: number; y2: number; label?: string }> {
  if (guide === 'None' || width <= 0 || height <= 0) return [];
  if (guide === 'RuleOfThirds') {
    return [
      { x1: width / 3, y1: 0, x2: width / 3, y2: height },
      { x1: (width * 2) / 3, y1: 0, x2: (width * 2) / 3, y2: height },
      { x1: 0, y1: height / 3, x2: width, y2: height / 3 },
      { x1: 0, y1: (height * 2) / 3, x2: width, y2: (height * 2) / 3 },
    ];
  }
  if (guide === 'GoldenRatio') {
    const phi = 0.381966;
    const inv = 1 - phi;
    return [
      { x1: width * phi, y1: 0, x2: width * phi, y2: height },
      { x1: width * inv, y1: 0, x2: width * inv, y2: height },
      { x1: 0, y1: height * phi, x2: width, y2: height * phi },
      { x1: 0, y1: height * inv, x2: width, y2: height * inv },
    ];
  }
  if (guide === 'Scope239') {
    const targetH = width / 2.39;
    const bar = Math.max(0, (height - targetH) * 0.5);
    return [
      { x1: 0, y1: bar, x2: width, y2: bar, label: '2.39:1 Top' },
      { x1: 0, y1: height - bar, x2: width, y2: height - bar, label: '2.39:1 Bottom' },
    ];
  }
  // ActionTitleSafe (90% / 80%)
  return [
    { x1: width * 0.05, y1: height * 0.05, x2: width * 0.95, y2: height * 0.05, label: 'Action Safe' },
    { x1: width * 0.95, y1: height * 0.05, x2: width * 0.95, y2: height * 0.95 },
    { x1: width * 0.95, y1: height * 0.95, x2: width * 0.05, y2: height * 0.95 },
    { x1: width * 0.05, y1: height * 0.95, x2: width * 0.05, y2: height * 0.05 },
  ];
}

// ============================================================================
// 20. Scene Dependency Auditor, Orphan Asset Purger & Memory Budget Heatmap
// ============================================================================

export interface EntityMemoryFootprint {
  entityId: string;
  entityName: string;
  estimatedTriangles: number;
  estimatedVramKb: number;
  budgetLevel: 'Normal' | 'Heavy' | 'Critical';
}

export interface SceneDependencyAuditReport {
  referencedAssetPaths: string[];
  orphanAssets: string[];
  circularParentIds: string[];
  totalTriangles: number;
  totalEstimatedVramMb: number;
  entityFootprints: EntityMemoryFootprint[];
}

export function auditSceneDependenciesAndBudget(
  sceneDoc: SceneDocument,
  assets: AssetEntry[],
): SceneDependencyAuditReport {
  const referenced = new Set<string>();
  const entityMap = new Map(sceneDoc.entities.map((e) => [e.id, e]));
  const circularParentIds: string[] = [];
  const entityFootprints: EntityMemoryFootprint[] = [];
  let totalTriangles = 0;
  let totalVramKb = 0;

  for (const ent of sceneDoc.entities) {
    // Check circular parent chains
    const seen = new Set<string>([ent.id]);
    let cur = ent.parentId;
    while (cur) {
      if (seen.has(cur)) {
        circularParentIds.push(ent.id);
        break;
      }
      seen.add(cur);
      cur = entityMap.get(cur)?.parentId ?? null;
    }

    const mr = ent.meshRenderer;
    let tris = 0;
    let vramKb = 4;
    if (mr) {
      for (const p of [
        mr.meshAssetPath,
        mr.materialAssetPath,
        mr.albedoTexturePath,
        mr.normalMapPath,
        mr.roughnessMapPath,
        mr.metallicMapPath,
        mr.aoMapPath,
        mr.emissiveMapPath,
      ]) {
        if (p && p.trim()) referenced.add(p.trim());
      }
      tris =
        mr.meshType === 'Sphere'
          ? 960
          : mr.meshType === 'Terrain'
            ? 8192
            : mr.meshType === 'ClothBanner'
              ? 512
              : mr.meshType === 'ImportedMesh'
                ? 4200
                : 12;
      if (mr.albedoTexturePath) vramKb += 1024;
      if (mr.normalMapPath) vramKb += 1024;
      if (mr.lightmapDataUrl) vramKb += 512;
      vramKb += Math.round(tris * 0.08);
    }
    if (ent.audioSource?.clipPath) referenced.add(ent.audioSource.clipPath);
    if (ent.script?.scriptAssetPath) referenced.add(ent.script.scriptAssetPath);

    totalTriangles += tris;
    totalVramKb += vramKb;
    const budgetLevel: EntityMemoryFootprint['budgetLevel'] =
      tris > 5000 || vramKb > 2048 ? 'Critical' : tris > 1500 || vramKb > 1024 ? 'Heavy' : 'Normal';
    entityFootprints.push({
      entityId: ent.id,
      entityName: ent.name,
      estimatedTriangles: tris,
      estimatedVramKb: vramKb,
      budgetLevel,
    });
  }

  const orphanAssets = assets
    .filter((a) => !referenced.has(a.assetPath) && !referenced.has(a.path))
    .map((a) => a.assetPath || a.path);

  return {
    referencedAssetPaths: [...referenced],
    orphanAssets,
    circularParentIds,
    totalTriangles,
    totalEstimatedVramMb: Number((totalVramKb / 1024).toFixed(2)),
    entityFootprints: entityFootprints.sort((a, b) => b.estimatedVramKb - a.estimatedVramKb),
  };
}
