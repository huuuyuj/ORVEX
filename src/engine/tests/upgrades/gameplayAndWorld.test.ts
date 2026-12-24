import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addInventoryItem,
  applyDamageToEntity,
  consumeInventoryItem,
  createGameplayRuntimeState,
  evaluateAIPerception,
  findNearestInteractable,
  loadRuntimeSlot,
  saveRuntimeSlot,
  stepAIBrains,
  stepHealthAndCombat,
  triggerInteractable,
} from '../../gameplay/gameplaySystems';
import { createDefaultInputConfig, InputActionManager } from '../../gameplay/inputSystem';
import { createDefaultComponent, createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import { CURRENT_SCENE_SCHEMA_VERSION, migrateSceneDocument } from '../../scene/sceneSerialization';
import { createPresetVisualScript, createVisualScriptExecState, stepVisualScriptGraph } from '../../scripting/visualScripting';
import { evaluateWorldPartition } from '../../world/worldPartition';

test('Health system applies armor mitigation, shield absorption, regeneration, and respawn', () => {
  let scene = createDefaultScene();
  const created = createEntityInScene(scene, { name: 'TankHero', preset: 'Empty' });
  scene = created.scene;
  const hero = scene.entities.find((e) => e.id === created.createdId)!;
  hero.health = {
    ...createDefaultComponent('health').health!,
    maxHp: 100,
    currentHp: 100,
    shield: 20,
    maxShield: 20,
    armor: 100, // 50% damage reduction
    regenPerSec: 10,
    onDeathAction: 'Respawn',
    respawnDelaySec: 1.0,
  };

  const state = createGameplayRuntimeState();
  // 40 raw * (100 / 200) = 20 mitigated; all 20 absorbed by shield
  const hit1 = applyDamageToEntity(hero, 40, state, 'Turret');
  assert.equal(hit1.appliedDamage, 0);
  assert.equal(hero.health.shield, 0);
  assert.equal(hero.health.currentHp, 100);

  // Regeneration check after losing HP
  const hit2 = applyDamageToEntity(hero, 60, state, 'Turret'); // 30 damage
  assert.equal(hit2.appliedDamage, 30);
  assert.equal(hero.health.currentHp, 70);
  stepHealthAndCombat(scene, 1.0, state);
  assert.equal(hero.health.currentHp, 80);

  // Lethal hit triggers Respawn action
  const hitLethal = applyDamageToEntity(hero, 400, state, 'Boss');
  assert.equal(hitLethal.killed, true);
  assert.equal(hero.active, false);

  stepHealthAndCombat(scene, 0.6, state);
  assert.equal(hero.active, false);
  stepHealthAndCombat(scene, 0.5, state);
  assert.equal(hero.active, true);
  assert.equal(hero.health.currentHp, 100);
  assert.equal(hero.health.shield, 20);
});

test('Inventory stacks items, enforces capacity limits, and consumes healing consumables', () => {
  let scene = createDefaultScene();
  const created = createEntityInScene(scene, { name: 'Courier', preset: 'Empty' });
  scene = created.scene;
  const courier = scene.entities.find((e) => e.id === created.createdId)!;
  courier.health = { ...createDefaultComponent('health').health!, maxHp: 100, currentHp: 50 };
  courier.inventory = { ...createDefaultComponent('inventory').inventory!, capacity: 2 };

  const add1 = addInventoryItem(courier, {
    id: 'potion',
    name: 'Potion',
    qty: 6,
    stackMax: 4,
    kind: 'Consumable',
    healAmount: 30,
  });
  assert.equal(add1.added, 6);
  assert.equal(add1.overflow, 0);
  assert.equal(courier.inventory.items.length, 2);

  // Capacity is full (2 stacks), third stack overflows cleanly
  const add2 = addInventoryItem(courier, {
    id: 'key',
    name: 'Vault Key',
    qty: 1,
    stackMax: 1,
    kind: 'Key',
  });
  assert.equal(add2.added, 0);
  assert.equal(add2.overflow, 1);

  const state = createGameplayRuntimeState();
  assert.equal(consumeInventoryItem(courier, 'potion', state), true);
  assert.equal(courier.health.currentHp, 80);
});

test('AI perception respects sight cone FOV, collider occlusion, and noise hearing', () => {
  let scene = createDefaultScene();
  const resGuard = createEntityInScene(scene, { name: 'Guard', preset: 'GuardNPC' });
  scene = resGuard.scene;
  const guard = scene.entities.find((e) => e.id === resGuard.createdId)!;
  guard.transform.position = [0, 0, 0];
  guard.aiBrain!.hearingRadius = 2; // beyond 2m requires sight or noise event

  const resPlayer = createEntityInScene(scene, { name: 'Hero', preset: 'Empty' });
  scene = resPlayer.scene;
  const player = scene.entities.find((e) => e.id === resPlayer.createdId)!;
  player.transform.position = [0, 0, 6];
  player.tag = 'Player';
  player.health = { ...createDefaultComponent('health').health!, currentHp: 100, maxHp: 100 };

  // Facing +Z (yaw 0) with clear line of sight
  const clear = evaluateAIPerception(guard, scene.entities);
  assert.equal(clear.canSee, true);
  assert.equal(clear.perceivedTarget?.id, player.id);

  // Place solid wall collider between guard (z=0) and player (z=6)
  const resWall = createEntityInScene(scene, { name: 'Wall', preset: 'Cube' });
  scene = resWall.scene;
  const wall = scene.entities.find((e) => e.id === resWall.createdId)!;
  wall.transform.position = [0, 0, 3];
  wall.transform.scale = [4, 3, 1];
  wall.collider = createDefaultComponent('collider').collider;

  const blocked = evaluateAIPerception(guard, scene.entities);
  assert.equal(blocked.canSee, false);
  assert.equal(blocked.perceivedTarget, null);

  // Gunfire/projectile noise within hearing range alerts guard even behind wall
  const state = createGameplayRuntimeState();
  state.lastNoiseEvent = { position: [0, 0, 5], radius: 4, ageSec: 0 };
  const heard = evaluateAIPerception(guard, scene.entities, state);
  assert.equal(heard.canHear, true);
  assert.equal(heard.perceivedTarget?.id, player.id);
});

test('World Partition loads nearby cells, applies hysteresis, and keeps alwaysLoaded entities active', () => {
  let scene = createDefaultScene();
  scene.worldPartition = { enabled: true, cellSize: 16, loadRadius: 20, unloadRadius: 32 };

  const nearRes = createEntityInScene(scene, { name: 'NearProp', preset: 'Cube' });
  scene = nearRes.scene;
  scene.entities.find((e) => e.id === nearRes.createdId)!.transform.position = [5, 0, 5];
  const farRes = createEntityInScene(scene, { name: 'FarProp', preset: 'Cube' });
  scene = farRes.scene;
  scene.entities.find((e) => e.id === farRes.createdId)!.transform.position = [60, 0, 60];
  const pinnedRes = createEntityInScene(scene, { name: 'FarBeacon', preset: 'Cube' });
  scene = pinnedRes.scene;
  const pinnedEnt = scene.entities.find((e) => e.id === pinnedRes.createdId)!;
  pinnedEnt.transform.position = [70, 0, 70];
  pinnedEnt.alwaysLoaded = true;

  const eval1 = evaluateWorldPartition(scene, [0, 0, 0]);
  assert.ok(eval1.activeEntityIds.has(nearRes.createdId));
  assert.ok(eval1.culledEntityIds.has(farRes.createdId));
  assert.ok(eval1.activeEntityIds.has(pinnedRes.createdId));

  // Hysteresis check: move observer into unload band (distance from cell [0,0] center (8,8) to (30,8) = 22 <= unloadRadius 32)
  const eval2 = evaluateWorldPartition(scene, [30, 0, 8], eval1.activeCellKeys);
  assert.ok(eval2.activeEntityIds.has(nearRes.createdId));
});

test('InputActionManager rebinds keys and tracks held vs single-frame edge triggers', () => {
  const input = new InputActionManager(createDefaultInputConfig());
  input.rebindAction('interact', 'KeyG');
  assert.equal(input.getConfig().bindings.interact.primaryCode, 'KeyG');

  input.handleKeyDown('KeyG', false);
  assert.equal(input.isActionDown('interact'), true);
  assert.equal(input.isActionJustPressed('interact'), true);

  input.beginFrame();
  assert.equal(input.isActionDown('interact'), true);
  assert.equal(input.isActionJustPressed('interact'), false);

  input.handleKeyUp('KeyG');
  assert.equal(input.isActionDown('interact'), false);
});

test('Save/Load slots verify checksums and reject tampered payloads', () => {
  const scene = createDefaultScene();
  const saved = saveRuntimeSlot('TestProj', scene, 2, { label: 'Boss Gate', score: 250 });
  assert.equal(saved.score, 250);

  const loaded = loadRuntimeSlot('TestProj', 2);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.slot?.label, 'Boss Gate');

  // Verify global localStorage tamper detection when localStorage exists, or memory slot integrity
  if (typeof window !== 'undefined' && window.localStorage) {
    const key = 'orvex.saveSlot.v1:TestProj:slot2';
    const raw = JSON.parse(window.localStorage.getItem(key)!);
    raw.scene.sceneName = 'Hacked';
    window.localStorage.setItem(key, JSON.stringify(raw));
    const tampered = loadRuntimeSlot('TestProj', 2);
    assert.equal(tampered.ok, false);
  }
});

test('stepVisualScriptGraph executes variable, damage, item, and transform nodes directly at runtime', () => {
  let scene = createDefaultScene();
  const playerRes = createEntityInScene(scene, { name: 'Player', preset: 'Empty' });
  scene = playerRes.scene;
  const player = scene.entities.find((e) => e.id === playerRes.createdId)!;
  player.tag = 'Player';
  player.health = { ...createDefaultComponent('health').health!, maxHp: 100, currentHp: 100 };
  player.inventory = createDefaultComponent('inventory').inventory;

  const actorRes = createEntityInScene(scene, { name: 'TrapTurret', preset: 'Empty' });
  scene = actorRes.scene;
  const actor = scene.entities.find((e) => e.id === actorRes.createdId)!;
  const graph = createPresetVisualScript('SpinTurret');
  graph.nodes.push(
    { id: 'n_start', kind: 'OnStart', title: 'OnStart', x: 0, y: 0, params: {} },
    { id: 'n_var', kind: 'VariableSet', title: 'Set Armed', x: 120, y: 0, params: { varName: 'Armed', value: 1 } },
    { id: 'n_dmg', kind: 'DealDamage', title: 'Zap Player', x: 240, y: 0, params: { targetName: 'Player', damageAmount: 15 } },
    { id: 'n_item', kind: 'GiveItem', title: 'Grant Scrap', x: 360, y: 0, params: { itemName: 'Scrap', value: 2 } },
  );
  graph.edges.push(
    { id: 'e_s1', fromNodeId: 'n_start', fromPort: 'exec', toNodeId: 'n_var', toPort: 'exec' },
    { id: 'e_s2', fromNodeId: 'n_var', fromPort: 'exec', toNodeId: 'n_dmg', toPort: 'exec' },
    { id: 'e_s3', fromNodeId: 'n_dmg', fromPort: 'exec', toNodeId: 'n_item', toPort: 'exec' },
  );

  const execState = createVisualScriptExecState();
  stepVisualScriptGraph(graph, actor, scene.entities, 0.5, 0.5, {}, execState);

  assert.equal(execState.variablesByEntity.get(actor.id)?.Armed, 1);
  assert.equal(player.health.currentHp, 85);
  assert.equal(player.inventory!.items.find((i) => i.name === 'Scrap')?.qty, 2);
  assert.ok(actor.transform.rotation[1] > 20);
});

test('End-to-end Play simulation integrates AI Guard attack, HealthPickup interactable, Partition, VisualScript, Save/Load, and v1 migration', () => {
  // 1. Migrate legacy v1 scene document seamlessly
  const v1Legacy = {
    version: 1,
    sceneName: 'ArenaLegacy',
    entities: [
      {
        id: 'legacy-floor',
        name: 'ArenaFloor',
        active: true,
        transform: { position: [0, -0.5, 0], rotation: [0, 0, 0], scale: [30, 1, 30] },
      },
    ],
  };
  const migrated = migrateSceneDocument(v1Legacy);
  assert.equal(migrated.scene.version, CURRENT_SCENE_SCHEMA_VERSION);
  let scene = migrated.scene;
  scene.worldPartition = { enabled: true, cellSize: 16, loadRadius: 30, unloadRadius: 40 };

  // 2. Build Player + GuardNPC + HealthPickup + ChestTrigger + Spinner VisualScript
  const pRes = createEntityInScene(scene, { name: 'Player', preset: 'Empty' });
  scene = pRes.scene;
  const player = scene.entities.find((e) => e.id === pRes.createdId)!;
  player.transform.position = [0, 0, 0];
  player.tag = 'Player';
  player.health = { ...createDefaultComponent('health').health!, maxHp: 100, currentHp: 100, armor: 0, regenPerSec: 0 };
  player.inventory = createDefaultComponent('inventory').inventory;

  const gRes = createEntityInScene(scene, { name: 'GuardNPC', preset: 'GuardNPC' });
  scene = gRes.scene;
  const guard = scene.entities.find((e) => e.id === gRes.createdId)!;
  guard.transform.position = [0, 0, 1.5];
  guard.transform.rotation = [0, 180, 0]; // facing player at (0,0,0)
  guard.aiBrain!.attackRange = 2.5;
  guard.aiBrain!.attackDamage = 25;

  const hRes = createEntityInScene(scene, { name: 'Medkit', preset: 'HealthPickup' });
  scene = hRes.scene;
  scene.entities.find((e) => e.id === hRes.createdId)!.transform.position = [1, 0, 0];
  const cRes = createEntityInScene(scene, { name: 'Chest', preset: 'ChestTrigger' });
  scene = cRes.scene;
  scene.entities.find((e) => e.id === cRes.createdId)!.transform.position = [1.5, 0, 0];

  const vsState = createVisualScriptExecState();
  const spinDoc = createPresetVisualScript('SpinTurret');
  const gameState = createGameplayRuntimeState();

  // 3. Step simulation: Guard attacks player (100 -> 75 HP), Spinner rotates
  stepAIBrains(scene, 0.016, gameState);
  stepHealthAndCombat(scene, 0.016, gameState);
  stepVisualScriptGraph(spinDoc, guard, scene.entities, 0.5, 0.5, {}, vsState);
  assert.equal(player.health.currentHp, 75);
  assert.equal(guard.aiBrain?.alertState, 'Combat');

  // 4. Interact with nearest HealthPickup (Medkit at distance 1)
  const nearest = findNearestInteractable(scene, player.transform.position);
  assert.equal(nearest?.entity.id, hRes.createdId);
  const healTrig = triggerInteractable(scene, hRes.createdId, player, gameState);
  assert.equal(healTrig.ok, true);
  assert.equal(player.health.currentHp, 100);

  // 5. Interact with ChestTrigger -> adds item + score
  const chestTrig = triggerInteractable(scene, cRes.createdId, player, gameState);
  assert.equal(chestTrig.ok, true);
  assert.ok(gameState.playerScore >= 10);
  assert.ok(player.inventory!.items.length >= 1);

  // 6. World partition keeps player, legacy-floor, and nearby active entities loaded
  const wp = evaluateWorldPartition(scene, player.transform.position);
  assert.ok(wp.activeEntityIds.has('legacy-floor'));
  assert.ok(wp.activeEntityIds.has(player.id));

  // 7. Save & restore slot state deterministically
  saveRuntimeSlot('E2EProj', scene, 1, { label: 'AfterChest', score: gameState.playerScore });
  player.health.currentHp = 10;
  const restored = loadRuntimeSlot('E2EProj', 1);
  assert.equal(restored.ok, true);
  const restoredPlayer = restored.slot!.scene.entities.find((e) => e.id === player.id)!;
  assert.equal(restoredPlayer.health?.currentHp, 100);
});
