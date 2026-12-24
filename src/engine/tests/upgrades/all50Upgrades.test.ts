import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  AdditiveSceneManager,
  CoyoteTimeTracker,
  DeltaCommandManager,
  EntityObjectPool,
  InputBufferSystem,
  SpatialHashQuery,
  UnifiedGameplayLoop,
  UnifiedWorkerPool,
  applyGameStateSaveSlot,
  buildGameStateSaveSlot,
  createTerrainHeightDeltaCommand,
  evaluateRuntimeBudgetGate,
} from '../../core/runtimeUpgradeCore';
import {
  VfxCurveParticleEngine,
  blendPostProcessVolumesAtPoint,
  buildRuntimeLodGroup,
  createWeatherSurfaceUniforms,
  ensureGeometryUv2,
  syncWeatherSurfaceUniforms,
} from '../../../renderer/upgrades/productionRenderUpgrades';
import {
  ActiveRagdollController,
  AnimationEventDispatcher,
  CutsceneDirectorRuntime,
  computeArchimedesBuoyancyForce,
  computeLipSyncMorphWeights,
  computeSkeletalCrossfadePlan,
  computeVehicleRpmAndSkid,
  solveHeadLookAtAngles,
  spawnVoronoiFractureShards,
} from '../../systems/packs/simulationUpgrade';
import {
  addSplineControlPoint,
  applyGreyboxFaceExtrude,
  buildThreeSplineRibbonGeometry,
} from '../../../components/viewport/ViewportInteractiveTools';
import {
  CSHARP_ENHANCED_COMPLETIONS,
  analyzeExportAssetTreeShake,
  buildCloudSnapshotShareUrl,
  encodeRgbaToPngBytes,
  generateOrvexBrandIconPng,
  getContextualCSharpCompletions,
} from '../../systems/packs/pipelineUpgrade';
import { CSharpRuntime, type ScriptInputState } from '../../scripting/csharpRuntime';
import { PhysicsWorld } from '../../physics/physicsWorld';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';

const EMPTY_INPUT: ScriptInputState = {
  w: false,
  a: false,
  s: false,
  d: false,
  space: false,
  shift: false,
};

test('Upgrades #2-#10 Core Runtime Systems', async () => {
  let scene = createDefaultScene('3DHDR');
  const resAgent = createEntityInScene(scene, { name: 'Guard', preset: 'Cube' });
  scene = resAgent.scene;
  const guard = scene.entities.find((e) => e.id === resAgent.createdId)!;
  guard.tag = 'Enemy';
  guard.aiBrain = {
    enabled: true,
    behaviorMode: 'ChaseAndAttack',
    targetTag: 'Player',
    sightRange: 20,
    sightFovDeg: 110,
    hearingRadius: 8,
    attackRange: 1.5,
    attackDamage: 15,
    attackCooldownSec: 1.0,
    patrolWaypoints: [[0, 0, 0]],
  };
  guard.health = {
    enabled: true,
    maxHp: 100,
    currentHp: 0,
    armor: 0,
    shield: 0,
    regenPerSec: 0,
    teamId: 2,
    invulnerable: false,
    onDeathAction: 'Deactivate',
    respawnDelaySec: 0,
  };

  // #2 UnifiedGameplayLoop (HSM + GAS + Squad + RVO + Loot)
  const loop = new UnifiedGameplayLoop();
  const report = loop.step(scene, 0.016, [0, 0, 2]);
  assert.equal(report.activeAgents, 1);
  assert.ok(report.lastLootItemId !== null);
  assert.equal(loop.triggerAbility(guard.id, 'dash'), true);

  // #3 AdditiveSceneManager
  const layerMgr = new AdditiveSceneManager();
  const layer = createDefaultScene('3DHDR');
  const merged = layerMgr.mergeLayer(scene, 'DungeonRoom', layer);
  assert.ok(merged.entities.length > scene.entities.length);
  assert.ok(merged.additiveScenes?.includes('DungeonRoom'));
  const afterUnload = layerMgr.unloadLayer(merged, 'DungeonRoom');
  assert.equal(afterUnload.entities.length, scene.entities.length);

  // #4 EntityObjectPool
  let news = 0;
  const pool = new EntityObjectPool<{ id: number; active: boolean }>({
    initialSize: 2,
    maxSize: 4,
    factory: () => ({ id: ++news, active: false }),
    reset: (x) => {
      x.active = false;
    },
  });
  const a = pool.acquire();
  a.active = true;
  assert.equal(pool.getStats().active, 1);
  pool.release(a);
  assert.equal(pool.getStats().pooled, 2);

  // #5 InputBufferSystem & CoyoteTimeTracker
  const ib = new InputBufferSystem(150);
  ib.queueAction('jump', 1000);
  assert.equal(ib.hasAction('jump', 1100), true);
  assert.equal(ib.consumeAction('jump', 1120), true);
  assert.equal(ib.consumeAction('jump', 1130), false);
  const coyote = new CoyoteTimeTracker(130);
  coyote.update(true, 1000);
  assert.equal(coyote.canJump(false, 1090), true);
  assert.equal(coyote.canJump(false, 1200), false);

  // #6 GameStateSaveSlot
  const slot = buildGameStateSaveSlot({
    slotId: 'slot1',
    projectTitle: 'OrvexTest',
    sceneDoc: scene,
    playTimeSec: 42.5,
  });
  guard.transform.position = [99, 0, 99];
  const restored = applyGameStateSaveSlot(scene, slot);
  assert.deepEqual(
    restored.entities.find((e) => e.id === guard.id)?.transform.position,
    [0, 0.5, 0],
  );

  // #7 DeltaCommandManager terrain height delta undo/redo
  const resTerrain = createEntityInScene(scene, { name: 'TerrainA', preset: 'Terrain' });
  const tScene = resTerrain.scene;
  const tEnt = tScene.entities.find((e) => e.id === resTerrain.createdId)!;
  tEnt.meshRenderer!.heightmapData = [0, 0, 0, 0];
  const deltas = new DeltaCommandManager();
  const cmd = createTerrainHeightDeltaCommand(tEnt.id, [0, 0, 0, 0], [0, 2.5, 0, 0]);
  const appliedDoc = deltas.execute(tScene, cmd);
  assert.equal(appliedDoc.entities.find((e) => e.id === tEnt.id)?.meshRenderer?.heightmapData?.[1], 2.5);
  const undoneDoc = deltas.undo(appliedDoc).state;
  assert.equal(undoneDoc.entities.find((e) => e.id === tEnt.id)?.meshRenderer?.heightmapData?.[1], 0);

  // #8 SpatialHashQuery
  const hash = new SpatialHashQuery(4);
  hash.rebuild(scene.entities);
  assert.ok(hash.overlapSphere(guard.transform.position, 2).some((e) => e.id === guard.id));
  assert.ok(hash.overlapBox(guard.transform.position, [2, 2, 2]).some((e) => e.id === guard.id));
  assert.equal(hash.findByTag('Enemy').length, 1);

  // #9 UnifiedWorkerPool
  const wp = new UnifiedWorkerPool();
  const job = await wp.runTask('sum', [2, 3, 4], (arr) => arr.reduce((s, n) => s + n, 0));
  assert.equal(job.result, 9);
  assert.equal(wp.getCompletedCount(), 1);

  // #10 evaluateRuntimeBudgetGate
  scene.budgetThresholds = { maxDrawCalls: 500 };
  const over = evaluateRuntimeBudgetGate(
    {
      fps: 30,
      frameMs: 33,
      drawCalls: 900,
      triangles: 1000,
      geometries: 8,
      textures: 4,
      programs: 3,
      activeLights: 1,
      totalLights: 1,
      activeClusters: 1,
      shadowCacheState: 'Warm',
    },
    scene,
  );
  assert.equal(over.passed, false);
  assert.ok(over.warningText);
});

test('Upgrades #11-#20 Production Rendering Helpers', () => {
  // #13 UV2 preparation
  const box = new THREE.BoxGeometry(1, 1, 1);
  assert.equal(ensureGeometryUv2(box), true);
  assert.ok(box.getAttribute('uv2'));
  box.dispose();

  // #14 LOD builder
  const baseGeo = new THREE.SphereGeometry(1, 16, 12);
  const mat = new THREE.MeshStandardMaterial();
  const { lod, disposables } = buildRuntimeLodGroup({
    baseGeometry: baseGeo,
    material: mat,
    lodConfig: {
      enabled: true,
      fadeMode: 'CrossFade',
      levels: [
        { maxDistance: 0, screenHeightRatio: 1, triangleRatio: 1 },
        { maxDistance: 20, screenHeightRatio: 0.5, triangleRatio: 0.5 },
      ],
    },
    castShadows: true,
    receiveShadows: true,
  });
  assert.equal(lod.levels.length, 2);
  disposables.forEach((d) => d.dispose());
  baseGeo.dispose();
  mat.dispose();

  // #17 VfxCurveParticleEngine
  const vfx = new VfxCurveParticleEngine();
  const emitter = {
    enabled: true,
    emissionRate: 30,
    maxParticles: 64,
    lifetime: 0.5,
    startSize: 0.2,
    endSize: 0.8,
    startSpeed: 4,
    spreadDeg: 45,
    gravityScale: 0.5,
    startColor: [1, 0.5, 0, 1] as [number, number, number, number],
    endColor: [1, 0, 0, 0] as [number, number, number, number],
    blendMode: 'Additive' as const,
    sizeOverLifetime: [
      { t: 0, size: 0.2 },
      { t: 1, size: 0.9 },
    ],
  };
  vfx.spawnBurst([0, 1, 0], emitter, 5);
  assert.equal(vfx.getActiveCount(), 5);
  vfx.step(0.25, emitter);
  assert.equal(vfx.getActiveCount(), 5);

  // #18 PostProcessVolume blending
  let sc = createDefaultScene('3DHDR');
  const volRes = createEntityInScene(sc, { name: 'WarmZone', preset: 'Cube' });
  sc = volRes.scene;
  const volEnt = sc.entities.find((e) => e.id === volRes.createdId)!;
  volEnt.postProcessVolume = {
    enabled: true,
    isGlobal: false,
    shape: 'Box',
    size: [4, 4, 4],
    blendDistance: 2,
    priority: 10,
    weight: 1,
    bloomIntensity: 1.6,
  };
  const blended = blendPostProcessVolumesAtPoint([0, 0.5, 0], sc.entities, {
    exposure: 1,
    bloomIntensity: 0.4,
    saturation: 1,
    temperature: 6500,
    vignette: 0.1,
  });
  assert.ok(blended.bloomIntensity > 1.2);
  assert.equal(blended.activeVolumeName, 'WarmZone');

  // #20 Weather surface uniforms
  const wUniforms = createWeatherSurfaceUniforms();
  syncWeatherSurfaceUniforms(wUniforms, 'Snow', 0.8, 3);
  assert.equal(wUniforms.uSnowAmount.value, 0.8);
  assert.equal(wUniforms.uRainWetness.value, 0);
});

test('Upgrades #21-#40 Interactive & Simulation Modules', () => {
  let sc = createDefaultScene('3DHDR');
  const cubeRes = createEntityInScene(sc, { name: 'Wall', preset: 'Cube' });
  sc = cubeRes.scene;
  const wall = sc.entities.find((e) => e.id === cubeRes.createdId)!;

  // #22 Spline point add + ribbon geometry
  const nextSpline = addSplineControlPoint(
    {
      enabled: true,
      kind: 'Road',
      closed: false,
      width: 1.2,
      segmentsPerSpan: 12,
      snapToTerrain: false,
      controlPoints: [
        { position: [0, 0, 0], handleIn: [-1, 0, 0], handleOut: [1, 0, 0] },
        { position: [4, 0, 0], handleIn: [3, 0, 0], handleOut: [5, 0, 0] },
      ],
    },
    [8, 1, 2],
  );
  assert.equal(nextSpline.controlPoints.length, 3);
  const ribGeo = buildThreeSplineRibbonGeometry(nextSpline);
  assert.ok(ribGeo.getAttribute('position').count > 4);
  ribGeo.dispose();

  // #23 Greybox face extrude
  const extruded = applyGreyboxFaceExtrude(wall, 1.5, 0.2);
  assert.ok(extruded.transform.scale[1] > wall.transform.scale[1]);

  // #31 Crossfade
  const cf = computeSkeletalCrossfadePlan(
    {
      enabled: true,
      playing: true,
      controllerName: 'HeroCtrl',
      currentState: 'Run',
      previousState: 'Idle',
      crossFadeDuration: 0.2,
      speed: 1,
      blendWeight: 1,
      rootMotion: false,
      normalizedTime: 0,
    },
    'Run',
    0.1,
  );
  assert.equal(cf.fromClip, 'Idle');
  assert.equal(cf.toWeight, 0.5);

  // #32 Head Look-At
  const look = solveHeadLookAtAngles([0, 1.7, 0], 0, [3, 2.2, 3], 65, 1);
  assert.ok(look.yawRad > 0 && look.pitchRad > 0);

  // #33 Lip-Sync
  const morphs = computeLipSyncMorphWeights(0.4, 0.5, 0.2);
  assert.ok(morphs.jawOpen > 0);

  // #34 Active Ragdoll
  wall.animator = {
    enabled: true,
    playing: true,
    controllerName: 'Hero',
    currentState: 'Idle',
    speed: 1,
    blendWeight: 1,
    rootMotion: false,
    normalizedTime: 0,
    ragdoll: {
      enabled: true,
      activeRagdoll: true,
      stiffness: 60,
      damping: 6,
      knockoutImpulseThreshold: 10,
      knockedOut: false,
      bones: [],
    },
  };
  const rag = new ActiveRagdollController();
  const hit = rag.applyImpulse(wall, 15);
  assert.equal(hit.knockedOut, true);
  rag.step(wall, 3.0);
  assert.equal(wall.animator.ragdoll?.knockedOut, false);

  // #35 Vehicle RPM & Skid
  const veh = computeVehicleRpmAndSkid(12, 0.8, 0.9, true);
  assert.ok(veh.rpm > 2000 && veh.shouldEmitSkid);

  // #36 Buoyancy & Fracture Shards
  const buoy = computeArchimedesBuoyancyForce({
    entityY: 0,
    entityScaleY: 1,
    waterLevelY: 1,
    mass: 2,
    verticalVelocity: -1,
  });
  assert.equal(buoy.submergedFraction, 1);
  assert.ok(buoy.upwardAcceleration > 9.8);
  const shards = spawnVoronoiFractureShards(wall, [0, 0.5, 0], 5);
  assert.equal(shards.length, 5);

  // #39 AnimationEventDispatcher
  const evDisp = new AnimationEventDispatcher();
  const markers = [{ id: 'm1', time: 0.45, eventName: 'Footstep', payload: 'left', soundEffect: 'footstep' as const }];
  assert.equal(evDisp.collectTriggeredEvents(wall.id, 0.2, markers).length, 0);
  const fired = evDisp.collectTriggeredEvents(wall.id, 0.6, markers);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].eventName, 'Footstep');

  // #40 CutsceneDirectorRuntime
  const director = new CutsceneDirectorRuntime();
  director.start();
  const sample = director.step(
    [{ timeSec: 0, cameraEntityId: sc.entities[0].id, fov: 42, blendSec: 0.4 }],
    sc,
    0.2,
  );
  assert.equal(sample.active, true);
  assert.equal(sample.fov, 42);
  assert.equal(sample.inputLocked, true);
});

test('Upgrades #41-#49 C# API, IntelliSense, PNG PWA, Tree-Shake & Cloud Link', () => {
  // #41 Enhanced completions
  assert.ok(CSHARP_ENHANCED_COMPLETIONS.length >= 8);
  const filtered = getContextualCSharpCompletions('Physics.Overlap', 15);
  assert.ok(filtered.some((c) => c.label === 'Physics.OverlapSphere'));

  // C# Physics.OverlapBox + OverlapSphere + FindWithTag + LoadSceneAdditive
  let sc = createDefaultScene('3DHDR');
  const pRes = createEntityInScene(sc, { name: 'PlayerBox', preset: 'Cube' });
  sc = pRes.scene;
  const player = sc.entities.find((e) => e.id === pRes.createdId)!;
  player.tag = 'HeroTag';
  player.transform.position = [0, 1, 0];

  const rt = new CSharpRuntime();
  const compiled = rt.compileScriptSource(
    'QueryCheck.cs',
    `using ORVEX;
public class QueryCheck : OrvexBehaviour {
  public int SphereHits = 0;
  public int BoxHits = 0;
  public string TagId = "";
  public override void OnStart() {
    SphereHits = Physics.OverlapSphere(0.0f, 1.0f, 0.0f, 3.0f);
    BoxHits = Physics.OverlapBox(0.0f, 1.0f, 0.0f, 2.0f, 2.0f, 2.0f);
    TagId = Object.FindWithTag("HeroTag");
    SceneManager.LoadSceneAdditive("Addon.orvexscene");
  }
}`,
  );
  assert.equal(compiled.success, true, compiled.diagnostics.map((d) => d.message).join('; '));
  player.script = {
    enabled: true,
    className: 'QueryCheck',
    speed: 1,
    amplitude: 1,
    phaseOffset: 0,
    serializedValues: {},
  };
  const physics = new PhysicsWorld();
  physics.step(sc, 0.016, 0.016);
  rt.stepUpdate(sc, EMPTY_INPUT, physics, 0.016, 0.016);
  assert.ok(Number(rt.getInstanceField(player.id, 'SphereHits')) >= 1);
  assert.ok(Number(rt.getInstanceField(player.id, 'BoxHits')) >= 1);
  assert.equal(rt.getInstanceField(player.id, 'TagId'), player.id);
  assert.ok(rt.drainSceneLoadRequests().includes('additive:Addon.orvexscene'));

  // #46 PNG encoder & PWA brand icon
  const png = generateOrvexBrandIconPng(64);
  assert.deepEqual(Array.from(png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  const rawPng = encodeRgbaToPngBytes(2, 2, new Uint8Array(16));
  assert.ok(rawPng.byteLength > 30);

  // #48 Asset tree-shaking
  player.meshRenderer && (player.meshRenderer.materialAssetPath = 'Assets/Materials/UsedMat.orvexmat');
  const shake = analyzeExportAssetTreeShake({
    scenes: [sc],
    materialJsonMap: {
      'Assets/Materials/UsedMat.orvexmat': {
        albedoTexturePath: 'Assets/Textures/MatAlbedo.png',
      },
    },
    allAssets: [
      'Assets/Materials/UsedMat.orvexmat',
      'Assets/Textures/MatAlbedo.png',
      'Assets/Textures/UnusedGarbage.png',
    ],
  });
  assert.equal(shake.keptCount, 2);
  assert.equal(shake.strippedCount, 1);

  // #49 Cloud snapshot share URL
  assert.equal(
    buildCloudSnapshotShareUrl('https://orvex.example/', 'snap_123', 'Main.orvexscene'),
    'https://orvex.example/player.html?cloudSnap=snap_123&scene=Main.orvexscene',
  );
});
