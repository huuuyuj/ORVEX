import { terrainHeightAt } from './physicsWorld';
import { ScriptInputState } from './csharpRuntime';
import {
  AnimationCurveMode,
  AnimatorComponent,
  EntityKeyframe,
  SceneDocument,
  Vec3,
} from './types';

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

  let a = sorted[0];
  let b = sorted[sorted.length - 1];
  for (let i = 0; i < sorted.length - 1; i++) {
    if (t >= sorted[i].time && t <= sorted[i + 1].time) {
      a = sorted[i];
      b = sorted[i + 1];
      break;
    }
  }

  const span = Math.max(1e-5, b.time - a.time);
  const alpha = shapeCurveAlpha((t - a.time) / span, b.curveMode ?? defaultCurveMode);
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

  return {
    time: t,
    position: lerp3(a.position, b.position),
    rotation: lerpRot3(a.rotation, b.rotation),
    scale: lerp3(a.scale, b.scale),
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
    rotation: lerp3(sA.rotation, sB.rotation),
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
  const rot: Vec3 = [0, 0, 0];
  const scl: Vec3 = [0, 0, 0];
  nodes.forEach((node, idx) => {
    const s = sampleAnimationClip(node.clip, timeSec, curveMode);
    const nw = weights[idx] / weightSum;
    for (let k = 0; k < 3; k++) {
      pos[k] += s.position[k] * nw;
      rot[k] += s.rotation[k] * nw;
      scl[k] += s.scale[k] * nw;
    }
  });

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
  const minDist = Math.abs(l1 - l2) + 1e-3;
  const maxDist = l1 + l2 - 1e-3;
  const dist = clamp(rawDist, minDist, maxDist);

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
export function solveLookAtIK(headPos: Vec3, targetPos: Vec3, currentRot: Vec3 = [0, 0, 0], weight = 1): Vec3 {
  const w = clamp(weight, 0, 1);
  const dx = targetPos[0] - headPos[0];
  const dy = targetPos[1] - headPos[1];
  const dz = targetPos[2] - headPos[2];
  const horiz = Math.max(1e-4, Math.hypot(dx, dz));
  const desiredYaw = (Math.atan2(dx, dz) * 180) / Math.PI;
  const desiredPitch = (-Math.atan2(dy, horiz) * 180) / Math.PI;
  return [
    currentRot[0] + (desiredPitch - currentRot[0]) * w,
    currentRot[1] + (desiredYaw - currentRot[1]) * w,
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
    if (dt <= 0) return this.getPosition();
    const k = Math.max(1, stiffness);
    const c = Math.max(0.1, damping);
    const subSteps = 2;
    const h = Math.min(0.03, dt) / subSteps;

    for (let s = 0; s < subSteps; s++) {
      for (let i = 0; i < 3; i++) {
        const force = (targetPos[i] - this.position[i]) * k - this.velocity[i] * c;
        this.velocity[i] += force * h;
        this.position[i] += this.velocity[i] * h;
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

export class AnimationSystem {
  private springs = new Map<string, SecondarySpringSolver>();
  private eventQueue: TriggeredAnimationEvent[] = [];
  private prevNormTime = new Map<string, number>();

  public reset(): void {
    this.springs.clear();
    this.eventQueue = [];
    this.prevNormTime.clear();
  }

  public drainTriggeredEvents(): TriggeredAnimationEvent[] {
    const out = this.eventQueue;
    this.eventQueue = [];
    return out;
  }

  public previewPoseAtTime(scene: SceneDocument, timeSec: number): void {
    for (const entity of scene.entities) {
      if (!entity.active || !entity.animator || !entity.animator.enabled) continue;
      if (entity.animator.keyframes && entity.animator.keyframes.length > 0) {
        const sample = sampleEntityKeyframes(
          entity.animator.keyframes,
          timeSec,
          entity.animator.curveMode ?? 'Linear',
          true,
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

    // 1. CharacterController movement + Animator state machine drive + Keyframes + IK + Spring
    for (const entity of scene.entities) {
      if (!entity.active) continue;

      if (entity.characterController && entity.characterController.enabled) {
        const cc = entity.characterController;
        const speedMul = input.shift ? cc.sprintMultiplier : 1.0;
        let moveX = 0;
        let moveZ = 0;
        if (input.w) moveZ -= 1;
        if (input.s) moveZ += 1;
        if (input.a) moveX -= 1;
        if (input.d) moveX += 1;

        const len = Math.hypot(moveX, moveZ);
        if (len > 1e-4) {
          moveX /= len;
          moveZ /= len;
          const v = cc.moveSpeed * speedMul;
          entity.transform.position[0] += moveX * v * dt;
          entity.transform.position[2] += moveZ * v * dt;
          const targetYaw = (Math.atan2(moveX, moveZ) * 180) / Math.PI;
          entity.transform.rotation[1] = targetYaw;
        }

        const groundY = terrainHeightAt(
          entity.transform.position[0],
          entity.transform.position[2],
          scene,
        );
        const minEntityY = groundY + cc.height * 0.5;

        if (!cc.moveVelocity) cc.moveVelocity = [0, 0, 0];
        if (entity.transform.position[1] <= minEntityY + 0.03) {
          cc.grounded = true;
          entity.transform.position[1] = minEntityY;
          if (cc.moveVelocity[1] < 0) cc.moveVelocity[1] = 0;
          if (input.space) {
            cc.moveVelocity[1] = cc.jumpForce;
            cc.grounded = false;
          }
        } else {
          cc.grounded = false;
          cc.moveVelocity[1] -= 9.81 * dt;
        }
        entity.transform.position[1] += cc.moveVelocity[1] * dt;
        if (entity.transform.position[1] < minEntityY) {
          entity.transform.position[1] = minEntityY;
          cc.moveVelocity[1] = 0;
          cc.grounded = true;
        }

        if (entity.animator && entity.animator.enabled) {
          if (!entity.animator.parameters) entity.animator.parameters = {};
          entity.animator.parameters.Speed = len > 0.01 ? cc.moveSpeed * speedMul : 0;
          entity.animator.parameters.IsGrounded = cc.grounded;
          if (!entity.animator.transitions || entity.animator.transitions.length === 0) {
            this.updateAnimatorFromMotion(entity.animator, len > 0.01, input.shift, !cc.grounded);
          }
        }
      }

      if (entity.animator && entity.animator.enabled) {
        evaluateAnimatorStateMachineStep(entity.animator, dt);
      }

      if (entity.animator && entity.animator.enabled && entity.animator.playing) {
        const prevT = this.prevNormTime.get(entity.id) ?? entity.animator.normalizedTime;
        const nextT = (entity.animator.normalizedTime + dt * entity.animator.speed) % 1.0;
        entity.animator.normalizedTime = nextT;
        this.prevNormTime.set(entity.id, nextT);

        // Fire timeline animation events crossed during this frame
        if (entity.animator.events && entity.animator.events.length > 0) {
          const clipDur = 5.0;
          const prevSec = prevT * clipDur;
          const nextSec = nextT * clipDur;
          for (const ev of entity.animator.events) {
            const crossed =
              nextSec >= prevSec
                ? ev.time >= prevSec && ev.time < nextSec
                : ev.time >= prevSec || ev.time < nextSec;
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

        if (entity.animator.keyframes && entity.animator.keyframes.length > 0) {
          const sample = sampleEntityKeyframes(
            entity.animator.keyframes,
            elapsedSec * entity.animator.speed,
            entity.animator.curveMode ?? 'Linear',
            true,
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

        if (entity.animator.springMotionEnabled) {
          let solver = this.springs.get(entity.id);
          if (!solver) {
            solver = new SecondarySpringSolver(entity.transform.position);
            this.springs.set(entity.id, solver);
          }
          const damped = solver.step(
            entity.transform.position,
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
): FullBodyIKPose {
  const minFootY = Math.min(leftFootTarget[1], rightFootTarget[1]);
  const pelvisY = Math.max(rootPos[1] - 0.15, minFootY + legLength * 0.85);
  const pelvisPos: Vec3 = [rootPos[0], pelvisY, rootPos[2]];

  const leftHip: Vec3 = [pelvisPos[0] - 0.14, pelvisPos[1], pelvisPos[2]];
  const rightHip: Vec3 = [pelvisPos[0] + 0.14, pelvisPos[1], pelvisPos[2]];
  const leftKneeGuess: Vec3 = [leftHip[0], leftHip[1] - legLength * 0.5, leftHip[2] + 0.12];
  const rightKneeGuess: Vec3 = [rightHip[0], rightHip[1] - legLength * 0.5, rightHip[2] + 0.12];

  const leftIk = solveTwoBoneIK(leftHip, leftKneeGuess, [leftHip[0], leftHip[1] - legLength, leftHip[2]], leftFootTarget, [0, 0, 1]);
  const rightIk = solveTwoBoneIK(rightHip, rightKneeGuess, [rightHip[0], rightHip[1] - legLength, rightHip[2]], rightFootTarget, [0, 0, 1]);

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

