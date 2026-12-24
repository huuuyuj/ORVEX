import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AnimationSystem,
  applyAdditivePoseDelta,
  evaluateAnimatorStateMachineStep,
  extractRootMotionDelta,
} from '../../animation/animation';
import {
  ENGINE_100_CAPABILITIES,
  buildCsgArchMesh,
  buildCsgSpiralStairsMesh,
  buildCsgStairsMesh,
  computeSurfaceMagnetPose,
  spawnCsgStructureInScene,
  spawnKitbashPropInScene,
} from '../../world/csgBuilder';
import { CSharpRuntime } from '../../scripting/csharpRuntime';
import { PhysicsWorld } from '../../physics/physicsWorld';
import {
  ActiveProjectile,
  applyRadialExplosionImpulse,
  createInitialPlayerPhysicsState,
  findGrabbableTarget,
  getAmmoPresetSpec,
  spawnPhysicsProjectile,
  stepPhysicsGrabber,
  throwGrabbedEntity,
  tryToggleGrabEntity,
} from '../../physics/playerPhysicsRig';
import { createDefaultScene, createEntityInScene, generateUuidHex } from '../../scene/sceneOps';
import {
  ShaderGraphPresetId,
  compileShaderGraph,
  createPresetShaderGraph,
  evaluateNodeSwatchRgba,
} from '../../graphics/shaderGraph';
import type { AnimatorComponent, UIAnchorPreset } from '../../core/types';
import {
  buildUiCanvasGroups,
  clampUiElement,
  computeUiElementRect,
  getUiElementChildren,
  projectWorldPointToViewport,
  spawnUiTemplateKit,
} from '../../scene/uiLayout';

test('uiLayout: all 10 anchors keep elements inside viewport bounds & scale with screen size', () => {
  const anchors: UIAnchorPreset[] = [
    'TopLeft',
    'TopCenter',
    'TopRight',
    'CenterLeft',
    'Center',
    'CenterRight',
    'BottomLeft',
    'BottomCenter',
    'BottomRight',
    'Stretch',
  ];

  for (const anchor of anchors) {
    const rect = computeUiElementRect(
      { anchor, offset: [20, 20], size: [180, 44] },
      1280,
      720,
      [1280, 720],
      'ScaleWithScreenSize',
    );
    assert.ok(rect.left >= 0, `${anchor} left should be >= 0 (got ${rect.left})`);
    assert.ok(rect.top >= 0, `${anchor} top should be >= 0 (got ${rect.top})`);
    assert.ok(
      rect.left + rect.width <= 1280,
      `${anchor} right edge should fit inside 1280 (got ${rect.left + rect.width})`,
    );
    assert.ok(
      rect.top + rect.height <= 720,
      `${anchor} bottom edge should fit inside 720 (got ${rect.top + rect.height})`,
    );
  }

  const scaledSmall = computeUiElementRect(
    { anchor: 'TopLeft', offset: [20, 20], size: [200, 50] },
    640,
    360,
    [1280, 720],
    'ScaleWithScreenSize',
  );
  assert.equal(scaledSmall.scale, 0.5);
  assert.equal(scaledSmall.width, 100);
});

test('uiLayout: WorldSpace projection, nested children & template kits work cleanly', () => {
  // Identity view-proj matrix maps origin (0,0,0) -> center (640, 360)
  const identMat = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ];
  const proj = projectWorldPointToViewport([0, 0, 0], identMat, 1280, 720);
  assert.equal(proj.visible, true);
  assert.equal(Math.round(proj.screenX), 640);
  assert.equal(Math.round(proj.screenY), 360);

  // Behind camera (clipW <= 0 in perspective)
  const behind = projectWorldPointToViewport([0, 0, 0], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1], 1280, 720);
  assert.equal(behind.visible, false);

  let scene = createDefaultScene();
  const res = spawnUiTemplateKit(scene, 'ActionRPG', generateUuidHex);
  scene = res.scene;
  assert.ok(res.createdIds.length >= 4);

  const groups = buildUiCanvasGroups(scene.entities);
  assert.ok(groups.length >= 1);
  const rpgGroup = groups.find((g) => g.canvasEntity?.id === res.canvasId);
  assert.ok(rpgGroup, 'ActionRPG canvas group exists');
  const statusPanel = rpgGroup!.rootElements.find((e) => e.name === 'HUD_StatusPanel');
  assert.ok(statusPanel, 'HUD_StatusPanel is a root element');
  const children = getUiElementChildren(scene.entities, statusPanel!.id);
  assert.equal(children.length, 1);
  assert.equal(children[0].name, 'HUD_HealthBar');

  const clamped = clampUiElement({
    enabled: true,
    kind: 'Panel',
    anchor: 'InvalidAnchor' as UIAnchorPreset,
    offset: [NaN, 10],
    size: [2, 4],
    text: 'Hi',
    fontSize: 200,
    color: [1, 1, 1, 1],
    bgColor: [0, 0, 0, 1],
    progress: 5,
    interactive: false,
  });
  assert.equal(clamped.anchor, 'TopLeft');
  assert.equal(clamped.offset[0], 0);
  assert.equal(clamped.size[0], 16);
  assert.equal(clamped.progress, 1);
});

test('csharpRuntime: crash-proof OrvexUI and UI APIs handle missing targets & update progress/text', () => {
  const runtime = new CSharpRuntime();
  let scene = createDefaultScene();
  const kit = spawnUiTemplateKit(scene, 'ActionRPG', generateUuidHex);
  scene = kit.scene;

  const res = createEntityInScene(scene, { name: 'HudTester', preset: 'Cube' });
  scene = res.scene;
  const code = `
using ORVEX;

public class HudTesterScript : OrvexBehaviour {
  public float score = 10f;
  public override void OnUpdate(float dt) {
    UI.SetText("HUD_ScoreText", "SCORE: 9001");
    OrvexUI.SetProgress("HUD_HealthBar", 0.42f);
    OrvexUI.SetText("MissingWidgetThatDoesNotExist", "NoCrash");
    OrvexUI.SetVisible("MissingCanvas", false);
  }
}`;
  const compile = runtime.compileScriptSource('HudTesterScript.cs', code);
  assert.equal(compile.success, true);

  scene = {
    ...scene,
    entities: scene.entities.map((e) =>
      e.id === res.createdId
        ? { ...e, script: { enabled: true, className: 'HudTesterScript', speed: 1, amplitude: 1, phaseOffset: 0 } }
        : e,
    ),
  };

  const phys = new PhysicsWorld();
  const emptyInput = { w: false, a: false, s: false, d: false, shift: false, space: false };
  runtime.stepUpdate(scene, emptyInput, phys, 0.016, 0.016);
  const scoreEnt = scene.entities.find((e) => e.name === 'HUD_ScoreText');
  const hpEnt = scene.entities.find((e) => e.name === 'HUD_HealthBar');
  assert.equal(scoreEnt?.uiElement?.text, 'SCORE: 9001');
  assert.ok(Math.abs((hpEnt?.uiElement?.progress ?? 0) - 0.42) < 1e-4);
});

test('animation: state machine transitions (!=, AnyState, trigger, exitTime), root motion, additive & event markers', () => {
  const anim: AnimatorComponent = {
    enabled: true,
    playing: true,
    controllerName: 'HeroCtrl',
    currentState: 'Idle',
    speed: 1,
    blendWeight: 1,
    rootMotion: true,
    normalizedTime: 0.9,
    crossFadeDuration: 0.2,
    crossFadeElapsed: 0.2,
    states: [
      { name: 'Idle', clipName: 'Idle', speed: 1, loop: true },
      { name: 'Run', clipName: 'Run', speed: 1.4, loop: true },
      { name: 'Jump', clipName: 'Jump', speed: 1.0, loop: false },
    ],
    parameters: { speed: 0, jumpTrig: false, stateCode: 0 },
    transitions: [
      {
        fromState: 'Idle',
        toState: 'Run',
        conditionParam: 'speed',
        operator: '>',
        threshold: 0.5,
        duration: 0.25,
      },
      {
        fromState: 'AnyState',
        toState: 'Jump',
        conditionParam: 'jumpTrig',
        operator: 'trigger',
        threshold: 1,
        duration: 0.1,
      },
      {
        fromState: 'Jump',
        toState: 'Idle',
        conditionParam: 'stateCode',
        operator: '!=',
        threshold: 99,
        duration: 0.15,
        hasExitTime: true,
        exitTime: 0.85,
      },
    ],
  };

  // Trigger speed > 0.5 => Idle -> Run
  anim.parameters!.speed = 2.0;
  const r1 = evaluateAnimatorStateMachineStep(anim, 0.016);
  assert.equal(r1.transitioned, true);
  assert.equal(r1.toState, 'Run');

  // Trigger AnyState -> Jump and auto-reset trigger flag
  anim.parameters!.jumpTrig = true;
  const r2 = evaluateAnimatorStateMachineStep(anim, 0.016);
  assert.equal(r2.transitioned, true);
  assert.equal(r2.toState, 'Jump');
  assert.equal(anim.parameters!.jumpTrig, false);

  // hasExitTime satisfied (normalizedTime 0.9 >= 0.85) and != threshold -> Idle
  const r3 = evaluateAnimatorStateMachineStep(anim, 0.016);
  assert.equal(r3.transitioned, true);
  assert.equal(r3.toState, 'Idle');

  // Additive delta + root motion
  const addPose = applyAdditivePoseDelta(
    { time: 0.5, position: [1, 2, 3], rotation: [0, 10, 0], scale: [1, 1, 1] },
    { time: 0.5, position: [0, 0.4, 0], rotation: [0, 20, 0], scale: [1.5, 1, 1] },
    0.5,
  );
  assert.ok(Math.abs(addPose.position[1] - 2.2) < 1e-5);
  assert.ok(Math.abs(addPose.rotation[1] - 20) < 1e-5);
  assert.ok(Math.abs(addPose.scale[0] - 1.25) < 1e-5);

  const rm = extractRootMotionDelta(
    { time: 0, position: [0, 0, 0], rotation: [0, 15, 0], scale: [1, 1, 1] },
    { time: 0.1, position: [0.5, 0, -1.2], rotation: [0, 45, 0], scale: [1, 1, 1] },
  );
  assert.deepEqual(rm.deltaPosition, [0.5, 0, -1.2]);
  assert.equal(rm.deltaYawDeg, 30);

  // AnimationSystem event triggers
  const sys = new AnimationSystem();
  let scene = createDefaultScene();
  const created = createEntityInScene(scene, { name: 'Runner', preset: 'Cube' });
  scene = {
    ...created.scene,
    entities: created.scene.entities.map((e) =>
      e.id === created.createdId
        ? {
            ...e,
            animator: {
              enabled: true,
              playing: true,
              controllerName: 'HeroCtrl',
              currentState: 'Run',
              speed: 1,
              blendWeight: 1,
              rootMotion: false,
              normalizedTime: 0.2,
              keyframes: [
                { time: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
                { time: 1, position: [0, 2, 0], rotation: [0, 90, 0], scale: [1, 1, 1] },
              ],
              events: [
                { id: 'ev1', time: 0.35, eventName: 'FootstepL', soundEffect: 'footstep' },
              ],
            },
          }
        : e,
    ),
  };
  const emptyInput = { w: false, a: false, s: false, d: false, shift: false, space: false };
  sys.step(scene, emptyInput, 0.2, 0.2); // clipDur=1.0s: time goes 0.2s -> 0.4s, crossing 0.35s
  const events = sys.drainTriggeredEvents();
  assert.ok(events.length >= 1);
  assert.equal(events[0].eventName, 'FootstepL');
  assert.equal(events[0].soundEffect, 'footstep');
});

test('shaderGraph: new presets & procedural swatches compile cleanly with vertex displacement', () => {
  const newPresets: ShaderGraphPresetId[] = [
    'SubsurfaceJade',
    'TriplanarCliff',
    'OceanWaveDisplacement',
    'VoronoiMagma',
  ];

  for (const preset of newPresets) {
    const graph = createPresetShaderGraph(preset);
    const compiled = compileShaderGraph(graph);
    assert.equal(compiled.errors.length, 0, `${preset} errors: ${compiled.errors.join(', ')}`);
    assert.ok(compiled.glslFragment.includes('void orvexSurface('));
    assert.ok(compiled.vertexDisplacementGlsl.includes('vec3 orvexVertexOffset('));
    assert.ok(compiled.subsurfaceGlsl.length > 0);
  }

  const magma = createPresetShaderGraph('VoronoiMagma');
  const voronoiNode = magma.nodes.find((n) => n.kind === 'VoronoiNoise');
  assert.ok(voronoiNode);
  const rgba = evaluateNodeSwatchRgba(voronoiNode!, 0.42, 0.63, 0.5);
  assert.equal(rgba.length, 4);
  assert.ok(rgba[0] >= 0 && rgba[0] <= 255);
});

test('playerPhysicsRig: grabber, throw, projectile spawning & radial explosion impulse work', () => {
  let scene = createDefaultScene();
  const boxRes = createEntityInScene(scene, { name: 'DynCrate', preset: 'Cube' });
  scene = {
    ...boxRes.scene,
    entities: boxRes.scene.entities.map((e) =>
      e.id === boxRes.createdId
        ? {
            ...e,
            transform: { position: [0, 1, -4], rotation: [0, 0, 0], scale: [1, 1, 1] },
            rigidbody: {
              enabled: true,
              bodyType: 'Dynamic',
              mass: 2,
              drag: 0.1,
              angularDrag: 0.2,
              useGravity: true,
              velocity: [0, 0, 0],
            },
          }
        : e,
    ),
  };

  const state = createInitialPlayerPhysicsState();
  const phys = new PhysicsWorld();
  const target = findGrabbableTarget(scene, phys, [0, 1, 0], [0, 0, -1], 10);
  assert.equal(target.entityId, boxRes.createdId);

  const grabRes = tryToggleGrabEntity(state, scene, phys, [0, 1, 0], [0, 0, -1]);
  assert.equal(grabRes.grabbed, true);
  assert.equal(state.grabbedEntityId, boxRes.createdId);

  stepPhysicsGrabber(state, scene, [0, 1, 0], [0, 0, -1], 0.016);
  const threw = throwGrabbedEntity(state, scene, [0, 0, -1], 18);
  assert.equal(threw.thrown, true);
  assert.equal(state.grabbedEntityId, null);

  const projectiles: ActiveProjectile[] = [];
  state.activeAmmo = 'PlasmaOrb';
  const spec = getAmmoPresetSpec('PlasmaOrb');
  assert.ok(spec.emissiveStrength > 1.0);
  const shot = spawnPhysicsProjectile(scene, state, projectiles, [0, 1.5, 2], [0, 0, -1], generateUuidHex);
  assert.equal(shot.projectile.kind, 'PlasmaOrb');
  assert.equal(state.shotsFired, 1);

  const affected = applyRadialExplosionImpulse(scene, [0, 0.8, -3.5], 8, 20);
  assert.ok(affected.includes(boxRes.createdId!));
});

test('csgBuilder: 100-feature matrix, stairs/spiral/arch meshes, kitbash & surface magnet', () => {
  assert.equal(ENGINE_100_CAPABILITIES.length, 100);
  const ids = new Set(ENGINE_100_CAPABILITIES.map((c) => c.id));
  assert.equal(ids.size, 100);

  const stairs = buildCsgStairsMesh({ stepCount: 6 });
  assert.equal(stairs.triangleCount, 6 * 12);

  const spiral = buildCsgSpiralStairsMesh({ stepCount: 8 });
  assert.equal(spiral.triangleCount, (1 + 8) * 12);

  const arch = buildCsgArchMesh({ segments: 6 });
  assert.equal(arch.triangleCount, (2 + 6) * 12);

  let scene = createDefaultScene();
  const csg = spawnCsgStructureInScene(scene, 'SpiralStairs', [4, 0, -4]);
  scene = csg.scene;
  assert.ok(csg.createdCount >= 14);

  const prop = spawnKitbashPropInScene(scene, 'ExplosiveBarrel', [1, 0.6, -2]);
  scene = prop.scene;
  assert.ok(scene.entities.some((e) => e.id === prop.createdId && e.tag === 'Explosive'));

  const pose = computeSurfaceMagnetPose([2, 3, -1], [0, 1, 0], [1, 2, 1]);
  assert.deepEqual(pose.position, [2, 4, -1]);
  assert.deepEqual(pose.rotation, [0, 0, 0]);
});
