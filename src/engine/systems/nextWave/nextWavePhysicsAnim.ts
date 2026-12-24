import type { EntityKeyframe, Vec3 } from '../../core/types';

// ============================================================================
// 21. Aerodynamics / Hydrodynamics Lift, Drag & Airfoil Solver
// ============================================================================

export interface AeroBodyState {
  position: Vec3;
  velocity: Vec3;
  forward: Vec3;
  up: Vec3;
  mass: number;
  wingAreaM2: number;
  stallAngleDeg?: number;
}

export function stepAerodynamicBody(
  body: AeroBodyState,
  windVelocity: Vec3,
  fluidDensity = 1.225, // 1.225 air, 1000 water
  dt = 1 / 60,
): {
  nextPosition: Vec3;
  nextVelocity: Vec3;
  angleOfAttackDeg: number;
  liftForceN: number;
  dragForceN: number;
  stalled: boolean;
} {
  const relVx = body.velocity[0] - windVelocity[0];
  const relVy = body.velocity[1] - windVelocity[1];
  const relVz = body.velocity[2] - windVelocity[2];
  const speed = Math.hypot(relVx, relVy, relVz);

  if (speed < 1e-4) {
    return {
      nextPosition: [...body.position] as Vec3,
      nextVelocity: [...body.velocity] as Vec3,
      angleOfAttackDeg: 0,
      liftForceN: 0,
      dragForceN: 0,
      stalled: false,
    };
  }

  const dirX = relVx / speed;
  const dirY = relVy / speed;
  const dirZ = relVz / speed;

  const upDot = Math.max(-1, Math.min(1, dirX * body.up[0] + dirY * body.up[1] + dirZ * body.up[2]));
  const aoaRad = -Math.asin(upDot);
  const aoaDeg = (aoaRad * 180) / Math.PI;
  const stallDeg = body.stallAngleDeg ?? 16;
  const stalled = Math.abs(aoaDeg) > stallDeg;

  // Lift coefficient Cl peaks around stallAngleDeg then drops
  const cl = stalled
    ? Math.sin(aoaRad * 2) * 0.65
    : 2 * Math.PI * aoaRad * 0.85;
  const cd = 0.03 + cl * cl * 0.08 + (stalled ? 0.55 : 0);

  const dynamicPressure = 0.5 * fluidDensity * speed * speed * body.wingAreaM2;
  const liftForceN = dynamicPressure * cl;
  const dragForceN = dynamicPressure * cd;

  const invMass = 1 / Math.max(0.1, body.mass);
  const ax = (body.up[0] * liftForceN - dirX * dragForceN) * invMass;
  const ay = (body.up[1] * liftForceN - dirY * dragForceN) * invMass - 9.81;
  const az = (body.up[2] * liftForceN - dirZ * dragForceN) * invMass;

  const nextVelocity: Vec3 = [
    Number((body.velocity[0] + ax * dt).toFixed(4)),
    Number((body.velocity[1] + ay * dt).toFixed(4)),
    Number((body.velocity[2] + az * dt).toFixed(4)),
  ];
  const nextPosition: Vec3 = [
    Number((body.position[0] + nextVelocity[0] * dt).toFixed(4)),
    Number((body.position[1] + nextVelocity[1] * dt).toFixed(4)),
    Number((body.position[2] + nextVelocity[2] * dt).toFixed(4)),
  ];

  return {
    nextPosition,
    nextVelocity,
    angleOfAttackDeg: Number(aoaDeg.toFixed(2)),
    liftForceN: Number(liftForceN.toFixed(2)),
    dragForceN: Number(dragForceN.toFixed(2)),
    stalled,
  };
}

// ============================================================================
// 22. Two-Way Coupled XPBD Rope <-> RigidBody & Winch/Pulley Constraints
// ============================================================================

export interface CoupledRopeWinchState {
  nodes: Vec3[];
  prevNodes: Vec3[];
  totalLength: number;
  attachedBodyPos: Vec3;
  attachedBodyVel: Vec3;
  attachedBodyMass: number;
}

export function stepCoupledXpbdWinchRope(
  state: CoupledRopeWinchState,
  anchorPos: Vec3,
  winchTargetLength: number,
  winchSpeedMps = 2.0,
  dt = 1 / 60,
): {
  nextState: CoupledRopeWinchState;
  tensionN: number;
} {
  const n = state.nodes.length;
  if (n < 2) return { nextState: state, tensionN: 0 };

  const nodes = state.nodes.map((p) => [...p] as Vec3);
  const prevNodes = state.prevNodes.map((p) => [...p] as Vec3);

  // Reel winch length smoothly
  const deltaLen = winchTargetLength - state.totalLength;
  const maxStep = winchSpeedMps * dt;
  const nextLength =
    Math.abs(deltaLen) <= maxStep
      ? winchTargetLength
      : state.totalLength + Math.sign(deltaLen) * maxStep;
  const segLen = Math.max(0.05, nextLength / (n - 1));

  // Verlet integrate intermediate rope nodes
  for (let i = 1; i < n - 1; i++) {
    const vx = (nodes[i][0] - prevNodes[i][0]) * 0.99;
    const vy = (nodes[i][1] - prevNodes[i][1]) * 0.99 - 9.81 * dt * dt;
    const vz = (nodes[i][2] - prevNodes[i][2]) * 0.99;
    prevNodes[i] = [...nodes[i]] as Vec3;
    nodes[i] = [nodes[i][0] + vx, nodes[i][1] + vy, nodes[i][2] + vz];
  }

  // Integrate attached rigidbody with gravity
  const bodyVel: Vec3 = [
    state.attachedBodyVel[0] * 0.995,
    state.attachedBodyVel[1] * 0.995 - 9.81 * dt,
    state.attachedBodyVel[2] * 0.995,
  ];
  const bodyPos: Vec3 = [
    state.attachedBodyPos[0] + bodyVel[0] * dt,
    state.attachedBodyPos[1] + bodyVel[1] * dt,
    state.attachedBodyPos[2] + bodyVel[2] * dt,
  ];

  // Solve distance constraints + couple last node to rigidbody
  nodes[0] = [...anchorPos] as Vec3;
  nodes[n - 1] = [...bodyPos] as Vec3;
  for (let iter = 0; iter < 6; iter++) {
    nodes[0] = [...anchorPos] as Vec3;
    for (let i = 0; i < n - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const dist = Math.hypot(dx, dy, dz) || 1e-5;
      const err = (dist - segLen) / dist;
      if (i === 0) {
        b[0] -= dx * err;
        b[1] -= dy * err;
        b[2] -= dz * err;
      } else if (i === n - 2) {
        const wBody = 1 / (1 + state.attachedBodyMass * 0.25);
        const wNode = 1 - wBody;
        a[0] += dx * err * wNode;
        a[1] += dy * err * wNode;
        a[2] += dz * err * wNode;
        b[0] -= dx * err * wBody;
        b[1] -= dy * err * wBody;
        b[2] -= dz * err * wBody;
      } else {
        a[0] += dx * err * 0.5;
        a[1] += dy * err * 0.5;
        a[2] += dz * err * 0.5;
        b[0] -= dx * err * 0.5;
        b[1] -= dy * err * 0.5;
        b[2] -= dz * err * 0.5;
      }
    }
  }

  const endCorrX = nodes[n - 1][0] - bodyPos[0];
  const endCorrY = nodes[n - 1][1] - bodyPos[1];
  const endCorrZ = nodes[n - 1][2] - bodyPos[2];
  const nextBodyVel: Vec3 = [
    bodyVel[0] + endCorrX / Math.max(1e-4, dt),
    bodyVel[1] + endCorrY / Math.max(1e-4, dt),
    bodyVel[2] + endCorrZ / Math.max(1e-4, dt),
  ];
  const impulseMag = Math.hypot(endCorrX, endCorrY, endCorrZ) * state.attachedBodyMass;
  const tensionN = Number((impulseMag / Math.max(1e-4, dt)).toFixed(2));

  return {
    nextState: {
      nodes,
      prevNodes,
      totalLength: Number(nextLength.toFixed(3)),
      attachedBodyPos: [...nodes[n - 1]] as Vec3,
      attachedBodyVel: nextBodyVel,
      attachedBodyMass: state.attachedBodyMass,
    },
    tensionN,
  };
}

// ============================================================================
// 23. Dynamic Terrain Deformation & Tire/Footprint Displacement
// ============================================================================

export function deformTerrainAlongContact(
  heights: number[],
  gridWidth: number,
  gridDepth: number,
  terrainSpanWorld: number,
  contactWorldPos: Vec3,
  radiusMeters: number,
  depthAmount: number,
  rimHeightRatio = 0.25,
): { heights: number[]; affectedCells: number } {
  const next = heights.slice();
  const half = terrainSpanWorld * 0.5;
  let affectedCells = 0;

  for (let z = 0; z < gridDepth; z++) {
    const wz = (z / Math.max(1, gridDepth - 1)) * terrainSpanWorld - half;
    for (let x = 0; x < gridWidth; x++) {
      const wx = (x / Math.max(1, gridWidth - 1)) * terrainSpanWorld - half;
      const dist = Math.hypot(wx - contactWorldPos[0], wz - contactWorldPos[2]);
      if (dist > radiusMeters * 1.45) continue;

      const idx = z * gridWidth + x;
      if (dist <= radiusMeters) {
        const t = 1 - dist / radiusMeters;
        next[idx] -= depthAmount * t * t;
        affectedCells += 1;
      } else {
        const rimT = 1 - (dist - radiusMeters) / (radiusMeters * 0.45);
        next[idx] += depthAmount * rimHeightRatio * Math.max(0, rimT);
        affectedCells += 1;
      }
    }
  }
  return { heights: next, affectedCells };
}

// ============================================================================
// 24. Pre-Baked Rigid-Body Physics Simulation to Keyframe Recorder
// ============================================================================

export interface RecordedPhysicsSample {
  timeSec: number;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export function bakePhysicsTrackKeyframes(
  samples: RecordedPhysicsSample[],
  positionEpsilon = 0.02,
): EntityKeyframe[] {
  if (samples.length <= 2) {
    return samples.map((s) => ({
      time: Number(s.timeSec.toFixed(3)),
      position: [...s.position] as Vec3,
      rotation: [...s.rotation] as Vec3,
      scale: [...s.scale] as Vec3,
      curveMode: 'Linear',
    }));
  }

  // Ramer-Douglas-Peucker simplification on 3D trajectory
  const keep = new Uint8Array(samples.length);
  keep[0] = 1;
  keep[samples.length - 1] = 1;

  const simplify = (start: number, end: number) => {
    if (end - start <= 1) return;
    const a = samples[start].position;
    const b = samples[end].position;
    const abX = b[0] - a[0];
    const abY = b[1] - a[1];
    const abZ = b[2] - a[2];
    const abLenSq = abX * abX + abY * abY + abZ * abZ;

    let maxErr = 0;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const p = samples[i].position;
      let err: number;
      if (abLenSq < 1e-6) {
        err = Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
      } else {
        const t = Math.max(
          0,
          Math.min(1, ((p[0] - a[0]) * abX + (p[1] - a[1]) * abY + (p[2] - a[2]) * abZ) / abLenSq),
        );
        err = Math.hypot(p[0] - (a[0] + abX * t), p[1] - (a[1] + abY * t), p[2] - (a[2] + abZ * t));
      }
      if (err > maxErr) {
        maxErr = err;
        maxIdx = i;
      }
    }
    if (maxErr > positionEpsilon && maxIdx >= 0) {
      keep[maxIdx] = 1;
      simplify(start, maxIdx);
      simplify(maxIdx, end);
    }
  };

  simplify(0, samples.length - 1);

  const out: EntityKeyframe[] = [];
  for (let i = 0; i < samples.length; i++) {
    if (!keep[i]) continue;
    const s = samples[i];
    out.push({
      time: Number(s.timeSec.toFixed(3)),
      position: [...s.position] as Vec3,
      rotation: [...s.rotation] as Vec3,
      scale: [...s.scale] as Vec3,
      curveMode: 'Smooth',
    });
  }
  return out;
}

// ============================================================================
// 25. Spring-Bone Secondary Motion (Hair, Tails, Antennas, Pouches)
// ============================================================================

export interface SpringBoneNode {
  pos: Vec3;
  prevPos: Vec3;
  boneLength: number;
  restDir: Vec3;
}

export function stepSpringBoneChain(
  nodes: SpringBoneNode[],
  rootAnchor: Vec3,
  externalAccel: Vec3,
  stiffness = 18,
  damping = 0.88,
  maxConeAngleDeg = 42,
  dt = 1 / 60,
): SpringBoneNode[] {
  if (nodes.length === 0) return [];
  const next = nodes.map((n) => ({
    pos: [...n.pos] as Vec3,
    prevPos: [...n.prevPos] as Vec3,
    boneLength: n.boneLength,
    restDir: [...n.restDir] as Vec3,
  }));

  next[0].pos = [...rootAnchor] as Vec3;
  next[0].prevPos = [...rootAnchor] as Vec3;
  const maxCos = Math.cos((maxConeAngleDeg * Math.PI) / 180);

  for (let i = 1; i < next.length; i++) {
    const parent = next[i - 1];
    const curr = next[i];
    const vx = (curr.pos[0] - curr.prevPos[0]) * damping;
    const vy = (curr.pos[1] - curr.prevPos[1]) * damping;
    const vz = (curr.pos[2] - curr.prevPos[2]) * damping;

    const restWorldX = parent.pos[0] + curr.restDir[0] * curr.boneLength;
    const restWorldY = parent.pos[1] + curr.restDir[1] * curr.boneLength;
    const restWorldZ = parent.pos[2] + curr.restDir[2] * curr.boneLength;

    const springFx = (restWorldX - curr.pos[0]) * stiffness;
    const springFy = (restWorldY - curr.pos[1]) * stiffness;
    const springFz = (restWorldZ - curr.pos[2]) * stiffness;

    curr.prevPos = [...curr.pos] as Vec3;
    let nx = curr.pos[0] + vx + (springFx + externalAccel[0]) * dt * dt;
    let ny = curr.pos[1] + vy + (springFy + externalAccel[1]) * dt * dt;
    let nz = curr.pos[2] + vz + (springFz + externalAccel[2]) * dt * dt;

    // Enforce bone length & cone angle limit
    let dx = nx - parent.pos[0];
    let dy = ny - parent.pos[1];
    let dz = nz - parent.pos[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;

    const dot = dx * curr.restDir[0] + dy * curr.restDir[1] + dz * curr.restDir[2];
    if (dot < maxCos) {
      const blend = 0.55;
      dx = dx * (1 - blend) + curr.restDir[0] * blend;
      dy = dy * (1 - blend) + curr.restDir[1] * blend;
      dz = dz * (1 - blend) + curr.restDir[2] * blend;
      const dLen = Math.hypot(dx, dy, dz) || 1;
      dx /= dLen;
      dy /= dLen;
      dz /= dLen;
    }

    curr.pos = [
      Number((parent.pos[0] + dx * curr.boneLength).toFixed(4)),
      Number((parent.pos[1] + dy * curr.boneLength).toFixed(4)),
      Number((parent.pos[2] + dz * curr.boneLength).toFixed(4)),
    ];
  }

  return next;
}

// ============================================================================
// 26. Procedural Locomotion Gait Synthesizer (Biped, Quadruped, Arachnid)
// ============================================================================

export type GaitRigPreset = 'Biped' | 'Quadruped' | 'Arachnid';

export function evaluateProceduralGait(
  preset: GaitRigPreset,
  bodyPosition: Vec3,
  moveSpeedMps: number,
  timeSec: number,
  stepHeight = 0.28,
  strideLength = 0.9,
): Array<{ legIndex: number; footWorldPos: Vec3; stancePhase: boolean; liftHeight: number }> {
  const phaseOffsets =
    preset === 'Biped'
      ? [0, 0.5]
      : preset === 'Quadruped'
        ? [0, 0.5, 0.5, 0]
        : [0, 0.5, 0.25, 0.75, 0.5, 0, 0.75, 0.25];

  const legSides = phaseOffsets.map((_, i) => (i % 2 === 0 ? -0.35 : 0.35));
  const freq = Math.max(0.4, moveSpeedMps * 0.75);
  const effectiveStride = Math.min(strideLength, Math.max(0.05, moveSpeedMps * 0.35));

  return phaseOffsets.map((offset, idx) => {
    const cycle = (timeSec * freq + offset) % 1;
    const isSwing = cycle < 0.5;
    const swingT = isSwing ? cycle * 2 : 0;
    const liftHeight = isSwing ? Math.sin(swingT * Math.PI) * stepHeight * Math.min(1, moveSpeedMps / 1.5) : 0;
    const forwardShift = isSwing
      ? (swingT - 0.5) * effectiveStride
      : (0.5 - (cycle - 0.5)) * effectiveStride;
    const rowShift = Math.floor(idx / 2) * -0.45;

    return {
      legIndex: idx,
      footWorldPos: [
        Number((bodyPosition[0] + legSides[idx]).toFixed(3)),
        Number((bodyPosition[1] + liftHeight).toFixed(3)),
        Number((bodyPosition[2] + rowShift + forwardShift).toFixed(3)),
      ],
      stancePhase: !isSwing,
      liftHeight: Number(liftHeight.toFixed(3)),
    };
  });
}

// ============================================================================
// 27. Blendshape/Morph-Target Rig Driver & Muscle Corrective Poses
// ============================================================================

export interface CorrectiveMorphDriver {
  morphName: string;
  boneName: string;
  minAngleDeg: number;
  maxAngleDeg: number;
  maxWeight: number;
}

export function evaluateCorrectiveMorphWeights(
  boneAnglesDeg: Record<string, number>,
  drivers: CorrectiveMorphDriver[],
): Record<string, number> {
  const weights: Record<string, number> = {};
  for (const d of drivers) {
    const ang = boneAnglesDeg[d.boneName] ?? 0;
    const span = Math.max(1e-4, d.maxAngleDeg - d.minAngleDeg);
    const t = Math.max(0, Math.min(1, (ang - d.minAngleDeg) / span));
    const smooth = t * t * (3 - 2 * t);
    weights[d.morphName] = Number((smooth * d.maxWeight).toFixed(4));
  }
  return weights;
}

// ============================================================================
// 28. Magnetic/Gravitational Field Zones & Zero-G Thruster Volume
// ============================================================================

export interface GravityWellZone {
  id: string;
  kind: 'Spherical' | 'Directional' | 'ZeroG';
  position: Vec3;
  direction?: Vec3;
  strength: number;
  radius: number;
}

export function evaluateGravityWellForceAndUp(
  entityPos: Vec3,
  wells: GravityWellZone[],
): { gravityAccel: Vec3; targetUp: Vec3; inZeroG: boolean } {
  let gx = 0;
  let gy = 0;
  let gz = 0;
  let inZeroG = false;

  for (const w of wells) {
    const dx = w.position[0] - entityPos[0];
    const dy = w.position[1] - entityPos[1];
    const dz = w.position[2] - entityPos[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist > w.radius) continue;

    if (w.kind === 'ZeroG') {
      inZeroG = true;
      continue;
    }
    if (w.kind === 'Directional') {
      const d = w.direction ?? [0, -1, 0];
      const len = Math.hypot(d[0], d[1], d[2]) || 1;
      gx += (d[0] / len) * w.strength;
      gy += (d[1] / len) * w.strength;
      gz += (d[2] / len) * w.strength;
    } else if (dist > 1e-4) {
      const falloff = Math.max(0.15, 1 - (dist / w.radius) * 0.5);
      gx += (dx / dist) * w.strength * falloff;
      gy += (dy / dist) * w.strength * falloff;
      gz += (dz / dist) * w.strength * falloff;
    }
  }

  if (!inZeroG && gx === 0 && gy === 0 && gz === 0) {
    gy = -9.81;
  }

  const mag = Math.hypot(gx, gy, gz);
  const targetUp: Vec3 =
    mag > 1e-4
      ? [
          Number((-gx / mag).toFixed(4)),
          Number((-gy / mag).toFixed(4)),
          Number((-gz / mag).toFixed(4)),
        ]
      : [0, 1, 0];

  return {
    gravityAccel: [Number(gx.toFixed(4)), Number(gy.toFixed(4)), Number(gz.toFixed(4))],
    targetUp,
    inZeroG,
  };
}

// ============================================================================
// 29. Deterministic Fixed-Point Q16.16 Math Kernel for Replay & Netcode
// ============================================================================

export const FixedQ16 = {
  SHIFT: 16,
  ONE: 65536,

  fromFloat(v: number): number {
    return Math.round(v * 65536) | 0;
  },

  toFloat(q: number): number {
    return (q | 0) / 65536;
  },

  add(a: number, b: number): number {
    return ((a | 0) + (b | 0)) | 0;
  },

  sub(a: number, b: number): number {
    return ((a | 0) - (b | 0)) | 0;
  },

  mul(a: number, b: number): number {
    const prod = BigInt(a | 0) * BigInt(b | 0);
    return Number(prod >> 16n) | 0;
  },

  div(a: number, b: number): number {
    if ((b | 0) === 0) return 0;
    const num = BigInt(a | 0) << 16n;
    return Number(num / BigInt(b | 0)) | 0;
  },

  sqrt(q: number): number {
    if (q <= 0) return 0;
    // Integer Newton-Raphson on scaled Q16.16
    let val = BigInt(q) << 16n;
    let x = val;
    let y = (x + 1n) >> 1n;
    for (let i = 0; i < 24 && y < x; i++) {
      x = y;
      y = (x + val / x) >> 1n;
    }
    return Number(x) | 0;
  },

  dot3(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    return FixedQ16.add(
      FixedQ16.add(FixedQ16.mul(ax, bx), FixedQ16.mul(ay, by)),
      FixedQ16.mul(az, bz),
    );
  },
};

// ============================================================================
// 30. Interactive Cloth Tearability & Stress-Threshold Mesh Ripping
// ============================================================================

export interface TearableClothConstraint {
  a: number;
  b: number;
  restLength: number;
  torn: boolean;
}

export interface TearableClothState {
  positions: Vec3[];
  prevPositions: Vec3[];
  pinned: boolean[];
  constraints: TearableClothConstraint[];
  tearCount: number;
}

export function createTearableClothState(cols = 6, rows = 6, spacing = 0.5): TearableClothState {
  const positions: Vec3[] = [];
  const prevPositions: Vec3[] = [];
  const pinned: boolean[] = [];
  const constraints: TearableClothConstraint[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p: Vec3 = [c * spacing, 3 - r * spacing, 0];
      positions.push(p);
      prevPositions.push([...p] as Vec3);
      pinned.push(r === 0);
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (c + 1 < cols) {
        constraints.push({ a: idx, b: idx + 1, restLength: spacing, torn: false });
      }
      if (r + 1 < rows) {
        constraints.push({ a: idx, b: idx + cols, restLength: spacing, torn: false });
      }
    }
  }

  return { positions, prevPositions, pinned, constraints, tearCount: 0 };
}

export function stepTearableXpbdCloth(
  cloth: TearableClothState,
  externalForce: Vec3,
  tearStretchRatio = 1.65,
  dt = 1 / 60,
): { newTears: number; totalTorn: number } {
  for (let i = 0; i < cloth.positions.length; i++) {
    if (cloth.pinned[i]) continue;
    const p = cloth.positions[i];
    const prev = cloth.prevPositions[i];
    const vx = (p[0] - prev[0]) * 0.985;
    const vy = (p[1] - prev[1]) * 0.985;
    const vz = (p[2] - prev[2]) * 0.985;
    cloth.prevPositions[i] = [...p] as Vec3;
    p[0] += vx + externalForce[0] * dt * dt;
    p[1] += vy + (externalForce[1] - 9.81) * dt * dt;
    p[2] += vz + externalForce[2] * dt * dt;
  }

  let newTears = 0;
  for (let iter = 0; iter < 4; iter++) {
    for (const c of cloth.constraints) {
      if (c.torn) continue;
      const pa = cloth.positions[c.a];
      const pb = cloth.positions[c.b];
      const dx = pb[0] - pa[0];
      const dy = pb[1] - pa[1];
      const dz = pb[2] - pa[2];
      const dist = Math.hypot(dx, dy, dz) || 1e-5;
      if (dist > c.restLength * tearStretchRatio) {
        c.torn = true;
        cloth.tearCount += 1;
        newTears += 1;
        continue;
      }
      const err = (dist - c.restLength) / dist;
      const pinA = cloth.pinned[c.a];
      const pinB = cloth.pinned[c.b];
      if (!pinA && !pinB) {
        pa[0] += dx * err * 0.5;
        pa[1] += dy * err * 0.5;
        pa[2] += dz * err * 0.5;
        pb[0] -= dx * err * 0.5;
        pb[1] -= dy * err * 0.5;
        pb[2] -= dz * err * 0.5;
      } else if (!pinA) {
        pa[0] += dx * err;
        pa[1] += dy * err;
        pa[2] += dz * err;
      } else if (!pinB) {
        pb[0] -= dx * err;
        pb[1] -= dy * err;
        pb[2] -= dz * err;
      }
    }
  }

  return { newTears, totalTorn: cloth.tearCount };
}
