import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bug, Check, Code2, Cpu, Play, Plus, Redo2, RotateCcw, StepForward, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { EntityData } from '../engine/types';
import {
  VisualNodeKind,
  VisualScriptDebugTrace,
  VisualScriptDocument,
  VisualScriptExecState,
  VisualScriptNode,
  VisualScriptPresetId,
  compileVisualScriptToCSharp,
  createPresetVisualScript,
  createVisualScriptExecState,
  getVisualNodePorts,
  isVisualActionNode,
  isVisualEventNode,
  stepVisualScriptGraph,
} from '../engine/visualScripting';
import { CanvasEdge, CanvasNode, NodeGraphCanvas } from './NodeGraphCanvas';

interface VisualScriptingEditorProps {
  selectedEntity: EntityData | null;
  readOnly: boolean;
  onUpdateEntity?: (updated: EntityData) => void;
  onGenerateCSharpScript?: (payload: {
    filename: string;
    className: string;
    content: string;
    attachToEntityId: string;
  }) => void;
}

const NODE_LIBRARY: VisualNodeKind[] = [
  'OnStart',
  'OnTriggerEnter',
  'OnCollisionEnter',
  'OnSignal',
  'Time',
  'Float',
  'InputKey',
  'VariableGet',
  'VariableSet',
  'ArrayOp',
  'DictSet',
  'DictGet',
  'MathSin',
  'MathMul',
  'MathAdd',
  'Compare',
  'Branch',
  'ForLoop',
  'ForEach',
  'WhileLoop',
  'SubGraph',
  'EmitSignal',
  'Delay',
  'RotateEntity',
  'TranslateEntity',
  'BobEntityY',
  'PulseLight',
  'SetLightIntensity',
  'PlayAudio',
  'DealDamage',
  'GiveItem',
  'NavMoveTo',
  'SetUIText',
  'DebugLog',
];

export const VisualScriptingEditor: React.FC<VisualScriptingEditorProps> = ({
  selectedEntity,
  readOnly,
  onUpdateEntity,
  onGenerateCSharpScript,
}) => {
  const [presetId, setPresetId] = useState<VisualScriptPresetId>('SpinTurret');
  const [graph, setGraph] = useState<VisualScriptDocument>(() =>
    createPresetVisualScript('SpinTurret'),
  );
  const [classNameDraft, setClassNameDraft] = useState<string>('SpinTurretBehaviour');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('v_speed');
  const [zoom, setZoom] = useState<number>(0.92);
  const [showCode, setShowCode] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [liveDebugEnabled, setLiveDebugEnabled] = useState<boolean>(true);
  const [localDebugTrace, setLocalDebugTrace] = useState<VisualScriptDebugTrace | null>(null);
  const [breakpointIds, setBreakpointIds] = useState<string[]>([]);
  const debugExecRef = useRef<VisualScriptExecState>(createVisualScriptExecState());
  const debugClockRef = useRef<number>(0);
  const undoStackRef = useRef<VisualScriptDocument[]>([]);
  const redoStackRef = useRef<VisualScriptDocument[]>([]);
  const [, setHistoryVersion] = useState(0);

  const applyGraphEdit = (
    updater: VisualScriptDocument | ((prev: VisualScriptDocument) => VisualScriptDocument),
    recordHistory = true,
  ) => {
    setGraph((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (recordHistory) {
        undoStackRef.current.push(structuredClone(prev));
        if (undoStackRef.current.length > 80) undoStackRef.current.shift();
        redoStackRef.current = [];
        setHistoryVersion((v) => v + 1);
      }
      return next;
    });
  };

  const handleUndoGraph = () => {
    const prevSnapshot = undoStackRef.current.pop();
    if (!prevSnapshot) return;
    setGraph((current) => {
      redoStackRef.current.push(structuredClone(current));
      setHistoryVersion((v) => v + 1);
      return prevSnapshot;
    });
    setStatusMsg('Undid Visual Script edit');
  };

  const handleRedoGraph = () => {
    const nextSnapshot = redoStackRef.current.pop();
    if (!nextSnapshot) return;
    setGraph((current) => {
      undoStackRef.current.push(structuredClone(current));
      setHistoryVersion((v) => v + 1);
      return nextSnapshot;
    });
    setStatusMsg('Redid Visual Script edit');
  };

  useEffect(() => {
    const vs = selectedEntity?.visualScript;
    setBreakpointIds(Array.isArray(vs?.breakpointNodeIds) ? [...vs.breakpointNodeIds] : []);
    if (vs?.nodesJson && vs?.edgesJson) {
      try {
        const parsedNodes = JSON.parse(vs.nodesJson);
        const parsedEdges = JSON.parse(vs.edgesJson);
        if (Array.isArray(parsedNodes) && Array.isArray(parsedEdges)) {
          undoStackRef.current = [];
          redoStackRef.current = [];
          setGraph({
            version: 1,
            name: vs.graphName || `${selectedEntity?.name ?? 'Entity'}Graph`,
            nodes: parsedNodes,
            edges: parsedEdges,
            variables: vs.variables ? { ...vs.variables } : {},
          });
          setHistoryVersion((v) => v + 1);
        }
      } catch {
        // Keep current graph if malformed JSON
      }
    }
  }, [selectedEntity?.id]);

  const breakpointSet = useMemo(() => new Set(breakpointIds), [breakpointIds]);

  const handleToggleBreakpoint = (nodeId: string) => {
    const next = breakpointIds.includes(nodeId)
      ? breakpointIds.filter((id) => id !== nodeId)
      : [...breakpointIds, nodeId];
    setBreakpointIds(next);
    if (!readOnly && selectedEntity && onUpdateEntity) {
      onUpdateEntity({
        ...selectedEntity,
        visualScript: {
          enabled: selectedEntity.visualScript?.enabled ?? true,
          graphName: selectedEntity.visualScript?.graphName || graph.name || `${selectedEntity.name}Graph`,
          presetId: selectedEntity.visualScript?.presetId ?? presetId,
          nodesJson: JSON.stringify(graph.nodes),
          edgesJson: JSON.stringify(graph.edges),
          variables: graph.variables,
          breakpointNodeIds: next,
        },
      });
    }
    setStatusMsg(
      next.includes(nodeId)
        ? `Set execution breakpoint on node ${nodeId}`
        : `Cleared breakpoint on node ${nodeId}`,
    );
  };

  const compiled = useMemo(
    () => compileVisualScriptToCSharp(graph, classNameDraft),
    [graph, classNameDraft],
  );

  const activeTrace = useMemo(() => {
    if (!liveDebugEnabled) return null;
    const entityTrace = selectedEntity?.visualScript;
    if (
      entityTrace &&
      ((entityTrace.lastActiveNodeIds && entityTrace.lastActiveNodeIds.length > 0) ||
        (entityTrace.lastActiveEdgeIds && entityTrace.lastActiveEdgeIds.length > 0))
    ) {
      return {
        nodeIds: new Set(entityTrace.lastActiveNodeIds ?? []),
        edgeIds: new Set(entityTrace.lastActiveEdgeIds ?? []),
        wireValues: entityTrace.lastWireValues ?? {},
      };
    }
    if (localDebugTrace) {
      return {
        nodeIds: new Set(localDebugTrace.activeNodeIds),
        edgeIds: new Set(localDebugTrace.activeEdgeIds),
        wireValues: localDebugTrace.wireValues,
      };
    }
    return null;
  }, [liveDebugEnabled, selectedEntity, localDebugTrace]);

  const canvasNodes: CanvasNode[] = useMemo(
    () =>
      graph.nodes.map((node) => {
        const ports = getVisualNodePorts(node.kind);
        return {
          id: node.id,
          title: node.title,
          x: node.x,
          y: node.y,
          lockedDelete: node.kind === 'OnUpdate' && graph.nodes.filter((n) => isVisualEventNode(n.kind)).length <= 1,
          accent: isVisualEventNode(node.kind)
            ? '#10b981'
            : node.kind === 'Branch' ||
                node.kind === 'Compare' ||
                node.kind === 'ForLoop' ||
                node.kind === 'ForEach' ||
                node.kind === 'WhileLoop'
              ? '#a855f7'
              : node.kind === 'SubGraph' || node.kind === 'ArrayOp' || node.kind === 'DictSet' || node.kind === 'DictGet'
                ? '#f59e0b'
                : isVisualActionNode(node.kind)
                  ? '#38bdf8'
                  : '#3b82f6',
          inputs: ports.inputs.map((p) => ({ id: p.id, label: p.label })),
          outputs: ports.outputs.map((p) => ({ id: p.id, label: p.label })),
        };
      }),
    [graph.nodes],
  );

  const canvasEdges: CanvasEdge[] = useMemo(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        fromNodeId: e.fromNodeId,
        fromPort: e.fromPort,
        toNodeId: e.toNodeId,
        toPort: e.toPort,
        color:
          e.toPort === 'exec' ||
          e.fromPort === 'exec' ||
          e.fromPort === 'loopBody' ||
          e.fromPort === 'completed' ||
          e.fromPort === 'trueExec' ||
          e.fromPort === 'falseExec'
            ? '#10b981'
            : e.toPort === 'cond' || e.fromPort === 'pressed'
              ? '#a855f7'
              : '#3b82f6',
      })),
    [graph.edges],
  );

  const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const updateSelectedNodeParams = (patch: Partial<VisualScriptNode['params']>) => {
    if (!selectedNode) return;
    applyGraphEdit((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === selectedNode.id ? { ...n, params: { ...n.params, ...patch } } : n,
      ),
    }));
  };

  const addNode = (kind: VisualNodeKind) => {
    const id = `vn_${Date.now().toString(36)}_${Math.floor(Math.random() * 100)}`;
    const node: VisualScriptNode = {
      id,
      kind,
      title: kind,
      x: 200 + (graph.nodes.length % 4) * 48,
      y: 60 + (graph.nodes.length % 3) * 68,
      params:
        kind === 'Float'
          ? { value: 1.5 }
          : kind === 'RotateEntity'
            ? { axis: 'y', value: 45 }
            : kind === 'TranslateEntity'
              ? { vec: [0, 0, -2.5] }
              : kind === 'BobEntityY'
                ? { baseY: 1.0 }
                : kind === 'InputKey'
                  ? { keyName: 'Space' }
                  : kind === 'Compare'
                    ? { operator: '>', compareValue: 0 }
                    : kind === 'ForLoop'
                      ? { startIndex: 0, endIndex: 3 }
                      : kind === 'ForEach'
                        ? { arrayName: 'Items' }
                        : kind === 'WhileLoop'
                          ? { maxIterations: 8 }
                          : kind === 'ArrayOp'
                            ? { arrayName: 'Items', arrayMode: 'push', value: 1 }
                            : kind === 'DictSet' || kind === 'DictGet'
                              ? { dictName: 'Stats', dictKey: 'Score', value: 1 }
                              : kind === 'EmitSignal' || kind === 'OnSignal'
                                ? { signalName: 'Alert', value: 1 }
                                : kind === 'SubGraph'
                                  ? { subGraphName: 'HelperSubGraph', value: 1 }
                                  : kind === 'PlayAudio'
                                    ? { value: 0.85, clipPath: '' }
                                    : kind === 'SetUIText'
                                      ? { targetName: 'ObjectiveHUD', text: 'Activated' }
                                      : kind === 'DebugLog'
                                        ? { text: 'VisualScript event fired' }
                                        : { value: 1.0 },
    };
    applyGraphEdit((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
    setSelectedNodeId(id);
  };

  const handleStepDebug = () => {
    const dt = 0.016;
    debugClockRef.current += dt;
    const proxyEntity = {
      id: selectedEntity?.id ?? '__debug_preview__',
      transform: {
        position: [...(selectedEntity?.transform.position ?? [0, 1, 0])] as [number, number, number],
        rotation: [...(selectedEntity?.transform.rotation ?? [0, 0, 0])] as [number, number, number],
      },
      pointLight: selectedEntity?.pointLight ? { ...selectedEntity.pointLight } : undefined,
      spotLight: selectedEntity?.spotLight ? { ...selectedEntity.spotLight } : undefined,
      directionalLight: selectedEntity?.directionalLight ? { ...selectedEntity.directionalLight } : undefined,
      navMeshAgent: selectedEntity?.navMeshAgent ? { ...selectedEntity.navMeshAgent } : undefined,
    };
    const trace: VisualScriptDebugTrace = {
      activeNodeIds: [],
      activeEdgeIds: [],
      wireValues: {},
      portValues: {},
    };
    stepVisualScriptGraph(
      graph,
      proxyEntity,
      selectedEntity ? [selectedEntity] : [],
      dt,
      debugClockRef.current,
      {},
      debugExecRef.current,
      trace,
    );
    setLiveDebugEnabled(true);
    setLocalDebugTrace(trace);
    setStatusMsg(`Debug stepped (${trace.activeNodeIds.length} active nodes, ${trace.activeEdgeIds.length} active wires)`);
  };

  const handleAttachLiveGraph = () => {
    if (!selectedEntity) {
      setStatusMsg('Select an entity in Hierarchy first to attach live Visual Script.');
      return;
    }
    if (readOnly || !onUpdateEntity) return;
    onUpdateEntity({
      ...selectedEntity,
      visualScript: {
        enabled: true,
        graphName: graph.name || `${selectedEntity.name}Graph`,
        presetId,
        nodesJson: JSON.stringify(graph.nodes),
        edgesJson: JSON.stringify(graph.edges),
        variables: graph.variables,
        breakpointNodeIds: breakpointIds,
      },
    });
    setStatusMsg(`Attached live Visual Script graph to ${selectedEntity.name}`);
  };

  const handleCompileAndAttach = () => {
    if (!compiled.valid) {
      setStatusMsg(compiled.errors[0] || 'Visual script has errors.');
      return;
    }
    if (!selectedEntity) {
      setStatusMsg('Select an entity in Hierarchy first to attach compiled C# script.');
      return;
    }
    if (readOnly || !onGenerateCSharpScript) return;
    onGenerateCSharpScript({
      filename: compiled.filename,
      className: compiled.className,
      content: compiled.csharpCode,
      attachToEntityId: selectedEntity.id,
    });
    setStatusMsg(`Compiled ${compiled.className} & attached to ${selectedEntity.name}`);
  };

  return (
    <div
      data-testid="visual-scripting-editor"
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          e.stopPropagation();
          if (e.shiftKey) handleRedoGraph();
          else handleUndoGraph();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          e.stopPropagation();
          handleRedoGraph();
        }
      }}
      className="h-full flex bg-[#09090b] text-xs select-none overflow-hidden"
    >
      <div className="flex-1 flex flex-col min-w-0">
        <div className="h-8 px-2.5 border-b border-white/[0.08] bg-[#18181b] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <select
              aria-label="Visual Script Preset"
              data-testid="vs-preset-select"
              value={presetId}
              onChange={(e) => {
                const next = e.target.value as VisualScriptPresetId;
                setPresetId(next);
                const doc = createPresetVisualScript(next);
                applyGraphEdit(doc);
                setClassNameDraft(`${next}Behaviour`);
                setSelectedNodeId(doc.nodes[0]?.id ?? null);
                setStatusMsg(`Loaded ${next} visual script graph`);
              }}
              className="px-1.5 py-0.5 rounded bg-[#09090b] border border-white/15 text-[10px] font-semibold text-white shrink-0 whitespace-nowrap"
            >
              <option value="SpinTurret">Spin Turret</option>
              <option value="HoverBeacon">Hover Beacon</option>
              <option value="PulseLight">Pulse Light</option>
              <option value="InteractiveTrigger">Interactive Trigger</option>
            </select>
            {NODE_LIBRARY.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => addNode(kind)}
                className="px-1.5 py-0.5 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-[#cfd5e0] flex items-center gap-0.5 shrink-0 whitespace-nowrap transition-colors duration-150"
              >
                <Plus className="w-2.5 h-2.5 text-[#10b981] shrink-0" aria-hidden="true" />
                {kind}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(2))))}
              className="p-1 rounded bg-[#27272a] hover:bg-[#3f3f46] text-[#9aa3b5]"
              title="Zoom Out"
            >
              <ZoomOut className="w-3 h-3" aria-hidden="true" />
            </button>
            <span className="text-[10px] font-mono tabular-nums text-[#8b93a5] w-9 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
              className="p-1 rounded bg-[#27272a] hover:bg-[#3f3f46] text-[#9aa3b5]"
              title="Zoom In"
            >
              <ZoomIn className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="vs-live-debug-toggle"
              onClick={() => setLiveDebugEnabled((v) => !v)}
              className={`px-2 py-0.5 rounded border text-[10px] flex items-center gap-1 whitespace-nowrap shrink-0 ${
                liveDebugEnabled
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-[#27272a] border-white/[0.08] text-[#cfd5e0]'
              }`}
              title="Toggle Live Execution Debug Highlighting"
            >
              <Bug className="w-3 h-3" aria-hidden="true" />
              Debug
            </button>
            <button
              type="button"
              data-testid="vs-step-debug-btn"
              onClick={handleStepDebug}
              className="px-2 py-0.5 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-emerald-300 flex items-center gap-1 whitespace-nowrap shrink-0"
              title="Simulate 1 Tick & Inspect Wire Values"
            >
              <StepForward className="w-3 h-3" aria-hidden="true" />
              Step
            </button>
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className={`px-2 py-0.5 rounded border text-[10px] flex items-center gap-1 whitespace-nowrap shrink-0 ${
                showCode
                  ? 'bg-[#10b981]/20 border-[#10b981]/40 text-white'
                  : 'bg-[#27272a] border-white/[0.08] text-[#cfd5e0]'
              }`}
            >
              <Code2 className="w-3 h-3" aria-hidden="true" />
              C#
            </button>
            <button
              type="button"
              data-testid="vs-undo-btn"
              onClick={handleUndoGraph}
              disabled={undoStackRef.current.length === 0}
              className="p-1 rounded bg-[#27272a] hover:bg-[#3f3f46] disabled:opacity-35 text-[#9aa3b5]"
              title="Undo Visual Script Edit (Ctrl+Z)"
            >
              <Undo2 className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="vs-redo-btn"
              onClick={handleRedoGraph}
              disabled={redoStackRef.current.length === 0}
              className="p-1 rounded bg-[#27272a] hover:bg-[#3f3f46] disabled:opacity-35 text-[#9aa3b5]"
              title="Redo Visual Script Edit (Ctrl+Y)"
            >
              <Redo2 className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                debugExecRef.current = createVisualScriptExecState();
                debugClockRef.current = 0;
                setLocalDebugTrace(null);
                applyGraphEdit(createPresetVisualScript(presetId));
                setStatusMsg(`Reset ${presetId} graph`);
              }}
              className="p-1 rounded bg-[#27272a] hover:bg-[#3f3f46] text-[#9aa3b5]"
              title="Reset Graph"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="vs-attach-live-btn"
              disabled={readOnly || !selectedEntity || !onUpdateEntity}
              onClick={handleAttachLiveGraph}
              className="px-2 py-0.5 rounded bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-white text-[10px] font-semibold whitespace-nowrap shrink-0"
            >
              Attach Live Graph
            </button>
            <button
              type="button"
              data-testid="vs-compile-attach-btn"
              disabled={readOnly || !compiled.valid}
              onClick={handleCompileAndAttach}
              className="px-2.5 py-0.5 rounded bg-[#10b981] hover:bg-[#059669] disabled:opacity-40 text-white text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Play className="w-3 h-3" aria-hidden="true" />
              Compile &amp; Attach C#
            </button>
          </div>
        </div>

        {showCode ? (
          <pre className="flex-1 overflow-auto p-3 bg-[#09090b] text-[11px] font-mono text-[#cfd5e0] whitespace-pre-wrap select-text">
            {compiled.csharpCode}
          </pre>
        ) : (
          <NodeGraphCanvas
            nodes={canvasNodes}
            edges={canvasEdges}
            selectedNodeId={selectedNodeId}
            zoom={zoom}
            highlightedNodeIds={activeTrace?.nodeIds}
            highlightedEdgeIds={activeTrace?.edgeIds}
            breakpointNodeIds={breakpointSet}
            edgeLabels={activeTrace?.wireValues}
            onSelectNode={setSelectedNodeId}
            onMoveNode={(id, x, y) =>
              applyGraphEdit((prev) => ({
                ...prev,
                nodes: prev.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
              }))
            }
            onDeleteNode={(id) =>
              applyGraphEdit((prev) => ({
                ...prev,
                nodes: prev.nodes.filter((n) => n.id !== id),
                edges: prev.edges.filter((e) => e.fromNodeId !== id && e.toNodeId !== id),
              }))
            }
            onConnectPorts={(fromNodeId, fromPort, toNodeId, toPort) =>
              applyGraphEdit((prev) => ({
                ...prev,
                edges: [
                  ...prev.edges.filter((e) => !(e.toNodeId === toNodeId && e.toPort === toPort)),
                  {
                    id: `ve_${Date.now().toString(36)}`,
                    fromNodeId,
                    fromPort,
                    toNodeId,
                    toPort,
                  },
                ],
              }))
            }
            onDisconnectInput={(toNodeId, toPort) =>
              applyGraphEdit((prev) => ({
                ...prev,
                edges: prev.edges.filter((e) => !(e.toNodeId === toNodeId && e.toPort === toPort)),
              }))
            }
          />
        )}
      </div>

      <aside className="w-64 border-l border-white/[0.08] bg-[#18181b] p-2.5 flex flex-col justify-between shrink-0 overflow-y-auto">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-white flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
              Visual C# Compiler
            </span>
            <span
              className={`text-[10px] font-mono font-semibold ${
                compiled.valid ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {compiled.valid ? 'Ready' : 'Error'}
            </span>
          </div>

          <label className="block space-y-1">
            <span className="block text-[10px] text-[#9aa3b5]">C# Class Name</span>
            <input
              type="text"
              data-testid="vs-classname-input"
              value={classNameDraft}
              onChange={(e) => setClassNameDraft(e.target.value)}
              className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-[#10b981]"
            />
          </label>

          <div className="p-2 rounded bg-[#09090b] border border-white/[0.08] text-[10px] text-[#9aa3b5] space-y-0.5">
            <div className="text-white font-medium truncate">
              Target: {selectedEntity ? selectedEntity.name : 'No entity selected'}
            </div>
            <div className="font-mono text-[#7c8598] truncate">Output: Assets/Scripts/{compiled.filename}</div>
          </div>

          {!compiled.valid && (
            <div className="p-2 rounded bg-red-500/10 border border-red-500/30 text-[10px] text-red-200">
              {compiled.errors[0]}
            </div>
          )}

          {selectedNode && (
            <div className="pt-2 border-t border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold text-white truncate">
                  Node: {selectedNode.title}
                </div>
                <button
                  type="button"
                  data-testid="vs-toggle-breakpoint-btn"
                  onClick={() => handleToggleBreakpoint(selectedNode.id)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium border whitespace-nowrap shrink-0 ${
                    breakpointSet.has(selectedNode.id)
                      ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                      : 'bg-[#27272a] border-white/10 text-[#9aa3b5] hover:text-white'
                  }`}
                  title="Pause Play Mode when this Visual Script node executes"
                >
                  {breakpointSet.has(selectedNode.id) ? 'Breakpoint ON' : 'Breakpoint'}
                </button>
              </div>
              {(selectedNode.kind === 'Float' ||
                selectedNode.kind === 'MathMul' ||
                selectedNode.kind === 'MathAdd' ||
                selectedNode.kind === 'SetLightIntensity' ||
                selectedNode.kind === 'PlayAudio') && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9aa3b5]">
                    <span>{selectedNode.kind === 'PlayAudio' ? 'Volume' : 'Numeric Value'}</span>
                    <span className="font-mono tabular-nums">
                      {(selectedNode.params.value ?? 1).toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={selectedNode.kind === 'PlayAudio' ? 0 : -120}
                    max={selectedNode.kind === 'PlayAudio' ? 1 : 180}
                    step={selectedNode.kind === 'PlayAudio' ? 0.05 : 0.5}
                    value={selectedNode.params.value ?? 1}
                    onChange={(e) => updateSelectedNodeParams({ value: parseFloat(e.target.value) })}
                    className="w-full"
                  />
                </label>
              )}
              {selectedNode.kind === 'RotateEntity' && (
                <label className="block space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Axis</span>
                  <select
                    value={selectedNode.params.axis ?? 'y'}
                    onChange={(e) => updateSelectedNodeParams({ axis: e.target.value as 'x' | 'y' | 'z' })}
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                  >
                    <option value="y">Y Axis (Yaw)</option>
                    <option value="x">X Axis (Pitch)</option>
                    <option value="z">Z Axis (Roll)</option>
                  </select>
                </label>
              )}
              {selectedNode.kind === 'InputKey' && (
                <label className="block space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Key</span>
                  <select
                    value={selectedNode.params.keyName ?? 'Space'}
                    onChange={(e) =>
                      updateSelectedNodeParams({
                        keyName: e.target.value as 'W' | 'A' | 'S' | 'D' | 'Space' | 'Shift',
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                  >
                    <option value="W">W</option>
                    <option value="A">A</option>
                    <option value="S">S</option>
                    <option value="D">D</option>
                    <option value="Space">Space</option>
                    <option value="Shift">Shift</option>
                  </select>
                </label>
              )}
              {selectedNode.kind === 'Compare' && (
                <div className="space-y-1.5">
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Operator</span>
                    <select
                      value={selectedNode.params.operator ?? '>'}
                      onChange={(e) =>
                        updateSelectedNodeParams({
                          operator: e.target.value as '>' | '<' | '==' | '!=' | '>=' | '<=',
                        })
                      }
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white font-mono"
                    >
                      <option value=">">&gt;</option>
                      <option value="<">&lt;</option>
                      <option value=">=">&gt;=</option>
                      <option value="<=">&lt;=</option>
                      <option value="==">==</option>
                      <option value="!=">!=</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Compare Constant B</span>
                    <input
                      type="number"
                      step={0.1}
                      value={selectedNode.params.compareValue ?? 0}
                      onChange={(e) =>
                        updateSelectedNodeParams({ compareValue: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'TranslateEntity' && (
                <div className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Velocity Vector (X, Y, Z)</span>
                  <div className="grid grid-cols-3 gap-1">
                    {[0, 1, 2].map((idx) => (
                      <input
                        key={idx}
                        type="number"
                        step={0.5}
                        value={(selectedNode.params.vec ?? [0, 0, -2.5])[idx]}
                        onChange={(e) => {
                          const vec: [number, number, number] = [
                            ...(selectedNode.params.vec ?? [0, 0, -2.5]),
                          ] as [number, number, number];
                          vec[idx] = parseFloat(e.target.value) || 0;
                          updateSelectedNodeParams({ vec });
                        }}
                        className="w-full bg-[#09090b] border border-white/10 rounded px-1.5 py-1 text-xs font-mono text-white tabular-nums"
                      />
                    ))}
                  </div>
                </div>
              )}
              {selectedNode.kind === 'PlayAudio' && (
                <label className="block space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Clip Asset Path</span>
                  <input
                    type="text"
                    placeholder="Assets/Audio/chime.wav"
                    value={selectedNode.params.clipPath ?? ''}
                    onChange={(e) => updateSelectedNodeParams({ clipPath: e.target.value })}
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                  />
                </label>
              )}
              {selectedNode.kind === 'SetUIText' && (
                <div className="space-y-1.5">
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">UI Entity Name</span>
                    <input
                      type="text"
                      value={selectedNode.params.targetName ?? 'ObjectiveHUD'}
                      onChange={(e) => updateSelectedNodeParams({ targetName: e.target.value })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Display Text</span>
                    <input
                      type="text"
                      value={selectedNode.params.text ?? 'Activated'}
                      onChange={(e) => updateSelectedNodeParams({ text: e.target.value })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'DebugLog' && (
                <label className="block space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Log Message</span>
                  <input
                    type="text"
                    value={selectedNode.params.text ?? 'VisualScript event fired'}
                    onChange={(e) => updateSelectedNodeParams({ text: e.target.value })}
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                  />
                </label>
              )}
              {(selectedNode.kind === 'VariableGet' || selectedNode.kind === 'VariableSet') && (
                <div className="space-y-1.5">
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Variable Name</span>
                    <input
                      type="text"
                      value={selectedNode.params.varName ?? 'counter'}
                      onChange={(e) => updateSelectedNodeParams({ varName: e.target.value })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                  {selectedNode.kind === 'VariableSet' && (
                    <label className="block space-y-1">
                      <span className="block text-[11px] text-[#9aa3b5]">Numeric Value</span>
                      <input
                        type="number"
                        step={0.5}
                        value={selectedNode.params.value ?? 1}
                        onChange={(e) => updateSelectedNodeParams({ value: parseFloat(e.target.value) || 0 })}
                        className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                      />
                    </label>
                  )}
                </div>
              )}
              {selectedNode.kind === 'Delay' && (
                <label className="block space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Delay (sec)</span>
                  <input
                    type="number"
                    min={0.05}
                    step={0.1}
                    value={selectedNode.params.delaySec ?? 1}
                    onChange={(e) => updateSelectedNodeParams({ delaySec: parseFloat(e.target.value) || 0.1 })}
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                  />
                </label>
              )}
              {selectedNode.kind === 'DealDamage' && (
                <div className="space-y-1.5">
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Target Entity/Tag</span>
                    <input
                      type="text"
                      value={selectedNode.params.targetName ?? 'Player'}
                      onChange={(e) => updateSelectedNodeParams({ targetName: e.target.value })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Damage Amount</span>
                    <input
                      type="number"
                      min={1}
                      value={selectedNode.params.damageAmount ?? 15}
                      onChange={(e) => updateSelectedNodeParams({ damageAmount: parseFloat(e.target.value) || 1 })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'GiveItem' && (
                <div className="space-y-1.5">
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Item Name</span>
                    <input
                      type="text"
                      value={selectedNode.params.itemName ?? 'GoldCoin'}
                      onChange={(e) => updateSelectedNodeParams({ itemName: e.target.value })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Quantity</span>
                    <input
                      type="number"
                      min={1}
                      value={selectedNode.params.value ?? 1}
                      onChange={(e) => updateSelectedNodeParams({ value: parseInt(e.target.value, 10) || 1 })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'NavMoveTo' && (
                <div className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Destination (X, Y, Z)</span>
                  <div className="grid grid-cols-3 gap-1">
                    {[0, 1, 2].map((idx) => (
                      <input
                        key={idx}
                        type="number"
                        step={1}
                        value={(selectedNode.params.vec ?? [0, 0, 0])[idx]}
                        onChange={(e) => {
                          const vec: [number, number, number] = [
                            ...(selectedNode.params.vec ?? [0, 0, 0]),
                          ] as [number, number, number];
                          vec[idx] = parseFloat(e.target.value) || 0;
                          updateSelectedNodeParams({ vec });
                        }}
                        className="w-full bg-[#09090b] border border-white/10 rounded px-1.5 py-1 text-xs font-mono text-white tabular-nums"
                      />
                    ))}
                  </div>
                </div>
              )}
              {selectedNode.kind === 'ForLoop' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Start Index</span>
                    <input
                      type="number"
                      value={selectedNode.params.startIndex ?? 0}
                      onChange={(e) => updateSelectedNodeParams({ startIndex: parseInt(e.target.value, 10) || 0 })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">End (excl.)</span>
                    <input
                      type="number"
                      value={selectedNode.params.endIndex ?? 3}
                      onChange={(e) => updateSelectedNodeParams({ endIndex: parseInt(e.target.value, 10) || 0 })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'WhileLoop' && (
                <label className="block space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Max Iterations Guard</span>
                  <input
                    type="number"
                    min={1}
                    max={256}
                    value={selectedNode.params.maxIterations ?? 16}
                    onChange={(e) => updateSelectedNodeParams({ maxIterations: parseInt(e.target.value, 10) || 16 })}
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                  />
                </label>
              )}
              {(selectedNode.kind === 'ForEach' || selectedNode.kind === 'ArrayOp') && (
                <div className="space-y-1.5">
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Array Name</span>
                    <input
                      type="text"
                      value={selectedNode.params.arrayName ?? 'Items'}
                      onChange={(e) => updateSelectedNodeParams({ arrayName: e.target.value })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                  {selectedNode.kind === 'ArrayOp' && (
                    <label className="block space-y-1">
                      <span className="block text-[11px] text-[#9aa3b5]">Operation</span>
                      <select
                        value={selectedNode.params.arrayMode ?? 'push'}
                        onChange={(e) =>
                          updateSelectedNodeParams({
                            arrayMode: e.target.value as 'create' | 'push' | 'get' | 'length',
                          })
                        }
                        className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                      >
                        <option value="create">Create / Clear</option>
                        <option value="push">Push Value</option>
                        <option value="get">Get At Index</option>
                        <option value="length">Length</option>
                      </select>
                    </label>
                  )}
                </div>
              )}
              {(selectedNode.kind === 'DictSet' || selectedNode.kind === 'DictGet') && (
                <div className="space-y-1.5">
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Dictionary Name</span>
                    <input
                      type="text"
                      value={selectedNode.params.dictName ?? 'Stats'}
                      onChange={(e) => updateSelectedNodeParams({ dictName: e.target.value })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Key</span>
                    <input
                      type="text"
                      value={selectedNode.params.dictKey ?? 'Score'}
                      onChange={(e) => updateSelectedNodeParams({ dictKey: e.target.value })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                </div>
              )}
              {(selectedNode.kind === 'EmitSignal' || selectedNode.kind === 'OnSignal') && (
                <div className="space-y-1.5">
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Signal Name</span>
                    <input
                      type="text"
                      value={selectedNode.params.signalName ?? 'Alert'}
                      onChange={(e) => updateSelectedNodeParams({ signalName: e.target.value })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                  {selectedNode.kind === 'EmitSignal' && (
                    <label className="block space-y-1">
                      <span className="block text-[11px] text-[#9aa3b5]">Default Payload</span>
                      <input
                        type="number"
                        step={0.5}
                        value={selectedNode.params.value ?? 1}
                        onChange={(e) => updateSelectedNodeParams({ value: parseFloat(e.target.value) || 0 })}
                        className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                      />
                    </label>
                  )}
                </div>
              )}
              {selectedNode.kind === 'SubGraph' && (
                <div className="space-y-1.5">
                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9aa3b5]">Sub-Graph Name</span>
                    <input
                      type="text"
                      value={selectedNode.params.subGraphName ?? 'HelperSubGraph'}
                      onChange={(e) => updateSelectedNodeParams({ subGraphName: e.target.value })}
                      className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const subDoc = createPresetVisualScript('SpinTurret');
                      updateSelectedNodeParams({
                        subGraphNodesJson: JSON.stringify(subDoc.nodes),
                        subGraphEdgesJson: JSON.stringify(subDoc.edges),
                      });
                      setStatusMsg('Embedded SpinTurret Sub-Graph into node');
                    }}
                    className="w-full px-2 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 text-[10px] text-[#cfd5e0]"
                  >
                    Embed SpinTurret Sub-Graph
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {statusMsg && (
          <div className="mt-2 px-2 py-1.5 rounded bg-white/[0.05] border border-white/10 text-[10px] text-[#cfd5e0] flex items-center gap-1.5">
            <Check className="w-3 h-3 text-[#10b981] shrink-0" aria-hidden="true" />
            <span className="truncate">{statusMsg}</span>
          </div>
        )}
      </aside>
    </div>
  );
};
