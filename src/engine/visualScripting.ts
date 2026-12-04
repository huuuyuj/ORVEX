import type { ShaderGraphEdge, ShaderGraphNode } from './shaderGraph';

export type VisualNodeKind =
  | 'OnStart'
  | 'OnUpdate'
  | 'OnTriggerEnter'
  | 'OnCollisionEnter'
  | 'Time'
  | 'Float'
  | 'InputKey'
  | 'MathSin'
  | 'MathMul'
  | 'MathAdd'
  | 'Compare'
  | 'Branch'
  | 'RotateEntity'
  | 'TranslateEntity'
  | 'BobEntityY'
  | 'PulseLight'
  | 'SetLightIntensity'
  | 'PlayAudio'
  | 'SetUIText'
  | 'DebugLog';

export type VisualScriptPresetId = 'SpinTurret' | 'HoverBeacon' | 'PulseLight' | 'InteractiveTrigger';

export interface VisualScriptNode {
  id: string;
  kind: VisualNodeKind;
  title: string;
  x: number;
  y: number;
  params: {
    value?: number;
    axis?: 'x' | 'y' | 'z';
    baseY?: number;
    keyName?: 'W' | 'A' | 'S' | 'D' | 'Space' | 'Shift';
    operator?: '>' | '<' | '==' | '!=' | '>=' | '<=';
    compareValue?: number;
    vec?: [number, number, number];
    text?: string;
    targetName?: string;
    clipPath?: string;
  };
}

export interface VisualScriptEdge {
  id: string;
  fromNodeId: string;
  fromPort: string;
  toNodeId: string;
  toPort: string;
}

export interface VisualScriptDocument {
  version: number;
  name: string;
  nodes: VisualScriptNode[];
  edges: VisualScriptEdge[];
}

export interface VisualPortDef {
  id: string;
  label: string;
  kind: 'exec' | 'float' | 'bool';
}

export interface VisualScriptCompileResult {
  valid: boolean;
  className: string;
  filename: string;
  csharpCode: string;
  errors: string[];
}

export function isVisualEventNode(kind: VisualNodeKind): boolean {
  return (
    kind === 'OnStart' ||
    kind === 'OnUpdate' ||
    kind === 'OnTriggerEnter' ||
    kind === 'OnCollisionEnter'
  );
}

export function isVisualActionNode(kind: VisualNodeKind): boolean {
  return (
    kind === 'RotateEntity' ||
    kind === 'TranslateEntity' ||
    kind === 'BobEntityY' ||
    kind === 'PulseLight' ||
    kind === 'SetLightIntensity' ||
    kind === 'PlayAudio' ||
    kind === 'SetUIText' ||
    kind === 'DebugLog'
  );
}

export function getVisualNodePorts(kind: VisualNodeKind): {
  inputs: VisualPortDef[];
  outputs: VisualPortDef[];
} {
  switch (kind) {
    case 'OnStart':
      return { inputs: [], outputs: [{ id: 'exec', label: 'Start', kind: 'exec' }] };
    case 'OnUpdate':
      return { inputs: [], outputs: [{ id: 'exec', label: 'Tick', kind: 'exec' }] };
    case 'OnTriggerEnter':
      return { inputs: [], outputs: [{ id: 'exec', label: 'Enter', kind: 'exec' }] };
    case 'OnCollisionEnter':
      return { inputs: [], outputs: [{ id: 'exec', label: 'Hit', kind: 'exec' }] };
    case 'Time':
      return { inputs: [], outputs: [{ id: 't', label: 'Seconds', kind: 'float' }] };
    case 'Float':
      return { inputs: [], outputs: [{ id: 'out', label: 'Value', kind: 'float' }] };
    case 'InputKey':
      return { inputs: [], outputs: [{ id: 'pressed', label: 'Pressed', kind: 'bool' }] };
    case 'MathSin':
      return {
        inputs: [{ id: 'x', label: 'Angle', kind: 'float' }],
        outputs: [{ id: 'out', label: 'Sin', kind: 'float' }],
      };
    case 'MathMul':
    case 'MathAdd':
      return {
        inputs: [
          { id: 'a', label: 'A', kind: 'float' },
          { id: 'b', label: 'B', kind: 'float' },
        ],
        outputs: [{ id: 'out', label: 'Result', kind: 'float' }],
      };
    case 'Compare':
      return {
        inputs: [
          { id: 'a', label: 'A', kind: 'float' },
          { id: 'b', label: 'B', kind: 'float' },
        ],
        outputs: [{ id: 'out', label: 'Result', kind: 'bool' }],
      };
    case 'Branch':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'cond', label: 'Cond', kind: 'bool' },
        ],
        outputs: [
          { id: 'trueExec', label: 'True', kind: 'exec' },
          { id: 'falseExec', label: 'False', kind: 'exec' },
        ],
      };
    case 'RotateEntity':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'degPerSec', label: 'Deg/s', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'TranslateEntity':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'speed', label: 'Scale', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'BobEntityY':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'offset', label: 'Y Offset', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'PulseLight':
    case 'SetLightIntensity':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'intensity', label: 'Intensity', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'PlayAudio':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'volume', label: 'Volume', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'SetUIText':
    case 'DebugLog':
      return {
        inputs: [{ id: 'exec', label: 'Exec', kind: 'exec' }],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
  }
}

export function createPresetVisualScript(
  preset: VisualScriptPresetId = 'SpinTurret',
): VisualScriptDocument {
  if (preset === 'HoverBeacon') {
    return {
      version: 1,
      name: 'HoverBeaconGraph',
      nodes: [
        { id: 'v_update', kind: 'OnUpdate', title: 'OnUpdate', x: 30, y: 36, params: {} },
        { id: 'v_time', kind: 'Time', title: 'Time', x: 30, y: 120, params: {} },
        { id: 'v_freq', kind: 'Float', title: 'Speed (2.4)', x: 30, y: 204, params: { value: 2.4 } },
        { id: 'v_phase', kind: 'MathMul', title: 'Phase = T * Freq', x: 230, y: 140, params: { value: 1 } },
        { id: 'v_sin', kind: 'MathSin', title: 'Sin Wave', x: 420, y: 140, params: {} },
        { id: 'v_amp', kind: 'Float', title: 'Amplitude (0.35)', x: 230, y: 245, params: { value: 0.35 } },
        { id: 'v_offset', kind: 'MathMul', title: 'Height Offset', x: 590, y: 170, params: { value: 1 } },
        { id: 'v_bob', kind: 'BobEntityY', title: 'Bob Entity Y', x: 780, y: 76, params: { baseY: 1.2 } },
      ],
      edges: [
        { id: 've1', fromNodeId: 'v_update', fromPort: 'exec', toNodeId: 'v_bob', toPort: 'exec' },
        { id: 've2', fromNodeId: 'v_time', fromPort: 't', toNodeId: 'v_phase', toPort: 'a' },
        { id: 've3', fromNodeId: 'v_freq', fromPort: 'out', toNodeId: 'v_phase', toPort: 'b' },
        { id: 've4', fromNodeId: 'v_phase', fromPort: 'out', toNodeId: 'v_sin', toPort: 'x' },
        { id: 've5', fromNodeId: 'v_sin', fromPort: 'out', toNodeId: 'v_offset', toPort: 'a' },
        { id: 've6', fromNodeId: 'v_amp', fromPort: 'out', toNodeId: 'v_offset', toPort: 'b' },
        { id: 've7', fromNodeId: 'v_offset', fromPort: 'out', toNodeId: 'v_bob', toPort: 'offset' },
      ],
    };
  }
  if (preset === 'PulseLight') {
    return {
      version: 1,
      name: 'PulseLightGraph',
      nodes: [
        { id: 'v_update', kind: 'OnUpdate', title: 'OnUpdate', x: 30, y: 36, params: {} },
        { id: 'v_time', kind: 'Time', title: 'Time', x: 30, y: 120, params: {} },
        { id: 'v_freq', kind: 'Float', title: 'Pulse Rate (3.2)', x: 30, y: 204, params: { value: 3.2 } },
        { id: 'v_phase', kind: 'MathMul', title: 'Multiply', x: 230, y: 140, params: { value: 1 } },
        { id: 'v_sin', kind: 'MathSin', title: 'Sin Wave', x: 420, y: 140, params: {} },
        { id: 'v_bias', kind: 'Float', title: 'Base Energy (2.0)', x: 420, y: 240, params: { value: 2.0 } },
        { id: 'v_sum', kind: 'MathAdd', title: 'Add Bias', x: 600, y: 170, params: { value: 1 } },
        { id: 'v_light', kind: 'PulseLight', title: 'Pulse Light', x: 780, y: 76, params: {} },
      ],
      edges: [
        { id: 've1', fromNodeId: 'v_update', fromPort: 'exec', toNodeId: 'v_light', toPort: 'exec' },
        { id: 've2', fromNodeId: 'v_time', fromPort: 't', toNodeId: 'v_phase', toPort: 'a' },
        { id: 've3', fromNodeId: 'v_freq', fromPort: 'out', toNodeId: 'v_phase', toPort: 'b' },
        { id: 've4', fromNodeId: 'v_phase', fromPort: 'out', toNodeId: 'v_sin', toPort: 'x' },
        { id: 've5', fromNodeId: 'v_sin', fromPort: 'out', toNodeId: 'v_sum', toPort: 'a' },
        { id: 've6', fromNodeId: 'v_bias', fromPort: 'out', toNodeId: 'v_sum', toPort: 'b' },
        { id: 've7', fromNodeId: 'v_sum', fromPort: 'out', toNodeId: 'v_light', toPort: 'intensity' },
      ],
    };
  }
  if (preset === 'InteractiveTrigger') {
    return {
      version: 2,
      name: 'InteractiveTriggerGraph',
      nodes: [
        { id: 'v_update', kind: 'OnUpdate', title: 'OnUpdate', x: 24, y: 36, params: {} },
        { id: 'v_key', kind: 'InputKey', title: 'Input Key (Space)', x: 24, y: 132, params: { keyName: 'Space' } },
        { id: 'v_branch', kind: 'Branch', title: 'If Space Pressed', x: 240, y: 64, params: {} },
        {
          id: 'v_move',
          kind: 'TranslateEntity',
          title: 'Boost Forward',
          x: 470,
          y: 44,
          params: { vec: [0, 0, -4.0] },
        },
        { id: 'v_trig', kind: 'OnTriggerEnter', title: 'OnTriggerEnter', x: 24, y: 248, params: {} },
        {
          id: 'v_audio',
          kind: 'PlayAudio',
          title: 'Play Beacon Chime',
          x: 248,
          y: 240,
          params: { value: 0.85, clipPath: '' },
        },
        {
          id: 'v_ui',
          kind: 'SetUIText',
          title: 'Update Objective HUD',
          x: 476,
          y: 240,
          params: { targetName: 'ObjectiveHUD', text: 'Beacon Activated!' },
        },
      ],
      edges: [
        { id: 've1', fromNodeId: 'v_update', fromPort: 'exec', toNodeId: 'v_branch', toPort: 'exec' },
        { id: 've2', fromNodeId: 'v_key', fromPort: 'pressed', toNodeId: 'v_branch', toPort: 'cond' },
        { id: 've3', fromNodeId: 'v_branch', fromPort: 'trueExec', toNodeId: 'v_move', toPort: 'exec' },
        { id: 've4', fromNodeId: 'v_trig', fromPort: 'exec', toNodeId: 'v_audio', toPort: 'exec' },
        { id: 've5', fromNodeId: 'v_audio', fromPort: 'exec', toNodeId: 'v_ui', toPort: 'exec' },
      ],
    };
  }
  return {
    version: 1,
    name: 'SpinTurretGraph',
    nodes: [
      { id: 'v_update', kind: 'OnUpdate', title: 'OnUpdate', x: 40, y: 46, params: {} },
      { id: 'v_speed', kind: 'Float', title: 'Spin Speed (55 deg/s)', x: 40, y: 150, params: { value: 55 } },
      { id: 'v_rot', kind: 'RotateEntity', title: 'Rotate Entity', x: 320, y: 68, params: { axis: 'y' } },
    ],
    edges: [
      { id: 've1', fromNodeId: 'v_update', fromPort: 'exec', toNodeId: 'v_rot', toPort: 'exec' },
      { id: 've2', fromNodeId: 'v_speed', fromPort: 'out', toNodeId: 'v_rot', toPort: 'degPerSec' },
    ],
  };
}

function sanitizeCSharpIdent(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '');
  if (!cleaned) return 'VisualScriptBehaviour';
  return /^[0-9]/.test(cleaned) ? `Script_${cleaned}` : cleaned;
}

function escapeCSharpString(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function compileVisualScriptToCSharp(
  doc: VisualScriptDocument,
  requestedClassName?: string,
): VisualScriptCompileResult {
  const errors: string[] = [];
  const entryNodes = doc.nodes.filter((n) => isVisualEventNode(n.kind));
  if (entryNodes.length === 0) {
    errors.push('Visual Script must contain at least one Event node (OnUpdate, OnStart, OnTriggerEnter, or OnCollisionEnter).');
  }

  const actionNodes = doc.nodes.filter((n) => isVisualActionNode(n.kind));
  if (actionNodes.length === 0) {
    errors.push('Add at least one Action node (RotateEntity, TranslateEntity, BobEntityY, PulseLight, PlayAudio, SetUIText, or DebugLog).');
  }

  const className = sanitizeCSharpIdent(requestedClassName || doc.name || 'VisualBehaviour');
  const filename = `${className}.cs`;

  const incomingEdge = (nodeId: string, portId: string): VisualScriptEdge | undefined =>
    doc.edges.find((e) => e.toNodeId === nodeId && e.toPort === portId);

  const outgoingEdges = (nodeId: string, portId: string): VisualScriptEdge[] =>
    doc.edges.filter((e) => e.fromNodeId === nodeId && e.fromPort === portId);

  const visitedData = new Set<string>();
  const evalExpr = (nodeId: string, fallbackExpr: string): string => {
    if (visitedData.has(nodeId)) {
      errors.push('Cycle detected inside Visual Script data nodes.');
      return fallbackExpr;
    }
    const node = doc.nodes.find((n) => n.id === nodeId);
    if (!node) return fallbackExpr;
    visitedData.add(nodeId);
    let expr = fallbackExpr;
    if (node.kind === 'Time') {
      expr = 'Time.Elapsed';
    } else if (node.kind === 'Float') {
      expr = `${Number(node.params.value ?? 1).toFixed(3)}f`;
    } else if (node.kind === 'InputKey') {
      const key = escapeCSharpString(node.params.keyName ?? 'Space');
      expr = `Input.GetKey("${key}")`;
    } else if (node.kind === 'MathSin') {
      const xEdge = incomingEdge(node.id, 'x');
      const inner = xEdge ? evalExpr(xEdge.fromNodeId, 'Time.Elapsed') : 'Time.Elapsed';
      expr = `Mathf.Sin(${inner})`;
    } else if (node.kind === 'MathMul') {
      const aEdge = incomingEdge(node.id, 'a');
      const bEdge = incomingEdge(node.id, 'b');
      const aExpr = aEdge ? evalExpr(aEdge.fromNodeId, '1.0f') : `${Number(node.params.value ?? 1).toFixed(3)}f`;
      const bExpr = bEdge ? evalExpr(bEdge.fromNodeId, '1.0f') : '1.0f';
      expr = `(${aExpr} * ${bExpr})`;
    } else if (node.kind === 'MathAdd') {
      const aEdge = incomingEdge(node.id, 'a');
      const bEdge = incomingEdge(node.id, 'b');
      const aExpr = aEdge ? evalExpr(aEdge.fromNodeId, '0.0f') : `${Number(node.params.value ?? 0).toFixed(3)}f`;
      const bExpr = bEdge ? evalExpr(bEdge.fromNodeId, '0.0f') : '0.0f';
      expr = `(${aExpr} + ${bExpr})`;
    } else if (node.kind === 'Compare') {
      const aEdge = incomingEdge(node.id, 'a');
      const bEdge = incomingEdge(node.id, 'b');
      const aExpr = aEdge ? evalExpr(aEdge.fromNodeId, '0.0f') : '0.0f';
      const bExpr = bEdge
        ? evalExpr(bEdge.fromNodeId, '0.0f')
        : `${Number(node.params.compareValue ?? node.params.value ?? 0).toFixed(3)}f`;
      const op = node.params.operator ?? '>';
      expr = `(${aExpr} ${op} ${bExpr})`;
    }
    visitedData.delete(nodeId);
    return expr;
  };

  const emitExecChain = (
    nodeId: string,
    indent: string,
    inUpdateOrFixed: boolean,
    visitedExec: Set<string>,
  ): string[] => {
    if (visitedExec.has(nodeId)) {
      errors.push('Cycle detected inside Visual Script execution flow.');
      return [];
    }
    const node = doc.nodes.find((n) => n.id === nodeId);
    if (!node) return [];
    visitedExec.add(nodeId);

    const lines: string[] = [];
    const dtScale = inUpdateOrFixed ? ' * dt' : '';

    if (node.kind === 'Branch') {
      const condEdge = incomingEdge(node.id, 'cond');
      const condExpr = condEdge ? evalExpr(condEdge.fromNodeId, 'true') : 'true';
      const trueTargets = outgoingEdges(node.id, 'trueExec');
      const falseTargets = outgoingEdges(node.id, 'falseExec');
      lines.push(`${indent}if (${condExpr})`);
      lines.push(`${indent}{`);
      for (const edge of trueTargets) {
        lines.push(...emitExecChain(edge.toNodeId, `${indent}    `, inUpdateOrFixed, new Set(visitedExec)));
      }
      lines.push(`${indent}}`);
      if (falseTargets.length > 0) {
        lines.push(`${indent}else`);
        lines.push(`${indent}{`);
        for (const edge of falseTargets) {
          lines.push(...emitExecChain(edge.toNodeId, `${indent}    `, inUpdateOrFixed, new Set(visitedExec)));
        }
        lines.push(`${indent}}`);
      }
      return lines;
    }

    if (node.kind === 'RotateEntity') {
      const rateEdge = incomingEdge(node.id, 'degPerSec');
      const rateExpr = rateEdge ? evalExpr(rateEdge.fromNodeId, '45.0f') : `${Number(node.params.value ?? 45).toFixed(3)}f`;
      const axis = node.params.axis ?? 'y';
      const rx = axis === 'x' ? `${rateExpr}${dtScale}` : '0.0f';
      const ry = axis === 'y' ? `${rateExpr}${dtScale}` : '0.0f';
      const rz = axis === 'z' ? `${rateExpr}${dtScale}` : '0.0f';
      lines.push(`${indent}Transform.Rotate(${rx}, ${ry}, ${rz});`);
    } else if (node.kind === 'TranslateEntity') {
      const scaleEdge = incomingEdge(node.id, 'speed');
      const scaleExpr = scaleEdge ? evalExpr(scaleEdge.fromNodeId, '1.0f') : '1.0f';
      const v = node.params.vec ?? [0, 0, -2.5];
      const tx = `(${Number(v[0]).toFixed(3)}f * ${scaleExpr})${dtScale}`;
      const ty = `(${Number(v[1]).toFixed(3)}f * ${scaleExpr})${dtScale}`;
      const tz = `(${Number(v[2]).toFixed(3)}f * ${scaleExpr})${dtScale}`;
      lines.push(`${indent}Transform.Translate(${tx}, ${ty}, ${tz});`);
    } else if (node.kind === 'BobEntityY') {
      const offEdge = incomingEdge(node.id, 'offset');
      const offExpr = offEdge
        ? evalExpr(offEdge.fromNodeId, 'Mathf.Sin(Time.Elapsed) * 0.35f')
        : 'Mathf.Sin(Time.Elapsed) * 0.35f';
      lines.push(`${indent}float targetY = _startY + (${offExpr});`);
      lines.push(`${indent}Transform.SetPosition(Transform.Position.X, targetY, Transform.Position.Z);`);
    } else if (node.kind === 'PulseLight' || node.kind === 'SetLightIntensity') {
      const intEdge = incomingEdge(node.id, 'intensity');
      const fallback =
        node.kind === 'PulseLight'
          ? '2.0f + Mathf.Sin(Time.Elapsed * 3.0f)'
          : `${Number(node.params.value ?? 2.0).toFixed(3)}f`;
      const intExpr = intEdge ? evalExpr(intEdge.fromNodeId, fallback) : fallback;
      lines.push(`${indent}Light.SetIntensity(Mathf.Max(0.1f, ${intExpr}));`);
    } else if (node.kind === 'PlayAudio') {
      const volEdge = incomingEdge(node.id, 'volume');
      const volExpr = volEdge ? evalExpr(volEdge.fromNodeId, '0.8f') : `${Number(node.params.value ?? 0.8).toFixed(2)}f`;
      const clip = escapeCSharpString(node.params.clipPath ?? '');
      lines.push(`${indent}Audio.PlayOneShot("${clip}", ${volExpr});`);
    } else if (node.kind === 'SetUIText') {
      const targetName = escapeCSharpString(node.params.targetName ?? 'ObjectiveHUD');
      const text = escapeCSharpString(node.params.text ?? 'Triggered');
      lines.push(`${indent}UI.SetText("${targetName}", "${text}");`);
    } else if (node.kind === 'DebugLog') {
      const msg = escapeCSharpString(node.params.text ?? 'VisualScript event fired');
      lines.push(`${indent}Debug.Log("${msg}");`);
    }

    for (const nextEdge of outgoingEdges(node.id, 'exec')) {
      lines.push(...emitExecChain(nextEdge.toNodeId, indent, inUpdateOrFixed, visitedExec));
    }

    return lines;
  };

  const startLines: string[] = [];
  const updateLines: string[] = [];
  const triggerLines: string[] = [];
  const collisionLines: string[] = [];

  for (const entry of entryNodes) {
    const isTick = entry.kind === 'OnUpdate';
    for (const edge of outgoingEdges(entry.id, 'exec')) {
      const lines = emitExecChain(edge.toNodeId, '        ', isTick, new Set());
      if (entry.kind === 'OnStart') startLines.push(...lines);
      else if (entry.kind === 'OnUpdate') updateLines.push(...lines);
      else if (entry.kind === 'OnTriggerEnter') triggerLines.push(...lines);
      else if (entry.kind === 'OnCollisionEnter') collisionLines.push(...lines);
    }
  }

  const totalExecLines =
    startLines.length + updateLines.length + triggerLines.length + collisionLines.length;
  if (totalExecLines === 0 && errors.length === 0) {
    errors.push('Connect an Event node (OnUpdate / OnStart / OnTriggerEnter) to an Action Exec input pin.');
  }

  const usesStartY = actionNodes.some((n) => n.kind === 'BobEntityY');
  const classLines: string[] = [
    'using System;',
    'using ORVEX;',
    '',
    `public class ${className} : OrvexBehaviour`,
    '{',
    ...(usesStartY ? ['    private float _startY = 0.0f;', ''] : []),
    '    public override void OnStart()',
    '    {',
    ...(usesStartY ? ['        _startY = Transform.Position.Y;'] : []),
    ...(startLines.length > 0
      ? startLines
      : usesStartY
        ? []
        : ['        // Initialized from Visual Script']),
    '    }',
  ];

  if (updateLines.length > 0 || entryNodes.some((n) => n.kind === 'OnUpdate')) {
    classLines.push(
      '',
      '    public override void OnUpdate(float dt)',
      '    {',
      ...(updateLines.length > 0 ? updateLines : ['        // No Update actions connected']),
      '    }',
    );
  }

  if (triggerLines.length > 0) {
    classLines.push(
      '',
      '    public override void OnTriggerEnter(string otherName)',
      '    {',
      ...triggerLines,
      '    }',
    );
  }

  if (collisionLines.length > 0) {
    classLines.push(
      '',
      '    public override void OnCollisionEnter(string otherName)',
      '    {',
      ...collisionLines,
      '    }',
    );
  }

  classLines.push('}', '');

  return {
    valid: errors.length === 0,
    className,
    filename,
    csharpCode: classLines.join('\n'),
    errors,
  };
}

export type GenericGraphNodeLike = Pick<ShaderGraphNode, 'id' | 'title' | 'x' | 'y'> | Pick<VisualScriptNode, 'id' | 'title' | 'x' | 'y'>;
export type GenericGraphEdgeLike = ShaderGraphEdge | VisualScriptEdge;
