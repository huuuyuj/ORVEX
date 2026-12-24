import test from 'node:test';
import assert from 'node:assert/strict';
import { CSharpRuntime } from '../../scripting/csharpRuntime';
import { analyzeProjectHealth, applyHealthFix } from '../../editor/projectHealth';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';

test('analyzeProjectHealth detects invalid camera clips, missing scripts, PBR out-of-range, and applies deterministic fixes', () => {
  let scene = createDefaultScene();
  const res = createEntityInScene(scene, { name: 'BrokenCam', preset: 'Camera' });
  scene = res.scene;
  const camEnt = scene.entities.find((e) => e.id === res.createdId)!;
  camEnt.camera!.nearClip = 12;
  camEnt.camera!.farClip = 4;

  const cubeRes = createEntityInScene(scene, { name: 'BadMatCube', preset: 'Cube' });
  scene = cubeRes.scene;
  const cubeEnt = scene.entities.find((e) => e.id === cubeRes.createdId)!;
  cubeEnt.meshRenderer!.roughness = 1.8;
  cubeEnt.script = {
    enabled: true,
    className: 'NonExistentBehaviour',
    speed: 1,
    amplitude: 1,
    phaseOffset: 0,
  };

  const report = analyzeProjectHealth(scene, [], [], new CSharpRuntime());
  assert.ok(report.issues.some((i) => i.id.startsWith('cam-clip-')));
  assert.ok(report.issues.some((i) => i.id.startsWith('pbr-bounds-')));
  assert.ok(report.issues.some((i) => i.id.startsWith('missing-script-')));
  assert.ok(report.score < 100);

  let fixedScene = scene;
  for (const issue of report.issues.filter((i) => i.fixable)) {
    fixedScene = applyHealthFix(fixedScene, issue);
  }
  const fixedCam = fixedScene.entities.find((e) => e.id === camEnt.id)!;
  const fixedCube = fixedScene.entities.find((e) => e.id === cubeEnt.id)!;
  assert.ok(fixedCam.camera!.farClip > fixedCam.camera!.nearClip);
  assert.ok(fixedCube.meshRenderer!.roughness <= 1);
});
