import type { Vec3 } from '../core/types';

export type CameraNavPreset = 'Unity' | 'Godot' | 'Custom';
export type CameraNavMode = 'orbit' | 'fly';
export type CardinalCameraView = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' | 'reset';

export interface CameraNavigationSettings {
  preset: CameraNavPreset;
  defaultMode: CameraNavMode;
  moveSpeed: number;
  sprintMultiplier: number;
  slowMultiplier: number;
  mouseSensitivity: number;
  zoomSpeed: number;
  smoothing: number; // [0..1] higher = smoother exponential damping
  invertY: boolean;
  wheelSpeedAdjust: boolean;
}

export interface CameraKeyInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  sprint: boolean;
  slow: boolean;
}

export function createDefaultCameraNavSettings(preset: CameraNavPreset = 'Unity'): CameraNavigationSettings {
  if (preset === 'Godot') {
    return {
      preset: 'Godot',
      defaultMode: 'orbit',
      moveSpeed: 9.0,
      sprintMultiplier: 2.5,
      slowMultiplier: 0.3,
      mouseSensitivity: 0.24,
      zoomSpeed: 1.15,
      smoothing: 0.25,
      invertY: false,
      wheelSpeedAdjust: true,
    };
  }
  return {
    preset: preset === 'Custom' ? 'Custom' : 'Unity',
    defaultMode: 'orbit',
    moveSpeed: 8.5,
    sprintMultiplier: 2.4,
    slowMultiplier: 0.28,
    mouseSensitivity: 0.22,
    zoomSpeed: 1.0,
    smoothing: 0.28,
    invertY: false,
    wheelSpeedAdjust: true,
  };
}

export function clampCameraNavSettings(
  raw?: Partial<CameraNavigationSettings> | null,
): CameraNavigationSettings {
  const base = createDefaultCameraNavSettings(raw?.preset ?? 'Unity');
  if (!raw) return base;
  const preset: CameraNavPreset =
    raw.preset === 'Godot' || raw.preset === 'Custom' ? raw.preset : 'Unity';
  const defaultMode: CameraNavMode = raw.defaultMode === 'fly' ? 'fly' : 'orbit';
  return {
    preset,
    defaultMode,
    moveSpeed: clampNumber(raw.moveSpeed, 0.5, 80, base.moveSpeed),
    sprintMultiplier: clampNumber(raw.sprintMultiplier, 1.1, 8, base.sprintMultiplier),
    slowMultiplier: clampNumber(raw.slowMultiplier, 0.05, 0.9, base.slowMultiplier),
    mouseSensitivity: clampNumber(raw.mouseSensitivity, 0.04, 2.0, base.mouseSensitivity),
    zoomSpeed: clampNumber(raw.zoomSpeed, 0.2, 4.0, base.zoomSpeed),
    smoothing: clampNumber(raw.smoothing, 0.0, 0.92, base.smoothing),
    invertY: typeof raw.invertY === 'boolean' ? raw.invertY : base.invertY,
    wheelSpeedAdjust:
      typeof raw.wheelSpeedAdjust === 'boolean' ? raw.wheelSpeedAdjust : base.wheelSpeedAdjust,
  };
}

export function applyCameraNavPreset(preset: CameraNavPreset): CameraNavigationSettings {
  return createDefaultCameraNavSettings(preset);
}

/**
 * Computes frame-rate independent damped fly velocity in world space.
 * Pure, zero heap churn if writing into an existing Vec3 or returning compact tuple.
 */
export function stepFlyVelocity(
  currentVelocity: Vec3,
  forwardDir: Vec3,
  rightDir: Vec3,
  input: CameraKeyInputState,
  settings: CameraNavigationSettings,
  dt: number,
): Vec3 {
  const fMove = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
  const rMove = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const uMove = (input.up ? 1 : 0) - (input.down ? 1 : 0);

  let wishX = forwardDir[0] * fMove + rightDir[0] * rMove;
  let wishY = forwardDir[1] * fMove + rightDir[1] * rMove + uMove;
  let wishZ = forwardDir[2] * fMove + rightDir[2] * rMove;

  const wishLen = Math.hypot(wishX, wishY, wishZ);
  if (wishLen > 1e-5) {
    wishX /= wishLen;
    wishY /= wishLen;
    wishZ /= wishLen;
  }

  let speed = settings.moveSpeed;
  if (input.sprint && !input.slow) speed *= settings.sprintMultiplier;
  else if (input.slow && !input.sprint) speed *= settings.slowMultiplier;

  const targetX = wishX * speed;
  const targetY = wishY * speed;
  const targetZ = wishZ * speed;

  // Higher smoothing => gentler response (sharpness 26 at smoothing=0, 6 at smoothing=0.92)
  const sharpness = Math.max(5.5, 28 - settings.smoothing * 24);
  const alpha = 1 - Math.exp(-sharpness * Math.max(0, Math.min(0.1, dt)));

  let vx = currentVelocity[0] + (targetX - currentVelocity[0]) * alpha;
  let vy = currentVelocity[1] + (targetY - currentVelocity[1]) * alpha;
  let vz = currentVelocity[2] + (targetZ - currentVelocity[2]) * alpha;

  // Prevent residual floating-point drift when no keys are held
  if (wishLen <= 1e-5 && Math.hypot(vx, vy, vz) < 0.004) {
    vx = 0;
    vy = 0;
    vz = 0;
  }

  return [vx, vy, vz];
}

export function clampPitchRadians(pitchRad: number): number {
  const maxPitch = (87.5 * Math.PI) / 180;
  return Math.max(-maxPitch, Math.min(maxPitch, pitchRad));
}

export function applyMouseLookDelta(
  yawRad: number,
  pitchRad: number,
  deltaX: number,
  deltaY: number,
  settings: CameraNavigationSettings,
): { yaw: number; pitch: number } {
  // Clamp huge single-event jumps on pointer capture start
  const safeDx = Math.max(-120, Math.min(120, deltaX));
  const safeDy = Math.max(-120, Math.min(120, deltaY));
  const sensScale = settings.mouseSensitivity * 0.011;
  const ySign = settings.invertY ? 1 : -1;
  return {
    yaw: yawRad - safeDx * sensScale,
    pitch: clampPitchRadians(pitchRad + safeDy * sensScale * ySign),
  };
}

/**
 * Exponentially dampens current yaw/pitch toward target angles for silky mouse look without overshoot.
 */
export function stepSmoothAngles(
  currentYaw: number,
  currentPitch: number,
  targetYaw: number,
  targetPitch: number,
  smoothing: number,
  dt: number,
): { yaw: number; pitch: number; settled: boolean } {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  const clampedSmooth = Math.max(0, Math.min(0.92, smoothing));
  const sharpness = Math.max(14, 38 - clampedSmooth * 24);
  const alpha = 1 - Math.exp(-sharpness * safeDt);
  const nextYaw = currentYaw + (targetYaw - currentYaw) * alpha;
  const nextPitch = clampPitchRadians(currentPitch + (targetPitch - currentPitch) * alpha);
  const rem = Math.abs(targetYaw - nextYaw) + Math.abs(targetPitch - nextPitch);
  if (rem < 0.00015) {
    return { yaw: targetYaw, pitch: clampPitchRadians(targetPitch), settled: true };
  }
  return { yaw: nextYaw, pitch: nextPitch, settled: false };
}

export function computeFocusFramingDistance(boundingRadius: number, fovDeg = 55): number {
  const safeRadius = Math.max(0.35, Number.isFinite(boundingRadius) ? boundingRadius : 1);
  const halfFov = ((Math.max(15, Math.min(115, fovDeg)) * 0.5) * Math.PI) / 180;
  const sinHalf = Math.max(0.15, Math.sin(halfFov));
  // Ensure camera sits comfortably outside the bounding sphere without clipping inside
  return Math.max(safeRadius * 2.15, (safeRadius / sinHalf) * 1.18);
}

export function computeCardinalCameraPose(
  view: CardinalCameraView,
  target: Vec3,
  distance: number,
): { position: Vec3; target: Vec3; up: Vec3 } {
  const d = Math.max(1.5, Number.isFinite(distance) ? distance : 10);
  const [tx, ty, tz] = target;
  switch (view) {
    case 'front':
      return { position: [tx, ty, tz + d], target: [tx, ty, tz], up: [0, 1, 0] };
    case 'back':
      return { position: [tx, ty, tz - d], target: [tx, ty, tz], up: [0, 1, 0] };
    case 'right':
      return { position: [tx + d, ty, tz], target: [tx, ty, tz], up: [0, 1, 0] };
    case 'left':
      return { position: [tx - d, ty, tz], target: [tx, ty, tz], up: [0, 1, 0] };
    case 'top':
      return { position: [tx, ty + d, tz + 0.001], target: [tx, ty, tz], up: [0, 1, 0] };
    case 'bottom':
      return { position: [tx, ty - d, tz + 0.001], target: [tx, ty, tz], up: [0, 1, 0] };
    case 'reset':
    default:
      return { position: [6.4, 4.4, 8.8], target: [0, 0.8, 0], up: [0, 1, 0] };
  }
}

export interface KeyTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

export function shouldIgnoreEditorKeyTarget(target: KeyTargetLike | null | undefined): boolean {
  if (!target) return false;
  const tag = (target.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') {
    return true;
  }
  if (target.isContentEditable) return true;
  if (typeof target.closest === 'function') {
    if (target.closest('[data-ui-capture="true"]') || target.closest('[contenteditable="true"]')) {
      return true;
    }
  }
  return false;
}

function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
