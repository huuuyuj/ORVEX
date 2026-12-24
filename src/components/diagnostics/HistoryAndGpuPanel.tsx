import React, { useEffect, useState } from 'react';
import { History, RefreshCw, Trash2 } from 'lucide-react';
import type { GpuMemorySnapshot } from '../../renderer/features/wave1ViewportTools';

export interface UndoTimelineData {
  undoItems: Array<{ index: number; label: string; kind: 'command' | 'snapshot'; timestampMs: number }>;
  redoItems: Array<{ index: number; label: string; kind: 'command' | 'snapshot'; timestampMs: number }>;
}

interface UndoHistoryPanelProps {
  timeline?: UndoTimelineData;
  readOnly: boolean;
  onJumpToUndoCount?: (targetUndoCount: number) => void;
}

function formatClock(ms: number): string {
  if (!ms) return '--:--:--';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const UndoHistoryPanel: React.FC<UndoHistoryPanelProps> = ({
  timeline,
  readOnly,
  onJumpToUndoCount,
}) => {
  const undoItems = timeline?.undoItems ?? [];
  const redoItems = timeline?.redoItems ?? [];
  const currentCount = undoItems.length;

  return (
    <div
      data-testid="undo-history-panel"
      className="h-full flex flex-col gap-2 text-xs overflow-hidden"
    >
      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-sm bg-[#18181b] border border-white/[0.08]">
        <div className="flex items-center gap-2">
          <History className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
          <span className="font-medium text-zinc-100">Edit History</span>
          <span className="text-[11px] font-mono tabular-nums text-zinc-400">
            {undoItems.length} undo · {redoItems.length} redo
          </span>
        </div>
        <button
          type="button"
          disabled={readOnly || currentCount === 0}
          onClick={() => onJumpToUndoCount?.(0)}
          className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-zinc-200 disabled:opacity-40 whitespace-nowrap"
        >
          Jump to Initial
        </button>
      </div>

      <div className="flex-1 overflow-y-auto rounded-sm bg-[#09090b] border border-white/[0.08] divide-y divide-white/[0.05]">
        <button
          type="button"
          disabled={readOnly || currentCount === 0}
          onClick={() => onJumpToUndoCount?.(0)}
          className={`w-full flex items-center justify-between px-3 py-1.5 text-left text-[11px] transition-colors ${
            currentCount === 0
              ? 'bg-[#3b82f6]/15 text-white font-medium'
              : 'text-zinc-400 hover:bg-zinc-900'
          }`}
        >
          <span className="font-mono tabular-nums">#0 · Initial State</span>
          <span className="font-mono text-[10px] text-zinc-500">
            {currentCount === 0 ? 'Current' : 'Restore'}
          </span>
        </button>

        {undoItems.map((item, idx) => {
          const stepNum = idx + 1;
          const isCurrent = stepNum === currentCount;
          return (
            <button
              key={`u-${idx}-${item.timestampMs}`}
              type="button"
              disabled={readOnly || isCurrent}
              onClick={() => onJumpToUndoCount?.(stepNum)}
              className={`w-full flex items-center justify-between gap-3 px-3 py-1.5 text-left text-[11px] transition-colors ${
                isCurrent
                  ? 'bg-[#3b82f6]/20 text-white font-medium'
                  : 'text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              <span className="truncate">
                <span className="font-mono tabular-nums text-zinc-500 mr-2">#{stepNum}</span>
                {item.label}
              </span>
              <span className="font-mono tabular-nums text-[10px] text-zinc-400 shrink-0">
                {isCurrent ? 'Current' : formatClock(item.timestampMs)}
              </span>
            </button>
          );
        })}

        {redoItems.map((item, idx) => {
          const stepNum = currentCount + idx + 1;
          return (
            <button
              key={`r-${idx}-${item.timestampMs}`}
              type="button"
              disabled={readOnly}
              onClick={() => onJumpToUndoCount?.(stepNum)}
              className="w-full flex items-center justify-between gap-3 px-3 py-1.5 text-left text-[11px] text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900 transition-colors"
            >
              <span className="truncate">
                <span className="font-mono tabular-nums mr-2">#{stepNum}</span>
                {item.label}
              </span>
              <span className="font-mono tabular-nums text-[10px] shrink-0">
                Redo · {formatClock(item.timestampMs)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface GpuMemoryPanelProps {
  requestSnapshot?: () => GpuMemorySnapshot | null;
  onPurgeCache?: () => number;
  animLodEnabled: boolean;
  onToggleAnimLod: (enabled: boolean) => void;
}

export const GpuMemoryPanel: React.FC<GpuMemoryPanelProps> = ({
  requestSnapshot,
  onPurgeCache,
  animLodEnabled,
  onToggleAnimLod,
}) => {
  const [snapshot, setSnapshot] = useState<GpuMemorySnapshot | null>(() => requestSnapshot?.() ?? null);
  const [purgeNote, setPurgeNote] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => {
      const next = requestSnapshot?.() ?? null;
      if (next) setSnapshot(next);
    };
    refresh();
    const timer = window.setInterval(refresh, 750);
    return () => window.clearInterval(timer);
  }, [requestSnapshot]);

  const handlePurge = () => {
    const freed = onPurgeCache?.() ?? 0;
    const next = requestSnapshot?.() ?? null;
    if (next) setSnapshot(next);
    setPurgeNote(freed > 0 ? `Freed ${freed} unused cached resource(s).` : 'No unused diagnostic resources to purge.');
    window.setTimeout(() => setPurgeNote(null), 3000);
  };

  const metrics: Array<{ label: string; value: number | string; sub?: string }> = [
    { label: 'Geometries', value: snapshot?.geometries ?? 0 },
    { label: 'Textures', value: snapshot?.textures ?? 0 },
    { label: 'Shader Programs', value: snapshot?.programs ?? 0 },
    { label: 'Draw Calls', value: snapshot?.drawCalls ?? 0 },
    { label: 'Triangles', value: (snapshot?.triangles ?? 0).toLocaleString() },
    {
      label: 'Lines / Points',
      value: `${(snapshot?.lines ?? 0).toLocaleString()} / ${(snapshot?.points ?? 0).toLocaleString()}`,
    },
  ];

  return (
    <div
      data-testid="gpu-memory-panel"
      className="h-full flex flex-col gap-2.5 text-xs overflow-y-auto"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-sm bg-[#18181b] border border-white/[0.08]">
        <div className="flex items-center gap-2">
          <span className="font-medium text-zinc-100">GPU Memory &amp; Anim-LOD</span>
          {purgeNote && <span className="text-[11px] text-emerald-300">{purgeNote}</span>}
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 whitespace-nowrap">
            <input
              type="checkbox"
              checked={animLodEnabled}
              onChange={(e) => onToggleAnimLod(e.target.checked)}
            />
            <span>Anim-LOD Culling</span>
          </label>
          <button
            type="button"
            onClick={() => {
              const next = requestSnapshot?.() ?? null;
              if (next) setSnapshot(next);
            }}
            className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-zinc-200 whitespace-nowrap"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            data-testid="purge-gpu-cache-btn"
            onClick={handlePurge}
            className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-red-950/60 border border-white/[0.08] text-[10px] text-zinc-200 hover:text-red-200 whitespace-nowrap"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>Purge Unused Cache</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] flex flex-col gap-1"
          >
            <span className="text-[10px] text-zinc-400">{m.label}</span>
            <span className="text-base font-mono tabular-nums font-semibold text-zinc-100">
              {m.value}
            </span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-4 px-3 py-2 rounded-sm bg-[#09090b] border border-white/[0.08] text-[11px] font-mono tabular-nums text-zinc-300">
        <span className="text-zinc-400 font-sans font-medium">Skeletal Anim-LOD</span>
        <span>Total: {snapshot?.animLod.total ?? 0}</span>
        <span className="text-emerald-300">Active: {snapshot?.animLod.active ?? 0}</span>
        <span className="text-amber-300">Throttled: {snapshot?.animLod.throttled ?? 0}</span>
        <span className="text-zinc-400">Culled: {snapshot?.animLod.culled ?? 0}</span>
        <span className="text-zinc-500 font-sans text-[10px] ml-auto">
          {animLodEnabled
            ? 'Off-screen skipped · >25m @ 30 Hz · >60m @ 15 Hz'
            : 'Disabled (all mixers updated every frame)'}
        </span>
      </div>
    </div>
  );
};
