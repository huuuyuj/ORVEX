import { clampEnvironmentSettings } from './environment';
import { PhysicsWorld, shapeCastScene } from './physicsWorld';
import { EntityData, SceneDocument } from './types';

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
  | { type: 'Call'; target: string | null; method: string; args: ExprNode[] };

type StmtNode =
  | { type: 'Block'; line: number; statements: StmtNode[] }
  | { type: 'VarDecl'; line: number; name: string; init: ExprNode | null }
  | { type: 'Assign'; line: number; name: string; op: string; value: ExprNode }
  | { type: 'Expr'; line: number; expr: ExprNode }
  | { type: 'If'; line: number; condition: ExprNode; thenBranch: StmtNode; elseBranch: StmtNode | null }
  | { type: 'While'; line: number; condition: ExprNode; body: StmtNode }
  | { type: 'For'; line: number; init: StmtNode | null; condition: ExprNode | null; step: StmtNode | null; body: StmtNode }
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
  params: string[];
  body: StmtNode;
  isTest?: boolean;
}

interface CompiledClass {
  className: string;
  fields: FieldDecl[];
  methods: Map<string, MethodDecl>;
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
  { label: 'UI.SetProgress', insertText: 'UI.SetProgress("HUD_Bar", 0.75f);', kind: 'Api', detail: '(string widgetName, float 0..1)' },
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
  { label: 'OnStart', insertText: 'public override void OnStart()\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Called on first frame' },
  { label: 'OnUpdate', insertText: 'public override void OnUpdate(float dt)\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Called every render frame' },
  { label: 'OnFixedUpdate', insertText: 'public override void OnFixedUpdate(float fixedDt)\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Called every fixed physics tick' },
  { label: 'OnTriggerEnter', insertText: 'public override void OnTriggerEnter(string otherName)\n    {\n        \n    }', kind: 'Lifecycle', detail: 'Physics trigger enter callback' },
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
    if (['==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '++', '--'].includes(two)) {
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

    if (this.match(':')) {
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
      while (
        ['public', 'private', 'protected', 'internal', 'override', 'virtual', 'static', 'readonly'].includes(
          this.peek().text,
        )
      ) {
        const mod = this.next().text;
        if (mod === 'public') isPublic = true;
      }
      if (this.peek().text === '}') break;

      const typeOrVoid = this.next();
      const memberNameTok = this.next();
      if (memberNameTok.kind !== 'Identifier') {
        this.diagnostics.push({
          line: memberNameTok.line,
          column: memberNameTok.column,
          message: `Invalid member declaration near '${typeOrVoid.text}'`,
        });
        break;
      }

      if (this.peek().text === '(') {
        this.next(); // (
        const params: string[] = [];
        while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ')') {
          this.next(); // param type
          if (this.peek().kind === 'Identifier') {
            params.push(this.next().text);
          }
          if (!this.match(',')) break;
        }
        this.expect(')', "Expected ')' after parameter list");
        const body = this.parseBlock();
        methods.set(memberNameTok.text, { name: memberNameTok.text, params, body, isTest: isTestMethod });
      } else {
        let def: number | string | boolean =
          typeOrVoid.text === 'bool' ? false : typeOrVoid.text === 'string' ? '' : 0;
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
          fieldType: typeOrVoid.text,
          defaultValue: def,
          serializedAttribute: hasSerializeField,
          isPublic,
        });
      }
    }

    this.expect('}', "Expected '}' to close class body");
    return { className, fields, methods };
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

    if (t.text === 'return') {
      this.next();
      const value = this.peek().text === ';' ? null : this.parseExpression();
      this.expect(';', "Expected ';' after return");
      return { type: 'Return', line: t.line, value };
    }

    if (
      ['float', 'int', 'double', 'bool', 'string', 'var'].includes(t.text) &&
      this.peek(1).kind === 'Identifier'
    ) {
      this.next();
      const name = this.next().text;
      let init: ExprNode | null = null;
      if (this.match('=')) {
        init = this.parseExpression();
      }
      this.expect(';', "Expected ';' after variable declaration");
      return { type: 'VarDecl', line: t.line, name, init };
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
    if (this.peek().text === '-' || this.peek().text === '!') {
      const op = this.next().text;
      return { type: 'Unary', op, right: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ExprNode {
    const t = this.peek();
    if (t.kind === 'Number') {
      this.next();
      return { type: 'Number', value: parseFloat(t.text) || 0 };
    }
    if (t.kind === 'String') {
      this.next();
      return { type: 'String', value: t.text };
    }
    if (t.text === 'true' || t.text === 'false') {
      this.next();
      return { type: 'Bool', value: t.text === 'true' };
    }
    if (this.match('(')) {
      const inner = this.parseExpression();
      this.expect(')', "Expected ')'");
      return inner;
    }
    if (t.kind === 'Identifier') {
      let fullName = this.next().text;
      while (this.match('.')) {
        const memberTok = this.next();
        if (this.match('(')) {
          const args: ExprNode[] = [];
          while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ')') {
            args.push(this.parseExpression());
            if (!this.match(',')) break;
          }
          this.expect(')', "Expected ')'");
          return { type: 'Call', target: fullName, method: memberTok.text, args };
        }
        fullName = `${fullName}.${memberTok.text}`;
      }
      if (this.match('(')) {
        const args: ExprNode[] = [];
        while (this.peek().kind !== 'EndOfFile' && this.peek().text !== ')') {
          args.push(this.parseExpression());
          if (!this.match(',')) break;
        }
        this.expect(')', "Expected ')'");
        return { type: 'Call', target: null, method: fullName, args };
      }
      return { type: 'Ident', name: fullName };
    }

    this.diagnostics.push({ line: t.line, column: t.column, message: `Unexpected token '${t.text || 'EOF'}'` });
    this.next();
    return { type: 'Number', value: 0 };
  }
}

interface ScheduledCoroutine {
  entityId: string;
  className: string;
  methodName: string;
  triggerAt: number;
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
          if (node.name === 'Physics.HitDistance') return this.lastRaycastHit.distance;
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

  public resetInstances(): void {
    this.awokenEntities.clear();
    this.startedEntities.clear();
    this.activeCollisions.clear();
    this.activeTriggers.clear();
    this.instanceFields.clear();
    this.coroutines.length = 0;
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
      // Preserve live instance field values for matching field names while seeding newly added fields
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
  ): boolean {
    const entity = scene.entities.find((e) => e.id === entityId && e.active && e.script?.enabled);
    if (!entity?.script) return false;
    const compiled = this.classes.get(entity.script.className);
    const method = compiled?.methods.get(methodName);
    if (!compiled || !method) return false;
    this.invokeMethod(scene, entity, compiled, method, [], input, physics, 0.016, elapsed);
    return true;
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
      if (!entity.script || !entity.script.enabled) continue;
      const compiled = this.classes.get(entity.script.className);
      if (!compiled) continue;
      const destroyMethod = compiled.methods.get('OnDestroy');
      if (destroyMethod) {
        this.invokeMethod(scene, entity, compiled, destroyMethod, [], emptyInput, dummyPhysics, 0, 0);
      }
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
    return {
      success: true,
      className: compiled.className,
      diagnostics: [],
    };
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

    // 2. Step per-entity scripts (OnAwake -> OnStart -> OnUpdate -> OnLateUpdate)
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
        const lateMethod = compiled.methods.get('OnLateUpdate');
        if (lateMethod) {
          this.invokeMethod(scene, entity, compiled, lateMethod, [dt], input, physics, dt, elapsed);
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

      // 3. Flush due scheduled Coroutines
      if (this.coroutines.length > 0) {
        for (let i = this.coroutines.length - 1; i >= 0; i--) {
          const co = this.coroutines[i];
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
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let returnValue: number | string | boolean = 0;
    const fields = this.getFieldsForEntity(entity, compiled);
    const locals = new Map<string, number | string | boolean>();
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

    const getVar = (name: string): number | string | boolean => {
      if (name === 'Time.DeltaTime') return dt;
      if (name === 'Time.ElapsedTime' || name === 'Time.Elapsed') return elapsed;
      if (name === 'Transform.PositionX' || name === 'Transform.Position.X') return entity.transform.position[0];
      if (name === 'Transform.PositionY' || name === 'Transform.Position.Y') return entity.transform.position[1];
      if (name === 'Transform.PositionZ' || name === 'Transform.Position.Z') return entity.transform.position[2];
      if (name === 'Physics.Hit') return this.lastRaycastHit.hit;
      if (name === 'Physics.HitEntity') return this.lastRaycastHit.entityName;
      if (name === 'Physics.HitDistance') return this.lastRaycastHit.distance;
      if (name === 'Physics.HitX') return this.lastRaycastHit.point[0];
      if (name === 'Physics.HitY') return this.lastRaycastHit.point[1];
      if (name === 'Physics.HitZ') return this.lastRaycastHit.point[2];
      if (name === 'Mathf.Deg2Rad') return Math.PI / 180;
      if (name === 'Mathf.Rad2Deg') return 180 / Math.PI;
      if (locals.has(name)) return locals.get(name)!;
      if (fields.has(name)) return fields.get(name)!;
      return 0;
    };

    const setVar = (name: string, val: number | string | boolean) => {
      if (locals.has(name)) locals.set(name, val);
      else if (fields.has(name)) fields.set(name, val);
      else locals.set(name, val);
    };

    const evalExpr = (expr: ExprNode): number | string | boolean => {
      switch (expr.type) {
        case 'Number':
          return expr.value;
        case 'String':
          return expr.value;
        case 'Bool':
          return expr.value;
        case 'Ident':
          return getVar(expr.name);
        case 'Unary': {
          const r = evalExpr(expr.right);
          return expr.op === '-' ? -Number(r) : !Boolean(r);
        }
        case 'Binary': {
          const l = evalExpr(expr.left);
          const r = evalExpr(expr.right);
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
        case 'Call': {
          const args = expr.args.map(evalExpr);
          if (expr.target === 'Transform') {
            if (expr.method === 'Translate') {
              entity.transform.position[0] += Number(args[0] ?? 0);
              entity.transform.position[1] += Number(args[1] ?? 0);
              entity.transform.position[2] += Number(args[2] ?? 0);
            } else if (expr.method === 'Rotate') {
              entity.transform.rotation[0] += Number(args[0] ?? 0);
              entity.transform.rotation[1] += Number(args[1] ?? 0);
              entity.transform.rotation[2] += Number(args[2] ?? 0);
            } else if (expr.method === 'SetPosition') {
              entity.transform.position = [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)];
            } else if (expr.method === 'SetRotation') {
              entity.transform.rotation = [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)];
            } else if (expr.method === 'LookAt') {
              const tx = Number(args[0] ?? 0) - entity.transform.position[0];
              const ty = Number(args[1] ?? 0) - entity.transform.position[1];
              const tz = Number(args[2] ?? 0) - entity.transform.position[2];
              const horiz = Math.hypot(tx, tz);
              if (horiz > 1e-5) {
                const yaw = (Math.atan2(tx, tz) * 180) / Math.PI;
                const pitch = (-Math.atan2(ty, horiz) * 180) / Math.PI;
                entity.transform.rotation = [pitch, yaw, 0];
              }
            } else if (expr.method === 'SetScale') {
              entity.transform.scale = [
                Math.max(0.01, Number(args[0] ?? 1)),
                Math.max(0.01, Number(args[1] ?? 1)),
                Math.max(0.01, Number(args[2] ?? 1)),
              ];
            }
            return 0;
          }
          if (expr.target === 'Rigidbody' && entity.rigidbody) {
            if (!entity.rigidbody.velocity) entity.rigidbody.velocity = [0, 0, 0];
            if (expr.method === 'AddForce') {
              const invM = 1 / Math.max(0.05, entity.rigidbody.mass);
              entity.rigidbody.velocity[0] += Number(args[0] ?? 0) * invM;
              entity.rigidbody.velocity[1] += Number(args[1] ?? 0) * invM;
              entity.rigidbody.velocity[2] += Number(args[2] ?? 0) * invM;
            } else if (expr.method === 'SetVelocity') {
              entity.rigidbody.velocity = [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)];
            } else if (expr.method === 'SetAngularVelocity') {
              entity.rigidbody.angularVelocity = [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)];
            } else if (expr.method === 'FreezeRotation') {
              entity.rigidbody.freezeRotation = [
                Boolean(args[0] ?? true),
                Boolean(args[1] ?? args[0] ?? true),
                Boolean(args[2] ?? args[0] ?? true),
              ];
            }
            return 0;
          }
          if (expr.target === 'Animator' && entity.animator) {
            if (expr.method === 'Play') {
              entity.animator.currentState = String(args[0] ?? 'Idle');
              entity.animator.activeSkeletalClip = String(args[0] ?? entity.animator.activeSkeletalClip ?? '');
              entity.animator.playing = true;
            } else if (expr.method === 'SetTrigger') {
              const pName = String(args[0] ?? '');
              if (pName) {
                if (!entity.animator.parameters) entity.animator.parameters = {};
                entity.animator.parameters[pName] = true;
              }
            } else if (expr.method === 'SetFloat') {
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
            } else if (expr.method === 'SetInt') {
              const rawName = String(args[0] ?? '');
              const iVal = Math.round(Number(args[1] ?? 0));
              if (rawName) {
                if (!entity.animator.parameters) entity.animator.parameters = {};
                entity.animator.parameters[rawName] = Number.isFinite(iVal) ? iVal : 0;
              }
            } else if (expr.method === 'SetBool') {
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
          if (expr.target === 'NavMeshAgent' && entity.navMeshAgent) {
            if (expr.method === 'SetDestination') {
              entity.navMeshAgent.destination = [
                Number(args[0] ?? 0),
                Number(args[1] ?? 0),
                Number(args[2] ?? 0),
              ];
              entity.navMeshAgent.currentPath = undefined;
            } else if (expr.method === 'Stop') {
              entity.navMeshAgent.destination = null;
              entity.navMeshAgent.currentPath = [];
            }
            return 0;
          }
          if (expr.target === 'UI' || expr.target === 'OrvexUI') {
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
            const targetEnt = findTarget(expr.method === 'SetActive' || expr.method === 'SetVisible');
            if (!targetEnt) {
              return expr.method === 'GetText' ? '' : 0;
            }
            if (expr.method === 'SetActive' || expr.method === 'SetVisible') {
              const visible = Boolean(args[1] ?? true);
              targetEnt.active = visible;
              if (targetEnt.uiElement) targetEnt.uiElement.enabled = visible;
              if (targetEnt.uiCanvas) targetEnt.uiCanvas.enabled = visible;
              return visible ? 1 : 0;
            }
            if (targetEnt.uiElement) {
              if (expr.method === 'SetText') {
                targetEnt.uiElement.text = String(args[1] ?? '');
              } else if (expr.method === 'GetText') {
                return targetEnt.uiElement.text ?? '';
              } else if (expr.method === 'SetProgress') {
                const rawP = Number(args[1] ?? 0);
                targetEnt.uiElement.progress = Math.max(0, Math.min(1, Number.isFinite(rawP) ? rawP : 0));
              } else if (expr.method === 'GetProgress') {
                return targetEnt.uiElement.progress ?? 0;
              } else if (expr.method === 'SetColor') {
                const r = Math.max(0, Math.min(1, Number(args[1] ?? 1)));
                const g = Math.max(0, Math.min(1, Number(args[2] ?? 1)));
                const b = Math.max(0, Math.min(1, Number(args[3] ?? 1)));
                const a = args[4] !== undefined ? Math.max(0, Math.min(1, Number(args[4]))) : (targetEnt.uiElement.color[3] ?? 1);
                targetEnt.uiElement.color = [r, g, b, a];
              } else if (expr.method === 'SetBgColor') {
                const r = Math.max(0, Math.min(1, Number(args[1] ?? 0.1)));
                const g = Math.max(0, Math.min(1, Number(args[2] ?? 0.1)));
                const b = Math.max(0, Math.min(1, Number(args[3] ?? 0.1)));
                const a = args[4] !== undefined ? Math.max(0, Math.min(1, Number(args[4]))) : (targetEnt.uiElement.bgColor[3] ?? 0.85);
                targetEnt.uiElement.bgColor = [r, g, b, a];
              }
            }
            return 0;
          }
          if (expr.target === 'Audio' && expr.method === 'PlayOneShot') {
            this.audioOneShots.push({
              clipPath: String(args[0] ?? ''),
              volume: Math.max(0, Math.min(1, Number(args[1] ?? 0.8))),
              pitch: args[2] !== undefined ? Math.max(0.25, Math.min(3.0, Number(args[2]))) : undefined,
            });
            return 0;
          }
          if (expr.target === 'Prefab' && expr.method === 'Instantiate') {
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
          if (expr.target === 'Object' && expr.method === 'Destroy') {
            const targetName = String(args[0] ?? '');
            const victim = targetName
              ? scene.entities.find((e) => e.name === targetName || e.id === targetName)
              : entity;
            if (victim) victim.active = false;
            return 0;
          }
          if (
            (expr.target === null && expr.method === 'StartCoroutine') ||
            (expr.target === 'Coroutine' && expr.method === 'WaitForSeconds')
          ) {
            const mName = String(args[0] ?? '');
            const delay = Math.max(0.01, Number(args[1] ?? 0.5));
            if (mName) {
              this.coroutines.push({
                entityId: entity.id,
                className: compiled.className,
                methodName: mName,
                triggerAt: elapsed + delay,
              });
            }
            return 0;
          }
          if (expr.target === 'AudioSource' && entity.audioSource) {
            if (expr.method === 'SetVolume') {
              entity.audioSource.volume = Math.max(0, Math.min(1, Number(args[0] ?? 0.8)));
            } else if (expr.method === 'Play') {
              entity.audioSource.enabled = true;
            } else if (expr.method === 'Stop') {
              entity.audioSource.enabled = false;
            }
            return 0;
          }
          if (expr.target === 'VideoPlayer' && entity.videoPlayer) {
            if (expr.method === 'Play') entity.videoPlayer.enabled = true;
            else if (expr.method === 'Pause') entity.videoPlayer.playbackSpeed = 0;
            else if (expr.method === 'SetSpeed') {
              entity.videoPlayer.playbackSpeed = Math.max(0.1, Number(args[0] ?? 1));
            }
            return 0;
          }
          if (expr.target === 'Light') {
            if (expr.method === 'SetIntensity') {
              const v = Math.max(0, Number(args[0] ?? 1));
              if (entity.directionalLight) entity.directionalLight.intensity = v;
              if (entity.pointLight) entity.pointLight.intensity = v;
              if (entity.spotLight) entity.spotLight.intensity = v;
            }
            return 0;
          }
          if (expr.target === 'Lighting') {
            scene.environment = clampEnvironmentSettings(scene.environment);
            if (expr.method === 'SetExposure') {
              scene.environment.exposure = Math.max(0.4, Math.min(2.5, Number(args[0] ?? 1)));
            } else if (expr.method === 'SetTimeOfDay') {
              scene.environment.timeOfDayHours = ((Number(args[0] ?? 12) % 24) + 24) % 24;
            } else if (expr.method === 'SetWeather') {
              const w = String(args[0] ?? 'Clear');
              if (w === 'Clear' || w === 'Rain' || w === 'Snow' || w === 'Storm') {
                scene.environment.weather = w;
              }
            }
            return 0;
          }
          if (expr.target === 'SceneManager' && expr.method === 'GetActiveSceneName') {
            return scene.sceneName;
          }
          if (expr.target === 'Input' && (expr.method === 'GetKey' || expr.method === 'GetKeyDown')) {
            const key = String(args[0] ?? '').toUpperCase();
            if (key === 'W') return input.w;
            if (key === 'A') return input.a;
            if (key === 'S') return input.s;
            if (key === 'D') return input.d;
            if (key === 'SPACE') return input.space;
            if (key === 'SHIFT') return input.shift;
            return false;
          }
          if (expr.target === 'Mathf') {
            const a = Number(args[0] ?? 0);
            const b = Number(args[1] ?? 0);
            const c = Number(args[2] ?? 0);
            if (expr.method === 'Sin') return Math.sin(a);
            if (expr.method === 'Cos') return Math.cos(a);
            if (expr.method === 'Atan2') return Math.atan2(a, b);
            if (expr.method === 'Abs') return Math.abs(a);
            if (expr.method === 'Floor') return Math.floor(a);
            if (expr.method === 'Ceil') return Math.ceil(a);
            if (expr.method === 'Round') return Math.round(a);
            if (expr.method === 'Sqrt') return Math.sqrt(Math.max(0, a));
            if (expr.method === 'Min') return Math.min(a, b);
            if (expr.method === 'Max') return Math.max(a, b);
            if (expr.method === 'Clamp') return Math.max(b, Math.min(c, a));
            if (expr.method === 'Lerp') return a + (b - a) * c;
            if (expr.method === 'MoveTowards') {
              const d = b - a;
              return Math.abs(d) <= c ? b : a + Math.sign(d) * c;
            }
            if (expr.method === 'PingPong') {
              const len = Math.max(1e-5, b);
              const t = ((a % (len * 2)) + len * 2) % (len * 2);
              return len - Math.abs(t - len);
            }
            if (expr.method === 'Repeat') {
              const len = Math.max(1e-5, b);
              return ((a % len) + len) % len;
            }
            if (expr.method === 'SmoothStep') {
              const u = Math.max(0, Math.min(1, c));
              const smooth = u * u * (3 - 2 * u);
              return a + (b - a) * smooth;
            }
            return 0;
          }
          if (expr.target === 'Physics') {
            if (expr.method === 'Raycast') {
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
            if (expr.method === 'SphereCast') {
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
            if (expr.method === 'BoxCast') {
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
            if (expr.method === 'CapsuleCast') {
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
            return false;
          }
          if (expr.target === 'Netcode') {
            if (expr.method === 'SendServerRpc' || expr.method === 'SendClientRpc') {
              const kind = expr.method === 'SendServerRpc' ? 'ServerRpc' : 'ClientRpc';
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
          if (expr.target === 'SceneManager' && expr.method === 'LoadScene') {
            const targetScene = String(args[0] ?? '').trim();
            if (targetScene) {
              this.pendingSceneLoads.push(targetScene);
              this.events.push({
                name: 'SceneManager.LoadScene',
                payload: targetScene,
                time: elapsed,
              });
            }
            return 0;
          }
          if (expr.target === 'EventBus' && expr.method === 'Emit') {
            this.events.push({
              name: String(args[0] ?? 'Event'),
              payload: String(args[1] ?? ''),
              time: elapsed,
            });
            return 0;
          }
          if (expr.target === null && compiled.methods.has(expr.method)) {
            const localMethod = compiled.methods.get(expr.method)!;
            return this.invokeMethod(scene, entity, compiled, localMethod, args, input, physics, dt, elapsed, throwOnAssert);
          }
          if (expr.target === 'Assert') {
            let ok = true;
            let errMsg = `Assert.${expr.method} failed`;
            if (expr.method === 'AreEqual') {
              const a = args[0];
              const b = args[1];
              ok =
                typeof a === 'number' && typeof b === 'number'
                  ? Math.abs(a - b) <= 1e-4
                  : a === b;
              errMsg = `Expected <${String(a)}>, got <${String(b)}>`;
            } else if (expr.method === 'IsTrue') {
              ok = Boolean(args[0]);
              errMsg = `Expected true, got <${String(args[0])}>`;
            } else if (expr.method === 'IsFalse') {
              ok = !Boolean(args[0]);
              errMsg = `Expected false, got <${String(args[0])}>`;
            } else if (expr.method === 'Greater') {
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
          if (expr.target === 'Debug') {
            const lvl =
              expr.method === 'LogError'
                ? 'ERROR'
                : expr.method === 'LogWarning'
                ? 'WARN'
                : 'INFO';
            this.logs.push({
              level: lvl,
              message: `[${compiled.className}] ${String(args[0] ?? '')}`,
            });
            return 0;
          }
          return 0;
        }
      }
    };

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
        for (const [k, v] of locals.entries()) localsObj[k] = v;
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
        case 'Return':
          if (stmt.value) {
            returnValue = evalExpr(stmt.value);
          }
          return true;
      }
    };

    try {
      execStmt(method.body);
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
