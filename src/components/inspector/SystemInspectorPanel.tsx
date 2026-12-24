import React from 'react';
import { ArrowRight, Cpu, Layers, Sparkles, Sun } from 'lucide-react';
import { CSharpRuntime } from '../../engine/scripting/csharpRuntime';
import { clampEnvironmentSettings } from '../../engine/graphics/environment';
import { PlayState, SceneDocument, ScriptAssetFile, ViewportTelemetry } from '../../engine/core/types';

interface SystemInspectorPanelProps {
  scene: SceneDocument;
  isCoreMode?: boolean;
  telemetry: ViewportTelemetry | null;
  playState: PlayState;
  scripts: ScriptAssetFile[];
  csharpRuntime: CSharpRuntime;
  onOpenLightingDebugger: () => void;
}

export const SystemInspectorPanel: React.FC<SystemInspectorPanelProps> = ({
  scene,
  isCoreMode: isCoreModeProp,
  telemetry,
  playState,
  scripts,
  csharpRuntime,
  onOpenLightingDebugger,
}) => {
  const env = clampEnvironmentSettings(scene.environment);
  const isCoreMode = isCoreModeProp ?? env.renderMode === '3DCore';
  const pp = env.postProcess;
  const lightingMode = isCoreMode
    ? 'Standard'
    : (telemetry?.lightingMode ?? pp.lightingMode ?? 'AdvancedHDR');
  const hdrActive = !isCoreMode && (telemetry?.hdrActive ?? (lightingMode === 'AdvancedHDR' && pp.hdrEnabled));

  const stages = [
    { name: 'Camera', status: 'Active', detail: `FOV / ${Math.round((pp.renderScale ?? 1) * 100)}%` },
    {
      name: 'Culling',
      status: 'Active',
      detail: `${telemetry?.activeLights ?? 0}/${telemetry?.totalLights ?? 0} lights`,
    },
    { name: 'Geometry', status: 'Active', detail: `${telemetry?.drawCalls ?? 0} draws` },
    {
      name: 'Lighting',
      status: hdrActive ? 'HDR16' : 'LDR',
      detail: `${lightingMode === 'AdvancedHDR' ? 'Adv HDR' : 'Standard'}`,
    },
    {
      name: 'Shadows',
      status: env.shadows.enabled ? 'Active' : 'Off',
      detail: `${env.shadows.cascadeCount}x ${telemetry?.shadowResolution ?? env.shadows.resolution}`,
    },
    ...(!isCoreMode
      ? [
          {
            name: 'GI / AO',
            status: pp.ssaoEnabled || pp.giStrength > 0 ? 'Active' : 'Off',
            detail: `GI ${pp.giStrength.toFixed(2)}`,
          },
        ]
      : []),
    {
      name: 'Post',
      status: pp.bloomEnabled || (pp.sharpness ?? 0) > 0 ? 'Active' : 'Min',
      detail: isCoreMode ? (pp.antiAliasing ?? 'FXAA') : `${pp.toneMappingMode} · ${pp.antiAliasing ?? 'FXAA'}`,
    },
    {
      name: 'Output',
      status: telemetry?.debugMode ?? 'Lit',
      detail: `${telemetry?.fps ?? 60} FPS`,
    },
  ];

  const physicsBodies = scene.entities.filter((e) => e.active && e.rigidbody?.enabled).length;
  const animators = scene.entities.filter((e) => e.active && e.animator?.enabled).length;
  const scriptEntities = scene.entities.filter((e) => e.active && e.script?.enabled).length;
  const compiledScripts = scripts.filter((s) => csharpRuntime.hasClass(s.className)).length;

  return (
    <div data-testid="system-inspector-panel" className="h-full overflow-y-auto p-2.5 bg-[#09090b] text-xs space-y-2.5">
      <div className="p-2 rounded bg-[#18181b] border border-white/[0.08] space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-white flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
            Live Render Pipeline Flow
          </span>
          <button
            type="button"
            onClick={onOpenLightingDebugger}
            className="px-2 py-0.5 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 text-[10px] text-[#cbd3e1]"
          >
            {isCoreMode ? 'Inspect Lighting & Shadows' : 'Inspect HDR & Shadows'}
          </button>
        </div>
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {stages.map((st, idx) => (
            <React.Fragment key={st.name}>
              <div className="px-2 py-1 rounded bg-[#09090b] border border-white/10 shrink-0 min-w-[82px]">
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <span className="font-semibold text-white">{st.name}</span>
                  <span className="text-emerald-400 font-mono">{st.status}</span>
                </div>
                <div className="text-[9px] font-mono text-[#7c8598] truncate">{st.detail}</div>
              </div>
              {idx < stages.length - 1 && (
                <ArrowRight className="w-3 h-3 text-[#4e5768] shrink-0" aria-hidden="true" />
              )}
            </React.Fragment>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="p-2 rounded bg-[#18181b] border border-white/[0.08] space-y-0.5">
          <div className="text-[10px] text-[#8f98ab] flex items-center gap-1">
            <Sun className="w-3 h-3 text-[#f59e0b]" aria-hidden="true" />
            <span>{isCoreMode ? 'Renderer & Forward' : 'Renderer & HDR'}</span>
          </div>
          <div className="text-xs font-semibold text-white">
            {isCoreMode
              ? 'Standard Forward (LDR)'
              : `${lightingMode === 'AdvancedHDR' ? 'Advanced HDR' : 'Standard'} (${telemetry?.hdrPrecision ?? (hdrActive ? 'HalfFloat16' : 'Uint8')})`}
          </div>
          <div className="text-[10px] font-mono text-[#7c8598]">
            {telemetry?.webglBackend ?? 'WebGL2'} · EV {(telemetry?.exposureEv ?? env.exposure).toFixed(2)}
          </div>
        </div>

        <div className="p-2 rounded bg-[#18181b] border border-white/[0.08] space-y-0.5">
          <div className="text-[10px] text-[#8f98ab] flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-[#3b82f6]" aria-hidden="true" />
            <span>Physics &amp; Animation</span>
          </div>
          <div className="text-xs font-semibold text-white">
            {physicsBodies} Bodies · {animators} Animators
          </div>
          <div className="text-[10px] font-mono text-[#7c8598]">
            Loop: {playState === 'play' ? 'Stepping 60Hz' : playState === 'paused' ? 'Paused' : 'Editor Standby'}
          </div>
        </div>

        <div className="p-2 rounded bg-[#18181b] border border-white/[0.08] space-y-0.5">
          <div className="text-[10px] text-[#8f98ab] flex items-center gap-1">
            <Cpu className="w-3 h-3 text-[#10b981]" aria-hidden="true" />
            <span>C# .NET VM</span>
          </div>
          <div className="text-xs font-semibold text-white">
            {compiledScripts}/{scripts.length} Scripts Ready
          </div>
          <div className="text-[10px] font-mono text-[#7c8598]">
            Bound Entities: {scriptEntities}
          </div>
        </div>

        <div className="p-2 rounded bg-[#18181b] border border-white/[0.08] space-y-0.5">
          <div className="text-[10px] text-[#8f98ab]">Memory &amp; Meshes</div>
          <div className="text-xs font-semibold text-white">
            {telemetry?.geometries ?? 0} Geos · {telemetry?.textures ?? 0} Tex
          </div>
          <div className="text-[10px] font-mono text-[#7c8598]">
            {(telemetry?.triangles ?? 0).toLocaleString()} tris · Cache {telemetry?.shadowCacheState ?? 'LIVE'}
          </div>
        </div>
      </div>
    </div>
  );
};
