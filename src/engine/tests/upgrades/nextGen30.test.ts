import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultComponent, createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import { createNextGenRenderGraph, NEXTGEN_RENDER_PASS_ORDER } from '../../../renderer/pipeline/renderGraph';
import {
  blendTaaHistorySample,
  buildSceneBvhTree,
  computeAnamorphicLensFlare,
  computeFsrUpscaleDimensions,
  computeHaltonJitterOffset,
  computeHybridRayShadowPlan,
  computeWeatherSurfaceWetness,
  evaluatePerObjectMotionBlur,
  evaluateSubsurfaceScattering,
  projectDecalBoxOntoPoint,
  traceBvhShadowRay,
  VirtualShadowMapPageCache,
} from '../../systems/nextGen/nextGenGraphics';
import {
  applyAndStepStatusEffects,
  createCombatRuntimeState,
  createDefaultBehaviorTreeConfig,
  evaluateNpcDailySchedule,
  evaluateUtilityAiAndReserveSlot,
  FactionAggroStatusSystem,
  selectDialogueChoice,
  startDialogueSession,
  stepBehaviorTreeGraph,
  stepCombatComboState,
  stepDialogueSubtitle,
} from '../../systems/nextGen/nextGenGameplay';
import {
  createXpbdClothGrid,
  evaluateAudioLipSyncMorphs,
  evaluateMotionMatchingPose,
  instantiateWfcToScene,
  retargetBonePositions,
  runWaveFunctionCollapse,
  sliceBoxMeshAlongPlane,
  solveDualFootTerrainLock,
  stepRaycastVehicleDrivetrain,
  stepXpbdCloth,
} from '../../systems/nextGen/nextGenPhysicsAndProcgen';
import {
  applySelectiveEntityMerge,
  applyVertexPaintBrushStroke,
  buildCollaboratorFrustumLines,
  buildCrashTelemetrySnapshot,
  buildMeshletClusters,
  computeBinauralHrtfAndRoomOcclusion,
  computeSemanticSceneDiff,
  createDefaultAdaptiveMusicStems,
  createNamedSceneCheckpoint,
  evaluateFoliageWindDisplacement,
  evaluateProgressiveStreamQueue,
  FlamegraphRingBuffer,
  NEXTGEN_30_FEATURES,
  remapKeybindSafe,
  restoreSceneFromCheckpoint,
  runGameplayUnitTestSuite,
  runPlaytestMacroAssertion,
  ServerHitboxRewindBuffer,
  stepAdaptiveMusicStems,
  validateModBundleManifest,
} from '../../systems/nextGen/nextGenEditorAndAudioNet';

test('NEXTGEN_30_FEATURES catalog contains exactly 30 distinct features', () => {
  assert.equal(NEXTGEN_30_FEATURES.length, 30);
  const ids = new Set(NEXTGEN_30_FEATURES.map((f) => f.id));
  assert.equal(ids.size, 30);
});

test('Next-Gen Graphics (01-04, 21-22): BVH ray shadow, TAA/FSR, SSS, decals, wetness, VSM cache, motion blur & render graph', () => {
  const createdBlocker = createEntityInScene(createDefaultScene(), { name: 'Blocker', preset: 'Cube' });
  const scene = {
    ...createdBlocker.scene,
    entities: createdBlocker.scene.entities.map((e) =>
      e.id === createdBlocker.createdId
        ? { ...e, transform: { ...e.transform, position: [0, 1, 0] as [number, number, number], scale: [2, 2, 2] as [number, number, number] } }
        : e,
    ),
  };
  const bvh = buildSceneBvhTree(scene.entities);
  const ray = traceBvhShadowRay(bvh, [0, 0.2, -4], [0, 0.2, 1], 15);
  assert.equal(ray.occluded, true);
  assert.equal(computeHybridRayShadowPlan('WebGPU', scene.entities.length).mode, 'WebGPU_BVH_Compute');

  const jitter = computeHaltonJitterOffset(3, 1920, 1080);
  assert.ok(Math.abs(jitter[0]) > 0);
  const fsr = computeFsrUpscaleDimensions(1920, 1080, 0.75);
  assert.equal(fsr.internalWidth, 1440);
  assert.ok(fsr.pixelSavingsPct > 40);
  const taa = blendTaaHistorySample([1, 1, 1], [0, 0, 0], [0.2, 0.2, 0.2], [0.9, 0.9, 0.9], 0.2);
  assert.ok(taa[0] >= 0.2 && taa[0] <= 1.0);

  const sss = evaluateSubsurfaceScattering({
    normal: [0, 1, 0],
    lightDir: [0, 0.2, -1],
    viewDir: [0, 0, 1],
    baseColor: [0.8, 0.5, 0.4],
    subsurfaceColor: [1, 0.2, 0.1],
    strength: 0.8,
    thickness: 0.2,
    dualSpecularLobe: 0.5,
  });
  assert.ok(sss.scatterRgb[0] > 0.3);
  assert.ok(sss.dualSpecGain > 1.0);

  const decal = projectDecalBoxOntoPoint([0, 0, 0], [1, 1, 1], [0, 0, 0]);
  assert.equal(decal.inside, true);
  assert.equal(decal.edgeFade, 1);

  const wet = computeWeatherSurfaceWetness([0.5, 0.5, 0.5], 0.8, 1.0, { weather: 'Storm', weatherIntensity: 1.0 });
  assert.ok(wet.wetRoughness < 0.3);

  const vsm = new VirtualShadowMapPageCache(8, 64);
  const first = vsm.requestPagesForBounds([-5, -5], [5, 5], 20, 1);
  assert.ok(first.reRenderedPages > 0);
  const second = vsm.requestPagesForBounds([-5, -5], [5, 5], 20, 2);
  assert.equal(second.reRenderedPages, 0);
  assert.ok(second.cachedHits > 0);

  const mb = evaluatePerObjectMotionBlur([0.4, 0.5], [0.45, 0.5]);
  assert.ok(mb.blurLengthPx > 1);
  const flare = computeAnamorphicLensFlare([2.2, 1.8, 1.5], 1.0, 0.8);
  assert.ok(flare.streakRgb[2] > 0);

  const graph = createNextGenRenderGraph({});
  assert.deepEqual(graph.getRegisteredPassIds(), [...NEXTGEN_RENDER_PASS_ORDER]);
  assert.equal(graph.validateResourceBarriers().valid, true);
});

test('Next-Gen Gameplay (05-08, 23-24): BT, Dialogue, Combat Combo, Schedule, Utility AI, Faction & Statuses', () => {
  const bt = createDefaultBehaviorTreeConfig();
  const btRes = stepBehaviorTreeGraph(bt, { canSeeTarget: true, isAlerted: false });
  assert.equal(btRes.rootStatus, 'Success');
  assert.deepEqual(btRes.executedActions, ['attackTarget']);

  const dlg = createDefaultComponent('dialogueGraph').dialogueGraph!;
  let sess = startDialogueSession(dlg);
  assert.equal(sess.active, true);
  sess = stepDialogueSubtitle(sess, 1.0, 20);
  assert.equal(sess.revealedChars, 20);
  sess = selectDialogueChoice(dlg, sess, 'c_intel');
  assert.equal(sess.currentNodeId, 'dlg_intel');

  const actor = createDefaultComponent('combatActor').combatActor!;
  let cState = createCombatRuntimeState();
  let stepRes = stepCombatComboState(actor, cState, 0.016, true, false);
  cState = stepRes.nextState;
  assert.equal(cState.phase, 'Startup');
  stepRes = stepCombatComboState(actor, cState, 0.12, false, true);
  cState = stepRes.nextState;
  assert.equal(cState.phase, 'Active');
  assert.ok(cState.hitStopRemainingMs > 0);

  const sched = evaluateNpcDailySchedule([{ startHour: 8, endHour: 18, activity: 'ShopOpen', targetPos: [2, 0, 2] }], 13, 'Autumn');
  assert.equal(sched.doorOpen, true);
  assert.ok(sched.foliageSeasonTint[0] > sched.foliageSeasonTint[2]);

  const so = createDefaultComponent('smartObject').smartObject!;
  const util = evaluateUtilityAiAndReserveSlot('npc_1', [0, 0, 0], { fatigue: 0.9 }, [{ entityId: 'camp_1', pos: [2, 0, 0], smartObject: so }]);
  assert.equal(util.chosenEntityId, 'camp_1');
  assert.deepEqual(util.updatedObjects[0].smartObject.occupiedByEntityIds, ['npc_1']);

  const fac = new FactionAggroStatusSystem();
  assert.equal(fac.resolveRelation({ Guard: { Bandit: 'Hostile' } }, 'Guard', 'Bandit'), 'Hostile');
  const aggro = fac.addThreat('boss_1', 'player_1', 42);
  assert.equal(aggro.topTargetId, 'player_1');

  const st = applyAndStepStatusEffects([], { id: 'Stun', durationSec: 2, dps: 10 }, 0.5);
  assert.equal(st.isStunned, true);
  assert.equal(st.totalDotDamage, 5);
});

test('Next-Gen Physics & Procgen (09-12, 25-26): XPBD Cloth, Motion Match, WFC, Vehicle, Mesh Slice, Retarget & LipSync', () => {
  const cloth = createXpbdClothGrid(4, 4, 0.25);
  const initialBottomY = cloth.particles[cloth.particles.length - 1].pos[1];
  stepXpbdCloth(cloth, 0.016, { windVec: [4, 0, 2] });
  assert.notEqual(cloth.particles[cloth.particles.length - 1].pos[1], initialBottomY);

  const mm = evaluateMotionMatchingPose(6.0, 0);
  assert.equal(mm.matchedClip, 'Run');
  const ik = solveDualFootTerrainLock(1.2, 0.35, 0.0);
  assert.ok(ik.pelvisDrop > 0);

  const wfc = runWaveFunctionCollapse(4, 4, 777);
  assert.equal(wfc.tiles.length, 16);
  const populated = instantiateWfcToScene(createDefaultScene(), wfc, 4);
  assert.ok(populated.entities.length >= createDefaultScene().entities.length);

  const veh = createDefaultComponent('vehicle').vehicle!;
  const drv = stepRaycastVehicleDrivetrain(veh, { speedMs: 8, rpm: 2400, gear: 1, slipRatio: 0, wheelCompressions: [0.5, 0.5, 0.5, 0.5] }, [0.25, 0.25, 0.25, 0.25], 1, 0, 0.2);
  assert.ok(drv.speedKmh > 25);

  const sliced = sliceBoxMeshAlongPlane([1, 1, 1], [0, 0, 0], [1, 0, 0]);
  assert.ok(sliced.positiveHalf.estimatedVolume > 0 && sliced.negativeHalf.estimatedVolume > 0);

  const retargeted = retargetBonePositions({ Head: [0, 1.6, 0] }, { Head: 'mixamorig:Head' }, 1.6, 3.2);
  assert.equal(retargeted['mixamorig:Head'][1], 3.2);
  const lips = evaluateAudioLipSyncMorphs([0.3, -0.35, 0.4, -0.2]);
  assert.ok(lips.jawOpen > 0.5);
});

test('Next-Gen Editor, Audio, Netcode & Modding (13-20, 27-30)', () => {
  const paint = applyVertexPaintBrushStroke([0, 0, 0, 5, 0, 0], [0, 0], [0, 0, 0], 1.5, 1.0, 1.0);
  assert.equal(paint.paintedVertexCount, 1);
  assert.equal(paint.updatedWeights[0], 1);

  const base = createDefaultScene();
  const modified = createEntityInScene(base, { name: 'DiffSphere', preset: 'Sphere' }).scene;
  const chk = createNamedSceneCheckpoint(base, 'BaseSnapshot');
  const diff = computeSemanticSceneDiff(base, modified);
  assert.equal(diff.added.length, 1);
  const merged = applySelectiveEntityMerge(base, modified, diff.added[0].id);
  assert.equal(merged.entities.length, modified.entities.length);
  const restored = restoreSceneFromCheckpoint(chk, [chk]);
  assert.equal(restored.entities.length, base.entities.length);

  const flame = new FlamegraphRingBuffer(16);
  const f = flame.pushFrame(1, [{ name: 'Render', category: 'Render', startMs: 0, durationMs: 32 }], 60);
  assert.equal(f.gcSpikeDetected, true);

  const suite = runGameplayUnitTestSuite(base);
  assert.ok(suite.every((r) => r.passed));
  const macro = runPlaytestMacroAssertion(base, [{ tick: 1, moveAxis: [0, 1], jump: false, attack: false }], [60]);
  assert.equal(macro.passed, true);

  const hrtf = computeBinauralHrtfAndRoomOcclusion([0, 0, 0], [1, 0, 0], [5, 0, 0], 2, 100, 0.25);
  assert.ok(hrtf.panStereo > 0.9);
  assert.ok(hrtf.lowPassCutoffHz < 5000);

  const rewind = new ServerHitboxRewindBuffer(250);
  rewind.recordFrame(1000, [{ entityId: 'p2', position: [0, 1, 0], halfExtents: [0.5, 1, 0.5] }]);
  rewind.recordFrame(1100, [{ entityId: 'p2', position: [3, 1, 0], halfExtents: [0.5, 1, 0.5] }]);
  const hit = rewind.evaluateRewoundHit('p2', [0, 1, 5], [0, 0, -1], 100, 1100);
  assert.equal(hit.hit, true);

  const frustum = buildCollaboratorFrustumLines({
    clientId: 'c2',
    displayName: 'Peer',
    color: '#3b82f6',
    sceneName: 'Main',
    selectedEntityId: null,
    cursorWorldPos: [1, 0, 1],
    lastSeenAt: Date.now(),
  });
  assert.ok(frustum.spreadRadius > 0);

  const meshlets = buildMeshletClusters([0, 0, 0, 1, 0, 0, 0, 1, 0], 64);
  assert.equal(meshlets.length, 1);
  assert.ok(evaluateProgressiveStreamQueue(modified.entities, [0, 0, 0], 4).length >= 1);

  const wz = createDefaultComponent('windZone').windZone!;
  const disp = evaluateFoliageWindDisplacement([1, 0, 1], [{ pos: [0, 0, 0], zone: wz }], 0.5);
  assert.ok(disp[0] > 0);

  const music = stepAdaptiveMusicStems(createDefaultAdaptiveMusicStems(), 'Combat', 1.25, 0.5);
  assert.equal(music.nextState.activeMood, 'Combat');
  assert.ok(music.nextState.stemVolumes.Combat > 0.5);

  const kb = remapKeybindSafe({ Jump: 'Space', Interact: 'E' }, 'Jump', 'E');
  assert.equal(kb.swappedWithAction, 'Interact');
  assert.equal(kb.bindings.Interact, 'Space');

  const crash = buildCrashTelemetrySnapshot(base, 'OOM test');
  assert.equal(crash.entityCount, base.entities.length);
  const mod = validateModBundleManifest('{"modId":"m1","name":"TestMod","version":"1.0.0","entries":[1,2]}');
  assert.equal(mod.valid, true);
});
