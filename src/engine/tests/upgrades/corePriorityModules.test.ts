import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAssetDependencyGraph, resolveAssetByGuidOrPath } from '../../assets/assetPipeline';
import { AUDIO_MIXER_GROUPS, OrvexAudioRuntime, evaluateAudioOcclusion } from '../../audio/audio';
import { CSharpRuntime } from '../../scripting/csharpRuntime';
import {
  CollisionLayerMatrix,
  PHYSICS_LAYER_NAMES,
  getPhysicsSceneStats,
} from '../../physics/physicsWorld';
import {
  createDefaultComponent,
  createDefaultScene,
  createEntityInScene,
} from '../../scene/sceneOps';
import {
  CURRENT_SCENE_SCHEMA_VERSION,
  computeSceneChecksum,
  diffScenes,
  migrateSceneDocument,
  serializeSceneDeterministic,
  validateSceneIntegrity,
} from '../../scene/sceneSerialization';
import { AssetEntry } from '../../core/types';

test('Scene Serialization migrates v1 scenes, breaks orphan parentId, and computes deterministic checksums', () => {
  const v1Raw = {
    version: 1,
    sceneName: 'LegacyArena',
    entities: [
      {
        id: 'ent-root',
        name: 'RootCube',
        active: true,
        parentId: 'missing-parent-id',
        transform: { position: [0, 1, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        audioSource: {
          enabled: true,
          clipPath: 'Assets/Audio/theme.wav',
          volume: 0.8,
          pitch: 1,
          loop: true,
          playOnAwake: true,
          spatial3D: true,
          minDistance: 2,
          maxDistance: 30,
        },
      },
    ],
  };

  const { scene, report } = migrateSceneDocument(v1Raw);
  assert.equal(scene.version, CURRENT_SCENE_SCHEMA_VERSION);
  assert.equal(report.migrated, true);
  assert.equal(report.fromVersion, 1);
  assert.equal(report.toVersion, CURRENT_SCENE_SCHEMA_VERSION);
  assert.equal(scene.entities[0].parentId, null);
  assert.equal(scene.entities[0].audioSource?.mixerGroup, 'SFX');

  const jsonA = serializeSceneDeterministic(scene);
  const jsonB = serializeSceneDeterministic(scene);
  assert.equal(jsonA, jsonB);
  assert.equal(computeSceneChecksum(scene), computeSceneChecksum(scene));

  const modified = createEntityInScene(scene, { name: 'SpawnedLight', preset: 'PointLight' }).scene;
  const diff = diffScenes(scene, modified);
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.added[0].name, 'SpawnedLight');
});

test('Scene Integrity validator flags missing cameras and bad collider dimensions', () => {
  const base = createDefaultScene();
  const colDefaults = createDefaultComponent('collider').collider!;
  const stripped = {
    ...base,
    entities: base.entities.map((e) =>
      e.camera
        ? {
            ...e,
            active: false,
            collider: {
              ...colDefaults,
              size: [0, 1, 1] as [number, number, number],
            },
          }
        : e,
    ),
  };
  const issues = validateSceneIntegrity(stripped, [], []);
  assert.ok(issues.some((i) => i.category === 'Camera'));
  assert.ok(issues.some((i) => i.category === 'Physics'));
});

test('Asset Pipeline resolves assets by GUID or normalized path and tracks dependency graph edges', () => {
  const assets: AssetEntry[] = [
    {
      uuid: 'guid-hero-mesh',
      name: 'Hero.glb',
      path: 'Assets/Models/Hero.glb',
      assetPath: 'Assets/Models/Hero.glb',
      url: '/project-assets/Models/Hero.glb',
      category: 'Mesh',
      extension: '.glb',
      ext: '.glb',
      sizeBytes: 4096,
      size: 4096,
    },
    {
      uuid: 'guid-unused-tex',
      name: 'Unused.png',
      path: 'Assets/Textures/Unused.png',
      assetPath: 'Assets/Textures/Unused.png',
      url: '/project-assets/Textures/Unused.png',
      category: 'Texture',
      extension: '.png',
      ext: '.png',
      sizeBytes: 1024,
      size: 1024,
    },
  ];

  assert.equal(resolveAssetByGuidOrPath(assets, 'guid-hero-mesh')?.name, 'Hero.glb');
  assert.equal(resolveAssetByGuidOrPath(assets, 'Models/Hero.glb')?.uuid, 'guid-hero-mesh');

  const scene = createDefaultScene();
  const { scene: withHero, createdId } = createEntityInScene(scene, { name: 'Hero', preset: 'Cube' });
  const audioDefaults = createDefaultComponent('audioSource').audioSource!;
  const patchedScene = {
    ...withHero,
    entities: withHero.entities.map((e) =>
      e.id === createdId
        ? {
            ...e,
            meshRenderer: {
              ...e.meshRenderer!,
              meshType: 'ImportedMesh' as const,
              meshAssetPath: 'Assets/Models/Hero.glb',
            },
            audioSource: {
              ...audioDefaults,
              clipPath: 'Assets/Audio/MissingFootstep.wav',
            },
          }
        : e,
    ),
  };

  const graph = buildAssetDependencyGraph(patchedScene, assets, []);
  assert.equal(graph.nodes.length, 2);
  assert.equal(graph.unusedCount, 1);
  assert.equal(graph.missingCount, 1);
  assert.ok(graph.edges.some((e) => e.referenceKind === 'Mesh' && e.status === 'Resolved'));
  assert.ok(graph.edges.some((e) => e.referenceKind === 'Audio' && e.status === 'Missing'));
});

test('CollisionLayerMatrix synchronizes symmetric layer masks onto scene entities', () => {
  assert.ok(PHYSICS_LAYER_NAMES.length >= 8);
  const matrix = new CollisionLayerMatrix();
  assert.equal(matrix.canCollide(1, 2), true);
  matrix.setLayerCollision(1, 2, false);
  assert.equal(matrix.canCollide(1, 2), false);
  assert.equal(matrix.canCollide(2, 1), false);

  const scene = createDefaultScene();
  const { scene: withBox, createdId } = createEntityInScene(scene, { name: 'ColliderBox', preset: 'Cube' });
  const colDefaults = createDefaultComponent('collider').collider!;
  const rbDefaults = createDefaultComponent('rigidbody').rigidbody!;
  const layeredScene = {
    ...withBox,
    entities: withBox.entities.map((e) =>
      e.id === createdId
        ? {
            ...e,
            collider: { ...colDefaults, layer: 1 },
            rigidbody: rbDefaults,
          }
        : e,
    ),
  };

  const applied = matrix.applyToScene(layeredScene);
  const updatedEntity = applied.entities.find((e) => e.id === createdId);
  assert.equal(updatedEntity?.collider?.collisionMask, matrix.getMaskForLayer(1));

  const stats = getPhysicsSceneStats(applied);
  assert.equal(stats.rigidbodyCount, 1);
  assert.equal(stats.colliderCount, 1);
});

test('OrvexAudioRuntime bus configuration and raycast audio occlusion detect obstacles', () => {
  assert.deepEqual([...AUDIO_MIXER_GROUPS], ['Master', 'BGM', 'SFX', 'UI', 'Music', 'Voice', 'Ambient']);
  const runtime = new OrvexAudioRuntime();
  runtime.setBusConfig('Music', { volume: 0.4, muted: true });
  const configs = runtime.getBusConfigs();
  const musicBus = configs.find((b) => b.group === 'Music');
  assert.equal(musicBus?.volume, 0.4);
  assert.equal(musicBus?.muted, true);

  const telemetry = runtime.getAudioTelemetry();
  assert.equal(telemetry.activeVoices, 0);
  const masterBus = telemetry.buses.find((b) => b.group === 'Master');
  assert.equal(masterBus?.volume, 0.9);

  const scene = createDefaultScene();
  const { scene: withWall, createdId } = createEntityInScene(scene, { name: 'Wall', preset: 'Cube' });
  const colDefaults = createDefaultComponent('collider').collider!;
  const sceneWithWall = {
    ...withWall,
    entities: withWall.entities.map((e) =>
      e.id === createdId
        ? {
            ...e,
            transform: {
              position: [0, 0, 5] as [number, number, number],
              rotation: [0, 0, 0] as [number, number, number],
              scale: [4, 4, 1] as [number, number, number],
            },
            collider: colDefaults,
          }
        : e,
    ),
  };

  const occluded = evaluateAudioOcclusion([0, 0, 0], [0, 0, 10], sceneWithWall.entities, 'ignored-src');
  assert.equal(occluded, true);
  const clear = evaluateAudioOcclusion([0, 0, 0], [0, 0, 2], sceneWithWall.entities, 'ignored-src');
  assert.equal(clear, false);
});

test('CSharpRuntime supports hotReloadScript field preservation and SceneManager.LoadScene queuing', () => {
  const runtime = new CSharpRuntime();
  const initialCode = `
using ORVEX;
public class LevelMover : OrvexBehaviour {
  [SerializeField] public float speed = 5f;
  public float score = 10f;
  public void OnStart() {
    SceneManager.LoadScene("Stage2.orvexscene");
  }
}
`;
  const compile1 = runtime.compileScriptSource('LevelMover.cs', initialCode);
  assert.equal(compile1.success, true);

  const scene = createDefaultScene();
  const { scene: withScriptEnt, createdId } = createEntityInScene(scene, { name: 'Player', preset: 'Empty' });
  const scriptDefaults = createDefaultComponent('script').script!;
  const entWithScript = {
    ...withScriptEnt,
    entities: withScriptEnt.entities.map((e) =>
      e.id === createdId
        ? {
            ...e,
            script: {
              ...scriptDefaults,
              enabled: true,
              className: 'LevelMover',
              assetPath: 'Assets/Scripts/LevelMover.cs',
              enabledMethods: ['OnStart'],
            },
          }
        : e,
    ),
  };

  const dummyInput = {
    w: false,
    a: false,
    s: false,
    d: false,
    space: false,
    shift: false,
  };

  runtime.stepUpdate(entWithScript, dummyInput, null as never, 0.016, 0.016);
  const requests = runtime.drainSceneLoadRequests();
  assert.deepEqual(requests, ['Stage2.orvexscene']);
  assert.deepEqual(runtime.drainSceneLoadRequests(), []);

  const updatedCode = `
using ORVEX;
public class LevelMover : OrvexBehaviour {
  [SerializeField] public float speed = 5f;
  public float score = 10f;
  public float jumpPower = 12f;
  public void OnStart() {}
}
`;
  const reloadRes = runtime.hotReloadScript('LevelMover.cs', updatedCode);
  assert.equal(reloadRes.success, true);
  const summary = runtime.getRuntimeSummary();
  assert.equal(summary.hotReloadGeneration, 1);
  assert.ok(summary.compiledClassCount >= 1);
});
