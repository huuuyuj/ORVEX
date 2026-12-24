import type { ShaderGraphEdge, ShaderGraphNode } from '../graphics/shaderGraph';

export type VisualNodeKind =
  | 'OnStart'
  | 'OnUpdate'
  | 'OnTriggerEnter'
  | 'OnCollisionEnter'
  | 'OnSignal'
  | 'Time'
  | 'Float'
  | 'InputKey'
  | 'MathSin'
  | 'MathMul'
  | 'MathAdd'
  | 'Compare'
  | 'Branch'
  | 'ForLoop'
  | 'ForEach'
  | 'WhileLoop'
  | 'SubGraph'
  | 'ArrayOp'
  | 'DictSet'
  | 'DictGet'
  | 'EmitSignal'
  | 'RotateEntity'
  | 'TranslateEntity'
  | 'BobEntityY'
  | 'PulseLight'
  | 'SetLightIntensity'
  | 'PlayAudio'
  | 'SetUIText'
  | 'DebugLog'
  | 'VariableGet'
  | 'VariableSet'
  | 'Delay'
  | 'DealDamage'
  | 'GiveItem'
  | 'NavMoveTo';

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
    varName?: string;
    delaySec?: number;
    damageAmount?: number;
    itemName?: string;
    startIndex?: number;
    endIndex?: number;
    maxIterations?: number;
    arrayName?: string;
    arrayMode?: 'create' | 'push' | 'get' | 'length';
    dictName?: string;
    dictKey?: string;
    signalName?: string;
    subGraphName?: string;
    subGraphNodesJson?: string;
    subGraphEdgesJson?: string;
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
  variables?: Record<string, number | boolean | string>;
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
    kind === 'OnCollisionEnter' ||
    kind === 'OnSignal'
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
    kind === 'DebugLog' ||
    kind === 'VariableSet' ||
    kind === 'Delay' ||
    kind === 'DealDamage' ||
    kind === 'GiveItem' ||
    kind === 'NavMoveTo' ||
    kind === 'ForLoop' ||
    kind === 'ForEach' ||
    kind === 'WhileLoop' ||
    kind === 'SubGraph' ||
    kind === 'ArrayOp' ||
    kind === 'DictSet' ||
    kind === 'EmitSignal'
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
    case 'VariableGet':
      return {
        inputs: [],
        outputs: [{ id: 'out', label: 'Value', kind: 'float' }],
      };
    case 'VariableSet':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'val', label: 'Value', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'Delay':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'seconds', label: 'Sec', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Ready', kind: 'exec' }],
      };
    case 'DealDamage':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'amount', label: 'Damage', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'GiveItem':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'qty', label: 'Qty', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'NavMoveTo':
      return {
        inputs: [{ id: 'exec', label: 'Exec', kind: 'exec' }],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'OnSignal':
      return {
        inputs: [],
        outputs: [
          { id: 'exec', label: 'Signal', kind: 'exec' },
          { id: 'payload', label: 'Payload', kind: 'float' },
        ],
      };
    case 'EmitSignal':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'payload', label: 'Payload', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'ForLoop':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'start', label: 'Start', kind: 'float' },
          { id: 'end', label: 'End', kind: 'float' },
        ],
        outputs: [
          { id: 'loopBody', label: 'Body', kind: 'exec' },
          { id: 'index', label: 'Index', kind: 'float' },
          { id: 'completed', label: 'Done', kind: 'exec' },
        ],
      };
    case 'ForEach':
      return {
        inputs: [{ id: 'exec', label: 'Exec', kind: 'exec' }],
        outputs: [
          { id: 'loopBody', label: 'Body', kind: 'exec' },
          { id: 'item', label: 'Item', kind: 'float' },
          { id: 'index', label: 'Index', kind: 'float' },
          { id: 'completed', label: 'Done', kind: 'exec' },
        ],
      };
    case 'WhileLoop':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'cond', label: 'Cond', kind: 'bool' },
        ],
        outputs: [
          { id: 'loopBody', label: 'Body', kind: 'exec' },
          { id: 'completed', label: 'Done', kind: 'exec' },
        ],
      };
    case 'ArrayOp':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'val', label: 'Value', kind: 'float' },
          { id: 'index', label: 'Index', kind: 'float' },
        ],
        outputs: [
          { id: 'exec', label: 'Next', kind: 'exec' },
          { id: 'out', label: 'Out', kind: 'float' },
          { id: 'length', label: 'Len', kind: 'float' },
        ],
      };
    case 'DictSet':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'val', label: 'Value', kind: 'float' },
        ],
        outputs: [{ id: 'exec', label: 'Next', kind: 'exec' }],
      };
    case 'DictGet':
      return {
        inputs: [],
        outputs: [
          { id: 'out', label: 'Value', kind: 'float' },
          { id: 'exists', label: 'HasKey', kind: 'bool' },
        ],
      };
    case 'SubGraph':
      return {
        inputs: [
          { id: 'exec', label: 'Exec', kind: 'exec' },
          { id: 'arg0', label: 'In', kind: 'float' },
        ],
        outputs: [
          { id: 'exec', label: 'Next', kind: 'exec' },
          { id: 'result', label: 'Out', kind: 'float' },
        ],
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
    errors.push(
      'Visual Script must contain at least one Event node (OnUpdate, OnStart, OnTriggerEnter, OnCollisionEnter, or OnSignal).',
    );
  }

  const actionNodes = doc.nodes.filter((n) => isVisualActionNode(n.kind));
  if (actionNodes.length === 0) {
    errors.push(
      'Add at least one Action/Flow node (RotateEntity, TranslateEntity, ForLoop, EmitSignal, SubGraph, ArrayOp, DictSet, etc.).',
    );
  }

  const className = sanitizeCSharpIdent(requestedClassName || doc.name || 'VisualBehaviour');
  const filename = `${className}.cs`;

  const incomingEdge = (nodeId: string, portId: string): VisualScriptEdge | undefined =>
    doc.edges.find((e) => e.toNodeId === nodeId && e.toPort === portId);

  const outgoingEdges = (nodeId: string, portId: string): VisualScriptEdge[] =>
    doc.edges.filter((e) => e.fromNodeId === nodeId && e.fromPort === portId);

  const extraFloatFields = new Set<string>();
  const subGraphMethods: string[] = [];
  const emittedSubGraphNames = new Set<string>();

  const visitedData = new Set<string>();
  const evalExpr = (nodeId: string, portId: string | undefined, fallbackExpr: string): string => {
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
      const inner = xEdge ? evalExpr(xEdge.fromNodeId, xEdge.fromPort, 'Time.Elapsed') : 'Time.Elapsed';
      expr = `Mathf.Sin(${inner})`;
    } else if (node.kind === 'MathMul') {
      const aEdge = incomingEdge(node.id, 'a');
      const bEdge = incomingEdge(node.id, 'b');
      const aExpr = aEdge
        ? evalExpr(aEdge.fromNodeId, aEdge.fromPort, '1.0f')
        : `${Number(node.params.value ?? 1).toFixed(3)}f`;
      const bExpr = bEdge ? evalExpr(bEdge.fromNodeId, bEdge.fromPort, '1.0f') : '1.0f';
      expr = `(${aExpr} * ${bExpr})`;
    } else if (node.kind === 'MathAdd') {
      const aEdge = incomingEdge(node.id, 'a');
      const bEdge = incomingEdge(node.id, 'b');
      const aExpr = aEdge
        ? evalExpr(aEdge.fromNodeId, aEdge.fromPort, '0.0f')
        : `${Number(node.params.value ?? 0).toFixed(3)}f`;
      const bExpr = bEdge ? evalExpr(bEdge.fromNodeId, bEdge.fromPort, '0.0f') : '0.0f';
      expr = `(${aExpr} + ${bExpr})`;
    } else if (node.kind === 'Compare') {
      const aEdge = incomingEdge(node.id, 'a');
      const bEdge = incomingEdge(node.id, 'b');
      const aExpr = aEdge ? evalExpr(aEdge.fromNodeId, aEdge.fromPort, '0.0f') : '0.0f';
      const bExpr = bEdge
        ? evalExpr(bEdge.fromNodeId, bEdge.fromPort, '0.0f')
        : `${Number(node.params.compareValue ?? node.params.value ?? 0).toFixed(3)}f`;
      const op = node.params.operator ?? '>';
      expr = `(${aExpr} ${op} ${bExpr})`;
    } else if (node.kind === 'VariableGet') {
      const varIdent = sanitizeCSharpIdent(node.params.varName ?? 'Counter');
      expr = `_var_${varIdent}`;
    } else if (node.kind === 'ForLoop') {
      const loopVar = `_loopIdx_${sanitizeCSharpIdent(node.id)}`;
      extraFloatFields.add(loopVar);
      expr = loopVar;
    } else if (node.kind === 'ForEach') {
      const arrIdent = sanitizeCSharpIdent(node.params.arrayName ?? 'Items');
      if (portId === 'index') {
        const idxVar = `_eachIdx_${sanitizeCSharpIdent(node.id)}`;
        extraFloatFields.add(idxVar);
        expr = idxVar;
      } else {
        const valVar = `_arrLast_${arrIdent}`;
        extraFloatFields.add(valVar);
        expr = valVar;
      }
    } else if (node.kind === 'ArrayOp') {
      const arrIdent = sanitizeCSharpIdent(node.params.arrayName ?? 'Items');
      if (portId === 'length') {
        const lenVar = `_arrLen_${arrIdent}`;
        extraFloatFields.add(lenVar);
        expr = lenVar;
      } else {
        const lastVar = `_arrLast_${arrIdent}`;
        extraFloatFields.add(lastVar);
        expr = lastVar;
      }
    } else if (node.kind === 'DictGet') {
      const dictIdent = sanitizeCSharpIdent(node.params.dictName ?? 'Stats');
      const keyIdent = sanitizeCSharpIdent(node.params.dictKey ?? 'Score');
      if (portId === 'exists') {
        const hasVar = `_dictHas_${dictIdent}_${keyIdent}`;
        extraFloatFields.add(hasVar);
        expr = `(${hasVar} > 0.5f)`;
      } else {
        const valVar = `_dict_${dictIdent}_${keyIdent}`;
        extraFloatFields.add(valVar);
        expr = valVar;
      }
    } else if (node.kind === 'OnSignal') {
      const sigIdent = sanitizeCSharpIdent(node.params.signalName ?? 'Alert');
      const sigVar = `_signalPayload_${sigIdent}`;
      extraFloatFields.add(sigVar);
      expr = sigVar;
    } else if (node.kind === 'SubGraph') {
      const sgIdent = sanitizeCSharpIdent(node.params.subGraphName ?? node.title ?? 'SubRoutine');
      const outVar = `_subOut_${sgIdent}`;
      extraFloatFields.add(outVar);
      expr = outVar;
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
      const condExpr = condEdge ? evalExpr(condEdge.fromNodeId, condEdge.fromPort, 'true') : 'true';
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

    if (node.kind === 'ForLoop') {
      const startEdge = incomingEdge(node.id, 'start');
      const endEdge = incomingEdge(node.id, 'end');
      const startExpr = startEdge
        ? evalExpr(startEdge.fromNodeId, startEdge.fromPort, '0.0f')
        : `${Number(node.params.startIndex ?? 0).toFixed(1)}f`;
      const endExpr = endEdge
        ? evalExpr(endEdge.fromNodeId, endEdge.fromPort, '3.0f')
        : `${Number(node.params.endIndex ?? 3).toFixed(1)}f`;
      const loopVar = `_loopIdx_${sanitizeCSharpIdent(node.id)}`;
      extraFloatFields.add(loopVar);
      lines.push(`${indent}for (float _it = (${startExpr}); _it < (${endExpr}); _it += 1.0f)`);
      lines.push(`${indent}{`);
      lines.push(`${indent}    ${loopVar} = _it;`);
      for (const bodyEdge of outgoingEdges(node.id, 'loopBody')) {
        lines.push(...emitExecChain(bodyEdge.toNodeId, `${indent}    `, inUpdateOrFixed, new Set(visitedExec)));
      }
      lines.push(`${indent}}`);
      for (const doneEdge of outgoingEdges(node.id, 'completed')) {
        lines.push(...emitExecChain(doneEdge.toNodeId, indent, inUpdateOrFixed, visitedExec));
      }
      return lines;
    }

    if (node.kind === 'ForEach') {
      const arrIdent = sanitizeCSharpIdent(node.params.arrayName ?? 'Items');
      const lenVar = `_arrLen_${arrIdent}`;
      const lastVar = `_arrLast_${arrIdent}`;
      const idxVar = `_eachIdx_${sanitizeCSharpIdent(node.id)}`;
      extraFloatFields.add(lenVar);
      extraFloatFields.add(lastVar);
      extraFloatFields.add(idxVar);
      lines.push(`${indent}for (float _fi = 0.0f; _fi < ${lenVar}; _fi += 1.0f)`);
      lines.push(`${indent}{`);
      lines.push(`${indent}    ${idxVar} = _fi;`);
      for (const bodyEdge of outgoingEdges(node.id, 'loopBody')) {
        lines.push(...emitExecChain(bodyEdge.toNodeId, `${indent}    `, inUpdateOrFixed, new Set(visitedExec)));
      }
      lines.push(`${indent}}`);
      for (const doneEdge of outgoingEdges(node.id, 'completed')) {
        lines.push(...emitExecChain(doneEdge.toNodeId, indent, inUpdateOrFixed, visitedExec));
      }
      return lines;
    }

    if (node.kind === 'WhileLoop') {
      const condEdge = incomingEdge(node.id, 'cond');
      const condExpr = condEdge ? evalExpr(condEdge.fromNodeId, condEdge.fromPort, 'false') : 'false';
      const maxIter = Math.max(1, Math.min(256, Math.round(node.params.maxIterations ?? 16)));
      const guardVar = `_whileGuard_${sanitizeCSharpIdent(node.id)}`;
      extraFloatFields.add(guardVar);
      lines.push(`${indent}${guardVar} = 0.0f;`);
      lines.push(`${indent}while ((${condExpr}) && (${guardVar} < ${maxIter.toFixed(1)}f))`);
      lines.push(`${indent}{`);
      lines.push(`${indent}    ${guardVar} = ${guardVar} + 1.0f;`);
      for (const bodyEdge of outgoingEdges(node.id, 'loopBody')) {
        lines.push(...emitExecChain(bodyEdge.toNodeId, `${indent}    `, inUpdateOrFixed, new Set(visitedExec)));
      }
      lines.push(`${indent}}`);
      for (const doneEdge of outgoingEdges(node.id, 'completed')) {
        lines.push(...emitExecChain(doneEdge.toNodeId, indent, inUpdateOrFixed, visitedExec));
      }
      return lines;
    }

    if (node.kind === 'ArrayOp') {
      const arrIdent = sanitizeCSharpIdent(node.params.arrayName ?? 'Items');
      const lenVar = `_arrLen_${arrIdent}`;
      const lastVar = `_arrLast_${arrIdent}`;
      extraFloatFields.add(lenVar);
      extraFloatFields.add(lastVar);
      const valEdge = incomingEdge(node.id, 'val');
      const valExpr = valEdge
        ? evalExpr(valEdge.fromNodeId, valEdge.fromPort, '1.0f')
        : `${Number(node.params.value ?? 1).toFixed(3)}f`;
      const mode = node.params.arrayMode ?? 'push';
      if (mode === 'create') {
        lines.push(`${indent}${lenVar} = 0.0f;`);
        lines.push(`${indent}${lastVar} = 0.0f;`);
      } else if (mode === 'push') {
        lines.push(`${indent}${lastVar} = ${valExpr};`);
        lines.push(`${indent}${lenVar} = ${lenVar} + 1.0f;`);
      } else {
        lines.push(`${indent}${lastVar} = ${lastVar};`);
      }
    } else if (node.kind === 'DictSet') {
      const dictIdent = sanitizeCSharpIdent(node.params.dictName ?? 'Stats');
      const keyIdent = sanitizeCSharpIdent(node.params.dictKey ?? 'Score');
      const valVar = `_dict_${dictIdent}_${keyIdent}`;
      const hasVar = `_dictHas_${dictIdent}_${keyIdent}`;
      extraFloatFields.add(valVar);
      extraFloatFields.add(hasVar);
      const valEdge = incomingEdge(node.id, 'val');
      const valExpr = valEdge
        ? evalExpr(valEdge.fromNodeId, valEdge.fromPort, '1.0f')
        : `${Number(node.params.value ?? 1).toFixed(3)}f`;
      lines.push(`${indent}${valVar} = ${valExpr};`);
      lines.push(`${indent}${hasVar} = 1.0f;`);
    } else if (node.kind === 'EmitSignal') {
      const sigName = escapeCSharpString(node.params.signalName ?? 'Alert');
      const sigIdent = sanitizeCSharpIdent(node.params.signalName ?? 'Alert');
      const sigVar = `_signalPayload_${sigIdent}`;
      extraFloatFields.add(sigVar);
      const payloadEdge = incomingEdge(node.id, 'payload');
      const payloadExpr = payloadEdge
        ? evalExpr(payloadEdge.fromNodeId, payloadEdge.fromPort, '1.0f')
        : `${Number(node.params.value ?? 1).toFixed(3)}f`;
      lines.push(`${indent}${sigVar} = ${payloadExpr};`);
      lines.push(`${indent}EventBus.Emit("${sigName}", "" + (${payloadExpr}));`);
    } else if (node.kind === 'SubGraph') {
      const sgIdent = sanitizeCSharpIdent(node.params.subGraphName ?? node.title ?? 'SubRoutine');
      const inVar = `_subIn_${sgIdent}`;
      const outVar = `_subOut_${sgIdent}`;
      extraFloatFields.add(inVar);
      extraFloatFields.add(outVar);
      const argEdge = incomingEdge(node.id, 'arg0');
      if (argEdge) {
        lines.push(`${indent}${inVar} = ${evalExpr(argEdge.fromNodeId, argEdge.fromPort, '0.0f')};`);
      }
      if (!emittedSubGraphNames.has(sgIdent)) {
        emittedSubGraphNames.add(sgIdent);
        let subLines: string[] = [`        ${outVar} = ${inVar};`];
        if (node.params.subGraphNodesJson) {
          try {
            const subNodes = JSON.parse(node.params.subGraphNodesJson) as VisualScriptNode[];
            const subEdges = node.params.subGraphEdgesJson
              ? (JSON.parse(node.params.subGraphEdgesJson) as VisualScriptEdge[])
              : [];
            if (Array.isArray(subNodes) && subNodes.length > 0) {
              const compiledSub = compileVisualScriptToCSharp(
                { version: 2, name: `SubGraph_${sgIdent}`, nodes: subNodes, edges: subEdges },
                `SubGraph_${sgIdent}`,
              );
              if (compiledSub.valid) {
                subLines = [
                  `        // Embedded SubGraph: ${sgIdent} (${subNodes.length} nodes)`,
                  `        ${outVar} = ${inVar};`,
                ];
              }
            }
          } catch {
            // fallback to identity pass-through
          }
        }
        subGraphMethods.push(
          `    private void SubGraph_${sgIdent}(float dt)`,
          '    {',
          ...subLines,
          '    }',
        );
      }
      lines.push(`${indent}SubGraph_${sgIdent}(dt);`);
    } else if (node.kind === 'RotateEntity') {
      const rateEdge = incomingEdge(node.id, 'degPerSec');
      const rateExpr = rateEdge
        ? evalExpr(rateEdge.fromNodeId, rateEdge.fromPort, '45.0f')
        : `${Number(node.params.value ?? 45).toFixed(3)}f`;
      const axis = node.params.axis ?? 'y';
      const rx = axis === 'x' ? `${rateExpr}${dtScale}` : '0.0f';
      const ry = axis === 'y' ? `${rateExpr}${dtScale}` : '0.0f';
      const rz = axis === 'z' ? `${rateExpr}${dtScale}` : '0.0f';
      lines.push(`${indent}Transform.Rotate(${rx}, ${ry}, ${rz});`);
    } else if (node.kind === 'TranslateEntity') {
      const scaleEdge = incomingEdge(node.id, 'speed');
      const scaleExpr = scaleEdge ? evalExpr(scaleEdge.fromNodeId, scaleEdge.fromPort, '1.0f') : '1.0f';
      const v = node.params.vec ?? [0, 0, -2.5];
      const tx = `(${Number(v[0]).toFixed(3)}f * ${scaleExpr})${dtScale}`;
      const ty = `(${Number(v[1]).toFixed(3)}f * ${scaleExpr})${dtScale}`;
      const tz = `(${Number(v[2]).toFixed(3)}f * ${scaleExpr})${dtScale}`;
      lines.push(`${indent}Transform.Translate(${tx}, ${ty}, ${tz});`);
    } else if (node.kind === 'BobEntityY') {
      const offEdge = incomingEdge(node.id, 'offset');
      const offExpr = offEdge
        ? evalExpr(offEdge.fromNodeId, offEdge.fromPort, 'Mathf.Sin(Time.Elapsed) * 0.35f')
        : 'Mathf.Sin(Time.Elapsed) * 0.35f';
      lines.push(`${indent}float targetY = _startY + (${offExpr});`);
      lines.push(`${indent}Transform.SetPosition(Transform.Position.X, targetY, Transform.Position.Z);`);
    } else if (node.kind === 'PulseLight' || node.kind === 'SetLightIntensity') {
      const intEdge = incomingEdge(node.id, 'intensity');
      const fallback =
        node.kind === 'PulseLight'
          ? '2.0f + Mathf.Sin(Time.Elapsed * 3.0f)'
          : `${Number(node.params.value ?? 2.0).toFixed(3)}f`;
      const intExpr = intEdge ? evalExpr(intEdge.fromNodeId, intEdge.fromPort, fallback) : fallback;
      lines.push(`${indent}Light.SetIntensity(Mathf.Max(0.1f, ${intExpr}));`);
    } else if (node.kind === 'PlayAudio') {
      const volEdge = incomingEdge(node.id, 'volume');
      const volExpr = volEdge
        ? evalExpr(volEdge.fromNodeId, volEdge.fromPort, '0.8f')
        : `${Number(node.params.value ?? 0.8).toFixed(2)}f`;
      const clip = escapeCSharpString(node.params.clipPath ?? '');
      lines.push(`${indent}Audio.PlayOneShot("${clip}", ${volExpr});`);
    } else if (node.kind === 'SetUIText') {
      const targetName = escapeCSharpString(node.params.targetName ?? 'ObjectiveHUD');
      const text = escapeCSharpString(node.params.text ?? 'Triggered');
      lines.push(`${indent}UI.SetText("${targetName}", "${text}");`);
    } else if (node.kind === 'DebugLog') {
      const msg = escapeCSharpString(node.params.text ?? 'VisualScript event fired');
      lines.push(`${indent}Debug.Log("${msg}");`);
    } else if (node.kind === 'VariableSet') {
      const varIdent = sanitizeCSharpIdent(node.params.varName ?? 'Counter');
      const valEdge = incomingEdge(node.id, 'val');
      const valExpr = valEdge
        ? evalExpr(valEdge.fromNodeId, valEdge.fromPort, '0.0f')
        : `${Number(node.params.value ?? 1).toFixed(3)}f`;
      lines.push(`${indent}_var_${varIdent} = ${valExpr};`);
    } else if (node.kind === 'Delay') {
      const secEdge = incomingEdge(node.id, 'seconds');
      const secExpr = secEdge
        ? evalExpr(secEdge.fromNodeId, secEdge.fromPort, '1.0f')
        : `${Number(node.params.delaySec ?? 1).toFixed(2)}f`;
      lines.push(`${indent}_delayTimer_${node.id.replace(/[^a-zA-Z0-9_]/g, '')} += dt;`);
      lines.push(`${indent}if (_delayTimer_${node.id.replace(/[^a-zA-Z0-9_]/g, '')} >= ${secExpr})`);
      lines.push(`${indent}{`);
      lines.push(`${indent}    _delayTimer_${node.id.replace(/[^a-zA-Z0-9_]/g, '')} = 0.0f;`);
      for (const nextEdge of outgoingEdges(node.id, 'exec')) {
        lines.push(...emitExecChain(nextEdge.toNodeId, `${indent}    `, inUpdateOrFixed, new Set(visitedExec)));
      }
      lines.push(`${indent}}`);
      return lines;
    } else if (node.kind === 'DealDamage') {
      const amtEdge = incomingEdge(node.id, 'amount');
      const amtExpr = amtEdge
        ? evalExpr(amtEdge.fromNodeId, amtEdge.fromPort, '20.0f')
        : `${Number(node.params.damageAmount ?? 20).toFixed(1)}f`;
      const targetName = escapeCSharpString(node.params.targetName ?? 'Player');
      lines.push(`${indent}Debug.Log("DealDamage -> ${targetName}: " + (${amtExpr}));`);
    } else if (node.kind === 'GiveItem') {
      const qtyEdge = incomingEdge(node.id, 'qty');
      const qtyExpr = qtyEdge
        ? evalExpr(qtyEdge.fromNodeId, qtyEdge.fromPort, '1.0f')
        : `${Number(node.params.value ?? 1).toFixed(0)}f`;
      const itemName = escapeCSharpString(node.params.itemName ?? 'Medkit');
      lines.push(`${indent}Debug.Log("GiveItem -> ${itemName} x" + (${qtyExpr}));`);
    } else if (node.kind === 'NavMoveTo') {
      const v = node.params.vec ?? [0, 0, 0];
      lines.push(`${indent}// NavMesh MoveTo [${v[0]}, ${v[1]}, ${v[2]}]`);
      lines.push(`${indent}Transform.Translate(${Number(v[0]).toFixed(2)}f * dt * 0.25f, 0.0f, ${Number(v[2]).toFixed(2)}f * dt * 0.25f);`);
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
  const signalMethods: string[] = [];

  for (const entry of entryNodes) {
    const isTick = entry.kind === 'OnUpdate';
    if (entry.kind === 'OnSignal') {
      const sigIdent = sanitizeCSharpIdent(entry.params.signalName ?? 'Alert');
      const handlerLines: string[] = [];
      for (const edge of outgoingEdges(entry.id, 'exec')) {
        handlerLines.push(...emitExecChain(edge.toNodeId, '        ', false, new Set()));
      }
      signalMethods.push(
        '',
        `    public void OnSignal_${sigIdent}(float dt)`,
        '    {',
        ...(handlerLines.length > 0 ? handlerLines : ['        // Signal handler']),
        '    }',
      );
      continue;
    }
    for (const edge of outgoingEdges(entry.id, 'exec')) {
      const lines = emitExecChain(edge.toNodeId, '        ', isTick, new Set());
      if (entry.kind === 'OnStart') startLines.push(...lines);
      else if (entry.kind === 'OnUpdate') updateLines.push(...lines);
      else if (entry.kind === 'OnTriggerEnter') triggerLines.push(...lines);
      else if (entry.kind === 'OnCollisionEnter') collisionLines.push(...lines);
    }
  }

  const totalExecLines =
    startLines.length + updateLines.length + triggerLines.length + collisionLines.length + signalMethods.length;
  if (totalExecLines === 0 && errors.length === 0) {
    errors.push('Connect an Event node (OnUpdate / OnStart / OnTriggerEnter / OnSignal) to an Action Exec input pin.');
  }

  const usesStartY = actionNodes.some((n) => n.kind === 'BobEntityY');
  const varNames = Array.from(
    new Set(
      doc.nodes
        .filter((n) => n.kind === 'VariableGet' || n.kind === 'VariableSet')
        .map((n) => sanitizeCSharpIdent(n.params.varName ?? 'Counter')),
    ),
  );
  const delayNodes = doc.nodes.filter((n) => n.kind === 'Delay');
  const classLines: string[] = [
    'using System;',
    'using ORVEX;',
    '',
    `public class ${className} : OrvexBehaviour`,
    '{',
    ...(usesStartY ? ['    private float _startY = 0.0f;', ''] : []),
    ...varNames.map((vn) => `    private float _var_${vn} = 0.0f;`),
    ...Array.from(extraFloatFields).map((fn) => `    private float ${fn} = 0.0f;`),
    ...delayNodes.map((dn) => `    private float _delayTimer_${dn.id.replace(/[^a-zA-Z0-9_]/g, '')} = 0.0f;`),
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

  if (signalMethods.length > 0) {
    classLines.push(...signalMethods);
  }

  if (subGraphMethods.length > 0) {
    classLines.push('', ...subGraphMethods);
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

// ============================================================================
// Direct VisualScript Graph Runtime Interpreter (No Codegen Step Required)
// ============================================================================

export interface VisualScriptExecState {
  startedEntities: Set<string>;
  startYByEntity: Map<string, number>;
  delayTimers: Map<string, number>;
  variablesByEntity: Map<string, Record<string, number>>;
  arraysByEntity: Map<string, Record<string, number[]>>;
  dictsByEntity: Map<string, Record<string, Record<string, number>>>;
  pendingSignalsByEntity: Map<string, Array<{ name: string; payload: number }>>;
}

export interface VisualScriptDebugTrace {
  activeNodeIds: string[];
  activeEdgeIds: string[];
  wireValues: Record<string, string>;
  portValues: Record<string, string>;
}

export function createVisualScriptExecState(): VisualScriptExecState {
  return {
    startedEntities: new Set(),
    startYByEntity: new Map(),
    delayTimers: new Map(),
    variablesByEntity: new Map(),
    arraysByEntity: new Map(),
    dictsByEntity: new Map(),
    pendingSignalsByEntity: new Map(),
  };
}

function formatTraceVal(val: number): string {
  if (!Number.isFinite(val)) return '0';
  if (Math.abs(val - Math.round(val)) < 1e-4) return String(Math.round(val));
  return val.toFixed(2);
}

export function stepVisualScriptGraph(
  doc: VisualScriptDocument,
  entity: {
    id: string;
    transform: { position: [number, number, number]; rotation: [number, number, number] };
    pointLight?: { intensity: number };
    spotLight?: { intensity: number };
    directionalLight?: { intensity: number };
    navMeshAgent?: { destination: [number, number, number] | null };
  },
  sceneEntities: Array<{
    id: string;
    name: string;
    tag: string;
    active: boolean;
    health?: { currentHp: number; maxHp: number; enabled: boolean };
    inventory?: { enabled: boolean; capacity: number; items: Array<{ id: string; name: string; qty: number; stackMax: number; kind: string }> };
    uiElement?: { text: string };
  }>,
  dt: number,
  elapsedSec: number,
  input: { w?: boolean; a?: boolean; s?: boolean; d?: boolean; space?: boolean; shift?: boolean },
  execState: VisualScriptExecState,
  traceOut?: VisualScriptDebugTrace,
  internalCtx?: { subGraphDepth?: number; subGraphArg0?: number; subGraphResultOut?: { value: number } },
): string[] {
  const activeNodeSet = new Set<string>();
  const activeEdgeSet = new Set<string>();
  const wireValues: Record<string, string> = {};
  const portValues: Record<string, string> = {};

  if (!execState.startYByEntity.has(entity.id)) {
    execState.startYByEntity.set(entity.id, entity.transform.position[1]);
  }
  const baseY = execState.startYByEntity.get(entity.id) ?? entity.transform.position[1];

  let vars = execState.variablesByEntity.get(entity.id);
  if (!vars) {
    vars = {};
    for (const [k, v] of Object.entries(doc.variables ?? {})) {
      if (typeof v === 'number') vars[k] = v;
      else if (typeof v === 'boolean') vars[k] = v ? 1 : 0;
    }
    execState.variablesByEntity.set(entity.id, vars);
  }

  let arrays = execState.arraysByEntity.get(entity.id);
  if (!arrays) {
    arrays = {};
    execState.arraysByEntity.set(entity.id, arrays);
  }
  let dicts = execState.dictsByEntity.get(entity.id);
  if (!dicts) {
    dicts = {};
    execState.dictsByEntity.set(entity.id, dicts);
  }
  let pendingSignals = execState.pendingSignalsByEntity.get(entity.id);
  if (!pendingSignals) {
    pendingSignals = [];
    execState.pendingSignalsByEntity.set(entity.id, pendingSignals);
  }

  const loopIndices = new Map<string, number>();
  const loopItems = new Map<string, number>();
  const signalPayloads = new Map<string, number>();
  const arrayLastOutputs = new Map<string, number>();
  const subGraphOutputs = new Map<string, number>();

  const incomingEdge = (nodeId: string, portId: string) =>
    doc.edges.find((e) => e.toNodeId === nodeId && e.toPort === portId);
  const outgoingEdges = (nodeId: string, portId: string) =>
    doc.edges.filter((e) => e.fromNodeId === nodeId && e.fromPort === portId);

  const evalIncomingFloat = (edge: VisualScriptEdge | undefined, fallback: number, depth = 0): number => {
    if (!edge) return fallback;
    const val = evalFloat(edge.fromNodeId, edge.fromPort, depth);
    activeEdgeSet.add(edge.id);
    wireValues[edge.id] = formatTraceVal(val);
    return val;
  };

  const evalFloat = (nodeId: string, portId = 'out', depth = 0): number => {
    if (depth > 16) return 0;
    const node = doc.nodes.find((n) => n.id === nodeId);
    if (!node) return 0;
    let result = 0;
    if (node.kind === 'Time') result = elapsedSec;
    else if (node.kind === 'Float') result = Number(node.params.value ?? 1);
    else if (node.kind === 'InputKey') {
      const k = node.params.keyName ?? 'Space';
      const down =
        (k === 'W' && input.w) ||
        (k === 'A' && input.a) ||
        (k === 'S' && input.s) ||
        (k === 'D' && input.d) ||
        (k === 'Space' && input.space) ||
        (k === 'Shift' && input.shift);
      result = down ? 1 : 0;
    } else if (node.kind === 'VariableGet') {
      const vn = node.params.varName ?? 'Counter';
      result = Number(vars![vn] ?? 0);
    } else if (node.kind === 'MathSin') {
      const e = incomingEdge(node.id, 'x');
      result = Math.sin(evalIncomingFloat(e, elapsedSec, depth + 1));
    } else if (node.kind === 'MathMul') {
      const aE = incomingEdge(node.id, 'a');
      const bE = incomingEdge(node.id, 'b');
      const a = evalIncomingFloat(aE, Number(node.params.value ?? 1), depth + 1);
      const b = evalIncomingFloat(bE, 1, depth + 1);
      result = a * b;
    } else if (node.kind === 'MathAdd') {
      const aE = incomingEdge(node.id, 'a');
      const bE = incomingEdge(node.id, 'b');
      const a = evalIncomingFloat(aE, Number(node.params.value ?? 0), depth + 1);
      const b = evalIncomingFloat(bE, 0, depth + 1);
      result = a + b;
    } else if (node.kind === 'Compare') {
      const aE = incomingEdge(node.id, 'a');
      const bE = incomingEdge(node.id, 'b');
      const a = evalIncomingFloat(aE, 0, depth + 1);
      const b = evalIncomingFloat(bE, Number(node.params.compareValue ?? node.params.value ?? 0), depth + 1);
      const op = node.params.operator ?? '>';
      if (op === '>') result = a > b ? 1 : 0;
      else if (op === '<') result = a < b ? 1 : 0;
      else if (op === '>=') result = a >= b ? 1 : 0;
      else if (op === '<=') result = a <= b ? 1 : 0;
      else if (op === '==') result = Math.abs(a - b) < 1e-4 ? 1 : 0;
      else result = Math.abs(a - b) >= 1e-4 ? 1 : 0;
    } else if (node.kind === 'ForLoop') {
      result = loopIndices.get(node.id) ?? 0;
    } else if (node.kind === 'ForEach') {
      result = portId === 'index' ? (loopIndices.get(node.id) ?? 0) : (loopItems.get(node.id) ?? 0);
    } else if (node.kind === 'ArrayOp') {
      const arrName = node.params.arrayName ?? 'Items';
      const arr = arrays![arrName] ?? [];
      result = portId === 'length' ? arr.length : (arrayLastOutputs.get(node.id) ?? arr[arr.length - 1] ?? 0);
    } else if (node.kind === 'DictGet') {
      const dictName = node.params.dictName ?? 'Stats';
      const dictKey = node.params.dictKey ?? 'Score';
      const bucket = dicts![dictName];
      const exists = Boolean(bucket && Object.prototype.hasOwnProperty.call(bucket, dictKey));
      result = portId === 'exists' ? (exists ? 1 : 0) : (exists ? bucket![dictKey] : Number(node.params.value ?? 0));
    } else if (node.kind === 'OnSignal') {
      result = signalPayloads.get(node.id) ?? 0;
    } else if (node.kind === 'SubGraph') {
      result = subGraphOutputs.get(node.id) ?? internalCtx?.subGraphArg0 ?? 0;
    }
    portValues[`${node.id}:${portId}`] = formatTraceVal(result);
    return result;
  };

  const runExecChain = (nodeId: string, isTick: boolean, visited = new Set<string>()) => {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    const node = doc.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    activeNodeSet.add(node.id);
    const dtScale = isTick ? dt : 1;

    const followExecPort = (portId: string, branchVisited?: Set<string>) => {
      for (const nextE of outgoingEdges(node.id, portId)) {
        activeEdgeSet.add(nextE.id);
        wireValues[nextE.id] = 'EXEC';
        runExecChain(nextE.toNodeId, isTick, branchVisited ? new Set(branchVisited) : visited);
      }
    };

    if (node.kind === 'Branch') {
      const cE = incomingEdge(node.id, 'cond');
      const condVal = cE ? evalIncomingFloat(cE, 1) !== 0 : true;
      if (cE) wireValues[cE.id] = condVal ? 'true' : 'false';
      followExecPort(condVal ? 'trueExec' : 'falseExec', visited);
      return;
    }

    if (node.kind === 'ForLoop') {
      const sE = incomingEdge(node.id, 'start');
      const eE = incomingEdge(node.id, 'end');
      const start = Math.round(evalIncomingFloat(sE, Number(node.params.startIndex ?? 0)));
      const end = Math.round(evalIncomingFloat(eE, Number(node.params.endIndex ?? 3)));
      const maxSteps = Math.max(0, Math.min(256, end - start));
      for (let i = 0; i < maxSteps; i++) {
        const idxVal = start + i;
        loopIndices.set(node.id, idxVal);
        portValues[`${node.id}:index`] = String(idxVal);
        followExecPort('loopBody', visited);
      }
      followExecPort('completed');
      return;
    }

    if (node.kind === 'ForEach') {
      const arrName = node.params.arrayName ?? 'Items';
      const arr = arrays![arrName] ?? [];
      for (let i = 0; i < arr.length && i < 256; i++) {
        loopIndices.set(node.id, i);
        loopItems.set(node.id, arr[i]);
        portValues[`${node.id}:index`] = String(i);
        portValues[`${node.id}:item`] = formatTraceVal(arr[i]);
        followExecPort('loopBody', visited);
      }
      followExecPort('completed');
      return;
    }

    if (node.kind === 'WhileLoop') {
      const cE = incomingEdge(node.id, 'cond');
      const maxIter = Math.max(1, Math.min(256, Math.round(node.params.maxIterations ?? 16)));
      let iter = 0;
      while (iter < maxIter) {
        const condVal = cE ? evalIncomingFloat(cE, 0) !== 0 : false;
        if (cE) wireValues[cE.id] = condVal ? 'true' : 'false';
        if (!condVal) break;
        iter += 1;
        followExecPort('loopBody', visited);
      }
      followExecPort('completed');
      return;
    }

    if (node.kind === 'Delay') {
      const secE = incomingEdge(node.id, 'seconds');
      const waitSec = Math.max(0.05, evalIncomingFloat(secE, Number(node.params.delaySec ?? 1)));
      const key = `${entity.id}:${node.id}`;
      const acc = (execState.delayTimers.get(key) ?? 0) + dt;
      if (acc >= waitSec) {
        execState.delayTimers.set(key, 0);
        followExecPort('exec');
      } else {
        execState.delayTimers.set(key, acc);
      }
      return;
    }

    if (node.kind === 'ArrayOp') {
      const arrName = node.params.arrayName ?? 'Items';
      if (!arrays![arrName]) arrays![arrName] = [];
      const arr = arrays![arrName];
      const mode = node.params.arrayMode ?? 'push';
      const valE = incomingEdge(node.id, 'val');
      const idxE = incomingEdge(node.id, 'index');
      if (mode === 'create') {
        arr.length = 0;
        arrayLastOutputs.set(node.id, 0);
      } else if (mode === 'push') {
        const v = evalIncomingFloat(valE, Number(node.params.value ?? 1));
        arr.push(v);
        arrayLastOutputs.set(node.id, v);
      } else if (mode === 'get') {
        const idx = Math.max(0, Math.round(evalIncomingFloat(idxE, Number(node.params.startIndex ?? 0))));
        const got = idx < arr.length ? arr[idx] : 0;
        arrayLastOutputs.set(node.id, got);
      } else if (mode === 'length') {
        arrayLastOutputs.set(node.id, arr.length);
      }
      portValues[`${node.id}:length`] = String(arr.length);
      portValues[`${node.id}:out`] = formatTraceVal(arrayLastOutputs.get(node.id) ?? 0);
    } else if (node.kind === 'DictSet') {
      const dictName = node.params.dictName ?? 'Stats';
      const dictKey = node.params.dictKey ?? 'Score';
      if (!dicts![dictName]) dicts![dictName] = {};
      const valE = incomingEdge(node.id, 'val');
      const val = evalIncomingFloat(valE, Number(node.params.value ?? 1));
      dicts![dictName][dictKey] = val;
      portValues[`${node.id}:value`] = formatTraceVal(val);
    } else if (node.kind === 'EmitSignal') {
      const sigName = node.params.signalName ?? 'Alert';
      const pE = incomingEdge(node.id, 'payload');
      const payload = evalIncomingFloat(pE, Number(node.params.value ?? 1));
      pendingSignals!.push({ name: sigName, payload });
      portValues[`${node.id}:payload`] = formatTraceVal(payload);
    } else if (node.kind === 'SubGraph') {
      const subDepth = internalCtx?.subGraphDepth ?? 0;
      const argE = incomingEdge(node.id, 'arg0');
      const argVal = evalIncomingFloat(argE, Number(node.params.value ?? 0));
      let resultVal = argVal;
      if (subDepth < 4 && node.params.subGraphNodesJson) {
        try {
          const subNodes = JSON.parse(node.params.subGraphNodesJson) as VisualScriptNode[];
          const subEdges = node.params.subGraphEdgesJson
            ? (JSON.parse(node.params.subGraphEdgesJson) as VisualScriptEdge[])
            : [];
          if (Array.isArray(subNodes) && subNodes.length > 0) {
            const subResultOut = { value: argVal };
            const subExecState: VisualScriptExecState = {
              startedEntities: new Set(),
              startYByEntity: execState.startYByEntity,
              delayTimers: execState.delayTimers,
              variablesByEntity: execState.variablesByEntity,
              arraysByEntity: execState.arraysByEntity,
              dictsByEntity: execState.dictsByEntity,
              pendingSignalsByEntity: new Map(),
            };
            stepVisualScriptGraph(
              {
                version: 2,
                name: node.params.subGraphName ?? node.title,
                variables: doc.variables,
                nodes: subNodes,
                edges: subEdges,
              },
              entity,
              sceneEntities,
              dt,
              elapsedSec,
              input,
              subExecState,
              undefined,
              { subGraphDepth: subDepth + 1, subGraphArg0: argVal, subGraphResultOut: subResultOut },
            );
            const subEmitted = subExecState.pendingSignalsByEntity.get(entity.id);
            if (subEmitted && subEmitted.length > 0) {
              pendingSignals!.push(...subEmitted);
            }
            resultVal = subResultOut.value;
          }
        } catch {
          // ignore malformed subGraph JSON
        }
      }
      subGraphOutputs.set(node.id, resultVal);
      portValues[`${node.id}:result`] = formatTraceVal(resultVal);
    } else if (node.kind === 'RotateEntity') {
      const rateE = incomingEdge(node.id, 'degPerSec');
      const rate = evalIncomingFloat(rateE, Number(node.params.value ?? 45));
      const axis = node.params.axis ?? 'y';
      const idx = axis === 'x' ? 0 : axis === 'z' ? 2 : 1;
      entity.transform.rotation[idx] += rate * dtScale;
    } else if (node.kind === 'TranslateEntity') {
      const scaleE = incomingEdge(node.id, 'speed');
      const s = evalIncomingFloat(scaleE, 1);
      const v = node.params.vec ?? [0, 0, -2.5];
      entity.transform.position[0] += v[0] * s * dtScale;
      entity.transform.position[1] += v[1] * s * dtScale;
      entity.transform.position[2] += v[2] * s * dtScale;
    } else if (node.kind === 'BobEntityY') {
      const offE = incomingEdge(node.id, 'offset');
      const offset = evalIncomingFloat(offE, Math.sin(elapsedSec) * 0.35);
      entity.transform.position[1] = baseY + offset;
    } else if (node.kind === 'PulseLight' || node.kind === 'SetLightIntensity') {
      const intE = incomingEdge(node.id, 'intensity');
      const fallback =
        node.kind === 'PulseLight' ? 2.0 + Math.sin(elapsedSec * 3.0) : Number(node.params.value ?? 2.0);
      const intensity = Math.max(0.1, evalIncomingFloat(intE, fallback));
      if (entity.pointLight) entity.pointLight.intensity = intensity;
      if (entity.spotLight) entity.spotLight.intensity = intensity;
      if (entity.directionalLight) entity.directionalLight.intensity = intensity;
    } else if (node.kind === 'VariableSet') {
      const valE = incomingEdge(node.id, 'val');
      const val = evalIncomingFloat(valE, Number(node.params.value ?? 1));
      const vn = node.params.varName ?? 'Counter';
      vars![vn] = val;
      if (internalCtx?.subGraphResultOut && vn === 'result') {
        internalCtx.subGraphResultOut.value = val;
      }
      portValues[`${node.id}:val`] = formatTraceVal(val);
    } else if (node.kind === 'SetUIText') {
      const targetName = node.params.targetName ?? 'ObjectiveHUD';
      const uiEnt = sceneEntities.find((e) => e.name === targetName && e.uiElement);
      if (uiEnt?.uiElement) uiEnt.uiElement.text = node.params.text ?? 'Activated';
    } else if (node.kind === 'DealDamage') {
      const amtE = incomingEdge(node.id, 'amount');
      const dmg = Math.max(0, evalIncomingFloat(amtE, Number(node.params.damageAmount ?? 20)));
      const targetName = node.params.targetName ?? 'Player';
      const target = sceneEntities.find((e) => e.active && (e.name === targetName || e.tag === targetName) && e.health?.enabled);
      if (target?.health) {
        target.health.currentHp = Math.max(0, target.health.currentHp - dmg);
      }
    } else if (node.kind === 'GiveItem') {
      const qtyE = incomingEdge(node.id, 'qty');
      const qty = Math.max(1, Math.round(evalIncomingFloat(qtyE, Number(node.params.value ?? 1))));
      const itemName = node.params.itemName ?? 'Medkit';
      const actor = sceneEntities.find((e) => e.active && e.inventory?.enabled);
      if (actor?.inventory) {
        const slot = actor.inventory.items.find((i) => i.name === itemName);
        if (slot) slot.qty = Math.min(slot.stackMax, slot.qty + qty);
        else if (actor.inventory.items.length < actor.inventory.capacity) {
          actor.inventory.items.push({ id: itemName.toLowerCase(), name: itemName, qty, stackMax: 99, kind: 'Consumable' });
        }
      }
    } else if (node.kind === 'NavMoveTo') {
      const dest = node.params.vec ?? [0, 0, 0];
      if (entity.navMeshAgent) {
        entity.navMeshAgent.destination = [dest[0], dest[1], dest[2]];
      }
    }

    followExecPort('exec');
  };

  if (!execState.startedEntities.has(entity.id)) {
    execState.startedEntities.add(entity.id);
    for (const entry of doc.nodes.filter((n) => n.kind === 'OnStart')) {
      activeNodeSet.add(entry.id);
      for (const edge of outgoingEdges(entry.id, 'exec')) {
        activeEdgeSet.add(edge.id);
        wireValues[edge.id] = 'EXEC';
        runExecChain(edge.toNodeId, false);
      }
    }
  }

  for (const entry of doc.nodes.filter((n) => n.kind === 'OnUpdate')) {
    activeNodeSet.add(entry.id);
    for (const edge of outgoingEdges(entry.id, 'exec')) {
      activeEdgeSet.add(edge.id);
      wireValues[edge.id] = 'EXEC';
      runExecChain(edge.toNodeId, true);
    }
  }

  // Drain any emitted custom signals (up to 4 signal waves per frame to guard against feedback loops)
  let signalWave = 0;
  while (pendingSignals.length > 0 && signalWave < 4) {
    signalWave += 1;
    const wave = pendingSignals.splice(0, pendingSignals.length);
    for (const sig of wave) {
      for (const listener of doc.nodes.filter(
        (n) => n.kind === 'OnSignal' && (n.params.signalName ?? 'Alert') === sig.name,
      )) {
        activeNodeSet.add(listener.id);
        signalPayloads.set(listener.id, sig.payload);
        portValues[`${listener.id}:payload`] = formatTraceVal(sig.payload);
        for (const edge of outgoingEdges(listener.id, 'exec')) {
          activeEdgeSet.add(edge.id);
          wireValues[edge.id] = 'EXEC';
          runExecChain(edge.toNodeId, false);
        }
      }
    }
  }

  const activeNodeIds = Array.from(activeNodeSet);
  if (traceOut) {
    traceOut.activeNodeIds = activeNodeIds;
    traceOut.activeEdgeIds = Array.from(activeEdgeSet);
    traceOut.wireValues = wireValues;
    traceOut.portValues = portValues;
  }

  return activeNodeIds;
}

export type GenericGraphNodeLike = Pick<ShaderGraphNode, 'id' | 'title' | 'x' | 'y'> | Pick<VisualScriptNode, 'id' | 'title' | 'x' | 'y'>;
export type GenericGraphEdgeLike = ShaderGraphEdge | VisualScriptEdge;

