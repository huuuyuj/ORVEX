import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDefaultComponent, createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import { bakeNavMesh } from '../../world/navMesh';
import {
  applyHairFurMaterialUpgrade,
  applyIridescenceAndFlakePbr,
  bakeMeshGeometryMaps,
  buildSdfSceneGrid,
  compactIndirectDrawCommands,
  createCausticsDataTexture,
  createMicroFlakeNormalTexture,
  evaluateMarschnerHairSpecular,
  evaluateSdfGlobalIllumination,
  evaluateSpectralHalationAndDispersion,
  evaluateSsgiBounceWithTemporalCache,
  evaluateWaterCausticsAndAbsorption,
  sampleBoxSignedDistance,
  TsrMotionVectorTracker,
  VirtualTextureTileCache,
  WEBGPU_INDIRECT_CULL_WGSL,
} from '../../../renderer/upgrades/nextWaveGraphics';
import {
  applyMeshSculptStroke,
  applySampledMaterialToEntity,
  auditSceneDependenciesAndBudget,
  buildRoadNetworkWithIntersections,
  computeSafeFrameGuideLines,
  computeUvDistortionAndRepackUv2,
  evaluateCameraRailDolly,
  evaluateSmartMaterialMasks,
  evaluateTerrainLayerStack,
  findNearestSocketSnapTransform,
  sampleMaterialFromEntity,
  simulateHydraulicAndThermalErosion,
  validateModularRoomSeal,
} from '../../systems/nextWave/nextWaveWorldUX';
import {
  bakePhysicsTrackKeyframes,
  createTearableClothState,
  deformTerrainAlongContact,
  evaluateCorrectiveMorphWeights,
  evaluateGravityWellForceAndUp,
  evaluateProceduralGait,
  FixedQ16,
  stepAerodynamicBody,
  stepCoupledXpbdWinchRope,
  stepSpringBoneChain,
  stepTearableXpbdCloth,
} from '../../systems/nextWave/nextWavePhysicsAnim';
import {
  AbilitySystemRuntime,
  applyColorblindMatrix,
  carveNavMeshDynamicObstacles,
  computeDynamicMerchantPrice,
  computeGranularEngineSynthParams,
  computePhotoModeBokehRadiusPx,
  craftItemFromInventory,
  createDefaultHsmStates,
  type HsmRuntimeState,
  createDefaultPhotoModeSettings,
  decorateProceduralInteriorRooms,
  evaluateAcousticPortalTransmission,
  evaluateSquadCoverAndFlanking,
  findNavPathWithOffMeshLinks,
  formatDirectionalSubtitleCue,
  generateProceduralRoomImpulseResponse,
  stepHsmStatechart,
  triggerProceduralSurfaceFootstep,
} from '../../systems/nextWave/nextWaveGameplayAudio';
import {
  buildBinaryDeltaPatch,
  buildStandalonePackageManifest,
  computeImagePixelDiff,
  evaluateLiveEntityExpression,
  extractLocalizationKeysFromScene,
  formatLocalizedPlural,
  matchPlayersByEloAndPing,
  MatchReplayRecorder,
  NEXTWAVE_50_FEATURES,
  packEntityDeltaPacket,
  resolveRtlAnchorSwap,
  runSchemaBinaryRoundTripFuzz,
  SpatialInterestGrid,
  SpatialTelemetryHeatmap,
  symbolicateCrashStack,
  unpackEntityDeltaPacket,
} from '../../systems/nextWave/nextWavePipeline';

test('NEXTWAVE_50_FEATURES catalog contains exactly 50 unique features across 5 pillars', () => {
  assert.equal(NEXTWAVE_50_FEATURES.length, 50);
  const ids = new Set(NEXTWAVE_50_FEATURES.map((f) => f.id));
  assert.equal(ids.size, 50);
  const pillars = new Set(NEXTWAVE_50_FEATURES.map((f) => f.pillar));
  assert.equal(pillars.size, 5);
});

test('Wave 1 (01-10): Virtual Texture, SDF GI, SSGI, Hair, Iridescence, Caustics, TSR, Indirect Draw, Halation, Map Baker', () => {
  // 01 Virtual Texture Cache
  const vtc = new VirtualTextureTileCache(8);
  vtc.beginFrame();
  const mip = vtc.computeRequiredMip(12, 2);
  assert.ok(mip >= 0 && mip <= 5);
  vtc.requestTile({ assetId: 'brick', mip, tileX: 0, tileY: 0 });
  vtc.requestTile({ assetId: 'brick', mip, tileX: 0, tileY: 0 });
  assert.equal(vtc.getStats().hitRatePct, 50);

  // 02 SDF GI
  const base = createDefaultScene();
  const boxScene = createEntityInScene(base, { name: 'RedWall', preset: 'Cube' }).scene;
  const grid = buildSdfSceneGrid(boxScene.entities);
  assert.ok(grid.proxies.length > 0);
  assert.ok(sampleBoxSignedDistance([5, 0, 0], [0, 0, 0], [1, 1, 1]) > 3);
  const sdfGi = evaluateSdfGlobalIllumination(grid, [0, 0.5, 2], [0, 1, 0], [0.5, 1, 0.2]);
  assert.ok(sdfGi.ambientOcclusion > 0 && sdfGi.softShadowFactor >= 0);

  // 03 SSGI + Temporal Cache
  const ssgi = evaluateSsgiBounceWithTemporalCache(
    [0, 1, 0],
    4.0,
    [{ color: [0.9, 0.2, 0.1], depth: 4.2, normal: [1, 0, 0] }],
    [0.1, 0.1, 0.1],
    0.8,
  );
  assert.ok(ssgi[0] > 0.1);

  // 04 Hair & Fur Marschner
  const hair = evaluateMarschnerHairSpecular({
    tangent: [0, 1, 0],
    viewDir: [0, 0, 1],
    lightDir: [0, 0.5, 0.86],
    baseColor: [0.6, 0.3, 0.15],
  });
  assert.ok(hair.combined[0] > 0);
  const mat = new THREE.MeshPhysicalMaterial();
  applyHairFurMaterialUpgrade(mat);
  assert.equal(mat.anisotropy, 0.9);

  // 05 Iridescence & Flakes
  const flakeTex = createMicroFlakeNormalTexture(32);
  assert.equal(flakeTex.image.width, 32);
  applyIridescenceAndFlakePbr(mat, { iridescence: 0.9, flakeScale: 8 });
  assert.equal(mat.iridescence, 0.9);
  assert.ok(mat.clearcoatNormalMap !== null);

  // 06 Water Caustics & Absorption
  const caustics = evaluateWaterCausticsAndAbsorption({ worldPos: [1, -3, 2], waterLevelY: 0, timeSec: 1.5 });
  assert.equal(caustics.submergedDepth, 3);
  assert.ok(caustics.transmittance[0] < caustics.transmittance[2]); // red absorbs faster than blue
  const causticsTex = createCausticsDataTexture(32, 0.5);
  assert.equal(causticsTex.image.width, 32);

  // 07 TSR Motion Vectors
  const tsr = new TsrMotionVectorTracker();
  tsr.computeEntityVelocityAndReproject('hero', [0, 0, 0], [1, 1, 1], [0, 0, 0]);
  const frame2 = tsr.computeEntityVelocityAndReproject('hero', [5, 0, 0], [1, 1, 1], [0, 0, 0]);
  assert.equal(frame2.disoccluded, true);
  assert.equal(frame2.velocity[0], 5);

  // 08 GPU Indirect Draw
  assert.ok(WEBGPU_INDIRECT_CULL_WGSL.includes('atomicAdd'));
  const indirect = compactIndirectDrawCommands(
    [
      { id: 'near', position: [0, 0, 5], radius: 1, groupId: 0, indexCount: 36 },
      { id: 'far', position: [0, 0, 500], radius: 1, groupId: 0, indexCount: 36 },
    ],
    [0, 0, 0],
    100,
  );
  assert.equal(indirect.visibleIds.length, 1);
  assert.equal(indirect.culledCount, 1);

  // 09 Spectral Halation & Dispersion
  const hal = evaluateSpectralHalationAndDispersion({ hdrColor: [2.5, 2.0, 1.5], uv: [0.95, 0.5] });
  assert.ok(hal.halationGlow[0] > hal.halationGlow[2]);
  assert.ok(hal.edgeShiftPx > 0);

  // 10 Mesh Map Baker
  const baked = bakeMeshGeometryMaps(
    [0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0],
    [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
    [0, 1, 2, 0, 2, 3],
  );
  assert.equal(baked.vertexCount, 4);
  assert.equal(baked.curvature.length, 4);
  assert.equal(baked.bentNormals.length, 12);
});

test('Wave 2 (11-20): Erosion, Roads, Sculpt, UV2, Smart Mat, Sockets, Camera Rail, Eyedropper, SafeFrame, Auditor', () => {
  // 11 Terrain Erosion Stack
  const w = 12;
  const d = 12;
  const h = Array.from({ length: w * d }, (_, idx) => {
    const x = idx % w;
    const z = Math.floor(idx / w);
    return Math.max(0, 6 - Math.hypot(x - 6, z - 6));
  });
  const eroded = simulateHydraulicAndThermalErosion(h, w, d, { dropletCount: 50, thermalIterations: 3 });
  assert.equal(eroded.length, h.length);
  const stacked = evaluateTerrainLayerStack(
    h,
    [{ id: 'l1', name: 'Terrace', kind: 'Terrace', enabled: true, blendWeight: 0.8, iterations: 2, strength: 0.5 }],
    w,
    d,
  );
  assert.equal(stacked.length, h.length);

  // 12 Road Network
  const roads = buildRoadNetworkWithIntersections(
    [
      { id: 'c', position: [0, 0, 0], width: 6 },
      { id: 'n', position: [0, 0, 20], width: 6 },
      { id: 'e', position: [20, 0, 0], width: 6 },
      { id: 'w', position: [-20, 0, 0], width: 6 },
    ],
    [
      { id: 'e1', fromNodeId: 'c', toNodeId: 'n', lanes: 2 },
      { id: 'e2', fromNodeId: 'c', toNodeId: 'e', lanes: 2 },
      { id: 'e3', fromNodeId: 'c', toNodeId: 'w', lanes: 2 },
    ],
  );
  assert.equal(roads.intersections.find((i) => i.nodeId === 'c')?.kind, 'TJunction');
  assert.equal(roads.totalRoadLengthM, 60);

  // 13 Mesh Sculpting with Symmetry
  const pos = new Float32Array([0.1, 0, 0, -0.1, 0, 0, 5, 0, 0]);
  const nrm = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const sculpt = applyMeshSculptStroke(pos, nrm, {
    mode: 'Clay',
    center: [0.1, 0, 0],
    brushNormal: [0, 1, 0],
    radius: 0.5,
    strength: 0.25,
    symmetry: 'X',
  });
  assert.equal(sculpt.modifiedVertices, 2);
  assert.ok(pos[1] > 0 && pos[4] > 0);

  // 14 UV2 Repacker
  const uv = computeUvDistortionAndRepackUv2(
    [0, 0, 0, 2, 0, 0, 0, 0, 2],
    [0, 0, 1, 0, 0, 1],
  );
  assert.ok(uv.texelDensityPerMeter > 0);
  assert.ok(uv.repackedUv2[0] >= 0.019 && uv.repackedUv2[2] <= 0.981);

  // 15 Smart Material Masks
  const smart = evaluateSmartMaterialMasks([0, 1, 0], 0.9, 10);
  assert.ok(smart.mossWeight > 0.5 && smart.rustWeight > 0.5 && smart.snowWeight > 0.5);

  // 16 Socket Snapper & Room Seal
  const scene = createDefaultScene();
  const aRes = createEntityInScene(scene, { name: 'ModuleA', preset: 'Cube' });
  const bRes = createEntityInScene(aRes.scene, { name: 'ModuleB', preset: 'Cube' });
  const entA = bRes.scene.entities.find((e) => e.id === aRes.createdId)!;
  const entB = {
    ...bRes.scene.entities.find((e) => e.id === bRes.createdId)!,
    transform: { ...entA.transform, position: [1.3, 0, 0] as [number, number, number] },
  };
  const snap = findNearestSocketSnapTransform(
    entB,
    [{ id: 'west', localOffset: [-0.5, 0, 0], normalDir: [-1, 0, 0], kind: 'Door' }],
    [entA],
    2.0,
  );
  assert.equal(snap.snapped, true);
  assert.equal(snap.newPosition[0], 1);
  const seal = validateModularRoomSeal([
    { entityId: 'a', socketId: 'e', worldPos: [0.5, 0, 0] },
    { entityId: 'b', socketId: 'w', worldPos: [0.5, 0, 0] },
  ]);
  assert.equal(seal.sealed, true);

  // 17 Camera Rail Dolly
  const cam = evaluateCameraRailDolly([[0, 2, 0], [10, 2, 0]], 0.5, [0, 2, 0], 0.1, 10, 0, 0);
  assert.ok(cam.position[0] > 2);
  assert.equal(cam.tangent[0], 1);

  // 18 Material Eyedropper
  const swatch = sampleMaterialFromEntity(entA);
  assert.ok(swatch !== null);
  const painted = applySampledMaterialToEntity(entB, swatch);
  assert.deepEqual(painted.meshRenderer?.albedoColor, swatch.albedoColor);

  // 19 Safe-Frame Guides
  assert.equal(computeSafeFrameGuideLines('RuleOfThirds', 1920, 1080).length, 4);
  assert.equal(computeSafeFrameGuideLines('Scope239', 1920, 1080).length, 2);

  // 20 Dependency Auditor
  const audit = auditSceneDependenciesAndBudget(bRes.scene, [
    {
      uuid: 'orphan-1',
      name: 'orphan.png',
      path: '/orphan.png',
      assetPath: '/orphan.png',
      url: '/orphan.png',
      category: 'Textures',
      extension: '.png',
      ext: '.png',
      sizeBytes: 1024,
      size: 1024,
    },
  ]);
  assert.deepEqual(audit.orphanAssets, ['/orphan.png']);
  assert.ok(audit.totalTriangles > 0);
});

test('Wave 3 (21-30): Aero, Winch Rope, Terrain Deform, Physics Baker, SpringBone, Gait, Morphs, Gravity, Q16, Tear Cloth', () => {
  // 21 Aerodynamics
  const aero = stepAerodynamicBody({
    position: [0, 50, 0],
    velocity: [25, -2, 0],
    forward: [1, 0, 0],
    up: [0, 1, 0],
    mass: 10,
    wingAreaM2: 4,
  }, [0, 0, 0]);
  assert.ok(aero.liftForceN > 0);

  // 22 Coupled Rope Winch
  const rope = stepCoupledXpbdWinchRope(
    {
      nodes: [[0, 10, 0], [0, 7, 0], [0, 4, 0]],
      prevNodes: [[0, 10, 0], [0, 7, 0], [0, 4, 0]],
      totalLength: 6,
      attachedBodyPos: [0, 4, 0],
      attachedBodyVel: [0, 0, 0],
      attachedBodyMass: 20,
    },
    [0, 10, 0],
    4,
    2,
    0.016,
  );
  assert.ok(rope.nextState.totalLength < 6);
  assert.ok(rope.tensionN > 0);

  // 23 Terrain Deform
  const def = deformTerrainAlongContact(new Array(25).fill(1), 5, 5, 10, [0, 1, 0], 2, 0.5);
  assert.ok(def.affectedCells > 0);
  assert.ok(def.heights[12] < 1);

  // 24 Physics Keyframe Baker
  const baked = bakePhysicsTrackKeyframes(
    [
      { timeSec: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      { timeSec: 0.5, position: [5, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      { timeSec: 1.0, position: [10, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      { timeSec: 1.5, position: [10, 5, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    ],
    0.05,
  );
  assert.equal(baked.length, 3); // middle collinear point simplified out

  // 25 Spring-Bone
  const sb = stepSpringBoneChain(
    [
      { pos: [0, 2, 0], prevPos: [0, 2, 0], boneLength: 0.4, restDir: [0, -1, 0] },
      { pos: [0, 1.6, 0], prevPos: [0, 1.6, 0], boneLength: 0.4, restDir: [0, -1, 0] },
    ],
    [0, 2, 0],
    [25, 0, 0],
  );
  assert.notEqual(sb[1].pos[0], 0);

  // 26 Gait IK
  assert.equal(evaluateProceduralGait('Quadruped', [0, 0, 0], 4, 0.2).length, 4);
  assert.equal(evaluateProceduralGait('Arachnid', [0, 0, 0], 4, 0.2).length, 8);

  // 27 Morph Driver
  const morphs = evaluateCorrectiveMorphWeights({ ElbowL: 90 }, [
    { morphName: 'BicepBulgeL', boneName: 'ElbowL', minAngleDeg: 30, maxAngleDeg: 120, maxWeight: 1.0 },
  ]);
  assert.ok(morphs.BicepBulgeL > 0.5 && morphs.BicepBulgeL < 1.0);

  // 28 Gravity Wells
  const grav = evaluateGravityWellForceAndUp([10, 0, 0], [
    { id: 'planet', kind: 'Spherical', position: [0, 0, 0], strength: 12, radius: 50 },
  ]);
  assert.ok(grav.gravityAccel[0] < 0);
  assert.ok(grav.targetUp[0] > 0.9);

  // 29 FixedQ16
  const qA = FixedQ16.fromFloat(3.5);
  const qB = FixedQ16.fromFloat(2.0);
  assert.equal(FixedQ16.toFloat(FixedQ16.mul(qA, qB)), 7.0);
  assert.ok(Math.abs(FixedQ16.toFloat(FixedQ16.sqrt(FixedQ16.fromFloat(9))) - 3.0) < 0.001);

  // 30 Tearable Cloth
  const cloth = createTearableClothState(4, 4, 0.4);
  const tear = stepTearableXpbdCloth(cloth, [0, -4500, 0], 1.15, 0.016);
  assert.ok(tear.totalTorn > 0);
});

test('Wave 4 (31-40): HSM, Squad Tactics, NavMesh Carve/Links, GAS Abilities, Interiors, Crafting, Audio IR/Synth, Colorblind, PhotoMode', () => {
  // 31 HSM
  const { nodes, transitions } = createDefaultHsmStates();
  let hsm: HsmRuntimeState = { activeStateIds: ['Root', 'Locomotion', 'Idle'], historyMap: {}, transitionLog: [] };
  hsm = stepHsmStatechart(nodes, transitions, hsm, 'MoveFast', { hasStamina: true });
  assert.ok(hsm.activeStateIds.includes('Sprint'));
  hsm = stepHsmStatechart(nodes, transitions, hsm, 'DrawWeapon');
  assert.ok(hsm.activeStateIds.includes('WeaponState') && hsm.activeStateIds.includes('AimState'));

  // 32 Squad Tactics
  const tactics = evaluateSquadCoverAndFlanking(
    ['a1', 'a2', 'a3', 'a4'],
    [0, 0, 20],
    [
      { id: 'c1', position: [-6, 0, 12], coverNormal: [0, 0, 1], heightMeters: 1.5 },
      { id: 'c2', position: [6, 0, 12], coverNormal: [0, 0, 1], heightMeters: 1.5 },
    ],
    [0, 0, 0],
  );
  assert.equal(tactics.length, 4);
  assert.ok(tactics.some((t) => t.assignedCoverId === 'c1'));

  // 33 Dynamic NavMesh Carving & Off-Mesh Links
  const scene = createDefaultScene();
  const baseNav = bakeNavMesh(scene, { cellSize: 1.0, halfExtent: 10 });
  const carved = carveNavMeshDynamicObstacles(baseNav, [{ position: [0, 0, 0], radius: 3 }]);
  assert.ok(carved.walkableCount < baseNav.walkableCount);
  const linkedNav = {
    ...baseNav,
    offMeshLinks: [{ id: 'l1', start: [-4, 0, -4] as [number, number, number], end: [4, 0, 4] as [number, number, number], kind: 'Jump' as const, bidirectional: true }],
  };
  const pathRes = findNavPathWithOffMeshLinks(linkedNav, [-4, 0, -4], [4, 0, 4]);
  assert.ok(pathRes.points.length >= 2);

  // 34 GAS-Lite Abilities
  const gas = new AbilitySystemRuntime();
  gas.modifiers.push({ id: 'm1', attribute: 'Attack', mode: 'Add', value: 15, remainingSec: 5 });
  assert.equal(gas.getAttributeValue(20, 'Attack'), 35);
  const act = gas.activate({
    id: 'fireball',
    name: 'Fireball',
    manaCost: 25,
    staminaCost: 0,
    cooldownSec: 4,
    castTimeSec: 0.5,
    blockedByTags: ['Stunned'],
    grantedTagsDuringCast: ['Casting'],
  });
  assert.equal(act.started, true);
  assert.equal(gas.step(0.6).completedAbilityId, 'fireball');

  // 35 Interior Decorator
  const props = decorateProceduralInteriorRooms([{ id: 'r1', center: [0, 0, 0], width: 10, depth: 10 }], 12);
  assert.ok(props.length >= 1);

  // 36 Crafting & Dynamic Shop
  const crafted = craftItemFromInventory(
    { id: 'r_blade', outputItemId: 'iron_sword', outputName: 'Iron Sword', outputQty: 1, ingredients: [{ itemId: 'iron', qty: 2 }], craftGoldCost: 10 },
    { iron: 3 },
    50,
  );
  assert.equal(crafted.ok, true);
  assert.equal(crafted.nextBag.iron_sword, 1);
  assert.ok(computeDynamicMerchantPrice(100, 1, 10) > 100);

  // 37 Reverb IR & Acoustic Portal
  const ir = generateProceduralRoomImpulseResponse(0.5, 8000);
  assert.equal(ir.length, 4000);
  assert.ok(evaluateAcousticPortalTransmission([0, 0, 0], [5, 0, 0], [2, 0, 0], 0.1).lowPassHz < 3000);

  // 38 Engine & Footstep Synth
  assert.ok(computeGranularEngineSynthParams(6000, 0.8).baseFreqHz > 150);
  assert.equal(triggerProceduralSurfaceFootstep(null, 'Metal').frequencyHz, 920);

  // 39 Colorblind & Subtitles
  const cb = applyColorblindMatrix([1, 0, 0], 'Protanopia');
  assert.ok(cb[0] < 0.7);
  assert.equal(formatDirectionalSubtitleCue('Guard', 'Halt!', -0.8), '[<-- Guard] Halt!');

  // 40 Photo Mode
  const pm = createDefaultPhotoModeSettings();
  assert.equal(pm.apertureFStop, 2.8);
  assert.ok(computePhotoModeBokehRadiusPx(1.4, 5, 15) > computePhotoModeBokehRadiusPx(8.0, 5, 15));
});

test('Wave 5 (41-50): Interest Grid, Replay, Matchmaker, REPL, Diff, Patcher, Fuzz, Heatmap, i18n/RTL, Packager', () => {
  // 41 Interest Grid & 14-byte Delta Bitpacker
  const grid = new SpatialInterestGrid(20);
  grid.rebuild([
    { id: 'near', position: [5, 0, 5] },
    { id: 'far', position: [500, 0, 500] },
  ]);
  assert.deepEqual(grid.queryRelevantEntities([0, 0, 0], 25), ['near']);
  const pkt = packEntityDeltaPacket(42, [12.34, -5.67, 89.01], 180, 0.75);
  assert.equal(pkt.byteLength, 14);
  const unpacked = unpackEntityDeltaPacket(pkt);
  assert.equal(unpacked.netId, 42);
  assert.ok(Math.abs(unpacked.position[0] - 12.34) < 0.02);

  // 42 Match Replay Recorder
  const rep = new MatchReplayRecorder();
  rep.recordFrame({ tick: 1, timestampMs: 16, inputs: {}, entityPosById: { p1: [0, 0, 0] } });
  rep.recordFrame({ tick: 2, timestampMs: 32, inputs: {}, entityPosById: { p1: [1, 0, 0] } });
  assert.equal(rep.seekToNormalized(1)?.tick, 2);

  // 43 Elo Matchmaker
  const mm = matchPlayersByEloAndPing(
    [
      { playerId: 'p1', elo: 1200, regionPingMs: 25, queuedAtMs: 0 },
      { playerId: 'p2', elo: 1240, regionPingMs: 32, queuedAtMs: 0 },
      { playerId: 'p3', elo: 2400, regionPingMs: 180, queuedAtMs: 0 },
    ],
    2,
    1000,
  );
  assert.equal(mm.matches.length, 1);
  assert.equal(mm.remaining.length, 1);

  // 44 Live Expression REPL
  const s = createDefaultScene();
  const c = createEntityInScene(s, { name: 'Hero', preset: 'Cube' });
  const hero = c.scene.entities.find((e) => e.id === c.createdId)!;
  const repl = evaluateLiveEntityExpression('transform.position.y = 4.5', hero, c.scene.entities);
  assert.equal(repl.ok, true);
  assert.equal(repl.mutatedEntity?.transform.position[1], 4.5);

  // 45 Pixel Diff
  const diff = computeImagePixelDiff([100, 100, 100, 255], [102, 100, 100, 255], 1, 1);
  assert.equal(diff.passed, true);

  // 46 Delta Patcher
  const patch = buildBinaryDeltaPatch(
    [{ path: 'scene.json', sha256: 'aaa', sizeBytes: 100 }, { path: 'old.bin', sha256: 'bbb', sizeBytes: 200 }],
    [{ path: 'scene.json', sha256: 'ccc', sizeBytes: 150 }, { path: 'new.bin', sha256: 'ddd', sizeBytes: 300 }],
    '1.0.0',
    '1.0.1',
  );
  assert.equal(patch.addedOrUpdated.length, 2);
  assert.deepEqual(patch.removedPaths, ['old.bin']);
  assert.equal(patch.totalDownloadBytes, 450);

  // 47 Binary Round-Trip Fuzzer
  const fuzz = runSchemaBinaryRoundTripFuzz(32);
  assert.equal(fuzz.passed, true);

  // 48 Telemetry Heatmap
  const hm = new SpatialTelemetryHeatmap(2);
  hm.recordEvent('Death', [1, 0, 1]);
  hm.recordEvent('Death', [1.5, 0, 1.2]);
  assert.equal(hm.getBins('Death')[0].count, 2);

  // 49 Localization Extractor & RTL
  const withUi = {
    ...c.scene,
    entities: c.scene.entities.map((e) =>
      e.id === hero.id ? { ...e, uiElement: createDefaultComponent('uiElement').uiElement } : e,
    ),
  };
  assert.ok(extractLocalizationKeysFromScene(withUi).length >= 1);
  assert.equal(formatLocalizedPlural('vi', 5, { one: '{n} item', other: '{n} món' }), '5 món');
  assert.equal(resolveRtlAnchorSwap('TopLeft', true), 'TopRight');

  // 50 Packager & Crash Symbolicator
  const sym = symbolicateCrashStack('at 0x004010a0\nat 0x004020b0', { '0x004010a0': 'PhysicsWorld::Step' });
  assert.equal(sym.resolvedCount, 1);
  assert.ok(sym.symbolicatedLines[0].includes('PhysicsWorld::Step'));
  const pkg = buildStandalonePackageManifest({
    appName: 'Orvex Demo',
    version: '1.2.0',
    target: 'ItchWebGPU',
    entryScene: 'Main',
    assetCount: 12,
  });
  assert.equal(pkg.packageId, 'orvex-demo');
  assert.equal(pkg.offlineServiceWorker, true);
});
