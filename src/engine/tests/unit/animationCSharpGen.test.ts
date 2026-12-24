import test from 'node:test';
import assert from 'node:assert/strict';
import { generateAnimationCSharpScript } from '../../animation/animationCSharpGen';
import { CSharpRuntime } from '../../scripting/csharpRuntime';
import { PhysicsWorld } from '../../physics/physicsWorld';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';

test('generateAnimationCSharpScript compiles cleanly in CSharpRuntime and drives entity transform across keyframes', () => {
  const generated = generateAnimationCSharpScript(
    'Platform Mover',
    [
      { time: 0, position: [0, 1, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      { time: 2, position: [4, 3, 0], rotation: [0, 90, 0], scale: [1.5, 1.5, 1.5] },
    ],
    { loop: true, defaultSpeed: 1 },
  );

  assert.equal(generated.className, 'Platform_Mover_AnimationTrack');
  assert.ok(generated.source.includes('Transform.SetPosition'));
  assert.ok(generated.source.includes('Transform.SetRotation'));
  assert.ok(generated.source.includes('Transform.SetScale'));

  const rt = new CSharpRuntime();
  const compile = rt.compileScriptSource(generated.filename, generated.source);
  assert.equal(compile.success, true, `Diagnostics: ${JSON.stringify(compile.diagnostics)}`);

  let scene = createDefaultScene();
  const created = createEntityInScene(scene, { name: 'Platform Mover', preset: 'Cube' });
  scene = created.scene;
  const ent = scene.entities.find((e) => e.id === created.createdId)!;
  ent.script = {
    enabled: true,
    className: generated.className,
    scriptAssetPath: generated.assetPath,
    speed: 1,
    amplitude: 1,
    phaseOffset: 0,
  };

  const physics = new PhysicsWorld();
  // Step 1.0s (halfway between t=0 and t=2 => pos=[2,2,0], rot=[0,45,0], scale=[1.25,1.25,1.25])
  rt.stepUpdate(
    scene,
    { w: false, a: false, s: false, d: false, space: false, shift: false },
    physics,
    1.0,
    1.0,
  );

  assert.ok(Math.abs(ent.transform.position[0] - 2.0) < 0.05);
  assert.ok(Math.abs(ent.transform.position[1] - 2.0) < 0.05);
  assert.ok(Math.abs(ent.transform.rotation[1] - 45.0) < 0.5);
  assert.ok(Math.abs(ent.transform.scale[0] - 1.25) < 0.05);
});
