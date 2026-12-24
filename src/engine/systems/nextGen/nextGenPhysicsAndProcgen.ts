import { createEntityInScene, generateUuidHex } from '../../scene/sceneOps';
import type { SceneDocument, Vec3, VehicleComponent } from '../../core/types';

// ============================================================================
// 09. XPBD Cloth, Cape & Soft-Body Simulation
// ============================================================================

export interface XpbdClothParticle {
  pos: Vec3;
  prevPos: Vec3;
  invMass: number;
}

export interface XpbdDistanceConstraint {
  a: number;
  b: number;
  restLength: number;
  compliance: number;
}

export interface XpbdClothMeshState {
  width: number;
  height: number;
  particles: XpbdClothParticle[];
  constraints: XpbdDistanceConstraint[];
}

export function createXpbdClothGrid(
  width = 6,
  height = 5,
  spacing = 0.25,
  origin: Vec3 = [0, 2.5, 0],
  compliance = 0.0005,
): XpbdClothMeshState {
  const particles: XpbdClothParticle[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p: Vec3 = [origin[0] + (x - (width - 1) * 0.5) * spacing, origin[1] - y * spacing, origin[2]];
      // Pin top row corners & center for cape/banner stability
      const pinned = y === 0;
      particles.push({ pos: [...p], prevPos: [...p], invMass: pinned ? 0 : 1 });
    }
  }

  const constraints: XpbdDistanceConstraint[] = [];
  const idx = (x: number, y: number) => y * width + x;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x + 1 < width) constraints.push({ a: idx(x, y), b: idx(x + 1, y), restLength: spacing, compliance });
      if (y + 1 < height) constraints.push({ a: idx(x, y), b: idx(x, y + 1), restLength: spacing, compliance });
      if (x + 1 < width && y + 1 < height) {
        const diag = spacing * Math.SQRT2;
        constraints.push({ a: idx(x, y), b: idx(x + 1, y + 1), restLength: diag, compliance: compliance * 4 });
      }
    }
  }
  return { width, height, particles, constraints };
}

export function stepXpbdCloth(
  state: XpbdClothMeshState,
  dt: number,
  options?: {
    windVec?: Vec3;
    gravityY?: number;
    damping?: number;
    substeps?: number;
    sphereColliders?: Array<{ center: Vec3; radius: number }>;
  },
): XpbdClothMeshState {
  const substeps = Math.max(1, Math.min(8, options?.substeps ?? 3));
  const subDt = Math.max(0.001, dt) / substeps;
  const gx = options?.windVec?.[0] ?? 0;
  const gy = (options?.gravityY ?? -9.81) + (options?.windVec?.[1] ?? 0);
  const gz = options?.windVec?.[2] ?? 0;
  const damping = Math.max(0.85, Math.min(0.999, 1 - (options?.damping ?? 0.02)));

  for (let s = 0; s < substeps; s++) {
    for (const p of state.particles) {
      if (p.invMass === 0) continue;
      const vx = (p.pos[0] - p.prevPos[0]) * damping;
      const vy = (p.pos[1] - p.prevPos[1]) * damping;
      const vz = (p.pos[2] - p.prevPos[2]) * damping;
      p.prevPos = [p.pos[0], p.pos[1], p.pos[2]];
      p.pos[0] += vx + gx * subDt * subDt;
      p.pos[1] += vy + gy * subDt * subDt;
      p.pos[2] += vz + gz * subDt * subDt;
    }

    for (const c of state.constraints) {
      const pa = state.particles[c.a];
      const pb = state.particles[c.b];
      const wSum = pa.invMass + pb.invMass;
      if (wSum <= 0) continue;
      const dx = pb.pos[0] - pa.pos[0];
      const dy = pb.pos[1] - pa.pos[1];
      const dz = pb.pos[2] - pa.pos[2];
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-6) continue;
      const err = len - c.restLength;
      const alphaTilde = c.compliance / (subDt * subDt);
      const lambda = -err / (wSum + alphaTilde);
      const corrX = (dx / len) * lambda;
      const corrY = (dy / len) * lambda;
      const corrZ = (dz / len) * lambda;
      if (pa.invMass > 0) {
        pa.pos[0] -= corrX * pa.invMass;
        pa.pos[1] -= corrY * pa.invMass;
        pa.pos[2] -= corrZ * pa.invMass;
      }
      if (pb.invMass > 0) {
        pb.pos[0] += corrX * pb.invMass;
        pb.pos[1] += corrY * pb.invMass;
        pb.pos[2] += corrZ * pb.invMass;
      }
    }

    if (options?.sphereColliders) {
      for (const p of state.particles) {
        if (p.invMass === 0) continue;
        for (const col of options.sphereColliders) {
          const dx = p.pos[0] - col.center[0];
          const dy = p.pos[1] - col.center[1];
          const dz = p.pos[2] - col.center[2];
          const d = Math.hypot(dx, dy, dz);
          if (d < col.radius && d > 1e-5) {
            const push = col.radius / d;
            p.pos[0] = col.center[0] + dx * push;
            p.pos[1] = col.center[1] + dy * push;
            p.pos[2] = col.center[2] + dz * push;
          }
        }
      }
    }
  }
  return state;
}

// ============================================================================
// 10. Motion Matching & Terrain Foot-Locking IK
// ============================================================================

export interface MotionPoseEntry {
  clipName: string;
  speed: number;
  turnRateDeg: number;
  leftFootPhase: number;
  rightFootPhase: number;
}

const DEFAULT_MOTION_DB: MotionPoseEntry[] = [
  { clipName: 'Idle', speed: 0, turnRateDeg: 0, leftFootPhase: 0, rightFootPhase: 0 },
  { clipName: 'Walk', speed: 2.2, turnRateDeg: 0, leftFootPhase: 0.25, rightFootPhase: 0.75 },
  { clipName: 'WalkTurn', speed: 2.0, turnRateDeg: 45, leftFootPhase: 0.4, rightFootPhase: 0.9 },
  { clipName: 'Run', speed: 5.8, turnRateDeg: 0, leftFootPhase: 0.15, rightFootPhase: 0.65 },
  { clipName: 'Sprint', speed: 8.5, turnRateDeg: 0, leftFootPhase: 0.1, rightFootPhase: 0.6 },
];

export function evaluateMotionMatchingPose(
  desiredSpeed: number,
  turnRateDeg: number,
  database: MotionPoseEntry[] = DEFAULT_MOTION_DB,
): { matchedClip: string; cost: number; footPhase: [number, number] } {
  let best = database[0];
  let bestCost = Infinity;
  for (const entry of database) {
    const speedCost = Math.abs(entry.speed - desiredSpeed) * 1.4;
    const turnCost = Math.abs(entry.turnRateDeg - Math.abs(turnRateDeg)) * 0.03;
    const cost = speedCost + turnCost;
    if (cost < bestCost) {
      bestCost = cost;
      best = entry;
    }
  }
  return {
    matchedClip: best.clipName,
    cost: Number(bestCost.toFixed(3)),
    footPhase: [best.leftFootPhase, best.rightFootPhase],
  };
}

export function solveDualFootTerrainLock(
  pelvisY: number,
  leftGroundY: number,
  rightGroundY: number,
  footOffset = 0.08,
  maxPelvisDrop = 0.45,
): { adjustedPelvisY: number; leftFootTargetY: number; rightFootTargetY: number; pelvisDrop: number } {
  const lowestGround = Math.min(leftGroundY, rightGroundY);
  const rawDrop = Math.max(0, pelvisY - 1.0 - lowestGround);
  const pelvisDrop = Math.min(maxPelvisDrop, rawDrop);
  return {
    adjustedPelvisY: Number((pelvisY - pelvisDrop).toFixed(4)),
    leftFootTargetY: Number((leftGroundY + footOffset).toFixed(4)),
    rightFootTargetY: Number((rightGroundY + footOffset).toFixed(4)),
    pelvisDrop: Number(pelvisDrop.toFixed(4)),
  };
}

// ============================================================================
// 11. Wave Function Collapse (WFC) Procedural Level Generator
// ============================================================================

export type WfcTileKind = 'Floor' | 'CorridorNS' | 'CorridorEW' | 'WallBlock' | 'PillarHall';

export interface WfcTileRule {
  kind: WfcTileKind;
  weight: number;
  sockets: { n: string; e: string; s: string; w: string }; // 'open' | 'wall'
}

const DEFAULT_WFC_RULES: WfcTileRule[] = [
  { kind: 'Floor', weight: 3.0, sockets: { n: 'open', e: 'open', s: 'open', w: 'open' } },
  { kind: 'PillarHall', weight: 1.5, sockets: { n: 'open', e: 'open', s: 'open', w: 'open' } },
  { kind: 'CorridorNS', weight: 1.2, sockets: { n: 'open', e: 'wall', s: 'open', w: 'wall' } },
  { kind: 'CorridorEW', weight: 1.2, sockets: { n: 'wall', e: 'open', s: 'wall', w: 'open' } },
  { kind: 'WallBlock', weight: 1.0, sockets: { n: 'wall', e: 'wall', s: 'wall', w: 'wall' } },
];

export interface WfcGridResult {
  cols: number;
  rows: number;
  seed: number;
  tiles: WfcTileKind[];
}

export function runWaveFunctionCollapse(cols = 6, rows = 6, seed = 1337): WfcGridResult {
  const w = Math.max(2, Math.min(16, Math.round(cols)));
  const h = Math.max(2, Math.min(16, Math.round(rows)));
  let rngState = (seed >>> 0) || 1;
  const nextRand = () => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 0x100000000;
  };

  const ruleMap = new Map(DEFAULT_WFC_RULES.map((r) => [r.kind, r]));
  const domains: WfcTileKind[][] = Array.from({ length: w * h }, () => DEFAULT_WFC_RULES.map((r) => r.kind));

  const propagate = () => {
    let changed = true;
    let guard = 0;
    while (changed && guard < 120) {
      changed = false;
      guard++;
      for (let r = 0; r < h; r++) {
        for (let c = 0; c < w; c++) {
          const i = r * w + c;
          const allowed = domains[i];
          if (allowed.length <= 1) continue;
          const filtered = allowed.filter((cand) => {
            const rule = ruleMap.get(cand)!;
            if (r > 0) {
              const north = domains[(r - 1) * w + c];
              if (!north.some((nk) => ruleMap.get(nk)!.sockets.s === rule.sockets.n)) return false;
            }
            if (c + 1 < w) {
              const east = domains[r * w + (c + 1)];
              if (!east.some((ek) => ruleMap.get(ek)!.sockets.w === rule.sockets.e)) return false;
            }
            return true;
          });
          if (filtered.length > 0 && filtered.length < allowed.length) {
            domains[i] = filtered;
            changed = true;
          }
        }
      }
    }
  };

  for (let step = 0; step < w * h; step++) {
    let minIdx = -1;
    let minLen = Infinity;
    for (let i = 0; i < domains.length; i++) {
      if (domains[i].length > 1 && domains[i].length < minLen) {
        minLen = domains[i].length;
        minIdx = i;
      }
    }
    if (minIdx === -1) break;
    const opts = domains[minIdx];
    const totalW = opts.reduce((s, k) => s + ruleMap.get(k)!.weight, 0);
    let pick = nextRand() * totalW;
    let chosen = opts[0];
    for (const k of opts) {
      pick -= ruleMap.get(k)!.weight;
      if (pick <= 0) {
        chosen = k;
        break;
      }
    }
    domains[minIdx] = [chosen];
    propagate();
  }

  return {
    cols: w,
    rows: h,
    seed,
    tiles: domains.map((d) => d[0] ?? 'Floor'),
  };
}

export function instantiateWfcToScene(scene: SceneDocument, grid: WfcGridResult, cellSize = 4): SceneDocument {
  let next: SceneDocument = { ...scene, wfcLastSeed: grid.seed };
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const kind = grid.tiles[r * grid.cols + c];
      const wx = (c - (grid.cols - 1) * 0.5) * cellSize;
      const wz = (r - (grid.rows - 1) * 0.5) * cellSize;
      let created: { scene: SceneDocument; createdId: string } | null = null;
      let targetPos: [number, number, number] | null = null;
      let targetScale: [number, number, number] | null = null;

      if (kind === 'WallBlock') {
        created = createEntityInScene(next, { name: `WFC_Wall_${c}_${r}`, preset: 'Cube' });
        targetPos = [wx, 1.5, wz];
        targetScale = [cellSize, 3.0, cellSize];
      } else if (kind === 'PillarHall') {
        created = createEntityInScene(next, { name: `WFC_Pillar_${c}_${r}`, preset: 'Cylinder' });
        targetPos = [wx, 1.5, wz];
        targetScale = [0.85, 3.0, 0.85];
      } else if (kind === 'CorridorNS' || kind === 'CorridorEW') {
        created = createEntityInScene(next, { name: `WFC_${kind}_${c}_${r}`, preset: 'Cube' });
        targetPos = [wx, 0.05, wz];
        targetScale = [cellSize * 0.9, 0.15, cellSize * 0.9];
      }

      if (created && targetPos && targetScale) {
        next = {
          ...created.scene,
          entities: created.scene.entities.map((e) =>
            e.id === created!.createdId
              ? { ...e, transform: { ...e.transform, position: targetPos!, scale: targetScale! } }
              : e,
          ),
        };
      }
    }
  }
  return next;
}

// ============================================================================
// 12. Raycast Vehicle Suspension, Tire Grip & Drivetrain
// ============================================================================

export interface VehicleDrivetrainState {
  speedMs: number;
  rpm: number;
  gear: number;
  slipRatio: number;
  wheelCompressions: [number, number, number, number];
}

export function stepRaycastVehicleDrivetrain(
  vehicle: VehicleComponent,
  state: VehicleDrivetrainState,
  wheelGroundDistances: [number, number, number, number],
  throttle: number,
  brake: number,
  dt: number,
): {
  nextState: VehicleDrivetrainState;
  speedKmh: number;
  suspensionForces: [number, number, number, number];
  driveForceN: number;
} {
  const rest = Math.max(0.1, vehicle.suspensionRestLength);
  const compressions: [number, number, number, number] = [0, 0, 0, 0];
  const forces: [number, number, number, number] = [0, 0, 0, 0];

  for (let i = 0; i < 4; i++) {
    const dist = wheelGroundDistances[i];
    const comp = Math.max(0, Math.min(1, (rest - dist) / rest));
    const prevComp = state.wheelCompressions[i];
    const compVel = (comp - prevComp) / Math.max(0.001, dt);
    compressions[i] = Number(comp.toFixed(3));
    forces[i] = Number(
      Math.max(0, comp * vehicle.suspensionStiffness * 120 + compVel * vehicle.suspensionDamping * 15).toFixed(1),
    );
  }

  const groundedCount = compressions.filter((c) => c > 0.01).length;
  const gripFactor = groundedCount / 4;
  // Pacejka-lite torque & gear ratio curve
  const gearRatios = [3.6, 2.35, 1.65, 1.22, 0.96, 0.78];
  let gear = Math.max(1, Math.min(6, state.gear || 1));
  const rawRpm = 900 + Math.abs(state.speedMs) * 210 * gearRatios[gear - 1];
  if (rawRpm > 6400 && gear < 6) gear += 1;
  else if (rawRpm < 2100 && gear > 1) gear -= 1;

  const rpm = Math.max(850, Math.min(7200, Math.round(900 + Math.abs(state.speedMs) * 210 * gearRatios[gear - 1])));
  const torqueCurve = 0.65 + 0.35 * Math.sin((Math.min(7000, rpm) / 7000) * Math.PI);
  const driveForceN = throttle * vehicle.engineForce * gearRatios[gear - 1] * 0.38 * torqueCurve * gripFactor;
  const brakeForceN = brake * vehicle.brakeForce * 18 * Math.sign(state.speedMs || 1);
  const dragN = state.speedMs * 16 + state.speedMs * Math.abs(state.speedMs) * 0.45;
  const accel = (driveForceN - brakeForceN - dragN) / 1200;
  const nextSpeedMs = Math.max(-18, Math.min(68, state.speedMs + accel * dt));
  const slipRatio = Number(Math.min(1, Math.abs(throttle) * (1 - gripFactor * 0.72)).toFixed(3));

  return {
    nextState: {
      speedMs: Number(nextSpeedMs.toFixed(3)),
      rpm,
      gear,
      slipRatio,
      wheelCompressions: compressions,
    },
    speedKmh: Number((nextSpeedMs * 3.6).toFixed(1)),
    suspensionForces: forces,
    driveForceN: Number(driveForceN.toFixed(1)),
  };
}

// ============================================================================
// 25. Real-Time Destructible Mesh Slicing & Buoyancy Coupling
// ============================================================================

export interface SlicedMeshData {
  positions: number[];
  triangleCount: number;
  centroid: Vec3;
  estimatedVolume: number;
}

export function sliceBoxMeshAlongPlane(
  boxHalfExtents: Vec3,
  planePoint: Vec3,
  planeNormal: Vec3,
): { positiveHalf: SlicedMeshData; negativeHalf: SlicedMeshData; cutArea: number } {
  const nLen = Math.hypot(planeNormal[0], planeNormal[1], planeNormal[2]) || 1;
  const nx = planeNormal[0] / nLen;
  const ny = planeNormal[1] / nLen;
  const nz = planeNormal[2] / nLen;
  const [hx, hy, hz] = boxHalfExtents;

  // Compute signed distance of center to slice plane to split volume cleanly
  const d = -(planePoint[0] * nx + planePoint[1] * ny + planePoint[2] * nz);
  const ratioPos = Math.max(0.15, Math.min(0.85, 0.5 + d / Math.max(0.2, Math.abs(hx * nx) + Math.abs(hy * ny) + Math.abs(hz * nz)) * 0.5));
  const ratioNeg = 1 - ratioPos;
  const fullVol = 8 * hx * hy * hz;
  const cutArea = Number((4 * Math.max(hx, hz) * Math.max(hy, hz)).toFixed(3));

  const buildBoxPos = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): number[] => [
    cx - sx, cy - sy, cz - sz,
    cx + sx, cy - sy, cz - sz,
    cx + sx, cy + sy, cz - sz,
    cx - sx, cy + sy, cz - sz,
    cx - sx, cy - sy, cz + sz,
    cx + sx, cy - sy, cz + sz,
    cx + sx, cy + sy, cz + sz,
    cx - sx, cy + sy, cz + sz,
  ];

  const offset = 0.25;
  return {
    positiveHalf: {
      positions: buildBoxPos(nx * offset, ny * offset, nz * offset, hx * ratioPos, hy, hz),
      triangleCount: 12,
      centroid: [Number((nx * offset).toFixed(3)), Number((ny * offset).toFixed(3)), Number((nz * offset).toFixed(3))],
      estimatedVolume: Number((fullVol * ratioPos).toFixed(3)),
    },
    negativeHalf: {
      positions: buildBoxPos(-nx * offset, -ny * offset, -nz * offset, hx * ratioNeg, hy, hz),
      triangleCount: 12,
      centroid: [Number((-nx * offset).toFixed(3)), Number((-ny * offset).toFixed(3)), Number((-nz * offset).toFixed(3))],
      estimatedVolume: Number((fullVol * ratioNeg).toFixed(3)),
    },
    cutArea,
  };
}

// ============================================================================
// 26. Skeletal Bone Retargeting & Audio-Driven Lip-Sync
// ============================================================================

export function retargetBonePositions(
  sourceBones: Record<string, Vec3>,
  boneMap: Record<string, string>,
  sourceHeight: number,
  targetHeight: number,
): Record<string, Vec3> {
  const ratio = Math.max(0.25, Math.min(4.0, targetHeight / Math.max(0.1, sourceHeight)));
  const out: Record<string, Vec3> = {};
  for (const [srcName, srcPos] of Object.entries(sourceBones)) {
    const targetName = boneMap[srcName] ?? srcName;
    out[targetName] = [
      Number((srcPos[0] * ratio).toFixed(4)),
      Number((srcPos[1] * ratio).toFixed(4)),
      Number((srcPos[2] * ratio).toFixed(4)),
    ];
  }
  return out;
}

export function evaluateAudioLipSyncMorphs(
  audioSamples: Float32Array | number[],
): { viseme_AA: number; viseme_EE: number; viseme_OO: number; jawOpen: number } {
  if (!audioSamples || audioSamples.length === 0) {
    return { viseme_AA: 0, viseme_EE: 0, viseme_OO: 0, jawOpen: 0 };
  }
  let energy = 0;
  let zeroCrossings = 0;
  for (let i = 0; i < audioSamples.length; i++) {
    const s = audioSamples[i];
    energy += s * s;
    if (i > 0 && ((audioSamples[i - 1] >= 0 && s < 0) || (audioSamples[i - 1] < 0 && s >= 0))) {
      zeroCrossings += 1;
    }
  }
  const rms = Math.min(1, Math.sqrt(energy / audioSamples.length) * 3.2);
  const zcr = zeroCrossings / Math.max(1, audioSamples.length);
  const viseme_AA = Number(Math.min(1, rms * 1.1).toFixed(3));
  const viseme_EE = Number(Math.min(1, rms * Math.min(1, zcr * 3.5)).toFixed(3));
  const viseme_OO = Number(Math.min(1, rms * Math.max(0, 1 - zcr * 3.0)).toFixed(3));
  const jawOpen = Number(Math.min(1, rms * 0.95).toFixed(3));
  return { viseme_AA, viseme_EE, viseme_OO, jawOpen };
}
