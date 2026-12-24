import React from 'react';
import { Eye, Layers, Sun, X } from 'lucide-react';
import { clampEnvironmentSettings } from '../../engine/graphics/environment';
import { EnvironmentSettings, LightingMode, ViewportDebugMode, ViewportTelemetry } from '../../engine/core/types';

interface LightingDebuggerModalProps {
  open: boolean;
  onClose: () => void;
  isCoreMode?: boolean;
  environment: EnvironmentSettings;
  telemetry: ViewportTelemetry | null;
  debugMode: ViewportDebugMode;
  onChangeDebugMode: (mode: ViewportDebugMode) => void;
  onChangeLightingMode: (mode: LightingMode) => void;
}

const DEBUG_MODES: ViewportDebugMode[] = [
  'Lit',
  'HDR',
  'Lighting',
  'Shadow',
  'Diffuse',
  'Normal',
  'Roughness',
  'Metallic',
  'AO',
  'Emission',
  'Wireframe',
];

export const LightingDebuggerModal: React.FC<LightingDebuggerModalProps> = ({
  open,
  onClose,
  isCoreMode: isCoreModeProp,
  environment,
  telemetry,
  debugMode,
  onChangeDebugMode,
  onChangeLightingMode,
}) => {
  if (!open) return null;

  const env = clampEnvironmentSettings(environment);
  const isCoreMode = isCoreModeProp ?? env.renderMode === '3DCore';
  const pp = env.postProcess;
  const currentMode: LightingMode = isCoreMode
    ? 'Standard'
    : (telemetry?.lightingMode ?? pp.lightingMode ?? 'AdvancedHDR');
  const splits = telemetry?.cascadeSplits ?? [10, 26, 54, env.shadows.maxDistance];
  const visibleDebugModes = isCoreMode
    ? DEBUG_MODES.filter((m) => m !== 'HDR' && m !== 'AO')
    : DEBUG_MODES;

  return (
    <div
      data-testid="lighting-debugger-modal"
      data-ui-capture="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={onClose}
    >
      <div
        className="orvex-modal-enter studio-floating-popover w-full max-w-2xl rounded-[4px] overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 border-b border-white/[0.08] flex items-center justify-between bg-[#26262b]">
          <div className="flex items-center gap-2">
            <Sun className="w-4 h-4 text-zinc-400" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-zinc-100">
              {isCoreMode ? 'Real-Time Lighting & Shadow Debugger' : 'Real-Time Lighting & HDR Debugger'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-[3px] hover:bg-white/[0.08] text-zinc-400 hover:text-white"
            aria-label="Close Lighting Debugger"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 space-y-4 bg-[#1e1e22]">
          {!isCoreMode ? (
            <div className="flex items-center justify-between gap-3 p-2.5 rounded-[4px] bg-[#141417] border border-white/[0.08]">
              <div>
                <div className="text-white font-semibold">Active Render Pipeline</div>
                <div className="text-[11px] text-[#8F98AB]">
                  Switch immediately between lightweight Standard forward rendering and 16-bit HalfFloat Advanced HDR.
                </div>
              </div>
              <div className="flex items-center gap-1 bg-[#18181b] p-1 rounded-sm border border-white/10 shrink-0">
                <button
                  type="button"
                  data-testid="debugger-mode-standard"
                  onClick={() => onChangeLightingMode('Standard')}
                  className={`px-2.5 py-1 rounded-sm text-[11px] font-semibold ${
                    currentMode === 'Standard' ? 'bg-[#38BDF8] text-[#09090b]' : 'text-[#9AA3B5] hover:text-white'
                  }`}
                >
                  Standard
                </button>
                <button
                  type="button"
                  data-testid="debugger-mode-hdr"
                  onClick={() => onChangeLightingMode('AdvancedHDR')}
                  className={`px-2.5 py-1 rounded-sm text-[11px] font-semibold ${
                    currentMode === 'AdvancedHDR' ? 'bg-[#3b82f6] text-white' : 'text-[#9AA3B5] hover:text-white'
                  }`}
                >
                  Advanced HDR
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 p-2.5 rounded-sm bg-[#09090b] border border-white/10">
              <div>
                <div className="text-white font-semibold">3D Core Forward Pipeline</div>
                <div className="text-[11px] text-[#8F98AB]">
                  Standard Forward LDR lighting (Low / Medium quality cap).
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-sm bg-[#18181b] border border-white/10 text-[11px] font-semibold text-[#38BDF8] shrink-0">
                Standard
              </span>
            </div>
          )}

          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#9AA3B5] uppercase tracking-wider mb-1.5">
              <Eye className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
              <span>Viewport Buffer / Debug View Mode</span>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
              {visibleDebugModes.map((m) => (
                <button
                  key={m}
                  type="button"
                  data-testid={`debug-view-${m.toLowerCase()}`}
                  onClick={() => onChangeDebugMode(m)}
                  className={`px-2 py-1 rounded-sm border text-[11px] font-medium transition-colors ${
                    debugMode === m
                      ? 'bg-[#3b82f6] border-transparent text-white'
                      : 'bg-[#09090b] border-white/10 text-[#CBD3E1] hover:bg-[#27272a]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-[11px]">
            {!isCoreMode && (
              <Metric label="HDR Precision" value={telemetry?.hdrPrecision ?? (pp.hdrEnabled ? 'HalfFloat16' : 'Uint8')} />
            )}
            <Metric label="Effective Exposure EV" value={(telemetry?.exposureEv ?? env.exposure).toFixed(2)} />
            {!isCoreMode && <Metric label="Tone Mapping" value={pp.toneMappingMode} />}
            <Metric label="Shadow Resolution" value={`${telemetry?.shadowResolution ?? env.shadows.resolution}px (${env.shadows.crispMode !== false ? 'Crisp' : 'Soft'} ${telemetry?.shadowCascades ?? env.shadows.cascadeCount}x)`} />
            <Metric label="Cascade Splits (m)" value={splits.map((s) => s.toFixed(1)).join(' / ')} />
            <Metric label="Shadow Cache" value={telemetry?.shadowCacheState ?? 'LIVE'} />
            <Metric label="Active Lights / Clusters" value={`${telemetry?.activeLights ?? 0} / ${telemetry?.totalLights ?? 0} (${telemetry?.activeClusters ?? 0}c)`} />
            {!isCoreMode && (
              <Metric label="SSAO / Bloom / GI" value={`${telemetry?.ssaoActive ? 'AO' : 'NoAO'} · ${telemetry?.bloomActive ? 'Bloom' : 'NoBloom'} · ${(telemetry?.giStrength ?? pp.giStrength).toFixed(2)}`} />
            )}
            <Metric label="Physics / AA" value={`${telemetry?.physicsBackend ?? 'Fallback'} · ${telemetry?.antiAliasing ?? pp.antiAliasing ?? 'FXAA'}`} />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[11px] text-[#8F98AB]">
            <span className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
              Backend: {telemetry?.webglBackend ?? 'WebGL2'} · Light Probes: {telemetry?.probeCount ?? 0}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] text-white font-medium"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const Metric: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="p-2 rounded-[3px] bg-[#141417] border border-white/[0.08]">
    <div className="text-[10px] font-sans text-zinc-400">{label}</div>
    <div className="text-zinc-100 font-semibold truncate tabular-nums">{value}</div>
  </div>
);
