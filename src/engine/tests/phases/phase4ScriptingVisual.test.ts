import assert from 'node:assert/strict';
import test from 'node:test';
import { CSharpRuntime, ScriptInputState } from '../../scripting/csharpRuntime';
import { PhysicsWorld } from '../../physics/physicsWorld';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import {
  VisualScriptDebugTrace,
  VisualScriptDocument,
  compileVisualScriptToCSharp,
  createVisualScriptExecState,
  stepVisualScriptGraph,
} from '../../scripting/visualScripting';

const EMPTY_INPUT: ScriptInputState = {
  w: false,
  a: false,
  s: false,
  d: false,
  space: false,
  shift: false,
};

test('Phase 4: C# TranspiledJS executes full lifecycle (OnAwake/OnFixedUpdate/OnStart/OnUpdate/OnLateUpdate/OnDestroy) & collision callbacks', async () => {
  const runtime = new CSharpRuntime();
  const source = `using ORVEX;

public class LifecycleProbe : OrvexBehaviour
{
    [SerializeField]
    public float Speed = 2.5f;
    public string Trace = "";

    public override void OnAwake()
    {
        Trace = Trace + "Awake>";
    }

    public override void OnFixedUpdate(float fixedDt)
    {
        Trace = Trace + "Fixed>";
    }

    public override void OnStart()
    {
        Trace = Trace + "Start>";
    }

    public override void OnUpdate(float dt)
    {
        Trace = Trace + "Update>";
        Transform.Translate(Speed * dt, 0.0f, 0.0f);
    }

    public override void OnLateUpdate(float dt)
    {
        Trace = Trace + "Late>";
    }

    public override void OnCollisionEnter(string otherName)
    {
        Trace = Trace + "ColEnter:" + otherName + ">";
    }

    public override void OnCollisionExit(string otherName)
    {
        Trace = Trace + "ColExit:" + otherName + ">";
    }

    public override void OnTriggerEnter(string otherName)
    {
        Trace = Trace + "TrigEnter:" + otherName + ">";
    }

    public override void OnDestroy()
    {
        Trace = Trace + "Destroy";
    }
}`;

  const compiled = runtime.compileScriptSource('LifecycleProbe.cs', source);
  assert.equal(compiled.success, true, `Expected 0 compile errors, got: ${compiled.diagnostics.map((d) => d.message).join('; ')}`);

  const verify = await runtime.verifyClassInWorker('LifecycleProbe');
  assert.equal(verify.ok, true, verify.error);

  let scene = createDefaultScene('3DHDR');
  const resActor = createEntityInScene(scene, { name: 'Actor', preset: 'Cube' });
  scene = resActor.scene;
  const actor = scene.entities.find((e) => e.id === resActor.createdId)!;
  actor.transform.position = [0, 1, 0];
  actor.rigidbody = {
    enabled: true,
    bodyType: 'Dynamic',
    mass: 1,
    drag: 0,
    angularDrag: 0,
    useGravity: false,
    useBuoyancy: false,
    buoyancyDensity: 1,
    applyWind: false,
    freezeRotation: [true, true, true],
    velocity: [0, 0, 0],
    angularVelocity: [0, 0, 0],
  };
  actor.collider = {
    enabled: true,
    shape: 'Box',
    isTrigger: false,
    size: [1, 1, 1],
    center: [0, 0, 0],
    radius: 0.5,
    height: 1,
    layer: 0,
    collisionMask: 0xffff,
    material: { dynamicFriction: 0.4, staticFriction: 0.5, restitution: 0.2 },
  };
  actor.script = {
    enabled: true,
    className: 'LifecycleProbe',
    speed: 1,
    amplitude: 1,
    phaseOffset: 0,
    serializedValues: {},
  };

  const resWall = createEntityInScene(scene, { name: 'Wall', preset: 'Cube' });
  scene = resWall.scene;
  const wall = scene.entities.find((e) => e.id === resWall.createdId)!;
  wall.transform.position = [0, 1.85, 0]; // overlaps Actor along Y only

  const resPortal = createEntityInScene(scene, { name: 'Portal', preset: 'Cube' });
  scene = resPortal.scene;
  const portal = scene.entities.find((e) => e.id === resPortal.createdId)!;
  portal.transform.position = [0, 0.2, 0];
  if (portal.collider) portal.collider.isTrigger = true;

  const physics = new PhysicsWorld();
  physics.step(scene, 0.02, 0.02);

  // Step FixedUpdate before first Update -> triggers OnAwake + OnFixedUpdate
  runtime.stepFixedUpdate(scene, EMPTY_INPUT, physics, 0.02, 0.02);
  // Step Update (deferring LateUpdate to verify explicit stepLateUpdate order)
  runtime.stepUpdate(scene, EMPTY_INPUT, physics, 0.1, 0.1, { deferLateUpdate: true });

  // Move Wall away and step physics -> no longer colliding, so next stepUpdate triggers OnCollisionExit
  wall.transform.position = [0, 50, 0];
  portal.transform.position = [0, 50, 0];
  physics.step(scene, 0.02, 0.12);
  runtime.stepUpdate(scene, EMPTY_INPUT, physics, 0.02, 0.12, { deferLateUpdate: true });
  runtime.stepLateUpdate(scene, EMPTY_INPUT, physics, 0.02, 0.12);
  runtime.notifyDestroy(scene);

  const trace = String(runtime.getInstanceField(actor.id, 'Trace') ?? '');
  assert.ok(trace.startsWith('Awake>Fixed>'), `Unexpected prefix: ${trace}`);
  assert.ok(trace.includes('ColEnter:Wall>'), `Missing ColEnter: ${trace}`);
  assert.ok(trace.includes('TrigEnter:Portal>'), `Missing TrigEnter: ${trace}`);
  assert.ok(trace.includes('Start>Update>'), `Missing Start/Update: ${trace}`);
  assert.ok(trace.includes('ColExit:Wall>'), `Missing ColExit: ${trace}`);
  assert.ok(trace.endsWith('Late>Destroy'), `Missing Late>Destroy suffix: ${trace}`);
  // Two updates: Speed*(0.1 + 0.02) = 2.5 * 0.12 = 0.30
  assert.ok(Math.abs(actor.transform.position[0] - 0.3) < 1e-4);
  assert.equal(runtime.getRuntimeSummary().executionMode, 'TranspiledJS');
});

test('Phase 4: C# Physics.Raycast, SphereCast, multi-yield IEnumerator & async Task cancellation on Destroy', async () => {
  const runtime = new CSharpRuntime();
  const source = `using ORVEX;

public class RayAndCoroutineProbe : OrvexBehaviour
{
    public float RayDistance = -1.0f;
    public float SphereHitDist = -1.0f;
    public float CoroutineStage = 0.0f;
    public float AsyncStage = 0.0f;
    private bool _launched = false;

    public override void OnStart()
    {
        if (Physics.Raycast(0.0f, 1.0f, -5.0f, 0.0f, 0.0f, 1.0f, 20.0f))
        {
            RayDistance = Physics.HitDistance;
        }
        if (Physics.SphereCast(0.0f, 1.0f, -5.0f, 0.0f, 0.0f, 1.0f, 0.5f, 20.0f))
        {
            SphereHitDist = Physics.lastHitDistance;
        }
        StartCoroutine(SequenceCoroutine());
        LaunchAsyncFlow();
    }

    public IEnumerator SequenceCoroutine()
    {
        CoroutineStage = 1.0f;
        yield return new WaitForSeconds(0.15f);
        CoroutineStage = 2.0f;
        yield return new WaitForSeconds(0.15f);
        CoroutineStage = 3.0f;
    }

    public async Task LaunchAsyncFlow()
    {
        if (_launched) return;
        _launched = true;
        AsyncStage = 1.0f;
        await WaitForSeconds(0.25f);
        AsyncStage = 2.0f;
    }
}`;

  const compiled = runtime.compileScriptSource('RayAndCoroutineProbe.cs', source);
  assert.equal(compiled.success, true, compiled.diagnostics.map((d) => d.message).join('; '));

  let scene = createDefaultScene('3DHDR');
  const resCaster = createEntityInScene(scene, { name: 'Caster', preset: 'Empty' });
  scene = resCaster.scene;
  const caster = scene.entities.find((e) => e.id === resCaster.createdId)!;
  caster.collider = undefined;
  caster.transform.position = [0, 1, -5];
  caster.script = {
    enabled: true,
    className: 'RayAndCoroutineProbe',
    speed: 1,
    amplitude: 1,
    phaseOffset: 0,
    serializedValues: {},
  };

  const resTarget = createEntityInScene(scene, { name: 'TargetBox', preset: 'Cube' });
  scene = resTarget.scene;
  const target = scene.entities.find((e) => e.id === resTarget.createdId)!;
  target.transform.position = [0, 1, 0];
  target.collider = {
    enabled: true,
    shape: 'Box',
    isTrigger: false,
    size: [2, 2, 2],
    center: [0, 0, 0],
    radius: 0.5,
    height: 1,
    layer: 0,
    collisionMask: 0xffff,
    material: { dynamicFriction: 0.5, staticFriction: 0.5, restitution: 0.2 },
  };

  const physics = new PhysicsWorld();
  runtime.stepUpdate(scene, EMPTY_INPUT, physics, 0.05, 0.05);
  await runtime.flushAsyncTasks();

  assert.ok((runtime.getInstanceField(caster.id, 'RayDistance') as number) > 3.5);
  assert.ok((runtime.getInstanceField(caster.id, 'SphereHitDist') as number) > 3.0);
  assert.equal(runtime.getInstanceField(caster.id, 'CoroutineStage'), 1);
  assert.equal(runtime.getInstanceField(caster.id, 'AsyncStage'), 1);

  runtime.stepUpdate(scene, EMPTY_INPUT, physics, 0.16, 0.21);
  await runtime.flushAsyncTasks();
  assert.equal(runtime.getInstanceField(caster.id, 'CoroutineStage'), 2);
  assert.equal(runtime.getInstanceField(caster.id, 'AsyncStage'), 1);

  runtime.invalidateEntityLifetime(caster.id);
  runtime.stepUpdate(scene, EMPTY_INPUT, physics, 0.2, 0.41);
  await runtime.flushAsyncTasks();

  assert.equal(runtime.getInstanceField(caster.id, 'CoroutineStage'), 2);
  assert.equal(runtime.getInstanceField(caster.id, 'AsyncStage'), 1);
});

test('Phase 4: C# hotReloadScript preserves [SerializeField] instance values while adding new fields', () => {
  const runtime = new CSharpRuntime();
  const v1 = `using ORVEX;
public class HotWeapon : OrvexBehaviour
{
    [SerializeField]
    public float Damage = 10.0f;
    public override void OnStart() {}
}`;
  assert.equal(runtime.compileScriptSource('HotWeapon.cs', v1).success, true);

  let scene = createDefaultScene('3DHDR');
  const resHero = createEntityInScene(scene, { name: 'Hero', preset: 'Cube' });
  scene = resHero.scene;
  const hero = scene.entities.find((e) => e.id === resHero.createdId)!;
  hero.transform.position = [0, 0, 0];
  hero.script = {
    enabled: true,
    className: 'HotWeapon',
    speed: 1,
    amplitude: 1,
    phaseOffset: 0,
    serializedValues: { Damage: 42 },
  };

  const physics = new PhysicsWorld();
  runtime.stepUpdate(scene, EMPTY_INPUT, physics, 0.016, 0.016);
  assert.equal(runtime.getInstanceField(hero.id, 'Damage'), 42);

  const v2 = `using ORVEX;
public class HotWeapon : OrvexBehaviour
{
    [SerializeField]
    public float Damage = 10.0f;
    [SerializeField]
    public float CritMult = 2.0f;
    public override void OnUpdate(float dt)
    {
        Transform.Translate(Damage * CritMult * dt, 0.0f, 0.0f);
    }
}`;
  const hr = runtime.hotReloadScript('HotWeapon.cs', v2);
  assert.equal(hr.success, true);
  assert.equal(runtime.getRuntimeSummary().hotReloadGeneration, 1);
  assert.equal(runtime.getInstanceField(hero.id, 'Damage'), 42);
  assert.equal(runtime.getInstanceField(hero.id, 'CritMult'), 2);

  runtime.stepUpdate(scene, EMPTY_INPUT, physics, 0.1, 0.116);
  assert.ok(Math.abs(hero.transform.position[0] - 8.4) < 1e-3);
});

test('Phase 4: Visual Scripting SubGraph, Loops, Arrays, Dicts, Signals, Live Wire Trace & C# Compilation', () => {
  const doc: VisualScriptDocument = {
    version: 2,
    name: 'Phase4Graph',
    variables: { sum: 0, dictRead: 0, sigOut: 0, subResult: 0 },
    nodes: [
      { id: 'n_start', kind: 'OnStart', title: 'OnStart', x: 20, y: 20, params: {} },
      { id: 'n_for', kind: 'ForLoop', title: 'For 0..3', x: 180, y: 20, params: { startIndex: 0, endIndex: 3 } },
      { id: 'n_arr_push', kind: 'ArrayOp', title: 'Push Index', x: 360, y: 20, params: { arrayName: 'Scores', arrayMode: 'push' } },
      { id: 'n_foreach', kind: 'ForEach', title: 'ForEach Scores', x: 540, y: 20, params: { arrayName: 'Scores' } },
      { id: 'n_get_sum', kind: 'VariableGet', title: 'Get sum', x: 540, y: 160, params: { varName: 'sum' } },
      { id: 'n_add', kind: 'MathAdd', title: 'Add Item', x: 720, y: 120, params: {} },
      { id: 'n_set_sum', kind: 'VariableSet', title: 'Set sum', x: 900, y: 40, params: { varName: 'sum' } },
      { id: 'n_dict_set', kind: 'DictSet', title: 'Store Total', x: 720, y: 20, params: { dictName: 'Stats', dictKey: 'Total' } },
      { id: 'n_dict_get', kind: 'DictGet', title: 'Read Total', x: 720, y: 260, params: { dictName: 'Stats', dictKey: 'Total' } },
      { id: 'n_set_dict_read', kind: 'VariableSet', title: 'Set dictRead', x: 920, y: 240, params: { varName: 'dictRead' } },
      { id: 'n_emit', kind: 'EmitSignal', title: 'Emit Done', x: 1100, y: 240, params: { signalName: 'LoopDone' } },
      {
        id: 'n_subgraph',
        kind: 'SubGraph',
        title: 'RotateSub',
        x: 1280,
        y: 240,
        params: {
          subGraphName: 'RotateOnce',
          value: 7,
          subGraphNodesJson: JSON.stringify([
            { id: 'sg_start', kind: 'OnStart', title: 'SubStart', x: 10, y: 10, params: {} },
            { id: 'sg_rot', kind: 'RotateEntity', title: 'SubRot', x: 180, y: 10, params: { axis: 'y', value: 15 } },
          ]),
          subGraphEdgesJson: JSON.stringify([
            { id: 'sg_e1', fromNodeId: 'sg_start', fromPort: 'exec', toNodeId: 'sg_rot', toPort: 'exec' },
          ]),
        },
      },
      { id: 'n_on_sig', kind: 'OnSignal', title: 'On LoopDone', x: 20, y: 320, params: { signalName: 'LoopDone' } },
      { id: 'n_set_sig', kind: 'VariableSet', title: 'Set sigOut', x: 220, y: 320, params: { varName: 'sigOut' } },
    ],
    edges: [
      { id: 'e1', fromNodeId: 'n_start', fromPort: 'exec', toNodeId: 'n_for', toPort: 'exec' },
      { id: 'e2', fromNodeId: 'n_for', fromPort: 'loopBody', toNodeId: 'n_arr_push', toPort: 'exec' },
      { id: 'e3', fromNodeId: 'n_for', fromPort: 'index', toNodeId: 'n_arr_push', toPort: 'val' },
      { id: 'e4', fromNodeId: 'n_for', fromPort: 'completed', toNodeId: 'n_foreach', toPort: 'exec' },
      { id: 'e5', fromNodeId: 'n_foreach', fromPort: 'loopBody', toNodeId: 'n_set_sum', toPort: 'exec' },
      { id: 'e6', fromNodeId: 'n_get_sum', fromPort: 'out', toNodeId: 'n_add', toPort: 'a' },
      { id: 'e7', fromNodeId: 'n_foreach', fromPort: 'item', toNodeId: 'n_add', toPort: 'b' },
      { id: 'e8', fromNodeId: 'n_add', fromPort: 'out', toNodeId: 'n_set_sum', toPort: 'val' },
      { id: 'e9', fromNodeId: 'n_foreach', fromPort: 'completed', toNodeId: 'n_dict_set', toPort: 'exec' },
      { id: 'e10', fromNodeId: 'n_get_sum', fromPort: 'out', toNodeId: 'n_dict_set', toPort: 'val' },
      { id: 'e11', fromNodeId: 'n_dict_set', fromPort: 'exec', toNodeId: 'n_set_dict_read', toPort: 'exec' },
      { id: 'e12', fromNodeId: 'n_dict_get', fromPort: 'out', toNodeId: 'n_set_dict_read', toPort: 'val' },
      { id: 'e13', fromNodeId: 'n_set_dict_read', fromPort: 'exec', toNodeId: 'n_emit', toPort: 'exec' },
      { id: 'e14', fromNodeId: 'n_dict_get', fromPort: 'out', toNodeId: 'n_emit', toPort: 'payload' },
      { id: 'e15', fromNodeId: 'n_emit', fromPort: 'exec', toNodeId: 'n_subgraph', toPort: 'exec' },
      { id: 'e16', fromNodeId: 'n_on_sig', fromPort: 'exec', toNodeId: 'n_set_sig', toPort: 'exec' },
      { id: 'e17', fromNodeId: 'n_on_sig', fromPort: 'payload', toNodeId: 'n_set_sig', toPort: 'val' },
    ],
  };

  const compiled = compileVisualScriptToCSharp(doc, 'Phase4GeneratedBehaviour');
  assert.equal(compiled.valid, true, compiled.errors.join('; '));
  assert.ok(compiled.csharpCode.includes('private void SubGraph_RotateOnce'));
  assert.ok(compiled.csharpCode.includes('EventBus.Emit("LoopDone"'));
  const rt = new CSharpRuntime();
  const csRes = rt.compileScriptSource(compiled.filename, compiled.csharpCode);
  assert.equal(csRes.success, true, csRes.diagnostics.map((d) => d.message).join('; '));

  const execState = createVisualScriptExecState();
  const trace: VisualScriptDebugTrace = {
    activeNodeIds: [],
    activeEdgeIds: [],
    wireValues: {},
    portValues: {},
  };
  const entity = {
    id: 'vs_actor',
    transform: { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] },
  };
  const active = stepVisualScriptGraph(doc, entity, [], 0.016, 0.016, {}, execState, trace);

  assert.equal(execState.variablesByEntity.get('vs_actor')?.sum, 3);
  assert.equal(execState.variablesByEntity.get('vs_actor')?.dictRead, 3);
  assert.equal(execState.variablesByEntity.get('vs_actor')?.sigOut, 3);
  assert.equal(entity.transform.rotation[1], 15);
  assert.ok(active.includes('n_on_sig'));
  assert.ok(trace.activeEdgeIds.includes('e14'));
  assert.equal(trace.wireValues.e14, '3');
  assert.equal(trace.wireValues.e16, 'EXEC');
});
