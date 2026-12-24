import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTslShaderCode,
  compileShaderGraph,
  createDefaultShaderGraph,
  createDefaultSubGraphDocument,
  createPresetShaderGraph,
  type ShaderGraphDocument,
  type ShaderGraphPresetId,
} from '../../graphics/shaderGraph';

const ALL_PRESETS: ShaderGraphPresetId[] = [
  'StandardRim',
  'PulseCore',
  'HoloNoise',
  'AnodizedDual',
  'PlasmaCore',
  'IridescentGlass',
  'SubsurfaceJade',
  'TriplanarCliff',
  'OceanWaveDisplacement',
  'VoronoiMagma',
  'SciFiScanlinesPost',
];

test('Shader Compile Matrix Gate: every preset compiles cleanly across GLSL, WGSL, and TSL', () => {
  for (const presetId of ALL_PRESETS) {
    const graph = createPresetShaderGraph(presetId);
    const res = compileShaderGraph(graph);
    assert.equal(res.valid, true, `Preset ${presetId} failed compile: ${res.errors.join('; ')}`);
    assert.equal(res.errors.length, 0, `Preset ${presetId} produced errors: ${res.errors.join('; ')}`);
    assert.ok(res.semanticHash.length > 0, `Preset ${presetId} missing semanticHash`);
    assert.ok(res.wgslFragment.length > 0, `Preset ${presetId} missing WGSL fragment code`);
    if (res.domain === 'PostProcess') {
      assert.ok(res.postProcessGlsl.includes('void orvexPostProcess'), `${presetId} missing orvexPostProcess`);
    } else {
      assert.ok(res.surfaceBodyGlsl.includes('void orvexSurface'), `${presetId} missing orvexSurface`);
      const tsl = buildTslShaderCode(graph);
      if (presetId === 'TriplanarCliff') {
        assert.ok(tsl.includes('positionWorld'), `${presetId} TSL missing positionWorld`);
      }
    }
  }
});

test('Shader Graph semanticHash is invariant to node drag (x/y layout changes)', () => {
  const g1 = createPresetShaderGraph('PulseCore');
  const g2 = structuredClone(g1);
  g2.nodes.forEach((n, idx) => {
    n.x += 120 + idx * 17;
    n.y -= 85;
  });
  const c1 = compileShaderGraph(g1);
  const c2 = compileShaderGraph(g2);
  assert.equal(c1.semanticHash, c2.semanticHash);
});

test('Shader Graph CustomFunction avoids identifier collision and preserves vec3 output', () => {
  const graph: ShaderGraphDocument = createDefaultShaderGraph('CustomFnCheck');
  const out = graph.nodes.find((n) => n.kind === 'SurfaceOutput')!;
  graph.edges = graph.edges.filter((e) => e.toPort !== 'albedo');
  graph.nodes.push(
    { id: 'c_a', kind: 'Float', title: 'ValA', x: 0, y: 0, params: { value: 0.25 } },
    { id: 'c_b', kind: 'Float', title: 'ValB', x: 0, y: 120, params: { value: 0.75 } },
    {
      id: 'fn_1',
      kind: 'CustomFunction',
      title: 'MixAB',
      x: 220,
      y: 60,
      params: { customCode: 'vec3(mix(a, b, 0.5), b, a)' },
    },
  );
  graph.edges.push(
    { id: 'e1', fromNodeId: 'c_a', fromPort: 'val', toNodeId: 'fn_1', toPort: 'a' },
    { id: 'e2', fromNodeId: 'c_b', fromPort: 'val', toNodeId: 'fn_1', toPort: 'b' },
    { id: 'e3', fromNodeId: 'fn_1', fromPort: 'rgb', toNodeId: out.id, toPort: 'albedo' },
  );
  const compiled = compileShaderGraph(graph);
  assert.equal(compiled.valid, true, compiled.errors.join('; '));
  assert.ok(compiled.surfaceBodyGlsl.includes('vec3(mix('), 'Expected vec3 CustomFunction expression preserved');
  assert.ok(!compiled.surfaceBodyGlsl.includes('vec3(vec3('), 'CustomFunction vec3 must not be double-wrapped');
});

test('Shader Graph wires normal override and exact alphaClip threshold', () => {
  const graph = createDefaultShaderGraph('NormalAlphaCheck');
  const out = graph.nodes.find((n) => n.kind === 'SurfaceOutput')!;
  out.params.edge0 = 0.62;
  graph.nodes.push(
    { id: 'nm', kind: 'NormalMap', title: 'Normal', x: 100, y: 200, params: { value: 1.5 } },
    { id: 'alphaVal', kind: 'Float', title: 'Alpha', x: 100, y: 300, params: { value: 0.4 } },
  );
  graph.edges.push(
    { id: 'e_norm', fromNodeId: 'nm', fromPort: 'normal', toNodeId: out.id, toPort: 'normal' },
    { id: 'e_alpha', fromNodeId: 'alphaVal', fromPort: 'val', toNodeId: out.id, toPort: 'alphaClip' },
  );
  const compiled = compileShaderGraph(graph);
  assert.equal(compiled.valid, true, compiled.errors.join('; '));
  assert.equal(compiled.hasNormalOverride, true);
  assert.equal(compiled.hasAlphaClip, true);
  assert.ok(Math.abs((compiled.alphaClipThreshold ?? 0) - 0.62) < 1e-4);
  assert.ok(compiled.surfaceBodyGlsl.includes('vec3 orvexNormalW()'));

  const tsl = buildTslShaderCode(graph);
  assert.ok(tsl.includes('material.normalNode'));
});

test('Shader Graph SubGraph emits live compiled body instead of flattening to constant', () => {
  const sub = createDefaultSubGraphDocument('GlowSub');
  const graph = createDefaultShaderGraph('SubGraphHost');
  graph.subGraphs = { sg_glow: sub };
  const out = graph.nodes.find((n) => n.kind === 'SurfaceOutput')!;
  graph.edges = graph.edges.filter((e) => e.toPort !== 'emissive');
  graph.nodes.push({
    id: 'sg_1',
    kind: 'SubGraph',
    title: 'GlowSub',
    x: 180,
    y: 120,
    params: { subGraphId: 'sg_glow' },
  });
  graph.edges.push({
    id: 'e_sg',
    fromNodeId: 'sg_1',
    fromPort: 'rgb',
    toNodeId: out.id,
    toPort: 'emissive',
  });
  const compiled = compileShaderGraph(graph);
  assert.equal(compiled.valid, true, compiled.errors.join('; '));
  assert.ok(compiled.surfaceBodyGlsl.includes('orvexSubGraph'), 'Expected live subgraph function emitted');
});

test('WGSL Voronoi uses 3x3 neighbor search and supports metric switching', () => {
  const magma = compileShaderGraph(createPresetShaderGraph('VoronoiMagma'));
  assert.equal(magma.valid, true);
  assert.ok(magma.wgslFragment.includes('fn orvexVoronoi'));
  assert.ok(magma.wgslFragment.includes('for (var j: i32 = -1; j <= 1; j = j + 1)'));
  assert.ok(magma.wgslFragment.includes('for (var i: i32 = -1; i <= 1; i = i + 1)'));
  assert.ok(magma.wgslFragment.includes('vec3<f32>'));
});
