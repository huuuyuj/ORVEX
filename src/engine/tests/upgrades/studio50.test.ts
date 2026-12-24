import assert from 'node:assert/strict';
import test from 'node:test';
import { runOffThreadMeshOptimization } from '../../assets/assetWorker';
import {
  advanceQuestObjective,
  applyGamepadDeadzone,
  buildHlodClustersFromScene,
  computeAudioMixerEffectiveGains,
  computeRvoAvoidanceVelocity,
  createDefaultAudioMixer,
  dispatchEventChannels,
  executeDevConsoleCommand,
  packTextureAtlasShelf,
  projectMinimapMarkers,
  rollWeightedLootTable,
  stepAiSensoryPerception,
  STUDIO_50_FEATURES,
} from '../../systems/packs/gameplayUpgradePack';
import { createDefaultComponent, createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import {
  applyGreyboxExtrudeScale,
  applyLutColorGrading,
  buildSplineRibbonMesh,
  canLayersCollide,
  combinePhysicsMaterials,
  computeExposureHistogram,
  computeHeightBlendWeights,
  computeLookAtAimAngles,
  computeMultiEntityCentroid,
  computePrefabVisualDiff,
  computeRulerMeasurement,
  createDefaultCollisionMatrix,
  createVerletRopeState,
  dropEntityToSurface,
  evaluate2DDirectionalBlendTree,
  evaluateFCurveTrack,
  evaluateLightCookieAndIes,
  evaluateStructuralStressCollapse,
  filterBoneWeightsByMask,
  parseCubeLutText,
  sampleFroxelFogVolumes,
  stepActiveRagdollHitReaction,
  stepDynamicResolutionScale,
  stepProCharacterController,
  stepVerletRopeSimulation,
  toggleCollisionLayerPair,
} from '../../systems/packs/studioUpgradePack';
import { PatchEntityCommand, UndoHistory } from '../../editor/undoHistory';
import { PrefabDocument, QuestNodeConfig } from '../../core/types';

test('Group 1 Graphics: LUT .CUBE, EV histogram, Cookie/IES, Froxel Fog, DRS & Height-Blend', () => {
  const cubeText = [
    'TITLE "Teal Orange Studio"',
    'LUT_3D_SIZE 2',
    '0 0 0',
    '1 0 0',
    '0 1 0',
    '1 1 1',
  ].join('\n');
  const parsed = parseCubeLutText(cubeText);
  assert.equal(parsed.title, 'Teal Orange Studio');
  assert.equal(parsed.size, 2);
  assert.equal(parsed.data.length, 12);

  const graded = applyLutColorGrading([0.6, 0.4, 0.2], 'CinematicTealOrange', 1.0);
  assert.ok(graded[0] > 0.6);

  const pixels = new Uint8Array([
    255, 255, 255, 255, // clipped bright
    5, 5, 5, 255,       // crushed dark
    120, 120, 120, 255,
    180, 140, 100, 255,
  ]);
  const hist = computeExposureHistogram(pixels);
  assert.equal(hist.bins.length, 32);
  assert.equal(hist.clippedHighlightsPct, 25);
  assert.equal(hist.crushedShadowsPct, 25);

  const windowMask = evaluateLightCookieAndIes([0.5, 0.5], 'WindowGrate', 'SpotNarrow');
  assert.ok(windowMask > 0);
  const edgeMask = evaluateLightCookieAndIes([0.05, 0.05], 'WindowGrate', 'SpotNarrow');
  assert.ok(windowMask > edgeMask);

  const base = createDefaultScene();
  const fogRes = createEntityInScene(base, { name: 'FroxelBox', preset: 'FogVolume' });
  const fogScene = {
    ...fogRes.scene,
    entities: fogRes.scene.entities.map((e) =>
      e.id === fogRes.createdId && e.fogVolume
        ? {
            ...e,
            transform: { ...e.transform, position: [0, 1, 0] as [number, number, number] },
            fogVolume: { ...e.fogVolume, density: 0.4, size: [6, 6, 6] as [number, number, number] },
          }
        : e,
    ),
  };
  const insideFog = sampleFroxelFogVolumes([0, 1, 0], fogScene.entities);
  assert.ok(insideFog.density > 0.1);
  const outsideFog = sampleFroxelFogVolumes([50, 1, 50], fogScene.entities);
  assert.equal(outsideFog.density, 0);

  const loweredScale = stepDynamicResolutionScale(1.0, 24.0, 60, 0.65);
  assert.ok(loweredScale < 1.0);
  const raisedScale = stepDynamicResolutionScale(0.75, 8.0, 60, 0.65);
  assert.ok(raisedScale > 0.75);

  const weights = computeHeightBlendWeights([0.9, 0.1], [0.5, 0.5], 0.35);
  assert.ok(weights[0] > weights[1]);
  assert.ok(Math.abs(weights[0] + weights[1] - 1) < 0.001);
});

test('Group 2 Editor UX & Level Design: Spline mesh, Greybox extrude, Centroid, Ruler, Prefab diff, Drop & Undo timeline', () => {
  const splineComp = createDefaultComponent('spline').spline!;
  const mesh = buildSplineRibbonMesh(splineComp);
  assert.ok(mesh.positions.length > 12);
  assert.ok(mesh.indices.length > 6);
  assert.ok(mesh.totalLengthMeters > 1);

  const base = createDefaultScene();
  const gb = createEntityInScene(base, { name: 'RoomBlock', preset: 'GreyboxBlock' });
  const gbEnt = gb.scene.entities.find((e) => e.id === gb.createdId)!;
  assert.ok(gbEnt.greybox);
  const extruded = applyGreyboxExtrudeScale(gbEnt, { ...gbEnt.greybox, faceExtrudeDepth: 2 }, 'y');
  assert.equal(extruded.transform.scale[1], gbEnt.transform.scale[1] + 2);

  const c1 = createEntityInScene(gb.scene, { name: 'A', preset: 'Cube' });
  const c2 = createEntityInScene(c1.scene, { name: 'B', preset: 'Cube' });
  const positioned = c2.scene.entities.map((e) => {
    if (e.id === c1.createdId) return { ...e, transform: { ...e.transform, position: [0, 0, 0] as [number, number, number] } };
    if (e.id === c2.createdId) return { ...e, transform: { ...e.transform, position: [4, 2, -2] as [number, number, number] } };
    return e;
  });
  const centroid = computeMultiEntityCentroid(positioned, [c1.createdId, c2.createdId]);
  assert.deepEqual(centroid, [2, 1, -1]);

  const ruler = computeRulerMeasurement([0, 0, 0], [1, 0, 0], [1, 1, 0]);
  assert.equal(ruler.distanceMeters, 1);
  assert.equal(ruler.angleDeg, 90);
  assert.equal(ruler.passesHumanDoorway, true);

  const prefab: PrefabDocument = {
    version: 1,
    guid: 'pref_1',
    name: 'CratePrefab',
    rootEntityId: c1.createdId,
    entities: [positioned.find((e) => e.id === c1.createdId)!],
    createdAt: new Date().toISOString(),
  };
  const modifiedInstance = {
    ...prefab.entities[0],
    name: 'Crate_Overridden',
    prefabRef: {
      prefabAssetPath: 'Prefabs/CratePrefab.orvex.prefab',
      prefabName: 'CratePrefab',
      prefabGuid: 'pref_1',
      sourceEntityId: c1.createdId,
      overrides: [{ targetSourceEntityId: c1.createdId, path: '/name', value: 'Crate_Overridden' }],
    },
  };
  const diff = computePrefabVisualDiff(prefab, modifiedInstance);
  assert.ok(diff.some((d) => d.path === '/name'));

  // Drop entity onto RoomBlock below (topY = 1.5 -> center y = 2.5) and onto open Plane at [4, 8, 4] (center y = 1)
  const floatingOnBlock = {
    ...positioned.find((e) => e.id === c1.createdId)!,
    transform: { ...positioned.find((e) => e.id === c1.createdId)!.transform, position: [0, 8, 0] as [number, number, number], scale: [1, 2, 1] as [number, number, number] },
  };
  const droppedOnBlock = dropEntityToSurface(floatingOnBlock, c2.scene, 0);
  assert.equal(droppedOnBlock.transform.position[1], 2.5);

  const floatingOverGround = {
    ...floatingOnBlock,
    transform: { ...floatingOnBlock.transform, position: [4, 8, 4] as [number, number, number] },
  };
  const droppedOnGround = dropEntityToSurface(floatingOverGround, c2.scene, 0);
  assert.equal(droppedOnGround.transform.position[1], 1);

  // Undo timeline + jumpToUndoCount
  const history = new UndoHistory(20);
  let doc = createDefaultScene();
  const targetId = doc.entities[0].id;
  doc = history.executeCommand(doc, new PatchEntityCommand(targetId, { name: doc.entities[0].name }, { name: 'StepOne' }, 'Rename One'));
  doc = history.executeCommand(doc, new PatchEntityCommand(targetId, { name: 'StepOne' }, { name: 'StepTwo' }, 'Rename Two'));
  const tl = history.getHistoryTimeline();
  assert.equal(tl.undoItems.length, 2);
  const jumpedBack = history.jumpToUndoCount(1, doc);
  assert.ok(jumpedBack);
  assert.equal(jumpedBack.entities.find((e) => e.id === targetId)?.name, 'StepOne');
  const jumpedForward = history.jumpToUndoCount(2, jumpedBack);
  assert.ok(jumpedForward);
  assert.equal(jumpedForward.entities.find((e) => e.id === targetId)?.name, 'StepTwo');
});

test('Group 3 Physics, Animation & Rigging: F-Curve, Blend Tree, Bone Mask, Look-At, Verlet, Ragdoll, Stress, Character, Matrix', () => {
  const fVal = evaluateFCurveTrack(
    {
      id: 'fc_y',
      property: 'position.y',
      points: [
        { time: 0, value: 0, inTangent: 0, outTangent: 0, mode: 'Auto' },
        { time: 1, value: 10, inTangent: 0, outTangent: 0, mode: 'Auto' },
      ],
    },
    0.5,
  );
  assert.ok(Math.abs(fVal - 5) < 0.01);

  const blendWeights = evaluate2DDirectionalBlendTree(0, 1, [
    { clipName: 'Idle', position: [0, 0] },
    { clipName: 'RunForward', position: [0, 1] },
    { clipName: 'StrafeRight', position: [1, 0] },
  ]);
  const runW = blendWeights.find((w) => w.clipName === 'RunForward')!.weight;
  const idleW = blendWeights.find((w) => w.clipName === 'Idle')!.weight;
  assert.ok(runW > idleW);

  const maskWeights = filterBoneWeightsByMask(
    ['Hips', 'Spine', 'Head'],
    [{ id: 'upper', name: 'Upper', bones: ['Spine', 'Head'], weight: 0.75 }],
    0.1,
  );
  assert.equal(maskWeights.Hips, 0.1);
  assert.equal(maskWeights.Head, 0.75);

  const aim = computeLookAtAimAngles([0, 1.6, 0], 0, [5, 2.6, 5], 65, 1.0);
  assert.ok(aim.yawDeg > 0 && aim.pitchDeg > 0);

  const ropeDef = createDefaultComponent('ropeVerlet').ropeVerlet!;
  let ropeState = createVerletRopeState([0, 4, 0], [4, 4, 0], ropeDef.segmentCount);
  for (let i = 0; i < 6; i++) {
    ropeState = stepVerletRopeSimulation(ropeState, [0, 4, 0], [4, 4, 0], ropeDef, 0.016, [1, 0, 0]);
  }
  assert.ok(ropeState.points[Math.floor(ropeState.points.length / 2)][1] < 4.0);

  const ragdollRes = stepActiveRagdollHitReaction(
    {
      enabled: true,
      stiffness: 180,
      damping: 18,
      activeRagdoll: true,
      knockoutImpulseThreshold: 12,
      knockedOut: false,
      bones: [],
    },
    15,
    [0, 0, 0],
    0.05,
  );
  assert.equal(ragdollRes.knockedOut, true);
  assert.equal(ragdollRes.blendAlpha, 1.0);

  const stress = evaluateStructuralStressCollapse([
    { id: 'base', isAnchored: true, neighbors: ['mid'], destroyed: false },
    { id: 'mid', isAnchored: false, neighbors: ['base', 'top'], destroyed: true },
    { id: 'top', isAnchored: false, neighbors: ['mid'], destroyed: false },
  ]);
  assert.deepEqual(stress.unsupportedIds, ['top']);

  const charStep = stepProCharacterController({
    pos: [0, 0, 0],
    desiredMove: [0.5, 0, 0],
    groundY: 0.25,
    slopeAngleDeg: 15,
    stepOffset: 0.4,
    slopeLimitDeg: 45,
    platformDelta: [0.2, 0, 0],
  });
  assert.equal(charStep.grounded, true);
  assert.equal(charStep.sliding, false);
  assert.equal(charStep.nextPos[0], 0.7);
  assert.equal(charStep.nextPos[1], 0.25);

  let matrix = createDefaultCollisionMatrix();
  assert.equal(canLayersCollide(matrix, 1, 3), true);
  matrix = toggleCollisionLayerPair(matrix, 1, 3);
  assert.equal(canLayersCollide(matrix, 1, 3), false);
  assert.equal(canLayersCollide(matrix, 3, 1), false);
  assert.equal(combinePhysicsMaterials(0.2, 0.8, 'Average'), 0.5);
  assert.equal(combinePhysicsMaterials(0.2, 0.8, 'Min'), 0.2);
  assert.equal(combinePhysicsMaterials(0.2, 0.8, 'Max'), 0.8);
});

test('Group 4 Gameplay, AI, Audio & Scripting: RVO, Sensory AI, Loot, Mixer, Quests, Input & Event Channels', () => {
  const rvoVel = computeRvoAvoidanceVelocity(
    [0, 0, 0],
    [0, 0, 4],
    0.5,
    [{ pos: [0.2, 0, 1.2], vel: [0, 0, -2], radius: 0.5 }],
    6.0,
  );
  assert.ok(rvoVel[2] < 4);

  const aiSeen = stepAiSensoryPerception({
    aiPos: [0, 0, 0],
    aiForwardYawDeg: 0,
    sightRange: 18,
    sightFovDeg: 90,
    hearingRadius: 6,
    targetPos: [0, 0, 8],
    targetNoiseRadius: 0,
    losBlocked: false,
    currentSuspicion: 0.4,
    memoryDecayRate: 0.25,
    dt: 0.5,
  });
  assert.equal(aiSeen.canSee, true);
  assert.equal(aiSeen.alertState, 'Combat');

  const loot = rollWeightedLootTable(
    [
      { itemId: 'ammo', itemName: 'Rifle Ammo', weight: 70, minQty: 5, maxQty: 15 },
      { itemId: 'medkit', itemName: 'Medkit', weight: 30, minQty: 1, maxQty: 2 },
    ],
    42,
  );
  assert.ok(loot && loot.qty >= 1);

  const mixer = createDefaultAudioMixer();
  const normalGains = computeAudioMixerEffectiveGains(mixer, false);
  const duckedGains = computeAudioMixerEffectiveGains(mixer, true);
  assert.ok(duckedGains.Music < normalGains.Music);

  let quests: QuestNodeConfig[] = [
    {
      id: 'q1',
      title: 'Reach Gate',
      kind: 'Main',
      status: 'Active',
      nextQuestIds: ['q2'],
      objectives: [{ id: 'obj1', title: 'Gate', currentCount: 0, requiredCount: 1, completed: false, markerPos: [10, 0, 0] }],
    },
    {
      id: 'q2',
      title: 'Clear Courtyard',
      kind: 'Main',
      status: 'Locked',
      nextQuestIds: [],
      objectives: [{ id: 'obj2', title: 'Guards', currentCount: 0, requiredCount: 3, completed: false }],
    },
  ];
  const markers = projectMinimapMarkers(quests, [0, 0, 0], 50);
  assert.equal(markers.length, 1);
  assert.equal(markers[0].distanceMeters, 10);

  quests = advanceQuestObjective(quests, 'q1', 'obj1', 1);
  assert.equal(quests[0].status, 'Completed');
  assert.equal(quests[1].status, 'Active');

  assert.deepEqual(applyGamepadDeadzone([0.05, 0.05], 0.15), [0, 0]);
  const stick = applyGamepadDeadzone([0.8, 0], 0.2, 1.0);
  assert.ok(stick[0] > 0.7);

  const base = createDefaultScene();
  const doorRes = createEntityInScene(base, { name: 'BlastDoor', preset: 'Cube' });
  const doorBeforeY = doorRes.scene.entities.find((e) => e.id === doorRes.createdId)!.transform.position[1];
  const srcId = doorRes.scene.entities[0].id;
  const withChannel = {
    ...doorRes.scene,
    eventChannels: [
      {
        id: 'ev_1',
        name: 'OpenOnTrigger',
        sourceEntityId: srcId,
        triggerEvent: 'OnTriggerEnter' as const,
        targetEntityId: doorRes.createdId,
        targetAction: 'OpenDoor' as const,
      },
    ],
  };
  const dispatched = dispatchEventChannels(withChannel, srcId, 'OnTriggerEnter');
  assert.equal(dispatched.triggeredCount, 1);
  const doorAfterY = dispatched.scene.entities.find((e) => e.id === doorRes.createdId)!.transform.position[1];
  assert.ok(doorAfterY > doorBeforeY);
});

test('Group 5 Optimization, Worker, Dev Console & 50-Feature Catalog', async () => {
  let scene = createDefaultScene();
  for (let i = 0; i < 4; i++) {
    const res = createEntityInScene(scene, { name: `Prop_${i}`, preset: 'Cube' });
    scene = {
      ...res.scene,
      entities: res.scene.entities.map((e) =>
        e.id === res.createdId ? { ...e, transform: { ...e.transform, position: [2 + i, 0, 2] as [number, number, number] } } : e,
      ),
    };
  }
  const hlod = buildHlodClustersFromScene(scene, 24);
  assert.ok(hlod.clusters.length >= 1);
  assert.ok(hlod.totalSavedDrawCalls >= 3);

  const atlas = packTextureAtlasShelf(
    [
      { id: 't1', name: 'MetalAlbedo', width: 512, height: 512 },
      { id: 't2', name: 'ConcreteNorm', width: 512, height: 512 },
      { id: 't3', name: 'DecalBlood', width: 256, height: 256 },
    ],
    2048,
  );
  assert.equal(atlas.regions.length, 3);
  assert.ok(atlas.vramSavedMb > 0);

  const tsCmd = executeDevConsoleCommand('timescale 0.5');
  assert.equal(tsCmd.ok, true);
  assert.equal(tsCmd.action?.type, 'timescale');
  assert.equal(tsCmd.action?.value, 0.5);

  const tpCmd = executeDevConsoleCommand('tp 12 3 -4');
  assert.equal(tpCmd.ok, true);
  assert.deepEqual(tpCmd.action?.value, [12, 3, -4]);

  const workerResult = await runOffThreadMeshOptimization(
    new Float32Array([
      0, 0, 0,
      0, 0, 0,
      1, 0, 0,
      1, 1, 0,
    ]),
    12,
  );
  assert.equal(workerResult.vertexCount, 4);
  assert.equal(workerResult.uniqueVertexEstimate, 3);
  assert.ok(workerResult.compressionRatio < 1);

  assert.equal(STUDIO_50_FEATURES.length, 50);
  const groups = new Set(STUDIO_50_FEATURES.map((f) => f.group));
  assert.equal(groups.size, 5);
});
