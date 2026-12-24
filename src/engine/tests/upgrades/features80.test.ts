import assert from 'node:assert/strict';
import test from 'node:test';
import { CSHARP_TEMPLATES, CSharpRuntime } from '../../scripting/csharpRuntime';
import {
  ENGINE_80_CAPABILITIES,
  NetcodeLatencySimulator,
  computeAdaptiveMusicMix,
  computeOceanBuoyancyForces,
  computeSpatialAudioAcoustics,
  evaluateBlendShapeWeights,
  evaluateCombatHitMatrix,
  evaluateJointConstraint,
  evaluateNlaMixerTracks,
  generateWfcTileGrid,
  parseBvhMotionHeader,
  planGoapActions,
  retargetRigPose,
  scatterProceduralBiome,
  solveFabrikIk,
  stepProjectileBallistics,
} from '../../systems/packs/engineSystems80';
import { clampEnvironmentSettings, createDefaultShadowSettings } from '../../graphics/environment';
import { ShadowCacheController } from '../../graphics/lightCulling';
import { PhysicsWorld } from '../../physics/physicsWorld';
import { SceneDocument } from '../../core/types';

test('ShadowCacheController invalidates when shadowRigKey moves or resizes', () => {
  const cache = new ShadowCacheController();
  const shadows = { ...createDefaultShadowSettings(), staticCacheEnabled: true };
  const doc: SceneDocument = {
    version: 3,
    sceneName: 'Test',
    environment: clampEnvironmentSettings(undefined),
    entities: [],
  };

  const first = cache.shouldUpdateShadows(doc, shadows, false, '0:0:0:20:2048');
  assert.equal(first.update, true);
  assert.equal(first.cacheHit, false);

  const second = cache.shouldUpdateShadows(doc, shadows, false, '0:0:0:20:2048');
  assert.equal(second.update, false);
  assert.equal(second.cacheHit, true);

  const moved = cache.shouldUpdateShadows(doc, shadows, false, '4:0:0:20:2048');
  assert.equal(moved.update, true);
  assert.equal(moved.cacheHit, false);
});

test('CSharpRuntime supports [Test] execution, unregisterClass, completions, and profiling', () => {
  const vm = new CSharpRuntime();
  assert.ok(vm.getCompletionItems().length >= 20);

  const testSrc = CSHARP_TEMPLATES.UnitTestSuite.buildSource('SuiteAlpha');
  const compiled = vm.compileScriptSource('SuiteAlpha.cs', testSrc);
  assert.equal(compiled.success, true);

  const testResults = vm.runScriptUnitTests(testSrc);
  assert.equal(testResults.length, 2);
  assert.equal(testResults.every((r) => r.passed), true);

  const scene: SceneDocument = {
    version: 3,
    sceneName: 'ProfileTest',
    environment: clampEnvironmentSettings(undefined),
    entities: [
      {
        id: 'e1',
        name: 'Hero',
        tag: 'Player',
        active: true,
        parentId: null,
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        script: { enabled: true, className: 'HeroController', speed: 1, amplitude: 1, phaseOffset: 0 },
      },
    ],
  };
  const physics = new PhysicsWorld();
  vm.stepUpdate(
    scene,
    { w: false, a: false, s: false, d: false, space: false, shift: false },
    physics,
    0.016,
    0.016,
  );
  const profiles = vm.getScriptProfiles();
  assert.ok(profiles.some((p) => p.className === 'HeroController' && p.calls >= 1));

  assert.equal(vm.unregisterClass('SuiteAlpha.cs'), true);
  assert.equal(vm.hasClass('SuiteAlpha'), false);
});

test('engineSystems80 delivers deterministic IK, buoyancy, ballistics, GOAP, WFC, netcode, and 80 catalog entries', () => {
  assert.equal(ENGINE_80_CAPABILITIES.length, 80);

  const ik = solveFabrikIk(
    [
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    [1.2, 0.8, 0.2],
  );
  assert.ok(ik.converged);
  assert.ok(ik.endDistance <= 0.02);

  const buoy = computeOceanBuoyancyForces({
    position: [0, -0.5, 0],
    velocity: [0, 0, 0],
    mass: 100,
    volumeM3: 0.35,
    waterLevelY: 0,
    waveAmplitude: 0.2,
    waveFreq: 0.6,
    timeSec: 0,
  });
  assert.ok(buoy.buoyancyForceY > 0);
  assert.ok(buoy.netAccelY > 0);

  const shot = stepProjectileBallistics(
    { position: [0, 2, 0], velocity: [20, 10, 0], ageSec: 0 },
    [2, 0, 0],
    0.02,
    -9.81,
    0.1,
  );
  assert.ok(shot.position[0] > 1.5);

  const joint = evaluateJointConstraint('Hinge', 2.0, 0, -1.5, 1.5, 30, 0);
  assert.equal(joint.clampedValue, 1.5);
  assert.equal(joint.atLimit, true);

  const nla = evaluateNlaMixerTracks(
    [
      { name: 'A', startTime: 0, duration: 2, weight: 1, value: 0.5 },
      { name: 'B', startTime: 0.5, duration: 2, weight: 1, value: 1.5 },
    ],
    1.0,
  );
  assert.equal(nla.activeTracks.length, 2);

  const retargeted = retargetRigPose({ Spine: [0, 1.0, 0] }, 2.0, 1.5);
  assert.equal(retargeted.Spine[1], 0.75);

  const blend = evaluateBlendShapeWeights([{ name: 'Blink', weight: 1.4 }]);
  assert.equal(blend.Blink, 1);

  const bvh = parseBvhMotionHeader('ROOT Hips\nJOINT Spine\nFrames: 120\nFrame Time: 0.033333');
  assert.deepEqual(bvh.joints, ['Hips', 'Spine']);
  assert.equal(bvh.frames, 120);

  const goap = planGoapActions(
    { hasKey: false, doorOpen: false },
    { doorOpen: true },
    [
      { name: 'FindKey', cost: 1, preconditions: {}, effects: { hasKey: true } },
      { name: 'UnlockDoor', cost: 1, preconditions: { hasKey: true }, effects: { doorOpen: true } },
    ],
  );
  assert.deepEqual(goap.plan, ['FindKey', 'UnlockDoor']);

  const wfc = generateWfcTileGrid(6, 6, 99);
  assert.equal(wfc.length, 6);
  assert.equal(wfc[0].length, 6);

  const hit = evaluateCombatHitMatrix({ baseDamage: 50, zone: 'Head', armorRating: 100, critChance: 0 });
  assert.equal(hit.finalDamage, 50);

  const biome = scatterProceduralBiome(20, 20, 12, 10);
  assert.equal(biome.length, 10);

  const net = new NetcodeLatencySimulator();
  const s1 = net.step(1.0, 64, 0);
  assert.equal(s1.clientTick, 1);

  const mix = computeAdaptiveMusicMix(0.9);
  assert.ok(mix.combatPercussionStem > mix.ambientStem);

  const ac = computeSpatialAudioAcoustics({
    distanceM: 10,
    minDist: 2,
    maxDist: 22,
    relativeSpeedMs: 20,
    occludedByWall: true,
  });
  assert.ok(ac.dopplerPitch > 1.0);
  assert.equal(ac.lowpassCutoffHz, 950);
});
