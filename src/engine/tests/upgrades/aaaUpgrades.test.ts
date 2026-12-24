import assert from 'node:assert/strict';
import test from 'node:test';
import { CSharpRuntime } from '../../scripting/csharpRuntime';
import { clampEnvironmentSettings, evaluateEnvironment } from '../../graphics/environment';
import { SphFluidSolver } from '../../physics/fluidSolver';
import { buildBasePrimitiveGeometry, buildAutoLodGroupComponent, simplifyGeometry } from '../../graphics/meshLod';
import { ReplicationGraphEngine } from '../../network/netcode';
import { PhysicsWorld, evaluateHitboxHurtboxOverlaps, shapeCastScene } from '../../physics/physicsWorld';
import { evaluatePostProcessVolumes } from '../../graphics/postProcessVolumes';
import { createDefaultComponent, createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import { SceneDocument } from '../../core/types';
import { bakeVoxelGiGrid, sampleVoxelGiAt } from '../../graphics/voxelGi';

test('1. PostProcessVolume blends spatial priority overrides by blendDistance', () => {
  const scene = createDefaultScene();
  const basePp = clampEnvironmentSettings(undefined).postProcess;

  const volLow = createEntityInScene(scene, { name: 'GlobalTone', preset: 'PostProcessVolume' });
  const volHigh = createEntityInScene(volLow.scene, { name: 'NeonZone', preset: 'PostProcessVolume' });

  const entities = volHigh.scene.entities.map((e) => {
    if (e.id === volLow.createdId && e.postProcessVolume) {
      return {
        ...e,
        postProcessVolume: {
          ...e.postProcessVolume,
          isGlobal: true,
          priority: 1,
          weight: 1,
          bloomIntensity: 0.4,
          colorSaturation: 1.05,
        },
      };
    }
    if (e.id === volHigh.createdId && e.postProcessVolume) {
      return {
        ...e,
        transform: { ...e.transform, position: [0, 0, 0] as [number, number, number] },
        postProcessVolume: {
          ...e.postProcessVolume,
          isGlobal: false,
          shape: 'Sphere' as const,
          size: [4, 4, 4] as [number, number, number],
          blendDistance: 4,
          priority: 10,
          weight: 1,
          bloomIntensity: 2.0,
          colorSaturation: 1.6,
        },
      };
    }
    return e;
  });

  // Inside core sphere -> high priority volume wins completely
  const inside = evaluatePostProcessVolumes(basePp, entities, [0, 0, 0]);
  assert.ok(inside.blended.bloomIntensity > 1.8);
  assert.ok(inside.blended.colorSaturation > 1.5);
  assert.equal(inside.activeVolumeIds.length, 2);

  // Far outside local sphere -> only global volume contributes
  const far = evaluatePostProcessVolumes(basePp, entities, [30, 0, 30]);
  assert.ok(Math.abs(far.blended.bloomIntensity - 0.4) < 0.05);
  assert.equal(far.activeVolumeIds.length, 1);
});

test('2. Real-Time Voxel GI Grid bakes scene lights & trilinearly samples bounce irradiance', () => {
  const scene = createDefaultScene();
  const cube = createEntityInScene(scene, { name: 'GI_Occluder', preset: 'Cube' });
  const lit = createEntityInScene(cube.scene, { name: 'GI_PointLight', preset: 'PointLight' });
  const doc: SceneDocument = {
    ...lit.scene,
    entities: lit.scene.entities.map((e) =>
      e.id === lit.createdId && e.pointLight
        ? {
            ...e,
            transform: { ...e.transform, position: [0, 2, 0] },
            pointLight: { ...e.pointLight, color: [1, 0.45, 0.15], intensity: 4.0, range: 12 },
          }
        : e.id === cube.createdId
        ? {
            ...e,
            transform: { ...e.transform, position: [0, 0.5, 0], scale: [4, 2, 4] },
          }
        : e,
    ),
  };

  const grid = bakeVoxelGiGrid(doc, 10, 24);
  assert.equal(grid.resolution, 10);
  assert.ok(grid.activeVoxels > 0);
  const nearLight = sampleVoxelGiAt(grid, [0, 2, 0]);
  const farCorner = sampleVoxelGiAt(grid, [11, 10, 11]);
  assert.ok(nearLight[0] > farCorner[0], 'Irradiance near orange point light should exceed far corner');
});

test('3. Multi-Layer Clouds & Volumetric Fog Anisotropy propagate through evaluateEnvironment', () => {
  const env = clampEnvironmentSettings({
    cloudCoverage: 0.65,
    cirrusCoverage: 0.72,
    fogEnabled: true,
    fogAnisotropy: 0.82,
    postProcess: {
      ...clampEnvironmentSettings(undefined).postProcess,
      ssrRoughnessCutoff: 0.4,
      dofBokehStrength: 1.1,
    },
  });
  const state = evaluateEnvironment(env);
  assert.equal(state.cirrusCoverage, 0.72);
  assert.equal(state.fogAnisotropy, 0.82);
  assert.equal(env.postProcess.ssrRoughnessCutoff, 0.4);
  assert.equal(env.postProcess.dofBokehStrength, 1.1);
});

test('4. 3D SPH Fluid Solver spawns and simulates droplets colliding with floor', () => {
  const base = createDefaultScene();
  const emRes = createEntityInScene(base, { name: 'WaterSpout', preset: 'FluidEmitter' });
  const entities = emRes.scene.entities.map((e) =>
    e.id === emRes.createdId
      ? {
          ...e,
          transform: { ...e.transform, position: [0, 3, 0] as [number, number, number] },
          fluidEmitter: {
            ...e.fluidEmitter!,
            emissionRate: 120,
            maxParticles: 64,
          },
        }
      : e,
  );

  const solver = new SphFluidSolver();
  for (let i = 0; i < 20; i++) {
    solver.step(entities, 0.02);
  }
  assert.ok(solver.particles.length >= 16);
  const allFinite = solver.particles.every(
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) && p.y >= 0.04,
  );
  assert.equal(allFinite, true);
});

test('5. 3D ShapeCast (Sphere/Box/Capsule) & Combat Hitbox/Hurtbox Overlaps', () => {
  const scene = createDefaultScene();
  const cubeRes = createEntityInScene(scene, { name: 'TargetCube', preset: 'Cube' });
  const positioned: SceneDocument = {
    ...cubeRes.scene,
    entities: cubeRes.scene.entities.map((e) =>
      e.id === cubeRes.createdId
        ? { ...e, transform: { ...e.transform, position: [0, 1, -5] } }
        : e,
    ),
  };

  const sphereHit = shapeCastScene(positioned, {
    shape: 'Sphere',
    origin: [0.4, 1, 2],
    dir: [0, 0, -1],
    maxDist: 20,
    radius: 0.75,
  });
  assert.equal(sphereHit.hit, true);
  assert.equal(sphereHit.entityId, cubeRes.createdId);

  const boxHit = shapeCastScene(positioned, {
    shape: 'Box',
    origin: [0, 1, 2],
    dir: [0, 0, -1],
    maxDist: 20,
    halfExtents: [0.6, 0.6, 0.6],
  });
  assert.equal(boxHit.hit, true);

  const capsuleHit = shapeCastScene(positioned, {
    shape: 'Capsule',
    origin: [0, 1, 2],
    dir: [0, 0, -1],
    maxDist: 20,
    radius: 0.5,
    capsuleHeight: 1.8,
  });
  assert.equal(capsuleHit.hit, true);

  // Combat Hitbox vs Hurtbox overlap
  const atk = createEntityInScene(scene, { name: 'Sword', preset: 'Hitbox' });
  const def = createEntityInScene(atk.scene, { name: 'Enemy', preset: 'Hitbox' });
  const combatEntities = def.scene.entities.map((e) => {
    if (e.id === atk.createdId && e.hitbox) {
      return {
        ...e,
        transform: { ...e.transform, position: [2, 1, 2] as [number, number, number] },
        hitbox: { ...e.hitbox, role: 'Hitbox' as const, teamId: 1, damage: 60, radius: 1.2 },
      };
    }
    if (e.id === def.createdId && e.hitbox) {
      return {
        ...e,
        transform: { ...e.transform, position: [2.8, 1, 2] as [number, number, number] },
        hitbox: { ...e.hitbox, role: 'Hurtbox' as const, teamId: 2, armorRating: 50, radius: 0.9 },
      };
    }
    return e;
  });

  const overlaps = evaluateHitboxHurtboxOverlaps(combatEntities);
  assert.equal(overlaps.length, 1);
  assert.equal(overlaps[0].attackerId, atk.createdId);
  assert.equal(overlaps[0].defenderId, def.createdId);
  assert.equal(overlaps[0].mitigatedDamage, 40);
});

test('6. ReplicationGraphEngine spatial culling, RPC delivery, and reconciliation', () => {
  const base = createDefaultScene();
  const near = createEntityInScene(base, { name: 'NearPlayer', preset: 'NetEntity' });
  const far = createEntityInScene(near.scene, { name: 'FarProp', preset: 'NetEntity' });

  const doc: SceneDocument = {
    ...far.scene,
    entities: far.scene.entities.map((e) => {
      if (e.id === near.createdId) {
        return {
          ...e,
          transform: { ...e.transform, position: [3, 1, 0] },
          netReplication: { ...createDefaultComponent('netReplication').netReplication!, netId: 101, relevancyRadius: 20 },
        };
      }
      if (e.id === far.createdId) {
        return {
          ...e,
          transform: { ...e.transform, position: [120, 1, 0] },
          netReplication: { ...createDefaultComponent('netReplication').netReplication!, netId: 102, relevancyRadius: 25 },
        };
      }
      return e;
    }),
  };

  const net = new ReplicationGraphEngine();
  net.setNetworkConditions({ rttMs: 40, jitterMs: 0, packetLossPct: 0 });
  net.sendRpc({
    kind: 'ServerRpc',
    entityId: near.createdId,
    entityName: 'NearPlayer',
    netId: 101,
    methodName: 'CmdDash',
    args: [5.5],
    nowMs: 1000,
  });

  const t1 = net.step(doc, [0, 0, 0], 0.016, 1005);
  assert.equal(t1.metrics.relevantCount, 1);
  assert.equal(t1.metrics.culledCount, 1);
  assert.equal(t1.deliveredRpcs.length, 0);

  const t2 = net.step(doc, [0, 0, 0], 0.016, 1030);
  assert.equal(t2.deliveredRpcs.length, 1);
  assert.equal(t2.deliveredRpcs[0].methodName, 'CmdDash');
});

test('7. CSharpRuntime Visual Debugger supports breakpoints, pause snapshot, StepOver, and Watch eval', () => {
  const vm = new CSharpRuntime();
  const src = [
    'public class DebugDummy : OrvexBehaviour {',
    '  public float speed = 5.0f;',
    '  private float helper(float v) {',
    '    float doubled = v * 2.0f;',
    '    return doubled;',
    '  }',
    '  public void OnUpdate(float dt) {',
    '    float dist = helper(speed);',
    '    Transform.Translate(dist * dt, 0, 0);',
    '  }',
    '}',
  ].join('\n');

  const comp = vm.compileScriptSource('DebugDummy.cs', src);
  assert.equal(comp.success, true);

  // Set breakpoint at line 8 (float dist = helper(speed);)
  vm.setBreakpoint('DebugDummy', 8, true);
  assert.deepEqual(vm.getClassBreakpoints('DebugDummy'), [8]);

  const doc = createDefaultScene();
  const entRes = createEntityInScene(doc, { name: 'Runner', preset: 'Cube' });
  const targetEnt = entRes.scene.entities.find((e) => e.id === entRes.createdId)!;
  const entity = {
    ...targetEnt,
    script: {
      enabled: true,
      className: 'DebugDummy',
      speed: 1,
      amplitude: 1,
      phaseOffset: 0,
      serializedValues: {},
    },
  };
  const scene: SceneDocument = {
    ...entRes.scene,
    entities: entRes.scene.entities.map((e) => (e.id === entity.id ? entity : e)),
  };

  const physics = new PhysicsWorld();
  const emptyInput = { w: false, a: false, s: false, d: false, space: false, shift: false };

  vm.startDebugSession();
  vm.stepUpdate(scene, emptyInput, physics, 0.016, 0);
  const snap1 = vm.getDebugSnapshot();
  assert.ok(snap1, 'Debugger must pause on breakpoint');
  assert.equal(snap1?.line, 8);
  assert.equal(snap1?.mode, 'paused');

  const watchSpeed = vm.evalWatchExpression('speed * 3');
  assert.equal(watchSpeed.ok, true);
  assert.equal(watchSpeed.raw, 15);

  // Step Over executes line 8 cleanly and stops at line 9
  vm.stepOverDebug();
  vm.stepUpdate(scene, emptyInput, physics, 0.016, 0.016);
  const snap2 = vm.getDebugSnapshot();
  assert.ok(snap2);
  assert.equal(snap2?.line, 9);

  const watchDist = vm.evalWatchExpression('dist');
  assert.equal(watchDist.ok, true);
  assert.equal(watchDist.raw, 10);
});

test('8. Asset Pipeline Auto-LOD simplification reduces triangles cleanly across tiers', () => {
  const highSphere = buildBasePrimitiveGeometry('Sphere');
  const lod1 = simplifyGeometry(highSphere, 0.45);
  assert.ok(lod1.simplifiedTriangles < lod1.originalTriangles);
  assert.ok(lod1.reductionPct > 0);

  const lodGroup = buildAutoLodGroupComponent(highSphere, [1, 0.5, 0.22], [18, 42, 95]);
  highSphere.dispose();
  lod1.geometry.dispose();
  assert.equal(lodGroup.autoGenerated, true);
  assert.equal(lodGroup.levels.length, 3);
  assert.ok((lodGroup.levels[0].triangleCount ?? 0) >= (lodGroup.levels[1].triangleCount ?? 0));
  assert.ok((lodGroup.levels[1].triangleCount ?? 0) >= (lodGroup.levels[2].triangleCount ?? 0));
});
