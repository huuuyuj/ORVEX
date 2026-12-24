import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ReplayRingBuffer,
  SphFluidSolver,
  applyHydraulicErosion,
  bakeSceneLightmaps,
  castDebugRayInScene,
  computeAutoLodIndex,
  craftItem,
  generateProceduralDungeon,
  generateVoronoiFractureShards,
  generateVoxelGridSurface,
  runEngineStressBenchmark,
  stepFiniteStateMachine,
  stepSoftBodyVolume,
  stepVehicleSuspension,
  tickBehaviorTree,
} from '../../systems/packs/advancedSystems';
import {
  evaluateCameraSequencer,
  evaluateProceduralGait,
  lerpAngleDegShortest,
  retargetClip,
  solveFullBodyIK,
} from '../../animation/animation';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import { compileShaderGraph, createPresetShaderGraph } from '../../graphics/shaderGraph';

test('ReplayRingBuffer records and rewinds entity transforms', () => {
  const scene = createDefaultScene();
  const { scene: s1, createdId } = createEntityInScene(scene, { name: 'Box', preset: 'Cube' });
  const buf = new ReplayRingBuffer(16);
  const ent = s1.entities.find((e) => e.id === createdId)!;
  ent.transform.position = [1, 2, 3];
  buf.record(s1, 0.1);
  ent.transform.position = [9, 8, 7];
  buf.record(s1, 0.2);

  buf.rewindStep(s1, 2);
  assert.deepEqual(ent.transform.position, [1, 2, 3]);
});

test('SoftBody, SPH Fluid, and Vehicle suspension step deterministically', () => {
  const sb = stepSoftBodyVolume(
    { compressionY: 0, velocityY: 0, radialBulge: 1 },
    { enabled: true, stiffness: 0.7, damping: 0.1, pressure: 1.5, volumeConservation: 0.9, vertexResolution: 12 },
    0.01,
    0.016,
  );
  assert.ok(sb.radialBulge >= 1.0);

  const sph = new SphFluidSolver(32);
  sph.step(0.016);
  assert.equal(sph.particles.length, 32);

  const veh = stepVehicleSuspension(
    {
      enabled: true,
      engineForce: 2000,
      brakeForce: 80,
      maxSteerDeg: 32,
      suspensionStiffness: 40,
      suspensionDamping: 5,
      suspensionRestLength: 0.5,
      wheelRadius: 0.4,
      gearRatio: 3.5,
    },
    1,
    0.5,
    false,
    0,
    0.5,
  );
  assert.ok(veh.nextSpeedMs > 0);
  assert.ok(veh.telemetry.rpm >= 900);
});

test('Procedural Dungeon, Voronoi Fracture, Voxel Marching Cubes, Erosion, and Auto-LOD', () => {
  const dungeon = generateProceduralDungeon(28, 28, 42);
  assert.ok(dungeon.rooms.length >= 2);
  assert.ok(dungeon.corridors.length >= 1);

  const shards = generateVoronoiFractureShards([0, 1, 0], 6, 8);
  assert.equal(shards.length, 6);

  const vox = generateVoxelGridSurface(6, 5, 6, 0);
  assert.ok(vox.solidCount > 0 && vox.cells.length > 0);

  const hm = Array.from({ length: 25 }, (_, i) => (i === 12 ? 4.0 : 1.0));
  const eroded = applyHydraulicErosion(hm, 5, 5, 20, 0.2);
  assert.equal(eroded.length, 25);

  const lodIdx = computeAutoLodIndex(
    {
      enabled: true,
      fadeMode: 'CrossFade',
      levels: [
        { maxDistance: 10, screenHeightRatio: 0.6, triangleRatio: 1 },
        { maxDistance: 30, screenHeightRatio: 0.2, triangleRatio: 0.4 },
      ],
    },
    22,
  );
  assert.equal(lodIdx, 1);
});

test('BehaviorTree, FSM, Crafting, Raycast Debug, StressBot, LightmapBaker', () => {
  const bb: Record<string, number | boolean | string> = { hasTarget: true, attacked: false };
  const btStatus = tickBehaviorTree(
    {
      id: 'root',
      kind: 'Sequence',
      label: 'Combat',
      children: [
        { id: 'c1', kind: 'Condition', label: 'HasTarget', key: 'hasTarget' },
        { id: 'a1', kind: 'Action', label: 'Attack', key: 'attacked' },
      ],
    },
    bb,
  );
  assert.equal(btStatus, 'Success');
  assert.equal(bb.attacked, true);

  assert.equal(
    stepFiniteStateMachine('Idle', 'StartCombat', [{ fromId: 'Idle', toId: 'Alert', event: 'StartCombat' }]),
    'Alert',
  );

  const crafted = craftItem({ IronOre: 3, Coal: 1 }, { id: 'ingot', outputItem: 'SteelIngot', ingredients: [{ item: 'IronOre', count: 2 }, { item: 'Coal', count: 1 }] });
  assert.equal(crafted.ok, true);
  assert.equal(crafted.inventory.SteelIngot, 1);

  const scene = createDefaultScene();
  const { scene: s2 } = createEntityInScene(scene, { name: 'TargetCube', preset: 'Cube' });
  const target = s2.entities[s2.entities.length - 1];
  const ray = castDebugRayInScene(
    s2,
    [target.transform.position[0], target.transform.position[1], target.transform.position[2] + 5],
    [0, 0, -1],
  );
  assert.equal(ray.hit, true);

  const stress = runEngineStressBenchmark(24, 20);
  assert.ok(stress.estimatedFps > 0);

  const lightmap = bakeSceneLightmaps(s2, 32);
  assert.ok(lightmap.texelCount >= 1024);
});

test('Upgraded ShaderGraph CustomFunction & Animation FBIK/Gait/Sequencer', () => {
  const graph = createPresetShaderGraph('PlasmaCore');
  const compiled = compileShaderGraph(graph);
  assert.equal(compiled.valid, true);
  assert.ok(compiled.surfaceBodyGlsl.includes('orvexSimplex2D'));

  assert.ok(Math.abs(lerpAngleDegShortest(350, 10, 0.5) - 360) < 1e-4);
  const fbik = solveFullBodyIK([0, 1, 0], [-0.2, 0.1, 0], [0.2, 0, 0]);
  assert.ok(fbik.pelvisPos[1] > 0.5);

  const gait = evaluateProceduralGait(0.4, 1.0);
  assert.ok(Number.isFinite(gait.armSwingDeg));

  const retargeted = retargetClip(
    { name: 'Walk', duration: 1, loop: true, keyframes: [{ time: 0, position: [0, 1, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }] },
    1.8,
    3.6,
  );
  assert.equal(retargeted.keyframes[0].position[1], 2);

  const cut = evaluateCameraSequencer(
    [{ id: 'c1', cameraEntityId: 'cam1', startSec: 0, durationSec: 2, fov: 45, position: [0, 2, 5], lookAt: [0, 0, 0] }],
    0.5,
  );
  assert.equal(cut.activeCutId, 'c1');
});
