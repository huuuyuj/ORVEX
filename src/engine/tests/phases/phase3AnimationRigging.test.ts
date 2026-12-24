import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  computeBlendTree1DWeights,
  computeBlendTree2DWeights,
  createActiveRagdollState,
  evaluateAnimationLayers,
  evaluateSequencerTimeline,
  extractGltfRigMetadata,
  generateHumanoidRagdoll,
  shapeCurveAlpha,
  solveFootIKForCharacter,
  solveHandIK,
  stepActiveRagdoll,
} from '../../animation/animation';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import { TERRAIN_SEG_X, TERRAIN_SEG_Z } from '../../world/terrainBrush';

test('Phase 3: extractGltfRigMetadata captures skeleton hierarchy, morph targets, and multiple clips', () => {
  const root = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.3, 0);
  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 0.4, 0);
  hips.add(spine);
  spine.add(head);
  root.add(hips);

  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  mesh.morphTargetDictionary = { Blink: 0, Smile: 1 };
  mesh.morphTargetInfluences = [0.25, 0.75];
  root.add(mesh);

  const clips = [
    new THREE.AnimationClip('Idle', 2.0, []),
    new THREE.AnimationClip('Walk', 1.1, []),
    new THREE.AnimationClip('Run', 0.7, []),
  ];

  const meta = extractGltfRigMetadata(root, clips);
  assert.equal(meta.bones.length, 3);
  assert.equal(meta.bones[0].name, 'Hips');
  assert.equal(meta.bones[0].parentIndex, -1);
  assert.equal(meta.bones[1].name, 'Spine');
  assert.equal(meta.bones[1].parentIndex, 0);
  assert.equal(meta.bones[2].name, 'Head');
  assert.equal(meta.bones[2].parentIndex, 1);
  assert.deepEqual(meta.morphTargetNames, ['Blink', 'Smile']);
  assert.equal(meta.morphTargetWeights.Smile, 0.75);
  assert.deepEqual(meta.clipNames, ['Idle', 'Walk', 'Run']);
  assert.equal(meta.skinnedMeshCount, 1);
});

test('Phase 3: 1D/2D BlendTree weights normalize and AnimationLayers honor AvatarMasks', () => {
  const w1d = computeBlendTree1DWeights(
    [
      { clipName: 'Idle', threshold: 0 },
      { clipName: 'Walk', threshold: 2 },
      { clipName: 'Run', threshold: 6 },
    ],
    1.0,
  );
  assert.equal(w1d.length, 2);
  const sum1d = w1d.reduce((acc, item) => acc + item.weight, 0);
  assert.ok(Math.abs(sum1d - 1.0) < 1e-5);
  assert.ok(Math.abs(w1d[0].weight - 0.5) < 1e-5);

  const w2d = computeBlendTree2DWeights(
    [
      { clipName: 'Idle', position: [0, 0] },
      { clipName: 'StrafeRight', position: [1, 0] },
      { clipName: 'RunForward', position: [0, 1] },
    ],
    0.5,
    0.5,
  );
  const sum2d = w2d.reduce((acc, item) => acc + item.weight, 0);
  assert.ok(Math.abs(sum2d - 1.0) < 1e-5);

  const skelBones = [
    { name: 'Hips', parentIndex: -1 },
    { name: 'Spine', parentIndex: 0 },
    { name: 'LeftArm', parentIndex: 1 },
    { name: 'LeftLeg', parentIndex: 0 },
  ];
  const basePose = {
    Hips: { position: [0, 1, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number] },
    Spine: { position: [0, 0.3, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number] },
    LeftArm: { position: [-0.2, 0.2, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number] },
    LeftLeg: { position: [-0.1, -0.5, 0] as [number, number, number], rotation: [15, 0, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number] },
  };
  const upperBodyAttackPose = {
    Spine: { position: [0, 0.3, 0] as [number, number, number], rotation: [12, 30, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number] },
    LeftArm: { position: [-0.2, 0.2, 0] as [number, number, number], rotation: [-75, 0, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number] },
    LeftLeg: { position: [-0.1, -0.5, 0] as [number, number, number], rotation: [99, 0, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number] },
  };
  const blended = evaluateAnimationLayers(
    basePose,
    [
      {
        id: 'l_upper',
        name: 'UpperAttack',
        enabled: true,
        weight: 1.0,
        blendMode: 'Override',
        avatarMaskBones: ['Spine'], // includes Spine + descendant LeftArm, excludes LeftLeg
        clipName: 'Slash',
        speed: 1,
      },
    ],
    { l_upper: upperBodyAttackPose },
    skelBones,
  );
  assert.equal(blended.Spine.rotation[1], 30);
  assert.equal(blended.LeftArm.rotation[0], -75);
  assert.equal(blended.LeftLeg.rotation[0], 15, 'AvatarMask must leave lower-body LeftLeg untouched');
});

test('Phase 3: Foot IK adapts to stepped terrain and Hand IK solves Two-Bone reach', () => {
  let scene = createDefaultScene('3DCore');
  const stepBox = createEntityInScene(scene, { name: 'StairStep', preset: 'Cube' });
  scene = stepBox.scene;
  const stair = scene.entities.find((e) => e.id === stepBox.createdId)!;
  stair.transform.position = [-0.2, 0.25, 0];
  stair.transform.scale = [0.6, 0.5, 1.0];

  // Filter out default terrain so height probe tests stair vs ground cleanly
  scene.entities = scene.entities.filter((e) => e.meshRenderer?.meshType !== 'Terrain');
  const footIk = solveFootIKForCharacter([0, 0, 0], 0, scene, 0.92, 0.2, 0);
  // Left foot sits on stair top (y = 0.5), right foot sits at ground (y = 0)
  assert.ok(footIk.leftFootWorld[1] > footIk.rightFootWorld[1]);
  assert.ok(footIk.spinePitchDeg > 0);

  const hand = solveHandIK([0, 1.4, 0], [0, 1.1, 0.1], [0, 0.8, 0.1], [0, 1.4, 0.45], [0, -1, 0]);
  const reachDist = Math.hypot(
    hand.endPos[0] - 0,
    hand.endPos[1] - 1.4,
    hand.endPos[2] - 0.45,
  );
  assert.ok(reachDist < 0.02);
  void TERRAIN_SEG_X;
  void TERRAIN_SEG_Z;
});

test('Phase 3: Active Ragdoll tracks target pose via PD torque and triggers knockout on heavy impulse', () => {
  let scene = createDefaultScene('3DCore');
  const res = createEntityInScene(scene, { name: 'Hero', preset: 'Capsule' });
  scene = res.scene;
  const hero = scene.entities.find((e) => e.id === res.createdId)!;
  const ragConfig = generateHumanoidRagdoll(hero);
  assert.ok(ragConfig.bones.length >= 10);

  const rt = createActiveRagdollState(ragConfig);
  assert.equal(rt.knockedOut, false);

  // Active PD control drives Spine toward target X = 25 deg
  for (let i = 0; i < 20; i++) {
    stepActiveRagdoll(rt, ragConfig, { Spine: [25, 0, 0] }, 0, 0.016);
  }
  assert.ok(rt.bones.Spine.angleDeg[0] > 5, 'Active ragdoll PD torque should pull toward target angle');
  assert.equal(rt.knockedOut, false);

  // Heavy impact exceeds knockout threshold -> disables active torque & triggers ragdoll limp state
  stepActiveRagdoll(rt, ragConfig, { Spine: [0, 0, 0] }, ragConfig.knockoutImpulseThreshold + 5, 0.016);
  assert.equal(rt.knockedOut, true);
});

test('Phase 3: Step curve mode & Sequencer tracks trigger CameraDolly, Audio, Particle, and Event cues', () => {
  assert.equal(shapeCurveAlpha(0.5, 'Step'), 0);
  assert.equal(shapeCurveAlpha(1.0, 'Step'), 1);

  const tracks = [
    {
      id: 'cam0',
      type: 'CameraDolly' as const,
      timeSec: 0,
      label: 'WideShot',
      position: [0, 2, 10] as [number, number, number],
      lookAt: [0, 1, 0] as [number, number, number],
      fov: 60,
    },
    {
      id: 'cam1',
      type: 'CameraDolly' as const,
      timeSec: 2,
      label: 'CloseShot',
      curveMode: 'Linear' as const,
      position: [2, 2, 4] as [number, number, number],
      lookAt: [0, 1, 0] as [number, number, number],
      fov: 40,
    },
    {
      id: 'aud1',
      type: 'Audio' as const,
      timeSec: 1.0,
      label: 'BoomSFX',
    },
    {
      id: 'pt1',
      type: 'Particle' as const,
      timeSec: 1.05,
      label: 'Sparks',
    },
    {
      id: 'ev1',
      type: 'Event' as const,
      timeSec: 1.08,
      label: 'BossIntroDone',
    },
  ];

  const evalRes = evaluateSequencerTimeline(tracks, 1.1, 0.9);
  assert.ok(evalRes.cameraPose);
  assert.ok(Math.abs(evalRes.cameraPose!.fov - 49) < 0.05);
  assert.equal(evalRes.triggeredAudio.length, 1);
  assert.equal(evalRes.triggeredParticles.length, 1);
  assert.equal(evalRes.triggeredEvents.length, 1);
});
