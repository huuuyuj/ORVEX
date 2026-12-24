import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ComponentRegistry,
  EngineEventBus,
  OrvexEngineCore,
  PluginRegistry,
  ResourceManager,
  TimeSystem,
} from '../../core/coreEngine';
import { createDefaultComponent, createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import { ComponentKey } from '../../core/types';

test('EngineEventBus supports on, once, off, wildcard listeners, isolation, and bounded history', () => {
  const bus = new EngineEventBus();
  const seen: string[] = [];

  const unsub = bus.on<{ value: number }>('entity', 'entity:spawned', (evt) => {
    seen.push(`exact:${evt.payload.value}`);
  });
  bus.on('*', '*', (evt) => {
    seen.push(`wild:${evt.channel}:${evt.name}`);
  });
  bus.once('entity', 'entity:spawned', () => {
    seen.push('once');
  });
  bus.on('entity', 'entity:spawned', () => {
    throw new Error('listener boom');
  });

  bus.emit('entity', 'entity:spawned', { value: 42 }, 'spawner');
  bus.emit('entity', 'entity:spawned', { value: 99 }, 'spawner');
  unsub();
  bus.emit('entity', 'entity:spawned', { value: 100 }, 'spawner');

  assert.equal(seen.filter((x) => x === 'once').length, 1);
  assert.ok(seen.includes('exact:42'));
  assert.ok(seen.includes('exact:99'));
  assert.ok(!seen.includes('exact:100'));
  assert.equal(bus.getHistory(10, 'entity').length, 3);

  for (let i = 0; i < 250; i++) {
    bus.emit('custom', 'tick', { i });
  }
  assert.equal(bus.getHistory(500).length, 200);
});

test('ComponentRegistry lists all 34 component keys and validates entity dependencies', () => {
  const registry = new ComponentRegistry();
  const expectedKeys: ComponentKey[] = [
    'meshRenderer',
    'decal',
    'lodGroup',
    'particleEmitter',
    'camera',
    'directionalLight',
    'pointLight',
    'spotLight',
    'lightProbe',
    'postProcessVolume',
    'rigidbody',
    'collider',
    'joint',
    'cloth',
    'softBody',
    'vehicle',
    'fluidEmitter',
    'characterController',
    'health',
    'inventory',
    'interactable',
    'hitbox',
    'aiBrain',
    'navMeshAgent',
    'navObstacle',
    'animator',
    'audioSource',
    'audioReverbZone',
    'videoPlayer',
    'uiCanvas',
    'uiElement',
    'script',
    'visualScript',
    'netReplication',
  ];

  assert.equal(registry.listAll().length, 34);
  for (const key of expectedKeys) {
    assert.ok(registry.get(key), `Missing schema for component '${key}'`);
  }

  let scene = createDefaultScene();
  const resGuard = createEntityInScene(scene, { name: 'BrokenAI', preset: 'Empty' });
  scene = resGuard.scene;
  const aiEnt = scene.entities.find((e) => e.id === resGuard.createdId)!;
  aiEnt.aiBrain = createDefaultComponent('aiBrain').aiBrain;
  aiEnt.lodGroup = createDefaultComponent('lodGroup').lodGroup;

  const issues = registry.validateEntity(aiEnt);
  assert.ok(issues.some((i) => i.componentKey === 'aiBrain' && i.severity === 'Error'));
  assert.ok(issues.some((i) => i.componentKey === 'lodGroup' && i.severity === 'Error'));

  aiEnt.navMeshAgent = createDefaultComponent('navMeshAgent').navMeshAgent;
  aiEnt.meshRenderer = createDefaultComponent('meshRenderer').meshRenderer;
  assert.equal(registry.validateEntity(aiEnt).length, 0);
});

test('ResourceManager ref-counts, respects pinned resources, and evicts LRU entries over budget', () => {
  const rm = new ResourceManager(2 * 1024 * 1024); // 2 MB
  const mb = 1024 * 1024;

  rm.acquire('mesh/hero.glb', 'mesh', 1 * mb, false);
  rm.acquire('mesh/hero.glb', 'mesh', 1 * mb, false);
  assert.equal(rm.listEntries().find((e) => e.key === 'mesh/hero.glb')?.refCount, 2);

  rm.acquire('tex/albedo.png', 'texture', 1 * mb, true);
  rm.acquire('audio/old.wav', 'audio', 1 * mb, false);
  rm.acquire('audio/newer.wav', 'audio', 1 * mb, false);

  rm.release('audio/old.wav');
  rm.release('audio/newer.wav');
  rm.release('tex/albedo.png');

  // Total is 4 MB; budget is 2 MB. Pinned tex/albedo.png and active hero.glb stay; old.wav evicted first, then newer.wav.
  const evicted = rm.evictUnused();
  assert.deepEqual(evicted, ['audio/old.wav', 'audio/newer.wav']);
  assert.ok(rm.listEntries().some((e) => e.key === 'tex/albedo.png'));
  assert.ok(rm.listEntries().some((e) => e.key === 'mesh/hero.glb'));
  assert.equal(rm.getStats().totalBytes, 2 * mb);
});

test('TimeSystem accumulates fixed steps deterministically and honors timeScale and pause', () => {
  const time = new TimeSystem();
  let fixedCalls = 0;

  const r1 = time.advance(1 / 30, () => {
    fixedCalls += 1;
  });
  assert.equal(r1.fixedSteps, 2);
  assert.equal(fixedCalls, 2);
  assert.equal(time.fixedTickCount, 2);

  time.paused = true;
  const rPaused = time.advance(0.05, () => {
    fixedCalls += 1;
  });
  assert.equal(rPaused.scaledDt, 0);
  assert.equal(rPaused.fixedSteps, 0);
  assert.equal(fixedCalls, 2);

  time.paused = false;
  time.timeScale = 0.5;
  const rHalf = time.advance(1 / 30, () => {
    fixedCalls += 1;
  });
  assert.equal(rHalf.fixedSteps, 1);
  assert.equal(fixedCalls, 3);
});

test('PluginRegistry enforces dependencies on enable and disable', () => {
  const core = new OrvexEngineCore();
  const plugins = new PluginRegistry();
  let enabledHookRan = false;

  const missingDep = plugins.register(
    {
      id: 'ext.missing',
      name: 'Missing Dep Plugin',
      version: '1.0.0',
      author: 'Test',
      description: 'Needs base',
      dependencies: ['ext.base'],
    },
    undefined,
    true,
    core,
  );
  assert.equal(missingDep.ok, false);

  assert.equal(
    plugins.register(
      {
        id: 'ext.base',
        name: 'Base Plugin',
        version: '1.0.0',
        author: 'Test',
        description: 'Base',
      },
      undefined,
      true,
      core,
    ).ok,
    true,
  );

  assert.equal(
    plugins.register(
      {
        id: 'ext.child',
        name: 'Child Plugin',
        version: '1.0.0',
        author: 'Test',
        description: 'Child',
        dependencies: ['ext.base'],
      },
      {
        onEnable: () => {
          enabledHookRan = true;
        },
      },
      true,
      core,
    ).ok,
    true,
  );
  assert.equal(enabledHookRan, true);

  // Cannot disable base while child is enabled
  assert.equal(plugins.setEnabled('ext.base', false, core).ok, false);
  assert.equal(plugins.setEnabled('ext.child', false, core).ok, true);
  assert.equal(plugins.setEnabled('ext.base', false, core).ok, true);
});
