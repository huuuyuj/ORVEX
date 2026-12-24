import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileShaderGraph,
  createDefaultShaderGraph,
  createPresetShaderGraph,
  detectShaderGraphCycle,
} from '../../graphics/shaderGraph';

test('Default Shader Graph compiles cleanly into valid GLSL fragment code and PBR material preview', () => {
  const graph = createDefaultShaderGraph('RimMat');
  const result = compileShaderGraph(graph);
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
  assert.equal(result.usesTime, false);
  assert.ok(result.glslFragment.includes('void orvexSurface'));
  assert.ok(result.surfaceBodyGlsl.includes('void orvexSurface'));
  assert.ok(result.glslFragment.includes('pow(1.0 - max(dot('));
  assert.ok(result.pbrPreview.roughness >= 0.04 && result.pbrPreview.roughness <= 1.0);
  assert.ok(result.pbrPreview.emissiveStrength > 0);
});

test('Preset Shader Graphs compile cleanly and PulseCore sets usesTime = true', () => {
  const pulse = compileShaderGraph(createPresetShaderGraph('PulseCore'));
  assert.equal(pulse.valid, true);
  assert.equal(pulse.usesTime, true);
  assert.ok(pulse.surfaceBodyGlsl.includes('uTime'));

  const holo = compileShaderGraph(createPresetShaderGraph('HoloNoise'));
  assert.equal(holo.valid, true);
  assert.ok(holo.surfaceBodyGlsl.includes('orvexHashNoise'));

  const anodized = compileShaderGraph(createPresetShaderGraph('AnodizedDual'));
  assert.equal(anodized.valid, true);
  assert.ok(anodized.pbrPreview.metallic > 0.7);
});

test('Shader Graph detects cycles and missing SurfaceOutput cleanly', () => {
  const graph = createDefaultShaderGraph('BadCycle');
  graph.nodes.push({
    id: 'n_add',
    kind: 'MathAdd',
    title: 'Add',
    x: 100,
    y: 100,
    params: { value: 1 },
  });
  graph.edges.push({
    id: 'e_loop',
    fromNodeId: 'n_add',
    fromPort: 'out',
    toNodeId: 'n_add',
    toPort: 'a',
  });
  const cycleMsg = detectShaderGraphCycle(graph);
  assert.ok(cycleMsg && cycleMsg.length > 0);
  const compiled = compileShaderGraph(graph);
  assert.equal(compiled.valid, false);
  assert.ok(compiled.errors.length >= 1);

  const noOut = createDefaultShaderGraph('NoOutput');
  noOut.nodes = noOut.nodes.filter((n) => n.kind !== 'SurfaceOutput');
  const noOutCompiled = compileShaderGraph(noOut);
  assert.equal(noOutCompiled.valid, false);
  assert.ok(noOutCompiled.errors.some((e) => e.includes('SurfaceOutput')));
});
