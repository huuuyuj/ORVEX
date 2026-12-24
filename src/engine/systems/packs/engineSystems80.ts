import { EntityKeyframe, Vec3 } from '../../core/types';

// 1. Multi-bone FABRIK Full-Body / Limb IK Solver
export interface IkSolveResult {
  joints: Vec3[];
  endDistance: number;
  iterationsUsed: number;
  converged: boolean;
}

export function solveFabrikIk(
  initialJoints: Vec3[],
  target: Vec3,
  maxIterations = 12,
  tolerance = 0.01,
): IkSolveResult {
  if (initialJoints.length < 2) {
    return { joints: initialJoints.map((j) => [...j] as Vec3), endDistance: 0, iterationsUsed: 0, converged: true };
  }
  const joints: Vec3[] = initialJoints.map((j) => [j[0], j[1], j[2]]);
  const root: Vec3 = [joints[0][0], joints[0][1], joints[0][2]];
  const lengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < joints.length - 1; i++) {
    const dx = joints[i + 1][0] - joints[i][0];
    const dy = joints[i + 1][1] - joints[i][1];
    const dz = joints[i + 1][2] - joints[i][2];
    const len = Math.max(0.001, Math.hypot(dx, dy, dz));
    lengths.push(len);
    totalLength += len;
  }

  const distToTarget = Math.hypot(target[0] - root[0], target[1] - root[1], target[2] - root[2]);
  if (distToTarget >= totalLength) {
    const dirX = distToTarget > 1e-5 ? (target[0] - root[0]) / distToTarget : 0;
    const dirY = distToTarget > 1e-5 ? (target[1] - root[1]) / distToTarget : 1;
    const dirZ = distToTarget > 1e-5 ? (target[2] - root[2]) / distToTarget : 0;
    for (let i = 0; i < lengths.length; i++) {
      joints[i + 1] = [
        joints[i][0] + dirX * lengths[i],
        joints[i][1] + dirY * lengths[i],
        joints[i][2] + dirZ * lengths[i],
      ];
    }
    const end = joints[joints.length - 1];
    return {
      joints,
      endDistance: Number(Math.hypot(target[0] - end[0], target[1] - end[1], target[2] - end[2]).toFixed(4)),
      iterationsUsed: 1,
      converged: false,
    };
  }

  let iter = 0;
  let endDist = distToTarget;
  while (iter < maxIterations) {
    iter += 1;
    // Forward pass (end -> root)
    joints[joints.length - 1] = [target[0], target[1], target[2]];
    for (let i = joints.length - 2; i >= 0; i--) {
      const dx = joints[i][0] - joints[i + 1][0];
      const dy = joints[i][1] - joints[i + 1][1];
      const dz = joints[i][2] - joints[i + 1][2];
      const d = Math.max(1e-5, Math.hypot(dx, dy, dz));
      const r = lengths[i] / d;
      joints[i] = [
        joints[i + 1][0] + dx * r,
        joints[i + 1][1] + dy * r,
        joints[i + 1][2] + dz * r,
      ];
    }
    // Backward pass (root -> end)
    joints[0] = [root[0], root[1], root[2]];
    for (let i = 0; i < joints.length - 1; i++) {
      const dx = joints[i + 1][0] - joints[i][0];
      const dy = joints[i + 1][1] - joints[i][1];
      const dz = joints[i + 1][2] - joints[i][2];
      const d = Math.max(1e-5, Math.hypot(dx, dy, dz));
      const r = lengths[i] / d;
      joints[i + 1] = [
        joints[i][0] + dx * r,
        joints[i][1] + dy * r,
        joints[i][2] + dz * r,
      ];
    }
    const end = joints[joints.length - 1];
    endDist = Math.hypot(target[0] - end[0], target[1] - end[1], target[2] - end[2]);
    if (endDist <= tolerance) break;
  }

  return {
    joints,
    endDistance: Number(endDist.toFixed(4)),
    iterationsUsed: iter,
    converged: endDist <= tolerance,
  };
}

// 2. Archimedes Ocean Buoyancy & Wave Force Solver
export interface BuoyancyInput {
  position: Vec3;
  velocity: Vec3;
  mass: number;
  volumeM3: number;
  waterLevelY: number;
  waveAmplitude: number;
  waveFreq: number;
  timeSec: number;
  waterDensity?: number;
  dragCoeff?: number;
}

export interface BuoyancyOutput {
  waveHeightY: number;
  submergedRatio: number;
  buoyancyForceY: number;
  netAccelY: number;
  nextVelocityY: number;
  nextPosY: number;
}

export function computeOceanBuoyancyForces(input: BuoyancyInput, dt = 0.016): BuoyancyOutput {
  const rho = input.waterDensity ?? 1025;
  const drag = input.dragCoeff ?? 2.4;
  const waveHeightY =
    input.waterLevelY +
    Math.sin(input.position[0] * input.waveFreq + input.timeSec * 1.8) * input.waveAmplitude * 0.65 +
    Math.cos(input.position[2] * input.waveFreq * 0.8 + input.timeSec * 1.3) * input.waveAmplitude * 0.35;

  const draft = waveHeightY - input.position[1];
  const submergedRatio = Math.max(0, Math.min(1, 0.5 + draft));
  const displacedVol = input.volumeM3 * submergedRatio;
  const buoyancyForceY = rho * displacedVol * 9.81;
  const gravityForceY = -input.mass * 9.81;
  const dampingForceY = -input.velocity[1] * drag * submergedRatio * input.mass;
  const netForceY = buoyancyForceY + gravityForceY + dampingForceY;
  const netAccelY = netForceY / Math.max(0.1, input.mass);
  const nextVelocityY = input.velocity[1] + netAccelY * dt;
  const nextPosY = input.position[1] + nextVelocityY * dt;

  return {
    waveHeightY: Number(waveHeightY.toFixed(3)),
    submergedRatio: Number(submergedRatio.toFixed(3)),
    buoyancyForceY: Number(buoyancyForceY.toFixed(2)),
    netAccelY: Number(netAccelY.toFixed(3)),
    nextVelocityY: Number(nextVelocityY.toFixed(3)),
    nextPosY: Number(nextPosY.toFixed(3)),
  };
}

// 3. Projectile Ballistics Solver (Drag + Wind Drift + Gravity)
export interface BallisticsState {
  position: Vec3;
  velocity: Vec3;
  ageSec: number;
}

export function stepProjectileBallistics(
  state: BallisticsState,
  windVel: Vec3,
  dragCoefficient: number,
  gravity = -9.81,
  dt = 0.016,
): BallisticsState {
  const relVx = state.velocity[0] - windVel[0];
  const relVy = state.velocity[1] - windVel[1];
  const relVz = state.velocity[2] - windVel[2];
  const speed = Math.hypot(relVx, relVy, relVz);
  const dragScale = -dragCoefficient * speed;
  const ax = dragScale * relVx;
  const ay = gravity + dragScale * relVy;
  const az = dragScale * relVz;
  const nextVel: Vec3 = [
    state.velocity[0] + ax * dt,
    state.velocity[1] + ay * dt,
    state.velocity[2] + az * dt,
  ];
  const nextPos: Vec3 = [
    state.position[0] + nextVel[0] * dt,
    state.position[1] + nextVel[1] * dt,
    state.position[2] + nextVel[2] * dt,
  ];
  return { position: nextPos, velocity: nextVel, ageSec: state.ageSec + dt };
}

// 4. Joint Constraint Evaluator (Hinge / Spring / Distance)
export function evaluateJointConstraint(
  kind: 'Hinge' | 'Spring' | 'Distance',
  currentAngleOrDist: number,
  restValue: number,
  minLimit: number,
  maxLimit: number,
  stiffness: number,
  velocity: number,
  damping = 0.8,
): { clampedValue: number; restoringTorqueOrForce: number; atLimit: boolean } {
  const clampedValue = Math.max(minLimit, Math.min(maxLimit, currentAngleOrDist));
  const atLimit = currentAngleOrDist <= minLimit || currentAngleOrDist >= maxLimit;
  const displacement = clampedValue - restValue;
  const restoringTorqueOrForce =
    kind === 'Distance'
      ? -displacement * stiffness * 1.5 - velocity * damping
      : -displacement * stiffness - velocity * damping;
  return {
    clampedValue: Number(clampedValue.toFixed(4)),
    restoringTorqueOrForce: Number(restoringTorqueOrForce.toFixed(3)),
    atLimit,
  };
}

// 5. Non-Linear Animation (NLA) Track Mixer
export interface NlaTrackInput {
  name: string;
  startTime: number;
  duration: number;
  weight: number;
  value: number;
}

export function evaluateNlaMixerTracks(tracks: NlaTrackInput[], timeSec: number): {
  blendedValue: number;
  activeTracks: string[];
} {
  let weightedSum = 0;
  let totalWeight = 0;
  const activeTracks: string[] = [];
  for (const t of tracks) {
    if (timeSec >= t.startTime && timeSec <= t.startTime + t.duration && t.weight > 0) {
      const localPhase = (timeSec - t.startTime) / Math.max(0.001, t.duration);
      const env = Math.sin(localPhase * Math.PI);
      const w = t.weight * Math.max(0.15, env);
      weightedSum += t.value * w;
      totalWeight += w;
      activeTracks.push(t.name);
    }
  }
  return {
    blendedValue: totalWeight > 0 ? Number((weightedSum / totalWeight).toFixed(4)) : 0,
    activeTracks,
  };
}

// 6. Character Skeleton Retargeting + Facial Blendshapes + BVH Parser
export function retargetRigPose(
  sourcePose: Record<string, Vec3>,
  sourceHeight: number,
  targetHeight: number,
): Record<string, Vec3> {
  const ratio = targetHeight / Math.max(0.1, sourceHeight);
  const out: Record<string, Vec3> = {};
  for (const [bone, pos] of Object.entries(sourcePose)) {
    out[bone] = [
      Number((pos[0] * ratio).toFixed(4)),
      Number((pos[1] * ratio).toFixed(4)),
      Number((pos[2] * ratio).toFixed(4)),
    ];
  }
  return out;
}

export function evaluateBlendShapeWeights(
  shapes: Array<{ name: string; weight: number }>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of shapes) {
    out[s.name] = Number(Math.max(0, Math.min(1, s.weight)).toFixed(3));
  }
  return out;
}

export function parseBvhMotionHeader(bvhText: string): {
  joints: string[];
  frames: number;
  frameTimeSec: number;
} {
  const joints: string[] = [];
  let frames = 0;
  let frameTimeSec = 1 / 60;
  for (const rawLine of bvhText.split(/\r?\n/)) {
    const line = rawLine.trim();
    const jointMatch = /^(?:ROOT|JOINT)\s+([^\s]+)/.exec(line);
    if (jointMatch) joints.push(jointMatch[1]);
    const framesMatch = /^Frames:\s*(\d+)/i.exec(line);
    if (framesMatch) frames = parseInt(framesMatch[1], 10);
    const ftMatch = /^Frame Time:\s*([0-9.]+)/i.exec(line);
    if (ftMatch) frameTimeSec = parseFloat(ftMatch[1]) || 1 / 60;
  }
  return { joints, frames, frameTimeSec };
}

export interface ParsedBvhMotionClip {
  joints: string[];
  frames: number;
  frameTimeSec: number;
  sourceHeight: number;
  keyframes: EntityKeyframe[];
}

export function parseBvhMotionClip(
  bvhText: string,
  targetHeight = 1.75,
  maxDurationSec = 5.0,
): ParsedBvhMotionClip {
  const lines = bvhText.split(/\r?\n/);
  const joints: string[] = [];
  const channels: Array<{ joint: string; prop: string }> = [];
  let currentJoint = 'Hips';
  let minOffsetY = 0;
  let maxOffsetY = 0;
  let accumY = 0;
  const yStack: number[] = [];
  let frames = 0;
  let frameTimeSec = 1 / 60;
  let inMotion = false;
  const motionRows: number[][] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^MOTION$/i.test(line)) {
      inMotion = true;
      continue;
    }
    if (!inMotion) {
      const jointMatch = /^(?:ROOT|JOINT)\s+([^\s]+)/.exec(line);
      if (jointMatch) {
        currentJoint = jointMatch[1];
        joints.push(currentJoint);
        yStack.push(accumY);
      } else if (/^End Site/i.test(line)) {
        yStack.push(accumY);
      } else if (line.startsWith('}')) {
        accumY = yStack.pop() ?? 0;
      } else {
        const offMatch = /^OFFSET\s+([-0-9.eE+]+)\s+([-0-9.eE+]+)\s+([-0-9.eE+]+)/i.exec(line);
        if (offMatch) {
          accumY += parseFloat(offMatch[2]) || 0;
          if (accumY < minOffsetY) minOffsetY = accumY;
          if (accumY > maxOffsetY) maxOffsetY = accumY;
        } else if (/^CHANNELS\s+\d+/i.test(line)) {
          const parts = line.split(/\s+/).slice(2);
          for (const prop of parts) {
            channels.push({ joint: currentJoint, prop });
          }
        }
      }
    } else {
      const framesMatch = /^Frames:\s*(\d+)/i.exec(line);
      if (framesMatch) {
        frames = parseInt(framesMatch[1], 10) || 0;
        continue;
      }
      const ftMatch = /^Frame Time:\s*([0-9.eE+-]+)/i.exec(line);
      if (ftMatch) {
        frameTimeSec = Math.max(0.004, parseFloat(ftMatch[1]) || 1 / 60);
        continue;
      }
      const nums = line
        .split(/\s+/)
        .map((v) => parseFloat(v))
        .filter((n) => Number.isFinite(n));
      if (nums.length >= 3) {
        motionRows.push(nums);
      }
    }
  }

  const rawHeightSpan = maxOffsetY - minOffsetY;
  // Detect cm-unit BVH skeletons vs meter-unit skeletons
  const unitFactor = rawHeightSpan > 20 ? 0.01 : 1.0;
  const sourceHeight = rawHeightSpan > 0.1 ? rawHeightSpan * unitFactor : targetHeight;
  const rootName = joints[0] ?? 'Hips';
  const rootPosIdx: [number, number, number] = [-1, -1, -1];
  const rootRotIdx: [number, number, number] = [-1, -1, -1];

  for (let i = 0; i < channels.length; i++) {
    if (channels[i].joint !== rootName) continue;
    const p = channels[i].prop.toLowerCase();
    if (p === 'xposition') rootPosIdx[0] = i;
    else if (p === 'yposition') rootPosIdx[1] = i;
    else if (p === 'zposition') rootPosIdx[2] = i;
    else if (p === 'xrotation') rootRotIdx[0] = i;
    else if (p === 'yrotation') rootRotIdx[1] = i;
    else if (p === 'zrotation') rootRotIdx[2] = i;
  }

  const count = motionRows.length;
  const keyframes: EntityKeyframe[] = [];
  if (count > 0) {
    const maxSamples = 64;
    const stride = Math.max(1, Math.ceil(count / maxSamples));
    for (let i = 0; i < count; i += stride) {
      const row = motionRows[i];
      const rawPos: Vec3 = [
        (rootPosIdx[0] >= 0 ? row[rootPosIdx[0]] ?? 0 : row[0] ?? 0) * unitFactor,
        (rootPosIdx[1] >= 0 ? row[rootPosIdx[1]] ?? 0 : row[1] ?? 0) * unitFactor,
        (rootPosIdx[2] >= 0 ? row[rootPosIdx[2]] ?? 0 : row[2] ?? 0) * unitFactor,
      ];
      const retargeted = retargetRigPose({ [rootName]: rawPos }, sourceHeight, targetHeight)[rootName];
      const rot: Vec3 = [
        rootRotIdx[0] >= 0 ? row[rootRotIdx[0]] ?? 0 : row[3] ?? 0,
        rootRotIdx[1] >= 0 ? row[rootRotIdx[1]] ?? 0 : row[4] ?? 0,
        rootRotIdx[2] >= 0 ? row[rootRotIdx[2]] ?? 0 : row[5] ?? 0,
      ];
      const rawTime = i * frameTimeSec;
      const clampedTime = Number(Math.min(maxDurationSec, rawTime).toFixed(2));
      if (keyframes.length === 0 || clampedTime > keyframes[keyframes.length - 1].time) {
        keyframes.push({
          time: clampedTime,
          position: retargeted,
          rotation: [
            Number(rot[0].toFixed(2)),
            Number(rot[1].toFixed(2)),
            Number(rot[2].toFixed(2)),
          ],
          scale: [1, 1, 1],
          curveMode: 'Linear',
        });
      }
    }
  }

  return {
    joints,
    frames: frames || count,
    frameTimeSec,
    sourceHeight: Number(sourceHeight.toFixed(3)),
    keyframes,
  };
}

// 7. GOAP (Goal-Oriented Action Planning) A* Planner
export interface GoapAction {
  name: string;
  cost: number;
  preconditions: Record<string, boolean>;
  effects: Record<string, boolean>;
}

export function planGoapActions(
  initialState: Record<string, boolean>,
  goalState: Record<string, boolean>,
  actions: GoapAction[],
): { found: boolean; plan: string[]; totalCost: number } {
  const satisfies = (state: Record<string, boolean>, req: Record<string, boolean>) =>
    Object.entries(req).every(([k, v]) => Boolean(state[k]) === v);
  const stateKey = (s: Record<string, boolean>) =>
    Object.keys(s)
      .sort()
      .map((k) => `${k}:${s[k] ? 1 : 0}`)
      .join('|');

  interface Node {
    state: Record<string, boolean>;
    plan: string[];
    cost: number;
  }
  const open: Node[] = [{ state: { ...initialState }, plan: [], cost: 0 }];
  const visited = new Set<string>();

  while (open.length > 0) {
    open.sort((a, b) => a.cost - b.cost);
    const curr = open.shift()!;
    if (satisfies(curr.state, goalState)) {
      return { found: true, plan: curr.plan, totalCost: curr.cost };
    }
    const key = stateKey(curr.state);
    if (visited.has(key)) continue;
    visited.add(key);

    for (const act of actions) {
      if (!satisfies(curr.state, act.preconditions)) continue;
      const nextState = { ...curr.state, ...act.effects };
      open.push({
        state: nextState,
        plan: [...curr.plan, act.name],
        cost: curr.cost + act.cost,
      });
    }
  }
  return { found: false, plan: [], totalCost: 0 };
}

// 8. Wave Function Collapse (WFC) 2D Tile Generator
export type WfcTileKind = 'Grass' | 'Road' | 'Coast' | 'Water' | 'Plaza';
const WFC_ADJACENCY: Record<WfcTileKind, WfcTileKind[]> = {
  Grass: ['Grass', 'Road', 'Coast', 'Plaza'],
  Road: ['Road', 'Grass', 'Plaza'],
  Plaza: ['Plaza', 'Road', 'Grass'],
  Coast: ['Coast', 'Grass', 'Water'],
  Water: ['Water', 'Coast'],
};

export function generateWfcTileGrid(width = 8, height = 8, seed = 42): WfcTileKind[][] {
  let s = seed | 0 || 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) % 10000) / 10000;
  };
  const allTiles: WfcTileKind[] = ['Grass', 'Road', 'Plaza', 'Coast', 'Water'];
  const grid: WfcTileKind[][] = [];
  for (let z = 0; z < height; z++) {
    const row: WfcTileKind[] = [];
    for (let x = 0; x < width; x++) {
      let candidates = [...allTiles];
      if (x > 0) {
        const leftAllowed = WFC_ADJACENCY[row[x - 1]];
        candidates = candidates.filter((c) => leftAllowed.includes(c));
      }
      if (z > 0) {
        const topAllowed = WFC_ADJACENCY[grid[z - 1][x]];
        candidates = candidates.filter((c) => topAllowed.includes(c));
      }
      if (candidates.length === 0) candidates = ['Grass'];
      const chosen = candidates[Math.floor(rand() * candidates.length)];
      row.push(chosen);
    }
    grid.push(row);
  }
  return grid;
}

// 9. Combat Hit-Box & Armor Damage Solver
export function evaluateCombatHitMatrix(params: {
  baseDamage: number;
  zone: 'Head' | 'Torso' | 'Limb';
  armorRating: number;
  critChance?: number;
  roll?: number;
}): { finalDamage: number; isCritical: boolean; multiplier: number } {
  const zoneMult = params.zone === 'Head' ? 2.0 : params.zone === 'Torso' ? 1.0 : 0.75;
  const isCritical = (params.roll ?? 0.99) < (params.critChance ?? 0.2);
  const critMult = isCritical ? 1.5 : 1.0;
  const armorMitigation = 100 / (100 + Math.max(0, params.armorRating));
  const finalDamage = Math.max(1, Math.round(params.baseDamage * zoneMult * critMult * armorMitigation));
  return { finalDamage, isCritical, multiplier: zoneMult * critMult };
}

// 10. Elevation/Slope Biome Foliage & Prop Scatter
export function scatterProceduralBiome(
  width: number,
  depth: number,
  seed = 77,
  density = 18,
): Array<{ kind: 'PineTree' | 'Boulder' | 'Fern'; position: Vec3; scale: number }> {
  let s = seed | 0 || 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) % 10000) / 10000;
  };
  const items: Array<{ kind: 'PineTree' | 'Boulder' | 'Fern'; position: Vec3; scale: number }> = [];
  for (let i = 0; i < density; i++) {
    const x = (rand() - 0.5) * width;
    const z = (rand() - 0.5) * depth;
    const elev = Math.sin(x * 0.2) * Math.cos(z * 0.2) * 1.4;
    const kind = elev > 0.65 ? 'Boulder' : elev > -0.2 ? 'PineTree' : 'Fern';
    items.push({
      kind,
      position: [Number(x.toFixed(2)), Number(Math.max(0, elev).toFixed(2)), Number(z.toFixed(2))],
      scale: Number((0.75 + rand() * 0.7).toFixed(2)),
    });
  }
  return items;
}

// 11. Netcode Client Prediction + Server Reconciliation Simulator
export class NetcodeLatencySimulator {
  private serverTick = 0;
  private clientTick = 0;
  private serverPosX = 0;
  private predictedPosX = 0;
  private pendingInputs: Array<{ tick: number; dx: number }> = [];

  public step(inputDx: number, rttMs: number, packetLossPct: number): {
    clientTick: number;
    serverTick: number;
    predictedPosX: number;
    serverPosX: number;
    reconciliationError: number;
    droppedPacket: boolean;
  } {
    this.clientTick += 1;
    this.predictedPosX += inputDx;
    this.pendingInputs.push({ tick: this.clientTick, dx: inputDx });

    const jitterSeed = (this.clientTick * 37) % 100;
    const droppedPacket = jitterSeed < packetLossPct;
    const lagTicks = Math.max(1, Math.round(rttMs / 32));

    while (this.pendingInputs.length > lagTicks) {
      const ack = this.pendingInputs.shift()!;
      this.serverTick = ack.tick;
      if (!droppedPacket) {
        this.serverPosX += ack.dx;
      }
    }

    // Reconcile client prediction from authoritative server state + unacked inputs
    let reconciled = this.serverPosX;
    for (const p of this.pendingInputs) reconciled += p.dx;
    const reconciliationError = Math.abs(this.predictedPosX - reconciled);
    this.predictedPosX = reconciled;

    return {
      clientTick: this.clientTick,
      serverTick: this.serverTick,
      predictedPosX: Number(this.predictedPosX.toFixed(3)),
      serverPosX: Number(this.serverPosX.toFixed(3)),
      reconciliationError: Number(reconciliationError.toFixed(4)),
      droppedPacket,
    };
  }
}

// 12. Adaptive Music Stem Mixer & Spatial Doppler/Occlusion Acoustics
export function computeAdaptiveMusicMix(intensity01: number): {
  ambientStem: number;
  explorationStem: number;
  combatPercussionStem: number;
  orchestraBrassStem: number;
} {
  const t = Math.max(0, Math.min(1, intensity01));
  return {
    ambientStem: Number((1 - t * 0.65).toFixed(2)),
    explorationStem: Number(Math.max(0.15, 1 - Math.abs(t - 0.45) * 1.4).toFixed(2)),
    combatPercussionStem: Number(Math.max(0, (t - 0.3) / 0.7).toFixed(2)),
    orchestraBrassStem: Number(Math.max(0, (t - 0.6) / 0.4).toFixed(2)),
  };
}

export function computeSpatialAudioAcoustics(params: {
  distanceM: number;
  minDist: number;
  maxDist: number;
  relativeSpeedMs: number;
  occludedByWall: boolean;
}): { attenuationGain: number; dopplerPitch: number; lowpassCutoffHz: number } {
  const clamped = Math.max(params.minDist, Math.min(params.maxDist, params.distanceM));
  const span = Math.max(0.1, params.maxDist - params.minDist);
  const rolloff = 1 - (clamped - params.minDist) / span;
  const occGain = params.occludedByWall ? 0.42 : 1.0;
  const cSound = 343;
  const dopplerPitch = Math.max(0.5, Math.min(1.8, cSound / Math.max(40, cSound - params.relativeSpeedMs)));
  return {
    attenuationGain: Number((rolloff * occGain).toFixed(3)),
    dopplerPitch: Number(dopplerPitch.toFixed(3)),
    lowpassCutoffHz: params.occludedByWall ? 950 : 18500,
  };
}

export interface EngineCapabilitySpec {
  id: number;
  category:
    | 'Lighting & Shadows'
    | 'C# Code & IDE'
    | 'Physics & Dynamics'
    | 'Animation & Rigging'
    | 'AI & Gameplay'
    | 'World & ProcGen'
    | 'Audio & Netcode'
    | 'Editor & Pipeline';
  title: string;
  location: string;
}

export const ENGINE_80_CAPABILITIES: EngineCapabilitySpec[] = [
  { id: 1, category: 'Lighting & Shadows', title: 'PCFSoftShadowMap Full-Intensity Key Sun', location: 'Viewport3D' },
  { id: 2, category: 'Lighting & Shadows', title: 'Camera-Adaptive Shadow Frustum Scaling', location: 'Viewport3D' },
  { id: 3, category: 'Lighting & Shadows', title: 'Directional Shadow Depth & Normal Bias Calibration', location: 'Inspector -> Env' },
  { id: 4, category: 'Lighting & Shadows', title: 'Texel-Snapped Anti-Shimmer Shadow Projection', location: 'lightingOverlays' },
  { id: 5, category: 'Lighting & Shadows', title: 'World-Space Decoupled Contact Shadows', location: 'Viewport3D' },
  { id: 6, category: 'Lighting & Shadows', title: 'SpotLight Dynamic Near/Far Shadow Frustums', location: 'lightingOverlays' },
  { id: 7, category: 'Lighting & Shadows', title: 'PointLight Budgeted Shadow Map Support', location: 'lightingOverlays' },
  { id: 8, category: 'Lighting & Shadows', title: 'Static Shadow Cache Rig Invalidation', location: 'lightCulling' },
  { id: 9, category: 'Lighting & Shadows', title: 'FrontSide Shadow Casting on DoubleSided Geometry', location: 'Viewport3D' },
  { id: 10, category: 'Lighting & Shadows', title: 'SSGI Indirect Global Illumination Shader Pass', location: 'lightingOverlays' },
  { id: 11, category: 'Lighting & Shadows', title: 'Cinematic Depth of Field (DoF) Bokeh Pass', location: 'lightingOverlays' },
  { id: 12, category: 'Lighting & Shadows', title: 'Velocity-Scaled Screen Motion Blur Pass', location: 'lightingOverlays' },
  { id: 13, category: 'Lighting & Shadows', title: 'Voxel GI & Probe Grid Inspector Integration', location: 'Inspector -> Env' },
  { id: 14, category: 'Lighting & Shadows', title: 'SSAO + UnrealBloom + RCAS + SMAA Pipeline', location: 'Viewport3D' },
  { id: 15, category: 'Lighting & Shadows', title: 'Atmospheric Sun Shafts, Vignette & Film Grain', location: 'Inspector -> Env' },
  { id: 16, category: 'C# Code & IDE', title: 'Dedicated Split-Pane C# File Manager & IDE', location: 'Dock -> C# Code' },
  { id: 17, category: 'C# Code & IDE', title: 'Create .cs Files from 6 ORVEX Templates', location: 'C# Code -> + New .cs' },
  { id: 18, category: 'C# Code & IDE', title: 'Inline Rename .cs Files & Sync Class/Entity Refs', location: 'POST /api/script/rename' },
  { id: 19, category: 'C# Code & IDE', title: 'Safe Delete .cs Files & Unregister VM Class', location: 'DELETE /api/script' },
  { id: 20, category: 'C# Code & IDE', title: 'Multi-Tabbed Open .cs Editor with Dirty Indicators', location: 'CSharpExplorerPanel' },
  { id: 21, category: 'C# Code & IDE', title: 'C# Syntax Highlighting Overlay + Gutter Line Numbers', location: 'CSharpExplorerPanel' },
  { id: 22, category: 'C# Code & IDE', title: 'ORVEX C# API IntelliSense Autocomplete (Ctrl+Space)', location: 'CSharpRuntime' },
  { id: 23, category: 'C# Code & IDE', title: 'Live C# Diagnostics with Gutter Error Markers', location: 'CSharpRuntime' },
  { id: 24, category: 'C# Code & IDE', title: '[SerializeField] Live Reflection Inspector Sync', location: 'CSharpExplorerPanel' },
  { id: 25, category: 'C# Code & IDE', title: 'In-App [Test] Unit Test Runner (Assert.*)', location: 'C# Code -> Tests' },
  { id: 26, category: 'C# Code & IDE', title: 'Per-Script Execution Profiler (calls / ms)', location: 'C# Code -> Profiler' },
  { id: 27, category: 'C# Code & IDE', title: 'One-Click Attach Script to Selected Entity', location: 'CSharpExplorerPanel' },
  { id: 28, category: 'C# Code & IDE', title: 'Visual Script Graph to C# Class Codegen', location: 'Dock -> Visual Script' },
  { id: 29, category: 'C# Code & IDE', title: 'Real .NET 10 SDK Build Endpoint Integration', location: 'POST /api/dotnet/build' },
  { id: 30, category: 'C# Code & IDE', title: 'Nested Subfolder Script Path Sanitation', location: 'server.ts' },
  { id: 31, category: 'Physics & Dynamics', title: 'Rapier3D / Kinematic Fallback Physics World', location: 'physicsWorld' },
  { id: 32, category: 'Physics & Dynamics', title: 'SPH Smoothed-Particle Hydrodynamics Fluid Solver', location: '3D Tools -> Physics' },
  { id: 33, category: 'Physics & Dynamics', title: 'Archimedes Ocean Wave Buoyancy Force Solver', location: '3D Tools -> Physics' },
  { id: 34, category: 'Physics & Dynamics', title: 'SoftBody Volume & Pressure Deformation', location: '3D Tools -> Physics' },
  { id: 35, category: 'Physics & Dynamics', title: 'Raycast Vehicle Suspension & Gearbox Telemetry', location: '3D Tools -> Physics' },
  { id: 36, category: 'Physics & Dynamics', title: 'Projectile Ballistics with Wind & Air Drag', location: '3D Tools -> Physics' },
  { id: 37, category: 'Physics & Dynamics', title: 'Hinge, Spring & Distance Joint Constraints', location: '3D Tools -> Physics' },
  { id: 38, category: 'Physics & Dynamics', title: 'Real-Time Verlet Cloth Banner Wind Simulation', location: 'Viewport3D' },
  { id: 39, category: 'Physics & Dynamics', title: '3D Scene Raycast Visual Debugger', location: '3D Tools -> Physics' },
  { id: 40, category: 'Physics & Dynamics', title: 'Voronoi Rigid-Body Fracture Shard Spawner', location: '3D Tools -> ProcGen' },
  { id: 41, category: 'Animation & Rigging', title: 'Multi-Bone FABRIK Full-Body / Limb IK Solver', location: '3D Tools -> Rig & Anim' },
  { id: 42, category: 'Animation & Rigging', title: 'Non-Linear Animation (NLA) Multi-Track Mixer', location: '3D Tools -> Rig & Anim' },
  { id: 43, category: 'Animation & Rigging', title: 'Cross-Height Skeleton Pose Retargeter', location: '3D Tools -> Rig & Anim' },
  { id: 44, category: 'Animation & Rigging', title: 'Morph Target Facial Blendshape Controller', location: '3D Tools -> Rig & Anim' },
  { id: 45, category: 'Animation & Rigging', title: 'BVH Motion-Capture Skeleton Parser', location: '3D Tools -> Rig & Anim' },
  { id: 46, category: 'Animation & Rigging', title: 'GLTF Skeletal Clip Playback & SkeletonHelper', location: 'Viewport3D' },
  { id: 47, category: 'Animation & Rigging', title: 'Keyframe Dope Sheet & Curve Timeline', location: 'Dock -> Timeline' },
  { id: 48, category: 'Animation & Rigging', title: 'Cinematic Multi-Camera Sequencer Cuts', location: 'Dock -> Timeline' },
  { id: 49, category: 'AI & Gameplay', title: 'GOAP (Goal-Oriented Action Planning) A* Planner', location: '3D Tools -> AI & Combat' },
  { id: 50, category: 'AI & Gameplay', title: 'Behavior Tree Sequence/Selector Tick Inspector', location: '3D Tools -> AI & Combat' },
  { id: 51, category: 'AI & Gameplay', title: 'Finite State Machine Transition Simulator', location: '3D Tools -> AI & Combat' },
  { id: 52, category: 'AI & Gameplay', title: 'Combat Hit-Box Zone & Armor Damage Matrix', location: '3D Tools -> AI & Combat' },
  { id: 53, category: 'AI & Gameplay', title: 'NavMesh Bake & A* Pathfinding Agent', location: 'Inspector -> NavMesh' },
  { id: 54, category: 'AI & Gameplay', title: 'Branching Quest Dialogue & Crafting Recipe Engine', location: '3D Tools -> AI & Combat' },
  { id: 55, category: 'AI & Gameplay', title: 'Multi-Locale String Table (EN/VI/JA/ES)', location: '3D Tools -> AI & Combat' },
  { id: 56, category: 'AI & Gameplay', title: 'Unified Keyboard & Gamepad Input Action Map', location: '3D Tools -> AI & Combat' },
  { id: 57, category: 'World & ProcGen', title: 'Wave Function Collapse (WFC) 2D Tile Generator', location: '3D Tools -> ProcGen' },
  { id: 58, category: 'World & ProcGen', title: 'BSP Procedural Dungeon Room Spawner', location: '3D Tools -> ProcGen' },
  { id: 59, category: 'World & ProcGen', title: 'Elevation & Slope Procedural Biome Scatter', location: '3D Tools -> ProcGen' },
  { id: 60, category: 'World & ProcGen', title: 'Hydraulic Droplet Terrain Erosion', location: '3D Tools -> ProcGen' },
  { id: 61, category: 'World & ProcGen', title: 'Signed-Distance Voxel Hill Mesher', location: '3D Tools -> ProcGen' },
  { id: 62, category: 'World & ProcGen', title: 'Interactive Terrain Sculpt, Splat & Foliage Brush', location: 'Viewport3D' },
  { id: 63, category: 'World & ProcGen', title: 'Dynamic Gerstner/Shader Water Plane', location: 'Viewport3D' },
  { id: 64, category: 'World & ProcGen', title: 'Scene GI Lightmap & Probe Baker', location: '3D Tools -> ProcGen' },
  { id: 65, category: 'Audio & Netcode', title: 'Netcode Client Prediction & Reconciliation Lab', location: '3D Tools -> Audio & Net' },
  { id: 66, category: 'Audio & Netcode', title: 'Adaptive Music 4-Stem Intensity Crossfader', location: '3D Tools -> Audio & Net' },
  { id: 67, category: 'Audio & Netcode', title: '3D Spatial Doppler & Occlusion Attenuation', location: '3D Tools -> Audio & Net' },
  { id: 68, category: 'Audio & Netcode', title: 'WebAudio Dual-Shelf EQ Procedural Synth', location: '3D Tools -> Audio & Net' },
  { id: 69, category: 'Audio & Netcode', title: 'WebSocket LiveSync Multi-User Entity Locking', location: '3D Tools -> Audio & Net' },
  { id: 70, category: 'Audio & Netcode', title: 'VideoTexture Screen Streaming & Audio Sync', location: 'Viewport3D' },
  { id: 71, category: 'Editor & Pipeline', title: 'Split-Pane Resizable IDE Workspace & Layout Presets', location: 'App Layout' },
  { id: 72, category: 'Editor & Pipeline', title: 'Play / Pause / Step / Rewind Isolated Runtime VM', location: 'Toolbar' },
  { id: 73, category: 'Editor & Pipeline', title: 'Node-Based GLSL Shader Graph Compiler', location: 'Dock -> Shader Graph' },
  { id: 74, category: 'Editor & Pipeline', title: 'Drag-and-Drop Asset, Prefab & GLB Importer', location: 'Dock -> Assets' },
  { id: 75, category: 'Editor & Pipeline', title: 'Automated Project Health & Asset Auditor', location: 'Dock -> Health' },
  { id: 76, category: 'Editor & Pipeline', title: 'Real-Time Draw Call, GPU & Light Profiler', location: 'Dock -> Profiler' },
  { id: 77, category: 'Editor & Pipeline', title: 'Lighting & Shadow Pipeline Debugger Modal', location: 'Toolbar -> Lighting' },
  { id: 78, category: 'Editor & Pipeline', title: 'Ctrl+K Global Command Palette', location: 'Toolbar -> Palette' },
  { id: 79, category: 'Editor & Pipeline', title: 'Standalone WebGL Game Build Exporter', location: 'Toolbar -> Export' },
  { id: 80, category: 'Editor & Pipeline', title: '80-Capability Engine Matrix & Live Search', location: '3D Tools -> 80-Feature Matrix' },
];
