import type {
  AnimationEventMarker,
  AnimatorComponent,
  EntityData,
  SceneCameraCut,
  SceneDocument,
  Vec3,
} from '../../core/types';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

// ============================================================================
// #31 Skeletal Clip Crossfade State Calculator
// ============================================================================

export interface CrossfadeBlendPlan {
  fromClip: string | null;
  toClip: string;
  fadeDurationSec: number;
  fromWeight: number;
  toWeight: number;
}

export function computeSkeletalCrossfadePlan(
  animator: AnimatorComponent,
  targetClip: string,
  elapsedInTransitionSec: number,
): CrossfadeBlendPlan {
  const duration = Math.max(0.05, animator.crossFadeDuration ?? 0.22);
  const t = clamp01(elapsedInTransitionSec / duration);
  const smoothT = t * t * (3 - 2 * t);
  return {
    fromClip: animator.previousState && animator.previousState !== targetClip ? animator.previousState : null,
    toClip: targetClip,
    fadeDurationSec: duration,
    fromWeight: Number((1 - smoothT).toFixed(3)),
    toWeight: Number(smoothT.toFixed(3)),
  };
}

// ============================================================================
// #32 Runtime Foot IK & Look-At Aim Solver (Data-Driven Bone Adjustments)
// ============================================================================

export interface BoneLookAtResult {
  yawRad: number;
  pitchRad: number;
  clamped: boolean;
}

export function solveHeadLookAtAngles(
  headPos: Vec3,
  characterForwardYawDeg: number,
  targetPos: Vec3,
  maxAngleDeg = 65,
  weight = 1.0,
): BoneLookAtResult {
  const dx = targetPos[0] - headPos[0];
  const dy = targetPos[1] - headPos[1];
  const dz = targetPos[2] - headPos[2];
  const horiz = Math.hypot(dx, dz) || 1e-4;
  const worldYawDeg = (Math.atan2(dx, dz) * 180) / Math.PI;
  let relYawDeg = ((worldYawDeg - characterForwardYawDeg + 540) % 360) - 180;
  let pitchDeg = (Math.atan2(dy, horiz) * 180) / Math.PI;

  const limit = Math.max(5, Math.min(120, maxAngleDeg));
  const clamped = Math.abs(relYawDeg) > limit || Math.abs(pitchDeg) > limit * 0.7;
  relYawDeg = Math.max(-limit, Math.min(limit, relYawDeg));
  pitchDeg = Math.max(-limit * 0.7, Math.min(limit * 0.7, pitchDeg));

  const w = clamp01(weight);
  return {
    yawRad: ((relYawDeg * w) * Math.PI) / 180,
    pitchRad: ((pitchDeg * w) * Math.PI) / 180,
    clamped,
  };
}

// ============================================================================
// #33 Morph Target & Amplitude Lip-Sync Driver
// ============================================================================

export function computeLipSyncMorphWeights(
  audioRmsLevel: number,
  timeSec: number,
  activePhonemeBoost = 0,
): Record<string, number> {
  const energy = clamp01(audioRmsLevel * 3.4 + activePhonemeBoost);
  const jawOpen = clamp01(energy * (0.65 + 0.35 * Math.sin(timeSec * 18)));
  const mouthSmile = clamp01(energy * 0.4 * (0.5 + 0.5 * Math.cos(timeSec * 11)));
  const mouthOh = clamp01(energy * 0.5 * (0.5 + 0.5 * Math.sin(timeSec * 9 + 1.1)));
  const blink = Math.sin(timeSec * 1.45) > 0.985 ? 1 : 0;
  return {
    jawOpen: Number(jawOpen.toFixed(3)),
    mouthSmile: Number(mouthSmile.toFixed(3)),
    mouthOh: Number(mouthOh.toFixed(3)),
    eyeBlink: blink,
  };
}

// ============================================================================
// #34 Active Ragdoll Joint Spec & Knockdown Transition Solver
// ============================================================================

export interface ActiveRagdollStepResult {
  knockedOut: boolean;
  poseRecoveryAlpha: number;
  jointStiffness: number;
}

export class ActiveRagdollController {
  private knockedTimers = new Map<string, number>();

  applyImpulse(entity: EntityData, impulseMagnitude: number): ActiveRagdollStepResult {
    const rag = entity.animator?.ragdoll;
    if (!rag || !rag.enabled) {
      return { knockedOut: false, poseRecoveryAlpha: 1, jointStiffness: 0 };
    }
    if (impulseMagnitude >= (rag.knockoutImpulseThreshold || 12)) {
      rag.knockedOut = true;
      this.knockedTimers.set(entity.id, 2.5);
    }
    return {
      knockedOut: Boolean(rag.knockedOut),
      poseRecoveryAlpha: rag.knockedOut ? 0.15 : 1.0,
      jointStiffness: rag.knockedOut ? rag.stiffness * 0.15 : rag.stiffness,
    };
  }

  step(entity: EntityData, dt: number): ActiveRagdollStepResult {
    const rag = entity.animator?.ragdoll;
    if (!rag || !rag.enabled) {
      return { knockedOut: false, poseRecoveryAlpha: 1, jointStiffness: 0 };
    }
    const rem = this.knockedTimers.get(entity.id) ?? 0;
    if (rem > 0) {
      const next = Math.max(0, rem - dt);
      this.knockedTimers.set(entity.id, next);
      if (next <= 0) {
        rag.knockedOut = false;
      }
    }
    const knocked = Boolean(rag.knockedOut);
    return {
      knockedOut: knocked,
      poseRecoveryAlpha: knocked ? 0.15 : clamp01(rag.activeRagdoll ? 0.85 : 1),
      jointStiffness: knocked ? rag.stiffness * 0.18 : rag.stiffness,
    };
  }
}

// ============================================================================
// #35 Vehicle Audio Engine RPM & Skid Telemetry Helper
// ============================================================================

export function computeVehicleRpmAndSkid(
  speedMs: number,
  throttle: number,
  steer: number,
  brakeActive: boolean,
): { rpm: number; shouldEmitSkid: boolean; slipIntensity: number } {
  const absSpeed = Math.abs(speedMs);
  const baseRpm = 850 + absSpeed * 165 + Math.abs(throttle) * 1400;
  const rpm = Math.min(7200, Math.round(baseRpm));
  const slipIntensity = clamp01(
    (brakeActive && absSpeed > 3.5 ? 0.85 : 0) +
      (Math.abs(steer) > 0.65 && absSpeed > 6.5 ? 0.55 : 0),
  );
  return {
    rpm,
    shouldEmitSkid: slipIntensity > 0.3,
    slipIntensity: Number(slipIntensity.toFixed(2)),
  };
}

// ============================================================================
// #36 Archimedes Water Buoyancy & Voronoi Destructible Fracture Solver
// ============================================================================

export function computeArchimedesBuoyancyForce(params: {
  entityY: number;
  entityScaleY: number;
  waterLevelY: number;
  mass: number;
  fluidDensityRatio?: number;
  verticalVelocity: number;
  gravity?: number;
}): { submergedFraction: number; upwardAcceleration: number } {
  const halfH = Math.max(0.1, params.entityScaleY * 0.5);
  const bottomY = params.entityY - halfH;
  const submergedDepth = Math.max(0, Math.min(params.entityScaleY, params.waterLevelY - bottomY));
  const submergedFraction = clamp01(submergedDepth / Math.max(0.1, params.entityScaleY));
  if (submergedFraction <= 0) {
    return { submergedFraction: 0, upwardAcceleration: 0 };
  }
  const g = Math.abs(params.gravity ?? 9.81);
  const densityRatio = Math.max(0.2, params.fluidDensityRatio ?? 1.65);
  const buoyantAccel = g * densityRatio * submergedFraction;
  const waterDrag = -params.verticalVelocity * 3.2 * submergedFraction;
  return {
    submergedFraction: Number(submergedFraction.toFixed(3)),
    upwardAcceleration: Number((buoyantAccel + waterDrag).toFixed(3)),
  };
}

export function spawnVoronoiFractureShards(
  sourceEntity: EntityData,
  impactPoint: Vec3,
  shardCount = 6,
): EntityData[] {
  const count = Math.max(3, Math.min(16, Math.round(shardCount)));
  const shards: EntityData[] = [];
  const basePos = sourceEntity.transform.position;
  const baseScale = sourceEntity.transform.scale;
  const massPerShard = Math.max(0.25, (sourceEntity.rigidbody?.mass ?? 2) / count);

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const r = 0.25 * Math.max(baseScale[0], baseScale[2]);
    const sx = Math.max(0.18, baseScale[0] * (0.35 + (i % 3) * 0.08));
    const sy = Math.max(0.18, baseScale[1] * (0.35 + ((i + 1) % 2) * 0.1));
    const sz = Math.max(0.18, baseScale[2] * 0.38);
    const px = basePos[0] + Math.cos(angle) * r;
    const py = basePos[1] + ((i % 3) - 1) * 0.18 * baseScale[1];
    const pz = basePos[2] + Math.sin(angle) * r;

    const dirX = px - impactPoint[0];
    const dirY = py - impactPoint[1] + 0.4;
    const dirZ = pz - impactPoint[2];
    const len = Math.hypot(dirX, dirY, dirZ) || 1;
    const speed = 4.2 + (i % 4) * 1.1;

    shards.push({
      id: `${sourceEntity.id}_shard_${i}_${Date.now().toString(36)}`,
      name: `${sourceEntity.name}_Shard_${i + 1}`,
      tag: 'FractureShard',
      active: true,
      parentId: null,
      transform: {
        position: [px, py, pz],
        rotation: [i * 22, (angle * 180) / Math.PI, i * 15],
        scale: [sx, sy, sz],
      },
      meshRenderer: sourceEntity.meshRenderer
        ? {
            ...sourceEntity.meshRenderer,
            meshType: 'Cube',
            meshAssetPath: '',
            sliceable: false,
          }
        : undefined,
      rigidbody: {
        enabled: true,
        bodyType: 'Dynamic',
        mass: massPerShard,
        drag: 0.15,
        useGravity: true,
        velocity: [(dirX / len) * speed, (dirY / len) * speed, (dirZ / len) * speed],
        angularVelocity: [i - 2, (i % 3) * 2, -i + 1],
      },
      collider: {
        enabled: true,
        shape: 'Box',
        size: [1, 1, 1],
        center: [0, 0, 0],
        radius: 0.5,
        height: 1,
        isTrigger: false,
      },
    });
  }
  return shards;
}

// ============================================================================
// #39 Animation Event Marker Dispatcher
// ============================================================================

export class AnimationEventDispatcher {
  private prevNormTimes = new Map<string, number>();

  reset(): void {
    this.prevNormTimes.clear();
  }

  collectTriggeredEvents(
    entityId: string,
    normalizedTime: number,
    events: AnimationEventMarker[] | undefined,
  ): AnimationEventMarker[] {
    if (!events || events.length === 0) return [];
    const cur = ((normalizedTime % 1) + 1) % 1;
    const prev = this.prevNormTimes.get(entityId);
    this.prevNormTimes.set(entityId, cur);
    if (prev === undefined) return [];

    const triggered: AnimationEventMarker[] = [];
    for (const ev of events) {
      const t = ((ev.time % 1) + 1) % 1;
      const wrapped = cur < prev;
      if ((!wrapped && t > prev && t <= cur) || (wrapped && (t > prev || t <= cur))) {
        triggered.push(ev);
      }
    }
    return triggered;
  }
}

// ============================================================================
// #40 Cinematic Cutscene Director Runtime
// ============================================================================

export interface CutsceneSample {
  active: boolean;
  cameraEntityId: string | null;
  fov: number;
  blendAlpha: number;
  fadeBlackAlpha: number;
  inputLocked: boolean;
}

export class CutsceneDirectorRuntime {
  private playing = false;
  private elapsedSec = 0;

  start(): void {
    this.playing = true;
    this.elapsedSec = 0;
  }

  stop(): void {
    this.playing = false;
    this.elapsedSec = 0;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  step(
    cuts: SceneCameraCut[] | undefined,
    scene: SceneDocument,
    dt: number,
  ): CutsceneSample {
    if (!this.playing || !cuts || cuts.length === 0) {
      return {
        active: false,
        cameraEntityId: null,
        fov: 60,
        blendAlpha: 0,
        fadeBlackAlpha: 0,
        inputLocked: false,
      };
    }

    this.elapsedSec += Math.max(0, dt);
    const sorted = [...cuts].sort((a, b) => a.timeSec - b.timeSec);
    const totalDuration = (sorted[sorted.length - 1]?.timeSec ?? 0) + 2.5;
    if (this.elapsedSec > totalDuration) {
      this.stop();
      return {
        active: false,
        cameraEntityId: null,
        fov: 60,
        blendAlpha: 0,
        fadeBlackAlpha: 0,
        inputLocked: false,
      };
    }

    let currentCut = sorted[0];
    for (const cut of sorted) {
      if (cut.timeSec <= this.elapsedSec) {
        currentCut = cut;
      }
    }
    const camEnt = scene.entities.find((e) => e.id === currentCut.cameraEntityId);
    const blendSec = Math.max(0.05, currentCut.blendSec ?? 0.5);
    const timeSinceCut = Math.max(0, this.elapsedSec - currentCut.timeSec);
    const rawT = clamp01(timeSinceCut / blendSec);
    const bezierT = rawT * rawT * (3 - 2 * rawT);

    // Fade in/out near very start and end of cutscene
    const fadeIn = this.elapsedSec < 0.35 ? 1 - this.elapsedSec / 0.35 : 0;
    const fadeOut =
      this.elapsedSec > totalDuration - 0.35
        ? (this.elapsedSec - (totalDuration - 0.35)) / 0.35
        : 0;

    return {
      active: true,
      cameraEntityId: currentCut.cameraEntityId,
      fov: currentCut.fov ?? camEnt?.camera?.fov ?? 60,
      blendAlpha: Number(bezierT.toFixed(3)),
      fadeBlackAlpha: Number(clamp01(Math.max(fadeIn, fadeOut)).toFixed(3)),
      inputLocked: true,
    };
  }
}
