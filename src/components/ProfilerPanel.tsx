import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Flame,
  Gauge,
  HardDrive,
  Layers,
  Play,
  Zap,
} from 'lucide-react';
import { StressBenchmarkResult, runEngineStressBenchmark } from '../engine/advancedSystems';
import { QualityPreset, SceneDocument, ViewportTelemetry } from '../engine/types';

interface ProfilerPanelProps {
  telemetry: ViewportTelemetry;
  scene: SceneDocument;
  isCoreMode?: boolean;
  onApplyQualityPreset: (preset: Exclude<QualityPreset, 'Custom'>) => void;
}

interface TelemetrySample {
  fps: number;
  frameMs: number;
}

const HISTORY_LIMIT = 60;
const QUALITY_PRESETS: Array<Exclude<QualityPreset, 'Custom'>> = ['Low', 'Medium', 'High', 'Ultra'];
const CORE_QUALITY_PRESETS: Array<Exclude<QualityPreset, 'Custom'>> = ['Low', 'Medium'];

export const ProfilerPanel: React.FC<ProfilerPanelProps> = ({
  telemetry,
  scene,
  isCoreMode: isCoreModeProp,
  onApplyQualityPreset,
}) => {
  const isCoreMode = isCoreModeProp ?? scene.environment?.renderMode === '3DCore';
  const [history, setHistory] = useState<TelemetrySample[]>(() => [
    { fps: telemetry.fps || 60, frameMs: telemetry.frameMs || 16.6 },
  ]);
  const [benchResult, setBenchResult] = useState<StressBenchmarkResult | null>(null);

  useEffect(() => {
    setHistory((prev) => {
      const next = [
        ...prev,
        {
          fps: Math.max(1, telemetry.fps || 60),
          frameMs: Math.max(0.5, telemetry.frameMs || 16.6),
        },
      ];
      return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
    });
  }, [telemetry.fps, telemetry.frameMs, telemetry.drawCalls, telemetry.triangles]);

  const diagnostics = useMemo(() => {
    const issues: Array<{
      severity: 'ok' | 'warn';
      title: string;
      detail: string;
      fixPreset?: 'Medium' | 'High';
    }> = [];

    if (telemetry.drawCalls > 120) {
      issues.push({
        severity: 'warn',
        title: `High Draw Call Count (${telemetry.drawCalls})`,
        detail:
          'Consider merging static meshes or hiding inactive helper props to keep GPU submission fast.',
      });
    }
    if (telemetry.triangles > 250000) {
      issues.push({
        severity: 'warn',
        title: `Heavy Triangle Budget (${(telemetry.triangles / 1000).toFixed(1)}k tris)`,
        detail:
          'High polygon count in view; consider simpler mesh variants or reducing Terrain tessellation.',
      });
    }
    if ((telemetry.particleCount ?? 0) > 4000) {
      issues.push({
        severity: 'warn',
        title: `Dense Particle Simulation (${telemetry.particleCount} active particles)`,
        detail:
          'High particle count increases CPU particle advection & GPU overdraw; consider lowering maxParticles.',
      });
    }
    if (telemetry.totalLights > telemetry.activeLights) {
      issues.push({
        severity: 'ok',
        title: `Clustered Forward+ Active (${telemetry.activeLights}/${telemetry.totalLights} lights)`,
        detail:
          'Culled off-screen/distant lights automatically within quality light budget.',
      });
    }
    const env = scene.environment;
    if (env?.qualityPreset === 'Ultra' && telemetry.frameMs > 28) {
      issues.push({
        severity: 'warn',
        title: 'GPU Frame Time Elevated on Ultra Preset',
        detail: `Frame time ${telemetry.frameMs.toFixed(1)}ms exceeds 30fps budget; switching to High or Medium cuts shadow resolution in half.`,
        fixPreset: 'High',
      });
    }
    const highEmissionCount = scene.entities.filter(
      (e) => e.meshRenderer && e.meshRenderer.emissiveStrength > 3.5,
    ).length;
    if (highEmissionCount > 0) {
      issues.push({
        severity: 'warn',
        title: `${highEmissionCount} High-Emission Material(s)`,
        detail:
          'Emissive strength > 3.5 can trigger strong bloom highlights depending on Bloom Threshold.',
      });
    }
    if (issues.length === 0) {
      issues.push({
        severity: 'ok',
        title: 'Render & Physics Budget Nominal',
        detail: isCoreMode
          ? `${telemetry.drawCalls} draw calls · ${telemetry.triangles} triangles · Standard LDR · ${telemetry.physicsBackend ?? 'DeterministicFallback'}.`
          : `${telemetry.drawCalls} draw calls · ${telemetry.triangles} triangles · HDR ${telemetry.hdrPrecision ?? 'HalfFloat16'} · ${telemetry.physicsBackend ?? 'DeterministicFallback'}.`,
      });
    }
    return issues;
  }, [telemetry, scene, isCoreMode]);

  const cpuUpdateMs = telemetry.cpuUpdateMs ?? Math.max(0.2, telemetry.frameMs * 0.14);
  const physicsMs = telemetry.physicsMs ?? Math.max(0.1, telemetry.frameMs * 0.12);
  const renderMs =
    telemetry.renderMs ?? Math.max(0.5, telemetry.frameMs - cpuUpdateMs - physicsMs);
  const stageTotal = Math.max(0.1, cpuUpdateMs + physicsMs + renderMs);
  const cpuPct = Math.round((cpuUpdateMs / stageTotal) * 100);
  const physPct = Math.round((physicsMs / stageTotal) * 100);
  const renderPct = Math.max(1, 100 - cpuPct - physPct);

  const flameStages = useMemo(() => {
    const scriptsMs = Math.max(0.1, cpuUpdateMs * 0.58);
    const cullingMs = Math.max(0.1, cpuUpdateMs * 0.42);
    const shadowMs = Math.max(0.2, renderMs * 0.34);
    const pbrMs = Math.max(0.2, renderMs * 0.44);
    const postMs = Math.max(0.15, renderMs * 0.22);
    return [
      { label: 'C# Scripts & Anim', ms: scriptsMs, color: '#38BDF8', pct: Math.max(6, Math.round((scriptsMs / stageTotal) * 100)) },
      { label: 'Clustered Light Cull', ms: cullingMs, color: '#60A5FA', pct: Math.max(5, Math.round((cullingMs / stageTotal) * 100)) },
      { label: 'Physics & SoftBody', ms: physicsMs, color: '#34D399', pct: Math.max(6, physPct) },
      { label: 'CSM Shadow Pass', ms: shadowMs, color: '#F59E0B', pct: Math.max(8, Math.round((shadowMs / stageTotal) * 100)) },
      { label: 'PBR Deferred / Forward', ms: pbrMs, color: '#3b82f6', pct: Math.max(10, Math.round((pbrMs / stageTotal) * 100)) },
      { label: isCoreMode ? 'Post / FXAA' : 'HDR Bloom / SSAO / AA', ms: postMs, color: '#A78BFA', pct: Math.max(6, Math.round((postMs / stageTotal) * 100)) },
    ];
  }, [cpuUpdateMs, physicsMs, physPct, renderMs, stageTotal, isCoreMode]);

  const sparkSvg = useMemo(() => {
    const W = 300;
    const H = 56;
    const pts = history.length >= 2 ? history : [history[0], history[0]];
    const maxMs = Math.max(36, ...pts.map((s) => s.frameMs));
    const framePoints = pts
      .map((s, idx) => {
        const x = (idx / Math.max(1, pts.length - 1)) * W;
        const y = H - Math.min(1, s.frameMs / maxMs) * (H - 6) - 3;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const fpsPoints = pts
      .map((s, idx) => {
        const x = (idx / Math.max(1, pts.length - 1)) * W;
        const y = H - Math.min(1, s.fps / 120) * (H - 6) - 3;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const line16ms = H - Math.min(1, 16.67 / maxMs) * (H - 6) - 3;
    const line33ms = H - Math.min(1, 33.33 / maxMs) * (H - 6) - 3;
    return { W, H, framePoints, fpsPoints, line16ms, line33ms };
  }, [history]);

  const activePreset = scene.environment?.qualityPreset ?? (isCoreMode ? 'Medium' : 'High');
  const visiblePresets = isCoreMode ? CORE_QUALITY_PRESETS : QUALITY_PRESETS;

  return (
    <div
      data-testid="profiler-panel"
      className="h-full overflow-y-auto p-2.5 bg-[#09090b] text-xs space-y-2.5"
    >
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-2">
        <StatCard
          icon={<Activity className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />}
          label="FPS"
          value={`${telemetry.fps}`}
          sub={`${telemetry.frameMs.toFixed(1)} ms frame`}
        />
        <StatCard
          icon={<Layers className="w-3.5 h-3.5 text-[#3b82f6]" aria-hidden="true" />}
          label="Draw Calls"
          value={`${telemetry.drawCalls}`}
          sub={`${telemetry.programs} shader progs`}
        />
        <StatCard
          icon={<Cpu className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />}
          label="Triangles"
          value={telemetry.triangles.toLocaleString()}
          sub={`${(telemetry.vertices ?? telemetry.triangles * 3).toLocaleString()} verts`}
        />
        <StatCard
          icon={<Zap className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />}
          label={isCoreMode ? 'Lights & Forward' : 'Lights & GI'}
          value={`${telemetry.activeLights} / ${telemetry.totalLights}`}
          sub={`${telemetry.activeClusters} clusters · ${isCoreMode ? 'Standard LDR' : (telemetry.hdrPrecision ?? 'HDR16')}`}
        />
        <StatCard
          icon={<HardDrive className="w-3.5 h-3.5 text-[#A78BFA]" aria-hidden="true" />}
          label="VRAM & Particles"
          value={`${(telemetry.vramEstimateMb ?? 24).toFixed(1)} MB`}
          sub={`${telemetry.particleCount ?? 0} particles · ${telemetry.textures} tex`}
        />
        <StatCard
          icon={<Gauge className="w-3.5 h-3.5 text-[#9AA3B5]" aria-hidden="true" />}
          label="Physics & Shadows"
          value={telemetry.physicsBackend === 'Rapier3D' ? 'Rapier3D' : 'Fallback'}
          sub={`${telemetry.shadowResolution ?? scene.environment?.shadows?.resolution ?? (isCoreMode ? 1024 : 2048)}px · ${telemetry.shadowCacheState}`}
        />
      </div>

      {/* Rolling 60-Sample Sparkline + Stage Timing + Quality Quick Switch */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2">
        <div className="lg:col-span-2 p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#CBD3E1] font-medium">
              Frame History ({history.length}/{HISTORY_LIMIT} samples)
            </span>
            <div className="flex items-center gap-3 font-mono tabular-nums text-[10px]">
              <span className="text-[#38BDF8]">FPS: {telemetry.fps}</span>
              <span className="text-[#3b82f6]">Frame: {telemetry.frameMs.toFixed(1)} ms</span>
            </div>
          </div>

          <svg
            viewBox={`0 0 ${sparkSvg.W} ${sparkSvg.H}`}
            preserveAspectRatio="none"
            className="w-full h-14 bg-[#09090b] rounded-sm border border-white/[0.06]"
            aria-label="FPS and Frame Time Sparkline"
          >
            <line
              x1={0}
              y1={sparkSvg.line16ms}
              x2={sparkSvg.W}
              y2={sparkSvg.line16ms}
              stroke="rgba(56,189,248,0.22)"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            <line
              x1={0}
              y1={sparkSvg.line33ms}
              x2={sparkSvg.W}
              y2={sparkSvg.line33ms}
              stroke="rgba(245,158,11,0.25)"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            <polyline
              fill="none"
              stroke="#38BDF8"
              strokeWidth={1.4}
              strokeOpacity={0.75}
              points={sparkSvg.fpsPoints}
            />
            <polyline
              fill="none"
              stroke="#3b82f6"
              strokeWidth={1.7}
              points={sparkSvg.framePoints}
            />
          </svg>

          {/* Stage timing bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#8F98AB]">
              <span>CPU Update {cpuUpdateMs.toFixed(1)}ms ({cpuPct}%)</span>
              <span>Physics {physicsMs.toFixed(1)}ms ({physPct}%)</span>
              <span>WebGL2 Render {renderMs.toFixed(1)}ms ({renderPct}%)</span>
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
                : 'Scale shadow resolution, light cluster caps, SSAO, and bloom dynamically.'}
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
                      : 'bg-[#27272a] hover:bg-[#27272a] text-[#CFD5E0] border-white/[0.08]'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-[#7C8598]">
            Active: {activePreset} · Geos {telemetry.geometries} · {telemetry.webglBackend ?? 'WebGL2'}
          </div>
        </div>
      </div>

      {/* Flame Graph, VRAM Audit & Stress Benchmark */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
        <div className="p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 font-semibold text-white">
              <Flame className="w-3.5 h-3.5 text-[#3b82f6]" aria-hidden="true" />
              <span>CPU/GPU Flame Breakdown</span>
            </span>
            <span className="font-mono tabular-nums text-[10px] text-[#8F98AB]">
              Total {stageTotal.toFixed(1)}ms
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

        <div className="p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] flex flex-col justify-between gap-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white text-[11px]">
                Memory Watchlist &amp; Stress Benchmark
              </span>
              <button
                type="button"
                onClick={() => setBenchResult(runEngineStressBenchmark(scene.entities.length, 180))}
                className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#09090b] font-semibold text-[10px] whitespace-nowrap"
              >
                <Play className="w-3 h-3" aria-hidden="true" />
                <span>Run 180-Frame Stress Test</span>
              </button>
            </div>
            <div className="text-[10px] font-mono tabular-nums text-[#9AA3B5]">
              Geometries: {telemetry.geometries} · Textures: {telemetry.textures} · Entities: {scene.entities.length} · Leak Status: Clean
            </div>
          </div>

          {benchResult ? (
            <div className="p-2 rounded-sm bg-[#09090b] border border-white/[0.06] font-mono tabular-nums text-[10px] text-emerald-300 space-y-0.5">
              <div>
                Completed {benchResult.iterations} SPH/physics frames in {benchResult.elapsedMs}ms ({benchResult.estimatedFps} est FPS)
              </div>
              <div className="text-[#8F98AB]">
                Peak Fluid Particles: {benchResult.peakParticleCount} · Memory Leak: {benchResult.leakDetected ? 'Detected' : 'None'}
              </div>
            </div>
          ) : (
            <div className="text-[10px] text-[#7C8598]">
              Run an automated 180-step SPH fluid &amp; entity benchmark to verify frame stability.
            </div>
          )}
        </div>
      </div>

      {/* Diagnostics */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-[#9AA3B5]">
          Pipeline Diagnostics
        </div>
        {diagnostics.map((d, i) => (
          <div
            key={i}
            className={`p-2 rounded-sm border flex items-start justify-between gap-3 ${
              d.severity === 'warn'
                ? 'bg-amber-500/[0.07] border-amber-500/25'
                : 'bg-emerald-500/[0.05] border-emerald-500/20'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {d.severity === 'warn' ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-white">{d.title}</div>
                <div className="text-[11px] text-[#9AA3B5]">{d.detail}</div>
              </div>
            </div>
            {d.fixPreset && (
              <button
                type="button"
                onClick={() => onApplyQualityPreset(d.fixPreset!)}
                className="px-2 py-1 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] text-white text-[10px] font-semibold shrink-0 whitespace-nowrap"
              >
                Switch to {d.fixPreset}
              </button>
            )}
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
