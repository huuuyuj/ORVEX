import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  CheckCircle2,
  Cpu,
  Download,
  Flame,
  Gauge,
  HardDrive,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';
import { StressBenchmarkResult, runEngineStressBenchmark } from '../../engine/systems/packs/advancedSystems';
import {
  ProfilerRemediationAction,
  analyzePerformanceBottlenecks,
  computeRenderingStatsSummary,
} from '../../engine/editor/profilerTelemetry';
import { QualityPreset, SceneDocument, ViewportDebugMode, ViewportTelemetry } from '../../engine/core/types';
import { OverlayVisibilityFlags } from '../../renderer/features/lightingOverlays';

interface ProfilerPanelProps {
  telemetry: ViewportTelemetry;
  scene: SceneDocument;
  isCoreMode?: boolean;
  overlayFlags?: OverlayVisibilityFlags;
  debugMode?: ViewportDebugMode;
  onChangeDebugMode?: (mode: ViewportDebugMode) => void;
  onToggleOverlayFlag?: (key: keyof OverlayVisibilityFlags) => void;
  onApplyQualityPreset: (preset: Exclude<QualityPreset, 'Custom'>) => void;
  onApplyProfilerAction?: (action: ProfilerRemediationAction) => void;
  onOpenCopilotWithContext?: (prompt: string, mode?: 'scene' | 'shader' | 'script' | 'diagnose') => void;
}

interface TelemetrySample {
  seq: number;
  fps: number;
  frameMs: number;
  cpuUpdateMs: number;
  physicsMs: number;
  renderMs: number;
  gpuTotalMs: number;
  drawCalls: number;
  triangles: number;
  vramEstimateMb: number;
  shadowPassMs: number;
  depthPassMs: number;
  lightPassMs: number;
  postProcessMs: number;
}

const HISTORY_LIMIT = 240;
const QUALITY_PRESETS: Array<Exclude<QualityPreset, 'Custom'>> = ['Low', 'Medium', 'High', 'Ultra'];
const CORE_QUALITY_PRESETS: Array<Exclude<QualityPreset, 'Custom'>> = ['Low', 'Medium'];

function makeSample(telemetry: ViewportTelemetry, seq: number): TelemetrySample {
  const frameMs = Math.max(0.4, telemetry.frameMs || 16.6);
  const cpuUpdateMs = telemetry.cpuUpdateMs ?? Math.max(0.2, frameMs * 0.14);
  const physicsMs = telemetry.physicsStats?.stepTimeMs ?? telemetry.physicsMs ?? Math.max(0.1, frameMs * 0.12);
  const renderMs = telemetry.renderMs ?? Math.max(0.5, frameMs - cpuUpdateMs - physicsMs);
  return {
    seq,
    fps: Math.max(1, telemetry.fps || 60),
    frameMs,
    cpuUpdateMs,
    physicsMs,
    renderMs,
    gpuTotalMs: telemetry.gpuTotalMs ?? 0,
    drawCalls: telemetry.drawCalls ?? 0,
    triangles: telemetry.triangles ?? 0,
    vramEstimateMb: telemetry.vramEstimateMb ?? 24,
    shadowPassMs: telemetry.shadowPassMs ?? Math.max(0.2, renderMs * 0.32),
    depthPassMs: telemetry.depthPassMs ?? Math.max(0.2, renderMs * 0.44),
    lightPassMs: telemetry.lightPassMs ?? Math.max(0.1, cpuUpdateMs * 0.42),
    postProcessMs: telemetry.postProcessMs ?? Math.max(0.15, renderMs * 0.24),
  };
}

const FRAME_DEBUG_MODES: Array<{ mode: ViewportDebugMode; label: string }> = [
  { mode: 'Lit', label: 'Final Lit' },
  { mode: 'HDR', label: 'HDR Linear' },
  { mode: 'Depth', label: 'Depth Buffer' },
  { mode: 'Normal', label: 'World Normals' },
  { mode: 'Shadow', label: 'Shadow Map' },
  { mode: 'ShadowCascades', label: 'CSM Cascades' },
  { mode: 'Lighting', label: 'Direct Light' },
  { mode: 'Roughness', label: 'Roughness' },
  { mode: 'Metallic', label: 'Metallic' },
  { mode: 'AO', label: 'SSAO Buffer' },
  { mode: 'OverdrawHeatmap', label: 'Overdraw' },
  { mode: 'Wireframe', label: 'Wireframe' },
  { mode: 'PassShadowOnly', label: 'Pass: Shadow Only' },
  { mode: 'PassPostOnly', label: 'Pass: Post Only' },
];

export const ProfilerPanel: React.FC<ProfilerPanelProps> = ({
  telemetry,
  scene,
  isCoreMode: isCoreModeProp,
  overlayFlags,
  debugMode = 'Lit',
  onChangeDebugMode,
  onToggleOverlayFlag,
  onApplyQualityPreset,
  onApplyProfilerAction,
  onOpenCopilotWithContext,
}) => {
  const isCoreMode = isCoreModeProp ?? scene.environment?.renderMode === '3DCore';
  const [subTab, setSubTab] = useState<'overview' | 'frame' | 'drawcalls' | 'physics'>('overview');
  const [paused, setPaused] = useState(false);
  const [selectedSampleIdx, setSelectedSampleIdx] = useState<number | null>(null);
  const [history, setHistory] = useState<TelemetrySample[]>(() => [makeSample(telemetry, 1)]);
  const [benchResult, setBenchResult] = useState<StressBenchmarkResult | null>(null);

  useEffect(() => {
    if (paused) return;
    setHistory((prev) => {
      const nextSeq = (prev[prev.length - 1]?.seq ?? 0) + 1;
      const next = [...prev, makeSample(telemetry, nextSeq)];
      return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
    });
  }, [
    paused,
    telemetry.fps,
    telemetry.frameMs,
    telemetry.drawCalls,
    telemetry.triangles,
    telemetry.gpuTotalMs,
  ]);

  const inspectedSample = useMemo(() => {
    if (selectedSampleIdx !== null && history[selectedSampleIdx]) {
      return history[selectedSampleIdx];
    }
    return history[history.length - 1] ?? makeSample(telemetry, 1);
  }, [history, selectedSampleIdx, telemetry]);

  const bottlenecks = useMemo(
    () => analyzePerformanceBottlenecks(telemetry, scene),
    [telemetry, scene],
  );
  const renderStatsSummary = useMemo(
    () => computeRenderingStatsSummary(history),
    [history],
  );

  const cpuUpdateMs = inspectedSample.cpuUpdateMs;
  const physicsMs = inspectedSample.physicsMs;
  const renderMs = inspectedSample.renderMs;
  const stageTotal = Math.max(0.1, cpuUpdateMs + physicsMs + renderMs);
  const cpuPct = Math.round((cpuUpdateMs / stageTotal) * 100);
  const physPct = Math.round((physicsMs / stageTotal) * 100);
  const renderPct = Math.max(1, 100 - cpuPct - physPct);

  const flameStages = useMemo(() => {
    const scriptsMs = telemetry.scriptPassMs ?? Math.max(0.1, cpuUpdateMs * 0.58);
    const cullingMs = inspectedSample.lightPassMs;
    const shadowMs = inspectedSample.shadowPassMs;
    const pbrMs = inspectedSample.depthPassMs;
    const postMs = inspectedSample.postProcessMs;
    return [
      { label: 'C# Scripts & Anim', ms: scriptsMs, color: '#38BDF8', pct: Math.max(5, Math.round((scriptsMs / stageTotal) * 100)) },
      { label: 'Clustered Light Cull', ms: cullingMs, color: '#60A5FA', pct: Math.max(4, Math.round((cullingMs / stageTotal) * 100)) },
      { label: 'Physics & Rapier3D', ms: physicsMs, color: '#34D399', pct: Math.max(5, physPct) },
      { label: 'CSM Shadow Pass', ms: shadowMs, color: '#F59E0B', pct: Math.max(6, Math.round((shadowMs / stageTotal) * 100)) },
      { label: 'PBR Forward+ Pass', ms: pbrMs, color: '#3b82f6', pct: Math.max(8, Math.round((pbrMs / stageTotal) * 100)) },
      { label: isCoreMode ? 'Post / FXAA' : 'Next-Gen Post / TAA / SSR', ms: postMs, color: '#A78BFA', pct: Math.max(5, Math.round((postMs / stageTotal) * 100)) },
    ];
  }, [telemetry.scriptPassMs, inspectedSample, cpuUpdateMs, physicsMs, physPct, stageTotal, isCoreMode]);

  const sparkSvg = useMemo(() => {
    const W = 480;
    const H = 68;
    const pts = history.length >= 2 ? history : [history[0], history[0]];
    const maxMs = Math.max(36, ...pts.map((s) => s.frameMs));
    const framePoints = pts
      .map((s, idx) => {
        const x = (idx / Math.max(1, pts.length - 1)) * W;
        const y = H - Math.min(1, s.frameMs / maxMs) * (H - 8) - 4;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const gpuPoints = pts
      .map((s, idx) => {
        const x = (idx / Math.max(1, pts.length - 1)) * W;
        const val = s.gpuTotalMs > 0 ? s.gpuTotalMs : s.renderMs * 0.72;
        const y = H - Math.min(1, val / maxMs) * (H - 8) - 4;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const line8ms = H - Math.min(1, 8.33 / maxMs) * (H - 8) - 4;
    const line16ms = H - Math.min(1, 16.67 / maxMs) * (H - 8) - 4;
    const line33ms = H - Math.min(1, 33.33 / maxMs) * (H - 8) - 4;
    return { W, H, maxMs, framePoints, gpuPoints, line8ms, line16ms, line33ms };
  }, [history]);

  const activePreset = scene.environment?.qualityPreset ?? (isCoreMode ? 'Medium' : 'High');
  const visiblePresets = isCoreMode ? CORE_QUALITY_PRESETS : QUALITY_PRESETS;
  const budget60Ok = telemetry.frameMs <= 16.67;
  const budget120Ok = telemetry.frameMs <= 8.33;
  const physStats = telemetry.physicsStats;
  const allocSlope = telemetry.allocRateMbPerMin ?? 0;
  const leakLabel = allocSlope > 12 ? 'Growth Alert' : allocSlope > 4 ? 'Warming' : 'Clean';

  const handleDownloadTrace = () => {
    const trace = {
      exportedAt: new Date().toISOString(),
      sceneName: scene.sceneName,
      entityCount: scene.entities.length,
      telemetry,
      bottlenecks,
      samples: history,
    };
    const blob = new Blob([JSON.stringify(trace, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${scene.sceneName || 'orvex'}_profiler_trace.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (history.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const idx = Math.min(history.length - 1, Math.round(ratio * (history.length - 1)));
    setSelectedSampleIdx(idx);
    setPaused(true);
  };

  return (
    <div
      data-testid="profiler-panel"
      className="h-full overflow-y-auto p-2.5 bg-[#09090b] text-xs space-y-2.5"
    >
      {/* Frame Budget, GPU Timer & Controls Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-sm bg-[#18181b] border border-white/[0.08] text-[11px]">
        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
          <span className={budget120Ok ? 'text-emerald-400 font-semibold' : budget60Ok ? 'text-sky-400 font-semibold' : 'text-amber-400 font-semibold'}>
            {budget120Ok ? '120fps Budget OK' : budget60Ok ? '60fps Budget OK' : `Over 16.6ms (${telemetry.frameMs.toFixed(1)}ms)`}
          </span>
          <span className="text-zinc-600">·</span>
          <span className={telemetry.gpuTimerActive ? 'text-purple-300' : 'text-zinc-400'}>
            GPU {telemetry.gpuTimerActive ? `${(telemetry.gpuTotalMs ?? 0).toFixed(2)}ms (HW)` : 'SoftwareGL/Est'}
          </span>
          <span className="text-zinc-600">·</span>
          <span className="text-zinc-300">
            Res {(telemetry.renderScale ?? 1).toFixed(2)}x
          </span>
          <span className="text-zinc-600">·</span>
          <span className="text-zinc-300">
            Pool {(telemetry.resourceMb ?? 0).toFixed(1)} MB
          </span>
          {telemetry.budgetWarning && (
            <>
              <span className="text-zinc-600">·</span>
              <span className="text-amber-300 font-semibold">{telemetry.budgetWarning}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 bg-zinc-900 rounded p-0.5 border border-zinc-800 mr-1">
            {(
              [
                { id: 'overview', label: 'Overview & Stats' },
                { id: 'frame', label: 'Frame Debugger' },
                { id: 'drawcalls', label: `Draw Calls (${telemetry.drawCalls ?? 0})` },
                { id: 'physics', label: 'Physics & Memory' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap ${
                  subTab === t.id
                    ? 'bg-blue-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            data-testid="profiler-pause-btn"
            onClick={() => {
              setPaused((p) => {
                if (p) setSelectedSampleIdx(null);
                return !p;
              });
            }}
            className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap ${
              paused
                ? 'bg-amber-600/25 border-amber-500/40 text-amber-200'
                : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
            }`}
          >
            {paused ? <Play className="w-3 h-3" aria-hidden="true" /> : <Pause className="w-3 h-3" aria-hidden="true" />}
            <span>{paused ? 'Resume' : 'Pause'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedSampleIdx(null);
              setHistory([makeSample(telemetry, 1)]);
            }}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-medium text-zinc-300"
            title="Clear frame history buffer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Clear</span>
          </button>
          <button
            type="button"
            data-testid="profiler-export-trace-btn"
            onClick={handleDownloadTrace}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-medium text-zinc-200 whitespace-nowrap"
          >
            <Download className="w-3 h-3 text-sky-400" aria-hidden="true" />
            <span>Export Trace</span>
          </button>
        </div>
      </div>

      {/* Rendering Statistics Percentile Strip */}
      <div className="grid grid-cols-3 md:grid-cols-6 gap-1.5 px-2.5 py-1.5 rounded-sm bg-[#121216] border border-white/[0.06] text-[10px] font-mono tabular-nums text-zinc-300">
        <span>Avg FPS: <strong className="text-white">{renderStatsSummary.avgFps}</strong></span>
        <span>1% Low: <strong className="text-amber-300">{renderStatsSummary.onePercentLowFps}</strong></span>
        <span>p50 Frame: <strong className="text-sky-300">{renderStatsSummary.p50Ms}ms</strong></span>
        <span>p95 Frame: <strong className="text-amber-300">{renderStatsSummary.p95Ms}ms</strong></span>
        <span>Min/Max: <strong className="text-zinc-200">{renderStatsSummary.minMs}/{renderStatsSummary.maxMs}ms</strong></span>
        <span>Batches: <strong className="text-emerald-300">{telemetry.instancedBatches ?? 0} (-{telemetry.savedDrawCalls ?? 0})</strong></span>
      </div>

      {subTab === 'frame' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
          <div className="p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white">Render Graph Pass Sequence ({telemetry.renderPassCount ?? telemetry.framePasses?.length ?? 0} passes)</span>
              <span className="text-[10px] font-mono text-zinc-400">{telemetry.renderBackend ?? 'WebGL2'}</span>
            </div>
            <div className="space-y-1">
              {(() => {
                const passes =
                  telemetry.framePasses && telemetry.framePasses.length > 0
                    ? telemetry.framePasses
                    : [
                        { id: 'ShadowPass', durationMs: inspectedSample.shadowPassMs, executed: true },
                        { id: 'ClusteredLightPass', durationMs: inspectedSample.lightPassMs, executed: true },
                        { id: 'ForwardPlusPass', durationMs: inspectedSample.depthPassMs, executed: true },
                        { id: 'SsaoSsrPass', durationMs: inspectedSample.postProcessMs * 0.4, executed: Boolean(telemetry.ssaoActive) },
                        { id: 'BloomToneMapPass', durationMs: inspectedSample.postProcessMs * 0.6, executed: true },
                      ];
                let maxId = '';
                let maxMs = -1;
                for (const p of passes) {
                  if (p.executed && p.durationMs > maxMs) {
                    maxMs = p.durationMs;
                    maxId = p.id;
                  }
                }
                return passes.map((pass, idx) => {
                  const isHot = pass.executed && pass.id === maxId && maxMs > 4.0;
                  return (
                    <div
                      key={pass.id}
                      className={`flex items-center justify-between px-2 py-1 rounded bg-[#09090b] border text-[10px] font-mono tabular-nums ${
                        isHot ? 'border-amber-500/45' : 'border-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-500">#{idx + 1}</span>
                        <span className={pass.executed ? 'text-zinc-100' : 'text-zinc-500 line-through'}>{pass.id}</span>
                        {isHot && (
                          <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[9px]">
                            BOTTLENECK
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={pass.executed ? 'text-emerald-400' : 'text-zinc-500'}>
                          {pass.executed ? 'EXECUTED' : 'SKIPPED'}
                        </span>
                        <span className={`w-14 text-right ${isHot ? 'text-amber-300 font-semibold' : 'text-sky-300'}`}>
                          {pass.durationMs.toFixed(2)}ms
                        </span>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          <div className="p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white">Buffer &amp; Pass Isolation (Active: {debugMode})</span>
              {debugMode !== 'Lit' && onChangeDebugMode && (
                <button
                  type="button"
                  onClick={() => onChangeDebugMode('Lit')}
                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                >
                  Reset to Lit
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1">
              {FRAME_DEBUG_MODES.map((item) => {
                const active = debugMode === item.mode;
                return (
                  <button
                    key={item.mode}
                    type="button"
                    disabled={!onChangeDebugMode}
                    onClick={() => onChangeDebugMode?.(item.mode)}
                    className={`px-2 py-1 rounded-sm border text-[10px] font-medium truncate disabled:opacity-40 ${
                      active
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'bg-[#27272a] hover:bg-zinc-700 border-white/[0.08] text-zinc-300'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {subTab === 'drawcalls' && (
        <div className="p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-white">
              Draw Call Monitor — {telemetry.drawCalls} WebGL Draw Calls · {telemetry.triangles.toLocaleString()} Triangles
            </span>
            <span className="font-mono text-[10px] text-emerald-300">
              Saved {telemetry.savedDrawCalls ?? 0} calls via GPU Instancing · Culled {(telemetry.frustumCulledCount ?? 0) + (telemetry.occlusionCulledCount ?? 0)}
            </span>
          </div>
          <div className="max-h-52 overflow-y-auto border border-white/[0.06] rounded bg-[#09090b]">
            <table className="w-full text-left text-[10px] font-mono tabular-nums">
              <thead className="bg-zinc-900/90 text-zinc-400 border-b border-white/[0.06]">
                <tr>
                  <th className="py-1 px-2">Entity</th>
                  <th className="py-1 px-2">Material / Pass</th>
                  <th className="py-1 px-2 text-right">Triangles</th>
                  <th className="py-1 px-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {(telemetry.drawCallBreakdown ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-3 px-2 text-center text-zinc-500">
                      Waiting for viewport draw call telemetry...
                    </td>
                  </tr>
                ) : (
                  (telemetry.drawCallBreakdown ?? []).map((row) => (
                    <tr key={row.entityId} className="border-t border-white/[0.04] hover:bg-zinc-900/50">
                      <td className="py-1 px-2 text-zinc-100 truncate max-w-[160px]">{row.entityName}</td>
                      <td className="py-1 px-2 text-zinc-400 truncate max-w-[140px]">{row.materialLabel}</td>
                      <td className="py-1 px-2 text-right text-sky-300">{row.triangles.toLocaleString()}</td>
                      <td className="py-1 px-2 text-right">
                        <span
                          className={`px-1.5 py-0.2 rounded ${
                            row.culled
                              ? 'bg-zinc-800 text-zinc-400'
                              : row.instanced
                              ? 'bg-emerald-950 text-emerald-300'
                              : 'bg-blue-950 text-blue-300'
                          }`}
                        >
                          {row.culled ? 'Culled' : row.instanced ? 'Instanced' : 'Direct Draw'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-2">
        <StatCard
          icon={<Activity className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />}
          label="FPS / Frame"
          value={`${inspectedSample.fps} FPS`}
          sub={`${inspectedSample.frameMs.toFixed(1)}ms · GPU ${telemetry.gpuTimerActive ? `${(telemetry.gpuTotalMs ?? 0).toFixed(2)}ms` : 'N/A'}`}
        />
        <StatCard
          icon={<Layers className="w-3.5 h-3.5 text-[#3b82f6]" aria-hidden="true" />}
          label="Draw Calls"
          value={`${inspectedSample.drawCalls}`}
          sub={`Batch ${telemetry.instancedBatches ?? 0} (-${telemetry.savedDrawCalls ?? 0}) · ${telemetry.programs} progs`}
        />
        <StatCard
          icon={<Cpu className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />}
          label="Triangles / Culling"
          value={inspectedSample.triangles.toLocaleString()}
          sub={`Culled ${telemetry.frustumCulledCount ?? 0}F / ${telemetry.occlusionCulledCount ?? 0}O`}
        />
        <StatCard
          icon={<Zap className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />}
          label={isCoreMode ? 'Lights & Forward' : 'Lights & GI'}
          value={`${telemetry.activeLights} / ${telemetry.totalLights}`}
          sub={`${telemetry.activeClusters} clusters · ${isCoreMode ? 'Standard LDR' : (telemetry.hdrPrecision ?? 'HDR16')}`}
        />
        <StatCard
          icon={<HardDrive className="w-3.5 h-3.5 text-[#A78BFA]" aria-hidden="true" />}
          label="VRAM & Heap"
          value={`${(telemetry.vramEstimateMb ?? 24).toFixed(1)} MB`}
          sub={`Heap ${(telemetry.jsHeapUsedMb ?? 48).toFixed(0)}MB · ${allocSlope > 0 ? '+' : ''}${allocSlope.toFixed(1)}/m`}
        />
        <StatCard
          icon={<Gauge className="w-3.5 h-3.5 text-[#9AA3B5]" aria-hidden="true" />}
          label="Physics & Shadows"
          value={telemetry.physicsBackend === 'Rapier3D' ? 'Rapier3D' : 'Fallback'}
          sub={`${physStats?.activeBodies ?? 0} act · ${physStats?.contactPairs ?? 0} cts · ${telemetry.shadowCacheState}`}
        />
      </div>

      {/* 240-Sample Interactive Frame Time Graph + Quality Quick Switch */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2">
        <div className="lg:col-span-2 p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-[#CBD3E1] font-medium">
              Interactive Frame Graph ({history.length}/{HISTORY_LIMIT} · {selectedSampleIdx !== null ? `Sample #${selectedSampleIdx + 1} Pinned` : 'Click bar to inspect'})
            </span>
            <div className="flex items-center gap-3 font-mono tabular-nums text-[10px]">
              <span className="text-emerald-400">120fps 8.3ms</span>
              <span className="text-[#38BDF8]">60fps 16.7ms</span>
              <span className="text-[#3b82f6]">Frame {inspectedSample.frameMs.toFixed(1)}ms</span>
              {telemetry.gpuTimerActive && (
                <span className="text-purple-400">GPU {inspectedSample.gpuTotalMs.toFixed(2)}ms</span>
              )}
            </div>
          </div>

          <svg
            viewBox={`0 0 ${sparkSvg.W} ${sparkSvg.H}`}
            preserveAspectRatio="none"
            onClick={handleSvgClick}
            className="w-full h-[68px] bg-[#09090b] rounded-sm border border-white/[0.06] cursor-crosshair"
            aria-label="Interactive 240-sample Frame Time Graph"
          >
            <line x1={0} y1={sparkSvg.line8ms} x2={sparkSvg.W} y2={sparkSvg.line8ms} stroke="rgba(52,211,153,0.22)" strokeDasharray="3 3" strokeWidth={1} />
            <line x1={0} y1={sparkSvg.line16ms} x2={sparkSvg.W} y2={sparkSvg.line16ms} stroke="rgba(56,189,248,0.26)" strokeDasharray="3 3" strokeWidth={1} />
            <line x1={0} y1={sparkSvg.line33ms} x2={sparkSvg.W} y2={sparkSvg.line33ms} stroke="rgba(245,158,11,0.28)" strokeDasharray="3 3" strokeWidth={1} />
            <polyline fill="none" stroke="#a855f7" strokeWidth={1.2} strokeOpacity={0.8} points={sparkSvg.gpuPoints} />
            <polyline fill="none" stroke="#3b82f6" strokeWidth={1.6} points={sparkSvg.framePoints} />
            {selectedSampleIdx !== null && history.length > 1 && (
              <line
                x1={(selectedSampleIdx / (history.length - 1)) * sparkSvg.W}
                y1={0}
                x2={(selectedSampleIdx / (history.length - 1)) * sparkSvg.W}
                y2={sparkSvg.H}
                stroke="#facc15"
                strokeWidth={1.2}
              />
            )}
          </svg>

          {/* Stage timing bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#8F98AB]">
              <span>CPU {cpuUpdateMs.toFixed(2)}ms ({cpuPct}%)</span>
              <span>Physics {physicsMs.toFixed(2)}ms ({physPct}%)</span>
              <span>Render {renderMs.toFixed(2)}ms ({renderPct}%)</span>
            </div>
            <div className="h-2 w-full rounded-sm bg-[#09090b] overflow-hidden flex">
              <div style={{ width: `${cpuPct}%` }} className="h-full bg-[#38BDF8]" />
              <div style={{ width: `${physPct}%` }} className="h-full bg-emerald-400" />
              <div style={{ width: `${renderPct}%` }} className="h-full bg-[#3b82f6]" />
            </div>
          </div>
        </div>

        {/* Quality Presets */}
        <div className="p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] flex flex-col justify-between gap-2">
          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-white">Graphics Quality Profile</div>
            <p className="text-[10px] text-[#8F98AB] leading-relaxed">
              {isCoreMode
                ? 'Scale shadow resolution and active lights (3D Core: Low / Medium).'
                : 'Scale shadow resolution, light clusters, SSAO, TAA, and volumetric steps.'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {visiblePresets.map((preset) => {
              const active = activePreset === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onApplyQualityPreset(preset)}
                  className={`px-2 py-1.5 rounded-sm border text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#3b82f6] text-white border-transparent'
                      : 'bg-[#27272a] hover:bg-zinc-700 text-[#CFD5E0] border-white/[0.08]'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-[#7C8598]">
            {activePreset} · {telemetry.antiAliasing ?? 'FXAA'} · {telemetry.webglBackend ?? 'WebGL2'}
          </div>
        </div>
      </div>

      {/* Flame Breakdown, Memory/VRAM Watchlist & Physics Debugger */}
      {(subTab === 'overview' || subTab === 'physics') && (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2">
        {/* Flame Graph */}
        <div className="p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 font-semibold text-white">
              <Flame className="w-3.5 h-3.5 text-[#3b82f6]" aria-hidden="true" />
              <span>CPU/GPU Flame Breakdown</span>
            </span>
            <span className="font-mono tabular-nums text-[10px] text-[#8F98AB]">
              {stageTotal.toFixed(1)}ms
            </span>
          </div>
          <div className="space-y-1">
            {flameStages.map((st) => (
              <div key={st.label} className="grid grid-cols-12 items-center gap-2 text-[10px]">
                <span className="col-span-5 text-[#CBD3E1] truncate">{st.label}</span>
                <div className="col-span-5 h-2 bg-[#09090b] rounded-sm overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, st.pct)}%`, backgroundColor: st.color }}
                    className="h-full"
                  />
                </div>
                <span className="col-span-2 text-right font-mono tabular-nums text-[#9AA3B5]">
                  {st.ms.toFixed(2)}ms
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Memory & VRAM Watchlist */}
        <div className="p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] flex flex-col justify-between gap-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white text-[11px]">
                Memory &amp; VRAM Allocation
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-sm text-[10px] font-mono font-semibold ${
                  allocSlope > 12
                    ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                    : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                }`}
              >
                {leakLabel}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1 text-[10px] font-mono tabular-nums text-[#9AA3B5]">
              <span>Textures: {(telemetry.textureVramMb ?? 0).toFixed(1)} MB ({telemetry.textures})</span>
              <span>Geos: {(telemetry.geometryVramMb ?? 0).toFixed(1)} MB ({telemetry.geometries})</span>
              <span>Targets: {(telemetry.renderTargetVramMb ?? 0).toFixed(1)} MB</span>
              <span>Heap: {(telemetry.jsHeapUsedMb ?? 0).toFixed(0)}/{(telemetry.jsHeapTotalMb ?? 0).toFixed(0)} MB</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setBenchResult(runEngineStressBenchmark(scene.entities.length, 180))}
              className="w-full flex items-center justify-center gap-1 px-2.5 py-1 rounded-sm bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#09090b] font-semibold text-[10px]"
            >
              <Play className="w-3 h-3" aria-hidden="true" />
              <span>Run 180-Frame Stress Benchmark</span>
            </button>
            {benchResult && (
              <div className="p-1.5 rounded-sm bg-[#09090b] border border-white/[0.06] font-mono tabular-nums text-[10px] text-emerald-300">
                {benchResult.iterations} steps in {benchResult.elapsedMs}ms ({benchResult.estimatedFps} est FPS) · Leak: {benchResult.leakDetected ? 'Yes' : 'None'}
              </div>
            )}
          </div>
        </div>

        {/* Physics Debugger & Viewport Overlay Quick Toggles */}
        <div className="p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] flex flex-col justify-between gap-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 font-semibold text-white">
                <Box className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Physics Debugger</span>
              </span>
              <span className="font-mono tabular-nums text-[10px] text-emerald-400">
                {telemetry.physicsBackend ?? 'DeterministicFallback'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 text-[10px] font-mono tabular-nums text-[#9AA3B5] bg-[#09090b] p-1.5 rounded-sm border border-white/[0.06]">
              <span>Act: {physStats?.activeBodies ?? 0}</span>
              <span>Slp: {physStats?.sleepingBodies ?? 0}</span>
              <span>Stc: {physStats?.staticColliders ?? 0}</span>
              <span>Cts: {physStats?.contactPairs ?? 0}</span>
              <span>Isl: {physStats?.islandCount ?? 0}</span>
              <span>Step: {(physStats?.stepTimeMs ?? 0).toFixed(2)}ms</span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[10px] text-[#7C8598]">3D Debug Overlays</div>
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { key: 'showWireframeColliders', label: 'Colliders' },
                  { key: 'showContactNormals', label: 'Contacts' },
                  { key: 'showPhysicsVelocities', label: 'Velocities' },
                  { key: 'showHitboxes', label: 'Hitboxes' },
                ] as const
              ).map((item) => {
                const active = Boolean(overlayFlags?.[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={!onToggleOverlayFlag}
                    onClick={() => onToggleOverlayFlag?.(item.key)}
                    className={`px-1.5 py-1 rounded-sm border text-[10px] font-medium disabled:opacity-40 ${
                      active
                        ? 'bg-emerald-600/30 border-emerald-500/50 text-emerald-200'
                        : 'bg-[#27272a] hover:bg-zinc-700 border-white/[0.08] text-zinc-300'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Automated Bottleneck Detection */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-[#9AA3B5]">
          Automated Bottleneck Detection
        </div>
        {bottlenecks.map((d) => (
          <div
            key={d.id}
            className={`p-2 rounded-sm border flex items-start justify-between gap-3 ${
              d.severity === 'critical'
                ? 'bg-red-500/[0.08] border-red-500/30'
                : d.severity === 'warn'
                ? 'bg-amber-500/[0.07] border-amber-500/25'
                : 'bg-emerald-500/[0.05] border-emerald-500/20'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {d.severity === 'ok' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertTriangle
                  className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${d.severity === 'critical' ? 'text-red-400' : 'text-amber-400'}`}
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-white">
                  [{d.category}] {d.title}
                </div>
                <div className="text-[11px] text-[#9AA3B5]">{d.detail}</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {d.action && (
                <button
                  type="button"
                  onClick={() => {
                    if (d.action!.kind === 'applyPreset' && d.action!.value) {
                      onApplyQualityPreset(d.action!.value as Exclude<QualityPreset, 'Custom'>);
                    } else {
                      onApplyProfilerAction?.(d.action!);
                    }
                  }}
                  className="px-2 py-1 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] text-white text-[10px] font-semibold whitespace-nowrap"
                >
                  {d.action.label}
                </button>
              )}
              {onOpenCopilotWithContext && d.severity !== 'ok' && (
                <button
                  type="button"
                  data-testid="profiler-ai-fix-btn"
                  onClick={() =>
                    onOpenCopilotWithContext(
                      `Optimize performance: ${d.title}. ${d.detail} Telemetry: ${telemetry.drawCalls} draw calls, ${telemetry.triangles} triangles, ${telemetry.frameMs.toFixed(1)}ms frame time.`,
                      'diagnose',
                    )
                  }
                  className="flex items-center gap-1 px-2 py-1 rounded-sm bg-purple-600/30 hover:bg-purple-600/50 border border-purple-500/40 text-purple-200 text-[10px] font-medium whitespace-nowrap"
                >
                  <Sparkles className="w-3 h-3 text-purple-300" aria-hidden="true" />
                  <span>AI Fix</span>
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const StatCard: React.FC<{ icon: React.ReactNode; label: string; value: string; sub: string }> = ({
  icon,
  label,
  value,
  sub,
}) => (
  <div className="p-2 rounded-sm bg-[#18181b] border border-white/[0.08]">
    <div className="flex items-center justify-between text-[10px] text-[#8B93A5] mb-1">
      <span className="truncate">{label}</span>
      {icon}
    </div>
    <div className="text-sm font-mono tabular-nums font-semibold text-white truncate">{value}</div>
    <div className="text-[10px] font-mono tabular-nums text-[#7F889A] truncate">{sub}</div>
  </div>
);
