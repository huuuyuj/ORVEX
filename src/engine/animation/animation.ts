import * as THREE from 'three';
import { stepKinematicCharacterController, terrainHeightAt } from '../physics/physicsWorld';
import { ScriptInputState } from '../scripting/csharpRuntime';
import { evaluateNlaMixerTracks } from '../systems/packs/engineSystems80';
import {
  AnimationCurveMode,
  AnimationLayerDef,
  AnimatorComponent,
  BlendTree1DEntry,
  BlendTree2DEntry,
  EntityData,
  EntityKeyframe,
  RagdollBoneDef,
  RagdollConfig,
  SceneDocument,
  SequencerTrackItem,
  SkeletonBoneDef,
  Vec3,
} from '../core/types';
import {
  channelHasExplicitTangents,
  hasExplicitTangents,
  quantizeSteppedTime,
  sampleChannelAtTime,
} from './animationStudioWave1';
export interface KeyframeSample {
  time: number;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  lightIntensity?: number;
  materialColor?: Vec3;
  emissiveStrength?: number;
}

export interface AnimationClip {
  name: string;
  duration: number;
  loop: boolean;
  keyframes: KeyframeSample[];
}

export interface AnimatorTransition {
  fromState: string;
  toState: string;
  parameterName: string;
  threshold: number;
  greaterThan: boolean;
}

export interface BlendTree1DNode {
  clip: AnimationClip;
  threshold: number;
}

export interface BlendTree2DNode {
  clip: AnimationClip;
  position: [number, number];
}

export interface TwoBoneIKResult {
  rootPos: Vec3;
  midPos: Vec3;
  endPos: Vec3;
  elbowAngleDeg: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale3(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function len3(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function norm3(v: Vec3, fallback: Vec3 = [0, 1, 0]): Vec3 {
  const l = len3(v);
  if (l < 1e-6) return fallback;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function lerpAngleDegShortest(aDeg: number, bDeg: number, alpha: number): number {
  let delta = ((bDeg - aDeg + 180) % 360 + 360) % 360 - 180;
  if (delta < -180) delta += 360;
  return aDeg + delta * clamp(alpha, 0, 1);
}

export function shapeCurveAlpha(alpha: number, mode: AnimationCurveMode = 'Linear'): number {
  const t = clamp(alpha, 0, 1);
  if (mode === 'Step') {
    return t >= 0.9999 ? 1 : 0;
  }
  if (mode === 'Smooth') {
    return t * t * (3 - 2 * t);
  }
  if (mode === 'Bezier') {
    // Cubic Bezier P0=0, P1=0.05, P2=0.95, P3=1.0 symmetric S-curve
    const u = 1 - t;
    return 3 * u * u * t * 0.05 + 3 * u * t * t * 0.95 + t * t * t;
  }
  return t;
}

export function sampleAnimationClip(
  clip: AnimationClip,
  timeSec: number,
  curveMode: AnimationCurveMode = 'Linear',
): KeyframeSample {
  if (clip.keyframes.length === 0) {
    return { time: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  }
  if (clip.keyframes.length === 1 || clip.duration <= 0) {
    return clip.keyframes[0];
  }
  const t = clip.loop
    ? ((timeSec % clip.duration) + clip.duration) % clip.duration
    : Math.max(0, Math.min(clip.duration, timeSec));

  let a = clip.keyframes[0];
  let b = clip.keyframes[clip.keyframes.length - 1];
  for (let i = 0; i < clip.keyframes.length - 1; i++) {
    if (t >= clip.keyframes[i].time && t <= clip.keyframes[i + 1].time) {
      a = clip.keyframes[i];
      b = clip.keyframes[i + 1];
      break;
    }
  }
  const span = Math.max(1e-5, b.time - a.time);
  const rawAlpha = clamp((t - a.time) / span, 0, 1);
  const alpha = shapeCurveAlpha(rawAlpha, curveMode);
  const lerp3 = (u: Vec3, v: Vec3): Vec3 => [
    u[0] + (v[0] - u[0]) * alpha,
    u[1] + (v[1] - u[1]) * alpha,
    u[2] + (v[2] - u[2]) * alpha,
  ];
  return {
    time: t,
    position: lerp3(a.position, b.position),
    rotation: lerp3(a.rotation, b.rotation),
    scale: lerp3(a.scale, b.scale),
  };
}

function sampleHermiteScalar(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t0: number,
  t1: number,
  t2: number,
  t3: number,
  u: number,
): number {
  const dt = Math.max(1e-5, t2 - t1);
  const dtPrev = Math.max(1e-5, t2 - t0);
  const dtNext = Math.max(1e-5, t3 - t1);
  // Chord-weighted Catmull-Rom tangents (scaled to current segment span)
  const m1 = ((p2 - p0) / dtPrev) * dt;
  const m2 = ((p3 - p1) / dtNext) * dt;
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * p1 + h10 * m1 + h01 * p2 + h11 * m2;
}

function unwrapAngleNear(angle: number, reference: number): number {
  let delta = ((angle - reference + 180) % 360 + 360) % 360 - 180;
  if (delta < -180) delta += 360;
  return reference + delta;
}

export function sampleEntityKeyframes(
  keyframes: EntityKeyframe[],
  timeSec: number,
  defaultCurveMode: AnimationCurveMode = 'Linear',
  loop = true,
): KeyframeSample | null {
  if (!keyframes || keyframes.length === 0) return null;
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const duration = Math.max(0.01, sorted[sorted.length - 1].time);
  const t = loop ? ((timeSec % duration) + duration) % duration : clamp(timeSec, 0, duration);

  if (sorted.length === 1) {
    return {
      time: t,
      position: [...sorted[0].position] as Vec3,
      rotation: [...sorted[0].rotation] as Vec3,
      scale: [...sorted[0].scale] as Vec3,
      lightIntensity: sorted[0].lightIntensity,
      materialColor: sorted[0].materialColor ? ([...sorted[0].materialColor] as Vec3) : undefined,
      emissiveStrength: sorted[0].emissiveStrength,
    };
  }

  let segIdx = sorted.length - 2;
  for (let i = 0; i < sorted.length - 1; i++) {
    if (t >= sorted[i].time && t <= sorted[i + 1].time) {
      segIdx = i;
      break;
    }
  }
  const a = sorted[segIdx];
  const b = sorted[segIdx + 1];

  const span = Math.max(1e-5, b.time - a.time);
  const rawU = clamp((t - a.time) / span, 0, 1);
  // Consistent Step behavior: hold keyframe `a` when `a` is marked Step
  const segMode = a.curveMode === 'Step' ? 'Step' : (b.curveMode ?? defaultCurveMode);
  const alpha = shapeCurveAlpha(rawU, segMode);
  const lerp3 = (u: Vec3, v: Vec3): Vec3 => [
    u[0] + (v[0] - u[0]) * alpha,
    u[1] + (v[1] - u[1]) * alpha,
    u[2] + (v[2] - u[2]) * alpha,
  ];
  const lerpRot3 = (u: Vec3, v: Vec3): Vec3 => [
    lerpAngleDegShortest(u[0], v[0], alpha),
    lerpAngleDegShortest(u[1], v[1], alpha),
    lerpAngleDegShortest(u[2], v[2], alpha),
  ];

  // Continuous Catmull-Rom spline for 3+ keyframes in Smooth mode (eliminates stop-start motion)
  const useCatmullRom = sorted.length >= 3 && segMode === 'Smooth';
  const prevIdx = segIdx > 0 ? segIdx - 1 : 0;
  const nextIdx = segIdx + 2 < sorted.length ? segIdx + 2 : sorted.length - 1;
  const k0 = sorted[prevIdx];
  const k3 = sorted[nextIdx];
  const t0 = segIdx === 0 ? a.time - span : k0.time;
  const t3 = segIdx + 2 >= sorted.length ? b.time + span : k3.time;

  const splineVec3 = (get: (k: EntityKeyframe) => Vec3): Vec3 => {
    const v0 = get(k0);
    const v1 = get(a);
    const v2 = get(b);
    const v3 = get(k3);
    return [
      sampleHermiteScalar(v0[0], v1[0], v2[0], v3[0], t0, a.time, b.time, t3, rawU),
      sampleHermiteScalar(v0[1], v1[1], v2[1], v3[1], t0, a.time, b.time, t3, rawU),
      sampleHermiteScalar(v0[2], v1[2], v2[2], v3[2], t0, a.time, b.time, t3, rawU),
    ];
  };

  const splineRot3 = (): Vec3 => {
    const out: Vec3 = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      const r1 = a.rotation[axis];
      const r0 = unwrapAngleNear(k0.rotation[axis], r1);
      const r2 = unwrapAngleNear(b.rotation[axis], r1);
      const r3 = unwrapAngleNear(k3.rotation[axis], r2);
      out[axis] = sampleHermiteScalar(r0, r1, r2, r3, t0, a.time, b.time, t3, rawU);
    }
    return out;
  };

  const lightIntensity =
    typeof a.lightIntensity === 'number' && typeof b.lightIntensity === 'number'
      ? a.lightIntensity + (b.lightIntensity - a.lightIntensity) * alpha
      : typeof b.lightIntensity === 'number'
      ? b.lightIntensity
      : a.lightIntensity;
  const materialColor =
    a.materialColor && b.materialColor
      ? lerp3(a.materialColor, b.materialColor)
      : b.materialColor
      ? ([...b.materialColor] as Vec3)
      : a.materialColor
      ? ([...a.materialColor] as Vec3)
      : undefined;
  const emissiveStrength =
    typeof a.emissiveStrength === 'number' && typeof b.emissiveStrength === 'number'
      ? a.emissiveStrength + (b.emissiveStrength - a.emissiveStrength) * alpha
      : typeof b.emissiveStrength === 'number'
      ? b.emissiveStrength
      : a.emissiveStrength;

  const anyExplicit = hasExplicitTangents(sorted);
  const samplePosAxis = (ch: 'posX' | 'posY' | 'posZ', axisIdx: number): number => {
    if (anyExplicit && channelHasExplicitTangents(sorted, ch)) {
      return sampleChannelAtTime(sorted, ch, t, defaultCurveMode);
    }
    return useCatmullRom ? splineVec3((k) => k.position)[axisIdx] : lerp3(a.position, b.position)[axisIdx];
  };
  const sampleRotAxis = (ch: 'rotX' | 'rotY' | 'rotZ', axisIdx: number): number => {
    if (anyExplicit && channelHasExplicitTangents(sorted, ch)) {
      return sampleChannelAtTime(sorted, ch, t, defaultCurveMode);
    }
    return useCatmullRom ? splineRot3()[axisIdx] : lerpRot3(a.rotation, b.rotation)[axisIdx];
  };
  const sampleScaleAxis = (ch: 'scaleX' | 'scaleY' | 'scaleZ', axisIdx: number): number => {
    if (anyExplicit && channelHasExplicitTangents(sorted, ch)) {
      return Math.max(0.01, sampleChannelAtTime(sorted, ch, t, defaultCurveMode));
    }
    return useCatmullRom
      ? Math.max(0.01, splineVec3((k) => k.scale)[axisIdx])
      : Math.max(0.01, lerp3(a.scale, b.scale)[axisIdx]);
  };
  return {
    time: t,
    position: [
      samplePosAxis('posX', 0),
      samplePosAxis('posY', 1),
      samplePosAxis('posZ', 2),
    ],
    rotation: [
      sampleRotAxis('rotX', 0),
      sampleRotAxis('rotY', 1),
      sampleRotAxis('rotZ', 2),
    ],
    scale: [
      sampleScaleAxis('scaleX', 0),
      sampleScaleAxis('scaleY', 1),
      sampleScaleAxis('scaleZ', 2),
    ],
    lightIntensity,
    materialColor,
    emissiveStrength,
  };
}

export function evaluateBlendTree(
  clipA: AnimationClip,
  clipB: AnimationClip,
  timeSec: number,
  blendWeight: number,
): KeyframeSample {
  const sA = sampleAnimationClip(clipA, timeSec);
  const sB = sampleAnimationClip(clipB, timeSec);
  const w = clamp(blendWeight, 0, 1);
  const lerp3 = (u: Vec3, v: Vec3): Vec3 => [
    u[0] + (v[0] - u[0]) * w,
    u[1] + (v[1] - u[1]) * w,
    u[2] + (v[2] - u[2]) * w,
  ];
  return {
    time: timeSec,
    position: lerp3(sA.position, sB.position),
    rotation: [
      lerpAngleDegShortest(sA.rotation[0], sB.rotation[0], w),
      lerpAngleDegShortest(sA.rotation[1], sB.rotation[1], w),
      lerpAngleDegShortest(sA.rotation[2], sB.rotation[2], w),
    ],
    scale: lerp3(sA.scale, sB.scale),
  };
}

export function evaluateBlendTree1D(
  nodes: BlendTree1DNode[],
  param: number,
  timeSec: number,
  curveMode: AnimationCurveMode = 'Linear',
): KeyframeSample {
  if (nodes.length === 0) {
    return { time: timeSec, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  }
  const sorted = [...nodes].sort((a, b) => a.threshold - b.threshold);
  if (param <= sorted[0].threshold || sorted.length === 1) {
    return sampleAnimationClip(sorted[0].clip, timeSec, curveMode);
  }
  if (param >= sorted[sorted.length - 1].threshold) {
    return sampleAnimationClip(sorted[sorted.length - 1].clip, timeSec, curveMode);
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (param >= a.threshold && param <= b.threshold) {
      const span = Math.max(1e-5, b.threshold - a.threshold);
      const w = (param - a.threshold) / span;
      return evaluateBlendTree(a.clip, b.clip, timeSec, w);
    }
  }
  return sampleAnimationClip(sorted[0].clip, timeSec, curveMode);
}

export function evaluateBlendTree2D(
  nodes: BlendTree2DNode[],
  paramX: number,
  paramY: number,
  timeSec: number,
  curveMode: AnimationCurveMode = 'Linear',
): KeyframeSample {
  if (nodes.length === 0) {
    return { time: timeSec, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  }
  if (nodes.length === 1) {
    return sampleAnimationClip(nodes[0].clip, timeSec, curveMode);
  }

  // Exact hit check first
  for (const node of nodes) {
    const d = Math.hypot(paramX - node.position[0], paramY - node.position[1]);
    if (d < 1e-4) {
      return sampleAnimationClip(node.clip, timeSec, curveMode);
    }
  }

  // Inverse-distance squared RBF blending across 2D blend space
  let weightSum = 0;
  const weights = nodes.map((node) => {
    const d2 =
      (paramX - node.position[0]) * (paramX - node.position[0]) +
      (paramY - node.position[1]) * (paramY - node.position[1]);
    const w = 1 / Math.max(1e-5, d2);
    weightSum += w;
    return w;
  });

  const pos: Vec3 = [0, 0, 0];
  const rotSin: Vec3 = [0, 0, 0];
  const rotCos: Vec3 = [0, 0, 0];
  const scl: Vec3 = [0, 0, 0];
  nodes.forEach((node, idx) => {
    const s = sampleAnimationClip(node.clip, timeSec, curveMode);
    const nw = weights[idx] / weightSum;
    for (let k = 0; k < 3; k++) {
      pos[k] += s.position[k] * nw;
      const rad = (s.rotation[k] * Math.PI) / 180;
      rotSin[k] += Math.sin(rad) * nw;
      rotCos[k] += Math.cos(rad) * nw;
      scl[k] += s.scale[k] * nw;
    }
  });
  const rot: Vec3 = [
    (Math.atan2(rotSin[0], rotCos[0]) * 180) / Math.PI,
    (Math.atan2(rotSin[1], rotCos[1]) * 180) / Math.PI,
    (Math.atan2(rotSin[2], rotCos[2]) * 180) / Math.PI,
  ];

  return { time: timeSec, position: pos, rotation: rot, scale: scl };
}

export function applyAdditivePose(
  basePose: KeyframeSample,
  additiveClip: AnimationClip,
  referencePose: KeyframeSample,
  timeSec: number,
  weight: number,
): KeyframeSample {
  const w = clamp(weight, 0, 1);
  if (w <= 1e-5) return basePose;
  const addSample = sampleAnimationClip(additiveClip, timeSec);
  return {
    time: basePose.time,
    position: [
      basePose.position[0] + (addSample.position[0] - referencePose.position[0]) * w,
      basePose.position[1] + (addSample.position[1] - referencePose.position[1]) * w,
      basePose.position[2] + (addSample.position[2] - referencePose.position[2]) * w,
    ],
    rotation: [
      basePose.rotation[0] + (addSample.rotation[0] - referencePose.rotation[0]) * w,
      basePose.rotation[1] + (addSample.rotation[1] - referencePose.rotation[1]) * w,
      basePose.rotation[2] + (addSample.rotation[2] - referencePose.rotation[2]) * w,
    ],
    scale: [
      basePose.scale[0] + (addSample.scale[0] - referencePose.scale[0]) * w,
      basePose.scale[1] + (addSample.scale[1] - referencePose.scale[1]) * w,
      basePose.scale[2] + (addSample.scale[2] - referencePose.scale[2]) * w,
    ],
  };
}

/**
 * Analytic Two-Bone IK solver using Law of Cosines with pole plane stabilization.
 */
export function solveTwoBoneIK(
  rootPos: Vec3,
  midPos: Vec3,
  endPos: Vec3,
  targetPos: Vec3,
  poleVector: Vec3 = [0, 0, 1],
): TwoBoneIKResult {
  const l1 = Math.max(1e-4, len3(sub3(midPos, rootPos)));
  const l2 = Math.max(1e-4, len3(sub3(endPos, midPos)));
  const toTarget = sub3(targetPos, rootPos);
  const rawDist = len3(toTarget);
  const maxDist = Math.max(1e-4, l1 + l2 - 1e-4);
  const minDist = Math.min(Math.abs(l1 - l2) + 1e-4, maxDist);
  const dist = clamp(Number.isFinite(rawDist) ? rawDist : maxDist, minDist, maxDist);

  const forward = norm3(toTarget, [0, -1, 0]);
  const cosAngleRoot = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const sinAngleRoot = Math.sqrt(Math.max(0, 1 - cosAngleRoot * cosAngleRoot));

  const cosElbow = clamp((l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2), -1, 1);
  const elbowAngleDeg = (Math.acos(cosElbow) * 180) / Math.PI;

  // Orthonormalize pole hint perpendicular to target vector
  const poleDot = dot3(poleVector, forward);
  const orthoPole = sub3(poleVector, scale3(forward, poleDot));
  const bendDir =
    len3(orthoPole) > 1e-4
      ? norm3(orthoPole)
      : norm3(cross3(forward, Math.abs(forward[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));

  const solvedMid = add3(
    rootPos,
    add3(scale3(forward, l1 * cosAngleRoot), scale3(bendDir, l1 * sinAngleRoot)),
  );
  const solvedEnd = add3(rootPos, scale3(forward, dist));

  return {
    rootPos: [...rootPos] as Vec3,
    midPos: solvedMid,
    endPos: solvedEnd,
    elbowAngleDeg,
  };
}

/**
 * Computes Look-At Euler rotation [pitch, yaw, 0] (degrees) toward targetPos.
 */
function shortestAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

export function solveLookAtIK(headPos: Vec3, targetPos: Vec3, currentRot: Vec3 = [0, 0, 0], weight = 1): Vec3 {
  const w = clamp(weight, 0, 1);
  const dx = targetPos[0] - headPos[0];
  const dy = targetPos[1] - headPos[1];
  const dz = targetPos[2] - headPos[2];
  const horiz = Math.max(1e-4, Math.hypot(dx, dz));
  const desiredYaw = (Math.atan2(dx, dz) * 180) / Math.PI;
  const desiredPitch = clamp((-Math.atan2(dy, horiz) * 180) / Math.PI, -65, 65);
  const deltaYaw = clamp(shortestAngleDeltaDeg(currentRot[1], desiredYaw), -85, 85);
  const deltaPitch = clamp(shortestAngleDeltaDeg(currentRot[0], desiredPitch), -55, 55);
  return [
    currentRot[0] + deltaPitch * w,
    currentRot[1] + deltaYaw * w,
    currentRot[2],
  ];
}

/**
 * Secondary damped spring solver for procedural hair/cape/weapon follow-through motion.
 */
export class SecondarySpringSolver {
  private position: Vec3;
  private velocity: Vec3 = [0, 0, 0];

  constructor(initialPos: Vec3 = [0, 0, 0]) {
    this.position = [...initialPos] as Vec3;
  }

  public reset(pos: Vec3 = [0, 0, 0]): void {
    this.position = [...pos] as Vec3;
    this.velocity = [0, 0, 0];
  }

  public getPosition(): Vec3 {
    return [...this.position] as Vec3;
  }

  public step(targetPos: Vec3, stiffness: number, damping: number, dt: number): Vec3 {
    if (!Number.isFinite(dt) || dt <= 0) return this.getPosition();
    if (
      !Number.isFinite(targetPos[0]) ||
      !Number.isFinite(targetPos[1]) ||
      !Number.isFinite(targetPos[2])
    ) {
      return this.getPosition();
    }
    const k = Math.max(1, Math.min(2000, Number.isFinite(stiffness) ? stiffness : 120));
    const c = Math.max(0.1, Math.min(200, Number.isFinite(damping) ? damping : 14));
    const subSteps = 2;
    const h = Math.min(0.03, dt) / subSteps;

    for (let s = 0; s < subSteps; s++) {
      for (let i = 0; i < 3; i++) {
        const force = (targetPos[i] - this.position[i]) * k - this.velocity[i] * c;
        const nextVel = clamp(this.velocity[i] + force * h, -500, 500);
        const nextPos = this.position[i] + nextVel * h;
        if (Number.isFinite(nextVel) && Number.isFinite(nextPos)) {
          this.velocity[i] = nextVel;
          this.position[i] = nextPos;
        } else {
          this.velocity[i] = 0;
          this.position[i] = targetPos[i];
        }
      }
    }
    return this.getPosition();
  }
}

export interface TriggeredAnimationEvent {
  entityId: string;
  entityName: string;
  eventName: string;
  payload?: string;
  soundEffect?: 'footstep' | 'impact' | 'whoosh' | 'click' | 'none';
}

export function evaluateAnimatorStateMachineStep(
  anim: AnimatorComponent,
  dt = 0.016,
): { transitioned: boolean; fromState: string; toState: string } {
  if ((anim.crossFadeElapsed ?? 0) < (anim.crossFadeDuration ?? 0.2)) {
    anim.crossFadeElapsed = Math.min(
      anim.crossFadeDuration ?? 0.2,
      (anim.crossFadeElapsed ?? 0) + Math.max(0, dt),
    );
  }
  if (!anim.transitions || anim.transitions.length === 0 || !anim.parameters) {
    return { transitioned: false, fromState: anim.currentState, toState: anim.currentState };
  }

  for (const tr of anim.transitions) {
    if (tr.fromState !== anim.currentState && tr.fromState !== '*' && tr.fromState !== 'AnyState') {
      continue;
    }
    if (tr.hasExitTime && anim.normalizedTime < (tr.exitTime ?? 0.85)) {
      continue;
    }
    const rawVal = anim.parameters[tr.conditionParam];
    const numVal =
      typeof rawVal === 'boolean' ? (rawVal ? 1 : 0) : typeof rawVal === 'number' ? rawVal : 0;
    let matched = false;
    if (tr.operator === 'trigger') {
      matched = Boolean(rawVal);
      if (matched) anim.parameters[tr.conditionParam] = false;
    } else if (tr.operator === '>') {
      matched = numVal > tr.threshold;
    } else if (tr.operator === '<') {
      matched = numVal < tr.threshold;
    } else if (tr.operator === '==') {
      matched = Math.abs(numVal - tr.threshold) < 0.01;
    } else if (tr.operator === '!=') {
      matched = Math.abs(numVal - tr.threshold) >= 0.01;
    }

    if (matched && tr.toState !== anim.currentState) {
      const fromState = anim.currentState;
      anim.previousState = fromState;
      anim.currentState = tr.toState;
      anim.crossFadeDuration = Math.max(0.02, tr.duration ?? 0.2);
      anim.crossFadeElapsed = 0;
      const targetNode = anim.states?.find((s) => s.name === tr.toState);
      if (targetNode) {
        anim.activeSkeletalClip = targetNode.clipName;
        anim.speed = targetNode.speed;
      }
      return { transitioned: true, fromState, toState: tr.toState };
    }
  }
  return { transitioned: false, fromState: anim.currentState, toState: anim.currentState };
}

export function applyAdditivePoseDelta(
  basePose: KeyframeSample,
  additiveDelta: KeyframeSample,
  weight: number,
): KeyframeSample {
  const w = clamp(weight, 0, 1);
  return {
    time: basePose.time,
    position: [
      basePose.position[0] + additiveDelta.position[0] * w,
      basePose.position[1] + additiveDelta.position[1] * w,
      basePose.position[2] + additiveDelta.position[2] * w,
    ],
    rotation: [
      basePose.rotation[0] + additiveDelta.rotation[0] * w,
      basePose.rotation[1] + additiveDelta.rotation[1] * w,
      basePose.rotation[2] + additiveDelta.rotation[2] * w,
    ],
    scale: [
      basePose.scale[0] * (1 + (additiveDelta.scale[0] - 1) * w),
      basePose.scale[1] * (1 + (additiveDelta.scale[1] - 1) * w),
      basePose.scale[2] * (1 + (additiveDelta.scale[2] - 1) * w),
    ],
  };
}

export function extractRootMotionDelta(
  prevSample: KeyframeSample,
  currSample: KeyframeSample,
): { deltaPosition: Vec3; deltaYawDeg: number } {
  return {
    deltaPosition: [
      currSample.position[0] - prevSample.position[0],
      currSample.position[1] - prevSample.position[1],
      currSample.position[2] - prevSample.position[2],
    ],
    deltaYawDeg: currSample.rotation[1] - prevSample.rotation[1],
  };
}

export type CanonicalHumanoidBone =
  | 'Hips'
  | 'Spine'
  | 'Chest'
  | 'Neck'
  | 'Head'
  | 'LeftUpperArm'
  | 'LeftLowerArm'
  | 'LeftHand'
  | 'RightUpperArm'
  | 'RightLowerArm'
  | 'RightHand'
  | 'LeftUpperLeg'
  | 'LeftLowerLeg'
  | 'LeftFoot'
  | 'RightUpperLeg'
  | 'RightLowerLeg'
  | 'RightFoot';

export const DEFAULT_HUMANOID_BONE_ALIASES: Record<CanonicalHumanoidBone, readonly string[]> = {
  Hips: ['hips', 'pelvis', 'root', 'mixamorig:hips', 'mixamorighips', 'bip01_pelvis', 'def-spine'],
  Spine: ['spine', 'spine_01', 'spine1', 'mixamorig:spine', 'bip01_spine'],
  Chest: ['chest', 'upperchest', 'spine_02', 'spine_03', 'spine2', 'mixamorig:spine2', 'bip01_spine2'],
  Neck: ['neck', 'neck_01', 'mixamorig:neck', 'bip01_neck'],
  Head: ['head', 'head_01', 'mixamorig:head', 'bip01_head'],
  LeftUpperArm: ['leftarm', 'leftupperarm', 'upperarm_l', 'l_upperarm', 'mixamorig:leftarm', 'upper_arm.l', 'leftshoulder'],
  LeftLowerArm: ['leftforearm', 'leftlowerarm', 'lowerarm_l', 'l_forearm', 'mixamorig:leftforearm', 'forearm.l'],
  LeftHand: ['lefthand', 'hand_l', 'l_hand', 'mixamorig:lefthand', 'hand.l'],
  RightUpperArm: ['rightarm', 'rightupperarm', 'upperarm_r', 'r_upperarm', 'mixamorig:rightarm', 'upper_arm.r', 'rightshoulder'],
  RightLowerArm: ['rightforearm', 'rightlowerarm', 'lowerarm_r', 'r_forearm', 'mixamorig:rightforearm', 'forearm.r'],
  RightHand: ['righthand', 'hand_r', 'r_hand', 'mixamorig:righthand', 'hand.r'],
  LeftUpperLeg: ['leftupleg', 'leftupperleg', 'thigh_l', 'leftleg', 'mixamorig:leftupleg', 'thigh.l'],
  LeftLowerLeg: ['leftleg', 'leftlowerleg', 'calf_l', 'leftshin', 'mixamorig:leftleg', 'shin.l'],
  LeftFoot: ['leftfoot', 'foot_l', 'l_foot', 'mixamorig:leftfoot', 'foot.l'],
  RightUpperLeg: ['rightupleg', 'rightupperleg', 'thigh_r', 'rightleg', 'mixamorig:rightupleg', 'thigh.r'],
  RightLowerLeg: ['rightleg', 'rightlowerleg', 'calf_r', 'rightshin', 'mixamorig:rightleg', 'shin.r'],
  RightFoot: ['rightfoot', 'foot_r', 'r_foot', 'mixamorig:rightfoot', 'foot.r'],
};

export function resolveBoneByAlias(
  bones: readonly THREE.Bone[],
  canonical: CanonicalHumanoidBone,
  customMap?: Record<string, string>,
): THREE.Bone | null {
  if (!bones || bones.length === 0) return null;
  const overrideName = customMap?.[canonical]?.trim();
  if (overrideName) {
    const lowerOverride = overrideName.toLowerCase();
    const direct = bones.find((b) => b.name.toLowerCase() === lowerOverride);
    if (direct) return direct;
  }
  const aliases = DEFAULT_HUMANOID_BONE_ALIASES[canonical] ?? [canonical.toLowerCase()];
  for (const alias of aliases) {
    const exact = bones.find((b) => b.name.toLowerCase() === alias);
    if (exact) return exact;
  }
  for (const alias of aliases) {
    const partial = bones.find((b) => b.name.toLowerCase().includes(alias));
    if (partial) return partial;
  }
  return null;
}

export function computeRetargetScaleRatio(
  sourceSkeletonScale: number,
  targetBones: readonly THREE.Bone[],
): number {
  const safeSrc = Math.max(0.2, Math.min(4, sourceSkeletonScale || 1));
  const hips = resolveBoneByAlias(targetBones, 'Hips');
  const targetHipHeight = hips ? Math.max(0.25, Math.abs(hips.position.y) || 0.95) : 0.95;
  return clamp(targetHipHeight / (0.95 * safeSrc), 0.35, 2.8);
}

export interface MotionPoseFeature {
  clipName: string;
  timeSec: number;
  trajectoryPos: [Vec3, Vec3, Vec3];
  trajectoryYawDeg: [number, number, number];
  leftFootVel: Vec3;
  rightFootVel: Vec3;
  hipVel: Vec3;
  speed: number;
}

export interface MotionMatchingDatabase {
  clips: string[];
  poses: MotionPoseFeature[];
}

export interface MotionMatchingQueryResult {
  clipName: string;
  timeSec: number;
  cost: number;
  inertializeAlpha: number;
}

export function stepInertializedBlend(
  prevDelta: number,
  prevVel: number,
  halfLifeSec: number,
  dt: number,
): { delta: number; vel: number } {
  const hl = Math.max(0.02, halfLifeSec);
  const y = (4.0 * 0.69314718) / hl;
  const x = prevDelta;
  const j1 = prevVel + x * y;
  const exp = Math.exp(-y * Math.max(0, dt));
  const nextDelta = exp * (x + j1 * dt);
  const nextVel = exp * (prevVel - j1 * y * dt);
  return { delta: nextDelta, vel: nextVel };
}

export function buildMotionMatchingDatabase(clipNames?: readonly string[]): MotionMatchingDatabase {
  const canonicalClips =
    clipNames && clipNames.length > 0
      ? [...new Set(clipNames)]
      : ['Idle', 'Walk', 'Run', 'StrafeLeft', 'StrafeRight', 'TurnLeft', 'TurnRight'];

  const poses: MotionPoseFeature[] = [];
  for (const clip of canonicalClips) {
    const lower = clip.toLowerCase();
    let baseVel: Vec3 = [0, 0, 0];
    let yawRate = 0;
    if (lower.includes('run') || lower.includes('sprint')) baseVel = [0, 0, 6.2];
    else if (lower.includes('walk') || lower.includes('jog')) baseVel = [0, 0, 2.4];
    else if (lower.includes('strafeleft') || lower.includes('left')) baseVel = [-2.2, 0, 0.4];
    else if (lower.includes('straferight') || lower.includes('right')) baseVel = [2.2, 0, 0.4];
    else if (lower.includes('turnleft')) yawRate = -95;
    else if (lower.includes('turnright')) yawRate = 95;
    else if (lower.includes('jump') || lower.includes('fall')) baseVel = [0, 2.8, 1.8];

    const speed = len3(baseVel);
    for (let i = 0; i < 10; i++) {
      const t = i * 0.1;
      const phase = t * Math.PI * 2;
      const strideAmp = speed > 0.2 ? Math.min(3.5, speed * 0.45) : 0.05;
      const lVel: Vec3 = [0, Math.sin(phase) * strideAmp * 0.3, Math.cos(phase) * strideAmp + baseVel[2]];
      const rVel: Vec3 = [0, Math.sin(phase + Math.PI) * strideAmp * 0.3, Math.cos(phase + Math.PI) * strideAmp + baseVel[2]];
      poses.push({
        clipName: clip,
        timeSec: Number(t.toFixed(2)),
        trajectoryPos: [
          scale3(baseVel, 0.2),
          scale3(baseVel, 0.4),
          scale3(baseVel, 0.7),
        ],
        trajectoryYawDeg: [yawRate * 0.2, yawRate * 0.4, yawRate * 0.7],
        leftFootVel: lVel,
        rightFootVel: rVel,
        hipVel: [...baseVel] as Vec3,
        speed,
      });
    }
  }
  return { clips: canonicalClips, poses };
}

export function queryMotionMatching(
  db: MotionMatchingDatabase,
  desiredLocalVel: Vec3,
  desiredYawDeltaDeg: number,
  currentClip: string,
  currentTimeSec: number,
  trajectoryWeight = 1.0,
  poseWeight = 0.65,
  inertializeSec = 0.22,
): MotionMatchingQueryResult {
  if (db.poses.length === 0) {
    return { clipName: currentClip || 'Idle', timeSec: currentTimeSec, cost: 0, inertializeAlpha: 0 };
  }

  const horizons = [0.2, 0.4, 0.7];
  let best = db.poses[0];
  let bestCost = Number.POSITIVE_INFINITY;
  const desiredSpeed = len3(desiredLocalVel);

  for (const pose of db.poses) {
    let trajCost = 0;
    for (let h = 0; h < 3; h++) {
      const dtH = horizons[h];
      const predPos = scale3(desiredLocalVel, dtH);
      const diff = sub3(pose.trajectoryPos[h], predPos);
      trajCost += len3(diff) * len3(diff);
      const yawDiff = (pose.trajectoryYawDeg[h] - desiredYawDeltaDeg * dtH) / 45;
      trajCost += yawDiff * yawDiff;
    }

    const hipDiff = sub3(pose.hipVel, desiredLocalVel);
    const phaseDiff = Math.abs(pose.timeSec - (currentTimeSec % 1.0));
    const speedGap = Math.abs(pose.speed - desiredSpeed);
    const poseCost = len3(hipDiff) * len3(hipDiff) + speedGap * 0.4 + phaseDiff * 0.15;
    const continuityBias = pose.clipName === currentClip ? -0.08 : 0;

    const totalCost = Math.max(0, trajCost * trajectoryWeight + poseCost * poseWeight + continuityBias);
    if (totalCost < bestCost) {
      bestCost = totalCost;
      best = pose;
    }
  }

  return {
    clipName: best.clipName,
    timeSec: best.timeSec,
    cost: Number(bestCost.toFixed(3)),
    inertializeAlpha: clamp(1 - Math.exp(-0.016 / Math.max(0.02, inertializeSec)), 0.05, 1),
  };
}

export class AnimationSystem {
  private springs = new Map<string, SecondarySpringSolver>();
  private springTargets = new Map<string, Vec3>();
  private eventQueue: TriggeredAnimationEvent[] = [];
  private prevNormTime = new Map<string, number>();
  private clipTimeByEntity = new Map<string, number>();
  private prevRootSamples = new Map<string, KeyframeSample>();
  private motionMatchDbs = new Map<string, { sig: string; db: MotionMatchingDatabase }>();

  public reset(): void {
    this.springs.clear();
    this.springTargets.clear();
    this.eventQueue = [];
    this.prevNormTime.clear();
    this.clipTimeByEntity.clear();
    this.prevRootSamples.clear();
    this.motionMatchDbs.clear();
  }

  public drainTriggeredEvents(): TriggeredAnimationEvent[] {
    const out = this.eventQueue;
    this.eventQueue = [];
    return out;
  }

  public previewPoseAtTime(scene: SceneDocument, timeSec: number): void {
    for (const entity of scene.entities) {
      if (!entity.active || !entity.animator || !entity.animator.enabled) continue;
      if (entity.animator.nlaTracks && entity.animator.nlaTracks.length > 0) {
        const nla = evaluateNlaMixerTracks(
          entity.animator.nlaTracks.map((t, idx) => ({
            name: t.clipName || t.name,
            startTime: t.startTime,
            duration: t.duration,
            weight: t.weight,
            value: idx + 1,
          })),
          timeSec,
        );
        if (nla.activeTracks.length > 0) {
          entity.animator.activeSkeletalClip = nla.activeTracks[nla.activeTracks.length - 1];
        }
      }
      if (entity.animator.keyframes && entity.animator.keyframes.length > 0) {
        const stepped = entity.animator.steppedInterval ?? 1;
        const fps = entity.animator.fps ?? 30;
        const evalTime = quantizeSteppedTime(timeSec, fps, stepped);
        const sample = sampleEntityKeyframes(
          entity.animator.keyframes,
          evalTime,
          entity.animator.curveMode ?? 'Linear',
          false,
        );
        if (sample) {
          entity.transform.position = [...sample.position] as Vec3;
          entity.transform.rotation = [...sample.rotation] as Vec3;
          entity.transform.scale = [...sample.scale] as Vec3;
          if (typeof sample.lightIntensity === 'number') {
            if (entity.pointLight) entity.pointLight.intensity = sample.lightIntensity;
            if (entity.spotLight) entity.spotLight.intensity = sample.lightIntensity;
            if (entity.directionalLight) entity.directionalLight.intensity = sample.lightIntensity;
          }
          if (sample.materialColor && entity.meshRenderer) {
            entity.meshRenderer.albedoColor = [
              sample.materialColor[0],
              sample.materialColor[1],
              sample.materialColor[2],
              entity.meshRenderer.albedoColor[3] ?? 1,
            ];
          }
          if (typeof sample.emissiveStrength === 'number' && entity.meshRenderer) {
            entity.meshRenderer.emissiveStrength = sample.emissiveStrength;
          }
        }
      }
      if (entity.animator.ikEnabled && entity.animator.ikTargetEntityId) {
        const target = scene.entities.find(
          (e) => e.id === entity.animator!.ikTargetEntityId && e.active,
        );
        if (target) {
          entity.transform.rotation = solveLookAtIK(
            entity.transform.position,
            target.transform.position,
            entity.transform.rotation,
            entity.animator.ikWeight ?? 0.75,
          );
        }
      }
    }
  }

  public step(scene: SceneDocument, input: ScriptInputState, dt: number, elapsedSec = 0): void {
    if (dt <= 0) return;

    // 1. CharacterController movement + Animator state machine / Motion Matching + Root Motion + Keyframes + IK + Spring
    for (const entity of scene.entities) {
      if (!entity.active) continue;

      let localDesiredVel: Vec3 = [0, 0, 0];
      let desiredYawRateDeg = 0;

      if (entity.characterController && entity.characterController.enabled) {
        const cc = entity.characterController;
        const speedMul = input.shift ? cc.sprintMultiplier : 1.0;
        const hasMoveInput = input.w || input.s || input.a || input.d;
        const kccRes = stepKinematicCharacterController(entity, scene, input, dt);

        const fwdInput = (input.w ? 1 : 0) - (input.s ? 1 : 0);
        const strafeInput = (input.d ? 1 : 0) - (input.a ? 1 : 0);
        localDesiredVel = [
          strafeInput * cc.moveSpeed * speedMul * 0.7,
          cc.moveVelocity?.[1] ?? 0,
          fwdInput * cc.moveSpeed * speedMul,
        ];
        desiredYawRateDeg = strafeInput * 45;

        if (entity.animator && entity.animator.enabled) {
          if (!entity.animator.parameters) entity.animator.parameters = {};
          entity.animator.parameters.Speed = hasMoveInput ? cc.moveSpeed * speedMul : 0;
          entity.animator.parameters.IsGrounded = kccRes.grounded;
          entity.animator.parameters.SlopeAngle = Number(kccRes.slopeAngleDeg.toFixed(1));
          if (!entity.animator.transitions || entity.animator.transitions.length === 0) {
            this.updateAnimatorFromMotion(entity.animator, hasMoveInput, input.shift, !kccRes.grounded);
          }
        }
      }

      if (entity.animator && entity.animator.enabled) {
        if (entity.animator.nlaTracks && entity.animator.nlaTracks.length > 0) {
          const nla = evaluateNlaMixerTracks(
            entity.animator.nlaTracks.map((t, idx) => ({
              name: t.clipName || t.name,
              startTime: t.startTime,
              duration: t.duration,
              weight: t.weight,
              value: idx + 1,
            })),
            elapsedSec % 10.0,
          );
          if (nla.activeTracks.length > 0) {
            entity.animator.activeSkeletalClip = nla.activeTracks[nla.activeTracks.length - 1];
            entity.animator.blendWeight = Math.min(1, nla.activeTracks.length * 0.5);
          }
        }
        if (entity.animator.motionMatchingEnabled) {
          const clipSig = (entity.animator.clipNames ?? []).join('|');
          let entry = this.motionMatchDbs.get(entity.id);
          if (!entry || entry.sig !== clipSig) {
            entry = { sig: clipSig, db: buildMotionMatchingDatabase(entity.animator.clipNames) };
            this.motionMatchDbs.set(entity.id, entry);
          }
          const mm = queryMotionMatching(
            entry.db,
            localDesiredVel,
            desiredYawRateDeg,
            entity.animator.motionMatchingActivePoseClip ?? entity.animator.activeSkeletalClip ?? entity.animator.currentState,
            elapsedSec * Math.max(0.1, entity.animator.speed || 1),
            entity.animator.motionMatchingTrajectoryWeight ?? 1.0,
            entity.animator.motionMatchingPoseWeight ?? 0.65,
            entity.animator.motionMatchingInertializeSec ?? 0.22,
          );
          if (mm.clipName !== entity.animator.motionMatchingActivePoseClip) {
            entity.animator.previousState = entity.animator.currentState;
            entity.animator.crossFadeDuration = entity.animator.motionMatchingInertializeSec ?? 0.22;
            entity.animator.crossFadeElapsed = 0;
          }
          entity.animator.motionMatchingActivePoseClip = mm.clipName;
          entity.animator.motionMatchingActiveCost = mm.cost;
          entity.animator.activeSkeletalClip = mm.clipName;
        } else {
          evaluateAnimatorStateMachineStep(entity.animator, dt);
        }
      }

      if (entity.animator && entity.animator.enabled && entity.animator.playing) {
        const kfs = entity.animator.keyframes ?? [];
        const maxKfTime = kfs.reduce((m, k) => Math.max(m, k.time), 0);
        const maxEvTime = (entity.animator.events ?? []).reduce((m, ev) => Math.max(m, ev.time), 0);
        const clipDur = Math.max(
          0.1,
          maxKfTime,
          maxEvTime > 0 ? maxEvTime + 0.001 : 0,
          maxKfTime === 0 ? 5.0 : 0,
        );
        const speed = entity.animator.speed ?? 1;
        const deltaClip = dt * speed;
        const prevClipTime =
          this.clipTimeByEntity.get(entity.id) ??
          Math.max(0, Math.min(clipDur, (entity.animator.normalizedTime || 0) * clipDur));
        const rawNextClipTime = prevClipTime + deltaClip;
        const wrappedNextClipTime = ((rawNextClipTime % clipDur) + clipDur) % clipDur;
        this.clipTimeByEntity.set(entity.id, wrappedNextClipTime);
        entity.animator.normalizedTime = wrappedNextClipTime / clipDur;
        this.prevNormTime.set(entity.id, entity.animator.normalizedTime);

        // Fire timeline animation events crossed during this frame (handles t=0, reverse speed, and full-loop jumps)
        if (entity.animator.events && entity.animator.events.length > 0) {
          const fullLoop = Math.abs(deltaClip) >= clipDur;
          for (const ev of entity.animator.events) {
            const evT = ev.time;
            let crossed = false;
            if (fullLoop) {
              crossed = true;
            } else if (deltaClip > 0) {
              crossed =
                wrappedNextClipTime >= prevClipTime
                  ? evT >= prevClipTime && evT < wrappedNextClipTime
                  : evT >= prevClipTime || evT < wrappedNextClipTime;
            } else if (deltaClip < 0) {
              crossed =
                wrappedNextClipTime <= prevClipTime
                  ? evT <= prevClipTime && evT > wrappedNextClipTime
                  : evT <= prevClipTime || evT > wrappedNextClipTime;
            }
            if (crossed) {
              this.eventQueue.push({
                entityId: entity.id,
                entityName: entity.name,
                eventName: ev.eventName,
                payload: ev.payload,
                soundEffect: ev.soundEffect,
              });
            }
          }
        }

        if (kfs.length > 0) {
          const sample = sampleEntityKeyframes(
            kfs,
            wrappedNextClipTime,
            entity.animator.curveMode ?? 'Linear',
            true,
          );
          if (sample) {
            if (entity.animator.rootMotion) {
              const prevSample = this.prevRootSamples.get(entity.id);
              if (prevSample) {
                let dPos: Vec3;
                let dYawRaw: number;
                if (deltaClip >= 0 && sample.time >= prevSample.time) {
                  const rm = extractRootMotionDelta(prevSample, sample);
                  dPos = rm.deltaPosition;
                  dYawRaw = rm.deltaYawDeg;
                } else if (deltaClip >= 0 && sample.time < prevSample.time) {
                  // Forward loop wrap-around: sum (prev -> clipEnd) + (clipStart -> sample)
                  const endSample = sampleEntityKeyframes(kfs, clipDur, entity.animator.curveMode ?? 'Linear', false);
                  const startSample = sampleEntityKeyframes(kfs, 0, entity.animator.curveMode ?? 'Linear', false);
                  const rm1 = endSample ? extractRootMotionDelta(prevSample, endSample) : { deltaPosition: [0, 0, 0] as Vec3, deltaYawDeg: 0 };
                  const rm2 = startSample ? extractRootMotionDelta(startSample, sample) : { deltaPosition: [0, 0, 0] as Vec3, deltaYawDeg: 0 };
                  dPos = [
                    rm1.deltaPosition[0] + rm2.deltaPosition[0],
                    rm1.deltaPosition[1] + rm2.deltaPosition[1],
                    rm1.deltaPosition[2] + rm2.deltaPosition[2],
                  ];
                  dYawRaw = rm1.deltaYawDeg + rm2.deltaYawDeg;
                } else {
                  const rm = extractRootMotionDelta(prevSample, sample);
                  dPos = rm.deltaPosition;
                  dYawRaw = rm.deltaYawDeg;
                }
                const dYawDeg = ((((dYawRaw + 180) % 360) + 360) % 360) - 180;
                const yawRad = (entity.transform.rotation[1] * Math.PI) / 180;
                const worldDx = dPos[0] * Math.cos(yawRad) + dPos[2] * Math.sin(yawRad);
                const worldDz = -dPos[0] * Math.sin(yawRad) + dPos[2] * Math.cos(yawRad);
                entity.transform.position[0] += worldDx;
                entity.transform.position[2] += worldDz;
                const groundY = terrainHeightAt(entity.transform.position[0], entity.transform.position[2], scene);
                entity.transform.position[1] = Math.max(groundY, entity.transform.position[1] + dPos[1]);
                entity.transform.rotation[1] += dYawDeg;
              }
              this.prevRootSamples.set(entity.id, sample);
            } else {
              entity.transform.position = [...sample.position] as Vec3;
              entity.transform.rotation = [...sample.rotation] as Vec3;
            }
            entity.transform.scale = [...sample.scale] as Vec3;
            if (typeof sample.lightIntensity === 'number') {
              if (entity.pointLight) entity.pointLight.intensity = sample.lightIntensity;
              if (entity.spotLight) entity.spotLight.intensity = sample.lightIntensity;
              if (entity.directionalLight) entity.directionalLight.intensity = sample.lightIntensity;
            }
            if (sample.materialColor && entity.meshRenderer) {
              entity.meshRenderer.albedoColor = [
                sample.materialColor[0],
                sample.materialColor[1],
                sample.materialColor[2],
                entity.meshRenderer.albedoColor[3] ?? 1,
              ];
            }
            if (typeof sample.emissiveStrength === 'number' && entity.meshRenderer) {
              entity.meshRenderer.emissiveStrength = sample.emissiveStrength;
            }
          }
        } else if (entity.animator.rootMotion && (!entity.characterController || !entity.characterController.enabled)) {
          // Skeletal/procedural Root Motion locomotion stride when no CharacterController drives XZ
          const stateLower = (entity.animator.activeSkeletalClip ?? entity.animator.currentState ?? '').toLowerCase();
          const rmSpeed = stateLower.includes('run') ? 4.8 : stateLower.includes('walk') ? 2.1 : 0;
          if (rmSpeed > 0) {
            const yawRad = (entity.transform.rotation[1] * Math.PI) / 180;
            entity.transform.position[0] += Math.sin(yawRad) * rmSpeed * dt;
            entity.transform.position[2] += Math.cos(yawRad) * rmSpeed * dt;
            const groundY = terrainHeightAt(entity.transform.position[0], entity.transform.position[2], scene);
            if (entity.transform.position[1] < groundY) entity.transform.position[1] = groundY;
          }
        }

        if (entity.animator.ikEnabled && entity.animator.ikTargetEntityId && !(entity.animator.skeletonBones && entity.animator.skeletonBones.length > 0)) {
          const target = scene.entities.find(
            (e) => e.id === entity.animator!.ikTargetEntityId && e.active,
          );
          if (target) {
            entity.transform.rotation = solveLookAtIK(
              entity.transform.position,
              target.transform.position,
              entity.transform.rotation,
              entity.animator.ikWeight ?? 0.75,
            );
          }
        }

        if (entity.animator.springMotionEnabled) {
          let solver = this.springs.get(entity.id);
          let target = this.springTargets.get(entity.id);
          if (!solver) {
            solver = new SecondarySpringSolver(entity.transform.position);
            this.springs.set(entity.id, solver);
            target = [...entity.transform.position] as Vec3;
            this.springTargets.set(entity.id, target);
          } else {
            const sp = solver.getPosition();
            const cur = entity.transform.position;
            const movedExternally =
              Math.abs(cur[0] - sp[0]) > 1e-4 ||
              Math.abs(cur[1] - sp[1]) > 1e-4 ||
              Math.abs(cur[2] - sp[2]) > 1e-4;
            if (movedExternally || !target) {
              target = [...cur] as Vec3;
              this.springTargets.set(entity.id, target);
            }
          }
          const damped = solver.step(
            target,
            entity.animator.springStiffness ?? 120,
            entity.animator.springDamping ?? 14,
            dt,
          );
          entity.transform.position = damped;
        }
      }
    }

    // 2. Exponential Damped Camera Follow
    for (const camEntity of scene.entities) {
      if (!camEntity.active || !camEntity.camera || !camEntity.camera.enabled) continue;
      const cam = camEntity.camera;
      if (!cam.followTargetId) continue;
      const target = scene.entities.find((e) => e.id === cam.followTargetId && e.active);
      if (!target) continue;

      const offset = cam.followOffset ?? [0, 3.2, 7.6];
      const desired: Vec3 = [
        target.transform.position[0] + offset[0],
        target.transform.position[1] + offset[1],
        target.transform.position[2] + offset[2],
      ];
      const alpha = 1 - Math.exp(-Math.max(0.5, cam.followDamping ?? 6.5) * dt);
      camEntity.transform.position[0] += (desired[0] - camEntity.transform.position[0]) * alpha;
      camEntity.transform.position[1] += (desired[1] - camEntity.transform.position[1]) * alpha;
      camEntity.transform.position[2] += (desired[2] - camEntity.transform.position[2]) * alpha;

      if (cam.lookAtTarget !== false) {
        const dx = target.transform.position[0] - camEntity.transform.position[0];
        const dy = target.transform.position[1] + 0.6 - camEntity.transform.position[1];
        const dz = target.transform.position[2] - camEntity.transform.position[2];
        const horiz = Math.hypot(dx, dz);
        const yaw = (Math.atan2(-dx, -dz) * 180) / Math.PI;
        const pitch = (Math.atan2(dy, Math.max(1e-4, horiz)) * 180) / Math.PI;
        camEntity.transform.rotation[0] = pitch;
        camEntity.transform.rotation[1] = yaw;
      }
    }
  }

  private evaluateAnimatorStateMachine(anim: AnimatorComponent): void {
    evaluateAnimatorStateMachineStep(anim, 0.016);
  }

  private updateAnimatorFromMotion(
    anim: AnimatorComponent,
    moving: boolean,
    sprinting: boolean,
    airborne: boolean,
  ): void {
    if (airborne) {
      anim.currentState = 'Jump';
      anim.blendWeight = 1.0;
    } else if (moving && sprinting) {
      anim.currentState = 'Run';
      anim.blendWeight = 1.0;
    } else if (moving) {
      anim.currentState = 'Walk';
      anim.blendWeight = 0.5;
    } else {
      anim.currentState = 'Idle';
      anim.blendWeight = 0.0;
    }
  }
}

export interface FullBodyIKPose {
  pelvisPos: Vec3;
  leftFootPos: Vec3;
  rightFootPos: Vec3;
  leftKneePos: Vec3;
  rightKneePos: Vec3;
  spinePitchDeg: number;
}

export function solveFullBodyIK(
  rootPos: Vec3,
  leftFootTarget: Vec3,
  rightFootTarget: Vec3,
  legLength = 0.92,
  facingYawDeg = 0,
): FullBodyIKPose {
  const minFootY = Math.min(leftFootTarget[1], rightFootTarget[1]);
  const pelvisY = Math.max(rootPos[1] - 0.15, minFootY + legLength * 0.85);
  const pelvisPos: Vec3 = [rootPos[0], pelvisY, rootPos[2]];

  const yawRad = (facingYawDeg * Math.PI) / 180;
  const fwdX = Math.sin(yawRad);
  const fwdZ = Math.cos(yawRad);
  const rightX = Math.cos(yawRad);
  const rightZ = -Math.sin(yawRad);
  const kneePole: Vec3 = [fwdX, 0, fwdZ];

  const leftHip: Vec3 = [pelvisPos[0] - rightX * 0.14, pelvisPos[1], pelvisPos[2] - rightZ * 0.14];
  const rightHip: Vec3 = [pelvisPos[0] + rightX * 0.14, pelvisPos[1], pelvisPos[2] + rightZ * 0.14];
  const leftKneeGuess: Vec3 = [leftHip[0] + fwdX * 0.12, leftHip[1] - legLength * 0.5, leftHip[2] + fwdZ * 0.12];
  const rightKneeGuess: Vec3 = [rightHip[0] + fwdX * 0.12, rightHip[1] - legLength * 0.5, rightHip[2] + fwdZ * 0.12];

  const leftIk = solveTwoBoneIK(leftHip, leftKneeGuess, [leftHip[0], leftHip[1] - legLength, leftHip[2]], leftFootTarget, kneePole);
  const rightIk = solveTwoBoneIK(rightHip, rightKneeGuess, [rightHip[0], rightHip[1] - legLength, rightHip[2]], rightFootTarget, kneePole);

  return {
    pelvisPos,
    leftFootPos: leftIk.endPos,
    rightFootPos: rightIk.endPos,
    leftKneePos: leftIk.midPos,
    rightKneePos: rightIk.midPos,
    spinePitchDeg: clamp((leftFootTarget[1] - rightFootTarget[1]) * 18, -15, 15),
  };
}

export interface ProceduralGaitPose {
  pelvisBobY: number;
  leftFootOffset: Vec3;
  rightFootOffset: Vec3;
  armSwingDeg: number;
  torsoTwistDeg: number;
}

export function evaluateProceduralGait(
  phaseSec: number,
  speedNorm: number,
  strideLength = 0.65,
): ProceduralGaitPose {
  const s = clamp(speedNorm, 0, 1.5);
  const w = phaseSec * (4.5 + s * 4.0);
  const liftL = Math.max(0, Math.sin(w)) * 0.18 * Math.min(1, s);
  const liftR = Math.max(0, Math.sin(w + Math.PI)) * 0.18 * Math.min(1, s);
  return {
    pelvisBobY: Math.abs(Math.sin(w)) * 0.045 * Math.min(1, s),
    leftFootOffset: [-0.14, liftL, Math.cos(w) * strideLength * 0.5 * s],
    rightFootOffset: [0.14, liftR, Math.cos(w + Math.PI) * strideLength * 0.5 * s],
    armSwingDeg: Math.cos(w) * 28 * Math.min(1.2, s),
    torsoTwistDeg: Math.sin(w) * 7.5 * Math.min(1.2, s),
  };
}

export function retargetClip(
  clip: AnimationClip,
  sourceHeight: number,
  targetHeight: number,
): AnimationClip {
  const ratio = targetHeight / Math.max(0.05, sourceHeight);
  return {
    ...clip,
    name: `${clip.name}_Retargeted`,
    keyframes: clip.keyframes.map((k) => ({
      ...k,
      position: [k.position[0] * ratio, k.position[1] * ratio, k.position[2] * ratio],
    })),
  };
}

export interface CameraSequencerCut {
  id: string;
  cameraEntityId: string;
  startSec: number;
  durationSec: number;
  fov: number;
  position: Vec3;
  lookAt: Vec3;
}

export function evaluateCameraSequencer(
  cuts: CameraSequencerCut[],
  timeSec: number,
): { activeCutId: string | null; position: Vec3; lookAt: Vec3; fov: number } {
  if (cuts.length === 0) {
    return { activeCutId: null, position: [0, 3.2, 8.5], lookAt: [0, 0.5, 0], fov: 55 };
  }
  const sorted = [...cuts].sort((a, b) => a.startSec - b.startSec);
  const total = Math.max(
    0.1,
    sorted[sorted.length - 1].startSec + sorted[sorted.length - 1].durationSec,
  );
  const t = ((timeSec % total) + total) % total;
  let current = sorted[0];
  let next = sorted[0];
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    if (t >= c.startSec && t <= c.startSec + c.durationSec) {
      current = c;
      next = sorted[Math.min(sorted.length - 1, i + 1)];
      break;
    }
  }
  const localT = clamp((t - current.startSec) / Math.max(0.01, current.durationSec), 0, 1);
  const blend = localT > 0.78 && current.id !== next.id ? shapeCurveAlpha((localT - 0.78) / 0.22, 'Smooth') : 0;
  return {
    activeCutId: current.id,
    position: [
      current.position[0] + (next.position[0] - current.position[0]) * blend,
      current.position[1] + (next.position[1] - current.position[1]) * blend,
      current.position[2] + (next.position[2] - current.position[2]) * blend,
    ],
    lookAt: [
      current.lookAt[0] + (next.lookAt[0] - current.lookAt[0]) * blend,
      current.lookAt[1] + (next.lookAt[1] - current.lookAt[1]) * blend,
      current.lookAt[2] + (next.lookAt[2] - current.lookAt[2]) * blend,
    ],
    fov: current.fov + (next.fov - current.fov) * blend,
  };
}

export interface GltfRigMetadata {
  bones: SkeletonBoneDef[];
  morphTargetNames: string[];
  morphTargetWeights: Record<string, number>;
  clipNames: string[];
  skinnedMeshCount: number;
}

export function extractGltfRigMetadata(
  root: THREE.Object3D,
  clips: readonly THREE.AnimationClip[] = [],
): GltfRigMetadata {
  const boneIndexByObj = new Map<THREE.Object3D, number>();
  const boneObjs: THREE.Bone[] = [];
  const morphNamesSet = new Set<string>();
  const morphTargetWeights: Record<string, number> = {};
  let skinnedMeshCount = 0;

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      boneIndexByObj.set(obj, boneObjs.length);
      boneObjs.push(obj as THREE.Bone);
    }
    const mesh = obj as THREE.Mesh & THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) {
      skinnedMeshCount += 1;
    }
    if (mesh.morphTargetDictionary) {
      for (const [name, idx] of Object.entries(mesh.morphTargetDictionary)) {
        morphNamesSet.add(name);
        if (morphTargetWeights[name] === undefined) {
          morphTargetWeights[name] = mesh.morphTargetInfluences?.[idx] ?? 0;
        }
      }
    }
  });

  const bones: SkeletonBoneDef[] = boneObjs.map((bone) => {
    const parentIdx = bone.parent && boneIndexByObj.has(bone.parent)
      ? boneIndexByObj.get(bone.parent)!
      : -1;
    return {
      name: bone.name || `Bone_${boneIndexByObj.get(bone)}`,
      parentIndex: parentIdx,
      bindPosition: [bone.position.x, bone.position.y, bone.position.z],
    };
  });

  return {
    bones,
    morphTargetNames: [...morphNamesSet],
    morphTargetWeights,
    clipNames: clips.map((c) => c.name || 'Clip').filter(Boolean),
    skinnedMeshCount,
  };
}

export function computeBlendTree1DWeights(
  entries: readonly BlendTree1DEntry[],
  param: number,
): Array<{ clipName: string; weight: number }> {
  if (entries.length === 0) return [];
  const sorted = [...entries].sort((a, b) => a.threshold - b.threshold);
  if (sorted.length === 1 || param <= sorted[0].threshold) {
    return [{ clipName: sorted[0].clipName, weight: 1 }];
  }
  const last = sorted[sorted.length - 1];
  if (param >= last.threshold) {
    return [{ clipName: last.clipName, weight: 1 }];
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (param >= a.threshold && param <= b.threshold) {
      const span = Math.max(1e-5, b.threshold - a.threshold);
      const wb = clamp((param - a.threshold) / span, 0, 1);
      const wa = 1 - wb;
      if (a.clipName === b.clipName) {
        return [{ clipName: a.clipName, weight: 1 }];
      }
      return [
        { clipName: a.clipName, weight: wa },
        { clipName: b.clipName, weight: wb },
      ];
    }
  }
  return [{ clipName: sorted[0].clipName, weight: 1 }];
}

export function computeBlendTree2DWeights(
  entries: readonly BlendTree2DEntry[],
  paramX: number,
  paramY: number,
): Array<{ clipName: string; weight: number }> {
  if (entries.length === 0) return [];
  if (entries.length === 1) return [{ clipName: entries[0].clipName, weight: 1 }];

  for (const e of entries) {
    if (Math.hypot(paramX - e.position[0], paramY - e.position[1]) < 1e-4) {
      return [{ clipName: e.clipName, weight: 1 }];
    }
  }

  let total = 0;
  const raw = entries.map((e) => {
    const d2 =
      (paramX - e.position[0]) * (paramX - e.position[0]) +
      (paramY - e.position[1]) * (paramY - e.position[1]);
    const w = 1 / Math.max(1e-5, d2);
    total += w;
    return { clipName: e.clipName, w };
  });

  const merged = new Map<string, number>();
  for (const r of raw) {
    merged.set(r.clipName, (merged.get(r.clipName) ?? 0) + r.w / total);
  }
  return [...merged.entries()].map(([clipName, weight]) => ({ clipName, weight }));
}

export type BonePoseMap = Record<string, { position: Vec3; rotation: Vec3; scale: Vec3 }>;

export function isBoneInAvatarMask(
  boneName: string,
  maskBones: readonly string[],
  skeletonBones?: readonly SkeletonBoneDef[],
): boolean {
  if (!maskBones || maskBones.length === 0) return true;
  if (maskBones.includes(boneName)) return true;
  if (!skeletonBones || skeletonBones.length === 0) return false;

  const idxByName = new Map<string, number>();
  skeletonBones.forEach((b, idx) => idxByName.set(b.name, idx));
  let cur = idxByName.get(boneName) ?? -1;
  let guard = 0;
  while (cur >= 0 && guard < 64) {
    const b = skeletonBones[cur];
    if (maskBones.includes(b.name)) return true;
    cur = b.parentIndex;
    guard++;
  }
  return false;
}

export function evaluateAnimationLayers(
  basePose: BonePoseMap,
  layers: readonly AnimationLayerDef[],
  layerPosesByLayerId: Record<string, BonePoseMap>,
  skeletonBones?: readonly SkeletonBoneDef[],
): BonePoseMap {
  const result: BonePoseMap = {};
  for (const [boneName, pose] of Object.entries(basePose)) {
    result[boneName] = {
      position: [...pose.position] as Vec3,
      rotation: [...pose.rotation] as Vec3,
      scale: [...pose.scale] as Vec3,
    };
  }

  for (const layer of layers) {
    if (!layer.enabled || layer.weight <= 1e-4) continue;
    const w = clamp(layer.weight, 0, 1);
    const layerPose = layerPosesByLayerId[layer.id];
    if (!layerPose) continue;

    for (const [boneName, src] of Object.entries(layerPose)) {
      if (!isBoneInAvatarMask(boneName, layer.avatarMaskBones, skeletonBones)) continue;
      const dst = result[boneName] ?? {
        position: [0, 0, 0] as Vec3,
        rotation: [0, 0, 0] as Vec3,
        scale: [1, 1, 1] as Vec3,
      };
      if (layer.blendMode === 'Additive') {
        result[boneName] = {
          position: [
            dst.position[0] + src.position[0] * w,
            dst.position[1] + src.position[1] * w,
            dst.position[2] + src.position[2] * w,
          ],
          rotation: [
            dst.rotation[0] + src.rotation[0] * w,
            dst.rotation[1] + src.rotation[1] * w,
            dst.rotation[2] + src.rotation[2] * w,
          ],
          scale: [
            dst.scale[0] * (1 + (src.scale[0] - 1) * w),
            dst.scale[1] * (1 + (src.scale[1] - 1) * w),
            dst.scale[2] * (1 + (src.scale[2] - 1) * w),
          ],
        };
      } else {
        result[boneName] = {
          position: [
            dst.position[0] + (src.position[0] - dst.position[0]) * w,
            dst.position[1] + (src.position[1] - dst.position[1]) * w,
            dst.position[2] + (src.position[2] - dst.position[2]) * w,
          ],
          rotation: [
            lerpAngleDegShortest(dst.rotation[0], src.rotation[0], w),
            lerpAngleDegShortest(dst.rotation[1], src.rotation[1], w),
            lerpAngleDegShortest(dst.rotation[2], src.rotation[2], w),
          ],
          scale: [
            dst.scale[0] + (src.scale[0] - dst.scale[0]) * w,
            dst.scale[1] + (src.scale[1] - dst.scale[1]) * w,
            dst.scale[2] + (src.scale[2] - dst.scale[2]) * w,
          ],
        };
      }
    }
  }
  return result;
}

export interface FootIKSolveResult {
  pelvisOffsetY: number;
  leftFootWorld: Vec3;
  rightFootWorld: Vec3;
  leftKneeWorld: Vec3;
  rightKneeWorld: Vec3;
  spinePitchDeg: number;
}

export function solveFootIKForCharacter(
  entityPos: Vec3,
  entityYawDeg: number,
  scene?: SceneDocument,
  legLength = 0.92,
  hipHalfWidth = 0.16,
  strideOffset = 0,
): FootIKSolveResult {
  const yawRad = (entityYawDeg * Math.PI) / 180;
  const rightX = Math.cos(yawRad);
  const rightZ = -Math.sin(yawRad);
  const fwdX = Math.sin(yawRad);
  const fwdZ = Math.cos(yawRad);

  const lx = entityPos[0] - rightX * hipHalfWidth + fwdX * strideOffset;
  const lz = entityPos[2] - rightZ * hipHalfWidth + fwdZ * strideOffset;
  const rx = entityPos[0] + rightX * hipHalfWidth - fwdX * strideOffset;
  const rz = entityPos[2] + rightZ * hipHalfWidth - fwdZ * strideOffset;

  const ly = terrainHeightAt(lx, lz, scene);
  const ry = terrainHeightAt(rx, rz, scene);
  const minFootY = Math.min(ly, ry);
  const hipDefaultY = entityPos[1] + legLength * 0.92;
  const desiredHipY = Math.min(hipDefaultY, minFootY + legLength * 0.9);
  const pelvisOffsetY = desiredHipY - hipDefaultY;

  const fb = solveFullBodyIK(
    [entityPos[0], desiredHipY, entityPos[2]],
    [lx, ly, lz],
    [rx, ry, rz],
    legLength,
    entityYawDeg,
  );
  return {
    pelvisOffsetY,
    leftFootWorld: fb.leftFootPos,
    rightFootWorld: fb.rightFootPos,
    leftKneeWorld: fb.leftKneePos,
    rightKneeWorld: fb.rightKneePos,
    spinePitchDeg: fb.spinePitchDeg,
  };
}

export function solveHandIK(
  shoulderPos: Vec3,
  elbowPos: Vec3,
  handPos: Vec3,
  targetPos: Vec3,
  poleVector: Vec3 = [0, 0, -1],
): TwoBoneIKResult {
  return solveTwoBoneIK(shoulderPos, elbowPos, handPos, targetPos, poleVector);
}

const DEFAULT_HUMANOID_RAGDOLL_BONES: RagdollBoneDef[] = [
  { id: 'rag_pelvis', boneName: 'Hips', parentBoneName: null, shape: 'Box', radius: 0.18, length: 0.24, mass: 14, offset: [0, 0.95, 0], jointType: 'BallSocket', minAngleDeg: -35, maxAngleDeg: 35 },
  { id: 'rag_spine', boneName: 'Spine', parentBoneName: 'Hips', shape: 'Capsule', radius: 0.16, length: 0.42, mass: 16, offset: [0, 1.25, 0], jointType: 'BallSocket', minAngleDeg: -40, maxAngleDeg: 40 },
  { id: 'rag_head', boneName: 'Head', parentBoneName: 'Spine', shape: 'Sphere', radius: 0.13, length: 0.24, mass: 5, offset: [0, 1.62, 0], jointType: 'BallSocket', minAngleDeg: -45, maxAngleDeg: 45 },
  { id: 'rag_l_arm', boneName: 'LeftArm', parentBoneName: 'Spine', shape: 'Capsule', radius: 0.065, length: 0.3, mass: 3, offset: [-0.26, 1.38, 0], jointType: 'BallSocket', minAngleDeg: -85, maxAngleDeg: 85 },
  { id: 'rag_l_forearm', boneName: 'LeftForeArm', parentBoneName: 'LeftArm', shape: 'Capsule', radius: 0.055, length: 0.28, mass: 2.2, offset: [-0.26, 1.1, 0], jointType: 'Hinge', minAngleDeg: 0, maxAngleDeg: 135 },
  { id: 'rag_r_arm', boneName: 'RightArm', parentBoneName: 'Spine', shape: 'Capsule', radius: 0.065, length: 0.3, mass: 3, offset: [0.26, 1.38, 0], jointType: 'BallSocket', minAngleDeg: -85, maxAngleDeg: 85 },
  { id: 'rag_r_forearm', boneName: 'RightForeArm', parentBoneName: 'RightArm', shape: 'Capsule', radius: 0.055, length: 0.28, mass: 2.2, offset: [0.26, 1.1, 0], jointType: 'Hinge', minAngleDeg: 0, maxAngleDeg: 135 },
  { id: 'rag_l_leg', boneName: 'LeftUpLeg', parentBoneName: 'Hips', shape: 'Capsule', radius: 0.085, length: 0.42, mass: 7.5, offset: [-0.12, 0.68, 0], jointType: 'BallSocket', minAngleDeg: -80, maxAngleDeg: 70 },
  { id: 'rag_l_shin', boneName: 'LeftLeg', parentBoneName: 'LeftUpLeg', shape: 'Capsule', radius: 0.07, length: 0.42, mass: 5, offset: [-0.12, 0.26, 0], jointType: 'Hinge', minAngleDeg: -130, maxAngleDeg: 0 },
  { id: 'rag_r_leg', boneName: 'RightUpLeg', parentBoneName: 'Hips', shape: 'Capsule', radius: 0.085, length: 0.42, mass: 7.5, offset: [0.12, 0.68, 0], jointType: 'BallSocket', minAngleDeg: -80, maxAngleDeg: 70 },
  { id: 'rag_r_shin', boneName: 'RightLeg', parentBoneName: 'RightUpLeg', shape: 'Capsule', radius: 0.07, length: 0.42, mass: 5, offset: [0.12, 0.26, 0], jointType: 'Hinge', minAngleDeg: -130, maxAngleDeg: 0 },
];

export function generateHumanoidRagdoll(
  entity: EntityData,
  skeletonBones?: readonly SkeletonBoneDef[],
): RagdollConfig {
  const srcBones = skeletonBones && skeletonBones.length > 0
    ? skeletonBones
    : entity.animator?.skeletonBones;
  let bones: RagdollBoneDef[];

  if (srcBones && srcBones.length >= 3) {
    bones = srcBones.slice(0, 24).map((b, idx) => {
      const parentName =
        b.parentIndex >= 0 && b.parentIndex < srcBones.length ? srcBones[b.parentIndex].name : null;
      const isHinge = /knee|leg|elbow|forearm|shin|calf/i.test(b.name);
      const isHead = /head|skull/i.test(b.name);
      const isRoot = parentName === null;
      return {
        id: `rag_${idx}_${b.name.replace(/[^a-zA-Z0-9]/g, '')}`,
        boneName: b.name,
        parentBoneName: parentName,
        shape: isHead ? 'Sphere' : isRoot ? 'Box' : 'Capsule',
        radius: isHead ? 0.13 : isRoot ? 0.17 : 0.075,
        length: isRoot ? 0.24 : 0.34,
        mass: isRoot ? 14 : isHead ? 5 : 4.5,
        offset: b.bindPosition ? ([...b.bindPosition] as Vec3) : [0, 0.9, 0],
        jointType: isHinge ? 'Hinge' : 'BallSocket',
        minAngleDeg: isHinge ? -120 : -55,
        maxAngleDeg: isHinge ? 120 : 55,
      };
    });
  } else {
    const sy = Math.max(0.4, entity.transform.scale[1] || 1);
    bones = DEFAULT_HUMANOID_RAGDOLL_BONES.map((b) => ({
      ...b,
      offset: [b.offset[0] * sy, b.offset[1] * sy, b.offset[2] * sy],
      length: b.length * sy,
    }));
  }

  return {
    enabled: true,
    activeRagdoll: true,
    knockedOut: false,
    stiffness: 180,
    damping: 18,
    knockoutImpulseThreshold: 12,
    bones,
  };
}

export interface ActiveRagdollBoneRuntime {
  boneName: string;
  angleDeg: Vec3;
  angularVelDeg: Vec3;
}

export interface ActiveRagdollRuntimeState {
  knockedOut: boolean;
  bones: Record<string, ActiveRagdollBoneRuntime>;
}

export function createActiveRagdollState(config: RagdollConfig): ActiveRagdollRuntimeState {
  const bones: Record<string, ActiveRagdollBoneRuntime> = {};
  for (const b of config.bones) {
    bones[b.boneName] = {
      boneName: b.boneName,
      angleDeg: [0, 0, 0],
      angularVelDeg: [0, 0, 0],
    };
  }
  return { knockedOut: Boolean(config.knockedOut), bones };
}

export function stepActiveRagdoll(
  state: ActiveRagdollRuntimeState,
  config: RagdollConfig,
  targetAnglesDeg: Record<string, Vec3>,
  externalImpulse: number,
  dt: number,
  impulseDir: Vec3 = [1, 0, 0],
): ActiveRagdollRuntimeState {
  if (externalImpulse >= config.knockoutImpulseThreshold) {
    state.knockedOut = true;
  }
  const h = Math.min(0.033, Math.max(0, dt));
  if (h <= 0) return state;

  const activeGain = state.knockedOut || !config.activeRagdoll ? 0 : Math.max(0, config.stiffness);
  const damping = Math.max(0.5, config.damping);
  const dirLen = Math.hypot(impulseDir[0], impulseDir[1], impulseDir[2]);
  const dirNorm: Vec3 = dirLen > 1e-4
    ? [impulseDir[0] / dirLen, impulseDir[1] / dirLen, impulseDir[2] / dirLen]
    : [1, 0, 0];

  for (const def of config.bones) {
    const rt = state.bones[def.boneName] ?? {
      boneName: def.boneName,
      angleDeg: [0, 0, 0],
      angularVelDeg: [0, 0, 0],
    };
    const target = targetAnglesDeg[def.boneName] ?? [0, 0, 0];
    const sagGravity = state.knockedOut || !config.activeRagdoll ? 42 : 4;
    for (let k = 0; k < 3; k++) {
      const pdTorque = activeGain > 0 ? (target[k] - rt.angleDeg[k]) * activeGain : 0;
      const dampTorque = -rt.angularVelDeg[k] * damping;
      const gravTorque = k === 0 ? sagGravity : 0;
      const impactKick = externalImpulse > 0.1 ? externalImpulse * 8 * dirNorm[k] : 0;
      const accel = (pdTorque + dampTorque + gravTorque + impactKick) / Math.max(0.5, def.mass);
      rt.angularVelDeg[k] += accel * h;
      rt.angleDeg[k] = clamp(rt.angleDeg[k] + rt.angularVelDeg[k] * h, def.minAngleDeg, def.maxAngleDeg);
    }
    state.bones[def.boneName] = rt;
  }
  return state;
}

export interface SequencerEvaluationResult {
  cameraPose: { position: Vec3; lookAt: Vec3; fov: number } | null;
  triggeredAudio: SequencerTrackItem[];
  triggeredParticles: SequencerTrackItem[];
  triggeredEvents: SequencerTrackItem[];
}

export function evaluateSequencerTimeline(
  tracks: readonly SequencerTrackItem[],
  timeSec: number,
  prevTimeSec: number,
): SequencerEvaluationResult {
  const dolly = tracks
    .filter((t) => t.type === 'CameraDolly')
    .sort((a, b) => a.timeSec - b.timeSec);

  let cameraPose: { position: Vec3; lookAt: Vec3; fov: number } | null = null;
  if (dolly.length === 1) {
    const d = dolly[0];
    cameraPose = {
      position: [...(d.position ?? [0, 3, 8])] as Vec3,
      lookAt: [...(d.lookAt ?? [0, 0.5, 0])] as Vec3,
      fov: d.fov ?? 55,
    };
  } else if (dolly.length > 1) {
    const t = clamp(timeSec, dolly[0].timeSec, dolly[dolly.length - 1].timeSec);
    let a = dolly[0];
    let b = dolly[dolly.length - 1];
    for (let i = 0; i < dolly.length - 1; i++) {
      if (t >= dolly[i].timeSec && t <= dolly[i + 1].timeSec) {
        a = dolly[i];
        b = dolly[i + 1];
        break;
      }
    }
    const span = Math.max(1e-4, b.timeSec - a.timeSec);
    const alpha = shapeCurveAlpha((t - a.timeSec) / span, b.curveMode ?? 'Bezier');
    const pa = a.position ?? [0, 3, 8];
    const pb = b.position ?? [0, 3, 8];
    const la = a.lookAt ?? [0, 0.5, 0];
    const lb = b.lookAt ?? [0, 0.5, 0];
    cameraPose = {
      position: [
        pa[0] + (pb[0] - pa[0]) * alpha,
        pa[1] + (pb[1] - pa[1]) * alpha,
        pa[2] + (pb[2] - pa[2]) * alpha,
      ],
      lookAt: [
        la[0] + (lb[0] - la[0]) * alpha,
        la[1] + (lb[1] - la[1]) * alpha,
        la[2] + (lb[2] - la[2]) * alpha,
      ],
      fov: (a.fov ?? 55) + ((b.fov ?? 55) - (a.fov ?? 55)) * alpha,
    };
  }

  const triggeredAudio: SequencerTrackItem[] = [];
  const triggeredParticles: SequencerTrackItem[] = [];
  const triggeredEvents: SequencerTrackItem[] = [];

  for (const item of tracks) {
    if (item.type === 'CameraDolly') continue;
    const crossed =
      timeSec >= prevTimeSec
        ? item.timeSec >= prevTimeSec && item.timeSec < timeSec
        : item.timeSec >= prevTimeSec || item.timeSec < timeSec;
    if (!crossed) continue;
    if (item.type === 'Audio') triggeredAudio.push(item);
    else if (item.type === 'Particle') triggeredParticles.push(item);
    else if (item.type === 'Event') triggeredEvents.push(item);
  }

  return { cameraPose, triggeredAudio, triggeredParticles, triggeredEvents };
}


