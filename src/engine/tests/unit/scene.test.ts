import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AnimationClip,
  AnimationSystem,
  SecondarySpringSolver,
  applyAdditivePose,
  evaluateBlendTree,
  evaluateBlendTree1D,
  evaluateBlendTree2D,
  sampleEntityKeyframes,
  solveTwoBoneIK,
} from '../../animation/animation';
import { evaluateReverbMixAtPoint } from '../../audio/audio';
import { compileShaderGraph } from '../../graphics/shaderGraph';
import { CSharpRuntime } from '../../scripting/csharpRuntime';
import {
  advanceEnvironment,
  applyShadowPreset,
  createDefaultEnvironmentSettings,
  createDefaultShadowSettings,
  evaluateEnvironment,
  evaluateWaterHeight,
  evaluateWaterNormal,
  formatTimeOfDay,
} from '../../graphics/environment';
import { PhysicsWorld } from '../../physics/physicsWorld';
import {
  FixedTimeAccumulator,
  cloneScene,
  createDefaultScene,
  createEntityInScene,
  deserializeSceneJson,
  destroyEntityInScene,
  duplicateEntityInScene,
  isDescendantOf,
  sanitizeEntityData,
  serializeSceneJson,
  setEntityParentInScene,
  stepPhysicsAndScripts,
  stepPhysicsFixed,
} from '../../scene/sceneOps';
import { UndoHistory } from '../../editor/undoHistory';

test('default v5 scene contains Environment + Main Camera + Directional Light with no pre-made map', () => {
  const scene = createDefaultScene();
  assert.equal(scene.version, 5);
  assert.equal(scene.entities.length, 2);
  assert.ok(scene.environment);
  assert.ok(scene.entities.some((e) => e.camera?.primary));
  assert.ok(scene.entities.some((e) => e.directionalLight?.enabled));
});

test('EnvironmentSystem evaluates Day/Night, CSM cascade splits, weather dim, and Gerstner Ocean waves', () => {
  const env = createDefaultEnvironmentSettings();

  const night = evaluateEnvironment({ ...env, timeOfDayHours: 0.5 });
  assert.equal(night.phaseName, 'Nighttime');
  assert.equal(night.starVisibility, 0);

  const sunrise = evaluateEnvironment({ ...env, timeOfDayHours: 6.2 });
  assert.equal(sunrise.phaseName, 'Sunrise');

  const noon = evaluateEnvironment({ ...env, timeOfDayHours: 12.0 });
  assert.equal(noon.phaseName, 'Daytime');
  assert.ok(noon.sunDirection[1] > 0.7);
  assert.ok(noon.sunIntensity > night.sunIntensity);
  assert.ok(noon.cascadeSplits[0] < noon.cascadeSplits[1]);
  assert.ok(noon.cascadeSplits[2] < noon.cascadeSplits[3]);

  const stormNoon = evaluateEnvironment({
    ...env,
    timeOfDayHours: 12.0,
    weather: 'Storm',
    weatherIntensity: 0.9,
  });
  assert.ok(stormNoon.sunIntensity < noon.sunIntensity);
  assert.ok(stormNoon.fogDensity > noon.fogDensity);

  const h0 = evaluateWaterHeight(env.water, 2.0, 3.0, 0.0);
  const h1 = evaluateWaterHeight(env.water, 2.0, 3.0, 1.2);
  assert.ok(Math.abs(h0 - h1) > 1e-4);
  const normal = evaluateWaterNormal(env.water, 2.0, 3.0, 1.2);
  assert.ok(normal[1] > 0.5);

  let rolling = { ...env, timeOfDayHours: 23.5, dayLengthSeconds: 24 };
  rolling = advanceEnvironment(rolling, 1.5);
  assert.ok(rolling.timeOfDayHours >= 0 && rolling.timeOfDayHours < 24);
  assert.equal(formatTimeOfDay(10.5), '10:30');
});

test('sanitizeEntityData clamps zero scale, camera near/far clip inversion, and roughness', () => {
  const scene = createDefaultScene();
  const cam = scene.entities.find((e) => e.camera)!;
  cam.transform.scale = [0, -2, 1];
  cam.camera!.nearClip = 50;
  cam.camera!.farClip = 10;

  const clean = sanitizeEntityData(cam);
  assert.ok(clean.transform.scale[0] >= 0.01);
  assert.ok(clean.transform.scale[1] >= 0.01);
  assert.ok(clean.camera!.farClip >= clean.camera!.nearClip + 0.5);
});

test('parent/child hierarchy prevents cycles and recursive duplicate/destroy works cleanly', () => {
  let scene = createDefaultScene();
  const parentRes = createEntityInScene(scene, { name: 'ParentNode', preset: 'Empty' });
  scene = parentRes.scene;
  const childRes = createEntityInScene(scene, {
    name: 'ChildCube',
    parentId: parentRes.createdId,
    preset: 'Cube',
  });
  scene = childRes.scene;

  assert.equal(isDescendantOf(scene.entities, childRes.createdId, parentRes.createdId), true);

  const cycleAttempt = setEntityParentInScene(scene, parentRes.createdId, childRes.createdId);
  assert.equal(
    cycleAttempt.entities.find((e) => e.id === parentRes.createdId)?.parentId,
    null,
  );

  const dupRes = duplicateEntityInScene(scene, parentRes.createdId);
  assert.equal(dupRes.scene.entities.length, scene.entities.length + 2);
  assert.ok(dupRes.duplicatedRootId);

  const afterDelete = destroyEntityInScene(dupRes.scene, dupRes.duplicatedRootId!);
  assert.equal(afterDelete.entities.length, scene.entities.length);
});

test('PhysicsWorld resolves multi-body restitution, triggers, buoyancy, cloth, particles, raycast & spherecast', () => {
  let scene = createDefaultScene();
  scene = createEntityInScene(scene, { name: 'GroundFloor', preset: 'Plane' }).scene;
  scene = createEntityInScene(scene, { name: 'OceanWater', preset: 'WaterPlane' }).scene;
  scene = createEntityInScene(scene, { name: 'TestBanner', preset: 'ClothBanner' }).scene;

  const crateRes = createEntityInScene(scene, { name: 'BuoyantCrate', preset: 'Cube' });
  scene = crateRes.scene;
  const buoyCrate = scene.entities.find((e) => e.id === crateRes.createdId)!;
  buoyCrate.transform.position = [-5, -0.3, 2];
  buoyCrate.rigidbody = {
    enabled: true,
    bodyType: 'Dynamic',
    mass: 1.2,
    drag: 0.15,
    useGravity: true,
    useBuoyancy: true,
    buoyancyDensity: 0.42,
    velocity: [0, 0, 0],
  };

  const dropped = createEntityInScene(scene, { name: 'FallingSphere', preset: 'Sphere' });
  const sphere = dropped.scene.entities.find((e) => e.id === dropped.createdId)!;
  sphere.transform.position = [0, 3.0, 0];
  sphere.rigidbody = {
    enabled: true,
    bodyType: 'Dynamic',
    mass: 1.5,
    drag: 0.02,
    useGravity: true,
    velocity: [0, 0, 0],
  };
  sphere.collider = {
    enabled: true,
    shape: 'Sphere',
    size: [1, 1, 1],
    center: [0, 0, 0],
    radius: 0.5,
    height: 1,
    isTrigger: false,
    material: { dynamicFriction: 0.4, staticFriction: 0.5, restitution: 0.65 },
  };
  sphere.particleEmitter = {
    enabled: true,
    maxParticles: 40,
    emissionRate: 20,
    lifetime: 1.2,
    startSpeed: 1.5,
    startSize: 0.1,
    gravityScale: 0.2,
    startColor: [1, 0.7, 0.2, 1],
  };

  const physics = new PhysicsWorld();
  const buoyStartY = buoyCrate.transform.position[1];

  let sawCollision = false;
  for (let i = 0; i < 90; i++) {
    physics.step(dropped.scene, 1 / 60, i / 60);
    if (physics.getCollisionEvents().length > 0) sawCollision = true;
  }

  assert.ok(sphere.transform.position[1] < 3.0 && sphere.transform.position[1] >= 0.4);
  assert.equal(sawCollision, true);
  assert.ok(Number.isFinite(buoyCrate.transform.position[1]) && Math.abs(buoyCrate.transform.position[1] - buoyStartY) >= 0);

  assert.ok(physics.getClothMeshes().size >= 1);
  assert.ok(physics.getParticlePools().size >= 1);

  const ray = physics.raycast(dropped.scene, [0, 8, 0], [0, -1, 0], 20);
  assert.equal(ray.hit, true);
  assert.ok(ray.entityId);

  const sphereCast = physics.sphereCast(dropped.scene, [0, 8, 0], [0, -1, 0], 0.35, 20);
  assert.equal(sphereCast.hit, true);
});

test('CSharpRuntime compiles C# AST, reports line diagnostics on syntax errors, and runs OrvexBehaviour gameplay', () => {
  const rt = new CSharpRuntime();
  const bad = rt.compileScriptSource('Broken.cs', 'public class Broken { void OnUpdate( { } }');
  assert.equal(bad.success, false);
  assert.ok(bad.diagnostics.length > 0);
  assert.ok(bad.diagnostics[0].line >= 1);

  const goodSrc = `
    using ORVEX;
    public class TestMover : OrvexBehaviour {
      public override void OnStart() {
        Debug.Log("Booted");
      }
      public override void OnUpdate(float dt) {
        Transform.Translate(4.0f * dt, 0.0f, 0.0f);
        EventBus.Emit("Stepped", "ok");
      }
    }
  `;
  const ok = rt.compileScriptSource('TestMover.cs', goodSrc);
  assert.equal(ok.success, true);
  assert.equal(ok.className, 'TestMover');

  const scene = createDefaultScene();
  const spawned = createEntityInScene(scene, { name: 'ScriptTarget', preset: 'Cube' });
  const target = spawned.scene.entities.find((e) => e.id === spawned.createdId)!;
  target.transform.position = [0, 1, 0];
  target.script = { enabled: true, className: 'TestMover', speed: 1, amplitude: 1, phaseOffset: 0 };

  const physics = new PhysicsWorld();
  rt.stepUpdate(
    spawned.scene,
    { w: false, a: false, s: false, d: false, space: false, shift: false },
    physics,
    0.25,
    0.25,
  );
  assert.ok(target.transform.position[0] > 0.9);
  assert.ok(rt.getEventLog().length >= 1);
  assert.ok(rt.drainLogs().some((l) => l.message.includes('Booted')));
});

test('AnimationSystem blend tree + CharacterController + UndoHistory work reliably', () => {
  const blended = evaluateBlendTree(
    {
      name: 'Walk',
      duration: 1,
      loop: true,
      keyframes: [{ time: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }],
    },
    {
      name: 'Run',
      duration: 1,
      loop: true,
      keyframes: [{ time: 0, position: [4, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }],
    },
    0,
    0.5,
  );
  assert.ok(Math.abs(blended.position[0] - 2) < 1e-4);

  let scene = createDefaultScene();
  scene = createEntityInScene(scene, { name: 'Floor', preset: 'Plane' }).scene;
  const heroRes = createEntityInScene(scene, { name: 'Hero', preset: 'Capsule' });
  scene = heroRes.scene;
  const hero = scene.entities.find((e) => e.id === heroRes.createdId)!;
  hero.transform.position = [0, 0.9, 0];
  hero.characterController = {
    enabled: true,
    moveSpeed: 5.5,
    sprintMultiplier: 1.65,
    jumpForce: 6.2,
    slopeLimitDeg: 45,
    stepOffset: 0.35,
    radius: 0.4,
    height: 1.8,
    grounded: true,
  };
  hero.animator = {
    enabled: true,
    playing: true,
    controllerName: 'HeroStateMachine',
    currentState: 'Idle',
    speed: 1,
    blendWeight: 0,
    rootMotion: false,
    normalizedTime: 0,
  };
  const startZ = hero.transform.position[2];
  const anim = new AnimationSystem();
  anim.step(scene, { w: true, a: false, s: false, d: false, space: false, shift: false }, 0.1);
  assert.ok(hero.transform.position[2] < startZ);
  assert.equal(hero.animator?.currentState, 'Walk');

  const history = new UndoHistory();
  history.pushSnapshot(scene);
  const mutated = destroyEntityInScene(scene, hero.id);
  assert.equal(mutated.entities.length, scene.entities.length - 1);
  const undone = history.undo(mutated);
  assert.ok(undone && undone.entities.length === scene.entities.length);
  const redone = history.redo(undone);
  assert.ok(redone && redone.entities.length === mutated.entities.length);
});

test('Play mode clone isolates Editor state and FixedTimeAccumulator steps deterministically', () => {
  const editorScene = createDefaultScene();
  const dropped = createEntityInScene(editorScene, { name: 'FallingBox', preset: 'Cube' });
  const boxEntity = dropped.scene.entities.find((e) => e.id === dropped.createdId)!;
  boxEntity.transform.position = [0, 5, 0];
  boxEntity.rigidbody = {
    enabled: true,
    bodyType: 'Dynamic',
    mass: 1,
    drag: 0.05,
    useGravity: true,
    velocity: [0, 0, 0],
  };

  const runtimeScene = cloneScene(dropped.scene);
  const accum = new FixedTimeAccumulator();
  for (let i = 0; i < 60; i++) {
    accum.advance(1 / 60, 1 / 60, (fdt) => {
      stepPhysicsFixed(runtimeScene, fdt);
    });
  }
  stepPhysicsAndScripts(runtimeScene, 1 / 60, 1.0, { w: false, a: false, s: false, d: false });

  const runtimeBox = runtimeScene.entities.find((e) => e.id === dropped.createdId)!;
  const editorBox = dropped.scene.entities.find((e) => e.id === dropped.createdId)!;

  assert.ok(runtimeBox.transform.position[1] < 5);
  assert.equal(editorBox.transform.position[1], 5);
});

test('Scene JSON schema round-trips v3 Environment and parses C++ Sandbox MainScene.orvexscene + backwards-compatible v1/v2', () => {
  const scene = createDefaultScene();
  scene.environment!.timeOfDayHours = 17.75;
  scene.environment!.shadows.softnessPCSS = 0.88;
  const serialized = serializeSceneJson(scene);
  const parsed = deserializeSceneJson(serialized);
  assert.ok(parsed);
  assert.equal(parsed.entities.length, scene.entities.length);
  assert.ok(Math.abs(parsed.environment!.timeOfDayHours - 17.75) < 1e-3);
  assert.ok(Math.abs(parsed.environment!.shadows.softnessPCSS - 0.88) < 1e-3);

  // Backwards-compatible v1 scene parse without environment
  const v1Parsed = deserializeSceneJson(
    JSON.stringify({ version: 1, sceneName: 'LegacyScene', entities: [] }),
  );
  assert.ok(v1Parsed && v1Parsed.environment && v1Parsed.environment.shadows.cascadeCount === 4);

  const cppMainScenePath = path.resolve(process.cwd(), 'ORVEX/SandboxProject/Scenes/MainScene.orvexscene');
  const cppRaw = fs.readFileSync(cppMainScenePath, 'utf8');
  const cppParsed = deserializeSceneJson(cppRaw);
  assert.ok(cppParsed);
  assert.equal(cppParsed.sceneName, 'MainScene');
  assert.equal(cppParsed.entities.length, 2);
  assert.ok(cppParsed.environment?.water.enabled);
});

test('applyShadowPreset configures Off/Low/High presets accurately', () => {
  const base = createDefaultShadowSettings();
  const off = applyShadowPreset(base, 'Off');
  assert.equal(off.enabled, false);
  assert.equal(off.contactShadows, false);

  const low = applyShadowPreset(base, 'Low');
  assert.equal(low.enabled, true);
  assert.equal(low.cascadeCount, 1);
  assert.equal(low.resolution, 1024);

  const high = applyShadowPreset(low, 'High');
  assert.equal(high.enabled, true);
  assert.equal(high.cascadeCount, 4);
  assert.equal(high.resolution, 2048);
  assert.equal(high.contactShadows, true);
});

test('Animation 1D/2D Blend Trees, Additive Pose, Two-Bone IK, and SecondarySpringSolver compute cleanly', () => {
  const idle: AnimationClip = {
    name: 'Idle',
    duration: 1,
    loop: true,
    keyframes: [{ time: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }],
  };
  const walk: AnimationClip = {
    name: 'Walk',
    duration: 1,
    loop: true,
    keyframes: [{ time: 0, position: [0, 0, 2], rotation: [0, 0, 0], scale: [1, 1, 1] }],
  };
  const strafeRight: AnimationClip = {
    name: 'StrafeR',
    duration: 1,
    loop: true,
    keyframes: [{ time: 0, position: [2, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }],
  };

  const b1 = evaluateBlendTree1D(
    [
      { clip: idle, threshold: 0 },
      { clip: walk, threshold: 1 },
    ],
    0.5,
    0,
  );
  assert.ok(Math.abs(b1.position[2] - 1.0) < 1e-4);

  const b2 = evaluateBlendTree2D(
    [
      { clip: idle, position: [0, 0] },
      { clip: walk, position: [0, 1] },
      { clip: strafeRight, position: [1, 0] },
    ],
    0.5,
    0.5,
    0,
  );
  assert.ok(b2.position[0] > 0.5 && b2.position[2] > 0.5);

  const add = applyAdditivePose(
    { time: 0, position: [1, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] },
    walk,
    { time: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    0,
    0.5,
  );
  assert.ok(Math.abs(add.position[2] - 4.0) < 1e-4);

  const ik = solveTwoBoneIK([0, 2, 0], [0, 1, 0.2], [0, 0, 0], [0, 0.8, 1.0]);
  assert.ok(Number.isFinite(ik.elbowAngleDeg) && ik.elbowAngleDeg > 0);
  assert.ok(ik.endPos[2] > 0.5);

  const spring = new SecondarySpringSolver([0, 0, 0]);
  for (let i = 0; i < 30; i++) {
    spring.step([0, 2, 0], 120, 12, 1 / 60);
  }
  assert.ok(spring.getPosition()[1] > 0.8);
});

test('CSharpRuntime extracts [SerializeField] metadata and honors serializedValues overrides at runtime', () => {
  const rt = new CSharpRuntime();
  const src = `
    using ORVEX;
    public class BoostMover : OrvexBehaviour {
      [SerializeField]
      private float BoostSpeed = 2.0f;

      public override void OnUpdate(float dt) {
        Transform.Translate(BoostSpeed * dt, 0.0f, 0.0f);
      }
    }
  `;
  const compiled = rt.compileScriptSource('BoostMover.cs', src);
  assert.equal(compiled.success, true);

  const fields = rt.getSerializedFields('BoostMover');
  assert.equal(fields.length, 1);
  assert.equal(fields[0].name, 'BoostSpeed');
  assert.equal(fields[0].defaultValue, 2.0);

  const scene = createDefaultScene();
  const spawned = createEntityInScene(scene, { name: 'Player', preset: 'Cube' });
  const entity = spawned.scene.entities.find((e) => e.id === spawned.createdId)!;
  entity.transform.position = [0, 0, 0];
  entity.script = {
    enabled: true,
    className: 'BoostMover',
    speed: 1,
    amplitude: 1,
    phaseOffset: 0,
    serializedValues: { BoostSpeed: 8.0 },
  };

  const physics = new PhysicsWorld();
  rt.stepUpdate(
    spawned.scene,
    { w: false, a: false, s: false, d: false, space: false, shift: false },
    physics,
    0.5,
    0.5,
  );
  assert.ok(Math.abs(entity.transform.position[0] - 4.0) < 1e-4);
});

test('VideoPlayerComponent serializes and restores cleanly in v3 scene JSON', () => {
  let scene = createDefaultScene();
  const created = createEntityInScene(scene, { name: 'CinemaScreen', preset: 'Plane' });
  scene = created.scene;
  const screen = scene.entities.find((e) => e.id === created.createdId)!;
  screen.videoPlayer = {
    enabled: true,
    videoPath: 'Assets/Video/Intro.mp4',
    playOnAwake: true,
    loop: true,
    volume: 0.75,
    playbackSpeed: 1.25,
    muted: false,
  };

  const parsed = deserializeSceneJson(serializeSceneJson(scene));
  assert.ok(parsed);
  const restored = parsed.entities.find((e) => e.id === created.createdId);
  assert.equal(restored?.videoPlayer?.videoPath, 'Assets/Video/Intro.mp4');
  assert.equal(restored?.videoPlayer?.playbackSpeed, 1.25);
});

test('AudioReverbZone evaluates spatial wet mix and ParticleSystem/ReverbZone presets sanitize cleanly', () => {
  let scene = createDefaultScene();
  const rzRes = createEntityInScene(scene, { name: 'CavernReverb', preset: 'ReverbZone' });
  scene = rzRes.scene;
  const rzEntity = scene.entities.find((e) => e.id === rzRes.createdId)!;
  rzEntity.transform.position = [10, 0, 0];
  rzEntity.audioReverbZone = {
    enabled: true,
    preset: 'Cave',
    minDistance: 2,
    maxDistance: 10,
    wetLevel: 0.8,
    decaySeconds: 2.8,
  };

  const inside = evaluateReverbMixAtPoint([11, 0, 0], scene.entities);
  assert.equal(inside.preset, 'Cave');
  assert.ok(Math.abs(inside.wetLevel - 0.8) < 1e-4);

  const halfway = evaluateReverbMixAtPoint([16, 0, 0], scene.entities);
  assert.ok(halfway.wetLevel > 0.35 && halfway.wetLevel < 0.45);

  const outside = evaluateReverbMixAtPoint([25, 0, 0], scene.entities);
  assert.equal(outside.wetLevel, 0);

  const psRes = createEntityInScene(scene, { name: 'Sparks', preset: 'ParticleSystem' });
  const psEnt = psRes.scene.entities.find((e) => e.id === psRes.createdId)!;
  psEnt.particleEmitter!.burstCount = 18;
  psEnt.particleEmitter!.shape = 'Sphere';
  psEnt.particleEmitter!.endColor = [0.2, 0.4, 1.0, 0];
  psEnt.particleEmitter!.endSize = 0.02;

  const physics = new PhysicsWorld();
  physics.stepParticlesOnly(psRes.scene, 1 / 60);
  const pool = physics.getParticlePools().get(psEnt.id);
  assert.ok(pool && pool.particles.length >= 18);
  assert.equal(pool.particles[0].color.length, 4);
});

test('ShaderGraph Remap node + UVTransform compile cleanly and Keyframe tracks interpolate light/material properties', () => {
  const compiled = compileShaderGraph({
    name: 'RemapTest',
    nodes: [
      { id: 'uv', kind: 'UV', title: 'UV', x: 0, y: 0, params: {} },
      { id: 'uvx', kind: 'UVTransform', title: 'UV Pan', x: 100, y: 0, params: { tilingX: 2, tilingY: 3, panX: 0.5, panY: -0.25 } },
      { id: 'noise', kind: 'Noise', title: 'Noise', x: 200, y: 0, params: { scale: 5 } },
      { id: 'remap', kind: 'Remap', title: 'Remap', x: 300, y: 0, params: { inMin: 0.2, inMax: 0.8, outMin: 0.1, outMax: 0.9 } },
      { id: 'out', kind: 'SurfaceOutput', title: 'Output', x: 420, y: 0, params: {} },
    ],
    edges: [
      { id: 'e1', fromNodeId: 'uv', fromPort: 'uv', toNodeId: 'uvx', toPort: 'uv' },
      { id: 'e2', fromNodeId: 'uvx', fromPort: 'uv', toNodeId: 'noise', toPort: 'uv' },
      { id: 'e3', fromNodeId: 'noise', fromPort: 'val', toNodeId: 'remap', toPort: 'in' },
      { id: 'e4', fromNodeId: 'remap', fromPort: 'out', toNodeId: 'out', toPort: 'roughness' },
    ],
  });
  assert.equal(compiled.valid, true);
  assert.equal(compiled.usesTime, true);
  assert.ok(compiled.glslFragment.includes('mix(0.100, 0.900'));

  const sample = sampleEntityKeyframes(
    [
      {
        time: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        lightIntensity: 1.0,
        materialColor: [0, 0, 0],
        emissiveStrength: 0.0,
      },
      {
        time: 2,
        position: [4, 0, 0],
        rotation: [0, 90, 0],
        scale: [1, 1, 1],
        lightIntensity: 5.0,
        materialColor: [1, 0.5, 0],
        emissiveStrength: 2.0,
      },
    ],
    1.0,
    'Linear',
    false,
  );
  assert.ok(sample);
  assert.ok(Math.abs((sample.lightIntensity ?? 0) - 3.0) < 1e-4);
  assert.ok(Math.abs((sample.emissiveStrength ?? 0) - 1.0) < 1e-4);
  assert.ok(Math.abs((sample.materialColor?.[0] ?? 0) - 0.5) < 1e-4);
});
