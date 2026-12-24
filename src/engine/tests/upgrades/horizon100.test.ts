import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDefaultScene } from '../../scene/sceneOps';
import {
  GAME_FEEL_PRESETS,
  HORIZON_100_FEATURES,
  HORIZON_PILLARS,
  KEYMAP_PROFILES,
  STARTER_GAME_TEMPLATES,
  ZERO_404_PROP_KIT,
  advanceQuestObjective,
  buildStarterTemplateEntities,
  computeSurfaceNormalEulerDeg,
  detectHardwareQualityTier,
  evaluateCutsceneAtTime,
  filterHorizonFeatures,
  mergeTemplateIntoScene,
  sampleBuoyancyLift,
  sampleForceFieldAtPoint,
  sampleJumpArc,
  spawnProceduralPropKit,
  validateQuestGraph,
} from '../../systems/packs/horizon100';
import {
  createAtmosphericSkyMaterial,
  createShorelineWaterMaterial,
  createWindGrassField,
  updateAtmosphericSkyByHour,
} from '../../../renderer/upgrades/horizonAtmosphere';

test('HORIZON_100_FEATURES contains exactly 100 unique features across 10 pillars', () => {
  assert.equal(HORIZON_100_FEATURES.length, 100);
  const ids = new Set(HORIZON_100_FEATURES.map((f) => f.id));
  assert.equal(ids.size, 100);
  for (let i = 1; i <= 100; i++) {
    assert.ok(ids.has(i), `Missing feature ID ${i}`);
  }
  for (const pillar of HORIZON_PILLARS) {
    assert.equal(
      HORIZON_100_FEATURES.filter((f) => f.pillar === pillar).length,
      10,
      `Expected 10 features in pillar ${pillar}`,
    );
  }
  assert.ok(filterHorizonFeatures('skybox', 'All', 'All', 'All').length >= 1);
});

test('Zero-404 procedural prop kit spawns grounded multi-part entities', () => {
  assert.equal(ZERO_404_PROP_KIT.length, 10);
  for (const spec of ZERO_404_PROP_KIT) {
    const parts = spawnProceduralPropKit(spec.id, [2, 0, -3]);
    assert.ok(parts.length >= 4, `${spec.id} should have root + >=3 parts`);
    assert.equal(parts[0].parentId, null);
    for (let i = 1; i < parts.length; i++) {
      assert.equal(parts[i].parentId, parts[0].id);
    }
  }
});

test('Starter game templates build playable scenes and merge cleanly', () => {
  assert.equal(STARTER_GAME_TEMPLATES.length, 6);
  const base = createDefaultScene('3DCore');
  for (const tpl of STARTER_GAME_TEMPLATES) {
    const { entities, envPatch } = buildStarterTemplateEntities(tpl.id);
    assert.ok(entities.some((e) => e.camera?.primary), `${tpl.id} needs primary camera`);
    assert.ok(entities.some((e) => e.directionalLight), `${tpl.id} needs directional sun`);
    assert.equal(typeof envPatch.timeOfDayHours, 'number');
    const replaced = mergeTemplateIntoScene(base, tpl.id, 'replace');
    assert.equal(replaced.entities.length, entities.length);
  }
});

test('Game Feel jump arc and Cutscene Sequencer evaluate cleanly', () => {
  const arc = sampleJumpArc(GAME_FEEL_PRESETS.snappy_platformer.config, 1.5, 20);
  assert.equal(arc.length, 21);
  assert.ok(arc.some((p) => p.y > 2.0), 'Platformer jump should rise > 2m');

  const evalMid = evaluateCutsceneAtTime(
    [
      { id: 'c1', track: 'camera', timeSec: 0, label: 'A', easing: 'linear', position: [0, 0, 10], target: [0, 0, 0], fov: 60 },
      { id: 'c2', track: 'camera', timeSec: 2, label: 'B', easing: 'linear', position: [10, 4, 10], target: [0, 2, 0], fov: 40 },
      { id: 's1', track: 'subtitle', timeSec: 0.5, label: 'Sub', easing: 'step', text: 'Hello!' },
    ],
    1.0,
  );
  assert.equal(evalMid.cameraPos[0], 5);
  assert.equal(evalMid.cameraPos[1], 2);
  assert.equal(evalMid.fov, 50);
  assert.equal(evalMid.activeSubtitle, 'Hello!');
});

test('Quest graph validation, progression, buoyancy, force field, snap & hardware tiering', () => {
  const nodes = advanceQuestObjective(
    [
      { id: 'a', title: 'Start', kind: 'Reach', target: 'Gate', requiredCount: 1, currentCount: 0, rewardXp: 50, nextIds: ['b'], status: 'Active' },
      { id: 'b', title: 'Next', kind: 'Collect', target: 'Cell', requiredCount: 2, currentCount: 0, rewardXp: 100, nextIds: [], status: 'Locked' },
    ],
    'a',
    1,
  );
  assert.equal(nodes[0].status, 'Completed');
  assert.equal(nodes[1].status, 'Active');
  assert.equal(validateQuestGraph(nodes).valid, true);

  const cycleCheck = validateQuestGraph([
    { id: 'x', title: 'X', kind: 'Custom', target: '', requiredCount: 1, currentCount: 0, rewardXp: 0, nextIds: ['y'], status: 'Active' },
    { id: 'y', title: 'Y', kind: 'Custom', target: '', requiredCount: 1, currentCount: 0, rewardXp: 0, nextIds: ['x'], status: 'Locked' },
  ]);
  assert.equal(cycleCheck.valid, false);
  assert.ok(cycleCheck.cycleNodeIds.length > 0);

  const blast = sampleForceFieldAtPoint({ kind: 'Explosion', origin: [0, 0, 0], radius: 10, strength: 40 }, [2, 0, 0]);
  assert.ok(blast[0] > 0);

  const buoy = sampleBuoyancyLift({ waterLevelY: 0, bodyY: -0.5, bodyRadius: 1, velocityY: -1, waveHeight: 0.2, timeSec: 0 });
  assert.ok(buoy.submergedRatio > 0.4);
  assert.ok(buoy.netForceY > 0);

  const euler = computeSurfaceNormalEulerDeg([0, 1, 0]);
  assert.deepEqual(euler, [0, 0, 0]);
  assert.ok(KEYMAP_PROFILES.Blender.move === 'G');

  const sw = detectHardwareQualityTier('Google SwiftShader');
  assert.equal(sw.isSoftwareGl, true);
  assert.equal(sw.tier, 'SoftwareSafe');
  const rtx = detectHardwareQualityTier('NVIDIA GeForce RTX 4080');
  assert.equal(rtx.tier, 'Ultra');
});

test('Atmospheric sky, shoreline water, and wind grass shaders instantiate & dispose cleanly', () => {
  const sky = createAtmosphericSkyMaterial();
  updateAtmosphericSkyByHour(sky, 18.2);
  assert.ok(sky.uniforms.uSunDirection.value instanceof THREE.Vector3);
  sky.dispose();

  const water = createShorelineWaterMaterial();
  assert.ok(water.transparent);
  water.dispose();

  const grass = createWindGrassField({ count: 120, spread: 16 });
  assert.equal(grass.mesh.count, 120);
  grass.dispose();
});
