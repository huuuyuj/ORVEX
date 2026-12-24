import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AnimationSystem,
  createActiveRagdollState,
  evaluateBlendTree,
  evaluateBlendTree2D,
  generateHumanoidRagdoll,
  sampleEntityKeyframes,
  solveFullBodyIK,
  stepActiveRagdoll,
  type AnimationClip,
} from '../../animation/animation';
import { sampleChannelAtTime } from '../../animation/animationStudioWave1';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import type { EntityKeyframe } from '../../core/types';

const IDLE_INPUT = { w: false, a: false, s: false, d: false, space: false, shift: false };

test('Animation Invariant: per-channel explicit tangent on posY does not break rotY shortest-angle unwrapping', () => {
  const kfs: EntityKeyframe[] = [
    {
      time: 0,
      position: [0, 0, 0],
      rotation: [0, 350, 0],
      scale: [1, 1, 1],
      tangents: {
        posY: { in: { dt: 0, dv: 0 }, out: { dt: 0.3, dv: 1.5 }, mode: 'Free' },
      },
    },
    {
      time: 1,
      position: [0, 2, 0],
      rotation: [0, 10, 0],
      scale: [1, 1, 1],
      tangents: {
        posY: { in: { dt: -0.3, dv: -1.5 }, out: { dt: 0, dv: 0 }, mode: 'Free' },
      },
    },
  ];
  const mid = sampleEntityKeyframes(kfs, 0.5, 'Linear', false)!;
  const rotYMod = ((mid.rotation[1] % 360) + 360) % 360;
  assert.ok(
    rotYMod < 20 || rotYMod > 340,
    `Expected rotY near 0/360 between 350 and 10 deg, got ${mid.rotation[1]}`,
  );
  const chanMid = sampleChannelAtTime(kfs, 'rotY', 0.5, 'Linear');
  const chanMod = ((chanMid % 360) + 360) % 360;
  assert.ok(chanMod < 20 || chanMod > 340, `sampleChannelAtTime flipped rotY to ${chanMid}`);
});

test('Animation Invariant: Step mode is consistent between sampleEntityKeyframes and sampleChannelAtTime', () => {
  const kfs: EntityKeyframe[] = [
    { time: 0, position: [1, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], curveMode: 'Step' },
    { time: 1, position: [5, 0, 0], rotation: [0, 90, 0], scale: [1, 1, 1], curveMode: 'Linear' },
  ];
  const s = sampleEntityKeyframes(kfs, 0.75, 'Linear', false)!;
  const c = sampleChannelAtTime(kfs, 'posX', 0.75, 'Linear');
  assert.equal(s.position[0], 1);
  assert.equal(c, 1);
});

test('Animation Invariant: BlendTree and BlendTree2D blend rotations via shortest arc', () => {
  const clipA: AnimationClip = {
    name: 'A',
    duration: 1,
    loop: true,
    keyframes: [{ time: 0, position: [0, 0, 0], rotation: [0, 350, 0], scale: [1, 1, 1] }],
  };
  const clipB: AnimationClip = {
    name: 'B',
    duration: 1,
    loop: true,
    keyframes: [{ time: 0, position: [0, 0, 0], rotation: [0, 10, 0], scale: [1, 1, 1] }],
  };
  const b1 = evaluateBlendTree(clipA, clipB, 0, 0.5);
  const y1 = ((b1.rotation[1] % 360) + 360) % 360;
  assert.ok(y1 < 5 || y1 > 355, `BlendTree 350↔10 should cross 0, got ${b1.rotation[1]}`);

  const b2 = evaluateBlendTree2D(
    [
      { clip: clipA, position: [-1, 0] },
      { clip: clipB, position: [1, 0] },
    ],
    0,
    0,
    0,
  );
  const y2 = ((b2.rotation[1] % 360) + 360) % 360;
  assert.ok(y2 < 5 || y2 > 355, `BlendTree2D 350↔10 should cross 0, got ${b2.rotation[1]}`);
});

test('AnimationSystem respects real clip duration, fires t=0 event, and wraps root motion', () => {
  let scene = createDefaultScene();
  const created = createEntityInScene(scene, { name: 'Runner', preset: 'Cube' });
  scene = created.scene;
  const ent = scene.entities.find((e) => e.id === created.createdId)!;
  ent.transform.position = [0, 0, 0];
  ent.transform.rotation = [0, 0, 0];
  ent.animator = {
    enabled: true,
    playing: true,
    controllerName: 'RunnerCtrl',
    currentState: 'Walk',
    speed: 1,
    blendWeight: 1,
    normalizedTime: 0,
    rootMotion: true,
    keyframes: [
      { time: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      { time: 1, position: [0, 0, 2], rotation: [0, 0, 0], scale: [1, 1, 1] },
    ],
    events: [
      { id: 'ev0', time: 0, eventName: 'StartStep' },
      { id: 'ev1', time: 0.5, eventName: 'MidStep' },
    ],
  };

  const sys = new AnimationSystem();
  const fired: string[] = [];
  for (let i = 0; i < 6; i++) {
    sys.step(scene, IDLE_INPUT, 0.25, (i + 1) * 0.25);
    fired.push(...sys.drainTriggeredEvents().map((e) => e.eventName));
  }
  assert.ok(fired.includes('StartStep'), 'Event at t=0 must fire');
  assert.ok(fired.includes('MidStep'), 'Event at t=0.5 must fire');
  assert.ok(ent.transform.position[2] > 1.5, `Root motion should advance across wrap, got z=${ent.transform.position[2]}`);
});

test('AnimationSystem spring motion converges to external target without self-freezing', () => {
  let scene = createDefaultScene();
  const created = createEntityInScene(scene, { name: 'SpringProp', preset: 'Cube' });
  scene = created.scene;
  const ent = scene.entities.find((e) => e.id === created.createdId)!;
  ent.transform.position = [0, 0, 0];
  ent.animator = {
    enabled: true,
    playing: true,
    controllerName: 'SpringCtrl',
    currentState: 'Idle',
    speed: 1,
    blendWeight: 1,
    normalizedTime: 0,
    rootMotion: false,
    springMotionEnabled: true,
    springStiffness: 180,
    springDamping: 18,
  };

  const sys = new AnimationSystem();
  sys.step(scene, IDLE_INPUT, 0.016, 0.016);
  ent.transform.position = [10, 0, 0];
  for (let i = 0; i < 90; i++) {
    sys.step(scene, IDLE_INPUT, 0.016, (i + 2) * 0.016);
  }
  assert.ok(
    Math.abs(ent.transform.position[0] - 10) < 0.25,
    `Spring should converge near 10, got ${ent.transform.position[0]}`,
  );
});

test('solveFullBodyIK rotates knee pole with facingYawDeg and stepActiveRagdoll honors 3D impulseDir', () => {
  const ik0 = solveFullBodyIK([0, 0, 0], [-0.15, 0, 0.1], [0.15, 0, -0.1], 0.92, 0);
  const ik90 = solveFullBodyIK([0, 0, 0], [-0.15, 0, 0.1], [0.15, 0, -0.1], 0.92, 90);
  const deltaKneeX = Math.abs(ik0.leftKneePos[0] - ik90.leftKneePos[0]);
  const deltaKneeZ = Math.abs(ik0.leftKneePos[2] - ik90.leftKneePos[2]);
  assert.ok(deltaKneeX + deltaKneeZ > 0.01, 'Knee pole should rotate with facingYawDeg');

  let scene = createDefaultScene();
  const created = createEntityInScene(scene, { name: 'RagdollHero', preset: 'Cube' });
  scene = created.scene;
  const ent = scene.entities.find((e) => e.id === created.createdId)!;
  const cfg = generateHumanoidRagdoll(ent);
  const st = createActiveRagdollState(cfg);
  const after = stepActiveRagdoll(st, cfg, {}, 10, 0.016, [1, 0, 0]);
  assert.ok(Object.keys(after.bones).length > 0);
  const anyMoved = Object.values(after.bones).some((b) => Math.abs(b.angularVelDeg[0]) > 0.1);
  assert.ok(anyMoved, 'Expected 3D impulseDir [1,0,0] to induce angular velocity on X axis');
});
