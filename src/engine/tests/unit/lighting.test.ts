import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyQualityPreset,
  createDefaultEnvironmentSettings,
  evaluateEnvironment,
  getActiveLightBudget,
  kelvinToRgb,
  resolveLightColor,
} from '../../graphics/environment';
import {
  ShadowCacheController,
  computeSceneShadowDirtyHash,
  cullLightsClustered,
  scaleShadowResolutionByDistance,
} from '../../graphics/lightCulling';
import {
  createDefaultScene,
  createEntityInScene,
  deserializeSceneJson,
  serializeSceneJson,
} from '../../scene/sceneOps';

test('kelvinToRgb maps warm candle (2200K), neutral daylight (5800K), and cool sky (10000K) accurately', () => {
  const warm = kelvinToRgb(2200);
  const daylight = kelvinToRgb(5800);
  const cool = kelvinToRgb(10000);

  assert.ok(warm[0] > warm[2], '2200K should have stronger red than blue');
  assert.ok(daylight[0] > 0.85 && daylight[1] > 0.85 && daylight[2] > 0.85);
  assert.ok(cool[2] > cool[0], '10000K should have stronger blue than red');

  const resolved = resolveLightColor([0.1, 0.2, 0.3], true, 2400);
  assert.ok(resolved[0] > 0.9);
  const unkelvined = resolveLightColor([0.1, 0.2, 0.3], false, 2400);
  assert.deepEqual(unkelvined, [0.1, 0.2, 0.3]);
});

test('applyQualityPreset configures Low/Medium/High/Ultra lighting & shadow profiles without resetting TimeOfDay', () => {
  const base = { ...createDefaultEnvironmentSettings(), timeOfDayHours: 17.5 };

  const low = applyQualityPreset(base, 'Low');
  assert.equal(low.qualityPreset, 'Low');
  assert.equal(low.shadows.cascadeCount, 1);
  assert.equal(low.shadows.resolution, 512);
  assert.equal(low.postProcess.bloomEnabled, false);
  assert.equal(low.timeOfDayHours, 17.5);
  assert.equal(getActiveLightBudget('Low'), 4);

  const ultra = applyQualityPreset(base, 'Ultra');
  assert.equal(ultra.qualityPreset, 'Ultra');
  assert.equal(ultra.shadows.cascadeCount, 4);
  assert.equal(ultra.shadows.resolution, 4096);
  assert.equal(ultra.postProcess.ssaoHalfRes, false);
  assert.equal(getActiveLightBudget('Ultra'), 32);

  const envEval = evaluateEnvironment({
    ...ultra,
    useCustomAmbientColors: true,
    ambientSkyColor: [0.9, 0.2, 0.1],
  });
  assert.ok(envEval.skyZenithColor[0] > 0.5);
});

test('cullLightsClustered handles 80+ dynamic Point & Spot lights within cluster grid and active light budget', () => {
  let scene = createDefaultScene();
  for (let i = 0; i < 64; i++) {
    const res = createEntityInScene(scene, {
      name: `ClusterPoint_${i}`,
      preset: i % 3 === 0 ? 'SpotLight' : 'PointLight',
    });
    scene = res.scene;
    const ent = scene.entities.find((e) => e.id === res.createdId)!;
    // Half in front of camera (+Z in view or -Z world), half behind camera (+Z world behind camera at z=10)
    if (i < 40) {
      ent.transform.position = [(i % 8) - 3.5, 1.5, -((Math.floor(i / 8)) * 4)];
    } else {
      ent.transform.position = [(i % 8) - 3.5, 1.5, 45 + i]; // behind camera at z=10 looking toward -Z
    }
  }

  const env = createDefaultEnvironmentSettings();
  const result = cullLightsClustered(
    scene.entities,
    {
      position: [0, 3, 10],
      forward: [0, 0, -1],
      right: [1, 0, 0],
      up: [0, 1, 0],
      fovDeg: 60,
      aspect: 16 / 9,
      nearClip: 0.1,
      farClip: 250,
    },
    16,
    env.shadows,
  );

  assert.equal(result.totalLights, 64);
  assert.equal(result.frustumVisibleCount, 40, 'Behind-camera lights must be frustum-culled');
  assert.equal(result.activeLights.length, 16, 'Active light pool must stay within budget');
  assert.ok(result.culledOutCount >= 48);
  assert.ok(result.activeClusterCount > 0);
  assert.ok(result.activeLights[0].score >= result.activeLights[15].score);
});

test('scaleShadowResolutionByDistance and ShadowCacheController skip redundant static shadow updates', () => {
  assert.equal(scaleShadowResolutionByDistance(2048, 8, 90, true), 2048);
  assert.equal(scaleShadowResolutionByDistance(2048, 45, 90, true), 1024);
  assert.equal(scaleShadowResolutionByDistance(2048, 75, 90, true), 512);

  let scene = createDefaultScene();
  const cube = createEntityInScene(scene, { name: 'StaticCaster', preset: 'Cube' });
  scene = cube.scene;
  const env = createDefaultEnvironmentSettings();
  env.shadows.staticCacheEnabled = true;
  env.shadows.staticCacheIntervalFrames = 5;

  const cache = new ShadowCacheController();
  const first = cache.shouldUpdateShadows(scene, env.shadows, false);
  assert.equal(first.update, true);
  assert.equal(first.cacheHit, false);

  const second = cache.shouldUpdateShadows(scene, env.shadows, false);
  assert.equal(second.update, false);
  assert.equal(second.cacheHit, true);

  // Move caster -> hash changes -> immediate shadow update
  const ent = scene.entities.find((e) => e.id === cube.createdId)!;
  const h1 = computeSceneShadowDirtyHash(scene);
  ent.transform.position[0] += 2.0;
  const h2 = computeSceneShadowDirtyHash(scene);
  assert.notEqual(h1, h2);

  const moved = cache.shouldUpdateShadows(scene, env.shadows, false);
  assert.equal(moved.update, true);
  assert.equal(moved.cacheHit, false);
});

test('SpotLight and LightProbe serialize & deserialize cleanly', () => {
  let scene = createDefaultScene();
  scene = createEntityInScene(scene, { name: 'RimSpot', preset: 'SpotLight' }).scene;
  scene = createEntityInScene(scene, { name: 'CourtyardProbe', preset: 'LightProbe' }).scene;
  scene.environment = applyQualityPreset(scene.environment!, 'Ultra');
  scene.environment.postProcess.toneMappingMode = 'AgX';

  const json = serializeSceneJson(scene);
  const parsed = deserializeSceneJson(json);
  assert.ok(parsed);
  assert.equal(parsed.environment?.qualityPreset, 'Ultra');
  assert.equal(parsed.environment?.postProcess.toneMappingMode, 'AgX');
  assert.ok(parsed.entities.some((e) => e.spotLight?.enabled && e.spotLight.outerConeDeg > 20));
  assert.ok(parsed.entities.some((e) => e.lightProbe?.enabled && e.lightProbe.range > 5));
});

test('applyLightingMode switches cleanly between Standard and AdvancedHDR pipelines and clamps HDR controls', async () => {
  const { applyLightingMode, clampEnvironmentSettings } = await import('../../graphics/environment');
  const def = createDefaultEnvironmentSettings();
  assert.equal(def.postProcess.lightingMode, 'AdvancedHDR');

  const standard = applyLightingMode(def, 'Standard');
  assert.equal(standard.postProcess.lightingMode, 'Standard');
  assert.equal(standard.postProcess.hdrEnabled, false);
  assert.equal(standard.postProcess.bloomEnabled, false);
  assert.equal(standard.postProcess.ssaoEnabled, false);
  assert.equal(standard.shadows.cascadeCount, 2);

  const adv = applyLightingMode(standard, 'AdvancedHDR');
  assert.equal(adv.postProcess.lightingMode, 'AdvancedHDR');
  assert.equal(adv.postProcess.hdrEnabled, true);
  assert.equal(adv.postProcess.bloomEnabled, true);
  assert.equal(adv.postProcess.ssaoEnabled, true);
  assert.ok(adv.shadows.cascadeCount >= 3);
  assert.ok(adv.shadows.resolution >= 2048);

  const clamped = clampEnvironmentSettings({
    ...adv,
    postProcess: {
      ...adv.postProcess,
      sharpness: 5.0,
      renderScale: 0.1,
      exposureCompensation: 9.0,
    },
  });
  assert.equal(clamped.postProcess.sharpness, 1.0);
  assert.equal(clamped.postProcess.renderScale, 0.5);
  assert.equal(clamped.postProcess.exposureCompensation, 2.0);
});

test('resolveProjectRenderMode maps Empty3D/3DCore to 3DCore and other templates to 3DHDR', async () => {
  const { resolveProjectRenderMode } = await import('../../graphics/environment');
  assert.equal(resolveProjectRenderMode('3DCore'), '3DCore');
  assert.equal(resolveProjectRenderMode('Empty3D'), '3DCore');
  assert.equal(resolveProjectRenderMode('3DHDR'), '3DHDR');
  assert.equal(resolveProjectRenderMode('RealisticLighting'), '3DHDR');
  assert.equal(resolveProjectRenderMode('CSharpStarter'), '3DHDR');
  assert.equal(resolveProjectRenderMode('ActionHUDStarter'), '3DHDR');
});

test('3DCore mode defaults to Medium and strictly caps quality, shadows, and UDR/HDR features', async () => {
  const { applyLightingMode, applyShadowPreset, clampEnvironmentSettings } = await import(
    '../../graphics/environment'
  );
  const coreEnv = createDefaultEnvironmentSettings('3DCore');
  assert.equal(coreEnv.renderMode, '3DCore');
  assert.equal(coreEnv.qualityPreset, 'Medium');
  assert.equal(coreEnv.shadows.preset, 'Medium');
  assert.equal(coreEnv.shadows.cascadeCount, 2);
  assert.equal(coreEnv.shadows.resolution, 1024);
  assert.equal(coreEnv.postProcess.lightingMode, 'Standard');
  assert.equal(coreEnv.postProcess.hdrEnabled, false);
  assert.equal(coreEnv.volumetricFogStrength, 0);

  const triedUltra = applyQualityPreset(coreEnv, 'Ultra');
  assert.equal(triedUltra.qualityPreset, 'Medium');
  assert.equal(triedUltra.shadows.cascadeCount, 2);
  assert.equal(triedUltra.shadows.resolution, 1024);
  assert.equal(triedUltra.postProcess.lightingMode, 'Standard');
  assert.equal(triedUltra.postProcess.hdrEnabled, false);
  assert.equal(triedUltra.postProcess.bloomEnabled, false);
  assert.equal(triedUltra.postProcess.ssaoEnabled, false);
  assert.equal(triedUltra.postProcess.ssrEnabled, false);

  const triedLow = applyQualityPreset(coreEnv, 'Low');
  assert.equal(triedLow.qualityPreset, 'Low');
  assert.equal(triedLow.shadows.cascadeCount, 1);

  const triedHighShadows = applyShadowPreset(coreEnv.shadows, 'Ultra', '3DCore');
  assert.equal(triedHighShadows.preset, 'Medium');
  assert.equal(triedHighShadows.cascadeCount, 2);
  assert.equal(triedHighShadows.resolution, 1024);

  const triedAdvHdr = applyLightingMode(coreEnv, 'AdvancedHDR');
  assert.equal(triedAdvHdr.postProcess.lightingMode, 'Standard');
  assert.equal(triedAdvHdr.postProcess.hdrEnabled, false);

  const triedManualClamp = clampEnvironmentSettings({
    ...coreEnv,
    qualityPreset: 'Ultra',
    volumetricFogStrength: 0.9,
    shadows: {
      ...coreEnv.shadows,
      preset: 'Ultra',
      cascadeCount: 4,
      resolution: 4096,
      maxDistance: 200,
    },
    postProcess: {
      ...coreEnv.postProcess,
      lightingMode: 'AdvancedHDR',
      hdrEnabled: true,
      bloomEnabled: true,
      ssaoEnabled: true,
      ssrEnabled: true,
      antiAliasing: 'TAA',
    },
  });
  assert.equal(triedManualClamp.qualityPreset, 'Medium');
  assert.equal(triedManualClamp.volumetricFogStrength, 0);
  assert.equal(triedManualClamp.shadows.preset, 'Medium');
  assert.equal(triedManualClamp.shadows.cascadeCount, 2);
  assert.equal(triedManualClamp.shadows.resolution, 1024);
  assert.equal(triedManualClamp.shadows.maxDistance, 65);
  assert.equal(triedManualClamp.postProcess.lightingMode, 'Standard');
  assert.equal(triedManualClamp.postProcess.hdrEnabled, false);
  assert.equal(triedManualClamp.postProcess.bloomEnabled, false);
  assert.equal(triedManualClamp.postProcess.ssaoEnabled, false);
  assert.equal(triedManualClamp.postProcess.ssrEnabled, false);
  assert.equal(triedManualClamp.postProcess.antiAliasing, 'FXAA');
});

test('3DHDR starter scene is clean with natural crisp daylight defaults', () => {
  const hdrEnv = createDefaultEnvironmentSettings('3DHDR');
  assert.equal(hdrEnv.renderMode, '3DHDR');
  assert.equal(hdrEnv.qualityPreset, 'High');
  assert.equal(hdrEnv.postProcess.lightingMode, 'AdvancedHDR');
  assert.equal(hdrEnv.postProcess.hdrEnabled, true);
  assert.equal(hdrEnv.shadows.crispMode, true);
  assert.ok(hdrEnv.shadows.softnessPCSS <= 0.2);

  const hdrScene = createDefaultScene('3DHDR');
  assert.equal(hdrScene.entities.length, 2);
  assert.ok(hdrScene.entities.some((e) => e.name === 'Main Camera' && e.camera?.enabled));
  assert.ok(
    hdrScene.entities.some((e) => e.name === 'Directional Light' && e.directionalLight?.enabled),
  );

  const coreScene = createDefaultScene('3DCore');
  assert.equal(coreScene.entities.length, 2);
  assert.equal(coreScene.environment?.renderMode, '3DCore');
  assert.equal(coreScene.environment?.qualityPreset, 'Medium');
});

test('3DHDR resolves legacy templates and keeps High/Ultra/AdvancedHDR unlocked after Low/Medium', async () => {
  const {
    applyLightingMode,
    applyQualityPreset,
    applyShadowPreset,
    clampEnvironmentSettings,
    createDefaultEnvironmentSettings,
    resolveProjectRenderMode,
  } = await import('../../graphics/environment');

  assert.equal(resolveProjectRenderMode('3DHDR'), '3DHDR');
  assert.equal(resolveProjectRenderMode('RealisticLighting'), '3DHDR');
  assert.equal(resolveProjectRenderMode('CSharpStarter'), '3DHDR');
  assert.equal(resolveProjectRenderMode('ActionHUDStarter'), '3DHDR');
  assert.equal(resolveProjectRenderMode('3DCore'), '3DCore');
  assert.equal(resolveProjectRenderMode('Empty3D'), '3DCore');

  let env = createDefaultEnvironmentSettings('3DHDR');
  env = applyQualityPreset(env, 'Low');
  assert.equal(env.qualityPreset, 'Low');
  assert.equal(env.postProcess.lightingMode, 'Standard');

  const restored = applyLightingMode(env, 'AdvancedHDR');
  assert.equal(restored.renderMode, '3DHDR');
  assert.equal(restored.postProcess.lightingMode, 'AdvancedHDR');
  assert.equal(restored.postProcess.hdrEnabled, true);
  assert.ok(restored.shadows.cascadeCount >= 3);
  assert.ok(restored.shadows.resolution >= 2048);

  const ultra = applyQualityPreset(env, 'Ultra');
  assert.equal(ultra.qualityPreset, 'Ultra');
  assert.equal(ultra.shadows.preset, 'Ultra');
  assert.equal(ultra.shadows.cascadeCount, 4);
  assert.equal(ultra.shadows.resolution, 4096);
  assert.equal(ultra.postProcess.antiAliasing, 'SMAA');

  const customClamp = clampEnvironmentSettings({
    ...ultra,
    shadows: applyShadowPreset(ultra.shadows, 'Ultra', '3DHDR'),
  });
  assert.equal(customClamp.shadows.resolution, 4096);
  assert.equal(customClamp.postProcess.hdrEnabled, true);
});


