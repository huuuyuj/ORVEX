import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, Maximize2 } from 'lucide-react';
import {
  KEYFRAME_CHANNELS,
  KeyframeChannelKey,
  KeyframeTangentMode,
  buildTangentForMode,
  getChannelValue,
  resolveChannelTangent,
  sampleChannelAtTime,
  setChannelValue,
  snapTimeToFrame,
} from '../../engine/animation/animationStudioWave1';
import type { AnimationCurveMode, EntityKeyframe } from '../../engine/core/types';

interface AnimationGraphEditorProps {
  keyframes: EntityKeyframe[];
  duration: number;
  fps: number;
  scrubTime: number;
  loopIn: number;
  loopOut: number;
  curveMode: AnimationCurveMode;
  readOnly: boolean;
  onChangeScrubTime: (timeSec: number) => void;
  onPreviewKeyframes: (next: EntityKeyframe[]) => void;
  onCommitKeyframes: (next: EntityKeyframe[]) => void;
  onInsertKeyframe: () => void;
}

type DragTarget =
  | { kind: 'key'; keyTime: number; channel: KeyframeChannelKey }
  | { kind: 'handle'; keyTime: number; channel: KeyframeChannelKey; side: 'in' | 'out' }
  | { kind: 'scrub' };

const TANGENT_MODES: readonly KeyframeTangentMode[] = ['Auto', 'Flat', 'Linear', 'Free', 'Step'];

const PAD_LEFT = 40;
const PAD_RIGHT = 14;
const PAD_TOP = 14;
const PAD_BOTTOM = 20;

export const AnimationGraphEditor: React.FC<AnimationGraphEditorProps> = ({
  keyframes,
  duration,
  fps,
  scrubTime,
  loopIn,
  loopOut,
  curveMode,
  readOnly,
  onChangeScrubTime,
  onPreviewKeyframes,
  onCommitKeyframes,
  onInsertKeyframe,
}) => {
  const [visibleChannels, setVisibleChannels] = useState<Set<KeyframeChannelKey>>(
    () => new Set<KeyframeChannelKey>(['posX', 'posY', 'posZ']),
  );
  const [selected, setSelected] = useState<{ time: number; channel: KeyframeChannelKey } | null>(
    null,
  );
  const [snapToFrames, setSnapToFrames] = useState(true);
  const [draftKeys, setDraftKeys] = useState<EntityKeyframe[] | null>(null);
  const [svgSize, setSvgSize] = useState<{ w: number; h: number }>({ w: 640, h: 170 });
  const [manualRange, setManualRange] = useState<{ min: number; max: number } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragTarget | null>(null);
  const draftKeysRef = useRef<EntityKeyframe[] | null>(null);
  draftKeysRef.current = draftKeys;

  const sorted = useMemo(() => {
    const src = draftKeys ?? keyframes;
    return [...src].sort((a, b) => a.time - b.time);
  }, [draftKeys, keyframes]);

  const sortedRef = useRef(sorted);
  sortedRef.current = sorted;

  const selectedIndex = useMemo(() => {
    if (!selected) return -1;
    let bestIdx = -1;
    let bestDiff = 0.015;
    for (let i = 0; i < sorted.length; i++) {
      const diff = Math.abs(sorted[i].time - selected.time);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestIdx;
  }, [selected, sorted]);

  useEffect(() => {
    if (readOnly && dragRef.current) {
      dragRef.current = null;
      draftKeysRef.current = null;
      setDraftKeys(null);
    }
  }, [readOnly]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(240, Math.floor(entry.contentRect.width));
        const h = Math.max(130, Math.floor(entry.contentRect.height));
        setSvgSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activeChannels = useMemo(
    () => KEYFRAME_CHANNELS.filter((c) => visibleChannels.has(c.key)),
    [visibleChannels],
  );

  const yBounds = useMemo(() => {
    if (manualRange) return manualRange;
    if (sorted.length === 0 || activeChannels.length === 0) return { min: -2, max: 4 };
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < sorted.length; i++) {
      const kf = sorted[i];
      for (const ch of activeChannels) {
        const v = getChannelValue(kf, ch.key);
        if (v < min) min = v;
        if (v > max) max = v;
        const tan = resolveChannelTangent(sorted, i, ch.key, curveMode);
        min = Math.min(min, v + tan.in.dv * 0.65, v + tan.out.dv * 0.65);
        max = Math.max(max, v + tan.in.dv * 0.65, v + tan.out.dv * 0.65);
      }
    }
    const span = Math.max(1, max - min);
    const margin = span * 0.18;
    return { min: min - margin, max: max + margin };
  }, [sorted, activeChannels, curveMode, manualRange]);

  const yBoundsRef = useRef(yBounds);
  yBoundsRef.current = yBounds;

  const plotW = Math.max(60, svgSize.w - PAD_LEFT - PAD_RIGHT);
  const plotH = Math.max(60, svgSize.h - PAD_TOP - PAD_BOTTOM);

  const timeToX = (t: number) => PAD_LEFT + (Math.max(0, Math.min(duration, t)) / duration) * plotW;
  const valToY = (v: number) => {
    const span = Math.max(1e-4, yBounds.max - yBounds.min);
    return PAD_TOP + (1 - (v - yBounds.min) / span) * plotH;
  };

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const drag = dragRef.current;
      const el = containerRef.current;
      if (!drag || !el) return;
      const rect = el.getBoundingClientRect();
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      const curPlotW = Math.max(60, rect.width - PAD_LEFT - PAD_RIGHT);
      const curPlotH = Math.max(60, rect.height - PAD_TOP - PAD_BOTTOM);
      const rawTime = Math.max(0, Math.min(duration, ((px - PAD_LEFT) / curPlotW) * duration));
      const { min, max } = yBoundsRef.current;
      const rawVal = min + (1 - (py - PAD_TOP) / curPlotH) * (max - min);

      if (drag.kind === 'scrub') {
        onChangeScrubTime(snapToFrames ? snapTimeToFrame(rawTime, fps, duration) : Number(rawTime.toFixed(3)));
        return;
      }

      if (readOnly) return;
      const list = [...sortedRef.current];
      let targetIdx = -1;
      let bestDiff = 0.015;
      for (let i = 0; i < list.length; i++) {
        const d = Math.abs(list[i].time - drag.keyTime);
        if (d < bestDiff) {
          bestDiff = d;
          targetIdx = i;
        }
      }
      if (targetIdx < 0) return;
      const kf = list[targetIdx];

      if (drag.kind === 'key') {
        const nextTime = snapToFrames ? snapTimeToFrame(rawTime, fps, duration) : Number(rawTime.toFixed(3));
        const minT = targetIdx > 0 ? list[targetIdx - 1].time + 0.01 : 0;
        const maxT = targetIdx < list.length - 1 ? list[targetIdx + 1].time - 0.01 : duration;
        const clampedTime = Number(Math.max(minT, Math.min(maxT, nextTime)).toFixed(4));
        const updatedKf = setChannelValue(
          { ...kf, time: clampedTime },
          drag.channel,
          Number(rawVal.toFixed(3)),
        );
        list[targetIdx] = updatedKf;
        drag.keyTime = clampedTime;
        setSelected({ time: clampedTime, channel: drag.channel });
        setDraftKeys(list);
        onPreviewKeyframes(list);
        return;
      }

      if (drag.kind === 'handle') {
        const curTan = resolveChannelTangent(list, targetIdx, drag.channel, curveMode);
        const val = getChannelValue(kf, drag.channel);
        const prev = targetIdx > 0 ? list[targetIdx - 1] : null;
        const next = targetIdx < list.length - 1 ? list[targetIdx + 1] : null;
        const updatedTan = {
          in: { ...curTan.in },
          out: { ...curTan.out },
          mode: 'Free' as KeyframeTangentMode,
        };
        if (drag.side === 'in') {
          const maxSpan = prev ? Math.max(0.01, (kf.time - prev.time) * 0.95) : 1.0;
          updatedTan.in.dt = Math.max(-maxSpan, Math.min(-0.008, rawTime - kf.time));
          updatedTan.in.dv = Number((rawVal - val).toFixed(3));
        } else {
          const maxSpan = next ? Math.max(0.01, (next.time - kf.time) * 0.95) : 1.0;
          updatedTan.out.dt = Math.min(maxSpan, Math.max(0.008, rawTime - kf.time));
          updatedTan.out.dv = Number((rawVal - val).toFixed(3));
        }
        list[targetIdx] = {
          ...kf,
          curveMode: 'Bezier',
          tangents: {
            ...(kf.tangents ?? {}),
            [drag.channel]: updatedTan,
          },
        };
        setDraftKeys(list);
        onPreviewKeyframes(list);
      }
    };

    const onUp = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (drag && drag.kind !== 'scrub' && draftKeysRef.current) {
        const committed = [...draftKeysRef.current].sort((a, b) => a.time - b.time);
        setDraftKeys(null);
        onCommitKeyframes(committed);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [duration, fps, snapToFrames, readOnly, curveMode, onChangeScrubTime, onPreviewKeyframes, onCommitKeyframes]);

  const toggleChannel = (key: KeyframeChannelKey) => {
    setVisibleChannels((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectGroup = (group: 'Position' | 'Rotation' | 'Scale') => {
    setManualRange(null);
    setVisibleChannels(
      new Set(KEYFRAME_CHANNELS.filter((c) => c.group === group).map((c) => c.key)),
    );
    setSelected(null);
  };

  const applyTangentMode = (mode: KeyframeTangentMode) => {
    if (!selected || selectedIndex < 0 || readOnly) return;
    const kf = sorted[selectedIndex];
    if (!kf) return;
    const tan = buildTangentForMode(sorted, selectedIndex, selected.channel, mode);
    const nextCurveMode: AnimationCurveMode =
      mode === 'Step' ? 'Step' : mode === 'Auto' ? 'Smooth' : mode === 'Linear' ? 'Linear' : 'Bezier';
    const next = sorted.map((item, idx) =>
      idx === selectedIndex
        ? {
            ...item,
            curveMode: nextCurveMode,
            tangents: { ...(item.tangents ?? {}), [selected.channel]: tan },
          }
        : item,
    );
    onCommitKeyframes(next);
  };

  const selectedTangentMode = useMemo(() => {
    if (!selected || selectedIndex < 0 || !sorted[selectedIndex]) return null;
    return resolveChannelTangent(sorted, selectedIndex, selected.channel, curveMode).mode ?? 'Auto';
  }, [selected, selectedIndex, sorted, curveMode]);

  const yTicks = useMemo(() => {
    const count = 4;
    const ticks: number[] = [];
    for (let i = 0; i <= count; i++) {
      ticks.push(yBounds.min + ((yBounds.max - yBounds.min) * i) / count);
    }
    return ticks;
  }, [yBounds]);

  const timeTicks = useMemo(() => {
    const step = duration <= 2 ? 0.25 : duration <= 5 ? 0.5 : 1;
    const ticks: number[] = [];
    for (let t = 0; t <= duration + 1e-4; t += step) ticks.push(Number(t.toFixed(2)));
    return ticks;
  }, [duration]);

  const curvePaths = useMemo(() => {
    if (sorted.length < 2) return [];
    const samples = Math.min(240, Math.max(96, Math.round(plotW / 2.5)));
    const span = Math.max(1e-4, yBounds.max - yBounds.min);
    const baselineY = Math.min(PAD_TOP + plotH, Math.max(PAD_TOP, PAD_TOP + (1 - (0 - yBounds.min) / span) * plotH));
    return activeChannels.map((ch) => {
      let d = '';
      let firstX = PAD_LEFT;
      let lastX = PAD_LEFT;
      for (let i = 0; i <= samples; i++) {
        const t = (duration * i) / samples;
        const v = sampleChannelAtTime(sorted, ch.key, t, curveMode);
        const x = PAD_LEFT + (t / duration) * plotW;
        const y = PAD_TOP + (1 - (v - yBounds.min) / span) * plotH;
        if (i === 0) {
          firstX = x;
          d = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
        } else {
          lastX = x;
          d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
      }
      const areaD = `${d} L ${lastX.toFixed(1)} ${baselineY.toFixed(1)} L ${firstX.toFixed(1)} ${baselineY.toFixed(1)} Z`;
      const playheadVal = sampleChannelAtTime(sorted, ch.key, scrubTime, curveMode);
      return { ch, d, areaD, playheadVal };
    });
  }, [sorted, activeChannels, duration, plotW, plotH, yBounds, curveMode, scrubTime]);

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.shiftKey) return;
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.14 : 0.88;
    const { min, max } = yBoundsRef.current;
    const center = (min + max) * 0.5;
    const halfSpan = Math.max(0.25, Math.min(500, ((max - min) * 0.5) * factor));
    setManualRange({ min: center - halfSpan, max: center + halfSpan });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected && selectedIndex >= 0 && !readOnly && sorted.length > 0) {
      e.preventDefault();
      const next = sorted.filter((_, idx) => idx !== selectedIndex);
      setSelected(null);
      onCommitKeyframes(next);
    }
  };

  return (
    <div
      data-testid="animation-graph-editor"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="flex flex-1 min-h-[176px] gap-2 rounded-[3px] bg-[#161619] border border-white/[0.08] p-2 focus:outline-none focus:border-[#0e76d8]/50"
    >
      {/* Channel Sidebar */}
      <div className="w-36 shrink-0 flex flex-col gap-1.5 border-r border-white/[0.08] pr-2 text-[10px]">
        <div className="flex items-center gap-0.5">
          {(['Position', 'Rotation', 'Scale'] as const).map((grp) => (
              <button
                key={grp}
                type="button"
                onClick={() => selectGroup(grp)}
                className="flex-1 py-0.5 rounded-[2px] bg-[#28282e] hover:bg-[#323239] border border-white/[0.08] text-[#d4d4d8] text-[9px] font-medium whitespace-nowrap transition-colors"
              >
                {grp.slice(0, 3)}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto space-y-0.5">
            {KEYFRAME_CHANNELS.map((ch) => {
              const active = visibleChannels.has(ch.key);
              const liveVal = active && sorted.length > 0 ? sampleChannelAtTime(sorted, ch.key, scrubTime, curveMode) : null;
              return (
                <button
                  key={ch.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleChannel(ch.key)}
                  className={`w-full flex items-center justify-between px-1.5 py-0.5 rounded-[2px] text-left transition-colors ${
                    active ? 'bg-[#26262b] text-[#ececf0]' : 'text-[#71717a] hover:text-[#d4d4d8]'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-[1px] shrink-0"
                      style={{ backgroundColor: active ? ch.color : '#3f3f46' }}
                    />
                    <span>{ch.label}</span>
                  </span>
                  <span className="font-mono tabular-nums text-[9px] text-[#8a8a93]">
                    {liveVal !== null ? liveVal.toFixed(1) : ch.unit}
                  </span>
                </button>
              );
            })}
          </div>
          <label className="flex items-center gap-1.5 text-[10px] text-[#8a8a93] pt-1 border-t border-white/[0.06]">
            <input
              type="checkbox"
              checked={snapToFrames}
              onChange={(e) => setSnapToFrames(e.target.checked)}
              className="accent-[#0e76d8]"
            />
            <span>Snap {fps} FPS</span>
          </label>
        </div>

        {/* Main Interactive Curve Canvas */}
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-1">
              <span className="text-[#8a8a93] mr-1">Tangent</span>
              {TANGENT_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={!selected || readOnly}
                  onClick={() => applyTangentMode(mode)}
                  className={`px-1.5 py-0.5 rounded-[2px] border text-[10px] whitespace-nowrap disabled:opacity-35 transition-colors ${
                    selectedTangentMode === mode
                      ? 'bg-[var(--orvex-accent,#0e76d8)] border-[var(--orvex-accent,#0e76d8)] text-white'
                      : 'bg-[#26262b] border-white/[0.08] text-[#d4d4d8] hover:bg-[#323239]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              {selected && selectedIndex >= 0 && sorted[selectedIndex] && (
                <span className="font-mono tabular-nums text-[#ececf0]">
                  {selected.channel} · {sorted[selectedIndex].time.toFixed(2)}s ·{' '}
                  {getChannelValue(sorted[selectedIndex], selected.channel).toFixed(2)}
                </span>
              )}
              <button
                type="button"
                onClick={() => setManualRange(null)}
                title="Frame all curves"
                className="flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[#26262b] hover:bg-[#323239] border border-white/[0.08] text-[#d4d4d8] transition-colors"
              >
                <Maximize2 className="w-2.5 h-2.5" aria-hidden="true" />
                <span>Fit</span>
              </button>
            </div>
          </div>

          <div
            ref={containerRef}
            onWheel={handleWheelZoom}
            className="relative flex-1 min-h-[132px] rounded-[3px] bg-[#141417] border border-white/[0.08] select-none overflow-hidden"
          >
            {sorted.length === 0 ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[#8a8a93]">
                <span>No keyframes yet on this entity.</span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={onInsertKeyframe}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 text-white font-medium disabled:opacity-40"
                >
                  <KeyRound className="w-3 h-3" aria-hidden="true" />
                  <span>Insert First Keyframe</span>
                </button>
              </div>
            ) : (
              <svg
                width={svgSize.w}
                height={svgSize.h}
              className="block w-full h-full cursor-crosshair"
              onPointerDown={(e) => {
                if ((e.target as Element).getAttribute('data-graph-node')) return;
                setSelected(null);
                dragRef.current = { kind: 'scrub' };
                const rect = e.currentTarget.getBoundingClientRect();
                const rawT = Math.max(
                  0,
                  Math.min(duration, ((e.clientX - rect.left - PAD_LEFT) / plotW) * duration),
                );
                onChangeScrubTime(snapToFrames ? snapTimeToFrame(rawT, fps, duration) : Number(rawT.toFixed(3)));
              }}
            >
              {/* Work Area [loopIn, loopOut] */}
              <rect
                x={timeToX(loopIn)}
                y={PAD_TOP}
                width={Math.max(1, timeToX(loopOut) - timeToX(loopIn))}
                height={plotH}
                fill="rgba(59, 130, 246, 0.08)"
              />

              {/* Horizontal Grid & Labels */}
              {yTicks.map((val, idx) => {
                const y = valToY(val);
                return (
                  <g key={`y-${idx}`}>
                    <line
                      x1={PAD_LEFT}
                      y1={y}
                      x2={PAD_LEFT + plotW}
                      y2={y}
                      stroke="rgba(255,255,255,0.06)"
                      strokeWidth={1}
                    />
                    <text
                      x={PAD_LEFT - 6}
                      y={y + 3}
                      textAnchor="end"
                      fill="#71717a"
                      fontSize={9}
                      className="font-mono"
                    >
                      {val.toFixed(1)}
                    </text>
                  </g>
                );
              })}

              {/* Zero Baseline */}
              {yBounds.min < 0 && yBounds.max > 0 && (
                <line
                  x1={PAD_LEFT}
                  y1={valToY(0)}
                  x2={PAD_LEFT + plotW}
                  y2={valToY(0)}
                  stroke="rgba(255,255,255,0.18)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              )}

              {/* Vertical Time Ticks */}
              {timeTicks.map((t) => {
                const x = timeToX(t);
                return (
                  <g key={`t-${t}`}>
                    <line
                      x1={x}
                      y1={PAD_TOP}
                      x2={x}
                      y2={PAD_TOP + plotH}
                      stroke="rgba(255,255,255,0.05)"
                      strokeWidth={1}
                    />
                    <text
                      x={x}
                      y={svgSize.h - 6}
                      textAnchor="middle"
                      fill="#71717a"
                      fontSize={9}
                      className="font-mono"
                    >
                      {t.toFixed(1)}s
                    </text>
                  </g>
                );
              })}

              {/* F-Curve Area Fills & Paths */}
              {curvePaths.map(({ ch, d, areaD }) => {
                const isFocus = selected?.channel === ch.key;
                return (
                  <g key={ch.key}>
                    {(isFocus || (!selected && activeChannels[0]?.key === ch.key)) && (
                      <path
                        d={areaD}
                        fill={ch.color}
                        fillOpacity={0.08}
                        stroke="none"
                      />
                    )}
                    <path
                      d={d}
                      fill="none"
                      stroke={ch.color}
                      strokeWidth={isFocus ? 2.4 : 1.6}
                      strokeOpacity={selected && !isFocus ? 0.38 : 0.96}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                );
              })}

              {/* Selected Keyframe Bezier Tangent Handles */}
              {selected && selectedIndex >= 0 && sorted[selectedIndex] && (() => {
                const kf = sorted[selectedIndex];
                const val = getChannelValue(kf, selected.channel);
                const tan = resolveChannelTangent(sorted, selectedIndex, selected.channel, curveMode);
                const kx = timeToX(kf.time);
                const ky = valToY(val);
                const inX = timeToX(kf.time + tan.in.dt);
                const inY = valToY(val + tan.in.dv);
                const outX = timeToX(kf.time + tan.out.dt);
                const outY = valToY(val + tan.out.dv);
                return (
                  <g>
                    {selectedIndex > 0 && (
                      <>
                        <line
                          x1={kx}
                          y1={ky}
                          x2={inX}
                          y2={inY}
                          stroke="#fbbf24"
                          strokeWidth={1}
                          strokeDasharray="2 2"
                        />
                        <circle
                          data-graph-node="handle-in"
                          cx={inX}
                          cy={inY}
                          r={4.5}
                          fill="#18181b"
                          stroke="#fbbf24"
                          strokeWidth={1.6}
                          className="cursor-grab"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            if (readOnly) return;
                            dragRef.current = {
                              kind: 'handle',
                              keyTime: kf.time,
                              channel: selected.channel,
                              side: 'in',
                            };
                          }}
                        />
                      </>
                    )}
                    {selectedIndex < sorted.length - 1 && (
                      <>
                        <line
                          x1={kx}
                          y1={ky}
                          x2={outX}
                          y2={outY}
                          stroke="#fbbf24"
                          strokeWidth={1}
                          strokeDasharray="2 2"
                        />
                        <circle
                          data-graph-node="handle-out"
                          cx={outX}
                          cy={outY}
                          r={4.5}
                          fill="#18181b"
                          stroke="#fbbf24"
                          strokeWidth={1.6}
                          className="cursor-grab"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            if (readOnly) return;
                            dragRef.current = {
                              kind: 'handle',
                              keyTime: kf.time,
                              channel: selected.channel,
                              side: 'out',
                            };
                          }}
                        />
                      </>
                    )}
                  </g>
                );
              })()}

              {/* Keyframe Diamond Nodes */}
              {activeChannels.map((ch) =>
                sorted.map((kf, idx) => {
                  const cx = timeToX(kf.time);
                  const cy = valToY(getChannelValue(kf, ch.key));
                  const isSel = selectedIndex === idx && selected?.channel === ch.key;
                  return (
                    <rect
                      key={`${ch.key}-${kf.time.toFixed(4)}`}
                      data-graph-node="key"
                      x={cx - 4}
                      y={cy - 4}
                      width={8}
                      height={8}
                      transform={`rotate(45 ${cx} ${cy})`}
                      fill={isSel ? '#fbbf24' : ch.color}
                      stroke="#ffffff"
                      strokeWidth={isSel ? 1.6 : 0.9}
                      className="cursor-move"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelected({ time: kf.time, channel: ch.key });
                        onChangeScrubTime(kf.time);
                        if (!readOnly) {
                          dragRef.current = { kind: 'key', keyTime: kf.time, channel: ch.key };
                        }
                      }}
                    />
                  );
                }),
              )}

              {/* Playhead & Live Curve Value Dots */}
              <line
                x1={timeToX(scrubTime)}
                y1={0}
                x2={timeToX(scrubTime)}
                y2={svgSize.h}
                stroke="#f59e0b"
                strokeWidth={1.4}
              />
              {curvePaths.map(({ ch, playheadVal }) => (
                <circle
                  key={`ph-${ch.key}`}
                  cx={timeToX(scrubTime)}
                  cy={valToY(playheadVal)}
                  r={selected?.channel === ch.key ? 4 : 3}
                  fill={ch.color}
                  stroke="#111113"
                  strokeWidth={1.2}
                />
              ))}
            </svg>
          )}
        </div>
      </div>
    </div>
  );
};
