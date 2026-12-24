import * as THREE from 'three';
import type {
  AnimationCurveMode,
  EntityData,
  EntityKeyframe,
  Vec3,
} from '../core/types';

// ============================================================================
// Wave 1 Animation Studio: SMPTE, Stepped Preview, Bezier Tangents,
// Pose Library, Mirror Pose, and Frustum/Distance Anim-LOD (Zero AI)
// ============================================================================

export type KeyframeChannelKey =
  | 'posX'
  | 'posY'
  | 'posZ'
  | 'rotX'
  | 'rotY'
  | 'rotZ'
  | 'scaleX'
  | 'scaleY'
  | 'scaleZ';

export type KeyframeTangentMode = 'Auto' | 'Flat' | 'Linear' | 'Free' | 'Step';

export interface KeyframeTangentHandle {
  /** Offset in seconds relative to the keyframe time (negative for in, positive for out). */
  dt: number;
  /** Offset in channel value units relative to the keyframe value. */
  dv: number;
}

export interface KeyframeChannelTangent {
  in: KeyframeTangentHandle;
  out: KeyframeTangentHandle;
  mode?: KeyframeTangentMode;
}

export type KeyframeTangentMap = Partial<Record<KeyframeChannelKey, KeyframeChannelTangent>>;

export type SteppedPreviewInterval = 1 | 2 | 3;

export const STANDARD_FPS_OPTIONS = [12, 24, 25, 30, 50, 60, 120] as const;

export interface ChannelMeta {
  key: KeyframeChannelKey;
  label: string;
  group: 'Position' | 'Rotation' | 'Scale';
  color: string;
  unit: string;
}

export const KEYFRAME_CHANNELS: readonly ChannelMeta[] = [
  { key: 'posX', label: 'Pos X', group: 'Position', color: '#ef4444', unit: 'm' },
  { key: 'posY', label: 'Pos Y', group: 'Position', color: '#22c55e', unit: 'm' },
  { key: 'posZ', label: 'Pos Z', group: 'Position', color: '#3b82f6', unit: 'm' },
  { key: 'rotX', label: 'Rot X', group: 'Rotation', color: '#f87171', unit: '°' },
  { key: 'rotY', label: 'Rot Y', group: 'Rotation', color: '#4ade80', unit: '°' },
  { key: 'rotZ', label: 'Rot Z', group: 'Rotation', color: '#60a5fa', unit: '°' },
  { key: 'scaleX', label: 'Scale X', group: 'Scale', color: '#fca5a5', unit: 'x' },
  { key: 'scaleY', label: 'Scale Y', group: 'Scale', color: '#86efac', unit: 'x' },
  { key: 'scaleZ', label: 'Scale Z', group: 'Scale', color: '#93c5fd', unit: 'x' },
] as const;

export interface PoseSnapshot {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  /** Optional per-bone local Euler rotations in degrees (XYZ). */
  boneRotations?: Record<string, Vec3>;
}

export interface PoseLibraryEntry extends PoseSnapshot {
  id: string;
  name: string;
  createdAt: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerpAngleDegShortest(aDeg: number, bDeg: number, alpha: number): number {
  let delta = (((bDeg - aDeg + 180) % 360) + 360) % 360 - 180;
  if (delta < -180) delta += 360;
  return aDeg + delta * clamp(alpha, 0, 1);
}

/** Format seconds into SMPTE HH:MM:SS:FF timecode using tabular-friendly two-digit segments. */
export function formatSmpteTimecode(timeSec: number, fps: number): string {
  const safeFps = Math.max(1, Math.round(fps || 30));
  const safeTime = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
  const totalFrames = Math.round(safeTime * safeFps);
  const frames = totalFrames % safeFps;
  const totalSeconds = Math.floor(totalFrames / safeFps);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  const frameDigits = safeFps >= 100 ? 3 : 2;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames, frameDigits)}`;
}

/** Snap a time in seconds to the nearest frame boundary of the chosen FPS. */
export function snapTimeToFrame(timeSec: number, fps: number, maxDuration?: number): number {
  const safeFps = Math.max(1, Math.round(fps || 30));
  const frame = Math.round(Math.max(0, timeSec) * safeFps);
  const snapped = frame / safeFps;
  const clamped = typeof maxDuration === 'number' ? Math.min(maxDuration, snapped) : snapped;
  return Number(clamped.toFixed(4));
}

/** Quantize playback sampling time for non-destructive stepped/blocking preview (1s/2s/3s). */
export function quantizeSteppedTime(
  timeSec: number,
  fps: number,
  stepInterval: SteppedPreviewInterval = 1,
): number {
  if (stepInterval <= 1) return Math.max(0, timeSec);
  const safeFps = Math.max(1, Math.round(fps || 30));
  const rawFrame = Math.floor(Math.max(0, timeSec) * safeFps + 1e-6);
  const steppedFrame = Math.floor(rawFrame / stepInterval) * stepInterval;
  return steppedFrame / safeFps;
}

export function getChannelValue(kf: EntityKeyframe, channel: KeyframeChannelKey): number {
  switch (channel) {
    case 'posX':
      return kf.position[0];
    case 'posY':
      return kf.position[1];
    case 'posZ':
      return kf.position[2];
    case 'rotX':
      return kf.rotation[0];
    case 'rotY':
      return kf.rotation[1];
    case 'rotZ':
      return kf.rotation[2];
    case 'scaleX':
      return kf.scale[0];
    case 'scaleY':
      return kf.scale[1];
    case 'scaleZ':
      return kf.scale[2];
  }
}

export function setChannelValue(
  kf: EntityKeyframe,
  channel: KeyframeChannelKey,
  value: number,
): EntityKeyframe {
  const next: EntityKeyframe = {
    ...kf,
    position: [...kf.position] as Vec3,
    rotation: [...kf.rotation] as Vec3,
    scale: [...kf.scale] as Vec3,
  };
  switch (channel) {
    case 'posX':
      next.position[0] = value;
      break;
    case 'posY':
      next.position[1] = value;
      break;
    case 'posZ':
      next.position[2] = value;
      break;
    case 'rotX':
      next.rotation[0] = value;
      break;
    case 'rotY':
      next.rotation[1] = value;
      break;
    case 'rotZ':
      next.rotation[2] = value;
      break;
    case 'scaleX':
      next.scale[0] = Math.max(0.01, value);
      break;
    case 'scaleY':
      next.scale[1] = Math.max(0.01, value);
      break;
    case 'scaleZ':
      next.scale[2] = Math.max(0.01, value);
      break;
  }
  return next;
}

/**
 * Compute default Bezier tangent handles for keyframe `index` in a sorted array
 * when the keyframe does not have explicit manual handles stored for `channel`.
 */
export function resolveChannelTangent(
  sorted: EntityKeyframe[],
  index: number,
  channel: KeyframeChannelKey,
  fallbackCurveMode: AnimationCurveMode = 'Smooth',
): KeyframeChannelTangent {
  const kf = sorted[index];
  const stored = kf.tangents?.[channel];
  const prev = index > 0 ? sorted[index - 1] : null;
  const next = index < sorted.length - 1 ? sorted[index + 1] : null;
  const dtIn = prev ? Math.max(0.01, (kf.time - prev.time) / 3) : 0.2;
  const dtOut = next ? Math.max(0.01, (next.time - kf.time) / 3) : 0.2;

  if (stored) {
    const maxIn = prev ? Math.max(0.005, (kf.time - prev.time) * 0.95) : 1.0;
    const maxOut = next ? Math.max(0.005, (next.time - kf.time) * 0.95) : 1.0;
    return {
      in: { dt: clamp(stored.in.dt, -maxIn, -0.005), dv: stored.in.dv },
      out: { dt: clamp(stored.out.dt, 0.005, maxOut), dv: stored.out.dv },
      mode: stored.mode ?? 'Free',
    };
  }

  const mode = kf.curveMode ?? fallbackCurveMode;
  if (mode === 'Step') {
    return { in: { dt: -dtIn, dv: 0 }, out: { dt: dtOut, dv: 0 }, mode: 'Step' };
  }
  if (mode === 'Linear') {
    const vCur = getChannelValue(kf, channel);
    const vPrev = prev ? getChannelValue(prev, channel) : vCur;
    const vNext = next ? getChannelValue(next, channel) : vCur;
    return {
      in: { dt: -dtIn, dv: (vPrev - vCur) / 3 },
      out: { dt: dtOut, dv: (vNext - vCur) / 3 },
      mode: 'Linear',
    };
  }
  if (mode === 'Bezier') {
    return { in: { dt: -dtIn, dv: 0 }, out: { dt: dtOut, dv: 0 }, mode: 'Flat' };
  }

  // Smooth / Auto (Catmull-Rom clamped slope)
  const vCur = getChannelValue(kf, channel);
  if (!prev || !next) {
    return { in: { dt: -dtIn, dv: 0 }, out: { dt: dtOut, dv: 0 }, mode: 'Auto' };
  }
  const vPrev = getChannelValue(prev, channel);
  const vNext = getChannelValue(next, channel);
  // Clamp at local extrema to avoid unwanted overshoot
  if ((vCur >= vPrev && vCur >= vNext) || (vCur <= vPrev && vCur <= vNext)) {
    return { in: { dt: -dtIn, dv: 0 }, out: { dt: dtOut, dv: 0 }, mode: 'Auto' };
  }
  const span = Math.max(0.001, next.time - prev.time);
  const slope = (vNext - vPrev) / span;
  return {
    in: { dt: -dtIn, dv: -slope * dtIn },
    out: { dt: dtOut, dv: slope * dtOut },
    mode: 'Auto',
  };
}

/**
 * Evaluate a single cubic Bezier segment x(u) = t -> y(u) using Newton-Raphson
 * with bisection guard. Strictly monotonic in x so handles never fold backward.
 */
export function evaluateCubicBezierSegment(
  t0: number,
  v0: number,
  outDt: number,
  outDv: number,
  t1: number,
  v1: number,
  inDt: number,
  inDv: number,
  t: number,
): number {
  const span = t1 - t0;
  if (span <= 1e-6 || t <= t0) return v0;
  if (t >= t1) return v1;

  const rawOutDt = Math.max(1e-4, outDt);
  const rawInDt = Math.max(1e-4, -inDt);
  const maxTotal = span * 0.999;
  const handleScale = rawOutDt + rawInDt > maxTotal ? maxTotal / (rawOutDt + rawInDt) : 1;
  const p0x = t0;
  const p1x = clamp(t0 + rawOutDt * handleScale, t0, t1);
  const p2x = clamp(t1 - rawInDt * handleScale, p1x, t1);
  const p3x = t1;

  const p0y = v0;
  const p1y = v0 + outDv * handleScale;
  const p2y = v1 + inDv * handleScale;
  const p3y = v1;

  const evalX = (u: number) => {
    const mu = 1 - u;
    return mu * mu * mu * p0x + 3 * mu * mu * u * p1x + 3 * mu * u * u * p2x + u * u * u * p3x;
  };
  const evalDx = (u: number) => {
    const mu = 1 - u;
    return 3 * mu * mu * (p1x - p0x) + 6 * mu * u * (p2x - p1x) + 3 * u * u * (p3x - p2x);
  };
  const evalY = (u: number) => {
    const mu = 1 - u;
    return mu * mu * mu * p0y + 3 * mu * mu * u * p1y + 3 * mu * u * u * p2y + u * u * u * p3y;
  };

  let lo = 0;
  let hi = 1;
  let u = (t - t0) / span;
  for (let i = 0; i < 8; i++) {
    const err = evalX(u) - t;
    if (Math.abs(err) < 1e-5) break;
    if (err < 0) lo = u;
    else hi = u;
    const dx = evalDx(u);
    if (Math.abs(dx) > 1e-5) {
      const nextU = u - err / dx;
      u = nextU > lo && nextU < hi ? nextU : (lo + hi) * 0.5;
    } else {
      u = (lo + hi) * 0.5;
    }
  }
  return evalY(u);
}

function unwrapDegNear(angle: number, reference: number): number {
  let delta = ((angle - reference + 180) % 360 + 360) % 360 - 180;
  if (delta < -180) delta += 360;
  return reference + delta;
}

/** True if at least one keyframe has an explicit manual tangent handle on `channel`. */
export function channelHasExplicitTangents(
  sorted: readonly EntityKeyframe[],
  channel: KeyframeChannelKey,
): boolean {
  for (const kf of sorted) {
    if (kf.tangents?.[channel]) return true;
  }
  return false;
}

/** Sample a single transform channel across sorted keyframes with explicit Bezier tangents. */
export function sampleChannelAtTime(
  sorted: EntityKeyframe[],
  channel: KeyframeChannelKey,
  timeSec: number,
  defaultCurveMode: AnimationCurveMode = 'Smooth',
): number {
  if (sorted.length === 0) return channel.startsWith('scale') ? 1 : 0;
  if (sorted.length === 1 || timeSec <= sorted[0].time) return getChannelValue(sorted[0], channel);
  if (timeSec >= sorted[sorted.length - 1].time) {
    return getChannelValue(sorted[sorted.length - 1], channel);
  }
  let idx = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    if (timeSec >= sorted[i].time && timeSec <= sorted[i + 1].time) {
      idx = i;
      break;
    }
  }
  const a = sorted[idx];
  const b = sorted[idx + 1];
  const tanA = resolveChannelTangent(sorted, idx, channel, defaultCurveMode);
  const tanB = resolveChannelTangent(sorted, idx + 1, channel, defaultCurveMode);
  // Consistent Step behavior: Step segment holds keyframe `a` if outgoing `a` is Step (or tangent mode is Step)
  if (tanA.mode === 'Step' || a.curveMode === 'Step') {
    return getChannelValue(a, channel);
  }
  const valA = getChannelValue(a, channel);
  const rawValB = getChannelValue(b, channel);
  const isAngle = channel === 'rotX' || channel === 'rotY' || channel === 'rotZ';
  const valB = isAngle ? unwrapDegNear(rawValB, valA) : rawValB;
  return evaluateCubicBezierSegment(
    a.time,
    valA,
    tanA.out.dt,
    tanA.out.dv,
    b.time,
    valB,
    tanB.in.dt,
    tanB.in.dv,
    timeSec,
  );
}

/** Apply a tangent preset mode onto a specific keyframe & channel inside a sorted list. */
export function buildTangentForMode(
  sorted: EntityKeyframe[],
  index: number,
  channel: KeyframeChannelKey,
  mode: KeyframeTangentMode,
): KeyframeChannelTangent {
  const kf = sorted[index];
  const prev = index > 0 ? sorted[index - 1] : null;
  const next = index < sorted.length - 1 ? sorted[index + 1] : null;
  const dtIn = prev ? Math.max(0.01, (kf.time - prev.time) / 3) : 0.2;
  const dtOut = next ? Math.max(0.01, (next.time - kf.time) / 3) : 0.2;

  if (mode === 'Flat' || mode === 'Step') {
    return { in: { dt: -dtIn, dv: 0 }, out: { dt: dtOut, dv: 0 }, mode };
  }
  if (mode === 'Linear') {
    const vCur = getChannelValue(kf, channel);
    const vPrev = prev ? getChannelValue(prev, channel) : vCur;
    const vNext = next ? getChannelValue(next, channel) : vCur;
    return {
      in: { dt: -dtIn, dv: (vPrev - vCur) / 3 },
      out: { dt: dtOut, dv: (vNext - vCur) / 3 },
      mode: 'Linear',
    };
  }
  if (mode === 'Free') {
    const cur = resolveChannelTangent(sorted, index, channel, 'Smooth');
    return { ...cur, mode: 'Free' };
  }
  // Auto
  const cleaned = sorted.map((k, i) => (i === index ? { ...k, tangents: undefined, curveMode: 'Smooth' as const } : k));
  return { ...resolveChannelTangent(cleaned, index, channel, 'Smooth'), mode: 'Auto' };
}

/** Compute whether a keyframe array contains any explicit per-channel tangent overrides. */
export function hasExplicitTangents(keyframes: EntityKeyframe[]): boolean {
  for (let i = 0; i < keyframes.length; i++) {
    const t = keyframes[i].tangents;
    if (t && Object.keys(t).length > 0) return true;
  }
  return false;
}

/** Map a left/right bone name to its opposite mirror partner, or null if midline. */
export function mirrorBoneName(name: string): string | null {
  const pairs: Array<[RegExp, string]> = [
    [/_L(\b|_)/, '_R$1'],
    [/_R(\b|_)/, '_L$1'],
    [/\.L(\b|\.)/, '.R$1'],
    [/\.R(\b|\.)/, '.L$1'],
    [/-L(\b|-)/, '-R$1'],
    [/-R(\b|-)/, '-L$1'],
    [/_l(\b|_)/, '_r$1'],
    [/_r(\b|_)/, '_l$1'],
    [/\.l(\b|\.)/, '.r$1'],
    [/\.r(\b|\.)/, '.l$1'],
    [/Left/, 'Right'],
    [/Right/, 'Left'],
    [/left/, 'right'],
    [/right/, 'left'],
  ];
  for (const [regex, replacement] of pairs) {
    if (regex.test(name)) {
      const swapped = name.replace(regex, replacement);
      if (swapped !== name) return swapped;
    }
  }
  return null;
}

/** Mirror a pose across the sagittal X = 0 plane (swaps L/R bones and flips Y/Z rotation). */
export function mirrorPose(pose: PoseSnapshot): PoseSnapshot {
  const nextBones: Record<string, Vec3> | undefined = pose.boneRotations ? {} : undefined;
  if (pose.boneRotations && nextBones) {
    for (const [boneName, rot] of Object.entries(pose.boneRotations)) {
      const targetName = mirrorBoneName(boneName) ?? boneName;
      nextBones[targetName] = [rot[0], -rot[1], -rot[2]];
    }
  }
  return {
    position: [-pose.position[0], pose.position[1], pose.position[2]],
    rotation: [pose.rotation[0], -pose.rotation[1], -pose.rotation[2]],
    scale: [...pose.scale] as Vec3,
    ...(nextBones ? { boneRotations: nextBones } : {}),
  };
}

/** Blend two poses with weight 0..1 (lerp position/scale, shortest-angle lerp rotations). */
export function blendPoses(base: PoseSnapshot, target: PoseSnapshot, weight01: number): PoseSnapshot {
  const w = clamp(weight01, 0, 1);
  const lerp = (a: number, b: number) => a + (b - a) * w;
  const position: Vec3 = [
    lerp(base.position[0], target.position[0]),
    lerp(base.position[1], target.position[1]),
    lerp(base.position[2], target.position[2]),
  ];
  const rotation: Vec3 = [
    lerpAngleDegShortest(base.rotation[0], target.rotation[0], w),
    lerpAngleDegShortest(base.rotation[1], target.rotation[1], w),
    lerpAngleDegShortest(base.rotation[2], target.rotation[2], w),
  ];
  const scale: Vec3 = [
    Math.max(0.01, lerp(base.scale[0], target.scale[0])),
    Math.max(0.01, lerp(base.scale[1], target.scale[1])),
    Math.max(0.01, lerp(base.scale[2], target.scale[2])),
  ];

  let boneRotations: Record<string, Vec3> | undefined;
  if (base.boneRotations || target.boneRotations) {
    boneRotations = {};
    const names = new Set([
      ...Object.keys(base.boneRotations ?? {}),
      ...Object.keys(target.boneRotations ?? {}),
    ]);
    for (const name of names) {
      const a = base.boneRotations?.[name] ?? [0, 0, 0];
      const b = target.boneRotations?.[name] ?? a;
      boneRotations[name] = [
        lerpAngleDegShortest(a[0], b[0], w),
        lerpAngleDegShortest(a[1], b[1], w),
        lerpAngleDegShortest(a[2], b[2], w),
      ];
    }
  }

  return { position, rotation, scale, ...(boneRotations ? { boneRotations } : {}) };
}

const POSE_STORAGE_PREFIX = 'orvex.poseLibrary.v1.';

export function loadPoseLibrary(scopeKey: string): PoseLibraryEntry[] {
  try {
    const raw = window.localStorage.getItem(`${POSE_STORAGE_PREFIX}${scopeKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PoseLibraryEntry[]) : [];
  } catch {
    return [];
  }
}

export function savePoseLibrary(scopeKey: string, entries: PoseLibraryEntry[]): void {
  try {
    window.localStorage.setItem(`${POSE_STORAGE_PREFIX}${scopeKey}`, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/** Auto-key helper: insert or update a keyframe snapped to the active FPS without clobbering extra tracks. */
export function upsertAutoKeyframe(
  entity: EntityData,
  timeSec: number,
  fps: number,
  maxDuration = 5.0,
): EntityKeyframe[] | null {
  if (!entity.animator) return null;
  const snapped = snapTimeToFrame(timeSec, fps, maxDuration);
  const existing = entity.animator.keyframes ?? [];
  const tol = Math.max(0.008, 0.45 / Math.max(1, fps));
  const match = existing.find((k) => Math.abs(k.time - snapped) <= tol);
  const entry: EntityKeyframe = {
    time: snapped,
    position: [...entity.transform.position] as Vec3,
    rotation: [...entity.transform.rotation] as Vec3,
    scale: [...entity.transform.scale] as Vec3,
    curveMode: match?.curveMode ?? entity.animator.curveMode ?? 'Smooth',
    ...(match?.tangents ? { tangents: match.tangents } : {}),
    ...(match?.lightIntensity !== undefined ? { lightIntensity: match.lightIntensity } : {}),
    ...(match?.materialColor !== undefined ? { materialColor: match.materialColor } : {}),
    ...(match?.emissiveStrength !== undefined ? { emissiveStrength: match.emissiveStrength } : {}),
  };
  return [...existing.filter((k) => Math.abs(k.time - snapped) > tol), entry].sort(
    (a, b) => a.time - b.time,
  );
}

// ============================================================================
// Anim-LOD & Frustum Culling Evaluator (#92) — Zero Per-Frame Allocations
// ============================================================================

export interface AnimLodStats {
  total: number;
  active: number;
  throttled: number;
  culled: number;
}

const _lodProjScreen = new THREE.Matrix4();
const _lodFrustum = new THREE.Frustum();
const _lodSphere = new THREE.Sphere();
const _lodWorldPos = new THREE.Vector3();

export class AnimLodEvaluator {
  private readonly lastEvalClock = new Map<string, number>();
  public stats: AnimLodStats = { total: 0, active: 0, throttled: 0, culled: 0 };

  public beginFrame(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    _lodProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _lodFrustum.setFromProjectionMatrix(_lodProjScreen);
    this.stats.total = 0;
    this.stats.active = 0;
    this.stats.throttled = 0;
    this.stats.culled = 0;
  }

  /**
   * Returns true if the entity's skeletal mixer should update on this frame.
   * Always returns true for the selected entity or when Anim-LOD is disabled.
   */
  public shouldUpdate(
    entityId: string,
    object3D: THREE.Object3D,
    camera: THREE.Camera,
    clockTime: number,
    enabled: boolean,
    forceUpdate: boolean,
    boundingRadius = 2.5,
  ): boolean {
    this.stats.total += 1;
    if (!enabled || forceUpdate) {
      this.stats.active += 1;
      this.lastEvalClock.set(entityId, clockTime);
      return true;
    }

    object3D.getWorldPosition(_lodWorldPos);
    const maxScale = Math.max(object3D.scale.x, object3D.scale.y, object3D.scale.z, 1);
    _lodSphere.set(_lodWorldPos, boundingRadius * maxScale);
    if (!_lodFrustum.intersectsSphere(_lodSphere)) {
      this.stats.culled += 1;
      return false;
    }

    const dist = camera.position.distanceTo(_lodWorldPos);
    const minInterval = dist > 60 ? 1 / 15 : dist > 25 ? 1 / 30 : 0;
    if (minInterval === 0) {
      this.stats.active += 1;
      this.lastEvalClock.set(entityId, clockTime);
      return true;
    }

    const prev = this.lastEvalClock.get(entityId);
    if (prev === undefined || Math.abs(clockTime - prev) >= minInterval) {
      this.stats.throttled += 1;
      this.lastEvalClock.set(entityId, clockTime);
      return true;
    }
    this.stats.culled += 1;
    return false;
  }

  public prune(activeIds: Set<string>): number {
    let removed = 0;
    for (const key of this.lastEvalClock.keys()) {
      if (!activeIds.has(key)) {
        this.lastEvalClock.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  public clear(): void {
    this.lastEvalClock.clear();
  }
}
