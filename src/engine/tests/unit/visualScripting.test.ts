import test from 'node:test';
import assert from 'node:assert/strict';
import { CSharpRuntime } from '../../scripting/csharpRuntime';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import { compileVisualScriptToCSharp, createPresetVisualScript } from '../../scripting/visualScripting';

test('Visual Scripting presets compile to valid C# OrvexBehaviour scripts that execute in CSharpRuntime', () => {
  const presets = ['SpinTurret', 'HoverBeacon', 'PulseLight'] as const;
  const runtime = new CSharpRuntime();

  for (const preset of presets) {
    const doc = createPresetVisualScript(preset);
    const compiled = compileVisualScriptToCSharp(doc, `${preset}Behaviour`);
    assert.equal(compiled.valid, true, `${preset} should compile cleanly`);
    assert.ok(compiled.csharpCode.includes(': OrvexBehaviour'));
    assert.ok(compiled.csharpCode.includes('public override void OnUpdate(float dt)'));

    const res = runtime.compileScriptSource(compiled.filename, compiled.csharpCode);
    assert.equal(res.success, true, `CSharpRuntime should compile ${compiled.filename}`);
  }
});

test('SpinTurret generated C# rotates target entity during runtime Update ticks', () => {
  const runtime = new CSharpRuntime();
  const doc = createPresetVisualScript('SpinTurret');
  const compiled = compileVisualScriptToCSharp(doc, 'SpinTurretBehaviour');
  runtime.compileScriptSource(compiled.filename, compiled.csharpCode);

  let scene = createDefaultScene();
  const res = createEntityInScene(scene, { name: 'TurretCube', preset: 'Cube' });
  scene = res.scene;
  const ent = scene.entities.find((e) => e.id === res.createdId)!;
  const initialYaw = ent.transform.rotation[1];
  ent.script = {
    enabled: true,
    className: compiled.className,
    scriptAssetPath: `Assets/Scripts/${compiled.filename}`,
    speed: 1,
    amplitude: 1,
    phaseOffset: 0,
  };

  runtime.stepUpdate(
    scene,
    { w: false, a: false, s: false, d: false, space: false, shift: false },
    { raycast: () => null } as never,
    0.5,
    0.5,
  );

  assert.ok(
    Math.abs(ent.transform.rotation[1] - initialYaw) > 10,
    'Turret rotation Y should advance after Update tick',
  );
});
