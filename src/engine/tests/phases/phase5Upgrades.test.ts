import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationSystem, solveLookAtIK } from '../../animation/animation';
import {
  OrvexAudioRuntime,
  computeDopplerPitchScale,
  evaluateAudioOcclusionFactor,
} from '../../audio/audio';
import { CSharpRuntime } from '../../scripting/csharpRuntime';
import { computeAdaptiveMusicMix, parseBvhMotionClip } from '../../systems/packs/engineSystems80';
import { createGameplayRuntimeState, stepAIBrains } from '../../gameplay/gameplaySystems';
import { analyzeProjectHealth, applyHealthFix } from '../../editor/projectHealth';
import { createDefaultComponent, createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import {
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  applyBiomeScatterBrush,
  applySplineRoadStamp,
  applyTerrainBrush,
  createInitialTerrainHeightmap,
  sampleHeightmapBilinear,
} from '../../world/terrainBrush';

test('BVH parser retargets hip height cleanly and LookAt IK avoids 180-deg wrap snaps', () => {
  const bvhText = `HIERARCHY
ROOT Hips
{
  OFFSET 0 1.2 0
  CHANNELS 6 Xposition Yposition Zposition Yrotation Xrotation Zrotation
  End Site
  {
    OFFSET 0 0.8 0
  }
}
MOTION
Frames: 2
Frame Time: 0.05
0 1.2 0 10 0 0
0 1.6 1.0 20 5 0`;

  const parsed = parseBvhMotionClip(bvhText, 1.5);
  assert.equal(parsed.frames, 2);
  assert.ok(parsed.keyframes.length >= 2);
  // sourceHeight = 1.2 + 0.8 = 2.0 -> retargeted ratio = 1.5 / 2.0 = 0.75 -> 1.6 * 0.75 = 1.2
  assert.ok(Math.abs(parsed.keyframes[1].position[1] - 1.2) < 0.05);

  const animSys = new AnimationSystem();
  let scene = createDefaultScene();
  const res = createEntityInScene(scene, { name: 'Hero', preset: 'Cube' });
  scene = res.scene;
  const hero = scene.entities.find((e) => e.id === res.createdId)!;
  hero.animator = {
    ...createDefaultComponent('animator').animator!,
    enabled: true,
    controllerName: 'HeroCtrl',
    currentState: 'BVHWalk',
    playing: true,
    speed: 1,
    blendWeight: 1,
    ikEnabled: true,
    lookAtWeight: 0.75,
    keyframes: parsed.keyframes,
  };
  animSys.previewPoseAtTime(scene, 0.05);
  assert.ok(Math.abs(hero.transform.position[1] - 1.2) < 0.1);

  // Shortest-arc LookAt across +-180 deg boundary
  const nextRot = solveLookAtIK([0, 0, 0], [-0.1, 0, -4.0], [0, 179, 0], 1.0);
  assert.ok(Math.abs(nextRot[1] - 179) < 25, `Expected small shortest-arc delta, got ${nextRot[1]}`);
});

test('ProjectHealth detects rig issues and applies fixRigSetup cleanly', () => {
  let scene = createDefaultScene();
  const res = createEntityInScene(scene, { name: 'Character', preset: 'Cube' });
  scene = res.scene;
  const ent = scene.entities.find((e) => e.id === res.createdId)!;
  delete ent.collider;
  ent.animator = {
    ...createDefaultComponent('animator').animator!,
    enabled: true,
    controllerName: 'CharCtrl',
    currentState: 'Idle',
    playing: true,
    speed: 1,
    blendWeight: 1,
    ikEnabled: true,
    rootMotion: true,
    retargetingEnabled: true,
    clipNames: [],
    keyframes: [],
  };

  const report = analyzeProjectHealth(scene, [], []);
  const rigIssue = report.issues.find((i) => i.fixAction === 'fixRigSetup');
  assert.ok(rigIssue, 'Expected fixable rig setup issue when playing without clips');

  const fixedScene = applyHealthFix(scene, rigIssue!);
  const fixedEnt = fixedScene.entities.find((e) => e.id === ent.id)!;
  assert.ok(
    Boolean(fixedEnt.animator?.clipNames && fixedEnt.animator.clipNames.length > 0),
    'Expected applyHealthFix to populate default animation clips',
  );
  assert.ok(
    Boolean(fixedEnt.collider && fixedEnt.collider.shape === 'Capsule'),
    'Expected applyHealthFix to add Capsule collider for rootMotion character',
  );
});

test('AI Brain uses rotated OBB wall LOS occlusion and computes GOAP tactical plan', () => {
  let scene = createDefaultScene();
  const pRes = createEntityInScene(scene, { name: 'Player', preset: 'Cube' });
  scene = pRes.scene;
  const player = scene.entities.find((e) => e.id === pRes.createdId)!;
  player.tag = 'Player';
  player.transform.position = [0, 1, 6];
  player.health = {
    ...createDefaultComponent('health').health!,
    enabled: true,
    currentHp: 100,
    maxHp: 100,
    teamId: 1,
  };

  const gRes = createEntityInScene(scene, { name: 'Guard', preset: 'GuardNPC' });
  scene = gRes.scene;
  const guard = scene.entities.find((e) => e.id === gRes.createdId)!;
  guard.transform.position = [0, 1, 0];
  guard.transform.rotation = [0, 0, 0];

  const wRes = createEntityInScene(scene, { name: 'RotatedWall', preset: 'Cube' });
  scene = wRes.scene;
  const wall = scene.entities.find((e) => e.id === wRes.createdId)!;
  wall.transform.position = [0, 1, 3];
  wall.transform.rotation = [0, 45, 0];
  wall.transform.scale = [6, 3, 0.5];
  wall.collider = {
    ...createDefaultComponent('collider').collider!,
    enabled: true,
    shape: 'Box',
    size: [1, 1, 1],
    center: [0, 0, 0],
    isTrigger: false,
  };

  const state = createGameplayRuntimeState();
  stepAIBrains(scene, 0.05, state);
  assert.equal(guard.aiBrain?.blackboard?.canSeeTarget, false);

  // Move wall out of LOS -> AI should spot player and generate Combat GOAP plan
  wall.transform.position = [20, 1, 3];
  guard.aiBrain!.sightFovDeg = 180;
  stepAIBrains(scene, 0.05, state);
  assert.equal(guard.aiBrain?.blackboard?.canSeeTarget, true);
  assert.equal(typeof guard.aiBrain?.blackboard?.goapPlan, 'string');
  assert.ok((guard.aiBrain?.blackboard?.goapPlan as string).length > 0);
});

test('CSharpRuntime GetComponent cache returns stable proxies and clears on reset/destroy', () => {
  let scene = createDefaultScene();
  const res = createEntityInScene(scene, { name: 'CachedObj', preset: 'Cube' });
  scene = res.scene;
  const ent = scene.entities.find((e) => e.id === res.createdId)!;

  const rt = new CSharpRuntime();
  const p1 = rt.getOrCacheComponent(ent, 'Transform');
  const p2 = rt.getOrCacheComponent(ent, 'Transform');
  assert.ok(p1);
  assert.equal(p1, p2);
  assert.equal(rt.getComponentCacheSize(), 1);

  rt.resetInstances();
  assert.equal(rt.getComponentCacheSize(), 0);
});

test('Terrain Erosion brush, Biome Auto Scatter, and Spline Road Stamper update terrain buffers', () => {
  const baseHm = createInitialTerrainHeightmap(TERRAIN_SEG_X, TERRAIN_SEG_Z);
  const raised = applyTerrainBrush(baseHm, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 'Raise', 0.25, 1.5);
  const eroded = applyTerrainBrush(raised, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 'Erosion', 0.25, 1.0);
  assert.equal(eroded.length, raised.length);

  const biomeFoliage = applyBiomeScatterBrush([], eroded, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 0.28, 6);
  assert.ok(biomeFoliage.length >= 2);
  const sampleH = sampleHeightmapBilinear(eroded, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5);
  assert.ok(Number.isFinite(sampleH));

  const road = applySplineRoadStamp(
    eroded,
    undefined,
    undefined,
    TERRAIN_SEG_X,
    TERRAIN_SEG_Z,
    [0.2, 0.5],
    [0.8, 0.5],
    0.2,
    0.9,
    6,
  );
  assert.equal(road.heights.length, eroded.length);
  const centerIdx = Math.round(0.5 * TERRAIN_SEG_Z) * (TERRAIN_SEG_X + 1) + Math.round(0.5 * TERRAIN_SEG_X);
  assert.ok(road.extra[centerIdx * 4 + 2] > 0.2, 'Expected Gravel extra splat layer weight > 0.2 along road');
});

test('Audio adaptive stems, occlusion attenuation, and camera-relative Doppler pitch scale accurately', () => {
  const calmMix = computeAdaptiveMusicMix(0.05);
  const combatMix = computeAdaptiveMusicMix(0.95);
  assert.ok(combatMix.combatPercussionStem > calmMix.combatPercussionStem);
  assert.ok(combatMix.orchestraBrassStem > calmMix.orchestraBrassStem);

  const rt = new OrvexAudioRuntime();
  rt.updateAdaptiveMusic(0.8);
  assert.equal(rt.getAudioTelemetry().adaptiveIntensity, 0.8);

  const approachingPitch = computeDopplerPitchScale([0, 0, 0], [0, 0, 12], [0, 0, 20], [0, 0, -10]);
  assert.ok(approachingPitch > 1.02);

  let scene = createDefaultScene();
  const wallRes = createEntityInScene(scene, { name: 'Wall', preset: 'Cube' });
  scene = wallRes.scene;
  const wall = scene.entities.find((e) => e.id === wallRes.createdId)!;
  wall.transform.position = [0, 1, 5];
  wall.transform.scale = [4, 4, 1];
  wall.collider = {
    ...createDefaultComponent('collider').collider!,
    enabled: true,
    shape: 'Box',
    size: [1, 1, 1],
    center: [0, 0, 0],
    isTrigger: false,
  };

  const occ = evaluateAudioOcclusionFactor([0, 1, 0], [0, 1, 10], scene.entities);
  assert.equal(occ.occluded, true);
  assert.ok(occ.attenuationFactor < 0.6);
  assert.ok(occ.lowpassCutoffHz < 5000);
});
