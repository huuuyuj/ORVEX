import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';

export interface CanvasPort {
  id: string;
  label: string;
  color?: string;
}

export interface CanvasNode {
  id: string;
  title: string;
  x: number;
  y: number;
  accent?: string;
  previewImageDataUrl?: string;
  inputs: CanvasPort[];
  outputs: CanvasPort[];
  lockedDelete?: boolean;
}

export interface CanvasEdge {
  id: string;
  fromNodeId: string;
  fromPort: string;
  toNodeId: string;
  toPort: string;
  color?: string;
}

interface NodeGraphCanvasProps {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  selectedNodeId: string | null;
  zoom?: number;
  highlightedNodeIds?: Set<string>;
  highlightedEdgeIds?: Set<string>;
  breakpointNodeIds?: Set<string>;
  edgeLabels?: Record<string, string>;
  onSelectNode: (id: string | null) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onDeleteNode: (id: string) => void;
  onConnectPorts: (
    fromNodeId: string,
    fromPort: string,
    toNodeId: string,
    toPort: string,
  ) => void;
  onDisconnectInput?: (toNodeId: string, toPort: string) => void;
  onDisconnectEdge?: (edgeId: string) => void;
  onDragStart?: (nodeId: string) => void;
  onDragEnd?: (nodeId: string) => void;
  onZoomChange?: (nextZoom: number) => void;
}

const NODE_WIDTH = 178;
const HEADER_HEIGHT = 27;
const BORDER_WIDTH = 1;
const PREVIEW_BLOCK_HEIGHT = 42; // pt-1.5 (6px) + h-9 (36px)
const PORTS_PAD_TOP = 6; // py-1.5
const ROW_HEIGHT = 21;
const ROW_GAP = 2; // space-y-0.5

function getPortOffset(
  node: CanvasNode,
  side: 'in' | 'out',
  portId: string,
): { x: number; y: number } {
  const list = side === 'in' ? node.inputs : node.outputs;
  const idx = Math.max(
    0,
    list.findIndex((p) => p.id === portId),
  );
  const previewOffset = node.previewImageDataUrl ? PREVIEW_BLOCK_HEIGHT : 0;
  return {
    x: side === 'in' ? node.x : node.x + NODE_WIDTH,
    y:
      node.y +
      BORDER_WIDTH +
      HEADER_HEIGHT +
      previewOffset +
      PORTS_PAD_TOP +
      idx * (ROW_HEIGHT + ROW_GAP) +
      ROW_HEIGHT * 0.5,
  };
}

export const NodeGraphCanvas: React.FC<NodeGraphCanvasProps> = ({
  nodes,
  edges,
  selectedNodeId,
  zoom = 1,
  highlightedNodeIds,
  highlightedEdgeIds,
  breakpointNodeIds,
  edgeLabels,
  onSelectNode,
  onMoveNode,
  onDeleteNode,
  onConnectPorts,
  onDisconnectInput,
  onDisconnectEdge,
  onDragStart,
  onDragEnd,
  onZoomChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panning, setPanning] = useState<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);
  const [pendingWire, setPendingWire] = useState<{
    fromNodeId: string;
    fromPort: string;
    dir: 'in' | 'out';
    color?: string;
  } | null>(null);
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const scrollLeft = containerRef.current?.scrollLeft ?? 0;
    const scrollTop = containerRef.current?.scrollTop ?? 0;
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left + scrollLeft - pan.x) / zoom,
      y: (clientY - rect.top + scrollTop - pan.y) / zoom,
    };
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const dx = (e.clientX - dragging.startClientX) / zoom;
      const dy = (e.clientY - dragging.startClientY) / zoom;
      onMoveNode(
        dragging.nodeId,
        Math.round(Math.max(12, dragging.origX + dx)),
        Math.round(Math.max(12, dragging.origY + dy)),
      );
    };
    const onUp = () => {
      const finishedNodeId = dragging.nodeId;
      setDragging(null);
      onDragEnd?.(finishedNodeId);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, onMoveNode, onDragEnd, zoom]);

  useEffect(() => {
    if (!panning) return;
    const onMove = (e: PointerEvent) => {
      setPan({
        x: Math.round(panning.origPanX + (e.clientX - panning.startClientX)),
        y: Math.round(panning.origPanY + (e.clientY - panning.startClientY)),
      });
    };
    const onUp = () => setPanning(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [panning]);

  useEffect(() => {
    if (!pendingWire) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingWire(null);
        setCursorWorld(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingWire]);

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  const canvasW = Math.max(
    960,
    ...nodes.map((n) => n.x + NODE_WIDTH + 140),
  );
  const canvasH = Math.max(
    380,
    ...nodes.map((n) => n.y + 200),
  );

  const pendingStart = (() => {
    if (!pendingWire) return null;
    const srcNode = nodeMap.get(pendingWire.fromNodeId);
    if (!srcNode) return null;
    return getPortOffset(srcNode, pendingWire.dir, pendingWire.fromPort);
  })();

  const buildBezier = (x1: number, y1: number, x2: number, y2: number) => {
    const cx = Math.max(46, Math.abs(x2 - x1) * 0.48);
    return `M ${x1} ${y1} C ${x1 + cx} ${y1}, ${x2 - cx} ${y2}, ${x2} ${y2}`;
  };

  return (
    <div
      ref={containerRef}
      className={`relative flex-1 overflow-auto bg-[#141417] select-none ${
        panning ? 'cursor-grabbing' : pendingWire ? 'cursor-crosshair' : ''
      }`}
      style={{
        backgroundImage:
          'radial-gradient(rgba(255,255,255,0.065) 1px, transparent 1px), linear-gradient(to right, rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.025) 1px, transparent 1px)',
        backgroundSize: `${18 * zoom}px ${18 * zoom}px, ${90 * zoom}px ${90 * zoom}px, ${90 * zoom}px ${90 * zoom}px`,
        backgroundPosition: `${pan.x}px ${pan.y}px`,
      }}
      onWheel={(e) => {
        if (!onZoomChange || (!e.ctrlKey && !e.metaKey)) return;
        e.preventDefault();
        const delta = e.deltaY > 0 ? -0.08 : 0.08;
        const nextZoom = Math.max(0.5, Math.min(1.6, Number((zoom + delta).toFixed(2))));
        onZoomChange(nextZoom);
      }}
      onPointerMove={(e) => {
        if (pendingWire) {
          setCursorWorld(clientToWorld(e.clientX, e.clientY));
        }
      }}
      onPointerDown={(e) => {
        if (e.button === 1 || (e.button === 0 && e.altKey)) {
          e.preventDefault();
          setPanning({
            startClientX: e.clientX,
            startClientY: e.clientY,
            origPanX: pan.x,
            origPanY: pan.y,
          });
          return;
        }
        if (e.target === e.currentTarget) {
          onSelectNode(null);
          setPendingWire(null);
          setCursorWorld(null);
        }
      }}
    >
      <div
        className="relative"
        style={{
          width: `${canvasW}px`,
          height: `${canvasH}px`,
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: 'top left',
        }}
      >
        {/* Bezier wire layer */}
        <svg
          className="absolute inset-0 pointer-events-none"
          width={canvasW}
          height={canvasH}
        >
          {edges.map((edge) => {
            const fromNode = nodeMap.get(edge.fromNodeId);
            const toNode = nodeMap.get(edge.toNodeId);
            if (!fromNode || !toNode) return null;
            const p1 = getPortOffset(fromNode, 'out', edge.fromPort);
            const p2 = getPortOffset(toNode, 'in', edge.toPort);
            const d = buildBezier(p1.x, p1.y, p2.x, p2.y);
            const isHighlighted = highlightedEdgeIds?.has(edge.id) ?? false;
            const isHovered = hoveredEdgeId === edge.id;
            const strokeColor = isHovered
              ? '#ef4444'
              : isHighlighted
              ? '#f59e0b'
              : edge.color ?? 'var(--orvex-accent,#0e76d8)';
            const isActive =
              isHovered ||
              isHighlighted ||
              selectedNodeId === edge.fromNodeId ||
              selectedNodeId === edge.toNodeId;
            const label = edgeLabels?.[edge.id];
            const midX = (p1.x + p2.x) * 0.5;
            const midY = (p1.y + p2.y) * 0.5;
            return (
              <g key={edge.id}>
                {(onDisconnectEdge || onDisconnectInput) && (
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={12}
                    className="pointer-events-auto cursor-pointer"
                    onMouseEnter={() => setHoveredEdgeId(edge.id)}
                    onMouseLeave={() => setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setHoveredEdgeId(null);
                      if (onDisconnectEdge) onDisconnectEdge(edge.id);
                      else onDisconnectInput?.(edge.toNodeId, edge.toPort);
                    }}
                  >
                    <title>Click to disconnect wire</title>
                  </path>
                )}
                <path
                  d={d}
                  fill="none"
                  stroke="rgba(0,0,0,0.45)"
                  strokeWidth={isActive ? 5 : 4}
                  strokeLinecap="round"
                  className="pointer-events-none"
                />
                <path
                  d={d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isHovered || isHighlighted ? 2.8 : isActive ? 2.4 : 1.9}
                  strokeOpacity={isActive ? 1 : 0.78}
                  strokeLinecap="round"
                  className="pointer-events-none"
                />
                <circle cx={p1.x} cy={p1.y} r={2.5} fill={strokeColor} />
                <circle cx={p2.x} cy={p2.y} r={2.5} fill={strokeColor} />
                {label && (
                  <g transform={`translate(${midX}, ${midY})`}>
                    <rect
                      x={-Math.max(18, label.length * 3.4)}
                      y={-9}
                      width={Math.max(36, label.length * 6.8)}
                      height={16}
                      rx={3}
                      fill="#18181b"
                      stroke="#f59e0b"
                      strokeOpacity={0.7}
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={2.5}
                      textAnchor="middle"
                      fill="#fef3c7"
                      fontSize={9}
                      className="font-mono"
                    >
                      {label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {pendingStart && cursorWorld && (
            <path
              d={buildBezier(pendingStart.x, pendingStart.y, cursorWorld.x, cursorWorld.y)}
              fill="none"
              stroke={pendingWire?.color ?? '#38bdf8'}
              strokeWidth={2}
              strokeDasharray="6 4"
              strokeLinecap="round"
            />
          )}
        </svg>

        {/* Nodes */}
        {nodes.map((node) => {
          const isSelected = selectedNodeId === node.id;
          const isHighlighted = highlightedNodeIds?.has(node.id) ?? false;
          const hasBreakpoint = breakpointNodeIds?.has(node.id) ?? false;
          const accent = isHighlighted ? '#f59e0b' : node.accent ?? '#0e76d8';
          const rowCount = Math.max(node.inputs.length, node.outputs.length);
          const connectedInputs = new Set(
            edges.filter((e) => e.toNodeId === node.id).map((e) => e.toPort),
          );
          const connectedOutputs = new Set(
            edges.filter((e) => e.fromNodeId === node.id).map((e) => e.fromPort),
          );

          return (
            <div
              key={node.id}
              data-testid={`graph-node-${node.id}`}
              style={{
                left: `${node.x}px`,
                top: `${node.y}px`,
                width: `${NODE_WIDTH}px`,
                minHeight: `${HEADER_HEIGHT + rowCount * ROW_HEIGHT + 12}px`,
                borderColor:
                  isHighlighted
                    ? '#f59e0b'
                    : hasBreakpoint
                    ? '#ef4444'
                    : isSelected
                    ? accent
                    : 'rgba(255,255,255,0.1)',
                boxShadow: isHighlighted
                  ? '0 0 0 1.5px rgba(245,158,11,0.6), 0 8px 24px rgba(0,0,0,0.48)'
                  : isSelected
                  ? `0 0 0 1px ${accent}55, 0 8px 24px rgba(0,0,0,0.48)`
                  : '0 4px 14px rgba(0,0,0,0.38)',
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectNode(node.id);
              }}
              className="absolute rounded-[4px] bg-[#1e1e22] border transition-[border-color,box-shadow] duration-100"
            >
              {/* Header */}
              <div
                onPointerDown={(e) => {
                  if (e.button !== 0 || e.altKey) return;
                  e.stopPropagation();
                  onSelectNode(node.id);
                  onDragStart?.(node.id);
                  setDragging({
                    nodeId: node.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: node.x,
                    origY: node.y,
                  });
                }}
                style={{
                  borderBottomColor: 'rgba(255,255,255,0.08)',
                  background: `linear-gradient(90deg, ${accent}2a 0%, #26262b 72%)`,
                }}
                className="h-[27px] px-2 rounded-t-[3px] border-b flex items-center justify-between gap-1 cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    style={{ backgroundColor: accent }}
                    className="w-2 h-2 rounded-full shrink-0"
                  />
                  <span className="text-[10.5px] font-semibold text-[#ececf0] truncate">
                    {node.title}
                  </span>
                </div>
                {!node.lockedDelete && (
                  <button
                    type="button"
                    aria-label={`Delete ${node.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteNode(node.id);
                    }}
                    className="text-[#8a8a93] hover:text-red-400 p-0.5 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Live Procedural Node Swatch */}
              {node.previewImageDataUrl && (
                <div className="px-2 pt-1.5">
                  <img
                    src={node.previewImageDataUrl}
                    alt={`${node.title} preview`}
                    draggable={false}
                    className="w-full h-9 rounded-[2px] border border-white/[0.08] object-cover bg-[#111113]"
                  />
                </div>
              )}

              {/* Ports */}
              <div className="py-1.5 space-y-0.5">
                {Array.from({ length: rowCount }).map((_, idx) => {
                  const inp = node.inputs[idx];
                  const out = node.outputs[idx];
                  const inConnected = inp ? connectedInputs.has(inp.id) : false;
                  const outConnected = out ? connectedOutputs.has(out.id) : false;
                  return (
                    <div
                      key={idx}
                      className="h-[21px] px-2 flex items-center justify-between text-[10px]"
                    >
                      {inp ? (
                        <button
                          type="button"
                          onPointerUp={(e) => {
                            if (pendingWire && pendingWire.dir === 'out' && pendingWire.fromNodeId !== node.id) {
                              e.stopPropagation();
                              onConnectPorts(
                                pendingWire.fromNodeId,
                                pendingWire.fromPort,
                                node.id,
                                inp.id,
                              );
                              setPendingWire(null);
                              setCursorWorld(null);
                            }
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (pendingWire) {
                              if (pendingWire.dir === 'out' && pendingWire.fromNodeId !== node.id) {
                                onConnectPorts(
                                  pendingWire.fromNodeId,
                                  pendingWire.fromPort,
                                  node.id,
                                  inp.id,
                                );
                              }
                              setPendingWire(null);
                              setCursorWorld(null);
                            } else if (onDisconnectInput && inConnected) {
                              onDisconnectInput(node.id, inp.id);
                            } else {
                              setPendingWire({
                                fromNodeId: node.id,
                                fromPort: inp.id,
                                dir: 'in',
                                color: inp.color ?? '#38bdf8',
                              });
                              setCursorWorld(getPortOffset(node, 'in', inp.id));
                            }
                          }}
                          title={
                            pendingWire
                              ? pendingWire.dir === 'out'
                                ? `Connect wire to ${inp.label}`
                                : 'Select an output pin (Esc to cancel)'
                              : inConnected
                              ? `Click to disconnect ${inp.label}`
                              : `Click to wire from ${inp.label}`
                          }
                          className={`-ml-3 flex items-center gap-1.5 transition-colors ${
                            pendingWire?.dir === 'out' ? 'text-[#38bdf8]' : 'text-[#a1a1aa] hover:text-white'
                          }`}
                        >
                          <span
                            style={{
                              borderColor: inp.color ?? '#0e76d8',
                              backgroundColor:
                                pendingWire?.fromNodeId === node.id && pendingWire.fromPort === inp.id
                                  ? '#38bdf8'
                                  : inConnected
                                  ? inp.color ?? '#0e76d8'
                                  : pendingWire?.dir === 'out'
                                  ? '#38bdf8'
                                  : '#141417',
                            }}
                            className={`w-2.5 h-2.5 rounded-full border-[1.5px] transition-transform ${
                              pendingWire?.dir === 'out' ? 'scale-125' : ''
                            }`}
                          />
                          <span>{inp.label}</span>
                        </button>
                      ) : (
                        <span />
                      )}

                      {out ? (
                        <button
                          type="button"
                          onPointerUp={(e) => {
                            if (pendingWire && pendingWire.dir === 'in' && pendingWire.fromNodeId !== node.id) {
                              e.stopPropagation();
                              onConnectPorts(
                                node.id,
                                out.id,
                                pendingWire.fromNodeId,
                                pendingWire.fromPort,
                              );
                              setPendingWire(null);
                              setCursorWorld(null);
                            }
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (pendingWire?.dir === 'in' && pendingWire.fromNodeId !== node.id) {
                              onConnectPorts(
                                node.id,
                                out.id,
                                pendingWire.fromNodeId,
                                pendingWire.fromPort,
                              );
                              setPendingWire(null);
                              setCursorWorld(null);
                              return;
                            }
                            setPendingWire({
                              fromNodeId: node.id,
                              fromPort: out.id,
                              dir: 'out',
                              color: out.color ?? node.accent,
                            });
                            setCursorWorld(getPortOffset(node, 'out', out.id));
                          }}
                          title={
                            pendingWire?.dir === 'in'
                              ? `Connect ${out.label} to input`
                              : `Click to wire from ${out.label} (Esc to cancel)`
                          }
                          className={`-mr-3 flex items-center gap-1.5 transition-colors ${
                            pendingWire?.dir === 'in' ? 'text-[#38bdf8]' : 'text-[#a1a1aa] hover:text-white'
                          }`}
                        >
                          <span>{out.label}</span>
                          <span
                            style={{
                              borderColor: out.color ?? node.accent ?? '#0e76d8',
                              backgroundColor:
                                pendingWire?.fromNodeId === node.id &&
                                pendingWire.fromPort === out.id
                                  ? '#38bdf8'
                                  : outConnected
                                  ? out.color ?? node.accent ?? '#0e76d8'
                                  : '#141417',
                            }}
                            className={`w-2.5 h-2.5 rounded-full border-[1.5px] transition-transform ${
                              pendingWire?.dir === 'in' ? 'scale-125' : ''
                            }`}
                          />
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {pendingWire && (
          <div className="fixed bottom-12 right-72 px-2.5 py-1 rounded-[3px] bg-[#26262b] border border-[#0e76d8]/60 text-[10px] font-mono text-[#ececf0] pointer-events-none">
            {pendingWire.dir === 'in' ? 'Select output pin · Esc to cancel' : 'Select input pin · Esc to cancel'}
          </div>
        )}
      </div>
    </div>
  );
};
