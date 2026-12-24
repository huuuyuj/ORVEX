import test from 'node:test';
import assert from 'node:assert/strict';
import { bakeNavMesh, findNavPath, setNavMeshAgentDestination, stepNavMeshAgents } from '../../world/navMesh';
import { createPrefabFromEntity, instantiatePrefabIntoScene, revertPrefabInstance } from '../../scene/prefab';
import {
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  applyFoliageBrush,
  applyTerrainSplatBrush,
  createInitialTerrainHeightmap,
  createInitialTerrainSplatmap,
} from '../../world/terrainBrush';
import { compileShaderGraph, createDefaultShaderGraph } from '../../graphics/shaderGraph';
import { AnimationSystem } from '../../animation/animation';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import { CSharpRuntime } from '../../scripting/csharpRuntime';
import { PhysicsWorld } from '../../physics/physicsWorld';

test('NavMesh bakes walkable grid around obstacles, finds A* path, and steers NavMeshAgent', () => {
  let scene = createDefaultScene();
  const wallRes = createEntityInScene(scene, { name: 'Barrier', preset: 'Cube' });
  scene = wallRes.scene;
  const wall = scene.entities.find((e) => e.id === wallRes.createdId)!;
  wall.transform.position = [0, 1.5, 0];
  wall.transform.scale = [2, 3, 2];

  const nav = bakeNavMesh(scene, { halfExtent: 12, cellSize: 0.75, maxSlopeDeg: 42 });
  assert.ok(nav.gridWidth > 8);
  assert.ok(nav.walkableCount > 0);
  scene.navMesh = nav;

  const path = findNavPath(nav, [-4, 0, 0], [4, 0, 0]);
  assert.ok(path.length >= 2);

  const botRes = createEntityInScene(scene, { name: 'NavBot', preset: 'Capsule' });
  scene = botRes.scene;
  const bot = scene.entities.find((e) => e.id === botRes.createdId)!;
  bot.transform.position = [-4, 0, 0];
  bot.navMeshAgent = {
    enabled: true,
    speed: 4.5,
    angularSpeed: 180,
    stoppingDistance: 0.5,
    autoBraking: true,
    destination: null,
  };
  setNavMeshAgentDestination(bot, scene, [4, 0, 0]);
  const startX = bot.transform.position[0];
  stepNavMeshAgents(scene, 0.25);
  assert.ok(bot.transform.position[0] > startX);
});

test('Prefab creation, instantiation, and revert preserve overrides cleanly', () => {
  let scene = createDefaultScene();
  const parentRes = createEntityInScene(scene, { name: 'TurretBase', preset: 'Cube' });
  scene = parentRes.scene;
  const childRes = createEntityInScene(scene, {
    name: 'TurretBarrel',
    parentId: parentRes.createdId,
    preset: 'Cylinder',
  });
  scene = childRes.scene;

  const prefab = createPrefabFromEntity(scene, parentRes.createdId, 'Turret');
  assert.ok(prefab && prefab.entities.length === 2);

  const inst = instantiatePrefabIntoScene(scene, prefab, 'Assets/Prefabs/Turret.orvexprefab', [5, 0, 5]);
  assert.ok(inst.rootEntityId);
  scene = inst.scene;

  const instRoot = scene.entities.find((e) => e.id === inst.rootEntityId)!;
  assert.equal(instRoot.prefabRef?.prefabName, 'Turret');
  instRoot.name = 'ModifiedTurret';
  const reverted = revertPrefabInstance(scene, instRoot.id, prefab);
  assert.equal(reverted.entities.find((e) => e.id === inst.rootEntityId)?.name, 'TurretBase');
});

test('Terrain splatmap painting and foliage scatter/erase modify terrain data cleanly', () => {
  const heights = createInitialTerrainHeightmap(TERRAIN_SEG_X, TERRAIN_SEG_Z);
  const splat = createInitialTerrainSplatmap(heights, TERRAIN_SEG_X, TERRAIN_SEG_Z);
  assert.equal(splat.length, (TERRAIN_SEG_X + 1) * (TERRAIN_SEG_Z + 1) * 4);

  const painted = applyTerrainSplatBrush(splat, heights, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 3, 0.2, 2.0);
  const centerIdx = (Math.floor(TERRAIN_SEG_Z / 2) * (TERRAIN_SEG_X + 1) + Math.floor(TERRAIN_SEG_X / 2)) * 4;
  assert.ok(painted[centerIdx + 3] > splat[centerIdx + 3]);

  const scattered = applyFoliageBrush([], heights, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 0.25, 'ScatterFoliage', 'PineTree', 5);
  assert.ok(scattered.length >= 1);
  const erased = applyFoliageBrush(scattered, heights, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 0.4, 'EraseFoliage', 'PineTree', 5);
  assert.equal(erased.length, 0);
});

test('ShaderGraph compiles with 5-arg orvexSurface including vUv and Animator FSM evaluates transitions', () => {
  const doc = createDefaultShaderGraph('ObsidianPBR');
  const compiled = compileShaderGraph(doc);
  assert.equal(compiled.valid, true);
  assert.ok(compiled.surfaceBodyGlsl.includes('out float outAlpha'));
  assert.ok(compiled.glslFragment.includes('vec2 vUv'));

  let scene = createDefaultScene();
  const actorRes = createEntityInScene(scene, { name: 'HeroFSM', preset: 'Capsule' });
  scene = actorRes.scene;
  const actor = scene.entities.find((e) => e.id === actorRes.createdId)!;
  actor.animator = {
    enabled: true,
    playing: true,
    controllerName: 'HeroFSM',
    currentState: 'Idle',
    speed: 1,
    blendWeight: 0,
    rootMotion: false,
    normalizedTime: 0,
    parameters: { speed: 2.5 },
    transitions: [
      { fromState: 'Idle', toState: 'Run', conditionParam: 'speed', operator: '>', threshold: 1.5, duration: 0.2 },
    ],
  };

  const anim = new AnimationSystem();
  anim.step(scene, { w: false, a: false, s: false, d: false, space: false, shift: false }, 0.05);
  assert.equal(actor.animator.currentState, 'Run');
});

test('CSharpRuntime UI and NavMeshAgent APIs execute cleanly in play simulation', () => {
  let scene = createDefaultScene();
  const hudRes = createEntityInScene(scene, { name: 'BannerText', preset: 'UIText' });
  scene = hudRes.scene;
  const scriptEntRes = createEntityInScene(scene, { name: 'Controller', preset: 'Empty' });
  scene = scriptEntRes.scene;
  const ctrl = scene.entities.find((e) => e.id === scriptEntRes.createdId)!;
  ctrl.script = { enabled: true, className: 'HudUpdater', speed: 1, amplitude: 1, phaseOffset: 0 };

  const rt = new CSharpRuntime();
  const compileRes = rt.compileScriptSource(
    'HudUpdater.cs',
    `using ORVEX;
     public class HudUpdater : OrvexBehaviour {
       public override void OnUpdate(float dt) {
         UI.SetText("BannerText", "Ready");
         UI.SetProgress("BannerText", 0.8f);
       }
     }`,
  );
  assert.equal(compileRes.success, true);

  const physics = new PhysicsWorld();
  rt.stepUpdate(scene, { w: false, a: false, s: false, d: false, space: false, shift: false }, physics, 0.016, 0.016);
  const banner = scene.entities.find((e) => e.id === hudRes.createdId)!;
  assert.equal(banner.uiElement?.text, 'Ready');
  assert.ok(Math.abs((banner.uiElement?.progress ?? 0) - 0.8) < 1e-4);
});
