import React, { useRef, useState } from 'react';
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
  lockedDelete?: boolean;
  previewImageDataUrl?: string;
  inputs: CanvasPort[];
  outputs: CanvasPort[];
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
  zoom: number;
  highlightedNodeIds?: Set<string>;
  highlightedEdgeIds?: Set<string>;
  breakpointNodeIds?: Set<string>;
  edgeLabels?: Record<string, string>;
  onSelectNode: (id: string | null) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onDeleteNode: (id: string) => void;
  onConnectPorts: (fromNodeId: string, fromPort: string, toNodeId: string, toPort: string) => void;
  onDisconnectInput: (toNodeId: string, toPort: string) => void;
}

const NODE_WIDTH = 166;

export const NodeGraphCanvas: React.FC<NodeGraphCanvasProps> = ({
  nodes,
  edges,
  selectedNodeId,
  zoom,
  highlightedNodeIds,
  highlightedEdgeIds,
  breakpointNodeIds,
  edgeLabels,
  onSelectNode,
  onMoveNode,
  onDeleteNode,
  onConnectPorts,
  onDisconnectInput,
}) => {
  const [pendingOutput, setPendingOutput] = useState<{ nodeId: string; portId: string } | null>(
    null,
  );
  const dragRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  return (
    <div
      className="relative flex-1 overflow-auto bg-[#09090b] select-none"
      style={{
        backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.08) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return;
        const dx = (e.clientX - dragRef.current.startClientX) / zoom;
        const dy = (e.clientY - dragRef.current.startClientY) / zoom;
        onMoveNode(
          dragRef.current.nodeId,
          Math.max(8, Math.round(dragRef.current.startX + dx)),
          Math.max(8, Math.round(dragRef.current.startY + dy)),
        );
      }}
      onPointerUp={() => {
        dragRef.current = null;
      }}
      onClick={() => {
        if (pendingOutput) setPendingOutput(null);
      }}
    >
      <div
        className="relative min-w-[980px] min-h-[340px] origin-top-left"
        style={{ transform: `scale(${zoom})` }}
      >
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          {edges.map((edge) => {
            const src = nodes.find((n) => n.id === edge.fromNodeId);
            const dst = nodes.find((n) => n.id === edge.toNodeId);
            if (!src || !dst) return null;
            const outIdx = Math.max(
              0,
              src.outputs.findIndex((p) => p.id === edge.fromPort),
            );
            const inIdx = Math.max(
              0,
              dst.inputs.findIndex((p) => p.id === edge.toPort),
            );
            const x1 = src.x + NODE_WIDTH;
            const y1 = src.y + 34 + outIdx * 19;
            const x2 = dst.x;
            const y2 = dst.y + 34 + inIdx * 19;
            const cx = Math.max(42, Math.abs(x2 - x1) * 0.45);
            const isActiveEdge = highlightedEdgeIds?.has(edge.id) ?? false;
            const label = edgeLabels?.[edge.id];
            const midX = (x1 + x2) * 0.5;
            const midY = (y1 + y2) * 0.5;
            return (
              <g key={edge.id}>
                <path
                  d={`M ${x1} ${y1} C ${x1 + cx} ${y1}, ${x2 - cx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={isActiveEdge ? '#34d399' : edge.color || '#3b82f6'}
                  strokeWidth={isActiveEdge ? '3' : '2'}
                  strokeOpacity={isActiveEdge ? '0.98' : '0.82'}
                />
                {label && (
                  <g transform={`translate(${midX}, ${midY})`}>
                    <rect
                      x={-Math.max(18, label.length * 3.6 + 6)}
                      y={-8}
                      width={Math.max(36, label.length * 7.2 + 12)}
                      height={16}
                      rx={3}
                      fill="#09090b"
                      fillOpacity="0.92"
                      stroke={isActiveEdge ? '#34d399' : '#3b82f6'}
                      strokeWidth="1"
                    />
                    <text
                      x={0}
                      y={3}
                      textAnchor="middle"
                      fontSize="9"
                      fontFamily="monospace"
                      fill={isActiveEdge ? '#6ee7b7' : '#e2e8f0'}
                    >
                      {label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>

        {nodes.map((node) => {
          const selected = node.id === selectedNodeId;
          const isExecuting = highlightedNodeIds?.has(node.id) ?? false;
          const hasBreakpoint = breakpointNodeIds?.has(node.id) ?? false;
          return (
            <div
              key={node.id}
              style={{ left: node.x, top: node.y, width: NODE_WIDTH }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectNode(node.id);
              }}
              className={`absolute rounded border shadow-lg bg-[#151a24] transition-shadow ${
                hasBreakpoint
                  ? 'border-rose-500 ring-2 ring-rose-500/45 shadow-rose-500/20'
                  : selected
                    ? 'border-[#3b82f6]'
                    : isExecuting
                      ? 'border-emerald-400 ring-2 ring-emerald-400/50 shadow-emerald-500/25'
                      : 'border-white/15'
              }`}
            >
              {hasBreakpoint && (
                <span
                  title="Execution Breakpoint Active"
                  className="absolute -top-1.5 -left-1.5 w-3 h-3 rounded-full bg-rose-500 border border-white shadow"
                />
              )}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelectNode(node.id);
                  dragRef.current = {
                    nodeId: node.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startX: node.x,
                    startY: node.y,
                  };
                }}
                className="px-2 py-1 border-b border-white/[0.08] bg-[#1b2230] flex items-center justify-between cursor-grab active:cursor-grabbing"
              >
                <span className="text-[10px] font-semibold text-white truncate flex items-center gap-1.5">
                  <span
                    className="w-1.5 h-1.5 rounded-[1px] shrink-0"
                    style={{ backgroundColor: node.accent || '#3b82f6' }}
                  />
                  {node.previewImageDataUrl && (
                    <img
                      src={node.previewImageDataUrl}
                      alt=""
                      className="w-4 h-4 rounded-[2px] border border-white/20 shrink-0"
                    />
                  )}
                  <span className="truncate">{node.title}</span>
                </span>
                {!node.lockedDelete && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteNode(node.id);
                    }}
                    className="text-[#8b93a5] hover:text-red-400"
                    title="Delete node"
                  >
                    <Trash2 className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="p-1.5 space-y-1 text-[10px]">
                {node.inputs.map((inp) => {
                  const connected = edges.some(
                    (e) => e.toNodeId === node.id && e.toPort === inp.id,
                  );
                  return (
                    <button
                      key={inp.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (pendingOutput) {
                          if (pendingOutput.nodeId !== node.id) {
                            onConnectPorts(
                              pendingOutput.nodeId,
                              pendingOutput.portId,
                              node.id,
                              inp.id,
                            );
                          }
                          setPendingOutput(null);
                        } else {
                          onDisconnectInput(node.id, inp.id);
                        }
                      }}
                      className="w-full flex items-center gap-1.5 text-left text-[#9aa3b5] hover:text-white"
                      title={
                        pendingOutput
                          ? `Connect output to ${inp.label}`
                          : 'Click output pin first to connect, or click to disconnect'
                      }
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-sm border ${
                          connected
                            ? 'bg-[#58c4dc] border-[#58c4dc]'
                            : 'bg-[#09090b] border-white/30'
                        }`}
                      />
                      <span>{inp.label}</span>
                    </button>
                  );
                })}

                {node.outputs.map((outp) => {
                  const isPending =
                    pendingOutput?.nodeId === node.id && pendingOutput?.portId === outp.id;
                  return (
                    <button
                      key={outp.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPendingOutput({ nodeId: node.id, portId: outp.id });
                      }}
                      className="w-full flex items-center justify-end gap-1.5 text-right text-[#cfd5e0] hover:text-white"
                      title="Click to start connection wire"
                    >
                      <span>{outp.label}</span>
                      <span
                        className={`w-2.5 h-2.5 rounded-sm border ${
                          isPending
                            ? 'bg-[#3b82f6] border-white'
                            : 'bg-[#3b82f6]/70 border-[#3b82f6]'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
