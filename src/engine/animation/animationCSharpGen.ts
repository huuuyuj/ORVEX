import type { EntityKeyframe } from '../core/types';

export interface GeneratedAnimationScript {
  className: string;
  filename: string;
  assetPath: string;
  source: string;
}

export function sanitizeCSharpClassName(rawName: string): string {
  const cleaned = rawName.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^_+/, '');
  const base = cleaned || 'EntityAnimation';
  const startsDigit = /^[0-9]/.test(base);
  const safeBase = startsDigit ? `Anim_${base}` : base;
  return safeBase.endsWith('AnimationTrack') ? safeBase : `${safeBase}_AnimationTrack`;
}

/**
 * Generates real, directly executable OrvexBehaviour C# (.NET 10 / ORVEX AST VM compatible)
 * that interpolates position, rotation, and scale across the supplied keyframes.
 */
export function generateAnimationCSharpScript(
  entityName: string,
  keyframes: readonly EntityKeyframe[],
  options?: { loop?: boolean; defaultSpeed?: number; clipName?: string },
): GeneratedAnimationScript {
  const className = sanitizeCSharpClassName(options?.clipName || entityName);
  const filename = `${className}.cs`;
  const assetPath = `Assets/Scripts/${filename}`;
  const loop = options?.loop ?? true;
  const defaultSpeed = Number.isFinite(options?.defaultSpeed)
    ? Math.max(0.05, options!.defaultSpeed!)
    : 1.0;

  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const keys =
    sorted.length > 0
      ? sorted
      : [
          {
            time: 0,
            position: [0, 0, 0] as [number, number, number],
            rotation: [0, 0, 0] as [number, number, number],
            scale: [1, 1, 1] as [number, number, number],
          },
        ];

  const duration = Math.max(0.05, keys[keys.length - 1].time);
  const loopExpr = loop
    ? `float t = Mathf.Repeat(elapsed, Duration);`
    : `float t = Mathf.Clamp(elapsed, 0.0f, Duration);`;

  const lines: string[] = [
    `using ORVEX;`,
    ``,
    `public class ${className} : OrvexBehaviour`,
    `{`,
    `    [SerializeField]`,
    `    public float PlaybackSpeed = ${fmt(defaultSpeed)};`,
    ``,
    `    [SerializeField]`,
    `    public float Duration = ${fmt(duration)};`,
    ``,
    `    private float elapsed = 0.0f;`,
    ``,
    `    public override void OnStart()`,
    `    {`,
    `        elapsed = 0.0f;`,
    `        Debug.Log("${className} animation started (${keys.length} keyframes).");`,
    `    }`,
    ``,
    `    public override void OnUpdate(float dt)`,
    `    {`,
    `        elapsed += dt * PlaybackSpeed;`,
    `        ${loopExpr}`,
  ];

  if (keys.length === 1) {
    const k = keys[0];
    lines.push(
      `        Transform.SetPosition(${fmt(k.position[0])}, ${fmt(k.position[1])}, ${fmt(k.position[2])});`,
      `        Transform.SetRotation(${fmt(k.rotation[0])}, ${fmt(k.rotation[1])}, ${fmt(k.rotation[2])});`,
      `        Transform.SetScale(${fmt(k.scale[0])}, ${fmt(k.scale[1])}, ${fmt(k.scale[2])});`,
    );
  } else {
    lines.push(
      `        float px = ${fmt(keys[0].position[0])};`,
      `        float py = ${fmt(keys[0].position[1])};`,
      `        float pz = ${fmt(keys[0].position[2])};`,
      `        float rx = ${fmt(keys[0].rotation[0])};`,
      `        float ry = ${fmt(keys[0].rotation[1])};`,
      `        float rz = ${fmt(keys[0].rotation[2])};`,
      `        float sx = ${fmt(keys[0].scale[0])};`,
      `        float sy = ${fmt(keys[0].scale[1])};`,
      `        float sz = ${fmt(keys[0].scale[2])};`,
    );

    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i];
      const b = keys[i + 1];
      const span = Math.max(0.001, b.time - a.time);
      const branchKw = i === 0 ? 'if' : 'else if';
      const uExpr =
        b.curveMode === 'Step'
          ? `((t >= ${fmt(b.time)}) ? 1.0f : 0.0f)`
          : `Mathf.Clamp((t - ${fmt(a.time)}) / ${fmt(span)}, 0.0f, 1.0f)`;
      lines.push(
        `        ${branchKw} (t <= ${fmt(b.time)})`,
        `        {`,
        `            float u = ${uExpr};`,
        `            px = Mathf.Lerp(${fmt(a.position[0])}, ${fmt(b.position[0])}, u);`,
        `            py = Mathf.Lerp(${fmt(a.position[1])}, ${fmt(b.position[1])}, u);`,
        `            pz = Mathf.Lerp(${fmt(a.position[2])}, ${fmt(b.position[2])}, u);`,
        `            rx = Mathf.Lerp(${fmt(a.rotation[0])}, ${fmt(b.rotation[0])}, u);`,
        `            ry = Mathf.Lerp(${fmt(a.rotation[1])}, ${fmt(b.rotation[1])}, u);`,
        `            rz = Mathf.Lerp(${fmt(a.rotation[2])}, ${fmt(b.rotation[2])}, u);`,
        `            sx = Mathf.Lerp(${fmt(a.scale[0])}, ${fmt(b.scale[0])}, u);`,
        `            sy = Mathf.Lerp(${fmt(a.scale[1])}, ${fmt(b.scale[1])}, u);`,
        `            sz = Mathf.Lerp(${fmt(a.scale[2])}, ${fmt(b.scale[2])}, u);`,
        `        }`,
      );
    }

    const last = keys[keys.length - 1];
    lines.push(
      `        else`,
      `        {`,
      `            px = ${fmt(last.position[0])};`,
      `            py = ${fmt(last.position[1])};`,
      `            pz = ${fmt(last.position[2])};`,
      `            rx = ${fmt(last.rotation[0])};`,
      `            ry = ${fmt(last.rotation[1])};`,
      `            rz = ${fmt(last.rotation[2])};`,
      `            sx = ${fmt(last.scale[0])};`,
      `            sy = ${fmt(last.scale[1])};`,
      `            sz = ${fmt(last.scale[2])};`,
      `        }`,
      `        Transform.SetPosition(px, py, pz);`,
      `        Transform.SetRotation(rx, ry, rz);`,
      `        Transform.SetScale(sx, sy, sz);`,
    );
  }

  lines.push(`    }`, `}`);

  return {
    className,
    filename,
    assetPath,
    source: lines.join('\n') + '\n',
  };
}

function fmt(n: number): string {
  const safe = Number.isFinite(n) ? n : 0;
  const s = Number.isInteger(safe) ? `${safe}.0` : safe.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0');
  return `${s}f`;
}
