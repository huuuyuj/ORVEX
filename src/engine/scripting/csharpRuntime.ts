import { clampEnvironmentSettings } from '../graphics/environment';
import { PhysicsWorld, shapeCastScene } from '../physics/physicsWorld';
import { EntityData, SceneDocument } from '../core/types';

export interface ScriptInputState {
  w: boolean;
  a: boolean;
  s: boolean;
  d: boolean;
  space: boolean;
  shift: boolean;
}

export interface CSharpDiagnostic {
  line: number;
  column: number;
  message: string;
  code?: string;
  severity?: 'error' | 'warning';
}

export interface CSharpCompileResult {
  success: boolean;
  className: string;
  diagnostics: CSharpDiagnostic[];
}

export interface CSharpSerializedFieldInfo {
  name: string;
  fieldType: string;
  defaultValue: number | string | boolean;
  serializedAttribute: boolean;
}

export interface ScriptEventRecord {
  name: string;
  payload: string;
  time: number;
}

export interface ScriptLogMessage {
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  file?: string;
  line?: number;
}

export type CSharpDebugMode = 'idle' | 'running' | 'paused' | 'steppingOver' | 'steppingInto';

export interface CSharpDebugCallFrame {
  className: string;
  methodName: string;
  entityId: string;
  entityName: string;
  line: number;
}

export interface CSharpDebugSnapshot {
  mode: CSharpDebugMode;
  className: string;
  methodName: string;
  entityId: string;
  entityName: string;
  line: number;
  locals: Record<string, number | string | boolean>;
  fields: Record<string, number | string | boolean>;
  callStack: CSharpDebugCallFrame[];
  cursor: number;
}

export interface CSharpNetRpcRecord {
  kind: 'ServerRpc' | 'ClientRpc';
  methodName: string;
  payload: string;
  senderEntityId: string;
  senderEntityName: string;
  time: number;
}

class DebugBreakSignal {
  constructor(public readonly snapshot: CSharpDebugSnapshot) {}
}

type TokenKind =
  | 'Identifier'
  | 'Number'
  | 'String'
  | 'Symbol'
  | 'EndOfFile';

interface Token {
  kind: TokenKind;
  text: string;
  line: number;
  column: number;
}

type ExprNode =
  | { type: 'Number'; value: number }
  | { type: 'String'; value: string }
  | { type: 'Bool'; value: boolean }
  | { type: 'Ident'; name: string }
  | { type: 'Unary'; op: string; right: ExprNode }
  | { type: 'Binary'; op: string; left: ExprNode; right: ExprNode }
  | { type: 'Await'; expr: ExprNode }
  | { type: 'New'; typeName: string; args: ExprNode[]; initializers?: ExprNode[] }
  | { type: 'Call'; target: string | null; method: string; args: ExprNode[] }
  | { type: 'MethodCall'; object: ExprNode; method: string; args: ExprNode[] }
  | { type: 'Member'; object: ExprNode; member: string }
  | { type: 'Index'; object: ExprNode; index: ExprNode }
  | { type: 'Lambda'; params: string[]; body: ExprNode };

type StmtNode =
  | { type: 'Block'; line: number; statements: StmtNode[] }
  | { type: 'VarDecl'; line: number; name: string; init: ExprNode | null }
  | { type: 'Assign'; line: number; name: string; op: string; value: ExprNode }
  | { type: 'IndexAssign'; line: number; name: string; index: ExprNode; op: string; value: ExprNode }
  | { type: 'Expr'; line: number; expr: ExprNode }
  | { type: 'If'; line: number; condition: ExprNode; thenBranch: StmtNode; elseBranch: StmtNode | null }
  | { type: 'While'; line: number; condition: ExprNode; body: StmtNode }
  | { type: 'For'; line: number; init: StmtNode | null; condition: ExprNode | null; step: StmtNode | null; body: StmtNode }
  | { type: 'YieldReturn'; line: number; value: ExprNode | null }
  | { type: 'Return'; line: number; value: ExprNode | null };

interface FieldDecl {
  name: string;
  fieldType: string;
  defaultValue: number | string | boolean;
  serializedAttribute: boolean;
  isPublic: boolean;
}

interface MethodDecl {
  name: string;
  returnType: string;
  params: string[];
  body: StmtNode;
  isTest?: boolean;
  isAsync?: boolean;
  isCoroutine?: boolean;
}

type JsCompiledMethodFn = (ctx: Record<string, unknown>, ...args: Array<number | string | boolean>) => unknown;

interface CompiledClass {
  className: string;
  baseClassName?: string;
  ownFields: FieldDecl[];
  ownMethods: Map<string, MethodDecl>;
  fields: FieldDecl[];
  methods: Map<string, MethodDecl>;
  jsSource: string;
  jsMethods: Map<string, JsCompiledMethodFn>;
}

export interface CSharpCompletionItem {
  label: string;
  insertText: string;
  kind: 'Api' | 'Keyword' | 'Lifecycle' | 'Attribute';
  detail: string;
}

export interface ScriptProfileSample {
  className: string;
  calls: number;
  totalMs: number;
  avgMs: number;
  maxMs: number;
}

export interface CSharpUnitTestResult {
  className: string;
  methodName: string;
  passed: boolean;
  durationMs: number;
  message: string;
}

export const CSHARP_TEMPLATES: Record<
  'OrvexBehaviour' | 'CharacterMover' | 'TriggerZone' | 'TurretOrbit' | 'HUDController' | 'UnitTestSuite',
  { label: string; description: string; buildSource: (className: string) => string }
> = {
  OrvexBehaviour: {
    label: 'OrvexBehaviour',
    description: 'Standard entity lifecycle script (OnStart / OnUpdate)',
    buildSource: (className) => `using ORVEX;

public class ${className} : OrvexBehaviour
{
    [SerializeField]
    private float Speed = 2.0f;

    public override void OnStart()
    {
        Debug.Log("${className} initialized.");
    }

    public override void OnUpdate(float dt)
    {
        Transform.Rotate(0.0f, Speed * 25.0f * dt, 0.0f);
    }
}`,
  },
  CharacterMover: {
    label: 'CharacterMover',
    description: 'WASD movement + Rigidbody jump impulse controller',
    buildSource: (className) => `using ORVEX;

public class ${className} : OrvexBehaviour
{
    [SerializeField]
    private float MoveSpeed = 6.0f;

    [SerializeField]
    private float JumpImpulse = 4.5f;

    public override void OnUpdate(float dt)
    {
        float mx = 0.0f;
        float mz = 0.0f;
        if (Input.GetKey("W")) mz -= 1.0f;
        if (Input.GetKey("S")) mz += 1.0f;
        if (Input.GetKey("A")) mx -= 1.0f;
        if (Input.GetKey("D")) mx += 1.0f;
        Transform.Translate(mx * MoveSpeed * dt, 0.0f, mz * MoveSpeed * dt);

        if (Input.GetKeyDown("Space"))
        {
            Rigidbody.AddForce(0.0f, JumpImpulse, 0.0f);
        }
    }
}`,
  },
  TriggerZone: {
    label: 'TriggerZone',
    description: 'Physics trigger enter/exit with EventBus dispatch',
    buildSource: (className) => `using ORVEX;

public class ${className} : OrvexBehaviour
{
    [SerializeField]
    private string EventName = "ZoneEntered";

    public override void OnTriggerEnter(string otherName)
    {
        EventBus.Emit(EventName, otherName);
        Debug.Log("${className} triggered by " + otherName);
    }

    public override void OnTriggerExit(string otherName)
    {
        Debug.Log("${className} exited by " + otherName);
    }
}`,
  },
  TurretOrbit: {
    label: 'TurretOrbit',
    description: 'Harmonic hover/orbit motion with Light intensity modulation',
    buildSource: (className) => `using ORVEX;

public class ${className} : OrvexBehaviour
{
    [SerializeField]
    private float OrbitSpeed = 1.5f;

    [SerializeField]
    private float BobAmplitude = 0.25f;

    public override void OnUpdate(float dt)
    {
        float wave = Mathf.Sin(Time.ElapsedTime * OrbitSpeed);
        Transform.Translate(0.0f, wave * BobAmplitude * dt, 0.0f);
        Transform.Rotate(0.0f, OrbitSpeed * 40.0f * dt, 0.0f);
        Light.SetIntensity(1.4f + wave * 0.4f);
    }
}`,
  },
  HUDController: {
    label: 'HUDController',
    description: 'Runtime HUD progress & status updater via UI API',
    buildSource: (className) => `using ORVEX;

public class ${className} : OrvexBehaviour
{
    [SerializeField]
    private string TargetWidget = "HUD_Score";

    private float progress = 0.0f;

    public override void OnUpdate(float dt)
    {
        progress = Mathf.PingPong(Time.ElapsedTime * 0.25f, 1.0f);
        UI.SetProgress(TargetWidget, progress);
    }
}`,
  },
  UnitTestSuite: {
    label: 'UnitTestSuite',
    description: 'NUnit-style [Test] assertions runnable inside ORVEX C# IDE',
    buildSource: (className) => `using ORVEX;

public class ${className} : OrvexBehaviour
{
    [SerializeField]
    private float ExpectedSpeed = 5.0f;

    [Test]
    public void VerifyMovementMath()
    {
        float dist = ExpectedSpeed * 2.0f;
        Assert.AreEqual(10.0f, dist);
        Assert.Greater(dist, 5.0f);
    }

    [Test]
    public void VerifyTransformTranslate()
    {
        Transform.SetPosition(0.0f, 1.0f, 0.0f);
        Transform.Translate(3.0f, 0.0f, -2.0f);
        Assert.AreEqual(3.0f, Transform.Position.X);
        Assert.IsTrue(Transform.Position.Z < 0.0f);
    }
}`,
  },
};

export const ORVEX_CSHARP_COMPLETIONS: CSharpCompletionItem[] = [
  { label: 'Transform.Translate', insertText: 'Transform.Translate(0.0f, 0.0f, 0.0f);', kind: 'Api', detail: '(float x, float y, float z)' },
  { label: 'Transform.Rotate', insertText: 'Transform.Rotate(0.0f, 45.0f * dt, 0.0f);', kind: 'Api', detail: '(float x, float y, float z)' },
  { label: 'Transform.SetPosition', insertText: 'Transform.SetPosition(0.0f, 1.0f, 0.0f);', kind: 'Api', detail: '(float x, float y, float z)' },
  { label: 'Transform.LookAt', insertText: 'Transform.LookAt(0.0f, 0.0f, 0.0f);', kind: 'Api', detail: '(float x, float y, float z)' },
  { label: 'Rigidbody.AddForce', insertText: 'Rigidbody.AddForce(0.0f, 5.0f, 0.0f);', kind: 'Api', detail: '(float fx, float fy, float fz)' },
  { label: 'Rigidbody.SetVelocity', insertText: 'Rigidbody.SetVelocity(0.0f, 0.0f, 0.0f);', kind: 'Api', detail: '(float vx, float vy, float vz)' },
  { label: 'Physics.Raycast', insertText: 'Physics.Raycast(0.0f, 2.0f, 0.0f, 0.0f, -1.0f, 0.0f, 50.0f)', kind: 'Api', detail: 'bool (ox, oy, oz, dx, dy, dz, maxDist)' },
  { label: 'Physics.SphereCast', insertText: 'Physics.SphereCast(0.0f, 2.0f, 0.0f, 0.0f, -1.0f, 0.0f, 0.5f, 30.0f)', kind: 'Api', detail: 'bool (ox, oy, oz, dx, dy, dz, radius, maxDist)' },
  { label: 'Physics.BoxCast', insertText: 'Physics.BoxCast(0.0f, 2.0f, 0.0f, 0.0f, -1.0f, 0.0f, 0.5f, 0.5f, 0.5f, 30.0f)', kind: 'Api', detail: 'bool (ox, oy, oz, dx, dy, dz, hx, hy, hz, maxDist)' },
  { label: 'Physics.CapsuleCast', insertText: 'Physics.CapsuleCast(0.0f, 2.0f, 0.0f, 0.0f, -1.0f, 0.0f, 0.4f, 1.8f, 30.0f)', kind: 'Api', detail: 'bool (ox, oy, oz, dx, dy, dz, radius, height, maxDist)' },
  { label: 'Physics.OverlapSphere', insertText: 'Physics.OverlapSphere(0.0f, 0.0f, 0.0f, 5.0f)', kind: 'Api', detail: 'int (cx, cy, cz, radius)' },
  { label: 'Physics.OverlapBox', insertText: 'Physics.OverlapBox(0.0f, 0.0f, 0.0f, 2.0f, 2.0f, 2.0f)', kind: 'Api', detail: 'int (cx, cy, cz, hx, hy, hz)' },
  { label: 'Object.FindWithTag', insertText: 'Object.FindWithTag("Player")', kind: 'Api', detail: 'string (string tag)' },
  { label: 'SceneManager.LoadSceneAdditive', insertText: 'SceneManager.LoadSceneAdditive("SubLevel.orvexscene");', kind: 'Api', detail: '(string sceneName)' },
  { label: 'Netcode.SendServerRpc', insertText: 'Netcode.SendServerRpc("FireWeapon", "slot=1");', kind: 'Api', detail: '(string rpcMethod, string payload)' },
  { label: 'Netcode.SendClientRpc', insertText: 'Netcode.SendClientRpc("SpawnImpact", "hit=true");', kind: 'Api', detail: '(string rpcMethod, string payload)' },
  { label: 'Input.GetKey', insertText: 'Input.GetKey("W")', kind: 'Api', detail: 'bool (string key)' },
  { label: 'Input.GetKeyDown', insertText: 'Input.GetKeyDown("Space")', kind: 'Api', detail: 'bool (string key)' },
  { label: 'Animator.Play', insertText: 'Animator.Play("Run");', kind: 'Api', detail: '(string stateOrClip)' },
  { label: 'Animator.SetFloat', insertText: 'Animator.SetFloat("Speed", 1.0f);', kind: 'Api', detail: '(string param, float value)' },
  { label: 'Animator.SetBool', insertText: 'Animator.SetBool("IsGrounded", true);', kind: 'Api', detail: '(string param, bool value)' },
  { label: 'Animator.SetTrigger', insertText: 'Animator.SetTrigger("Attack");', kind: 'Api', detail: '(string triggerName)' },
  { label: 'NavMeshAgent.SetDestination', insertText: 'NavMeshAgent.SetDestination(0.0f, 0.0f, 0.0f);', kind: 'Api', detail: '(float x, float y, float z)' },
  { label: 'AudioSource.Play', insertText: 'AudioSource.Play();', kind: 'Api', detail: 'Play attached AudioSource' },
  { label: 'UI.SetText', insertText: 'UI.SetText("HUD_Label", "Score: 100");', kind: 'Api', detail: '(string widgetName, string text)' },
  { label: 'UI.GetText', insertText: 'UI.GetText("HUD_Label")', kind: 'Api', detail: 'string (string widgetName)' },
  { label: 'UI.SetProgress', insertText: 'UI.SetProgress("HUD_Bar", 0.75f);', kind: 'Api', detail: '(string widgetName, float 0..1)' },
  { label: 'UI.SetSliderValue', insertText: 'UI.SetSliderValue("HUD_Slider", 50.0f);', kind: 'Api', detail: '(string widgetName, float value)' },
  { label: 'UI.GetSliderValue', insertText: 'UI.GetSliderValue("HUD_Slider")', kind: 'Api', detail: 'float (string widgetName)' },
  { label: 'UI.SetChecked', insertText: 'UI.SetChecked("HUD_Checkbox", true);', kind: 'Api', detail: '(string widgetName, bool checked)' },
  { label: 'UI.GetChecked', insertText: 'UI.GetChecked("HUD_Checkbox")', kind: 'Api', detail: 'bool (string widgetName)' },
  { label: 'UI.SetImage', insertText: 'UI.SetImage("HUD_Icon", "Textures/icon.png");', kind: 'Api', detail: '(string widgetName, string assetPath)' },
  { label: 'UI.SetOpacity', insertText: 'UI.SetOpacity("HUD_Panel", 0.85f);', kind: 'Api', detail: '(string widgetName, float 0..1)' },
  { label: 'UI.SetAnchoredPosition', insertText: 'UI.SetAnchoredPosition("HUD_Panel", 24.0f, 16.0f);', kind: 'Api', detail: '(string widgetName, float x, float y)' },
  { label: 'UI.SetSize', insertText: 'UI.SetSize("HUD_Panel", 220.0f, 64.0f);', kind: 'Api', detail: '(string widgetName, float width, float height)' },
  { label: 'UI.PlayAnimation', insertText: 'UI.PlayAnimation("HUD_Panel", "FadeIn");', kind: 'Api', detail: '(string widgetName, string clipName)' },
  { label: 'UI.StopAnimation', insertText: 'UI.StopAnimation("HUD_Panel");', kind: 'Api', detail: '(string widgetName)' },
  { label: 'OrvexUI.SetText', insertText: 'OrvexUI.SetText("HUD_Label", "Score: 100");', kind: 'Api', detail: '(string widgetName, string text)' },
  { label: 'OrvexUI.SetProgress', insertText: 'OrvexUI.SetProgress("HUD_Bar", 0.75f);', kind: 'Api', detail: '(string widgetName, float 0..1)' },
  { label: 'OrvexUI.SetColor', insertText: 'OrvexUI.SetColor("HUD_Bar", 0.9f, 0.2f, 0.2f);', kind: 'Api', detail: '(string widgetName, float r, float g, float b)' },
  { label: 'OrvexUI.SetActive', insertText: 'OrvexUI.SetActive("HUD_Panel", true);', kind: 'Api', detail: '(string widgetName, bool active)' },
  { label: 'EventBus.Emit', insertText: 'EventBus.Emit("EventName", "payload");', kind: 'Api', detail: '(string eventName, string payload)' },
  { label: 'Lighting.SetTimeOfDay', insertText: 'Lighting.SetTimeOfDay(14.5f);', kind: 'Api', detail: '(float hours0to24)' },
  { label: 'Mathf.Sin', insertText: 'Mathf.Sin(Time.ElapsedTime)', kind: 'Api', detail: 'float (float rad)' },
  { label: 'Mathf.Lerp', insertText: 'Mathf.Lerp(a, b, dt)', kind: 'Api', detail: 'float (float a, float b, float t)' },
  { label: 'Mathf.Clamp', insertText: 'Mathf.Clamp(val, 0.0f, 1.0f)', kind: 'Api', detail: 'float (float v, float min, float max)' },
  { label: 'Debug.Log', insertText: 'Debug.Log("Message");', kind: 'Api', detail: '(string message)' },
  { label: 'Time.DeltaTime', insertText: 'Time.DeltaTime', kind: 'Api', detail: 'float frame delta seconds' },
  { label: 'Time.ElapsedTime', insertText: 'Time.ElapsedTime', kind: 'Api', detail: 'float elapsed runtime seconds' },
  { label: 'OnAwake', insertText: 'public override void OnAwake()\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Called before OnStart on entity spawn' },
  { label: 'OnStart', insertText: 'public override void OnStart()\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Called on first frame' },
  { label: 'OnUpdate', insertText: 'public override void OnUpdate(float dt)\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Called every render frame' },
  { label: 'OnFixedUpdate', insertText: 'public override void OnFixedUpdate(float fixedDt)\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Called every fixed physics tick' },
  { label: 'OnLateUpdate', insertText: 'public override void OnLateUpdate(float dt)\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Called after update & animation pass' },
  { label: 'OnDestroy', insertText: 'public override void OnDestroy()\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Called when entity is destroyed or Play stops' },
  { label: 'OnCollisionEnter', insertText: 'public override void OnCollisionEnter(string otherName)\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Physics collision enter callback' },
  { label: 'OnTriggerEnter', insertText: 'public override void OnTriggerEnter(string otherName)\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Physics trigger enter callback' },
  { label: 'IEnumerator Coroutine', insertText: 'private IEnumerator PulseSequence()\n    {\n        yield return new WaitForSeconds(0.5f);\n        Debug.Log("Step complete");\n    }', kind: 'Lifecycle', detail: 'Multi-step coroutine with WaitForSeconds' },
  { label: 'async Task', insertText: 'private async Task DelayedAction()\n    {\n        await WaitForSeconds(0.5f);\n        Debug.Log("Async resumed while entity alive");\n    }', kind: 'Lifecycle', detail: 'Entity-lifetime scoped async/await' },
  { label: '[SerializeField]', insertText: '[SerializeField]\n    private float Speed = 5.0f;', kind: 'Attribute', detail: 'Expose field to Inspector' },
  { label: '[Test]', insertText: '[Test]\n    public void TestBehavior()\n    {\n        Assert.IsTrue(true);\n    }', kind: 'Attribute', detail: 'Mark method for C# Test Runner' },
  { label: 'Assert.AreEqual', insertText: 'Assert.AreEqual(expected, actual);', kind: 'Api', detail: '(object expected, object actual)' },
  { label: 'Assert.IsTrue', insertText: 'Assert.IsTrue(condition);', kind: 'Api', detail: '(bool condition)' },
];

const DEFAULT_CSHARP_LIBRARY: Record<string, string> = {
  HeroController: `using ORVEX;

public class HeroController : OrvexBehaviour
{
    [SerializeField]
    private float MoveSpeed = 5.5f;

    [SerializeField]
    private float SpinSpeed = 45.0f;

    public override void OnStart()
    {
        Debug.Log("HeroController initialized at runtime.");
    }

    public override void OnUpdate(float dt)
    {
        float forward = 0.0f;
        float strafe = 0.0f;
        if (Input.GetKey("W")) forward -= 1.0f;
        if (Input.GetKey("S")) forward += 1.0f;
        if (Input.GetKey("A")) strafe -= 1.0f;
        if (Input.GetKey("D")) strafe += 1.0f;

        if (Mathf.Abs(forward) > 0.01f || Mathf.Abs(strafe) > 0.01f)
        {
            Transform.Translate(strafe * MoveSpeed * dt, 0.0f, forward * MoveSpeed * dt);
        }

        Transform.Rotate(0.0f, SpinSpeed * dt, 0.0f);
    }

    public override void OnCollisionEnter(string otherName)
    {
        Debug.Log("HeroController collided with: " + otherName);
    }
}`,
  OrbitCameraRig: `using ORVEX;

public class OrbitCameraRig : OrvexBehaviour
{
    public float BobAmplitude = 0.35f;

    public override void OnStart()
    {
        Debug.Log("OrbitCameraRig active.");
    }

    public override void OnUpdate(float dt)
    {
        float t = Time.ElapsedTime * 0.85f;
        float bob = Mathf.Sin(t * 2.0f) * BobAmplitude * dt;
        Transform.Translate(0.0f, bob, 0.0f);
        Transform.Rotate(0.0f, 18.0f * dt, 0.0f);
    }
}`,
  BuoyantCrate: `using ORVEX;

public class BuoyantCrate : OrvexBehaviour
{
    public float ImpulseBoost = 1.4f;

    public override void OnStart()
    {
        Debug.Log("BuoyantCrate spawned on dynamic ocean wave field.");
    }

    public override void OnUpdate(float dt)
    {
        float sway = Mathf.Sin(Time.ElapsedTime * 1.6f) * 14.0f * dt;
        Transform.Rotate(0.0f, sway, 0.0f);
    }

    public override void OnCollisionEnter(string otherName)
    {
        Rigidbody.AddForce(0.0f, ImpulseBoost, 0.0f);
        Debug.Log("BuoyantCrate impact rebound from " + otherName);
    }
}`,
  TriggerBeacon: `using ORVEX;

public class TriggerBeacon : OrvexBehaviour
{
    public override void OnStart()
    {
        Debug.Log("TriggerBeacon sentinel armed.");
    }

    public override void OnUpdate(float dt)
    {
        float pulse = Mathf.Sin(Time.ElapsedTime * 2.4f) * 0.25f * dt;
        Transform.Rotate(0.0f, 62.0f * dt, 0.0f);
        Transform.Translate(0.0f, pulse, 0.0f);
    }

    public override void OnTriggerEnter(string otherName)
    {
        EventBus.Emit("BeaconActivated", otherName);
        Debug.Log("TriggerBeacon activated by: " + otherName);
    }
}`,
};

function tokenize(source: string): { tokens: Token[]; diagnostics: CSharpDiagnostic[] } {
  const tokens: Token[] = [];
  const diagnostics: CSharpDiagnostic[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const advance = (n = 1) => {
    for (let k = 0; k < n && i < source.length; k++) {
      if (source[i] === '\n') {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
      i += 1;
    }
  };

  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      advance();
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') advance();
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      advance(2);
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) advance();
      if (i < source.length) advance(2);
      continue;
    }

    const tokLine = line;
    const tokCol = col;

    if (ch === '"') {
      advance();
      let str = '';
      while (i < source.length && source[i] !== '"') {
        if (source[i] === '\\' && i + 1 < source.length) {
          advance();
        }
        str += source[i];
        advance();
      }
      if (source[i] !== '"') {
        diagnostics.push({ line: tokLine, column: tokCol, message: 'Unterminated string literal' });
      } else {
        advance();
      }
      tokens.push({ kind: 'String', text: str, line: tokLine, column: tokCol });
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      let num = '';
      while (i < source.length && /[0-9.]/.test(source[i])) {
        num += source[i];
        advance();
      }
      if (source[i] === 'f' || source[i] === 'F') advance();
      tokens.push({ kind: 'Number', text: num, line: tokLine, column: tokCol });
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < source.length && /[a-zA-Z0-9_]/.test(source[i])) {
        ident += source[i];
        advance();
      }
      tokens.push({ kind: 'Identifier', text: ident, line: tokLine, column: tokCol });
      continue;
    }

    const two = source.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '++', '--', '=>'].includes(two)) {
      tokens.push({ kind: 'Symbol', text: two, line: tokLine, column: tokCol });
      advance(2);
      continue;
    }

    if ('{}();,.:+-*/<>!=[]'.includes(ch)) {
      tokens.push({ kind: 'Symbol', text: ch, line: tokLine, column: tokCol });
      advance();
      continue;
    }

    diagnostics.push({ line: tokLine, column: tokCol, message: `Unexpected character '${ch}'` });
    advance();
  }

  tokens.push({ kind: 'EndOfFile', text: '', line, column: col });
  return { tokens, diagnostics };
}

class Parser {
  private pos = 0;
  public readonly diagnostics: CSharpDiagnostic[] = [];

  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private next(): Token {
    const t = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos += 1;
    return t;
  }

  private match(text: string): boolean {
    if (this.peek().text === text) {
      this.next();
      return true;
    }
    return false;
  }

  private expect(text: string, err: string): Token {
    const t = this.peek();
    if (t.text !== text) {
      this.diagnostics.push({
        line: t.line,
        column: t.column,
        message: `${err} (got '${t.text || 'EOF'}')`,
      });
      return t;
    }
    return this.next();
  }

  public parseClassFile(): CompiledClass | null {
    while (this.peek().text === 'using' || this.peek().text === 'namespace') {
      if (this.peek().text === 'using') {
        while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ';') this.next();
        this.match(';');
      } else {
        this.next();
        while (this.peek().kind !== 'EndOfFile' && this.peek().text !== '{') this.next();
        this.match('{');
      }
    }

    // Optional class attributes like [Serializable]
    while (this.match('[')) {
      while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ']') this.next();
      this.match(']');
    }

    while (['public', 'private', 'protected', 'internal', 'sealed', 'partial'].includes(this.peek().text)) {
      this.next();
    }

    if (!this.match('class')) {
      const t = this.peek();
      this.diagnostics.push({ line: t.line, column: t.column, message: "Expected 'class' declaration" });
      return null;
    }

    const nameTok = this.next();
    if (nameTok.kind !== 'Identifier') {
      this.diagnostics.push({ line: nameTok.line, column: nameTok.column, message: 'Expected class identifier' });
      return null;
    }
    const className = nameTok.text;

    let baseClassName: string | undefined;
    if (this.match(':')) {
      const baseTok = this.peek();
      if (baseTok.kind === 'Identifier') {
        baseClassName = baseTok.text;
      }
      while (this.peek().kind !== 'EndOfFile' && this.peek().text !== '{') this.next();
    }

    this.expect('{', "Expected '{' to open class body");

    const fields: FieldDecl[] = [];
    const methods = new Map<string, MethodDecl>();

    while (this.peek().kind !== 'EndOfFile' && this.peek().text !== '}') {
      let hasSerializeField = false;
      let isTestMethod = false;
      while (this.match('[')) {
        const attrTokens: string[] = [];
        while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ']') {
          attrTokens.push(this.next().text);
        }
        this.match(']');
        if (attrTokens.some((a) => a === 'SerializeField' || a === 'Header' || a === 'Range')) {
          hasSerializeField = true;
        }
        if (attrTokens.some((a) => a === 'Test' || a === 'Fact')) {
          isTestMethod = true;
        }
      }

      let isPublic = false;
      let isAsyncMethod = false;
      while (
        ['public', 'private', 'protected', 'internal', 'override', 'virtual', 'static', 'readonly', 'async'].includes(
          this.peek().text,
        )
      ) {
        const mod = this.next().text;
        if (mod === 'public') isPublic = true;
        if (mod === 'async') isAsyncMethod = true;
      }
      if (this.peek().text === '}') break;

      const typeOrVoid = this.next();
      let typeLabel = typeOrVoid.text;
      if (this.peek().text === '<') {
        typeLabel += this.consumeGenericSuffix();
      }
      if (this.peek().text === '[' && this.peek(1).text === ']') {
        this.next();
        this.next();
        typeLabel += '[]';
      }
      const memberNameTok = this.next();
      if (memberNameTok.kind !== 'Identifier') {
        this.diagnostics.push({
          line: memberNameTok.line,
          column: memberNameTok.column,
          message: `Invalid member declaration near '${typeLabel}'`,
        });
        break;
      }

      if (this.peek().text === '(') {
        this.next(); // (
        const params: string[] = [];
        while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ')') {
          this.next(); // param type
          if (this.peek().text === '<') this.consumeGenericSuffix();
          if (this.peek().text === '[' && this.peek(1).text === ']') {
            this.next();
            this.next();
          }
          if (this.peek().kind === 'Identifier') {
            params.push(this.next().text);
          }
          if (!this.match(',')) break;
        }
        this.expect(')', "Expected ')' after parameter list");
        const body = this.parseBlock();
        methods.set(memberNameTok.text, {
          name: memberNameTok.text,
          returnType: typeLabel,
          params,
          body,
          isTest: isTestMethod,
          isAsync: isAsyncMethod || typeLabel === 'Task' || typeLabel.startsWith('Task<'),
          isCoroutine: typeLabel === 'IEnumerator',
        });
      } else {
        let def: number | string | boolean =
          typeLabel === 'bool' ? false : typeLabel === 'string' ? '' : 0;
        if (this.match('=')) {
          const valExpr = this.parseExpression();
          if (valExpr.type === 'Number') def = valExpr.value;
          else if (valExpr.type === 'String') def = valExpr.value;
          else if (valExpr.type === 'Bool') def = valExpr.value;
          else if (valExpr.type === 'Unary' && valExpr.op === '-' && valExpr.right.type === 'Number') {
            def = -valExpr.right.value;
          }
        }
        this.expect(';', "Expected ';' after field declaration");
        fields.push({
          name: memberNameTok.text,
          fieldType: typeLabel,
          defaultValue: def,
          serializedAttribute: hasSerializeField,
          isPublic,
        });
      }
    }

    this.expect('}', "Expected '}' to close class body");
    return {
      className,
      baseClassName,
      ownFields: fields.map((f) => ({ ...f })),
      ownMethods: new Map(methods),
      fields,
      methods,
      jsSource: '',
      jsMethods: new Map(),
    };
  }

  private consumeGenericSuffix(): string {
    if (this.peek().text !== '<') return '';
    let out = '';
    let depth = 0;
    while (this.peek().kind !== 'EndOfFile') {
      const tok = this.next();
      out += tok.text;
      if (tok.text === '<') depth += 1;
      else if (tok.text === '>') {
        depth -= 1;
        if (depth <= 0) break;
      }
    }
    return out;
  }

  private isGenericTypeVarDecl(): boolean {
    if (this.peek().kind !== 'Identifier') return false;
    let offset = 1;
    if (this.peek(offset).text === '<') {
      let depth = 0;
      while (offset < 32) {
        const tok = this.peek(offset);
        if (tok.kind === 'EndOfFile') return false;
        if (tok.text === '<') depth += 1;
        else if (tok.text === '>') {
          depth -= 1;
          if (depth === 0) {
            offset += 1;
            break;
          }
        }
        offset += 1;
      }
      return this.peek(offset).kind === 'Identifier';
    }
    if (this.peek(1).text === '[' && this.peek(2).text === ']' && this.peek(3).kind === 'Identifier') {
      return true;
    }
    return false;
  }

  private parseBlock(): StmtNode {
    const openTok = this.expect('{', "Expected '{'");
    const statements: StmtNode[] = [];
    while (this.peek().kind !== 'EndOfFile' && this.peek().text !== '}') {
      statements.push(this.parseStatement());
    }
    this.expect('}', "Expected '}'");
    return { type: 'Block', line: openTok.line, statements };
  }

  private parseStatement(): StmtNode {
    const t = this.peek();
    if (t.text === '{') return this.parseBlock();

    if (t.text === 'if') {
      this.next();
      this.expect('(', "Expected '(' after if");
      const condition = this.parseExpression();
      this.expect(')', "Expected ')' after if condition");
      const thenBranch = this.parseStatement();
      const elseBranch = this.match('else') ? this.parseStatement() : null;
      return { type: 'If', line: t.line, condition, thenBranch, elseBranch };
    }

    if (t.text === 'while') {
      this.next();
      this.expect('(', "Expected '(' after while");
      const condition = this.parseExpression();
      this.expect(')', "Expected ')' after while condition");
      const body = this.parseStatement();
      return { type: 'While', line: t.line, condition, body };
    }

    if (t.text === 'for') {
      this.next();
      this.expect('(', "Expected '(' after for");
      const init = this.peek().text === ';' ? (this.next(), null) : this.parseStatement();
      const condition = this.peek().text === ';' ? null : this.parseExpression();
      this.expect(';', "Expected ';' after for condition");
      const step = this.peek().text === ')' ? null : this.parseInlineStep();
      this.expect(')', "Expected ')' after for header");
      const body = this.parseStatement();
      return { type: 'For', line: t.line, init, condition, step, body };
    }

    if (t.text === 'yield' && this.peek(1).text === 'return') {
      this.next();
      this.next();
      const value = this.peek().text === ';' || this.peek().text === 'null'
        ? (this.peek().text === 'null' ? (this.next(), null) : null)
        : this.parseExpression();
      this.expect(';', "Expected ';' after yield return");
      return { type: 'YieldReturn', line: t.line, value };
    }

    if (t.text === 'return') {
      this.next();
      const value = this.peek().text === ';' ? null : this.parseExpression();
      this.expect(';', "Expected ';' after return");
      return { type: 'Return', line: t.line, value };
    }

    if (
      (['float', 'int', 'double', 'bool', 'string', 'var'].includes(t.text) &&
        this.peek(1).kind === 'Identifier') ||
      this.isGenericTypeVarDecl()
    ) {
      this.next();
      if (this.peek().text === '<') this.consumeGenericSuffix();
      if (this.peek().text === '[' && this.peek(1).text === ']') {
        this.next();
        this.next();
      }
      const name = this.next().text;
      let init: ExprNode | null = null;
      if (this.match('=')) {
        init = this.parseExpression();
      }
      this.expect(';', "Expected ';' after variable declaration");
      return { type: 'VarDecl', line: t.line, name, init };
    }

    if (t.kind === 'Identifier' && this.peek(1).text === '[') {
      const savedPos = this.pos;
      const name = this.next().text;
      this.next(); // [
      const idxExpr = this.parseExpression();
      if (this.match(']') && ['=', '+=', '-=', '*=', '/='].includes(this.peek().text)) {
        const op = this.next().text;
        const val = this.parseExpression();
        this.expect(';', "Expected ';' after index assignment");
        return { type: 'IndexAssign', line: t.line, name, index: idxExpr, op, value: val };
      }
      this.pos = savedPos;
    }

    if (t.kind === 'Identifier' && ['=', '+=', '-=', '*=', '/='].includes(this.peek(1).text)) {
      const name = this.next().text;
      const op = this.next().text;
      const value = this.parseExpression();
      this.expect(';', "Expected ';' after assignment");
      return { type: 'Assign', line: t.line, name, op, value };
    }

    if (t.kind === 'Identifier' && (this.peek(1).text === '++' || this.peek(1).text === '--')) {
      const name = this.next().text;
      const sym = this.next().text;
      this.expect(';', "Expected ';'");
      return { type: 'Assign', line: t.line, name, op: sym === '++' ? '+=' : '-=', value: { type: 'Number', value: 1 } };
    }

    const expr = this.parseExpression();
    this.expect(';', "Expected ';'");
    return { type: 'Expr', line: t.line, expr };
  }

  private parseInlineStep(): StmtNode {
    const t = this.peek();
    if (t.kind === 'Identifier' && (this.peek(1).text === '++' || this.peek(1).text === '--')) {
      const name = this.next().text;
      const sym = this.next().text;
      return { type: 'Assign', line: t.line, name, op: sym === '++' ? '+=' : '-=', value: { type: 'Number', value: 1 } };
    }
    if (t.kind === 'Identifier' && ['=', '+=', '-=', '*=', '/='].includes(this.peek(1).text)) {
      const name = this.next().text;
      const op = this.next().text;
      const value = this.parseExpression();
      return { type: 'Assign', line: t.line, name, op, value };
    }
    return { type: 'Expr', line: t.line, expr: this.parseExpression() };
  }

  public parseStandaloneExpression(): ExprNode {
    return this.parseExpression();
  }

  private parseExpression(): ExprNode {
    if (this.peek().kind === 'Identifier' && this.peek(1).text === '=>') {
      const pName = this.next().text;
      this.next(); // =>
      const body = this.parseExpression();
      return { type: 'Lambda', params: [pName], body };
    }
    if (this.peek().text === '(') {
      const saved = this.pos;
      this.next();
      const params: string[] = [];
      let validLambda = true;
      while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ')') {
        if (this.peek().kind === 'Identifier') {
          params.push(this.next().text);
          if (!this.match(',')) break;
        } else {
          validLambda = false;
          break;
        }
      }
      if (validLambda && this.match(')') && this.match('=>')) {
        const body = this.parseExpression();
        return { type: 'Lambda', params, body };
      }
      this.pos = saved;
    }
    return this.parseLogicalOr();
  }

  private parseLogicalOr(): ExprNode {
    let left = this.parseLogicalAnd();
    while (this.peek().text === '||') {
      const op = this.next().text;
      left = { type: 'Binary', op, left, right: this.parseLogicalAnd() };
    }
    return left;
  }

  private parseLogicalAnd(): ExprNode {
    let left = this.parseEquality();
    while (this.peek().text === '&&') {
      const op = this.next().text;
      left = { type: 'Binary', op, left, right: this.parseEquality() };
    }
    return left;
  }

  private parseEquality(): ExprNode {
    let left = this.parseComparison();
    while (this.peek().text === '==' || this.peek().text === '!=') {
      const op = this.next().text;
      left = { type: 'Binary', op, left, right: this.parseComparison() };
    }
    return left;
  }

  private parseComparison(): ExprNode {
    let left = this.parseTerm();
    while (['<', '>', '<=', '>='].includes(this.peek().text)) {
      const op = this.next().text;
      left = { type: 'Binary', op, left, right: this.parseTerm() };
    }
    return left;
  }

  private parseTerm(): ExprNode {
    let left = this.parseFactor();
    while (this.peek().text === '+' || this.peek().text === '-') {
      const op = this.next().text;
      left = { type: 'Binary', op, left, right: this.parseFactor() };
    }
    return left;
  }

  private parseFactor(): ExprNode {
    let left = this.parseUnary();
    while (this.peek().text === '*' || this.peek().text === '/') {
      const op = this.next().text;
      left = { type: 'Binary', op, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): ExprNode {
    if (this.peek().text === 'await') {
      this.next();
      return { type: 'Await', expr: this.parseUnary() };
    }
    if (this.peek().text === '-' || this.peek().text === '!') {
      const op = this.next().text;
      return { type: 'Unary', op, right: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ExprNode {
    const t = this.peek();
    let expr: ExprNode | null = null;
    if (t.kind === 'Number') {
      this.next();
      expr = { type: 'Number', value: parseFloat(t.text) || 0 };
    } else if (t.kind === 'String') {
      this.next();
      expr = { type: 'String', value: t.text };
    } else if (t.text === 'true' || t.text === 'false') {
      this.next();
      expr = { type: 'Bool', value: t.text === 'true' };
    } else if (t.text === 'new') {
      this.next();
      const typeTok = this.next();
      let fullType = typeTok.text;
      if (this.peek().text === '<') {
        fullType += this.consumeGenericSuffix();
      }
      const args: ExprNode[] = [];
      if (this.match('(')) {
        while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ')') {
          args.push(this.parseExpression());
          if (!this.match(',')) break;
        }
        this.expect(')', "Expected ')' after new(...) arguments");
      }
      const initializers: ExprNode[] = [];
      if (this.match('{')) {
        while (this.peek().kind !== 'EndOfFile' && this.peek().text !== '}') {
          initializers.push(this.parseExpression());
          if (!this.match(',')) break;
        }
        this.expect('}', "Expected '}' after collection initializer");
      }
      expr = {
        type: 'New',
        typeName: fullType,
        args,
        ...(initializers.length > 0 ? { initializers } : {}),
      };
    } else if (this.match('(')) {
      const inner = this.parseExpression();
      this.expect(')', "Expected ')'");
      expr = inner;
    } else if (t.kind === 'Identifier') {
      const identName = this.next().text;
      if (this.match('(')) {
        const args: ExprNode[] = [];
        while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ')') {
          args.push(this.parseExpression());
          if (!this.match(',')) break;
        }
        this.expect(')', "Expected ')'");
        expr = { type: 'Call', target: null, method: identName, args };
      } else {
        expr = { type: 'Ident', name: identName };
      }
    }

    if (!expr) {
      this.diagnostics.push({ line: t.line, column: t.column, message: `Unexpected token '${t.text || 'EOF'}'` });
      this.next();
      return { type: 'Number', value: 0 };
    }

    const staticApiTargets = new Set([
      'Transform',
      'Rigidbody',
      'Physics',
      'Mathf',
      'Input',
      'Debug',
      'Assert',
      'UI',
      'OrvexUI',
      'Audio',
      'AudioSource',
      'VideoPlayer',
      'Light',
      'Lighting',
      'Prefab',
      'Object',
      'NavMeshAgent',
      'Animator',
      'SceneManager',
      'EventBus',
      'Netcode',
      'Coroutine',
      'Task',
      'base',
    ]);
    const staticIdentPrefixes = new Set([
      'Time',
      'Transform',
      'Transform.Position',
      'Physics',
      'Mathf',
    ]);

    while (true) {
      if (this.match('.')) {
        const memberTok = this.next();
        if (this.match('(')) {
          const args: ExprNode[] = [];
          while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ')') {
            args.push(this.parseExpression());
            if (!this.match(',')) break;
          }
          this.expect(')', "Expected ')'");
          if (expr.type === 'Ident' && staticApiTargets.has(expr.name)) {
            expr = { type: 'Call', target: expr.name, method: memberTok.text, args };
          } else {
            expr = { type: 'MethodCall', object: expr, method: memberTok.text, args };
          }
        } else if (expr.type === 'Ident' && staticIdentPrefixes.has(expr.name)) {
          expr = { type: 'Ident', name: `${expr.name}.${memberTok.text}` };
        } else {
          expr = { type: 'Member', object: expr, member: memberTok.text };
        }
      } else if (this.match('[')) {
        const indexExpr = this.parseExpression();
        this.expect(']', "Expected ']'");
        expr = { type: 'Index', object: expr, index: indexExpr };
      } else {
        break;
      }
    }

    return expr;
  }
}

interface ScheduledCoroutine {
  entityId: string;
  entityEpoch: number;
  className: string;
  methodName: string;
  triggerAt: number;
}

interface ActiveGeneratorCoroutine {
  entityId: string;
  entityEpoch: number;
  className: string;
  methodName: string;
  generator: Generator<unknown, unknown, unknown>;
  resumeAt: number;
}

interface EntityAsyncWaiter {
  entityId: string;
  entityEpoch: number;
  triggerAt: number;
  resolve: () => void;
  reject: (err: Error) => void;
}

export class EntityCancelledError extends Error {
  constructor(entityId: string) {
    super(`C# async task aborted: entity '${entityId}' destroyed or runtime reset.`);
    this.name = 'EntityCancelledError';
  }
}

function escapeJsStr(s: string): string {
  return JSON.stringify(s);
}

function transpileExprToJs(
  expr: ExprNode,
  localSet: Set<string>,
  fieldSet: Set<string>,
  classMethods: Map<string, MethodDecl>,
): string {
  switch (expr.type) {
    case 'Number':
      return Number.isFinite(expr.value) ? String(expr.value) : '0';
    case 'String':
      return escapeJsStr(expr.value);
    case 'Bool':
      return expr.value ? 'true' : 'false';
    case 'Ident': {
      const n = expr.name;
      if (
        n === 'Time.DeltaTime' ||
        n === 'Time.ElapsedTime' ||
        n === 'Time.Elapsed' ||
        n === 'Transform.PositionX' ||
        n === 'Transform.Position.X' ||
        n === 'Transform.PositionY' ||
        n === 'Transform.Position.Y' ||
        n === 'Transform.PositionZ' ||
        n === 'Transform.Position.Z' ||
        n === 'Physics.Hit' ||
        n === 'Physics.HitEntity' ||
        n === 'Physics.HitDistance' ||
        n === 'Physics.lastHitDistance' ||
        n === 'Physics.HitX' ||
        n === 'Physics.HitY' ||
        n === 'Physics.HitZ' ||
        n === 'Mathf.Deg2Rad' ||
        n === 'Mathf.Rad2Deg'
      ) {
        return `ctx.getBuiltin(${escapeJsStr(n)})`;
      }
      if (localSet.has(n)) return n;
      if (fieldSet.has(n)) return `ctx.getField(${escapeJsStr(n)})`;
      return `ctx.getVar(${escapeJsStr(n)})`;
    }
    case 'Unary':
      return `(${expr.op}(${transpileExprToJs(expr.right, localSet, fieldSet, classMethods)}))`;
    case 'Binary':
      if (expr.op === '/') {
        const l = transpileExprToJs(expr.left, localSet, fieldSet, classMethods);
        const r = transpileExprToJs(expr.right, localSet, fieldSet, classMethods);
        return `ctx.safeDiv(${l}, ${r})`;
      }
      return `(${transpileExprToJs(expr.left, localSet, fieldSet, classMethods)} ${expr.op} ${transpileExprToJs(expr.right, localSet, fieldSet, classMethods)})`;
    case 'Await':
      return `(await (${transpileExprToJs(expr.expr, localSet, fieldSet, classMethods)}))`;
    case 'New': {
      const argsJs = expr.args.map((a) => transpileExprToJs(a, localSet, fieldSet, classMethods)).join(', ');
      if (expr.typeName === 'WaitForSeconds') {
        return `ctx.waitForSeconds(${argsJs || '0'})`;
      }
      const initJs = (expr.initializers ?? []).map((a) => transpileExprToJs(a, localSet, fieldSet, classMethods)).join(', ');
      return `ctx.newObject(${escapeJsStr(expr.typeName)}, [${argsJs}], [${initJs}])`;
    }
    case 'Call': {
      const argsJs = expr.args.map((a) => transpileExprToJs(a, localSet, fieldSet, classMethods)).join(', ');
      if (expr.target === null) {
        if (expr.method === 'StartCoroutine') {
          if (expr.args.length === 1 && expr.args[0]?.type === 'Call' && expr.args[0].target === null) {
            return `ctx.startCoroutine(${escapeJsStr(expr.args[0].method)}, 0)`;
          }
          return `ctx.startCoroutine(${argsJs})`;
        }
        if (expr.method === 'WaitForSeconds') {
          return `ctx.waitForSeconds(${argsJs || '0'})`;
        }
        if (classMethods.has(expr.method)) {
          return `ctx.invokeSelf(${escapeJsStr(expr.method)}, [${argsJs}])`;
        }
      }
      return `ctx.callApi(${escapeJsStr(expr.target ?? '')}, ${escapeJsStr(expr.method)}, [${argsJs}])`;
    }
    case 'MethodCall': {
      const objJs = transpileExprToJs(expr.object, localSet, fieldSet, classMethods);
      const argsJs = expr.args.map((a) => transpileExprToJs(a, localSet, fieldSet, classMethods)).join(', ');
      return `ctx.callObjMethod(${objJs}, ${escapeJsStr(expr.method)}, [${argsJs}])`;
    }
    case 'Member': {
      const objJs = transpileExprToJs(expr.object, localSet, fieldSet, classMethods);
      return `ctx.getObjMember(${objJs}, ${escapeJsStr(expr.member)})`;
    }
    case 'Index': {
      const objJs = transpileExprToJs(expr.object, localSet, fieldSet, classMethods);
      const idxJs = transpileExprToJs(expr.index, localSet, fieldSet, classMethods);
      return `ctx.getObjIndex(${objJs}, ${idxJs})`;
    }
    case 'Lambda': {
      const scopedLocals = new Set(localSet);
      for (const p of expr.params) scopedLocals.add(p);
      const bodyJs = transpileExprToJs(expr.body, scopedLocals, fieldSet, classMethods);
      return `((${expr.params.join(', ')}) => (${bodyJs}))`;
    }
  }
}

function transpileStmtToJs(
  stmt: StmtNode,
  localSet: Set<string>,
  fieldSet: Set<string>,
  classMethods: Map<string, MethodDecl>,
  indent = '  ',
): string {
  switch (stmt.type) {
    case 'Block':
      return `${indent}{\n${stmt.statements.map((s) => transpileStmtToJs(s, localSet, fieldSet, classMethods, `${indent}  `)).join('\n')}\n${indent}}`;
    case 'VarDecl': {
      localSet.add(stmt.name);
      const initJs = stmt.init ? transpileExprToJs(stmt.init, localSet, fieldSet, classMethods) : '0';
      return `${indent}let ${stmt.name} = ${initJs};`;
    }
    case 'Assign': {
      const valJs = transpileExprToJs(stmt.value, localSet, fieldSet, classMethods);
      if (localSet.has(stmt.name)) {
        if (stmt.op === '/=') return `${indent}${stmt.name} = ctx.safeDiv(${stmt.name}, ${valJs});`;
        return `${indent}${stmt.name} ${stmt.op} ${valJs};`;
      }
      return `${indent}ctx.assignVar(${escapeJsStr(stmt.name)}, ${escapeJsStr(stmt.op)}, ${valJs});`;
    }
    case 'IndexAssign': {
      const targetExpr = localSet.has(stmt.name)
        ? stmt.name
        : `ctx.getVar(${escapeJsStr(stmt.name)})`;
      const idxJs = transpileExprToJs(stmt.index, localSet, fieldSet, classMethods);
      const valJs = transpileExprToJs(stmt.value, localSet, fieldSet, classMethods);
      return `${indent}ctx.setObjIndex(${targetExpr}, ${idxJs}, ${escapeJsStr(stmt.op)}, ${valJs});`;
    }
    case 'Expr':
      return `${indent}${transpileExprToJs(stmt.expr, localSet, fieldSet, classMethods)};`;
    case 'If': {
      const condJs = transpileExprToJs(stmt.condition, localSet, fieldSet, classMethods);
      const thenJs = transpileStmtToJs(stmt.thenBranch, localSet, fieldSet, classMethods, `${indent}  `);
      const elseJs = stmt.elseBranch
        ? `\n${indent}else\n${transpileStmtToJs(stmt.elseBranch, localSet, fieldSet, classMethods, `${indent}  `)}`
        : '';
      return `${indent}if (${condJs})\n${thenJs}${elseJs}`;
    }
    case 'While': {
      const condJs = transpileExprToJs(stmt.condition, localSet, fieldSet, classMethods);
      const bodyJs = transpileStmtToJs(stmt.body, localSet, fieldSet, classMethods, `${indent}  `);
      const guardVar = `_wg_${stmt.line}`;
      return `${indent}{ let ${guardVar} = 0; while ((${condJs}) && ${guardVar}++ < 2048)\n${bodyJs}\n${indent}}`;
    }
    case 'For': {
      const initJs = stmt.init ? transpileStmtToJs(stmt.init, localSet, fieldSet, classMethods, '').trim() : ';';
      const condJs = stmt.condition ? transpileExprToJs(stmt.condition, localSet, fieldSet, classMethods) : 'true';
      const stepJs = stmt.step
        ? transpileStmtToJs(stmt.step, localSet, fieldSet, classMethods, '').replace(/;\s*$/, '').trim()
        : '';
      const bodyJs = transpileStmtToJs(stmt.body, localSet, fieldSet, classMethods, `${indent}  `);
      const guardVar = `_fg_${stmt.line}`;
      return `${indent}{\n${indent}  ${initJs}\n${indent}  let ${guardVar} = 0;\n${indent}  while ((${condJs}) && ${guardVar}++ < 2048) {\n${bodyJs}\n${stepJs ? `${indent}    ${stepJs};\n` : ''}${indent}  }\n${indent}}`;
    }
    case 'YieldReturn': {
      if (!stmt.value) return `${indent}yield { type: 'nextFrame' };`;
      return `${indent}yield (${transpileExprToJs(stmt.value, localSet, fieldSet, classMethods)});`;
    }
    case 'Return':
      return stmt.value
        ? `${indent}return (${transpileExprToJs(stmt.value, localSet, fieldSet, classMethods)});`
        : `${indent}return;`;
  }
}

export function transpileCompiledClassToJs(compiled: CompiledClass): {
  jsSource: string;
  jsMethods: Map<string, JsCompiledMethodFn>;
} {
  const fieldSet = new Set(compiled.fields.map((f) => f.name));
  const jsMethods = new Map<string, JsCompiledMethodFn>();
  const sourceBlocks: string[] = [];

  for (const method of compiled.methods.values()) {
    const localSet = new Set<string>(method.params);
    const bodyJs = transpileStmtToJs(method.body, localSet, fieldSet, compiled.methods, '  ');
    const prefix = method.isCoroutine ? 'function*' : method.isAsync ? 'async function' : 'function';
    const paramsSig = ['ctx', ...method.params].join(', ');
    const fnCode = `return (${prefix} ${method.name}(${paramsSig}) {\n${bodyJs}\n});`;
    sourceBlocks.push(`${prefix} ${method.name}(${paramsSig}) {\n${bodyJs}\n}`);
    try {
      const factory = new Function(fnCode);
      const fn = factory() as JsCompiledMethodFn;
      jsMethods.set(method.name, fn);
    } catch {
      // Fallback safely to AST interpreter if JS compile rejects an edge syntax
    }
  }

  return {
    jsSource: `// Compiled from C# ${compiled.className}\n${sourceBlocks.join('\n\n')}`,
    jsMethods,
  };
}

export class CSharpWorkerSandbox {
  private worker: Worker | null = null;
  private reqCounter = 0;

  public isWorkerSupported(): boolean {
    return typeof Worker !== 'undefined' && typeof Blob !== 'undefined';
  }

  public async verifyJsInWorker(jsSource: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.isWorkerSupported()) {
      try {
        new Function(jsSource);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      }
    }
    if (!this.worker) {
      const workerCode = `self.onmessage = function(e) {
        var id = e.data.id;
        try {
          new Function(e.data.source);
          self.postMessage({ id: id, ok: true });
        } catch (err) {
          self.postMessage({ id: id, ok: false, error: String(err && err.message || err) });
        }
      };`;
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      this.worker = new Worker(url);
      URL.revokeObjectURL(url);
    }
    const id = ++this.reqCounter;
    return new Promise((resolve) => {
      const w = this.worker!;
      let settled = false;
      const finish = (result: { ok: boolean; error?: string }, terminate = false) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        w.removeEventListener('message', handler);
        w.removeEventListener('error', errHandler);
        if (terminate) {
          w.terminate();
          if (this.worker === w) this.worker = null;
        }
        resolve(result);
      };
      const timer = setTimeout(() => {
        finish({ ok: false, error: 'Script syntax verification timed out after 5000ms.' }, true);
      }, 5000);
      const handler = (ev: MessageEvent) => {
        if (ev.data?.id !== id) return;
        finish({ ok: Boolean(ev.data.ok), error: ev.data.error });
      };
      const errHandler = (ev: ErrorEvent) => {
        finish({ ok: false, error: ev.message || 'Worker execution error during verification.' }, true);
      };
      w.addEventListener('message', handler);
      w.addEventListener('error', errHandler);
      try {
        w.postMessage({ id, source: jsSource });
      } catch (err) {
        finish({ ok: false, error: (err as Error).message || 'Failed to post to worker.' }, true);
      }
    });
  }

  public dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}

export interface ScriptAudioOneShot {
  clipPath: string;
  volume: number;
  pitch?: number;
}

export class CSharpRuntime {
  private sources = new Map<string, string>();
  private classes = new Map<string, CompiledClass>();
  private awokenEntities = new Set<string>();
  private startedEntities = new Set<string>();
  private activeCollisions = new Set<string>();
  private activeTriggers = new Set<string>();
  private instanceFields = new Map<string, Map<string, number | string | boolean>>();
  private coroutines: ScheduledCoroutine[] = [];
  private generatorCoroutines: ActiveGeneratorCoroutine[] = [];
  private asyncWaiters: EntityAsyncWaiter[] = [];
  private entityEpochs = new Map<string, number>();
  private inFlightAsyncPromises: Promise<unknown>[] = [];
  private audioOneShots: ScriptAudioOneShot[] = [];
  private pendingMethodCalls: Array<{ entityId: string; methodName: string }> = [];
  private lastRaycastHit: {
    hit: boolean;
    entityName: string;
    distance: number;
    point: [number, number, number];
  } = { hit: false, entityName: '', distance: 0, point: [0, 0, 0] };
  private events: ScriptEventRecord[] = [];
  private logs: ScriptLogMessage[] = [];
  private profileMetrics = new Map<string, { calls: number; totalMs: number; maxMs: number }>();
  private workerSandbox = new CSharpWorkerSandbox();
  private currentFrameTiming = { dt: 0.016, elapsed: 0 };

  // Visual C# Debugger state
  private breakpoints = new Set<string>();
  private debugMode: CSharpDebugMode = 'idle';
  private lastPausedSnapshot: CSharpDebugSnapshot | null = null;
  private lastPausedCursor = -1;
  private resumeTargetCursor = -1;
  private execCursor = 0;
  private stepBaseDepth = 0;
  private callStack: CSharpDebugCallFrame[] = [];
  private debugListeners = new Set<(snapshot: CSharpDebugSnapshot | null) => void>();
  private rpcOutbox: CSharpNetRpcRecord[] = [];
  private hotReloadGeneration = 0;
  private pendingSceneLoads: string[] = [];
  private componentCache = new Map<string, Map<string, Record<string, unknown>>>();

  constructor() {
    for (const [cls, src] of Object.entries(DEFAULT_CSHARP_LIBRARY)) {
      this.compileScriptSource(`${cls}.cs`, src);
    }
  }

  private normalizeClassKey(classOrFile: string): string {
    return (classOrFile.split('/').pop() ?? classOrFile).replace(/\.cs$/i, '');
  }

  public setBreakpoint(classOrFile: string, line: number, enabled = true): void {
    const cls = this.normalizeClassKey(classOrFile);
    const key = `${cls}:${Math.max(1, Math.floor(line))}`;
    if (enabled) this.breakpoints.add(key);
    else this.breakpoints.delete(key);
  }

  public toggleBreakpoint(classOrFile: string, line: number): boolean {
    const cls = this.normalizeClassKey(classOrFile);
    const key = `${cls}:${Math.max(1, Math.floor(line))}`;
    if (this.breakpoints.has(key)) {
      this.breakpoints.delete(key);
      return false;
    }
    this.breakpoints.add(key);
    return true;
  }

  public hasBreakpoint(classOrFile: string, line: number): boolean {
    const cls = this.normalizeClassKey(classOrFile);
    return this.breakpoints.has(`${cls}:${Math.max(1, Math.floor(line))}`);
  }

  public getBreakpoints(): string[] {
    return Array.from(this.breakpoints).sort();
  }

  public getClassBreakpoints(classOrFile: string): number[] {
    const prefix = `${this.normalizeClassKey(classOrFile)}:`;
    return Array.from(this.breakpoints)
      .filter((k) => k.startsWith(prefix))
      .map((k) => Number(k.slice(prefix.length)))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
  }

  public clearBreakpoints(classOrFile?: string): void {
    if (!classOrFile) {
      this.breakpoints.clear();
      return;
    }
    const prefix = `${this.normalizeClassKey(classOrFile)}:`;
    for (const key of Array.from(this.breakpoints)) {
      if (key.startsWith(prefix)) this.breakpoints.delete(key);
    }
  }

  public onDebugBreak(listener: (snapshot: CSharpDebugSnapshot | null) => void): () => void {
    this.debugListeners.add(listener);
    return () => {
      this.debugListeners.delete(listener);
    };
  }

  private notifyDebugListeners(snapshot: CSharpDebugSnapshot | null): void {
    for (const listener of this.debugListeners) {
      listener(snapshot);
    }
  }

  public getDebugMode(): CSharpDebugMode {
    return this.debugMode;
  }

  public getDebugSnapshot(): CSharpDebugSnapshot | null {
    return this.lastPausedSnapshot;
  }

  public startDebugSession(): void {
    this.debugMode = 'running';
    this.lastPausedSnapshot = null;
    this.lastPausedCursor = -1;
    this.resumeTargetCursor = -1;
    this.notifyDebugListeners(null);
  }

  public continueDebug(): void {
    this.resumeTargetCursor = this.lastPausedCursor;
    this.debugMode = 'running';
    this.lastPausedSnapshot = null;
    this.notifyDebugListeners(null);
  }

  public stepOverDebug(): void {
    this.resumeTargetCursor = this.lastPausedCursor;
    this.stepBaseDepth = this.lastPausedSnapshot?.callStack.length ?? 1;
    this.debugMode = 'steppingOver';
    this.lastPausedSnapshot = null;
    this.notifyDebugListeners(null);
  }

  public stepIntoDebug(): void {
    this.resumeTargetCursor = this.lastPausedCursor;
    this.stepBaseDepth = this.lastPausedSnapshot?.callStack.length ?? 1;
    this.debugMode = 'steppingInto';
    this.lastPausedSnapshot = null;
    this.notifyDebugListeners(null);
  }

  public stopDebug(): void {
    this.debugMode = 'idle';
    this.lastPausedSnapshot = null;
    this.lastPausedCursor = -1;
    this.resumeTargetCursor = -1;
    this.callStack.length = 0;
    this.notifyDebugListeners(null);
  }

  public evalWatchExpression(expression: string): {
    ok: boolean;
    value: string;
    raw: number | string | boolean | null;
  } {
    const trimmed = expression.trim();
    if (!trimmed) return { ok: false, value: '<empty>', raw: null };
    const { tokens, diagnostics: lexErr } = tokenize(trimmed);
    if (lexErr.length > 0) {
      return { ok: false, value: lexErr[0].message, raw: null };
    }
    const parser = new Parser(tokens);
    const expr = parser.parseStandaloneExpression();
    if (parser.diagnostics.length > 0) {
      return { ok: false, value: parser.diagnostics[0].message, raw: null };
    }
    const snap = this.lastPausedSnapshot;
    const evalSimple = (node: ExprNode): number | string | boolean => {
      switch (node.type) {
        case 'Number':
          return node.value;
        case 'String':
          return node.value;
        case 'Bool':
          return node.value;
        case 'Ident': {
          if (snap) {
            if (Object.prototype.hasOwnProperty.call(snap.locals, node.name)) {
              return snap.locals[node.name];
            }
            if (Object.prototype.hasOwnProperty.call(snap.fields, node.name)) {
              return snap.fields[node.name];
            }
          }
          if (node.name === 'Physics.Hit') return this.lastRaycastHit.hit;
          if (node.name === 'Physics.HitEntity') return this.lastRaycastHit.entityName;
          if (node.name === 'Physics.HitDistance' || node.name === 'Physics.lastHitDistance') return this.lastRaycastHit.distance;
          if (node.name === 'Physics.HitX') return this.lastRaycastHit.point[0];
          if (node.name === 'Physics.HitY') return this.lastRaycastHit.point[1];
          if (node.name === 'Physics.HitZ') return this.lastRaycastHit.point[2];
          if (node.name === 'Mathf.Deg2Rad') return Math.PI / 180;
          if (node.name === 'Mathf.Rad2Deg') return 180 / Math.PI;
          return 0;
        }
        case 'Unary': {
          const r = evalSimple(node.right);
          return node.op === '-' ? -Number(r) : !Boolean(r);
        }
        case 'Binary': {
          const l = evalSimple(node.left);
          const r = evalSimple(node.right);
          if (node.op === '+' && (typeof l === 'string' || typeof r === 'string')) {
            return String(l) + String(r);
          }
          const nl = Number(l);
          const nr = Number(r);
          switch (node.op) {
            case '+': return nl + nr;
            case '-': return nl - nr;
            case '*': return nl * nr;
            case '/': return Math.abs(nr) < 1e-7 ? 0 : nl / nr;
            case '<': return nl < nr;
            case '>': return nl > nr;
            case '<=': return nl <= nr;
            case '>=': return nl >= nr;
            case '==': return l === r;
            case '!=': return l !== r;
            case '&&': return Boolean(l) && Boolean(r);
            case '||': return Boolean(l) || Boolean(r);
            default: return 0;
          }
        }
        case 'Call': {
          const args = node.args.map(evalSimple);
          if (node.target === 'Mathf') {
            const a = Number(args[0] ?? 0);
            const b = Number(args[1] ?? 0);
            const c = Number(args[2] ?? 0);
            if (node.method === 'Sin') return Math.sin(a);
            if (node.method === 'Cos') return Math.cos(a);
            if (node.method === 'Abs') return Math.abs(a);
            if (node.method === 'Sqrt') return Math.sqrt(Math.max(0, a));
            if (node.method === 'Min') return Math.min(a, b);
            if (node.method === 'Max') return Math.max(a, b);
            if (node.method === 'Clamp') return Math.max(b, Math.min(c, a));
            if (node.method === 'Lerp') return a + (b - a) * c;
          }
          return 0;
        }
        default:
          return 0;
      }
    };
    const raw = evalSimple(expr);
    return {
      ok: true,
      value: typeof raw === 'number' ? String(Number(raw.toFixed(4))) : String(raw),
      raw,
    };
  }

  public drainNetRpcs(): CSharpNetRpcRecord[] {
    if (this.rpcOutbox.length === 0) return [];
    return this.rpcOutbox.splice(0, this.rpcOutbox.length);
  }

  private getEntityEpoch(entityId: string): number {
    return this.entityEpochs.get(entityId) ?? 0;
  }

  public invalidateEntityLifetime(entityId: string): void {
    const nextEpoch = this.getEntityEpoch(entityId) + 1;
    this.entityEpochs.set(entityId, nextEpoch);
    this.componentCache.delete(entityId);
    this.coroutines = this.coroutines.filter((c) => c.entityId !== entityId);
    this.generatorCoroutines = this.generatorCoroutines.filter((g) => g.entityId !== entityId);
    for (let i = this.asyncWaiters.length - 1; i >= 0; i--) {
      if (this.asyncWaiters[i].entityId === entityId) {
        const w = this.asyncWaiters.splice(i, 1)[0];
        w.reject(new EntityCancelledError(entityId));
      }
    }
  }

  public async flushAsyncTasks(): Promise<void> {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
    }
    this.inFlightAsyncPromises = [];
  }

  public async verifyClassInWorker(className: string): Promise<{ ok: boolean; error?: string }> {
    const cls = this.classes.get(className);
    if (!cls) return { ok: false, error: `Class '${className}' not compiled` };
    return this.workerSandbox.verifyJsInWorker(cls.jsSource);
  }

  public getCompiledJsSource(className: string): string | undefined {
    return this.classes.get(className)?.jsSource;
  }

  public getComponentCacheSize(): number {
    let count = 0;
    for (const m of this.componentCache.values()) {
      count += m.size;
    }
    return count;
  }

  public getOrCacheComponent(
    entity: EntityData,
    rawComponentName: string,
  ): Record<string, unknown> | null {
    const key = rawComponentName.replace(/<|>/g, '').trim();
    if (!key) return null;
    let entCache = this.componentCache.get(entity.id);
    if (!entCache) {
      entCache = new Map();
      this.componentCache.set(entity.id, entCache);
    }
    const existing = entCache.get(key);
    if (existing) return existing;

    const norm = key.toLowerCase();
    let proxy: Record<string, unknown> | null = null;
    if (norm === 'transform') {
      proxy = {
        componentType: 'Transform',
        get position() { return entity.transform.position; },
        get rotation() { return entity.transform.rotation; },
        get scale() { return entity.transform.scale; },
        Translate: (x = 0, y = 0, z = 0) => {
          entity.transform.position[0] += Number(x);
          entity.transform.position[1] += Number(y);
          entity.transform.position[2] += Number(z);
          return 0;
        },
        SetPosition: (x = 0, y = 0, z = 0) => {
          entity.transform.position = [Number(x), Number(y), Number(z)];
          return 0;
        },
      };
    } else if (norm === 'rigidbody' && entity.rigidbody) {
      const rb = entity.rigidbody;
      proxy = {
        componentType: 'Rigidbody',
        get mass() { return rb.mass; },
        get velocity() { return rb.velocity ?? [0, 0, 0]; },
        AddForce: (x = 0, y = 0, z = 0) => {
          if (!rb.velocity) rb.velocity = [0, 0, 0];
          const invM = 1 / Math.max(0.05, rb.mass);
          rb.velocity[0] += Number(x) * invM;
          rb.velocity[1] += Number(y) * invM;
          rb.velocity[2] += Number(z) * invM;
          return 0;
        },
        SetVelocity: (x = 0, y = 0, z = 0) => {
          rb.velocity = [Number(x), Number(y), Number(z)];
          return 0;
        },
      };
    } else if (norm === 'health' && entity.health) {
      const hp = entity.health;
      proxy = {
        componentType: 'Health',
        get currentHp() { return hp.currentHp; },
        get maxHp() { return hp.maxHp; },
        get armor() { return hp.armor; },
        TakeDamage: (amount = 10) => {
          hp.currentHp = Math.max(0, hp.currentHp - Math.max(0, Number(amount)));
          return hp.currentHp;
        },
        Heal: (amount = 10) => {
          hp.currentHp = Math.min(hp.maxHp, hp.currentHp + Math.max(0, Number(amount)));
          return hp.currentHp;
        },
      };
    } else if (norm === 'light' && (entity.pointLight || entity.spotLight || entity.directionalLight)) {
      proxy = {
        componentType: 'Light',
        get intensity() {
          return entity.pointLight?.intensity ?? entity.spotLight?.intensity ?? entity.directionalLight?.intensity ?? 1;
        },
        SetIntensity: (v = 1) => {
          const clamped = Math.max(0, Number(v));
          if (entity.pointLight) entity.pointLight.intensity = clamped;
          if (entity.spotLight) entity.spotLight.intensity = clamped;
          if (entity.directionalLight) entity.directionalLight.intensity = clamped;
          return clamped;
        },
      };
    } else if (norm === 'animator' && entity.animator) {
      const anim = entity.animator;
      proxy = {
        componentType: 'Animator',
        get currentState() { return anim.currentState; },
        get playing() { return anim.playing; },
        Play: (stateName = 'Idle') => {
          anim.currentState = String(stateName);
          anim.playing = true;
          return 0;
        },
      };
    } else if (norm === 'navmeshagent' && entity.navMeshAgent) {
      const nav = entity.navMeshAgent;
      proxy = {
        componentType: 'NavMeshAgent',
        get speed() { return nav.speed; },
        SetDestination: (x = 0, y = 0, z = 0) => {
          nav.destination = [Number(x), Number(y), Number(z)];
          nav.currentPath = undefined;
          return 0;
        },
      };
    } else if (norm === 'audiosource' && entity.audioSource) {
      const src = entity.audioSource;
      proxy = {
        componentType: 'AudioSource',
        get volume() { return src.volume; },
        SetVolume: (v = 0.8) => {
          src.volume = Math.max(0, Math.min(1, Number(v)));
          return src.volume;
        },
      };
    }

    if (proxy) {
      entCache.set(key, proxy);
    }
    return proxy;
  }

  public resetInstances(): void {
    for (const id of Array.from(this.instanceFields.keys())) {
      this.invalidateEntityLifetime(id);
    }
    for (const id of Array.from(this.entityEpochs.keys())) {
      this.invalidateEntityLifetime(id);
    }
    this.componentCache.clear();
    this.awokenEntities.clear();
    this.startedEntities.clear();
    this.activeCollisions.clear();
    this.activeTriggers.clear();
    this.instanceFields.clear();
    this.coroutines.length = 0;
    this.generatorCoroutines.length = 0;
    this.asyncWaiters.length = 0;
    this.inFlightAsyncPromises.length = 0;
    this.audioOneShots.length = 0;
    this.pendingMethodCalls.length = 0;
    this.lastRaycastHit = { hit: false, entityName: '', distance: 0, point: [0, 0, 0] };
    this.events.length = 0;
    this.rpcOutbox.length = 0;
    this.pendingSceneLoads.length = 0;
    this.profileMetrics.clear();
    this.stopDebug();
  }

  public hotReloadScript(filenameOrPath: string, source: string): CSharpCompileResult {
    const res = this.compileScriptSource(filenameOrPath, source);
    if (!res.success) return res;
    this.hotReloadGeneration += 1;
    const compiled = this.classes.get(res.className);
    if (compiled) {
      // Preserve live [SerializeField] / instance field values for matching field names while seeding new fields
      for (const fieldMap of this.instanceFields.values()) {
        for (const f of compiled.fields) {
          if (!fieldMap.has(f.name)) {
            fieldMap.set(f.name, f.defaultValue);
          }
        }
      }
    }
    return res;
  }

  public drainSceneLoadRequests(): string[] {
    if (this.pendingSceneLoads.length === 0) return [];
    return this.pendingSceneLoads.splice(0, this.pendingSceneLoads.length);
  }

  public getRuntimeSummary(): {
    compiledClassCount: number;
    activeInstanceCount: number;
    hotReloadGeneration: number;
    totalCalls: number;
    totalExecMs: number;
    executionMode: 'TranspiledJS' | 'ASTDebugger';
    activeCoroutines: number;
    activeAsyncTasks: number;
  } {
    let totalCalls = 0;
    let totalExecMs = 0;
    for (const m of this.profileMetrics.values()) {
      totalCalls += m.calls;
      totalExecMs += m.totalMs;
    }
    return {
      compiledClassCount: this.classes.size,
      activeInstanceCount: this.instanceFields.size,
      hotReloadGeneration: this.hotReloadGeneration,
      totalCalls,
      totalExecMs: Number(totalExecMs.toFixed(3)),
      executionMode: this.debugMode !== 'idle' || this.breakpoints.size > 0 ? 'ASTDebugger' : 'TranspiledJS',
      activeCoroutines: this.coroutines.length + this.generatorCoroutines.length,
      activeAsyncTasks: this.asyncWaiters.length,
    };
  }

  public unregisterClass(classNameOrFilename: string): boolean {
    const clean = classNameOrFilename.split('/').pop()?.replace(/\.cs$/i, '') ?? classNameOrFilename;
    const removedClass = this.classes.delete(clean);
    const removedSource = this.sources.delete(clean);
    this.profileMetrics.delete(clean);
    return removedClass || removedSource;
  }

  public getCompletionItems(): CSharpCompletionItem[] {
    return ORVEX_CSHARP_COMPLETIONS;
  }

  public getScriptProfiles(): ScriptProfileSample[] {
    return Array.from(this.profileMetrics.entries())
      .map(([className, m]) => ({
        className,
        calls: m.calls,
        totalMs: Number(m.totalMs.toFixed(3)),
        avgMs: Number((m.calls > 0 ? m.totalMs / m.calls : 0).toFixed(4)),
        maxMs: Number(m.maxMs.toFixed(3)),
      }))
      .sort((a, b) => b.totalMs - a.totalMs);
  }

  public runScriptUnitTests(source?: string): CSharpUnitTestResult[] {
    const results: CSharpUnitTestResult[] = [];
    const targets: CompiledClass[] = [];

    if (source !== undefined) {
      const { tokens, diagnostics: lexErr } = tokenize(source);
      if (lexErr.length > 0) {
        return [{
          className: 'Script',
          methodName: 'Compile',
          passed: false,
          durationMs: 0,
          message: lexErr[0].message,
        }];
      }
      const parser = new Parser(tokens);
      const parsed = parser.parseClassFile();
      if (!parsed || parser.diagnostics.length > 0) {
        return [{
          className: parsed?.className ?? 'Script',
          methodName: 'Compile',
          passed: false,
          durationMs: 0,
          message: parser.diagnostics[0]?.message ?? 'Compilation failed',
        }];
      }
      targets.push(parsed);
    } else {
      for (const cls of this.classes.values()) {
        targets.push(cls);
      }
    }

    const emptyInput: ScriptInputState = { w: false, a: false, s: false, d: false, space: false, shift: false };
    const testPhysics = new PhysicsWorld();

    for (const cls of targets) {
      const testMethods = Array.from(cls.methods.values()).filter(
        (m) => m.isTest || /^Test/i.test(m.name),
      );
      for (const m of testMethods) {
        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const dummyEntity: EntityData = {
          id: `test_${cls.className}`,
          name: cls.className,
          tag: 'Untagged',
          active: true,
          parentId: null,
          transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
          rigidbody: { enabled: true, bodyType: 'Dynamic', mass: 1, drag: 0.05, useGravity: true, velocity: [0, 0, 0] },
          script: { enabled: true, className: cls.className, speed: 1, amplitude: 1, phaseOffset: 0 },
        };
        const dummyScene: SceneDocument = {
          version: 3,
          sceneName: 'TestHarness',
          environment: clampEnvironmentSettings(undefined),
          entities: [dummyEntity],
        };
        let passed = true;
        let message = 'Passed';
        try {
          this.instanceFields.delete(dummyEntity.id);
          this.invokeMethod(dummyScene, dummyEntity, cls, m, [], emptyInput, testPhysics, 0.016, 0, true);
        } catch (err) {
          passed = false;
          message = (err as Error).message || 'Assertion failed';
        } finally {
          this.instanceFields.delete(dummyEntity.id);
        }
        const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        results.push({
          className: cls.className,
          methodName: m.name,
          passed,
          durationMs: Number((t1 - t0).toFixed(3)),
          message,
        });
      }
    }
    return results;
  }

  public queueEntityMethod(entityId: string, methodName: string): void {
    if (!methodName) return;
    this.pendingMethodCalls.push({ entityId, methodName });
  }

  public drainAudioOneShots(): ScriptAudioOneShot[] {
    if (this.audioOneShots.length === 0) return [];
    return this.audioOneShots.splice(0, this.audioOneShots.length);
  }

  public invokeEntityMethod(
    scene: SceneDocument,
    entityId: string,
    methodName: string,
    input: ScriptInputState,
    physics: PhysicsWorld,
    elapsed: number,
    args: Array<number | string | boolean> = [],
  ): boolean {
    const entity = scene.entities.find((e) => e.id === entityId && e.active && e.script?.enabled);
    if (!entity?.script) return false;
    const compiled = this.classes.get(entity.script.className);
    const method = compiled?.methods.get(methodName);
    if (!compiled || !method) return false;
    this.invokeMethod(scene, entity, compiled, method, args, input, physics, 0.016, elapsed);
    return true;
  }

  public invokeUiCallback(
    scene: SceneDocument,
    methodName: string,
    input: ScriptInputState,
    physics: PhysicsWorld,
    elapsed: number,
    payloadArg?: number | string | boolean,
  ): number {
    if (!methodName) return 0;
    let invoked = 0;
    const callArgs = payloadArg !== undefined ? [payloadArg] : [];
    for (const ent of scene.entities) {
      if (!ent.active || !ent.script?.enabled) continue;
      const compiled = this.classes.get(ent.script.className);
      const method = compiled?.methods.get(methodName);
      if (compiled && method) {
        this.invokeMethod(scene, ent, compiled, method, callArgs, input, physics, 0.016, elapsed);
        invoked += 1;
      }
    }
    return invoked;
  }

  public notifyDestroy(scene: SceneDocument): void {
    const emptyInput: ScriptInputState = {
      w: false,
      a: false,
      s: false,
      d: false,
      space: false,
      shift: false,
    };
    const dummyPhysics = new PhysicsWorld();
    for (const entity of scene.entities) {
      if (!entity.script || !entity.script.enabled) {
        this.invalidateEntityLifetime(entity.id);
        continue;
      }
      const compiled = this.classes.get(entity.script.className);
      if (compiled) {
        const destroyMethod = compiled.methods.get('OnDestroy');
        if (destroyMethod) {
          this.invokeMethod(scene, entity, compiled, destroyMethod, [], emptyInput, dummyPhysics, 0, 0);
        }
      }
      this.invalidateEntityLifetime(entity.id);
    }
  }

  public drainLogs(): ScriptLogMessage[] {
    if (this.logs.length === 0) return [];
    return this.logs.splice(0, this.logs.length);
  }

  public getEventLog(): ScriptEventRecord[] {
    return this.events;
  }

  public getClassSource(className: string): string | undefined {
    return this.sources.get(className);
  }

  public hasClass(className: string): boolean {
    return this.classes.has(className);
  }

  public getCompiledClassNames(): string[] {
    return Array.from(this.classes.keys()).sort();
  }

  public getInstanceField(
    entityId: string,
    fieldName: string,
  ): number | string | boolean | undefined {
    return this.instanceFields.get(entityId)?.get(fieldName);
  }

  public getSerializedFields(className: string): CSharpSerializedFieldInfo[] {
    const compiled = this.classes.get(className);
    if (!compiled) return [];
    return compiled.fields
      .filter((f) => f.serializedAttribute || f.isPublic)
      .map((f) => ({
        name: f.name,
        fieldType: f.fieldType,
        defaultValue: f.defaultValue,
        serializedAttribute: f.serializedAttribute,
      }));
  }

  public compileScriptSource(filenameOrPath: string, source: string): CSharpCompileResult {
    const { tokens, diagnostics: lexErrors } = tokenize(source);
    if (lexErrors.length > 0) {
      return { success: false, className: '', diagnostics: lexErrors };
    }
    const parser = new Parser(tokens);
    const compiled = parser.parseClassFile();
    if (!compiled || parser.diagnostics.length > 0) {
      return {
        success: false,
        className: compiled?.className ?? filenameOrPath.replace(/\.cs$/i, ''),
        diagnostics: parser.diagnostics,
      };
    }

    this.sources.set(compiled.className, source);
    this.classes.set(compiled.className, compiled);
    this.resolveAllInheritance();
    return {
      success: true,
      className: compiled.className,
      diagnostics: [],
    };
  }

  private resolveAllInheritance(): void {
    const frameworkBases = new Set(['OrvexBehaviour', 'MonoBehaviour', 'Object', 'ScriptableObject']);
    for (const cls of this.classes.values()) {
      const chain: CompiledClass[] = [];
      const visited = new Set<string>();
      let cursor: CompiledClass | undefined = cls;
      while (cursor && !visited.has(cursor.className)) {
        visited.add(cursor.className);
        chain.unshift(cursor);
        if (!cursor.baseClassName || frameworkBases.has(cursor.baseClassName)) break;
        cursor = this.classes.get(cursor.baseClassName);
      }

      const mergedFields: FieldDecl[] = [];
      const fieldIdx = new Map<string, number>();
      const mergedMethods = new Map<string, MethodDecl>();
      for (const node of chain) {
        for (const f of node.ownFields) {
          const existing = fieldIdx.get(f.name);
          if (existing !== undefined) mergedFields[existing] = { ...f };
          else {
            fieldIdx.set(f.name, mergedFields.length);
            mergedFields.push({ ...f });
          }
        }
        for (const [mName, mDecl] of node.ownMethods.entries()) {
          mergedMethods.set(mName, mDecl);
        }
      }
      cls.fields = mergedFields;
      cls.methods = mergedMethods;
      const transpiled = transpileCompiledClassToJs(cls);
      cls.jsSource = transpiled.jsSource;
      cls.jsMethods = transpiled.jsMethods;
    }
  }

  public stepFixedUpdate(
    scene: SceneDocument,
    input: ScriptInputState,
    physics: PhysicsWorld,
    fixedDt: number,
    elapsed: number,
  ): void {
    if (fixedDt <= 0 || this.debugMode === 'paused') return;
    try {
      for (const entity of scene.entities) {
        if (!entity.active || !entity.script || !entity.script.enabled) continue;
        const compiled = this.classes.get(entity.script.className);
        if (!compiled) continue;
        if (!this.awokenEntities.has(entity.id)) {
          this.awokenEntities.add(entity.id);
          const awakeMethod = compiled.methods.get('OnAwake');
          if (awakeMethod) {
            this.invokeMethod(scene, entity, compiled, awakeMethod, [], input, physics, fixedDt, elapsed);
          }
        }
        const fixedMethod = compiled.methods.get('OnFixedUpdate');
        if (fixedMethod) {
          this.invokeMethod(scene, entity, compiled, fixedMethod, [fixedDt], input, physics, fixedDt, elapsed);
        }
      }
    } catch (err) {
      if (err instanceof DebugBreakSignal) {
        this.debugMode = 'paused';
        this.lastPausedSnapshot = err.snapshot;
        this.notifyDebugListeners(err.snapshot);
        return;
      }
      throw err;
    }
  }

  public stepUpdate(
    scene: SceneDocument,
    input: ScriptInputState,
    physics: PhysicsWorld,
    dt: number,
    elapsed: number,
    options?: { deferLateUpdate?: boolean },
  ): void {
    if (this.debugMode === 'paused') return;
    if (this.debugMode === 'idle' && this.breakpoints.size > 0) {
      this.debugMode = 'running';
    }
    this.execCursor = 0;
    try {
      if (this.pendingMethodCalls.length > 0) {
        const queued = this.pendingMethodCalls.splice(0, this.pendingMethodCalls.length);
        for (const call of queued) {
          const ok = this.invokeEntityMethod(
            scene,
            call.entityId,
            call.methodName,
            input,
            physics,
            elapsed,
          );
          if (!ok) {
            this.logs.push({
              level: 'WARN',
              message: `C# handler '${call.methodName}' not bound on entity ${call.entityId}`,
            });
          }
        }
      }
      if (dt <= 0) return;

      // 1. Dispatch Enter / Stay / Exit collision & trigger events from PhysicsWorld
      const nextCollisions = new Set<string>();
      const nextTriggers = new Set<string>();

      const collisionEvents =
        typeof physics?.getCollisionEvents === 'function' ? physics.getCollisionEvents() : [];
      for (const evt of collisionEvents) {
        const pairKey = `${evt.entityAId}|${evt.entityBId}`;
        const pairs: Array<[string, string, string]> = [
          [evt.entityAId, evt.entityBName, pairKey],
          [evt.entityBId, evt.entityAName, `${evt.entityBId}|${evt.entityAId}`],
        ];
        for (const [eid, otherName, key] of pairs) {
          if (evt.isTrigger) nextTriggers.add(`${key}:${otherName}`);
          else nextCollisions.add(`${key}:${otherName}`);

          const entity = scene.entities.find((e) => e.id === eid && e.active && e.script?.enabled);
          if (!entity || !entity.script) continue;
          const compiled = this.classes.get(entity.script.className);
          if (!compiled) continue;

          const wasActive = evt.isTrigger
            ? this.activeTriggers.has(`${key}:${otherName}`)
            : this.activeCollisions.has(`${key}:${otherName}`);
          const methodName = evt.isTrigger
            ? wasActive
              ? 'OnTriggerStay'
              : 'OnTriggerEnter'
            : wasActive
            ? 'OnCollisionStay'
            : 'OnCollisionEnter';
          const method = compiled.methods.get(methodName);
          if (method) {
            this.invokeMethod(scene, entity, compiled, method, [otherName], input, physics, dt, elapsed);
          }
        }
      }

      for (const prevCol of this.activeCollisions) {
        if (!nextCollisions.has(prevCol)) {
          const [pairPart, otherName] = prevCol.split(':');
          const [eid] = pairPart.split('|');
          const entity = scene.entities.find((e) => e.id === eid && e.active && e.script?.enabled);
          const compiled = entity?.script ? this.classes.get(entity.script.className) : undefined;
          const exitMethod = compiled?.methods.get('OnCollisionExit');
          if (entity && compiled && exitMethod) {
            this.invokeMethod(scene, entity, compiled, exitMethod, [otherName ?? ''], input, physics, dt, elapsed);
          }
        }
      }
      for (const prevTrig of this.activeTriggers) {
        if (!nextTriggers.has(prevTrig)) {
          const [pairPart, otherName] = prevTrig.split(':');
          const [eid] = pairPart.split('|');
          const entity = scene.entities.find((e) => e.id === eid && e.active && e.script?.enabled);
          const compiled = entity?.script ? this.classes.get(entity.script.className) : undefined;
          const exitMethod = compiled?.methods.get('OnTriggerExit');
          if (entity && compiled && exitMethod) {
            this.invokeMethod(scene, entity, compiled, exitMethod, [otherName ?? ''], input, physics, dt, elapsed);
          }
        }
      }
      this.activeCollisions = nextCollisions;
      this.activeTriggers = nextTriggers;

      // 2. Step per-entity scripts (OnAwake -> OnStart -> OnUpdate -> optional OnLateUpdate)
      for (const entity of scene.entities) {
        if (!entity.active || !entity.script || !entity.script.enabled) continue;
        const sc = entity.script;
        const compiled = this.classes.get(sc.className);
        if (compiled) {
          if (!this.awokenEntities.has(entity.id)) {
            this.awokenEntities.add(entity.id);
            const awakeMethod = compiled.methods.get('OnAwake');
            if (awakeMethod) {
              this.invokeMethod(scene, entity, compiled, awakeMethod, [], input, physics, dt, elapsed);
            }
          }
          if (!this.startedEntities.has(entity.id)) {
            this.startedEntities.add(entity.id);
            const startMethod = compiled.methods.get('OnStart');
            if (startMethod) {
              this.invokeMethod(scene, entity, compiled, startMethod, [], input, physics, dt, elapsed);
            }
          }
          const updateMethod = compiled.methods.get('OnUpdate');
          if (updateMethod) {
            this.invokeMethod(scene, entity, compiled, updateMethod, [dt], input, physics, dt, elapsed);
          }
          if (!options?.deferLateUpdate) {
            const lateMethod = compiled.methods.get('OnLateUpdate');
            if (lateMethod) {
              this.invokeMethod(scene, entity, compiled, lateMethod, [dt], input, physics, dt, elapsed);
            }
          }
        } else if (sc.className === 'SpinCube') {
          entity.transform.rotation[1] += sc.speed * dt;
          entity.transform.rotation[0] += sc.speed * 0.35 * dt;
        } else if (sc.className === 'OrbitLight') {
          const angle = elapsed * (sc.speed * 0.03) + sc.phaseOffset;
          const radius = Math.max(0.5, sc.amplitude * 6.0);
          entity.transform.position[0] = Math.cos(angle) * radius;
          entity.transform.position[2] = Math.sin(angle) * radius;
        } else if (sc.className === 'BouncePhysics') {
          const wave = Math.abs(Math.sin(elapsed * (sc.speed * 0.05) + sc.phaseOffset));
          entity.transform.position[1] = 0.5 + wave * sc.amplitude * 2.0;
        } else if (sc.className === 'PlayerMover') {
          const moveSpeed = Math.max(1.0, sc.speed * 0.1);
          if (input.w) entity.transform.position[2] -= moveSpeed * dt;
          if (input.s) entity.transform.position[2] += moveSpeed * dt;
          if (input.a) entity.transform.position[0] -= moveSpeed * dt;
          if (input.d) entity.transform.position[0] += moveSpeed * dt;
        }
      }

      // 3. Advance scheduled one-shot Coroutines, multi-yield IEnumerator Generators, and Async waiters
      this.stepCoroutinesAndAsync(scene, elapsed, input, physics, dt);

      // Completed full frame without breaking -> reset resume guard so breakpoints fire next tick
      this.resumeTargetCursor = -1;
      if (this.debugMode === 'steppingOver' || this.debugMode === 'steppingInto') {
        this.lastPausedCursor = -1;
      }
    } catch (err) {
      if (err instanceof DebugBreakSignal) {
        this.debugMode = 'paused';
        this.lastPausedSnapshot = err.snapshot;
        this.notifyDebugListeners(err.snapshot);
        return;
      }
      throw err;
    }
  }

  public stepLateUpdate(
    scene: SceneDocument,
    input: ScriptInputState,
    physics: PhysicsWorld,
    dt: number,
    elapsed: number,
  ): void {
    if (dt <= 0 || this.debugMode === 'paused') return;
    try {
      for (const entity of scene.entities) {
        if (!entity.active || !entity.script || !entity.script.enabled) continue;
        const compiled = this.classes.get(entity.script.className);
        if (!compiled) continue;
        const lateMethod = compiled.methods.get('OnLateUpdate');
        if (lateMethod) {
          this.invokeMethod(scene, entity, compiled, lateMethod, [dt], input, physics, dt, elapsed);
        }
      }
    } catch (err) {
      if (err instanceof DebugBreakSignal) {
        this.debugMode = 'paused';
        this.lastPausedSnapshot = err.snapshot;
        this.notifyDebugListeners(err.snapshot);
        return;
      }
      throw err;
    }
  }

  private stepCoroutinesAndAsync(
    scene: SceneDocument,
    elapsed: number,
    input: ScriptInputState,
    physics: PhysicsWorld,
    dt: number,
  ): void {
    if (this.coroutines.length > 0) {
      for (let i = this.coroutines.length - 1; i >= 0; i--) {
        const co = this.coroutines[i];
        if (co.entityEpoch !== this.getEntityEpoch(co.entityId)) {
          this.coroutines.splice(i, 1);
          continue;
        }
        if (elapsed >= co.triggerAt) {
          this.coroutines.splice(i, 1);
          const ent = scene.entities.find((e) => e.id === co.entityId && e.active);
          const cls = this.classes.get(co.className);
          const fn = cls?.methods.get(co.methodName);
          if (ent && cls && fn) {
            this.invokeMethod(scene, ent, cls, fn, [], input, physics, dt, elapsed);
          }
        }
      }
    }

    this.currentFrameTiming = { dt, elapsed };
    if (this.generatorCoroutines.length > 0) {
      for (let i = this.generatorCoroutines.length - 1; i >= 0; i--) {
        const genCo = this.generatorCoroutines[i];
        const ent = scene.entities.find((e) => e.id === genCo.entityId && e.active);
        if (!ent || genCo.entityEpoch !== this.getEntityEpoch(genCo.entityId)) {
          this.generatorCoroutines.splice(i, 1);
          continue;
        }
        if (elapsed >= genCo.resumeAt) {
          try {
            const stepRes = genCo.generator.next();
            if (stepRes.done) {
              this.generatorCoroutines.splice(i, 1);
            } else {
              const yielded = stepRes.value as { type?: string; seconds?: number } | null;
              const waitSec = yielded?.type === 'waitSeconds' ? Math.max(0.001, Number(yielded.seconds ?? 0.016)) : 0;
              genCo.resumeAt = elapsed + waitSec;
            }
          } catch (err) {
            this.generatorCoroutines.splice(i, 1);
            this.logs.push({ level: 'ERROR', message: `[${genCo.className}] Coroutine error: ${(err as Error).message}` });
          }
        }
      }
    }

    if (this.asyncWaiters.length > 0) {
      for (let i = this.asyncWaiters.length - 1; i >= 0; i--) {
        const w = this.asyncWaiters[i];
        const ent = scene.entities.find((e) => e.id === w.entityId && e.active);
        if (!ent || w.entityEpoch !== this.getEntityEpoch(w.entityId)) {
          this.asyncWaiters.splice(i, 1);
          w.reject(new EntityCancelledError(w.entityId));
          continue;
        }
        if (elapsed >= w.triggerAt) {
          this.asyncWaiters.splice(i, 1);
          w.resolve();
        }
      }
    }
  }

  private getFieldsForEntity(
    entity: EntityData,
    compiled: CompiledClass,
  ): Map<string, number | string | boolean> {
    let map = this.instanceFields.get(entity.id);
    if (!map) {
      map = new Map();
      const overrides = entity.script?.serializedValues;
      for (const f of compiled.fields) {
        if (overrides && Object.prototype.hasOwnProperty.call(overrides, f.name)) {
          map.set(f.name, overrides[f.name]);
        } else {
          map.set(f.name, f.defaultValue);
        }
      }
      this.instanceFields.set(entity.id, map);
    }
    return map;
  }

  private invokeMethod(
    scene: SceneDocument,
    entity: EntityData,
    compiled: CompiledClass,
    method: MethodDecl,
    argVals: Array<number | string | boolean>,
    input: ScriptInputState,
    physics: PhysicsWorld,
    dt: number,
    elapsed: number,
    throwOnAssert = false,
  ): number | string | boolean {
    this.currentFrameTiming = { dt, elapsed };
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let returnValue: number | string | boolean = 0;
    const fields = this.getFieldsForEntity(entity, compiled);
    const locals = new Map<string, unknown>();
    method.params.forEach((pName, idx) => {
      if (idx < argVals.length) locals.set(pName, argVals[idx]);
    });
    const frameEntry: CSharpDebugCallFrame = {
      className: compiled.className,
      methodName: method.name,
      entityId: entity.id,
      entityName: entity.name,
      line: method.body.line,
    };
    this.callStack.push(frameEntry);

    const getVar = (name: string): unknown => {
      if (name === 'Time.DeltaTime') return this.currentFrameTiming.dt;
      if (name === 'Time.ElapsedTime' || name === 'Time.Elapsed') return this.currentFrameTiming.elapsed;
      if (name === 'Transform.PositionX' || name === 'Transform.Position.X') return entity.transform.position[0];
      if (name === 'Transform.PositionY' || name === 'Transform.Position.Y') return entity.transform.position[1];
      if (name === 'Transform.PositionZ' || name === 'Transform.Position.Z') return entity.transform.position[2];
      if (name === 'Physics.Hit') return this.lastRaycastHit.hit;
      if (name === 'Physics.HitEntity') return this.lastRaycastHit.entityName;
      if (name === 'Physics.HitDistance' || name === 'Physics.lastHitDistance') return this.lastRaycastHit.distance;
      if (name === 'Physics.HitX') return this.lastRaycastHit.point[0];
      if (name === 'Physics.HitY') return this.lastRaycastHit.point[1];
      if (name === 'Physics.HitZ') return this.lastRaycastHit.point[2];
      if (name === 'Mathf.Deg2Rad') return Math.PI / 180;
      if (name === 'Mathf.Rad2Deg') return 180 / Math.PI;
      if (locals.has(name)) return locals.get(name)!;
      if (fields.has(name)) return fields.get(name)!;
      return 0;
    };

    const setVar = (name: string, val: unknown) => {
      if (locals.has(name)) locals.set(name, val);
      else if (fields.has(name)) fields.set(name, val as number | string | boolean);
      else locals.set(name, val);
    };

    const createObjectInstance = (typeName: string, args: unknown[], initializers: unknown[] = []): unknown => {
      if (typeName === 'WaitForSeconds') {
        return { type: 'waitSeconds', seconds: Math.max(0.001, Number(args[0] ?? 0.5)) };
      }
      if (typeName === 'List' || typeName.startsWith('List<')) {
        return [...initializers];
      }
      if (typeName === 'Dictionary' || typeName.startsWith('Dictionary<')) {
        return new Map<unknown, unknown>();
      }
      return initializers.length > 0 ? [...initializers] : (args[0] ?? 0);
    };

    const callObjectMethod = (obj: unknown, methodName: string, args: unknown[]): unknown => {
      if (Array.isArray(obj)) {
        const fnArg = typeof args[0] === 'function' ? (args[0] as (v: unknown, idx?: number) => unknown) : null;
        switch (methodName) {
          case 'Add':
            obj.push(args[0]);
            return obj.length;
          case 'AddRange':
            if (Array.isArray(args[0])) obj.push(...args[0]);
            return obj.length;
          case 'Remove': {
            const idx = obj.indexOf(args[0]);
            if (idx >= 0) {
              obj.splice(idx, 1);
              return true;
            }
            return false;
          }
          case 'RemoveAt': {
            const idx = Number(args[0] ?? -1);
            if (idx >= 0 && idx < obj.length) {
              obj.splice(idx, 1);
              return true;
            }
            return false;
          }
          case 'Clear':
            obj.length = 0;
            return 0;
          case 'Contains':
            return obj.includes(args[0]);
          case 'Get':
            return obj[Number(args[0] ?? 0)] ?? 0;
          case 'Set':
            obj[Number(args[0] ?? 0)] = args[1];
            return args[1];
          case 'Where':
            return fnArg ? obj.filter((item, i) => Boolean(fnArg(item, i))) : [...obj];
          case 'Select':
            return fnArg ? obj.map((item, i) => fnArg(item, i)) : [...obj];
          case 'SelectMany':
            return fnArg
              ? obj.flatMap((item, i) => {
                  const res = fnArg(item, i);
                  return Array.isArray(res) ? res : [res];
                })
              : [...obj];
          case 'FirstOrDefault': {
            const found = fnArg ? obj.find((item, i) => Boolean(fnArg(item, i))) : obj[0];
            return found !== undefined ? found : 0;
          }
          case 'LastOrDefault': {
            const pool = fnArg ? obj.filter((item, i) => Boolean(fnArg(item, i))) : obj;
            return pool.length > 0 ? pool[pool.length - 1] : 0;
          }
          case 'Any':
            return fnArg ? obj.some((item, i) => Boolean(fnArg(item, i))) : obj.length > 0;
          case 'All':
            return fnArg ? obj.every((item, i) => Boolean(fnArg(item, i))) : true;
          case 'Count':
            return fnArg ? obj.filter((item, i) => Boolean(fnArg(item, i))).length : obj.length;
          case 'Sum':
            return obj.reduce<number>((acc, item, i) => acc + Number(fnArg ? fnArg(item, i) : item), 0);
          case 'Average':
            return obj.length === 0
              ? 0
              : obj.reduce<number>((acc, item, i) => acc + Number(fnArg ? fnArg(item, i) : item), 0) / obj.length;
          case 'Min': {
            if (obj.length === 0) return 0;
            const vals = obj.map((item, i) => Number(fnArg ? fnArg(item, i) : item));
            return Math.min(...vals);
          }
          case 'Max': {
            if (obj.length === 0) return 0;
            const vals = obj.map((item, i) => Number(fnArg ? fnArg(item, i) : item));
            return Math.max(...vals);
          }
          case 'OrderBy':
            return [...obj].sort((a, b) => {
              const ka = fnArg ? fnArg(a) : a;
              const kb = fnArg ? fnArg(b) : b;
              if (typeof ka === 'number' && typeof kb === 'number') return ka - kb;
              return String(ka).localeCompare(String(kb));
            });
          case 'OrderByDescending':
            return [...obj].sort((a, b) => {
              const ka = fnArg ? fnArg(a) : a;
              const kb = fnArg ? fnArg(b) : b;
              if (typeof ka === 'number' && typeof kb === 'number') return kb - ka;
              return String(kb).localeCompare(String(ka));
            });
          case 'Distinct':
            return Array.from(new Set(obj));
          case 'ToList':
          case 'ToArray':
            return [...obj];
        }
      }
      if (obj instanceof Map) {
        switch (methodName) {
          case 'Add':
          case 'Set':
            obj.set(args[0], args[1]);
            return args[1];
          case 'Get':
            return obj.has(args[0]) ? obj.get(args[0]) : 0;
          case 'ContainsKey':
            return obj.has(args[0]);
          case 'ContainsValue':
            return Array.from(obj.values()).includes(args[0]);
          case 'Remove':
            return obj.delete(args[0]);
          case 'Clear':
            obj.clear();
            return 0;
        }
      }
      if (typeof obj === 'string') {
        switch (methodName) {
          case 'Contains':
            return obj.includes(String(args[0] ?? ''));
          case 'StartsWith':
            return obj.startsWith(String(args[0] ?? ''));
          case 'EndsWith':
            return obj.endsWith(String(args[0] ?? ''));
          case 'ToUpper':
            return obj.toUpperCase();
          case 'ToLower':
            return obj.toLowerCase();
          case 'Trim':
            return obj.trim();
        }
      }
      if (obj && typeof obj === 'object') {
        const fn = (obj as Record<string, unknown>)[methodName];
        if (typeof fn === 'function') {
          return (fn as (...callArgs: unknown[]) => unknown)(...args);
        }
      }
      return 0;
    };

    const getObjectMember = (obj: unknown, memberName: string): unknown => {
      if (Array.isArray(obj)) {
        if (memberName === 'Count' || memberName === 'Length') return obj.length;
      }
      if (obj instanceof Map) {
        if (memberName === 'Count') return obj.size;
        if (memberName === 'Keys') return Array.from(obj.keys());
        if (memberName === 'Values') return Array.from(obj.values());
      }
      if (typeof obj === 'string' && memberName === 'Length') return obj.length;
      if (obj && typeof obj === 'object') {
        return (obj as Record<string, unknown>)[memberName] ?? 0;
      }
      return 0;
    };

    const getObjectIndex = (obj: unknown, idx: unknown): unknown => {
      if (Array.isArray(obj)) return obj[Number(idx ?? 0)] ?? 0;
      if (obj instanceof Map) return obj.has(idx) ? obj.get(idx) : 0;
      if (typeof obj === 'string') return obj[Number(idx ?? 0)] ?? '';
      return 0;
    };

    const setObjectIndex = (obj: unknown, idx: unknown, op: string, val: unknown): void => {
      if (Array.isArray(obj)) {
        const i = Number(idx ?? 0);
        const cur = Number(obj[i] ?? 0);
        if (op === '=') obj[i] = val;
        else if (op === '+=') obj[i] = cur + Number(val);
        else if (op === '-=') obj[i] = cur - Number(val);
        else if (op === '*=') obj[i] = cur * Number(val);
        else if (op === '/=') obj[i] = Math.abs(Number(val)) < 1e-7 ? cur : cur / Number(val);
      } else if (obj instanceof Map) {
        const cur = Number(obj.get(idx) ?? 0);
        if (op === '=') obj.set(idx, val);
        else if (op === '+=') obj.set(idx, cur + Number(val));
        else if (op === '-=') obj.set(idx, cur - Number(val));
        else if (op === '*=') obj.set(idx, cur * Number(val));
        else if (op === '/=') obj.set(idx, Math.abs(Number(val)) < 1e-7 ? cur : cur / Number(val));
      }
    };

    const dispatchApiCall = (
      target: string | null,
      callMethod: string,
      args: Array<unknown>,
    ): unknown => {
      if ((target === null || target === 'this') && callMethod === 'GetComponent') {
        return this.getOrCacheComponent(entity, String(args[0] ?? ''));
      }
      if (target === 'base' && compiled.baseClassName) {
        const baseCls = this.classes.get(compiled.baseClassName);
        const baseMethod = baseCls?.ownMethods.get(callMethod) ?? baseCls?.methods.get(callMethod);
        if (baseCls && baseMethod) {
          return this.invokeMethod(
            scene,
            entity,
            baseCls,
            baseMethod,
            args as Array<number | string | boolean>,
            input,
            physics,
            dt,
            elapsed,
            throwOnAssert,
          );
        }
        return 0;
      }
      if (target === 'Transform') {
            if (callMethod === 'Translate') {
              entity.transform.position[0] += Number(args[0] ?? 0);
              entity.transform.position[1] += Number(args[1] ?? 0);
              entity.transform.position[2] += Number(args[2] ?? 0);
            } else if (callMethod === 'Rotate') {
              entity.transform.rotation[0] += Number(args[0] ?? 0);
              entity.transform.rotation[1] += Number(args[1] ?? 0);
              entity.transform.rotation[2] += Number(args[2] ?? 0);
            } else if (callMethod === 'SetPosition') {
              entity.transform.position = [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)];
            } else if (callMethod === 'SetRotation') {
              entity.transform.rotation = [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)];
            } else if (callMethod === 'LookAt') {
              const tx = Number(args[0] ?? 0) - entity.transform.position[0];
              const ty = Number(args[1] ?? 0) - entity.transform.position[1];
              const tz = Number(args[2] ?? 0) - entity.transform.position[2];
              const horiz = Math.hypot(tx, tz);
              if (horiz > 1e-5) {
                const yaw = (Math.atan2(tx, tz) * 180) / Math.PI;
                const pitch = (-Math.atan2(ty, horiz) * 180) / Math.PI;
                entity.transform.rotation = [pitch, yaw, 0];
              }
            } else if (callMethod === 'SetScale') {
              entity.transform.scale = [
                Math.max(0.01, Number(args[0] ?? 1)),
                Math.max(0.01, Number(args[1] ?? 1)),
                Math.max(0.01, Number(args[2] ?? 1)),
              ];
            }
            return 0;
          }
          if (target === 'Rigidbody' && entity.rigidbody) {
            if (!entity.rigidbody.velocity) entity.rigidbody.velocity = [0, 0, 0];
            if (callMethod === 'AddForce') {
              const invM = 1 / Math.max(0.05, entity.rigidbody.mass);
              entity.rigidbody.velocity[0] += Number(args[0] ?? 0) * invM;
              entity.rigidbody.velocity[1] += Number(args[1] ?? 0) * invM;
              entity.rigidbody.velocity[2] += Number(args[2] ?? 0) * invM;
            } else if (callMethod === 'SetVelocity') {
              entity.rigidbody.velocity = [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)];
            } else if (callMethod === 'SetAngularVelocity') {
              entity.rigidbody.angularVelocity = [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)];
            } else if (callMethod === 'FreezeRotation') {
              entity.rigidbody.freezeRotation = [
                Boolean(args[0] ?? true),
                Boolean(args[1] ?? args[0] ?? true),
                Boolean(args[2] ?? args[0] ?? true),
              ];
            }
            return 0;
          }
          if (target === 'Animator' && entity.animator) {
            if (callMethod === 'Play') {
              entity.animator.currentState = String(args[0] ?? 'Idle');
              entity.animator.activeSkeletalClip = String(args[0] ?? entity.animator.activeSkeletalClip ?? '');
              entity.animator.playing = true;
            } else if (callMethod === 'SetTrigger') {
              const pName = String(args[0] ?? '');
              if (pName) {
                if (!entity.animator.parameters) entity.animator.parameters = {};
                entity.animator.parameters[pName] = true;
              }
            } else if (callMethod === 'SetFloat') {
              const rawName = String(args[0] ?? '');
              const param = rawName.toLowerCase();
              const v = Number(args[1] ?? 0);
              if (rawName) {
                if (!entity.animator.parameters) entity.animator.parameters = {};
                entity.animator.parameters[rawName] = v;
              }
              if (param.includes('x')) entity.animator.blendParamX = v;
              else if (param.includes('y')) entity.animator.blendParamY = v;
              else entity.animator.blendWeight = Math.max(0, Math.min(1, v));
            } else if (callMethod === 'SetInt') {
              const rawName = String(args[0] ?? '');
              const iVal = Math.round(Number(args[1] ?? 0));
              if (rawName) {
                if (!entity.animator.parameters) entity.animator.parameters = {};
                entity.animator.parameters[rawName] = Number.isFinite(iVal) ? iVal : 0;
              }
            } else if (callMethod === 'SetBool') {
              const rawName = String(args[0] ?? '');
              const bVal = Boolean(args[1] ?? true);
              if (rawName) {
                if (!entity.animator.parameters) entity.animator.parameters = {};
                entity.animator.parameters[rawName] = bVal;
              } else {
                entity.animator.playing = bVal;
              }
            }
            return 0;
          }
          if (target === 'NavMeshAgent' && entity.navMeshAgent) {
            if (callMethod === 'SetDestination') {
              entity.navMeshAgent.destination = [
                Number(args[0] ?? 0),
                Number(args[1] ?? 0),
                Number(args[2] ?? 0),
              ];
              entity.navMeshAgent.currentPath = undefined;
            } else if (callMethod === 'Stop') {
              entity.navMeshAgent.destination = null;
              entity.navMeshAgent.currentPath = [];
            }
            return 0;
          }
          if (target === 'UI' || target === 'OrvexUI') {
            const targetName = String(args[0] ?? '').trim();
            const targetLower = targetName.toLowerCase();
            const findTarget = (includeInactive: boolean) => {
              const pool = scene.entities.filter(
                (e) => (includeInactive || e.active) && (e.uiElement || e.uiCanvas),
              );
              if (!targetName) return pool.find((e) => e.uiElement) ?? pool[0];
              return (
                pool.find((e) => e.name === targetName || e.id === targetName) ??
                pool.find((e) => e.name.toLowerCase() === targetLower)
              );
            };
            const targetEnt = findTarget(callMethod === 'SetActive' || callMethod === 'SetVisible');
            if (!targetEnt) {
              return callMethod === 'GetText' ? '' : 0;
            }
            if (callMethod === 'SetActive' || callMethod === 'SetVisible') {
              const visible = Boolean(args[1] ?? true);
              targetEnt.active = visible;
              if (targetEnt.uiElement) targetEnt.uiElement.enabled = visible;
              if (targetEnt.uiCanvas) targetEnt.uiCanvas.enabled = visible;
              return visible ? 1 : 0;
            }
            if (targetEnt.uiElement) {
              if (callMethod === 'SetText') {
                targetEnt.uiElement.text = String(args[1] ?? '');
              } else if (callMethod === 'GetText') {
                return targetEnt.uiElement.text ?? '';
              } else if (callMethod === 'SetProgress') {
                const rawP = Number(args[1] ?? 0);
                targetEnt.uiElement.progress = Math.max(0, Math.min(1, Number.isFinite(rawP) ? rawP : 0));
              } else if (callMethod === 'GetProgress') {
                return targetEnt.uiElement.progress ?? 0;
              } else if (callMethod === 'SetSliderValue') {
                const min = targetEnt.uiElement.sliderMin ?? 0;
                const max = targetEnt.uiElement.sliderMax ?? 100;
                const rawVal = Number(args[1] ?? min);
                targetEnt.uiElement.sliderValue = Math.max(min, Math.min(max, Number.isFinite(rawVal) ? rawVal : min));
              } else if (callMethod === 'GetSliderValue') {
                return targetEnt.uiElement.sliderValue ?? 0;
              } else if (callMethod === 'SetChecked') {
                targetEnt.uiElement.checked = Boolean(args[1] ?? true);
              } else if (callMethod === 'GetChecked') {
                return Boolean(targetEnt.uiElement.checked) ? 1 : 0;
              } else if (callMethod === 'SetImage') {
                targetEnt.uiElement.imageAssetPath = String(args[1] ?? '');
              } else if (callMethod === 'SetOpacity') {
                const op = Number(args[1] ?? 1);
                targetEnt.uiElement.opacity = Math.max(0, Math.min(1, Number.isFinite(op) ? op : 1));
              } else if (callMethod === 'SetAnchoredPosition') {
                const ox = Number(args[1] ?? 0);
                const oy = Number(args[2] ?? 0);
                targetEnt.uiElement.offset = [
                  Number.isFinite(ox) ? ox : 0,
                  Number.isFinite(oy) ? oy : 0,
                ];
              } else if (callMethod === 'SetSize') {
                const w = Math.max(16, Number(args[1] ?? targetEnt.uiElement.size[0]));
                const h = Math.max(12, Number(args[2] ?? targetEnt.uiElement.size[1]));
                targetEnt.uiElement.size = [
                  Number.isFinite(w) ? w : targetEnt.uiElement.size[0],
                  Number.isFinite(h) ? h : targetEnt.uiElement.size[1],
                ];
              } else if (callMethod === 'PlayAnimation') {
                const clipName = String(args[1] ?? '').trim();
                const matchClip =
                  targetEnt.uiElement.animations?.find((c) => c.name === clipName) ??
                  targetEnt.uiElement.animations?.[0];
                if (matchClip || clipName) {
                  targetEnt.uiElement.activeAnimationName = matchClip?.name ?? clipName;
                  targetEnt.uiElement.activeAnimationElapsed = 0;
                  targetEnt.uiElement.activeAnimationPlaying = true;
                }
              } else if (callMethod === 'StopAnimation') {
                targetEnt.uiElement.activeAnimationPlaying = false;
                targetEnt.uiElement.activeAnimationElapsed = 0;
              } else if (callMethod === 'SetColor') {
                const r = Math.max(0, Math.min(1, Number(args[1] ?? 1)));
                const g = Math.max(0, Math.min(1, Number(args[2] ?? 1)));
                const b = Math.max(0, Math.min(1, Number(args[3] ?? 1)));
                const a = args[4] !== undefined ? Math.max(0, Math.min(1, Number(args[4]))) : (targetEnt.uiElement.color[3] ?? 1);
                targetEnt.uiElement.color = [r, g, b, a];
              } else if (callMethod === 'SetBgColor') {
                const r = Math.max(0, Math.min(1, Number(args[1] ?? 0.1)));
                const g = Math.max(0, Math.min(1, Number(args[2] ?? 0.1)));
                const b = Math.max(0, Math.min(1, Number(args[3] ?? 0.1)));
                const a = args[4] !== undefined ? Math.max(0, Math.min(1, Number(args[4]))) : (targetEnt.uiElement.bgColor[3] ?? 0.85);
                targetEnt.uiElement.bgColor = [r, g, b, a];
              }
            }
            return 0;
          }
          if (target === 'Audio' && callMethod === 'PlayOneShot') {
            this.audioOneShots.push({
              clipPath: String(args[0] ?? ''),
              volume: Math.max(0, Math.min(1, Number(args[1] ?? 0.8))),
              pitch: args[2] !== undefined ? Math.max(0.25, Math.min(3.0, Number(args[2]))) : undefined,
            });
            return 0;
          }
          if (target === 'Prefab' && callMethod === 'Instantiate') {
            const tplName = String(args[0] ?? '');
            const px = Number(args[1] ?? entity.transform.position[0]);
            const py = Number(args[2] ?? entity.transform.position[1]);
            const pz = Number(args[3] ?? entity.transform.position[2]);
            const tpl = scene.entities.find((e) => e.name === tplName);
            const newId = `inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            const spawned: EntityData = tpl
              ? {
                  ...JSON.parse(JSON.stringify(tpl)),
                  id: newId,
                  name: `${tpl.name}_Clone`,
                  parentId: null,
                  active: true,
                  transform: {
                    ...tpl.transform,
                    position: [px, py, pz],
                  },
                }
              : {
                  id: newId,
                  name: tplName || 'SpawnedObject',
                  tag: 'Untagged',
                  active: true,
                  parentId: null,
                  transform: { position: [px, py, pz], rotation: [0, 0, 0], scale: [1, 1, 1] },
                  meshRenderer: {
                    enabled: true,
                    meshType: 'Cube',
                    meshAssetPath: '',
                    materialAssetPath: '',
                    albedoTexturePath: '',
                    albedoColor: [0.85, 0.45, 0.25, 1],
                    metallic: 0.2,
                    roughness: 0.45,
                    clearcoat: 0,
                    normalStrength: 1,
                    textureTiling: [1, 1],
                    emissiveColor: [0, 0, 0],
                    emissiveStrength: 0,
                    castShadows: true,
                    receiveShadows: true,
                    doubleSided: false,
                  },
                };
            scene.entities.push(spawned);
            return spawned.name;
          }
          if (target === 'Object' && callMethod === 'Destroy') {
            const targetName = String(args[0] ?? '');
            const victim = targetName
              ? scene.entities.find((e) => e.name === targetName || e.id === targetName)
              : entity;
            if (victim) {
              if (victim.active && victim.script?.enabled) {
                const vCls = this.classes.get(victim.script.className);
                const vDestroy = vCls?.methods.get('OnDestroy');
                if (vCls && vDestroy && victim.id !== entity.id) {
                  this.invokeMethod(scene, victim, vCls, vDestroy, [], input, physics, dt, elapsed);
                }
              }
              victim.active = false;
              this.invalidateEntityLifetime(victim.id);
            }
            return 0;
          }
          if (
            (target === null && callMethod === 'StartCoroutine') ||
            (target === 'Coroutine' && callMethod === 'WaitForSeconds')
          ) {
            const mName = String(args[0] ?? '');
            const delay = Math.max(0.01, Number(args[1] ?? 0.5));
            const epoch = this.getEntityEpoch(entity.id);
            const targetMethod = compiled.methods.get(mName);
            const jsGenFn = compiled.jsMethods.get(mName);
            if (mName && targetMethod?.isCoroutine && jsGenFn) {
              const gen = jsGenFn(makeJsCtx(true, false)) as Generator<unknown, unknown, unknown>;
              try {
                const first = gen.next();
                if (!first.done) {
                  const yielded = first.value as { type?: string; seconds?: number } | null;
                  const waitSec = yielded?.type === 'waitSeconds' ? Math.max(0.001, Number(yielded.seconds ?? 0.016)) : 0;
                  this.generatorCoroutines.push({
                    entityId: entity.id,
                    entityEpoch: epoch,
                    className: compiled.className,
                    methodName: mName,
                    generator: gen,
                    resumeAt: elapsed + waitSec,
                  });
                }
              } catch (err) {
                this.logs.push({ level: 'ERROR', message: `[${compiled.className}] Coroutine error: ${(err as Error).message}` });
              }
            } else if (mName) {
              this.coroutines.push({
                entityId: entity.id,
                entityEpoch: epoch,
                className: compiled.className,
                methodName: mName,
                triggerAt: elapsed + delay,
              });
            }
            return 0;
          }
          if (target === 'AudioSource' && entity.audioSource) {
            if (callMethod === 'SetVolume') {
              entity.audioSource.volume = Math.max(0, Math.min(1, Number(args[0] ?? 0.8)));
            } else if (callMethod === 'Play') {
              entity.audioSource.enabled = true;
            } else if (callMethod === 'Stop') {
              entity.audioSource.enabled = false;
            }
            return 0;
          }
          if (target === 'VideoPlayer' && entity.videoPlayer) {
            if (callMethod === 'Play') entity.videoPlayer.enabled = true;
            else if (callMethod === 'Pause') entity.videoPlayer.playbackSpeed = 0;
            else if (callMethod === 'SetSpeed') {
              entity.videoPlayer.playbackSpeed = Math.max(0.1, Number(args[0] ?? 1));
            }
            return 0;
          }
          if (target === 'Light') {
            if (callMethod === 'SetIntensity') {
              const v = Math.max(0, Number(args[0] ?? 1));
              if (entity.directionalLight) entity.directionalLight.intensity = v;
              if (entity.pointLight) entity.pointLight.intensity = v;
              if (entity.spotLight) entity.spotLight.intensity = v;
            }
            return 0;
          }
          if (target === 'Lighting') {
            scene.environment = clampEnvironmentSettings(scene.environment);
            if (callMethod === 'SetExposure') {
              scene.environment.exposure = Math.max(0.4, Math.min(2.5, Number(args[0] ?? 1)));
            } else if (callMethod === 'SetTimeOfDay') {
              scene.environment.timeOfDayHours = ((Number(args[0] ?? 12) % 24) + 24) % 24;
            } else if (callMethod === 'SetWeather') {
              const w = String(args[0] ?? 'Clear');
              if (w === 'Clear' || w === 'Rain' || w === 'Snow' || w === 'Storm') {
                scene.environment.weather = w;
              }
            }
            return 0;
          }
          if (target === 'SceneManager' && callMethod === 'GetActiveSceneName') {
            return scene.sceneName;
          }
          if (target === 'Input' && (callMethod === 'GetKey' || callMethod === 'GetKeyDown')) {
            const key = String(args[0] ?? '').toUpperCase();
            if (key === 'W') return input.w;
            if (key === 'A') return input.a;
            if (key === 'S') return input.s;
            if (key === 'D') return input.d;
            if (key === 'SPACE') return input.space;
            if (key === 'SHIFT') return input.shift;
            return false;
          }
          if (target === 'Mathf') {
            const a = Number(args[0] ?? 0);
            const b = Number(args[1] ?? 0);
            const c = Number(args[2] ?? 0);
            if (callMethod === 'Sin') return Math.sin(a);
            if (callMethod === 'Cos') return Math.cos(a);
            if (callMethod === 'Atan2') return Math.atan2(a, b);
            if (callMethod === 'Abs') return Math.abs(a);
            if (callMethod === 'Floor') return Math.floor(a);
            if (callMethod === 'Ceil') return Math.ceil(a);
            if (callMethod === 'Round') return Math.round(a);
            if (callMethod === 'Sqrt') return Math.sqrt(Math.max(0, a));
            if (callMethod === 'Min') return Math.min(a, b);
            if (callMethod === 'Max') return Math.max(a, b);
            if (callMethod === 'Clamp') return Math.max(b, Math.min(c, a));
            if (callMethod === 'Lerp') return a + (b - a) * c;
            if (callMethod === 'MoveTowards') {
              const d = b - a;
              return Math.abs(d) <= c ? b : a + Math.sign(d) * c;
            }
            if (callMethod === 'PingPong') {
              const len = Math.max(1e-5, b);
              const t = ((a % (len * 2)) + len * 2) % (len * 2);
              return len - Math.abs(t - len);
            }
            if (callMethod === 'Repeat') {
              const len = Math.max(1e-5, b);
              return ((a % len) + len) % len;
            }
            if (callMethod === 'SmoothStep') {
              const u = Math.max(0, Math.min(1, c));
              const smooth = u * u * (3 - 2 * u);
              return a + (b - a) * smooth;
            }
            return 0;
          }
          if (target === 'Physics') {
            if (callMethod === 'Raycast') {
              const hit = physics.raycast(
                scene,
                [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)],
                [Number(args[3] ?? 0), Number(args[4] ?? -1), Number(args[5] ?? 0)],
                Number(args[6] ?? 100),
              );
              this.lastRaycastHit = {
                hit: hit.hit,
                entityName: hit.entityName,
                distance: hit.distance,
                point: hit.point,
              };
              return hit.hit;
            }
            if (callMethod === 'SphereCast') {
              const hit = shapeCastScene(scene, {
                shape: 'Sphere',
                origin: [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)],
                dir: [Number(args[3] ?? 0), Number(args[4] ?? -1), Number(args[5] ?? 0)],
                radius: Number(args[6] ?? 0.5),
                maxDist: Number(args[7] ?? 100),
              });
              this.lastRaycastHit = {
                hit: hit.hit,
                entityName: hit.entityName,
                distance: hit.distance,
                point: hit.point,
              };
              return hit.hit;
            }
            if (callMethod === 'BoxCast') {
              const hit = shapeCastScene(scene, {
                shape: 'Box',
                origin: [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)],
                dir: [Number(args[3] ?? 0), Number(args[4] ?? -1), Number(args[5] ?? 0)],
                halfExtents: [Number(args[6] ?? 0.5), Number(args[7] ?? 0.5), Number(args[8] ?? 0.5)],
                maxDist: Number(args[9] ?? 100),
              });
              this.lastRaycastHit = {
                hit: hit.hit,
                entityName: hit.entityName,
                distance: hit.distance,
                point: hit.point,
              };
              return hit.hit;
            }
            if (callMethod === 'CapsuleCast') {
              const hit = shapeCastScene(scene, {
                shape: 'Capsule',
                origin: [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)],
                dir: [Number(args[3] ?? 0), Number(args[4] ?? -1), Number(args[5] ?? 0)],
                radius: Number(args[6] ?? 0.4),
                capsuleHeight: Number(args[7] ?? 1.8),
                maxDist: Number(args[8] ?? 100),
              });
              this.lastRaycastHit = {
                hit: hit.hit,
                entityName: hit.entityName,
                distance: hit.distance,
                point: hit.point,
              };
              return hit.hit;
            }
            if (callMethod === 'OverlapSphere') {
              const cx = Number(args[0] ?? 0);
              const cy = Number(args[1] ?? 0);
              const cz = Number(args[2] ?? 0);
              const r = Math.max(0.01, Number(args[3] ?? 2));
              let count = 0;
              let closestName = '';
              let closestDist = Infinity;
              let closestPoint: [number, number, number] = [cx, cy, cz];
              for (const ent of scene.entities) {
                if (!ent.active || !ent.collider?.enabled) continue;
                const p = ent.transform.position;
                const entR = ent.collider.radius ?? Math.max(...ent.transform.scale) * 0.5;
                const d = Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz);
                if (d <= r + entR) {
                  count += 1;
                  if (d < closestDist) {
                    closestDist = d;
                    closestName = ent.name;
                    closestPoint = [p[0], p[1], p[2]];
                  }
                }
              }
              if (count > 0) {
                this.lastRaycastHit = {
                  hit: true,
                  entityName: closestName,
                  distance: closestDist,
                  point: closestPoint,
                };
              }
              return count;
            }
            if (callMethod === 'OverlapBox') {
              const cx = Number(args[0] ?? 0);
              const cy = Number(args[1] ?? 0);
              const cz = Number(args[2] ?? 0);
              const hx = Math.max(0.01, Number(args[3] ?? 1));
              const hy = Math.max(0.01, Number(args[4] ?? 1));
              const hz = Math.max(0.01, Number(args[5] ?? 1));
              let count = 0;
              for (const ent of scene.entities) {
                if (!ent.active || !ent.collider?.enabled) continue;
                const p = ent.transform.position;
                const sx = (ent.collider.size[0] ?? ent.transform.scale[0]) * 0.5;
                const sy = (ent.collider.size[1] ?? ent.transform.scale[1]) * 0.5;
                const sz = (ent.collider.size[2] ?? ent.transform.scale[2]) * 0.5;
                if (
                  Math.abs(p[0] - cx) <= hx + sx &&
                  Math.abs(p[1] - cy) <= hy + sy &&
                  Math.abs(p[2] - cz) <= hz + sz
                ) {
                  count += 1;
                }
              }
              return count;
            }
            return false;
          }
          if (target === 'Object' && callMethod === 'FindWithTag') {
            const tag = String(args[0] ?? '');
            const found = scene.entities.find((e) => e.active && e.tag === tag);
            return found ? found.id : '';
          }
          if (target === 'Netcode') {
            if (callMethod === 'SendServerRpc' || callMethod === 'SendClientRpc') {
              const kind = callMethod === 'SendServerRpc' ? 'ServerRpc' : 'ClientRpc';
              const methodName = String(args[0] ?? 'RpcPing');
              const payload = String(args[1] ?? '');
              this.rpcOutbox.push({
                kind,
                methodName,
                payload,
                senderEntityId: entity.id,
                senderEntityName: entity.name,
                time: elapsed,
              });
              this.events.push({
                name: `${kind}:${methodName}`,
                payload,
                time: elapsed,
              });
            }
            return 0;
          }
          if (
            target === 'SceneManager' &&
            (callMethod === 'LoadScene' || callMethod === 'LoadSceneAdditive')
          ) {
            const targetScene = String(args[0] ?? '').trim();
            if (targetScene) {
              const payload =
                callMethod === 'LoadSceneAdditive' ? `additive:${targetScene}` : targetScene;
              this.pendingSceneLoads.push(payload);
              this.events.push({
                name: `SceneManager.${callMethod}`,
                payload: targetScene,
                time: elapsed,
              });
            }
            return 0;
          }
          if (target === 'EventBus' && callMethod === 'Emit') {
            this.events.push({
              name: String(args[0] ?? 'Event'),
              payload: String(args[1] ?? ''),
              time: elapsed,
            });
            return 0;
          }
          if (target === null && compiled.methods.has(callMethod)) {
            const localMethod = compiled.methods.get(callMethod)!;
            return this.invokeMethod(scene, entity, compiled, localMethod, args as Array<number | string | boolean>, input, physics, dt, elapsed, throwOnAssert);
          }
          if (target === 'Assert') {
            let ok = true;
            let errMsg = `Assert.${callMethod} failed`;
            if (callMethod === 'AreEqual') {
              const a = args[0];
              const b = args[1];
              ok =
                typeof a === 'number' && typeof b === 'number'
                  ? Math.abs(a - b) <= 1e-4
                  : a === b;
              errMsg = `Expected <${String(a)}>, got <${String(b)}>`;
            } else if (callMethod === 'IsTrue') {
              ok = Boolean(args[0]);
              errMsg = `Expected true, got <${String(args[0])}>`;
            } else if (callMethod === 'IsFalse') {
              ok = !Boolean(args[0]);
              errMsg = `Expected false, got <${String(args[0])}>`;
            } else if (callMethod === 'Greater') {
              ok = Number(args[0]) > Number(args[1]);
              errMsg = `Expected ${String(args[0])} > ${String(args[1])}`;
            }
            if (!ok) {
              if (throwOnAssert) {
                throw new Error(errMsg);
              }
              this.logs.push({ level: 'ERROR', message: `[${compiled.className}] ${errMsg}` });
            }
            return ok;
          }
          if (target === 'Debug') {
            const lvl =
              callMethod === 'LogError'
                ? 'ERROR'
                : callMethod === 'LogWarning'
                ? 'WARN'
                : 'INFO';
            this.logs.push({
              level: lvl,
              message: `[${compiled.className}] ${String(args[0] ?? '')}`,
            });
            return 0;
          }
          return 0;
    };

    const evalExpr = (expr: ExprNode, extraLocals?: Map<string, unknown>): unknown => {
      switch (expr.type) {
        case 'Number':
          return expr.value;
        case 'String':
          return expr.value;
        case 'Bool':
          return expr.value;
        case 'Ident':
          if (extraLocals?.has(expr.name)) return extraLocals.get(expr.name);
          return getVar(expr.name);
        case 'Unary': {
          const r = evalExpr(expr.right, extraLocals);
          return expr.op === '-' ? -Number(r) : !Boolean(r);
        }
        case 'Binary': {
          const l = evalExpr(expr.left, extraLocals);
          const r = evalExpr(expr.right, extraLocals);
          if (expr.op === '+' && (typeof l === 'string' || typeof r === 'string')) {
            return String(l) + String(r);
          }
          const nl = Number(l);
          const nr = Number(r);
          switch (expr.op) {
            case '+': return nl + nr;
            case '-': return nl - nr;
            case '*': return nl * nr;
            case '/': return Math.abs(nr) < 1e-7 ? 0 : nl / nr;
            case '<': return nl < nr;
            case '>': return nl > nr;
            case '<=': return nl <= nr;
            case '>=': return nl >= nr;
            case '==': return l === r;
            case '!=': return l !== r;
            case '&&': return Boolean(l) && Boolean(r);
            case '||': return Boolean(l) || Boolean(r);
            default: return 0;
          }
        }
        case 'Await':
          return evalExpr(expr.expr, extraLocals);
        case 'New': {
          const args = expr.args.map((a) => evalExpr(a, extraLocals));
          const inits = (expr.initializers ?? []).map((a) => evalExpr(a, extraLocals));
          return createObjectInstance(expr.typeName, args, inits);
        }
        case 'Call': {
          const args = expr.args.map((a) => evalExpr(a, extraLocals));
          return dispatchApiCall(expr.target, expr.method, args);
        }
        case 'MethodCall': {
          const obj = evalExpr(expr.object, extraLocals);
          const args = expr.args.map((a) => evalExpr(a, extraLocals));
          return callObjectMethod(obj, expr.method, args);
        }
        case 'Member': {
          const obj = evalExpr(expr.object, extraLocals);
          return getObjectMember(obj, expr.member);
        }
        case 'Index': {
          const obj = evalExpr(expr.object, extraLocals);
          const idx = evalExpr(expr.index, extraLocals);
          return getObjectIndex(obj, idx);
        }
        case 'Lambda': {
          return (...callArgs: unknown[]) => {
            const scoped = new Map(extraLocals ?? []);
            expr.params.forEach((p, idx) => {
              scoped.set(p, callArgs[idx]);
            });
            return evalExpr(expr.body, scoped);
          };
        }
      }
    };

    const makeJsCtx = (isCoroutineCtx: boolean, isAsyncCtx: boolean): Record<string, unknown> => ({
      getBuiltin: (name: string) => getVar(name),
      getField: (name: string) => (fields.has(name) ? fields.get(name)! : 0),
      getVar: (name: string) => getVar(name),
      assignVar: (name: string, op: string, val: unknown) => {
        if (op === '=') {
          setVar(name, val);
          return;
        }
        const cur = Number(getVar(name));
        const num = Number(val);
        if (op === '+=') setVar(name, cur + num);
        else if (op === '-=') setVar(name, cur - num);
        else if (op === '*=') setVar(name, cur * num);
        else if (op === '/=') setVar(name, Math.abs(num) < 1e-7 ? cur : cur / num);
      },
      safeDiv: (a: number, b: number) => (Math.abs(Number(b)) < 1e-7 ? 0 : Number(a) / Number(b)),
      newObject: (typeName: string, args: unknown[], initializers: unknown[] = []) =>
        createObjectInstance(typeName, args, initializers),
      callObjMethod: (obj: unknown, methodName: string, args: unknown[]) =>
        callObjectMethod(obj, methodName, args),
      getObjMember: (obj: unknown, memberName: string) => getObjectMember(obj, memberName),
      getObjIndex: (obj: unknown, idx: unknown) => getObjectIndex(obj, idx),
      setObjIndex: (obj: unknown, idx: unknown, op: string, val: unknown) =>
        setObjectIndex(obj, idx, op, val),
      waitForSeconds: (sec: number) => {
        const s = Math.max(0.001, Number(sec || 0.01));
        if (isCoroutineCtx) return { type: 'waitSeconds', seconds: s };
        const capturedEpoch = this.getEntityEpoch(entity.id);
        if (!entity.active || capturedEpoch !== this.getEntityEpoch(entity.id)) {
          return Promise.reject(new EntityCancelledError(entity.id));
        }
        return new Promise<void>((resolve, reject) => {
          this.asyncWaiters.push({
            entityId: entity.id,
            entityEpoch: capturedEpoch,
            triggerAt: this.currentFrameTiming.elapsed + s,
            resolve: () => {
              if (!entity.active || capturedEpoch !== this.getEntityEpoch(entity.id)) {
                reject(new EntityCancelledError(entity.id));
              } else {
                resolve();
              }
            },
            reject,
          });
        });
      },
      startCoroutine: (methodName: string, delaySec = 0) =>
        dispatchApiCall(null, 'StartCoroutine', [methodName, delaySec]),
      invokeSelf: (mName: string, args: Array<number | string | boolean>) => {
        const sub = compiled.methods.get(mName);
        if (!sub) return 0;
        return this.invokeMethod(scene, entity, compiled, sub, args, input, physics, dt, elapsed, throwOnAssert);
      },
      getComponent: (compName: string) => this.getOrCacheComponent(entity, compName),
      callApi: (target: string, mName: string, args: Array<unknown>) => {
        if (isAsyncCtx && target === 'Task' && mName === 'Delay') {
          const ms = Math.max(1, Number(args[0] ?? 10));
          const capturedEpoch = this.getEntityEpoch(entity.id);
          return new Promise<void>((resolve, reject) => {
            this.asyncWaiters.push({
              entityId: entity.id,
              entityEpoch: capturedEpoch,
              triggerAt: this.currentFrameTiming.elapsed + ms / 1000,
              resolve: () => {
                if (!entity.active || capturedEpoch !== this.getEntityEpoch(entity.id)) {
                  reject(new EntityCancelledError(entity.id));
                } else {
                  resolve();
                }
              },
              reject,
            });
          });
        }
        return dispatchApiCall(target || null, mName, args);
      },
    });

    const maybeBreakAt = (stmt: StmtNode) => {
      if (stmt.type === 'Block' || throwOnAssert) return;
      frameEntry.line = stmt.line;
      this.execCursor += 1;
      const cur = this.execCursor;
      if (this.debugMode === 'idle') return;
      if (this.resumeTargetCursor >= 0 && cur <= this.resumeTargetCursor) return;

      const hitBp = this.breakpoints.has(`${compiled.className}:${stmt.line}`);
      const shouldStepInto = this.debugMode === 'steppingInto';
      const shouldStepOver =
        this.debugMode === 'steppingOver' && this.callStack.length <= this.stepBaseDepth;

      if (hitBp || shouldStepInto || shouldStepOver) {
        this.lastPausedCursor = cur;
        const localsObj: Record<string, number | string | boolean> = {};
        for (const [k, v] of locals.entries()) {
          localsObj[k] =
            typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean'
              ? v
              : String(v);
        }
        const fieldsObj: Record<string, number | string | boolean> = {};
        for (const [k, v] of fields.entries()) fieldsObj[k] = v;
        throw new DebugBreakSignal({
          mode: 'paused',
          className: compiled.className,
          methodName: method.name,
          entityId: entity.id,
          entityName: entity.name,
          line: stmt.line,
          locals: localsObj,
          fields: fieldsObj,
          callStack: this.callStack.map((f) => ({ ...f })),
          cursor: cur,
        });
      }
    };

    const execStmt = (stmt: StmtNode): boolean => {
      maybeBreakAt(stmt);
      switch (stmt.type) {
        case 'Block':
          for (const s of stmt.statements) {
            if (execStmt(s)) return true;
          }
          return false;
        case 'VarDecl':
          locals.set(stmt.name, stmt.init ? evalExpr(stmt.init) : 0);
          return false;
        case 'Assign': {
          const val = evalExpr(stmt.value);
          if (stmt.op === '=') {
            setVar(stmt.name, val);
          } else {
            const cur = Number(getVar(stmt.name));
            const num = Number(val);
            if (stmt.op === '+=') setVar(stmt.name, cur + num);
            else if (stmt.op === '-=') setVar(stmt.name, cur - num);
            else if (stmt.op === '*=') setVar(stmt.name, cur * num);
            else if (stmt.op === '/=') setVar(stmt.name, Math.abs(num) < 1e-7 ? cur : cur / num);
          }
          return false;
        }
        case 'IndexAssign': {
          const obj = getVar(stmt.name);
          const idx = evalExpr(stmt.index);
          const val = evalExpr(stmt.value);
          setObjectIndex(obj, idx, stmt.op, val);
          return false;
        }
        case 'Expr':
          evalExpr(stmt.expr);
          return false;
        case 'If':
          if (Boolean(evalExpr(stmt.condition))) return execStmt(stmt.thenBranch);
          if (stmt.elseBranch) return execStmt(stmt.elseBranch);
          return false;
        case 'While': {
          let guard = 0;
          while (Boolean(evalExpr(stmt.condition)) && guard < 128) {
            guard += 1;
            if (execStmt(stmt.body)) return true;
          }
          return false;
        }
        case 'For': {
          if (stmt.init) execStmt(stmt.init);
          let guard = 0;
          while ((stmt.condition ? Boolean(evalExpr(stmt.condition)) : true) && guard < 128) {
            guard += 1;
            if (execStmt(stmt.body)) return true;
            if (stmt.step) execStmt(stmt.step);
          }
          return false;
        }
        case 'YieldReturn':
          return false;
        case 'Return':
          if (stmt.value) {
            returnValue = evalExpr(stmt.value) as number | string | boolean;
          }
          return true;
      }
    };

    try {
      const canUseTranspiledJs =
        this.debugMode === 'idle' &&
        this.breakpoints.size === 0 &&
        !throwOnAssert &&
        compiled.jsMethods.has(method.name);

      if (canUseTranspiledJs) {
        const jsFn = compiled.jsMethods.get(method.name)!;
        const jsCtx = makeJsCtx(Boolean(method.isCoroutine), Boolean(method.isAsync));
        const res = jsFn(jsCtx, ...argVals);
        if (method.isCoroutine && res && typeof (res as Generator).next === 'function') {
          const gen = res as Generator<unknown, unknown, unknown>;
          const first = gen.next();
          if (!first.done) {
            const yielded = first.value as { type?: string; seconds?: number } | null;
            const waitSec = yielded?.type === 'waitSeconds' ? Math.max(0.001, Number(yielded.seconds ?? 0.016)) : 0;
            this.generatorCoroutines.push({
              entityId: entity.id,
              entityEpoch: this.getEntityEpoch(entity.id),
              className: compiled.className,
              methodName: method.name,
              generator: gen,
              resumeAt: elapsed + waitSec,
            });
          }
        } else if (method.isAsync && res && typeof (res as Promise<unknown>).then === 'function') {
          const tracked = (res as Promise<unknown>).catch((err) => {
            if (!(err instanceof EntityCancelledError)) {
              this.logs.push({
                level: 'ERROR',
                message: `[${compiled.className}.${method.name}] Async error: ${(err as Error).message}`,
              });
            }
          });
          this.inFlightAsyncPromises.push(tracked);
        } else if (typeof res === 'number' || typeof res === 'string' || typeof res === 'boolean') {
          returnValue = res;
        }
      } else {
        execStmt(method.body);
      }
      const durMs = Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs);
      const prevMetric = this.profileMetrics.get(compiled.className) ?? { calls: 0, totalMs: 0, maxMs: 0 };
      prevMetric.calls += 1;
      prevMetric.totalMs += durMs;
      if (durMs > prevMetric.maxMs) prevMetric.maxMs = durMs;
      this.profileMetrics.set(compiled.className, prevMetric);
      return returnValue;
    } finally {
      this.callStack.pop();
    }
  }
}

export interface CSharpSymbolOutlineItem {
  kind: 'class' | 'field' | 'method';
  name: string;
  detail: string;
  line: number;
}

/**
 * Lightweight C# Language Service providing .csproj-aware symbol tables,
 * context-sensitive completions (member dot triggers, LINQ, generics, base classes),
 * and structured compiler diagnostics.
 */
export class CSharpLanguageService {
  private fileCache = new Map<string, string>();
  private targetFramework = 'net10.0';

  public configureCsproj(csprojXml: string): void {
    const tfmMatch = /<TargetFramework>([^<]+)<\/TargetFramework>/i.exec(csprojXml);
    if (tfmMatch?.[1]) {
      this.targetFramework = tfmMatch[1].trim();
    }
  }

  public getTargetFramework(): string {
    return this.targetFramework;
  }

  public indexWorkspaceFiles(files: Array<{ filename: string; content: string }>): void {
    this.fileCache.clear();
    for (const f of files) {
      this.fileCache.set(f.filename, f.content);
    }
  }

  public getSymbolOutline(source: string): CSharpSymbolOutlineItem[] {
    const items: CSharpSymbolOutlineItem[] = [];
    const lines = source.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const ln = i + 1;
      const line = lines[i];
      const clsMatch = /\bclass\s+([A-Za-z_]\w*)(?:\s*:\s*([A-Za-z_]\w*))?/.exec(line);
      if (clsMatch) {
        items.push({
          kind: 'class',
          name: clsMatch[1],
          detail: clsMatch[2] ? `: ${clsMatch[2]}` : 'class',
          line: ln,
        });
        continue;
      }
      const methodMatch =
        /^\s*(?:public|private|protected|internal|override|virtual|static|async|\s)+\s*([A-Za-z_][\w<>[\]]*)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(
          line,
        );
      if (methodMatch && !['if', 'while', 'for', 'switch', 'catch'].includes(methodMatch[2])) {
        items.push({
          kind: 'method',
          name: methodMatch[2],
          detail: `${methodMatch[1]}(${methodMatch[3]})`,
          line: ln,
        });
        continue;
      }
      const fieldMatch =
        /^\s*(?:public|private|protected|internal|readonly|static|\s)+\s*([A-Za-z_][\w<>[\], ]*)\s+([A-Za-z_]\w*)\s*(?:=|;)/.exec(
          line,
        );
      if (fieldMatch && !['return', 'using', 'namespace', 'class'].includes(fieldMatch[1])) {
        items.push({
          kind: 'field',
          name: fieldMatch[2],
          detail: fieldMatch[1].trim(),
          line: ln,
        });
      }
    }
    return items;
  }

  public getCompletions(
    source: string,
    cursorOffset: number,
    extraFiles: Array<{ filename: string; content: string }> = [],
  ): CSharpCompletionItem[] {
    const before = source.slice(0, Math.max(0, cursorOffset));
    const dotMatch = /([A-Za-z_]\w*)\.\s*([A-Za-z_]*)$/.exec(before);
    const prefixMatch = /([A-Za-z_]\w*)$/.exec(before);

    const outline = this.getSymbolOutline(source);
    const workspaceSymbols: CSharpCompletionItem[] = [];
    for (const item of outline) {
      workspaceSymbols.push({
        label: item.name,
        insertText: item.kind === 'method' ? `${item.name}()` : item.name,
        kind: item.kind === 'class' ? 'Lifecycle' : 'Api',
        detail: `${item.detail} (Ln ${item.line})`,
      });
    }
    for (const f of extraFiles) {
      for (const item of this.getSymbolOutline(f.content)) {
        if (item.kind === 'class') {
          workspaceSymbols.push({
            label: item.name,
            insertText: item.name,
            kind: 'Lifecycle',
            detail: `${f.filename} ${item.detail}`,
          });
        }
      }
    }

    const linqCompletions: CSharpCompletionItem[] = [
      { label: '.Where(x => ...)', insertText: 'Where(x => x > 0)', kind: 'Api', detail: 'LINQ filter sequence' },
      { label: '.Select(x => ...)', insertText: 'Select(x => x)', kind: 'Api', detail: 'LINQ map elements' },
      { label: '.FirstOrDefault()', insertText: 'FirstOrDefault()', kind: 'Api', detail: 'LINQ first match or default' },
      { label: '.OrderBy(x => ...)', insertText: 'OrderBy(x => x)', kind: 'Api', detail: 'LINQ ascending sort' },
      { label: '.Any()', insertText: 'Any()', kind: 'Api', detail: 'LINQ check non-empty' },
      { label: '.Count()', insertText: 'Count()', kind: 'Api', detail: 'LINQ element count' },
      { label: '.ToList()', insertText: 'ToList()', kind: 'Api', detail: 'Materialize List<T>' },
      { label: 'List<float>', insertText: 'List<float> items = new List<float>();', kind: 'Keyword', detail: 'Generic collection' },
      { label: 'Dictionary<string, float>', insertText: 'Dictionary<string, float> map = new Dictionary<string, float>();', kind: 'Keyword', detail: 'Generic key-value map' },
    ];

    const pool = [...workspaceSymbols, ...ORVEX_CSHARP_COMPLETIONS, ...linqCompletions];
    if (dotMatch) {
      const target = dotMatch[1];
      const memberQ = dotMatch[2].toLowerCase();
      const filteredByTarget = pool.filter(
        (c) =>
          c.label.toLowerCase().startsWith(`${target.toLowerCase()}.`) ||
          c.label.startsWith('.'),
      );
      const narrowed = filteredByTarget
        .filter((c) => !memberQ || c.label.toLowerCase().includes(memberQ))
        .map((c) => ({
          ...c,
          insertText: c.insertText.startsWith(`${target}.`)
            ? c.insertText.slice(target.length + 1)
            : c.insertText,
        }));
      if (narrowed.length > 0) return narrowed.slice(0, 16);
    }

    const q = prefixMatch?.[1]?.toLowerCase() ?? '';
    if (!q) return pool.slice(0, 16);
    return pool
      .filter((c) => c.label.toLowerCase().includes(q) || c.detail.toLowerCase().includes(q))
      .slice(0, 16);
  }

  public getDiagnostics(
    filename: string,
    source: string,
    extraFiles: Array<{ filename: string; content: string }> = [],
  ): CSharpDiagnostic[] {
    const tempRuntime = new CSharpRuntime();
    for (const f of extraFiles) {
      if (f.filename !== filename) {
        tempRuntime.compileScriptSource(f.filename, f.content);
      }
    }
    const res = tempRuntime.compileScriptSource(filename, source);
    return res.diagnostics.map((d) => ({
      ...d,
      code: d.code ?? 'CS1002',
      severity: d.severity ?? 'error',
    }));
  }
}

export const sharedCSharpLanguageService = new CSharpLanguageService();

