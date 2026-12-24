import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  createDefaultWaterSettings,
  evaluateGerstnerDisplacement,
  evaluateWaterHeight,
} from '../../graphics/environment';
import { terrainHeightAt } from '../../physics/physicsWorld';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import {
  compileShaderGraph,
  createDefaultShaderGraph,
  createDefaultSubGraphDocument,
  createPresetShaderGraph,
} from '../../graphics/shaderGraph';
import {
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  applyTerrainHoleBrush,
  applyTerrainSplatBrush8,
  createInitialTerrainHeightmap,
  createInitialTerrainHoles,
  isTerrainHoleAt,
} from '../../world/terrainBrush';
import {
  HiZOcclusionBuffer,
  evaluateFrustumAndHiZCulling,
  extractFrustumPlanes,
  isSphereInFrustum,
  planInstancedBatches,
} from '../../../renderer/pipeline/instancingCulling';
import {
  DEFAULT_RENDER_PASS_ORDER,
  createStandardRenderGraph,
} from '../../../renderer/pipeline/renderGraph';
import { selectRenderBackendPlan } from '../../../renderer/backends/webgpuAdapter';

test('Phase 2: WebGPU backend selection falls back cleanly to WebGL2 when unavailable or software GL', () => {
  const gpuReady = selectRenderBackendPlan('Auto', true, false);
  assert.equal(gpuReady.selectedBackend, 'WebGPU');
  assert.equal(gpuReady.fallbackReason, null);

  const softFallback = selectRenderBackendPlan('WebGPU', true, true);
  assert.equal(softFallback.selectedBackend, 'WebGL2');
  assert.ok(softFallback.fallbackReason && softFallback.fallbackReason.includes('Software'));

  const noAdapterFallback = selectRenderBackendPlan('WebGPU', false, false);
  assert.equal(noAdapterFallback.selectedBackend, 'WebGL2');
  assert.ok(noAdapterFallback.fallbackReason);
});

test('Phase 2: Standard RenderGraph barrier validation & deterministic pass execution order', () => {
  const executed: string[] = [];
  const graph = createStandardRenderGraph({
    onShadowPass: () => executed.push('ShadowPass'),
    onForwardPlusPass: () => executed.push('ForwardPlusPass'),
    onClusteredLightPass: () => executed.push('ClusteredLightPass'),
    onSsaoSsrPass: () => executed.push('SsaoSsrPass'),
    onVolumetricFogPass: () => executed.push('VolumetricFogPass'),
    onBloomToneMapPass: () => executed.push('BloomToneMapPass'),
    onOutlineGizmoPass: () => executed.push('OutlineGizmoPass'),
  });

  const barriers = graph.validateResourceBarriers();
  assert.equal(barriers.valid, true, barriers.missingProducers.join('; '));
  assert.deepEqual(graph.getRegisteredPassIds(), [...DEFAULT_RENDER_PASS_ORDER]);

  const summary = graph.execute({
    frameIndex: 1,
    width: 1280,
    height: 720,
    isSoftwareGl: false,
    hdrEnabled: true,
    shadowsEnabled: true,
    ssaoEnabled: true,
    ssrEnabled: true,
    volumetricFogEnabled: true,
    bloomEnabled: true,
    outlineEnabled: true,
    data: {},
  });

  assert.deepEqual(executed, [...DEFAULT_RENDER_PASS_ORDER]);
  assert.equal(summary.executedOrder.length, 7);
});

test('Phase 2: Frustum culling, Hi-Z occlusion buffer & GPU Auto-Instancing batch planner', () => {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 100);
  cam.position.set(0, 2, 10);
  cam.lookAt(0, 2, 0);
  cam.updateMatrixWorld();
  const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const planes = extractFrustumPlanes(vp.elements);

  assert.equal(isSphereInFrustum(planes, 0, 2, 0, 1), true);
  assert.equal(isSphereInFrustum(planes, 0, 2, 20, 1), false); // Behind camera

  let scene = createDefaultScene('3DHDR');
  const spawnEntity = (
    name: string,
    preset: 'Cube' | 'Sphere',
    position: [number, number, number],
    scale: [number, number, number],
  ) => {
    const out = createEntityInScene(scene, { name, preset });
    scene = out.scene;
    const ent = scene.entities.find((e) => e.id === out.createdId)!;
    ent.transform.position = position;
    ent.transform.scale = scale;
    return ent;
  };

  // Large occluder wall right in front of camera at z=4
  const wall = spawnEntity('OccluderWall', 'Cube', [0, 2, 4], [8, 8, 1]);
  // Small target hidden strictly behind wall at z=-8
  const hiddenBox = spawnEntity('HiddenBox', 'Cube', [0, 2, -8], [1, 1, 1]);
  // Target behind camera
  const behindCam = spawnEntity('BehindCam', 'Cube', [0, 2, 24], [1, 1, 1]);
  // Batchable identical spheres visible in front of wall
  const s1 = spawnEntity('PropSphere1', 'Sphere', [-2, 1.5, 7], [0.5, 0.5, 0.5]);
  const s2 = spawnEntity('PropSphere2', 'Sphere', [2, 1.5, 7], [0.5, 0.5, 0.5]);

  const hiz = new HiZOcclusionBuffer(64, 36);
  const res = evaluateFrustumAndHiZCulling(scene.entities, vp.elements, [0, 2, 10], hiz);
  assert.equal(res.visibleIds.has(wall.id), true);
  assert.equal(res.visibleIds.has(s1.id), true);
  assert.equal(res.visibleIds.has(s2.id), true);
  assert.equal(res.visibleIds.has(behindCam.id), false);
  assert.equal(res.visibleIds.has(hiddenBox.id), false);
  assert.ok(res.stats.frustumCulledCount >= 1);
  assert.ok(res.stats.occlusionCulledCount >= 1);

  // Exclude selected entity and verify identical spheres still group into GPU InstancedMesh batch
  const batchRes = planInstancedBatches([s1, s2, wall], undefined, 2);
  assert.equal(batchRes.batches.length, 1);
  assert.equal(batchRes.batches[0].entityIds.length, 2);
  assert.equal(batchRes.savedDrawCalls, 1);
});

test('Phase 2: 8-layer PBR terrain splatmap, cave holes & Gerstner multi-wave water match physics/CPU eval', () => {
  const hm = createInitialTerrainHeightmap(TERRAIN_SEG_X, TERRAIN_SEG_Z);
  const splat8 = applyTerrainSplatBrush8(
    undefined,
    undefined,
    hm,
    TERRAIN_SEG_X,
    TERRAIN_SEG_Z,
    0.5,
    0.5,
    5, // Moss layer in extra buffer [4..7]
    0.15,
    1.5,
  );
  const centerIdx = (Math.floor(TERRAIN_SEG_Z / 2) * (TERRAIN_SEG_X + 1) + Math.floor(TERRAIN_SEG_X / 2)) * 4;
  assert.ok(splat8.extra[centerIdx + 1] > 0.25, 'Expected Moss weight (layer 5 -> extra[1]) to increase');
  const weightSum =
    splat8.primary[centerIdx] +
    splat8.primary[centerIdx + 1] +
    splat8.primary[centerIdx + 2] +
    splat8.primary[centerIdx + 3] +
    splat8.extra[centerIdx] +
    splat8.extra[centerIdx + 1] +
    splat8.extra[centerIdx + 2] +
    splat8.extra[centerIdx + 3];
  assert.ok(Math.abs(weightSum - 1.0) < 0.02, `Expected normalized 8-layer weights ~1.0, got ${weightSum}`);

  // Carve cave hole at center UV (0.5, 0.5) & verify physics height check ignores hole cell
  const initHoles = createInitialTerrainHoles(TERRAIN_SEG_X, TERRAIN_SEG_Z);
  const carved = applyTerrainHoleBrush(initHoles, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 'PaintHole', 0.12);
  assert.equal(isTerrainHoleAt(carved, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5), true);

  let terrainScene = createDefaultScene('3DHDR');
  terrainScene.entities = terrainScene.entities.filter((e) => e.id === 'ent-light');
  const tOut = createEntityInScene(terrainScene, { name: 'CaveTerrain', preset: 'Terrain' });
  terrainScene = tOut.scene;
  const terrainEnt = terrainScene.entities.find((e) => e.id === tOut.createdId)!;
  terrainEnt.transform.position = [0, 0, 0];
  terrainEnt.transform.scale = [20, 4, 20];
  terrainEnt.meshRenderer!.heightmapData = new Array<number>((TERRAIN_SEG_X + 1) * (TERRAIN_SEG_Z + 1)).fill(2.0);
  terrainEnt.meshRenderer!.terrainHoles = carved;
  // Center (x=0, z=0) is inside the carved hole -> ground height skips terrain (0)
  assert.equal(terrainHeightAt(0, 0, terrainScene), 0);
  // Corner outside hole still resolves sculpted height (2.0 * scaleY=4 = 8.0)
  assert.ok(terrainHeightAt(-8, -8, terrainScene) >= 7.9);

  // Fill hole restores collision height
  const filled = applyTerrainHoleBrush(carved, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 'FillHole', 0.2);
  terrainEnt.meshRenderer!.terrainHoles = filled;
  assert.ok(terrainHeightAt(0, 0, terrainScene) >= 7.9);

  // Gerstner multi-wave water produces coherent lateral + vertical displacement
  const water = createDefaultWaterSettings();
  water.enabled = true;
  water.waveAmplitude = 0.25;
  const disp = evaluateGerstnerDisplacement(water, 3.2, -1.7, 1.4);
  assert.equal(disp[1], evaluateWaterHeight(water, 3.2, -1.7, 1.4));
  assert.ok(Math.abs(disp[0]) > 0 || Math.abs(disp[2]) > 0);
});

test('Phase 2: Shader Graph compiles SubGraphs, PostProcess domain, WGSL parity, and syntax diagnostics', () => {
  // 1) SubGraph composition in Surface domain
  const rimSub = createDefaultSubGraphDocument('RimGlow');
  const doc = createDefaultShaderGraph('StandardRimShader');
  doc.subGraphs = { RimGlow: rimSub };
  doc.nodes.push({
    id: 'n_sg',
    kind: 'SubGraph',
    title: 'RimGlow Call',
    x: 420,
    y: 160,
    params: { subGraphId: 'RimGlow', blend: 0.7 },
  });
  doc.edges.push({
    id: 'e_sg_alb',
    fromNodeId: 'n_sg',
    fromPort: 'rgb',
    toNodeId: 'n_out',
    toPort: 'albedo',
  });
  // Replace previous edge feeding SurfaceOutput albedo
  doc.edges = doc.edges.filter((e) => !(e.toNodeId === 'n_out' && e.toPort === 'albedo' && e.id !== 'e_sg_alb'));

  const res = compileShaderGraph(doc);
  assert.equal(res.valid, true, res.errors.join('; '));
  assert.ok(res.glslFragment.includes('orvexSubGraphRgb_RimGlow'));
  assert.ok(res.wgslFragment.includes('fn orvexSubGraphRgb_RimGlow'));

  // 2) Recursive SubGraph cycle detection
  const cyclicSub = createDefaultSubGraphDocument('SelfLoopSub');
  cyclicSub.nodes.push({
    id: 'n_rec',
    kind: 'SubGraph',
    title: 'Self Call',
    x: 100,
    y: 220,
    params: { subGraphId: 'SelfLoopSub', blend: 0.5 },
  });
  cyclicSub.edges.push({
    id: 'e_rec',
    fromNodeId: 'n_rec',
    fromPort: 'rgb',
    toNodeId: 'sg_out',
    toPort: 'albedo',
  });
  const cyclicDoc = createDefaultShaderGraph('StandardRimShader');
  cyclicDoc.subGraphs = { SelfLoopSub: cyclicSub };
  cyclicDoc.nodes.push({
    id: 'n_top_sg',
    kind: 'SubGraph',
    title: 'Cycle Entry',
    x: 320,
    y: 120,
    params: { subGraphId: 'SelfLoopSub', blend: 0.5 },
  });
  cyclicDoc.edges = cyclicDoc.edges.filter((e) => !(e.toNodeId === 'n_out' && e.toPort === 'albedo'));
  cyclicDoc.edges.push({
    id: 'e_top_sg',
    fromNodeId: 'n_top_sg',
    fromPort: 'rgb',
    toNodeId: 'n_out',
    toPort: 'albedo',
  });
  const cyclicRes = compileShaderGraph(cyclicDoc);
  assert.equal(cyclicRes.valid, false);
  assert.ok(cyclicRes.errors.some((e) => e.toLowerCase().includes('recursive subgraph cycle')));

  // 3) PostProcess shader domain
  const ppDoc = createPresetShaderGraph('SciFiScanlinesPost');
  const ppRes = compileShaderGraph(ppDoc);
  assert.equal(ppRes.valid, true, ppRes.errors.join('; '));
  assert.equal(ppRes.domain, 'PostProcess');
  assert.ok(ppRes.postProcessGlsl.includes('void orvexPostProcess'));
  assert.ok(ppRes.wgslFragment.includes('@fragment'));

  // 4) CustomFunction syntax diagnostic includes nodeId & line number
  const badDoc = createDefaultShaderGraph('StandardRimShader');
  badDoc.nodes.push({
    id: 'n_bad_code',
    kind: 'CustomFunction',
    title: 'Broken Expr',
    x: 220,
    y: 260,
    params: { customCode: 'sin(a * 2.0; return 1.0' },
  });
  const badRes = compileShaderGraph(badDoc);
  assert.equal(badRes.valid, false);
  assert.ok(
    badRes.diagnostics.some(
      (d) => d.nodeId === 'n_bad_code' && typeof d.line === 'number' && d.line > 0,
    ),
  );
});
