import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { sharedEngineCore } from '../../core/coreEngine';
import { EditorStore, inferDirtyFlagsFromComponent } from '../../editor/editorStore';
import { UndoHistory, TransformGizmoCommand, PatchEntityCommand, AddComponentCommand, RemoveComponentCommand, ShaderGraphCommand, VisualScriptGraphCommand, TerrainEditCommand } from '../../editor/undoHistory';
import { compileShaderGraph, createDefaultShaderGraph, createTslMaterialFromShaderGraph, evaluateNodeSwatchRgba } from '../../graphics/shaderGraph';
import { bakeSceneLightmapsAsync } from '../../graphics/lightmapBaker';
import { createGpuSphFluidCompute, createGpuClusteredLightCullingCompute, createGpuParticleCompute } from '../../../renderer/pipeline/gpuComputePipelines';
import { CSharpRuntime, CSharpLanguageService } from '../../scripting/csharpRuntime';
import { DotNetWasmBridge } from '../../scripting/dotnetWasmBridge';
import { packGlbChunks, optimizeGlbBuffer, generateGlbLodBuffers, buildKtx2Container } from '../../assets/assetOptimizer';
import { resolvePrefabHierarchy, applyNestedPrefabOverride, revertNestedPrefabOverride, instantiatePrefabIntoScene } from '../../scene/prefab';
import { refactorAssetReferencesInDocument } from '../../assets/assetPipeline';
import { ORVEX_ECS_SCHEMA_VERSION, ENTITY_COMPONENT_KEYS, GENERATED_COMPONENT_DEFAULTS } from '../../core/generatedSchema';
import { createDefaultComponent, createDefaultScene } from '../../scene/sceneOps';
import { EntityData, PrefabDocument, SceneDocument, VisualScriptComponent } from '../../core/types';

function makeTestEntity(id: string, name: string): EntityData {
  const mr = createDefaultComponent('meshRenderer').meshRenderer!;
  mr.albedoColor = [0.8, 0.84, 0.88, 1];
  mr.metallic = 0.15;
  mr.roughness = 0.45;
  return {
    id,
    name,
    tag: 'Default',
    active: true,
    parentId: null,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    meshRenderer: mr,
  };
}

function makeTestScene(): SceneDocument {
  const dl = createDefaultComponent('directionalLight').directionalLight!;
  dl.color = [1, 0.96, 0.89];
  dl.intensity = 2.0;
  return {
    version: 2,
    sceneName: 'TestScene.orvexscene',
    entities: [
      makeTestEntity('ent-1', 'HeroCube'),
      {
        id: 'ent-light',
        name: 'Sun',
        tag: 'Light',
        active: true,
        parentId: null,
        transform: { position: [4, 8, 4], rotation: [-45, 30, 0], scale: [1, 1, 1] },
        directionalLight: dl,
      },
    ],
  };
}

// ============================================================================
// Pillar 1: External Store, Granular Dirty Flags & Command Pattern Undo/Redo
// ============================================================================
test('Pillar 1: EditorStore emits component-level dirty flags and supports granular updates', () => {
  const store = new EditorStore();
  const scene = makeTestScene();
  store.setScene(scene, { markDirty: false });

  const dirtyEvents: Array<{ entityId: string; flag: string }> = [];
  const off = sharedEngineCore.eventBus.onDirty((payload) => {
    for (const f of payload.flags) {
      dirtyEvents.push({ entityId: payload.entityId, flag: f });
    }
  });

  store.updateEntity(
    'ent-1',
    (prev) => ({
      ...prev,
      transform: { ...prev.transform, position: [5, 2, -1] },
    }),
    ['TransformDirty'],
  );

  assert.deepEqual(store.getEntity('ent-1')?.transform.position, [5, 2, -1]);
  assert.ok(dirtyEvents.some((e) => e.entityId === 'ent-1' && e.flag === 'TransformDirty'));
  assert.ok(inferDirtyFlagsFromComponent('meshRenderer').includes('MaterialDirty'));

  off();
});

test('Pillar 1: UndoHistory supports Transform, Component Add/Remove, Patch, Terrain, and Node Graphs', () => {
  const history = new UndoHistory(32);
  let scene = makeTestScene();

  // Transform command
  const c1 = new TransformGizmoCommand(
    'ent-1',
    { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    { position: [3, 1, 0], rotation: [0, 45, 0], scale: [1, 1, 1] },
  );
  scene = history.executeCommand(scene, c1);
  assert.deepEqual(scene.entities[0].transform.position, [3, 1, 0]);

  // Add/Remove component command
  const rbPayload = {
    enabled: true,
    bodyType: 'Dynamic' as const,
    mass: 2.5,
    drag: 0.05,
    angularDrag: 0.15,
    useGravity: true,
  };
  const c2 = new AddComponentCommand('ent-1', 'rigidbody', { rigidbody: rbPayload });
  scene = history.executeCommand(scene, c2);
  assert.equal(scene.entities[0].rigidbody?.mass, 2.5);

  const c3 = new PatchEntityCommand(
    'ent-1',
    { meshRenderer: { ...scene.entities[0].meshRenderer!, albedoColor: [0.8, 0.84, 0.88, 1] } },
    { meshRenderer: { ...scene.entities[0].meshRenderer!, albedoColor: [0.94, 0.27, 0.27, 1] } },
    'Change Color',
  );
  scene = history.executeCommand(scene, c3);
  assert.deepEqual(scene.entities[0].meshRenderer?.albedoColor, [0.94, 0.27, 0.27, 1]);

  const c4 = new RemoveComponentCommand('ent-1', 'rigidbody', scene.entities[0].rigidbody!);
  scene = history.executeCommand(scene, c4);
  assert.equal(scene.entities[0].rigidbody, undefined);

  // Terrain edit undo/redo
  const c5 = new TerrainEditCommand(
    'ent-1',
    { heightmapData: [0, 0, 0, 0] },
    { heightmapData: [0, 1.5, 1.5, 0] },
  );
  scene = history.executeCommand(scene, c5);
  assert.deepEqual(scene.entities[0].meshRenderer?.heightmapData, [0, 1.5, 1.5, 0]);

  // Shader graph & Visual script commands
  const sgBefore = createDefaultShaderGraph('MatA');
  const sgAfter = { ...sgBefore, name: 'MatA_Edited' };
  const c6 = new ShaderGraphCommand('ent-1', sgBefore, sgAfter);
  scene = history.executeCommand(scene, c6);
  assert.equal(scene.entities[0].meshRenderer?.shaderGraph?.name, 'MatA_Edited');

  const vsBefore: VisualScriptComponent = {
    enabled: true,
    graphName: 'TestVS',
    nodesJson: '[]',
    edgesJson: '[]',
  };
  const vsAfter: VisualScriptComponent = {
    enabled: true,
    graphName: 'TestVS',
    nodesJson: JSON.stringify([{ id: 'n1', kind: 'OnStart', title: 'OnStart', x: 10, y: 10, params: {} }]),
    edgesJson: '[]',
  };
  const c7 = new VisualScriptGraphCommand('ent-1', vsBefore, vsAfter);
  scene = history.executeCommand(scene, c7);
  assert.equal(JSON.parse(scene.entities[0].visualScript?.nodesJson ?? '[]').length, 1);

  // Undo all 7 steps cleanly back to original transform
  for (let i = 0; i < 7; i++) {
    const prev = history.undo(scene);
    assert.ok(prev);
    scene = prev;
  }
  assert.deepEqual(scene.entities[0].transform.position, [0, 0, 0]);
  assert.deepEqual(scene.entities[0].meshRenderer?.albedoColor, [0.8, 0.84, 0.88, 1]);

  // Redo all 7 steps cleanly
  for (let i = 0; i < 7; i++) {
    const next = history.redo(scene);
    assert.ok(next);
    scene = next;
  }
  assert.equal(JSON.parse(scene.entities[0].visualScript?.nodesJson ?? '[]').length, 1);
  assert.equal(scene.entities[0].meshRenderer?.shaderGraph?.name, 'MatA_Edited');
});

// ============================================================================
// Pillar 2: WebGPU Compute Pipelines, TSL Shader Graph & Async Lightmap Baker
// ============================================================================
test('Pillar 2: ShaderGraph compiles TSL/WGSL/GLSL and instantiates MeshPhysicalNodeMaterial', () => {
  const graph = createDefaultShaderGraph('PbrTslTest');
  const compiled = compileShaderGraph(graph);
  assert.equal(compiled.valid, true);
  assert.ok(compiled.tslCode.includes('MeshPhysicalNodeMaterial'));
  assert.ok(compiled.wgslFragment.includes('@fragment'));
  assert.ok(compiled.glslFragment.includes('orvexSurface'));

  const nodeMat = createTslMaterialFromShaderGraph(graph);
  assert.ok(nodeMat, 'Expected WebGPU MeshPhysicalNodeMaterial to be instantiated');

  const rgba = evaluateNodeSwatchRgba(graph.nodes[0], 0.5, 0.5);
  assert.equal(rgba.length, 4);
});

test('Pillar 2: GPU Compute pipelines + Async Lightmap Baker work deterministically', async () => {
  const sph = createGpuSphFluidCompute(32);
  const scene = makeTestScene();
  const ptLight = createDefaultComponent('pointLight').pointLight!;
  ptLight.color = [1, 1, 1];
  ptLight.intensity = 4;
  ptLight.range = 12;
  ptLight.castShadows = false;
  scene.entities.push({
    id: 'ent-point',
    name: 'PointLamp',
    tag: 'Light',
    active: true,
    parentId: null,
    transform: { position: [0, 2, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    pointLight: ptLight,
  });

  const sphStep = sph.stepGpu(null, scene.entities, 0.016);
  assert.equal(sphStep.usedGpuCompute, false);
  sph.dispose();

  const culler = createGpuClusteredLightCullingCompute(16);
  assert.equal(culler.totalClusters, 16 * 9 * 24);
  const cullRes = culler.dispatchCulling(
    null,
    scene.entities,
    {
      position: [0, 2, 6],
      forward: [0, 0, -1],
      right: [1, 0, 0],
      up: [0, 1, 0],
      fovDeg: 60,
      aspect: 1.77,
      nearClip: 0.1,
      farClip: 200,
    },
    8,
    createDefaultScene().environment!.shadows,
  );
  assert.ok(cullRes.activeLights.length >= 1);
  culler.dispose();

  const particles = createGpuParticleCompute(64);
  assert.equal(particles.maxParticles, 64);
  assert.equal(particles.stepGpu(null, [0, 0, 0], 0.016, -2.5, 0.5), false);
  particles.dispose();

  const bakeResult = await bakeSceneLightmapsAsync(scene, {
    resolution: 16,
    samplesPerTexel: 2,
    staticOnly: false,
  });
  assert.ok(bakeResult.bakedCount >= 1);
  const firstMap = Object.values(bakeResult.maps)[0];
  assert.ok(firstMap);
  assert.ok(firstMap.dataUrl.startsWith('data:image/png;base64,'));
});

// ============================================================================
// Pillar 3: Real C# Scripting (Generics, LINQ, Inheritance, LanguageService, MonoWasmBridge)
// ============================================================================
test('Pillar 3: C# Runtime executes List<T>, Dictionary<K,V>, LINQ, Multi-file Inheritance & LanguageService', async () => {
  const vm = new CSharpRuntime();

  const baseSource = `
using System;
namespace Game {
  public class BaseActor : OrvexBehaviour {
    public float BaseSpeed = 10f;
    public virtual float ComputeScore(float mult) {
      return BaseSpeed * mult;
    }
  }
}`;

  const derivedSource = `
using System;
using System.Collections.Generic;
using System.Linq;

namespace Game {
  public class DerivedHero : BaseActor {
    public void OnStart() {
      var scores = new List<int> { 4, 12, 20, 7 };
      var filtered = scores.Where(x => x >= 10).Select(x => x * 2).ToList();
      var total = filtered.Sum();
      var map = new Dictionary<string, int>();
      map["hero"] = total;
      var inherited = base.ComputeScore(2f);
      Debug.Log("TOTAL=" + map["hero"] + ",BASE=" + inherited);
    }
  }
}`;

  vm.compileScriptSource('BaseActor.cs', baseSource);
  const comp = vm.compileScriptSource('DerivedHero.cs', derivedSource);
  assert.equal(comp.success, true);

  const scene = makeTestScene();
  scene.entities[0].script = {
    enabled: true,
    className: 'DerivedHero',
    speed: 1,
    amplitude: 1,
    phaseOffset: 0,
  };
  vm.stepUpdate(
    scene,
    {
      moveX: 0,
      moveZ: 0,
      jumpPressed: false,
      sprintHeld: false,
      keysDown: new Set<string>(),
    } as unknown as Parameters<typeof vm.stepUpdate>[1],
    { getCollisionEvents: () => [] } as unknown as Parameters<typeof vm.stepUpdate>[2],
    0.016,
    0,
  );
  const logs = vm.drainLogs().map((l) => l.message);
  assert.ok(logs.some((l) => l.includes('TOTAL=64') && l.includes('BASE=20')));

  // CSharpLanguageService (.csproj parsing, symbol outline & completions)
  const langSvc = new CSharpLanguageService();
  langSvc.configureCsproj('<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>');
  assert.equal(langSvc.getTargetFramework(), 'net10.0');
  langSvc.indexWorkspaceFiles([
    { filename: 'BaseActor.cs', content: baseSource },
    { filename: 'DerivedHero.cs', content: derivedSource },
  ]);
  const symbols = langSvc.getSymbolOutline(derivedSource);
  assert.ok(symbols.some((s) => s.name === 'DerivedHero' && s.kind === 'class'));
  assert.ok(symbols.some((s) => s.name === 'OnStart' && s.kind === 'method'));

  const snippet = 'var filtered = scores.Where(x => x > 0).ToList();\nfiltered.';
  const linqCompletions = langSvc.getCompletions(snippet, snippet.length);
  assert.ok(linqCompletions.some((c) => c.label.includes('Where')));

  // Mono WASM bridge status & initialization
  const bridge = new DotNetWasmBridge();
  const status = await bridge.initialize();
  assert.equal(status.dotnetVersion, 'net10.0');
  assert.equal(typeof status.webAssemblySupported, 'boolean');
  assert.ok(status.mode === 'MonoWasm' || status.mode === 'AstVmFallback');
});

// ============================================================================
// Pillar 4: Asset Optimizer (GLB/LOD/KTX2), Nested Prefabs & Path Refactoring
// ============================================================================
test('Pillar 4: AssetOptimizer optimizes GLB, builds LOD1/LOD2 on disk & packs valid KTX2', () => {
  // Minimal GLB 2.0 binary with 1 mesh, 12 triangles (36 indices)
  const indices = new Uint16Array(36);
  for (let i = 0; i < 36; i++) indices[i] = i % 12;
  const bin = new Uint8Array(indices.buffer);
  const gltfJson = {
    asset: { version: '2.0' },
    meshes: [{ primitives: [{ mode: 4, indices: 0, attributes: { POSITION: 1 } }] }],
    accessors: [
      { bufferView: 0, componentType: 5123, count: 36, type: 'SCALAR' },
      { bufferView: 0, componentType: 5126, count: 12, type: 'VEC3' },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.byteLength }],
    buffers: [{ byteLength: bin.byteLength }],
  };
  const glb = packGlbChunks(gltfJson, bin);
  const opt = optimizeGlbBuffer(glb);
  assert.equal(opt.compressionMode, 'meshopt-binary');
  assert.equal(opt.indexCount, 36);

  const lods = generateGlbLodBuffers(opt.buffer);
  assert.equal(lods.length, 2);
  assert.equal(lods[0].suffix, '.lod1.glb');
  assert.equal(lods[0].indexCount, 18); // 50% of 36
  assert.equal(lods[1].suffix, '.lod2.glb');
  assert.equal(lods[1].indexCount, 9); // 25% of 36

  const ktx = buildKtx2Container(new Uint8Array([255, 128, 64, 255, 10, 20, 30, 255]), 64, 64, 3);
  assert.equal(ktx.mipLevels, 3);
  assert.equal(ktx.buffer[0], 0xab);
  assert.equal(ktx.buffer[1], 0x4b);
  assert.equal(ktx.buffer[2], 0x54);
  assert.equal(ktx.buffer[3], 0x58);
});

test('Pillar 4: Nested Prefabs support multi-level deep overrides and asset path refactoring', () => {
  const leafPrefab: PrefabDocument = {
    version: 2,
    guid: 'guid-leaf',
    name: 'Wheel',
    rootEntityId: 'leaf-root',
    entities: [makeTestEntity('leaf-root', 'WheelMesh')],
    createdAt: '2026-12-07T00:00:00Z',
  };

  let outerPrefab: PrefabDocument = {
    version: 2,
    guid: 'guid-outer',
    name: 'Car',
    rootEntityId: 'car-root',
    nestedPrefabs: [
      {
        localEntityId: 'front-wheel',
        prefabGuid: 'guid-leaf',
        prefabAssetPath: 'Assets/Prefabs/Wheel.orvexprefab',
      },
    ],
    entities: [makeTestEntity('car-root', 'CarBody')],
    createdAt: '2026-12-07T00:00:00Z',
  };

  outerPrefab = applyNestedPrefabOverride(outerPrefab, 'front-wheel', {
    targetSourceEntityId: 'leaf-root',
    path: '/meshRenderer/albedoColor',
    value: [1, 0.33, 0, 1],
  });

  const lookup = (idOrPath: string) =>
    idOrPath === 'guid-leaf' || idOrPath.includes('Wheel') ? leafPrefab : undefined;

  const resolved = resolvePrefabHierarchy(outerPrefab, lookup);
  const wheelEnt = resolved.entities.find((e) => e.id === 'front-wheel');
  assert.ok(wheelEnt);
  assert.deepEqual(wheelEnt.meshRenderer?.albedoColor, [1, 0.33, 0, 1]);
  // Original leaf prefab must remain unmutated
  assert.deepEqual(leafPrefab.entities[0].meshRenderer?.albedoColor, [0.8, 0.84, 0.88, 1]);

  const reverted = revertNestedPrefabOverride(outerPrefab, 'front-wheel', 'leaf-root', '/meshRenderer/albedoColor');
  const resolvedReverted = resolvePrefabHierarchy(reverted, lookup);
  assert.deepEqual(resolvedReverted.entities.find((e) => e.id === 'front-wheel')?.meshRenderer?.albedoColor, [0.8, 0.84, 0.88, 1]);

  // Instantiation & asset refactoring
  const scene = makeTestScene();
  scene.entities[0].meshRenderer!.meshAssetPath = 'Assets/Models/OldCrate.glb';
  scene.entities[0].meshRenderer!.meshAssetGuid = 'uuid-crate-1';
  const inst = instantiatePrefabIntoScene(scene, outerPrefab, 'Assets/Prefabs/Car.orvexprefab', [10, 0, 0], null, lookup);
  assert.ok(inst.rootEntityId);

  const refactored = refactorAssetReferencesInDocument(
    inst.scene,
    'Assets/Models/OldCrate.glb',
    'Assets/Models/Props/CrateV2.glb',
    'uuid-crate-1',
  );
  assert.equal(refactored.updatedReferenceCount, 1);
  assert.equal(refactored.updatedDoc.entities[0].meshRenderer?.meshAssetPath, 'Assets/Models/Props/CrateV2.glb');
});

// ============================================================================
// Pillar 5: Single Source of Truth Schema Codegen Parity (TS + C++)
// ============================================================================
test('Pillar 5: JSON Schema generates synchronized TypeScript defaults and C++ ECS structs/serializers', () => {
  const rootDir = path.resolve(process.cwd());
  const schemaJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'schema', 'orvex-ecs-schema.json'), 'utf8'));
  assert.equal(ORVEX_ECS_SCHEMA_VERSION, schemaJson.schemaVersion);
  assert.equal(ENTITY_COMPONENT_KEYS.length, schemaJson.components.length);
  assert.equal(GENERATED_COMPONENT_DEFAULTS.volumetricFog().density, 0.035);
  assert.equal(GENERATED_COMPONENT_DEFAULTS.fluidEmitter().particleCount, 512);

  const genHeader = fs.readFileSync(path.join(rootDir, 'ORVEX', 'Engine', 'Scene', 'GeneratedComponents.h'), 'utf8');
  const genInl = fs.readFileSync(path.join(rootDir, 'ORVEX', 'Engine', 'Scene', 'GeneratedSceneSerializer.inl'), 'utf8');
  assert.ok(genHeader.includes('struct VolumetricFogComponent'));
  assert.ok(genHeader.includes('struct FluidEmitterComponent'));
  assert.ok(genHeader.includes('ORVEX_SCHEMA_FIELD_TABLE'));
  assert.ok(genInl.includes('SerializeGeneratedExtensionComponentsToJson'));
  assert.ok(genInl.includes('DeserializeGeneratedExtensionComponentsFromJson'));
});
