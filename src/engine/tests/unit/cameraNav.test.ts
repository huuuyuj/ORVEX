import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCameraNavPreset,
  applyMouseLookDelta,
  clampCameraNavSettings,
  clampPitchRadians,
  computeCardinalCameraPose,
  computeFocusFramingDistance,
  createDefaultCameraNavSettings,
  shouldIgnoreEditorKeyTarget,
  stepFlyVelocity,
  stepSmoothAngles,
} from '../../scene/cameraNav';

test('CameraNav presets and clamping preserve sane bounds for Unity, Godot, and Custom', () => {
  const unity = createDefaultCameraNavSettings('Unity');
  const godot = applyCameraNavPreset('Godot');
  assert.equal(unity.preset, 'Unity');
  assert.equal(godot.preset, 'Godot');
  assert.ok(godot.moveSpeed >= 8);

  const clamped = clampCameraNavSettings({
    preset: 'Custom',
    defaultMode: 'fly',
    moveSpeed: 9999,
    sprintMultiplier: -5,
    slowMultiplier: 0.001,
    mouseSensitivity: 99,
    smoothing: 5,
    invertY: true,
  });
  assert.equal(clamped.defaultMode, 'fly');
  assert.ok(clamped.moveSpeed <= 80);
  assert.ok(clamped.sprintMultiplier >= 1.1);
  assert.ok(clamped.slowMultiplier >= 0.05);
  assert.ok(clamped.mouseSensitivity <= 2.0);
  assert.ok(clamped.smoothing <= 0.92);
  assert.equal(clamped.invertY, true);
});

test('stepFlyVelocity accelerates smoothly along WASD/QE, applies Shift/Ctrl, and eliminates drift on release', () => {
  const settings = createDefaultCameraNavSettings('Unity');
  const forward: [number, number, number] = [0, 0, -1];
  const right: [number, number, number] = [1, 0, 0];

  const v1 = stepFlyVelocity(
    [0, 0, 0],
    forward,
    right,
    { forward: true, backward: false, left: false, right: false, up: false, down: false, sprint: false, slow: false },
    settings,
    1 / 60,
  );
  assert.ok(v1[2] < 0);

  const vSprint = stepFlyVelocity(
    [0, 0, 0],
    forward,
    right,
    { forward: true, backward: false, left: false, right: false, up: false, down: false, sprint: true, slow: false },
    settings,
    1 / 60,
  );
  assert.ok(Math.abs(vSprint[2]) > Math.abs(v1[2]) * 1.8);

  const vSlow = stepFlyVelocity(
    [0, 0, 0],
    forward,
    right,
    { forward: true, backward: false, left: false, right: false, up: false, down: false, sprint: false, slow: true },
    settings,
    1 / 60,
  );
  assert.ok(Math.abs(vSlow[2]) < Math.abs(v1[2]));

  // After releasing keys and stepping for a couple seconds, velocity snaps cleanly to exact 0
  let vDecay: [number, number, number] = [0, 0, -5];
  for (let i = 0; i < 120; i++) {
    vDecay = stepFlyVelocity(
      vDecay,
      forward,
      right,
      { forward: false, backward: false, left: false, right: false, up: false, down: false, sprint: false, slow: false },
      settings,
      1 / 60,
    );
  }
  assert.deepEqual(vDecay, [0, 0, 0]);
});

test('MouseLook pitch clamps safely and focus/cardinal camera helpers avoid inside-mesh clipping', () => {
  const maxPitch = clampPitchRadians(Math.PI);
  assert.ok(maxPitch < Math.PI / 2 && maxPitch > 1.4);

  const settings = createDefaultCameraNavSettings('Unity');
  const normal = applyMouseLookDelta(0, 0, 50, 40, settings);
  const inverted = applyMouseLookDelta(0, 0, 50, 40, { ...settings, invertY: true });
  assert.equal(normal.yaw, inverted.yaw);
  assert.ok(normal.pitch < 0 && inverted.pitch > 0);

  let curYaw = 0;
  let curPitch = 0;
  for (let i = 0; i < 45; i++) {
    const step = stepSmoothAngles(curYaw, curPitch, 0.8, -0.4, 0.35, 1 / 60);
    curYaw = step.yaw;
    curPitch = step.pitch;
  }
  const settledStep = stepSmoothAngles(curYaw, curPitch, 0.8, -0.4, 0.35, 1 / 60);
  assert.ok(Math.abs(settledStep.yaw - 0.8) < 0.002);
  assert.ok(Math.abs(settledStep.pitch - -0.4) < 0.002);

  const smallDist = computeFocusFramingDistance(0.5, 55);
  const largeDist = computeFocusFramingDistance(12, 55);
  assert.ok(smallDist > 0.5 * 2);
  assert.ok(largeDist > 12 * 2);

  const top = computeCardinalCameraPose('top', [2, 1, -3], 10);
  assert.ok(top.position[1] > 10);
  const front = computeCardinalCameraPose('front', [0, 0, 0], 10);
  assert.equal(front.position[2], 10);
});

test('shouldIgnoreEditorKeyTarget blocks inputs, textareas, selects, contentEditable, and [data-ui-capture]', () => {
  assert.equal(shouldIgnoreEditorKeyTarget({ tagName: 'INPUT' }), true);
  assert.equal(shouldIgnoreEditorKeyTarget({ tagName: 'textarea' }), true);
  assert.equal(shouldIgnoreEditorKeyTarget({ tagName: 'SELECT' }), true);
  assert.equal(shouldIgnoreEditorKeyTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(
    shouldIgnoreEditorKeyTarget({
      tagName: 'BUTTON',
      closest: (sel) => (sel === '[data-ui-capture="true"]' ? {} : null),
    }),
    true,
  );
  assert.equal(
    shouldIgnoreEditorKeyTarget({
      tagName: 'CANVAS',
      closest: () => null,
    }),
    false,
  );
});
