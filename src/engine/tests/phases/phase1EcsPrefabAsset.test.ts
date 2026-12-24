import assert from 'node:assert/strict';
import test from 'node:test';
import { AssetDatabase, buildAssetDependencyGraph } from '../../assets/assetPipeline';
import { generateAssetThumbnail } from '../../assets/assetThumbnail';
import {
  ARCH_ACTIVE,
  ARCH_RIGIDBODY,
  ARCH_TRANSFORM,
  HybridEcsWorld,
} from '../../core/ecsWorld';
import {
  CURRENT_PREFAB_SCHEMA_VERSION,
  applyOverrideToPrefab,
  computePrefabOverrides,
  createPrefabFromEntity,
  createPrefabVariant,
  instantiatePrefabIntoScene,
  migratePrefabDocument,
  resolvePrefabHierarchy,
  revertPrefabOverride,
} from '../../scene/prefab';
import { createDefaultScene, createEntityInScene, deserializeSceneJson } from '../../scene/sceneOps';
import { CURRENT_SCENE_SCHEMA_VERSION } from '../../scene/sceneSerialization';
import type { AssetEntry, EntityData, PrefabDocument, SceneDocument } from '../../core/types';
import { TransformGizmoCommand, UndoHistory } from '../../editor/undoHistory';
import { WorldChunkStreamer } from '../../world/worldPartition';

test('HybridEcsWorld handles 12,000 entities, hierarchy matrix propagation, and SoA kinematics', () => {
  const ecs = new HybridEcsWorld(128);
  const baseScene = createDefaultScene('3DHDR');

  const entities: EntityData[] = [...baseScene.entities];
  const rootId = 'ecs_root_0001';
  const childId = 'ecs_child_0002';

  const makeBox = (id: string, parentId: string | null, pos: [number, number, number]): EntityData => ({
    id,
    name: id,
    active: true,
    tag: 'Untagged',
    parentId,
    transform: { position: pos, rotation: [0, 0, 0], scale: [1, 1, 1] },
    rigidbody: {
      enabled: true,
      bodyType: 'Dynamic',
      mass: 1,
      drag: 0,
      useGravity: true,
      velocity: [2, 0, 0],
    },
  });

  entities.push(makeBox(rootId, null, [10, 0, 0]));
  entities.push(makeBox(childId, rootId, [0, 5, 0]));

  for (let i = 0; i < 12000; i++) {
    entities.push(makeBox(`mass_ent_${i}`, null, [i * 0.1, 1, 0]));
  }

  const largeScene: SceneDocument = { ...baseScene, entities };
  ecs.syncFromScene(largeScene);
  ecs.updateWorldTransforms();

  assert.equal(ecs.getEntityCount(), entities.length);
  const childWorld = ecs.getWorldPosition(childId);
  assert.equal(Math.round(childWorld[0]), 10);
  assert.equal(Math.round(childWorld[1]), 5);

  const moved = ecs.stepKinematics(0.5);
  assert.ok(moved >= 12002);
  ecs.updateWorldTransforms();
  const childAfterStep = ecs.getWorldPosition(childId);
  assert.ok(childAfterStep[0] > 11.5);

  let rigidCount = 0;
  ecs.forEachArchetype(ARCH_ACTIVE | ARCH_TRANSFORM | ARCH_RIGIDBODY, () => {
    rigidCount += 1;
  });
  assert.equal(rigidCount, 12002);
});

test('Nested Prefabs, Prefab Variants & JSON Pointer Overrides (Apply / Revert / Migrate v1->v2)', () => {
  const scene = createDefaultScene('3DHDR');
  const gunRes = createEntityInScene(scene, { name: 'LaserTurret', preset: 'Cube' });
  const gunPrefab = createPrefabFromEntity(gunRes.scene, gunRes.createdId!, 'LaserTurret')!;
  assert.equal(gunPrefab.version, CURRENT_PREFAB_SCHEMA_VERSION);
  assert.ok(gunPrefab.guid);

  const baseTank = createEntityInScene(gunRes.scene, { name: 'MechBase', preset: 'Cube' });
  const tankScene = instantiatePrefabIntoScene(
    baseTank.scene,
    gunPrefab,
    'Assets/Prefabs/LaserTurret.orvexprefab',
    [0, 2, 0],
    baseTank.createdId!,
  );
  const mechPrefab = createPrefabFromEntity(tankScene.scene, baseTank.createdId!, 'CombatMech')!;
  assert.ok(mechPrefab.nestedPrefabs && mechPrefab.nestedPrefabs.length === 1);

  const variant = createPrefabVariant(
    mechPrefab,
    'Assets/Prefabs/CombatMech.orvexprefab',
    'EliteMech',
    [
      { targetSourceEntityId: mechPrefab.rootEntityId, path: '/tag', value: 'Boss' },
      { targetSourceEntityId: mechPrefab.rootEntityId, path: '/transform/scale', value: [2, 2, 2] },
    ],
  );

  const store = new Map<string, PrefabDocument>([
    ['Assets/Prefabs/LaserTurret.orvexprefab', gunPrefab],
    ...(gunPrefab.guid ? ([[gunPrefab.guid, gunPrefab]] as [string, PrefabDocument][]) : []),
    ['Assets/Prefabs/CombatMech.orvexprefab', mechPrefab],
    ...(mechPrefab.guid ? ([[mechPrefab.guid, mechPrefab]] as [string, PrefabDocument][]) : []),
    ['Assets/Prefabs/EliteMech.orvexprefab', variant],
  ]);
  const lookup = (key: string) => store.get(key);

  const resolvedVariant = resolvePrefabHierarchy(variant, lookup);
  assert.equal(resolvedVariant.entities[0].tag, 'Boss');
  assert.deepEqual(resolvedVariant.entities[0].transform.scale, [2, 2, 2]);

  const inst = instantiatePrefabIntoScene(
    createDefaultScene('3DHDR'),
    variant,
    'Assets/Prefabs/EliteMech.orvexprefab',
    [5, 0, 5],
    null,
    lookup,
  );
  const rootId = inst.rootEntityId!;
  const modifiedScene: SceneDocument = {
    ...inst.scene,
    entities: inst.scene.entities.map((e) =>
      e.id === rootId ? { ...e, name: 'BossOverridden' } : e,
    ),
  };

  const overrides = computePrefabOverrides(modifiedScene, rootId, variant, lookup);
  assert.ok(overrides.some((o) => o.path === '/name' && o.value === 'BossOverridden'));

  const nameOverride = overrides.find((o) => o.path === '/name')!;
  const revertedScene = revertPrefabOverride(modifiedScene, rootId, nameOverride, variant, lookup);
  assert.equal(revertedScene.entities.find((e) => e.id === rootId)?.name, 'MechBase');

  const updatedVariant = applyOverrideToPrefab(variant, nameOverride);
  assert.ok(
    updatedVariant.variantOverrides?.some(
      (o) => o.path === '/name' && o.value === 'BossOverridden',
    ),
  );

  const legacyV1 = migratePrefabDocument({
    version: 1,
    name: 'LegacyBox',
    rootEntityId: 'e1',
    entities: [gunPrefab.entities[0]],
  });
  assert.ok(legacyV1);
  assert.equal(legacyV1.version, CURRENT_PREFAB_SCHEMA_VERSION);
  assert.ok(legacyV1.guid && legacyV1.guid.length > 8);
});

test('AssetDatabase GUID relinking after rename & procedural Thumbnail Generator', () => {
  const initialAssets: AssetEntry[] = [
    {
      uuid: '11111111-1111-4111-8111-111111111111',
      name: 'HeroModel.glb',
      path: 'Assets/Models/HeroModel.glb',
      assetPath: 'Assets/Models/HeroModel.glb',
      extension: '.glb',
      ext: '.glb',
      category: 'Model3D',
      size: 1024,
      sizeBytes: 1024,
      url: '/project-assets/Models/HeroModel.glb',
    },
    {
      uuid: '22222222-2222-4222-8222-222222222222',
      name: 'Steel.orvexmat',
      path: 'Assets/Materials/Steel.orvexmat',
      assetPath: 'Assets/Materials/Steel.orvexmat',
      extension: '.orvexmat',
      ext: '.orvexmat',
      category: 'Material',
      size: 256,
      sizeBytes: 256,
      url: '/project-assets/Materials/Steel.orvexmat',
    },
  ];

  const db = new AssetDatabase();
  db.rebuild(initialAssets);

  const scene = createDefaultScene('3DHDR');
  const spawned = createEntityInScene(scene, { name: 'Hero', preset: 'Cube' });
  const targetEnt = spawned.scene.entities.find((e) => e.id === spawned.createdId)!;
  targetEnt.meshRenderer = {
    ...targetEnt.meshRenderer!,
    meshType: 'ImportedMesh',
    meshAssetPath: 'Assets/Models/HeroModel.glb',
    materialAssetPath: 'Assets/Materials/Steel.orvexmat',
  };

  const firstLink = db.relinkSceneReferences(spawned.scene);
  const linkedEnt = firstLink.scene.entities.find((e) => e.id === spawned.createdId)!;
  assert.equal(linkedEnt.meshRenderer?.meshAssetGuid, '11111111-1111-4111-8111-111111111111');
  assert.equal(linkedEnt.meshRenderer?.materialAssetGuid, '22222222-2222-4222-8222-222222222222');

  db.rebuild([
    {
      ...initialAssets[0],
      name: 'KnightV2.glb',
      path: 'Assets/Characters/KnightV2.glb',
      assetPath: 'Assets/Characters/KnightV2.glb',
    },
    {
      ...initialAssets[1],
      name: 'ArmorMat.orvexmat',
      path: 'Assets/Materials/Armor/ArmorMat.orvexmat',
      assetPath: 'Assets/Materials/Armor/ArmorMat.orvexmat',
    },
  ]);

  const relinked = db.relinkSceneReferences(firstLink.scene);
  assert.equal(relinked.relinkedCount, 2);
  const updatedEnt = relinked.scene.entities.find((e) => e.id === spawned.createdId)!;
  assert.equal(updatedEnt.meshRenderer?.meshAssetPath, 'Assets/Characters/KnightV2.glb');
  assert.equal(updatedEnt.meshRenderer?.materialAssetPath, 'Assets/Materials/Armor/ArmorMat.orvexmat');

  const depGraph = buildAssetDependencyGraph(relinked.scene, db.listAll());
  const modelNode = depGraph.nodes.find((n) => n.uuid === '11111111-1111-4111-8111-111111111111');
  assert.ok(modelNode && modelNode.referenceCount >= 1);

  const thumb = generateAssetThumbnail(initialAssets[0], { size: 48 });
  assert.ok(thumb.startsWith('data:image/svg+xml'));
});

test('UndoHistory Delta Command coalesces gizmo drags & WorldChunkStreamer streams asynchronously', async () => {
  const base = createDefaultScene('3DHDR');
  const res = createEntityInScene(base, { name: 'Mover', preset: 'Cube' });
  const id = res.createdId!;
  const mover = res.scene.entities.find((e) => e.id === id)!;
  mover.transform.position = [0, 0, 0];
  const undo = new UndoHistory(32);

  let doc = res.scene;
  for (let step = 1; step <= 20; step++) {
    const prevT = structuredClone(doc.entities.find((e) => e.id === id)!.transform);
    const nextT = { ...prevT, position: [step, 0, 0] as [number, number, number] };
    doc = undo.executeCommand(
      doc,
      new TransformGizmoCommand(id, prevT, nextT, `gizmo:${id}`, 1000 + step * 16),
    );
  }

  assert.equal(undo.getUndoCount(), 1, '20 gizmo ticks coalesce into 1 undo entry');
  assert.equal(doc.entities.find((e) => e.id === id)?.transform.position[0], 20);

  const undone = undo.undo(doc)!;
  assert.equal(undone.entities.find((e) => e.id === id)?.transform.position[0], 0);
  const redone = undo.redo(undone)!;
  assert.equal(redone.entities.find((e) => e.id === id)?.transform.position[0], 20);

  const streamScene = createDefaultScene('3DHDR');
  streamScene.worldPartition = {
    enabled: true,
    cellSize: 32,
    loadRadius: 100,
    unloadRadius: 140,
    asyncStreaming: true,
    maxLoadsPerFrame: 2,
    maxUnloadsPerFrame: 1,
  };
  for (let gx = 0; gx < 5; gx++) {
    const ce = createEntityInScene(streamScene, {
      name: `ChunkEnt_${gx}`,
      preset: 'Cube',
    });
    const created = ce.scene.entities.find((e) => e.id === ce.createdId)!;
    created.transform.position = [gx * 32 + 16, 0, 16];
    streamScene.entities = ce.scene.entities;
  }

  const streamer = new WorldChunkStreamer();
  const step1 = await streamer.stepAsyncStreaming(streamScene, [16, 0, 16]);
  assert.ok(step1.loadedThisFrame.length <= 2);
  const step2 = await streamer.stepAsyncStreaming(streamScene, [16, 0, 16]);
  assert.ok(step2.evalResult.activeCellCount <= step1.evalResult.activeCellCount + 2);
});

test('Schema Migration upgrades legacy v1-v4 scenes safely to Schema v5', () => {
  const legacyV2Json = JSON.stringify({
    version: 2,
    sceneName: 'OldLevel',
    worldPartition: { enabled: true, cellSize: 16, loadRadius: 32, unloadRadius: 48 },
    entities: [
      {
        id: '0000000000000001',
        name: 'LegacyCube',
        active: true,
        tag: 'Untagged',
        parentId: null,
        transform: { position: [1, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] },
      },
    ],
  });
  const parsed = deserializeSceneJson(legacyV2Json)!;
  assert.ok(parsed);
  assert.equal(parsed.version, CURRENT_SCENE_SCHEMA_VERSION);
  assert.equal(parsed.worldPartition?.asyncStreaming, true);
  assert.equal(parsed.worldPartition?.maxLoadsPerFrame, 2);
  assert.equal(parsed.entities[0].name, 'LegacyCube');
});
