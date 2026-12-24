import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MATERIAL_PRESETS,
  applyMaterialPresetToMeshRenderer,
  findMaterialPreset,
} from '../../graphics/materialPresets';
import { createDefaultMeshRenderer } from '../../scene/sceneOps';

test('Material presets are photorealistic, non-glary, and apply cleanly onto MeshRendererComponent', () => {
  assert.ok(MATERIAL_PRESETS.length >= 10);

  for (const preset of MATERIAL_PRESETS) {
    assert.ok(preset.roughness >= 0.3, `${preset.id} roughness should stay >= 0.30 to avoid harsh glare`);
    assert.ok(preset.clearcoat <= 0.25, `${preset.id} clearcoat stays subtle <= 0.25`);
    assert.ok(preset.normalStrength >= 0.3 && preset.normalStrength <= 1.5);
    assert.ok(preset.textureTiling[0] >= 1 && preset.textureTiling[1] >= 1);
    assert.equal(findMaterialPreset(preset.id)?.name, preset.name);
  }

  const base = createDefaultMeshRenderer('Cube');
  const copper = applyMaterialPresetToMeshRenderer(base, 'satin-copper');
  assert.equal(copper.materialPresetId, 'satin-copper');
  assert.ok(copper.metallic > 0.8);
  assert.ok(copper.roughness >= 0.34);
  assert.equal(copper.albedoColor[3], base.albedoColor[3]);

  const cleared = applyMaterialPresetToMeshRenderer(copper, '');
  assert.equal(cleared.materialPresetId, undefined);
});
