import React, { useState } from 'react';
import { Bookmark, RotateCcw, Trash2 } from 'lucide-react';
import {
  applyCinematicProfile,
  applyQualityPreset,
  applyShadowPreset,
  clampEnvironmentSettings,
  createDefaultEnvironmentSettings,
  createDefaultPostProcessSettings,
  createDefaultShadowSettings,
  createDefaultWaterSettings,
  evaluateEnvironment,
  formatTimeOfDay,
} from '../../engine/graphics/environment';
import {
  AssetEntry,
  EnvironmentSettings,
  QualityPreset,
  ShadowQualityPreset,
  SkyMode,
  ToneMappingMode,
  WeatherType,
} from '../../engine/core/types';
import { BufferedNumberInput, hexToRgbFloat, rgbFloatToHex } from './InspectorShared';

interface EnvironmentInspectorProps {
  environment: EnvironmentSettings;
  isCoreMode: boolean;
  runtimeTimeOfDayHours?: number | null;
  readOnly: boolean;
  hdriAssets: AssetEntry[];
  commitEnv: (
    patchOrUpdater:
      | Partial<EnvironmentSettings>
      | ((prev: EnvironmentSettings) => EnvironmentSettings),
  ) => void;
  onOpenLightingDebugger?: () => void;
  onBakeVoxelGi?: () => void;
  onBakeLightmaps?: () => void;
}

export const EnvironmentInspector: React.FC<EnvironmentInspectorProps> = ({
  environment,
  isCoreMode,
  runtimeTimeOfDayHours,
  readOnly,
  hdriAssets,
  commitEnv,
  onOpenLightingDebugger,
  onBakeVoxelGi,
  onBakeLightmaps,
}) => {
  const [customPresetSaved, setCustomPresetSaved] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem('orvex_custom_lighting_preset_v1'));
    } catch {
      return false;
    }
  });

  const effectiveHours =
    readOnly && typeof runtimeTimeOfDayHours === 'number'
      ? runtimeTimeOfDayHours
      : environment.timeOfDayHours;
  const envPreview = evaluateEnvironment({ ...environment, timeOfDayHours: effectiveHours });

  return (
    <div className="flex-1 overflow-y-auto divide-y divide-white/8">
      {/* Quality Preset & Global Reset */}
      <section className="p-3 space-y-2.5 bg-[#18181b]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white">
            {isCoreMode ? 'Graphics Quality (3D Core)' : 'Lighting Quality Preset'}
          </span>
          <div className="flex items-center gap-1">
            {onOpenLightingDebugger && (
              <button
                type="button"
                onClick={onOpenLightingDebugger}
                className="px-1.5 py-0.5 rounded-sm bg-[#27272a] border border-white/[0.08] text-[10px] text-[#38BDF8] whitespace-nowrap"
              >
                {isCoreMode ? 'Inspect Lighting' : 'Inspect HDR'}
              </button>
            )}
            <button
              type="button"
              disabled={readOnly}
              title="Reset all environment settings to defaults"
              onClick={() =>
                commitEnv(createDefaultEnvironmentSettings(isCoreMode ? '3DCore' : '3DHDR'))
              }
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-white/10 border border-white/[0.08] disabled:opacity-40 text-[10px] text-[#cfd5e0]"
            >
              <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
              <span>Reset All</span>
            </button>
          </div>
        </div>
        <div className={`grid ${isCoreMode ? 'grid-cols-2' : 'grid-cols-5'} gap-1`}>
          {(isCoreMode
            ? (['Low', 'Medium'] as QualityPreset[])
            : (['Low', 'Medium', 'High', 'Ultra', 'Custom'] as QualityPreset[])
          ).map((preset) => {
            const active = environment.qualityPreset === preset;
            return (
              <button
                key={preset}
                type="button"
                disabled={readOnly}
                data-testid={`quality-preset-${preset.toLowerCase()}`}
                onClick={() => commitEnv((prev) => applyQualityPreset(prev, preset))}
                style={active ? { backgroundColor: 'var(--orvex-accent, #3b82f6)' } : undefined}
                className={`px-1 py-1 rounded text-[11px] font-medium border transition-colors disabled:opacity-40 ${
                  active
                    ? 'text-white border-transparent'
                    : 'bg-[#27272a] hover:bg-[#3f3f46] border-white/[0.07] text-[#cbd3e1]'
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>
        {!isCoreMode && (
          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={readOnly}
              data-testid="save-custom-lighting-btn"
              onClick={() => {
                try {
                  localStorage.setItem(
                    'orvex_custom_lighting_preset_v1',
                    JSON.stringify(
                      clampEnvironmentSettings({
                        ...environment,
                        renderMode: isCoreMode ? '3DCore' : '3DHDR',
                      }),
                    ),
                  );
                  setCustomPresetSaved(true);
                } catch {
                  // ignore storage quota errors
                }
              }}
              className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] disabled:opacity-40 text-[10px] font-medium text-[#cbd3e1]"
            >
              <Bookmark className="w-3 h-3 text-[#3b82f6]" aria-hidden="true" />
              <span>Save Custom</span>
            </button>
            <button
              type="button"
              disabled={readOnly || !customPresetSaved}
              data-testid="apply-custom-lighting-btn"
              onClick={() => {
                try {
                  const raw = localStorage.getItem('orvex_custom_lighting_preset_v1');
                  if (raw) {
                    const parsed = JSON.parse(raw) as Partial<EnvironmentSettings>;
                    commitEnv({
                      ...clampEnvironmentSettings({
                        ...parsed,
                        renderMode: isCoreMode ? '3DCore' : '3DHDR',
                      }),
                      qualityPreset: 'Custom',
                    });
                  }
                } catch {
                  // ignore parse errors
                }
              }}
              className="flex-1 px-2 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] disabled:opacity-35 text-[10px] font-medium text-emerald-300"
            >
              Apply Custom
            </button>
            {customPresetSaved && (
              <button
                type="button"
                disabled={readOnly}
                title="Clear saved custom lighting preset"
                onClick={() => {
                  try {
                    localStorage.removeItem('orvex_custom_lighting_preset_v1');
                    setCustomPresetSaved(false);
                  } catch {
                    // ignore
                  }
                }}
                className="p-1 rounded bg-[#27272a] hover:bg-red-950/60 border border-white/[0.08] text-[#8b93a5] hover:text-red-300"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {!isCoreMode && (
          <div className="pt-2.5 mt-2.5 border-t border-white/[0.06] space-y-1.5">
            <span className="block text-[11px] font-medium text-[#9aa3b5]">Cinematic Grading Profiles</span>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  { id: 'CyberpunkNeon', label: 'Cyberpunk Neon' },
                  { id: 'CinematicFilm', label: 'Cinematic Film' },
                  { id: 'GoldenSunset', label: 'Golden Sunset' },
                  { id: 'NoirMonochrome', label: 'Noir Mono' },
                  { id: 'CoolSciFi', label: 'Cool Sci-Fi' },
                ] as const
              ).map((prof) => (
                <button
                  key={prof.id}
                  type="button"
                  disabled={readOnly}
                  onClick={() => commitEnv((prev) => applyCinematicProfile(prev, prof.id))}
                  className="px-2 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.07] text-[10px] font-medium text-[#cbd3e1] text-left truncate transition-colors"
                >
                  {prof.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-white">Day/Night & Skybox</span>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono tabular-nums text-[#f59e0b]">
              {formatTimeOfDay(effectiveHours)} · {envPreview.phaseName}
            </span>
            <button
              type="button"
              disabled={readOnly}
              title="Reset Sky & Time"
              onClick={() => {
                const def = createDefaultEnvironmentSettings(isCoreMode ? '3DCore' : '3DHDR');
                commitEnv({
                  mode: def.mode,
                  timeOfDayHours: def.timeOfDayHours,
                  sunAzimuthDeg: def.sunAzimuthDeg,
                  skyboxRotationDeg: def.skyboxRotationDeg,
                  skyboxIntensity: def.skyboxIntensity,
                  cloudCoverage: def.cloudCoverage,
                  useCustomAmbientColors: def.useCustomAmbientColors,
                  ambientSkyColor: def.ambientSkyColor,
                  ambientEquatorColor: def.ambientEquatorColor,
                  ambientGroundColor: def.ambientGroundColor,
                });
              }}
              className="p-1 rounded hover:bg-white/10 text-[#8b93a5] hover:text-white disabled:opacity-40"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        </div>

        <label className="block space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Sky Mode</span>
          <select
            disabled={readOnly}
            aria-label="Sky Mode"
            value={environment.mode}
            onChange={(e) => commitEnv({ mode: e.target.value as SkyMode })}
            className="w-full bg-[#12151a] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="DynamicDayNight">Dynamic Day/Night</option>
            <option value="StudioOvercast">Studio Overcast</option>
            <option value="NightClear">Night Clear</option>
          </select>
        </label>

        <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
          <input
            type="checkbox"
            disabled={readOnly}
            aria-label="Auto Day/Night Cycle"
            checked={environment.autoAdvanceTime}
            onChange={(e) => commitEnv({ autoAdvanceTime: e.target.checked })}
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Auto Day/Night Cycle (Runtime)</span>
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[#9aa3b5]">
            <span>Time of Day (h)</span>
            <span className="font-mono tabular-nums">{effectiveHours.toFixed(2)}h</span>
          </div>
          <input
            type="range"
            min={0}
            max={23.95}
            step={0.05}
            disabled={readOnly}
            aria-label="Time of Day"
            value={effectiveHours}
            onChange={(e) => commitEnv({ timeOfDayHours: parseFloat(e.target.value) })}
            className="w-full accent-[var(--orvex-accent,#3b82f6)]"
          />
        </label>

        <div className="grid grid-cols-4 gap-1.5">
          {[
            { label: 'Dawn', hours: 6.15 },
            { label: 'Noon', hours: 12.0 },
            { label: 'Sunset', hours: 18.25 },
            { label: 'Night', hours: 23.0 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={readOnly}
              onClick={() =>
                commitEnv({
                  mode: 'DynamicDayNight',
                  timeOfDayHours: preset.hours,
                })
              }
              className="px-2 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.06] disabled:opacity-40 text-[11px] text-[#e6e9ef]"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Sun Azimuth</span>
            <BufferedNumberInput
              step={5}
              min={-180}
              max={180}
              decimals={1}
              disabled={readOnly}
              ariaLabel="Sun Azimuth"
              value={environment.sunAzimuthDeg}
              onCommit={(v) => commitEnv({ sunAzimuthDeg: v })}
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Skybox Rotation</span>
            <BufferedNumberInput
              step={5}
              min={-180}
              max={180}
              decimals={1}
              disabled={readOnly}
              ariaLabel="Skybox Rotation"
              value={environment.skyboxRotationDeg}
              onCommit={(v) => commitEnv({ skyboxRotationDeg: v })}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Skybox Intensity</span>
            <BufferedNumberInput
              step={0.05}
              min={0.1}
              max={2.0}
              decimals={2}
              disabled={readOnly}
              ariaLabel="Skybox Intensity"
              value={environment.skyboxIntensity}
              onCommit={(v) => commitEnv({ skyboxIntensity: v })}
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Cumulus Clouds</span>
            <BufferedNumberInput
              step={0.05}
              min={0}
              max={1}
              decimals={2}
              disabled={readOnly}
              ariaLabel="Cloud Coverage"
              value={environment.cloudCoverage}
              onCommit={(v) => commitEnv({ cloudCoverage: v })}
            />
          </label>
        </div>

        {!isCoreMode && (
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[#9aa3b5]">
              <span>High-Altitude Cirrus Wisps</span>
              <span className="font-mono tabular-nums">
                {(environment.cirrusCoverage ?? 0.35).toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              disabled={readOnly}
              aria-label="Cirrus Coverage"
              value={environment.cirrusCoverage ?? 0.35}
              onChange={(e) => commitEnv({ cirrusCoverage: parseFloat(e.target.value) })}
              className="w-full accent-[var(--orvex-accent,#3b82f6)]"
            />
          </label>
        )}

        {!isCoreMode && (
          <label className="block space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">HDRI Skybox (.hdr / .exr)</span>
            <select
              disabled={readOnly}
              aria-label="HDRI Skybox Asset"
              data-testid="hdri-skybox-select"
              value={environment.environmentHdriPath ?? ''}
              onChange={(e) => commitEnv({ environmentHdriPath: e.target.value })}
              className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs font-mono text-white"
            >
              <option value="">Procedural Atmosphere IBL</option>
              {hdriAssets.map((a) => (
                <option key={a.path} value={a.path}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Sun Intensity</span>
            <BufferedNumberInput
              step={0.05}
              min={0.1}
              max={2.5}
              decimals={2}
              disabled={readOnly}
              ariaLabel="Sun Intensity"
              value={environment.sunIntensityMultiplier}
              onCommit={(v) => commitEnv({ sunIntensityMultiplier: v })}
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Ambient Fill</span>
            <BufferedNumberInput
              step={0.05}
              min={0.1}
              max={2.0}
              decimals={2}
              disabled={readOnly}
              ariaLabel="Ambient Intensity"
              value={environment.ambientIntensity}
              onCommit={(v) => commitEnv({ ambientIntensity: v })}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Cloud Density</span>
            <BufferedNumberInput
              step={0.05}
              min={0}
              max={2}
              decimals={2}
              disabled={readOnly}
              ariaLabel="Cloud Density"
              value={environment.cloudDensity}
              onCommit={(v) => commitEnv({ cloudDensity: v })}
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Cloud Speed</span>
            <BufferedNumberInput
              step={0.1}
              min={0}
              max={5}
              decimals={2}
              disabled={readOnly}
              ariaLabel="Cloud Speed"
              value={environment.cloudSpeed}
              onCommit={(v) => commitEnv({ cloudSpeed: v })}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 items-end">
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Cloud Altitude (m)</span>
            <BufferedNumberInput
              step={100}
              min={400}
              max={4000}
              decimals={0}
              disabled={readOnly}
              ariaLabel="Cloud Altitude"
              value={environment.cloudAltitude}
              onCommit={(v) => commitEnv({ cloudAltitude: v })}
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Cloud Tint</span>
            <input
              type="color"
              disabled={readOnly}
              aria-label="Cloud Tint"
              value={rgbFloatToHex(environment.cloudTint)}
              onChange={(e) => commitEnv({ cloudTint: hexToRgbFloat(e.target.value) })}
              className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
            />
          </label>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={environment.useCustomAmbientColors}
            onChange={(e) => commitEnv({ useCustomAmbientColors: e.target.checked })}
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Custom Ambient Gradient (Sky / Equator / Ground)</span>
        </label>

        {environment.useCustomAmbientColors && (
          <div className="grid grid-cols-3 gap-1.5">
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">Sky</span>
              <input
                type="color"
                disabled={readOnly}
                value={rgbFloatToHex(environment.ambientSkyColor)}
                onChange={(e) => commitEnv({ ambientSkyColor: hexToRgbFloat(e.target.value) })}
                className="w-full h-6 bg-[#09090b] border border-white/10 rounded cursor-pointer"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">Equator</span>
              <input
                type="color"
                disabled={readOnly}
                value={rgbFloatToHex(environment.ambientEquatorColor)}
                onChange={(e) =>
                  commitEnv({ ambientEquatorColor: hexToRgbFloat(e.target.value) })
                }
                className="w-full h-6 bg-[#09090b] border border-white/10 rounded cursor-pointer"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">Ground</span>
              <input
                type="color"
                disabled={readOnly}
                value={rgbFloatToHex(environment.ambientGroundColor)}
                onChange={(e) =>
                  commitEnv({ ambientGroundColor: hexToRgbFloat(e.target.value) })
                }
                className="w-full h-6 bg-[#09090b] border border-white/10 rounded cursor-pointer"
              />
            </label>
          </div>
        )}
      </section>

      {/* Real-Time Shadows (CSM, PCSS & Cache) */}
      <section className="p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-xs font-semibold text-white">
            <input
              type="checkbox"
              disabled={readOnly}
              aria-label="Shadows Enabled"
              checked={environment.shadows.enabled}
              onChange={(e) => {
                const enabled = e.target.checked;
                commitEnv((prev) => ({
                  ...prev,
                  qualityPreset: isCoreMode
                    ? prev.qualityPreset === 'Low'
                      ? 'Low'
                      : 'Medium'
                    : 'Custom',
                  shadows: {
                    ...prev.shadows,
                    enabled,
                    preset: enabled
                      ? prev.shadows.preset === 'Off'
                        ? isCoreMode
                          ? 'Medium'
                          : 'High'
                        : prev.shadows.preset
                      : 'Off',
                  },
                }));
              }}
              className="accent-[var(--orvex-accent,#3b82f6)]"
            />
            <span>Real-Time Shadows</span>
          </label>
          <button
            type="button"
            disabled={readOnly}
            title="Reset Shadows"
            onClick={() =>
              commitEnv({
                qualityPreset: isCoreMode ? 'Medium' : 'Custom',
                shadows: createDefaultShadowSettings(isCoreMode ? '3DCore' : '3DHDR'),
              })
            }
            className="p-1 rounded hover:bg-white/10 text-[#8b93a5] hover:text-white disabled:opacity-40"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>

        <div className={`grid gap-1 ${isCoreMode ? 'grid-cols-3' : 'grid-cols-6'}`}>
          {(isCoreMode
            ? (['Off', 'Low', 'Medium'] as ShadowQualityPreset[])
            : (['Off', 'Low', 'Medium', 'High', 'Ultra', 'Custom'] as ShadowQualityPreset[])
          ).map((sp) => {
            const active = environment.shadows.preset === sp;
            return (
              <button
                key={sp}
                type="button"
                disabled={readOnly}
                data-testid={`shadow-preset-${sp.toLowerCase()}`}
                onClick={() =>
                  commitEnv((prev) => ({
                    ...prev,
                    qualityPreset: isCoreMode
                      ? sp === 'Low'
                        ? 'Low'
                        : 'Medium'
                      : 'Custom',
                    shadows: applyShadowPreset(
                      prev.shadows,
                      sp,
                      isCoreMode ? '3DCore' : '3DHDR',
                    ),
                  }))
                }
                style={
                  active ? { backgroundColor: 'var(--orvex-accent, #3b82f6)' } : undefined
                }
                className={`px-1 py-1 rounded text-[10px] font-medium border transition-colors disabled:opacity-40 ${
                  active
                    ? 'text-white border-transparent'
                    : 'bg-[#27272a] hover:bg-[#3f3f46] border-white/[0.07] text-[#cbd3e1]'
                }`}
              >
                {sp === 'Medium' ? (isCoreMode ? 'Medium' : 'Med') : sp === 'Custom' ? 'Cust' : sp}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Cascades</span>
            <BufferedNumberInput
              min={1}
              max={isCoreMode ? 2 : 4}
              step={1}
              decimals={0}
              disabled={readOnly || !environment.shadows.enabled}
              value={environment.shadows.cascadeCount}
              onCommit={(cascadeCount) =>
                commitEnv((prev) => ({
                  ...prev,
                  qualityPreset: isCoreMode ? 'Medium' : 'Custom',
                  shadows: {
                    ...prev.shadows,
                    preset: isCoreMode ? 'Medium' : 'Custom',
                    cascadeCount: Math.round(cascadeCount),
                  },
                }))
              }
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Resolution</span>
            <select
              disabled={readOnly}
              value={environment.shadows.resolution}
              onChange={(e) => {
                const resolution = parseInt(e.target.value, 10) || (isCoreMode ? 1024 : 2048);
                commitEnv((prev) => ({
                  ...prev,
                  qualityPreset: isCoreMode ? 'Medium' : 'Custom',
                  shadows: { ...prev.shadows, resolution },
                }));
              }}
              className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
            >
              <option value={512}>512</option>
              <option value={1024}>1024</option>
              {!isCoreMode && <option value={2048}>2048</option>}
              {!isCoreMode && <option value={4096}>4096</option>}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Max Distance</span>
            <BufferedNumberInput
              step={5}
              min={15}
              max={isCoreMode ? 65 : 250}
              decimals={1}
              disabled={readOnly}
              value={environment.shadows.maxDistance}
              onCommit={(maxDistance) =>
                commitEnv((prev) => ({
                  ...prev,
                  qualityPreset: isCoreMode ? 'Medium' : 'Custom',
                  shadows: {
                    ...prev.shadows,
                    maxDistance,
                    fadeDistance: Math.min(prev.shadows.fadeDistance, maxDistance),
                  },
                }))
              }
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Fade Distance</span>
            <BufferedNumberInput
              step={5}
              min={5}
              max={environment.shadows.maxDistance}
              decimals={1}
              disabled={readOnly}
              value={environment.shadows.fadeDistance}
              onCommit={(fadeDistance) =>
                commitEnv((prev) => ({
                  ...prev,
                  shadows: { ...prev.shadows, fadeDistance },
                }))
              }
            />
          </label>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[#9aa3b5]">
            <span>{isCoreMode ? 'Shadow Softness' : 'PCSS Penumbra Softness'}</span>
            <span className="font-mono tabular-nums">{environment.shadows.softnessPCSS.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={isCoreMode ? 0.45 : 1}
            step={0.02}
            disabled={readOnly}
            aria-label="PCSS Softness"
            value={environment.shadows.softnessPCSS}
            onChange={(e) => {
              const softnessPCSS = parseFloat(e.target.value);
              commitEnv((prev) => ({
                ...prev,
                qualityPreset: isCoreMode ? 'Medium' : 'Custom',
                shadows: { ...prev.shadows, softnessPCSS },
              }));
            }}
            className="w-full accent-[var(--orvex-accent,#3b82f6)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Depth Bias</span>
            <BufferedNumberInput
              step={0.0001}
              min={0}
              max={0.01}
              decimals={5}
              disabled={readOnly || !environment.shadows.enabled}
              value={environment.shadows.bias}
              onCommit={(bias) =>
                commitEnv((prev) => ({
                  ...prev,
                  shadows: { ...prev.shadows, preset: 'Custom', bias },
                }))
              }
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Normal Bias</span>
            <BufferedNumberInput
              step={0.005}
              min={0}
              max={0.15}
              decimals={3}
              disabled={readOnly || !environment.shadows.enabled}
              value={environment.shadows.normalBias}
              onCommit={(normalBias) =>
                commitEnv((prev) => ({
                  ...prev,
                  shadows: { ...prev.shadows, preset: 'Custom', normalBias },
                }))
              }
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-xs text-[#cfd5e0]">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={environment.shadows.contactShadows}
              onChange={(e) => {
                const contactShadows = e.target.checked;
                commitEnv((prev) => ({
                  ...prev,
                  shadows: { ...prev.shadows, contactShadows },
                }));
              }}
              className="accent-[var(--orvex-accent,#3b82f6)]"
            />
            <span>Contact Shadows</span>
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={environment.shadows.frustumCulling}
              onChange={(e) => {
                const frustumCulling = e.target.checked;
                commitEnv((prev) => ({
                  ...prev,
                  shadows: { ...prev.shadows, frustumCulling },
                }));
              }}
              className="accent-[var(--orvex-accent,#3b82f6)]"
            />
            <span>Frustum Culling</span>
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={environment.shadows.staticCacheEnabled}
              onChange={(e) => {
                const staticCacheEnabled = e.target.checked;
                commitEnv((prev) => ({
                  ...prev,
                  shadows: { ...prev.shadows, staticCacheEnabled },
                }));
              }}
              className="accent-[var(--orvex-accent,#3b82f6)]"
            />
            <span>Static Shadow Cache</span>
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={environment.shadows.dynamicResolutionScale}
              onChange={(e) => {
                const dynamicResolutionScale = e.target.checked;
                commitEnv((prev) => ({
                  ...prev,
                  shadows: { ...prev.shadows, dynamicResolutionScale },
                }));
              }}
              className="accent-[var(--orvex-accent,#3b82f6)]"
            />
            <span>Dynamic Res Scale</span>
          </label>
          <label className="flex items-center gap-1.5 col-span-2 pt-1 border-t border-white/[0.06]">
            <input
              type="checkbox"
              disabled={readOnly}
              data-testid="shadow-crisp-mode-toggle"
              checked={environment.shadows.crispMode !== false}
              onChange={(e) => {
                const crispMode = e.target.checked;
                commitEnv((prev) => ({
                  ...prev,
                  qualityPreset: isCoreMode
                    ? prev.qualityPreset === 'Low'
                      ? 'Low'
                      : 'Medium'
                    : 'Custom',
                  shadows: {
                    ...prev.shadows,
                    crispMode,
                    softnessPCSS: crispMode ? Math.min(prev.shadows.softnessPCSS, 0.35) : prev.shadows.softnessPCSS,
                  },
                }));
              }}
              className="accent-[var(--orvex-accent,#3b82f6)]"
            />
            <span className="font-medium text-white">
              {isCoreMode ? 'Crisp Shadows (Sharp Bounds)' : 'Crisp HDR Shadows (Sharp Cascade Bounds)'}
            </span>
          </label>
        </div>
      </section>

      {/* HDR, Tone Mapping, Bloom, GI, SSAO, SSR & Color Grading */}
      <section className="p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-white">
            {isCoreMode ? 'Exposure & Color Grading' : 'HDR, Tone Mapping & GI'}
          </h3>
          <button
            type="button"
            disabled={readOnly}
            title="Reset Post-Processing"
            onClick={() =>
              commitEnv({
                qualityPreset: isCoreMode ? 'Medium' : 'Custom',
                exposure: isCoreMode ? 0.95 : 1.02,
                postProcess: createDefaultPostProcessSettings(isCoreMode ? '3DCore' : '3DHDR'),
              })
            }
            className="p-1 rounded hover:bg-white/10 text-[#8b93a5] hover:text-white disabled:opacity-40"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>

        {!isCoreMode && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2 items-end">
              <label className="space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Render Pipeline</span>
                <select
                  disabled={readOnly}
                  aria-label="Render Pipeline Mode"
                  data-testid="inspector-lighting-mode-select"
                  value={environment.postProcess.lightingMode ?? (environment.postProcess.hdrEnabled ? 'AdvancedHDR' : 'Standard')}
                  onChange={(e) => {
                    const nextMode = e.target.value as 'Standard' | 'AdvancedHDR';
                    commitEnv((prev) => ({
                      ...prev,
                      qualityPreset:
                        nextMode === 'AdvancedHDR' &&
                        (prev.qualityPreset === 'Low' || prev.qualityPreset === 'Medium')
                          ? 'Custom'
                          : prev.qualityPreset,
                      postProcess: {
                        ...prev.postProcess,
                        lightingMode: nextMode,
                        hdrEnabled: nextMode === 'AdvancedHDR',
                      },
                    }));
                  }}
                  className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="AdvancedHDR">Advanced HDR (16-bit)</option>
                  <option value="Standard">Standard Forward</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Tone Mapper</span>
                <select
                  disabled={readOnly}
                  aria-label="Tone Mapping Mode"
                  value={environment.postProcess.toneMappingMode}
                  onChange={(e) => {
                    const toneMappingMode = e.target.value as ToneMappingMode;
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, toneMappingMode },
                    }));
                  }}
                  className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="ACES">ACES Filmic</option>
                  <option value="AgX">AgX Cinematic</option>
                  <option value="Neutral">Khronos Neutral</option>
                </select>
              </label>
            </div>
            <div className="flex items-center gap-3 text-xs text-[#cfd5e0]">
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={environment.postProcess.hdrEnabled}
                  onChange={(e) => {
                    const hdrEnabled = e.target.checked;
                    commitEnv((prev) => ({
                      ...prev,
                      qualityPreset:
                        hdrEnabled &&
                        (prev.qualityPreset === 'Low' || prev.qualityPreset === 'Medium')
                          ? 'Custom'
                          : prev.qualityPreset,
                      postProcess: {
                        ...prev.postProcess,
                        hdrEnabled,
                        lightingMode: hdrEnabled ? 'AdvancedHDR' : 'Standard',
                      },
                    }));
                  }}
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>HDR</span>
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={environment.postProcess.bloomEnabled}
                  onChange={(e) => {
                    const bloomEnabled = e.target.checked;
                    commitEnv((prev) => ({
                      ...prev,
                      qualityPreset: 'Custom',
                      postProcess: {
                        ...prev.postProcess,
                        bloomEnabled,
                        bloomIntensity:
                          bloomEnabled && prev.postProcess.bloomIntensity <= 0
                            ? 0.07
                            : prev.postProcess.bloomIntensity,
                      },
                    }));
                  }}
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>Bloom</span>
              </label>
            </div>
          </div>
        )}

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[#9aa3b5]">
            <span>
              {isCoreMode
                ? 'Exposure (Standard)'
                : `Exposure (${environment.postProcess.toneMappingMode})`}
            </span>
            <span className="font-mono tabular-nums">{environment.exposure.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0.4}
            max={2.5}
            step={0.05}
            disabled={readOnly}
            aria-label="Exposure"
            value={environment.exposure}
            onChange={(e) => commitEnv({ exposure: parseFloat(e.target.value) })}
            className="w-full accent-[var(--orvex-accent,#3b82f6)]"
          />
        </label>

        {!isCoreMode && (
          <>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[#9aa3b5]">
                <span>Bloom Intensity</span>
                <span className="font-mono tabular-nums">
                  {environment.postProcess.bloomIntensity.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1.8}
                step={0.02}
                disabled={readOnly || !environment.postProcess.bloomEnabled}
                value={environment.postProcess.bloomIntensity}
                onChange={(e) => {
                  const bloomIntensity = parseFloat(e.target.value);
                  commitEnv((prev) => ({
                    ...prev,
                    qualityPreset: 'Custom',
                    postProcess: { ...prev.postProcess, bloomIntensity },
                  }));
                }}
                className="w-full accent-[var(--orvex-accent,#3b82f6)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[#9aa3b5]">
                <span>Real-Time GI Strength</span>
                <span className="font-mono tabular-nums">
                  {environment.postProcess.giStrength.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                disabled={readOnly}
                value={environment.postProcess.giStrength}
                onChange={(e) => {
                  const giStrength = parseFloat(e.target.value);
                  commitEnv((prev) => ({
                    ...prev,
                    qualityPreset: 'Custom',
                    postProcess: { ...prev.postProcess, giStrength },
                  }));
                }}
                className="w-full accent-[var(--orvex-accent,#3b82f6)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[#9aa3b5]">
                <span>Sun Light Shafts</span>
                <span className="font-mono tabular-nums">
                  {environment.postProcess.lightShaftsIntensity.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1.2}
                step={0.05}
                disabled={readOnly}
                value={environment.postProcess.lightShaftsIntensity}
                onChange={(e) => {
                  const lightShaftsIntensity = parseFloat(e.target.value);
                  commitEnv((prev) => ({
                    ...prev,
                    postProcess: { ...prev.postProcess, lightShaftsIntensity },
                  }));
                }}
                className="w-full accent-[var(--orvex-accent,#3b82f6)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Bloom Threshold</span>
                <BufferedNumberInput
                  step={0.05}
                  min={0.5}
                  max={3}
                  decimals={2}
                  disabled={readOnly || !environment.postProcess.bloomEnabled}
                  value={environment.postProcess.bloomThreshold}
                  onCommit={(bloomThreshold) =>
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, bloomThreshold },
                    }))
                  }
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Bloom Scatter</span>
                <BufferedNumberInput
                  step={0.05}
                  min={0}
                  max={1}
                  decimals={2}
                  disabled={readOnly || !environment.postProcess.bloomEnabled}
                  value={environment.postProcess.bloomScatter}
                  onCommit={(bloomScatter) =>
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, bloomScatter },
                    }))
                  }
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="flex items-center gap-1.5 text-[11px] text-[#9aa3b5]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={environment.postProcess.ssaoEnabled}
                    onChange={(e) => {
                      const ssaoEnabled = e.target.checked;
                      commitEnv((prev) => ({
                        ...prev,
                        qualityPreset: 'Custom',
                        postProcess: {
                          ...prev.postProcess,
                          ssaoEnabled,
                          ssaoIntensity:
                            ssaoEnabled && prev.postProcess.ssaoIntensity <= 0
                              ? 0.52
                              : prev.postProcess.ssaoIntensity,
                        },
                      }));
                    }}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>SSAO</span>
                </label>
                <BufferedNumberInput
                  step={0.05}
                  min={0}
                  max={2}
                  decimals={2}
                  disabled={readOnly || !environment.postProcess.ssaoEnabled}
                  value={environment.postProcess.ssaoIntensity}
                  onCommit={(ssaoIntensity) =>
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, ssaoIntensity },
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="flex items-center gap-1.5 text-[11px] text-[#9aa3b5]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={environment.postProcess.ssrEnabled}
                    onChange={(e) => {
                      const ssrEnabled = e.target.checked;
                      commitEnv((prev) => ({
                        ...prev,
                        qualityPreset: 'Custom',
                        postProcess: {
                          ...prev.postProcess,
                          ssrEnabled,
                          ssrIntensity:
                            ssrEnabled && prev.postProcess.ssrIntensity <= 0
                              ? 0.22
                              : prev.postProcess.ssrIntensity,
                        },
                      }));
                    }}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>SSR Reflections</span>
                </label>
                <BufferedNumberInput
                  step={0.05}
                  min={0}
                  max={1}
                  decimals={2}
                  disabled={readOnly || !environment.postProcess.ssrEnabled}
                  value={environment.postProcess.ssrIntensity}
                  onCommit={(ssrIntensity) =>
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, ssrIntensity },
                    }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-white/[0.06]">
              <div className="space-y-1">
                <label className="flex items-center gap-1 text-[10px] text-[#9aa3b5]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(environment.postProcess.vignetteEnabled)}
                    onChange={(e) => {
                      const vignetteEnabled = e.target.checked;
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, vignetteEnabled },
                      }));
                    }}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Vignette</span>
                </label>
                <BufferedNumberInput
                  step={0.05}
                  min={0}
                  max={0.8}
                  decimals={2}
                  disabled={readOnly || !environment.postProcess.vignetteEnabled}
                  value={environment.postProcess.vignetteIntensity ?? 0.2}
                  onCommit={(vignetteIntensity) =>
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, vignetteIntensity },
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="flex items-center gap-1 text-[10px] text-[#9aa3b5]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(environment.postProcess.chromaticAberrationEnabled)}
                    onChange={(e) => {
                      const chromaticAberrationEnabled = e.target.checked;
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, chromaticAberrationEnabled },
                      }));
                    }}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Chrom. Abb.</span>
                </label>
                <BufferedNumberInput
                  step={0.05}
                  min={0}
                  max={1}
                  decimals={2}
                  disabled={readOnly || !environment.postProcess.chromaticAberrationEnabled}
                  value={environment.postProcess.chromaticAberration ?? 0.15}
                  onCommit={(chromaticAberration) =>
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, chromaticAberration },
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="flex items-center gap-1 text-[10px] text-[#9aa3b5]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(environment.postProcess.filmGrainEnabled)}
                    onChange={(e) => {
                      const filmGrainEnabled = e.target.checked;
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, filmGrainEnabled },
                      }));
                    }}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Film Grain</span>
                </label>
                <BufferedNumberInput
                  step={0.02}
                  min={0}
                  max={0.4}
                  decimals={2}
                  disabled={readOnly || !environment.postProcess.filmGrainEnabled}
                  value={environment.postProcess.filmGrainIntensity ?? 0.06}
                  onCommit={(filmGrainIntensity) =>
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, filmGrainIntensity },
                    }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/[0.06] text-[10px] text-[#cfd5e0]">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={Boolean(environment.postProcess.dofEnabled)}
                  onChange={(e) => {
                    const dofEnabled = e.target.checked;
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, dofEnabled },
                    }));
                  }}
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>Depth of Field</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={Boolean(environment.postProcess.ssgiEnabled)}
                  onChange={(e) => {
                    const ssgiEnabled = e.target.checked;
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, ssgiEnabled },
                    }));
                  }}
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>SSGI Indirect</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={Boolean(environment.postProcess.voxelGiEnabled)}
                  onChange={(e) => {
                    const voxelGiEnabled = e.target.checked;
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, voxelGiEnabled },
                    }));
                  }}
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>Voxel GI Grid</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={Boolean(environment.postProcess.motionBlurEnabled)}
                  onChange={(e) => {
                    const motionBlurEnabled = e.target.checked;
                    commitEnv((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, motionBlurEnabled },
                    }));
                  }}
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>Motion Blur</span>
              </label>
            </div>

            {(environment.postProcess.ssgiEnabled ||
              environment.postProcess.dofEnabled ||
              environment.postProcess.ssrEnabled ||
              environment.postProcess.voxelGiEnabled ||
              environment.postProcess.motionBlurEnabled) && (
              <div className="space-y-1.5 pt-1">
                <div className="grid grid-cols-3 gap-1.5">
                  <label className="space-y-0.5">
                    <span className="block text-[10px] text-[#9aa3b5]">SSGI Int</span>
                    <BufferedNumberInput
                      step={0.05}
                      min={0}
                      max={1}
                      decimals={2}
                      disabled={readOnly || !environment.postProcess.ssgiEnabled}
                      value={environment.postProcess.ssgiIntensity ?? 0.35}
                      onCommit={(ssgiIntensity) =>
                        commitEnv((prev) => ({
                          ...prev,
                          postProcess: { ...prev.postProcess, ssgiIntensity },
                        }))
                      }
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="block text-[10px] text-[#9aa3b5]">DoF f-stop</span>
                    <BufferedNumberInput
                      step={0.2}
                      min={0.8}
                      max={16}
                      decimals={1}
                      disabled={readOnly || !environment.postProcess.dofEnabled}
                      value={environment.postProcess.dofAperture ?? 2.8}
                      onCommit={(dofAperture) =>
                        commitEnv((prev) => ({
                          ...prev,
                          postProcess: { ...prev.postProcess, dofAperture },
                        }))
                      }
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="block text-[10px] text-[#9aa3b5]">Bokeh Disc</span>
                    <BufferedNumberInput
                      step={0.05}
                      min={0}
                      max={2}
                      decimals={2}
                      disabled={readOnly || !environment.postProcess.dofEnabled}
                      value={environment.postProcess.dofBokehStrength ?? 0.65}
                      onCommit={(dofBokehStrength) =>
                        commitEnv((prev) => ({
                          ...prev,
                          postProcess: { ...prev.postProcess, dofBokehStrength },
                        }))
                      }
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <label className="space-y-0.5">
                    <span className="block text-[10px] text-[#9aa3b5]">SSR Rough Cutoff</span>
                    <BufferedNumberInput
                      step={0.05}
                      min={0.05}
                      max={1}
                      decimals={2}
                      disabled={readOnly || !environment.postProcess.ssrEnabled}
                      value={environment.postProcess.ssrRoughnessCutoff ?? 0.55}
                      onCommit={(ssrRoughnessCutoff) =>
                        commitEnv((prev) => ({
                          ...prev,
                          postProcess: { ...prev.postProcess, ssrRoughnessCutoff },
                        }))
                      }
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="block text-[10px] text-[#9aa3b5]">Blur Str</span>
                    <BufferedNumberInput
                      step={0.05}
                      min={0}
                      max={1}
                      decimals={2}
                      disabled={readOnly || !environment.postProcess.motionBlurEnabled}
                      value={environment.postProcess.motionBlurStrength ?? 0.35}
                      onCommit={(motionBlurStrength) =>
                        commitEnv((prev) => ({
                          ...prev,
                          postProcess: { ...prev.postProcess, motionBlurStrength },
                        }))
                      }
                    />
                  </label>
                </div>

                {environment.postProcess.voxelGiEnabled && (
                  <div className="grid grid-cols-3 gap-1.5 items-end pt-1 border-t border-white/[0.06]">
                    <label className="space-y-0.5">
                      <span className="block text-[10px] text-[#9aa3b5]">GI Res</span>
                      <BufferedNumberInput
                        step={2}
                        min={6}
                        max={24}
                        decimals={0}
                        disabled={readOnly}
                        value={environment.postProcess.voxelGiResolution ?? 12}
                        onCommit={(voxelGiResolution) =>
                          commitEnv((prev) => ({
                            ...prev,
                            postProcess: { ...prev.postProcess, voxelGiResolution: Math.round(voxelGiResolution) },
                          }))
                        }
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="block text-[10px] text-[#9aa3b5]">GI Bounds (m)</span>
                      <BufferedNumberInput
                        step={2}
                        min={12}
                        max={80}
                        decimals={0}
                        disabled={readOnly}
                        value={environment.postProcess.voxelGiBounds ?? 32}
                        onCommit={(voxelGiBounds) =>
                          commitEnv((prev) => ({
                            ...prev,
                            postProcess: { ...prev.postProcess, voxelGiBounds },
                          }))
                        }
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="rebake-voxel-gi-btn"
                      onClick={() => onBakeVoxelGi?.()}
                      className="px-2 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-[10px] font-semibold text-amber-200 whitespace-nowrap"
                    >
                      Rebake Voxel GI
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Next-Gen Rendering */}
            <div className="pt-2 border-t border-white/[0.06] space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9aa3b5]">
                Next-Gen Rendering
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[10px] text-[#cfd5e0]">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(environment.postProcess.taaEnabled)}
                    onChange={(e) => {
                      const taaEnabled = e.target.checked;
                      commitEnv((prev) => ({
                        ...prev,
                        qualityPreset: 'Custom',
                        postProcess: {
                          ...prev.postProcess,
                          taaEnabled,
                          antiAliasing: taaEnabled ? 'TAA' : 'FXAA',
                        },
                      }));
                    }}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>TAA Temporal AA</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={environment.postProcess.volumetricFogEnabled ?? true}
                    onChange={(e) => {
                      const volumetricFogEnabled = e.target.checked;
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, volumetricFogEnabled },
                      }));
                    }}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Volumetric Fog</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={environment.postProcess.contactShadowsEnabled ?? true}
                    onChange={(e) => {
                      const contactShadowsEnabled = e.target.checked;
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, contactShadowsEnabled },
                      }));
                    }}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Contact Shadows</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={environment.postProcess.gpuOcclusionCulling ?? true}
                    onChange={(e) => {
                      const gpuOcclusionCulling = e.target.checked;
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, gpuOcclusionCulling },
                      }));
                    }}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>GPU Occlusion Cull</span>
                </label>
                <label className="flex items-center gap-1.5 col-span-2">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(environment.postProcess.dynamicResolutionEnabled)}
                    onChange={(e) => {
                      const dynamicResolutionEnabled = e.target.checked;
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, dynamicResolutionEnabled },
                      }));
                    }}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Dynamic Resolution Scaler</span>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">TAA Blend</span>
                  <BufferedNumberInput
                    step={0.02}
                    min={0.5}
                    max={0.96}
                    decimals={2}
                    disabled={readOnly || !environment.postProcess.taaEnabled}
                    value={environment.postProcess.taaBlendFactor ?? 0.88}
                    onCommit={(taaBlendFactor) =>
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, taaBlendFactor },
                      }))
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">TAA Jitter</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={1.5}
                    decimals={2}
                    disabled={readOnly || !environment.postProcess.taaEnabled}
                    value={environment.postProcess.taaJitterScale ?? 0.85}
                    onCommit={(taaJitterScale) =>
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, taaJitterScale },
                      }))
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Fog Steps</span>
                  <BufferedNumberInput
                    step={2}
                    min={4}
                    max={24}
                    decimals={0}
                    disabled={readOnly || !(environment.postProcess.volumetricFogEnabled ?? true)}
                    value={environment.postProcess.volumetricFogSteps ?? 14}
                    onCommit={(volumetricFogSteps) =>
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, volumetricFogSteps: Math.round(volumetricFogSteps) },
                      }))
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Contact Len</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0.05}
                    max={1.5}
                    decimals={2}
                    disabled={readOnly || !(environment.postProcess.contactShadowsEnabled ?? true)}
                    value={environment.postProcess.contactShadowLength ?? 0.35}
                    onCommit={(contactShadowLength) =>
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, contactShadowLength },
                      }))
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Min Scale</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0.5}
                    max={0.95}
                    decimals={2}
                    disabled={readOnly || !environment.postProcess.dynamicResolutionEnabled}
                    value={environment.postProcess.dynamicResolutionMin ?? 0.65}
                    onCommit={(dynamicResolutionMin) =>
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, dynamicResolutionMin },
                      }))
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Target ms</span>
                  <BufferedNumberInput
                    step={0.5}
                    min={8}
                    max={33.3}
                    decimals={1}
                    disabled={readOnly || !environment.postProcess.dynamicResolutionEnabled}
                    value={environment.postProcess.targetFrameMs ?? 16.67}
                    onCommit={(targetFrameMs) =>
                      commitEnv((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, targetFrameMs },
                      }))
                    }
                  />
                </label>
              </div>
            </div>

            {onBakeLightmaps && (
              <div className="pt-1.5 border-t border-white/[0.06]">
                <button
                  type="button"
                  disabled={readOnly}
                  data-testid="bake-lightmaps-btn"
                  onClick={onBakeLightmaps}
                  className="w-full px-2.5 py-1.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-[11px] font-semibold text-sky-200 disabled:opacity-40"
                >
                  Bake Static Scene Lightmaps (Async Worker)
                </button>
              </div>
            )}
          </>
        )}

        <div className="grid grid-cols-4 gap-1.5">
          <label className="space-y-1">
            <span className="block text-[10px] text-[#9aa3b5]">Saturation</span>
            <BufferedNumberInput
              step={0.05}
              min={0}
              max={2}
              decimals={2}
              disabled={readOnly}
              value={environment.postProcess.colorSaturation}
              onCommit={(colorSaturation) =>
                commitEnv((prev) => ({
                  ...prev,
                  postProcess: { ...prev.postProcess, colorSaturation },
                }))
              }
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] text-[#9aa3b5]">Contrast</span>
            <BufferedNumberInput
              step={0.05}
              min={0.5}
              max={2}
              decimals={2}
              disabled={readOnly}
              value={environment.postProcess.colorContrast}
              onCommit={(colorContrast) =>
                commitEnv((prev) => ({
                  ...prev,
                  postProcess: { ...prev.postProcess, colorContrast },
                }))
              }
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] text-[#9aa3b5]">Gamma</span>
            <BufferedNumberInput
              step={0.05}
              min={0.6}
              max={1.6}
              decimals={2}
              disabled={readOnly}
              ariaLabel="Color Gamma"
              value={environment.postProcess.colorGamma}
              onCommit={(colorGamma) =>
                commitEnv((prev) => ({
                  ...prev,
                  postProcess: { ...prev.postProcess, colorGamma },
                }))
              }
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] text-[#9aa3b5]">Temp</span>
            <BufferedNumberInput
              step={0.05}
              min={-1}
              max={1}
              decimals={2}
              disabled={readOnly}
              value={environment.postProcess.colorTemperature}
              onCommit={(colorTemperature) =>
                commitEnv((prev) => ({
                  ...prev,
                  postProcess: { ...prev.postProcess, colorTemperature },
                }))
              }
            />
          </label>
        </div>
      </section>

      {/* Weather, Wind & Ocean Water */}
      <section className="p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-white">Weather, Wind & Ocean Water</h3>
          <button
            type="button"
            disabled={readOnly}
            title="Reset Weather & Water"
            onClick={() => {
              const def = createDefaultEnvironmentSettings(isCoreMode ? '3DCore' : '3DHDR');
              commitEnv({
                fogEnabled: def.fogEnabled,
                fogDensity: def.fogDensity,
                fogHeightFalloff: def.fogHeightFalloff,
                volumetricFogStrength: def.volumetricFogStrength,
                weather: def.weather,
                weatherIntensity: def.weatherIntensity,
                windSpeed: def.windSpeed,
                water: createDefaultWaterSettings(),
              });
            }}
            className="p-1 rounded hover:bg-white/10 text-[#8b93a5] hover:text-white disabled:opacity-40"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Weather</span>
            <select
              disabled={readOnly}
              aria-label="Weather Type"
              value={environment.weather}
              onChange={(e) => {
                const nextWeather = e.target.value as WeatherType;
                commitEnv((prev) => ({
                  ...prev,
                  weather: nextWeather,
                  weatherIntensity:
                    nextWeather === 'Clear'
                      ? 0
                      : Math.max(0.55, prev.weatherIntensity || 0.7),
                }));
              }}
              className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
            >
              <option value="Clear">Clear</option>
              <option value="Rain">Rain</option>
              <option value="Snow">Snow</option>
              <option value="Storm">Storm</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#9aa3b5]">Wind Speed</span>
            <BufferedNumberInput
              step={0.5}
              min={0}
              max={25}
              decimals={1}
              disabled={readOnly}
              value={environment.windSpeed}
              onCommit={(windSpeed) => commitEnv({ windSpeed })}
            />
          </label>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[#9aa3b5]">
            <span>Weather Intensity</span>
            <span className="font-mono tabular-nums">{environment.weatherIntensity.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            disabled={readOnly}
            aria-label="Weather Intensity"
            value={environment.weatherIntensity}
            onChange={(e) => commitEnv({ weatherIntensity: parseFloat(e.target.value) })}
            className="w-full accent-[var(--orvex-accent,#3b82f6)]"
          />
        </label>

        <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
          <input
            type="checkbox"
            disabled={readOnly}
            aria-label="Fog Enabled"
            checked={environment.fogEnabled}
            onChange={(e) => commitEnv({ fogEnabled: e.target.checked })}
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>{isCoreMode ? 'Horizon Fog' : 'Volumetric Horizon Fog'}</span>
        </label>

        {environment.fogEnabled && (
          <div className={`grid ${isCoreMode ? 'grid-cols-2' : 'grid-cols-3'} gap-2`}>
            <label className="space-y-1">
              <span className="block text-[11px] text-[#9aa3b5]">Fog Density</span>
              <BufferedNumberInput
                step={0.002}
                min={0}
                max={0.08}
                decimals={3}
                disabled={readOnly}
                ariaLabel="Fog Density"
                value={environment.fogDensity}
                onCommit={(fogDensity) => commitEnv({ fogDensity })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] text-[#9aa3b5]">Height Falloff</span>
              <BufferedNumberInput
                step={0.02}
                min={0.01}
                max={1}
                decimals={2}
                disabled={readOnly}
                ariaLabel="Fog Height Falloff"
                value={environment.fogHeightFalloff}
                onCommit={(fogHeightFalloff) => commitEnv({ fogHeightFalloff })}
              />
            </label>
            {!isCoreMode && (
              <>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Horizon Glow</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    ariaLabel="Volumetric Glow"
                    value={environment.volumetricFogStrength}
                    onCommit={(volumetricFogStrength) => commitEnv({ volumetricFogStrength })}
                  />
                </label>
                <label className="space-y-1 col-span-3">
                  <div className="flex justify-between text-[11px] text-[#9aa3b5]">
                    <span>Mie Fog Anisotropy (Light Shafts)</span>
                    <span className="font-mono tabular-nums">
                      {(environment.fogAnisotropy ?? 0.55).toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-0.3}
                    max={0.95}
                    step={0.05}
                    disabled={readOnly}
                    aria-label="Fog Anisotropy"
                    value={environment.fogAnisotropy ?? 0.55}
                    onChange={(e) => commitEnv({ fogAnisotropy: parseFloat(e.target.value) })}
                    className="w-full accent-[var(--orvex-accent,#3b82f6)]"
                  />
                </label>
              </>
            )}
          </div>
        )}

        <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={environment.water.enabled}
            onChange={(e) => {
              const enabled = e.target.checked;
              commitEnv((prev) => ({
                ...prev,
                water: { ...prev.water, enabled },
              }));
            }}
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Gerstner Ocean Water</span>
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[#9aa3b5]">
            <span>Wave Amplitude</span>
            <span className="font-mono tabular-nums">{environment.water.waveAmplitude.toFixed(2)}m</span>
          </div>
          <input
            type="range"
            min={0}
            max={0.8}
            step={0.02}
            disabled={readOnly || !environment.water.enabled}
            value={environment.water.waveAmplitude}
            onChange={(e) => {
              const waveAmplitude = parseFloat(e.target.value);
              commitEnv((prev) => ({
                ...prev,
                water: { ...prev.water, waveAmplitude },
              }));
            }}
            className="w-full accent-[var(--orvex-accent,#3b82f6)]"
          />
        </label>

        {environment.water.enabled && (
          <div className="grid grid-cols-3 gap-1.5">
            <label className="space-y-0.5">
              <span className="block text-[10px] text-[#9aa3b5]">Level</span>
              <BufferedNumberInput
                step={0.1}
                min={-10}
                max={10}
                decimals={2}
                disabled={readOnly}
                ariaLabel="Water Level"
                value={environment.water.waterLevel}
                onCommit={(waterLevel) =>
                  commitEnv((prev) => ({ ...prev, water: { ...prev.water, waterLevel } }))
                }
              />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] text-[#9aa3b5]">Clarity</span>
              <BufferedNumberInput
                step={0.05}
                min={0}
                max={1}
                decimals={2}
                disabled={readOnly}
                ariaLabel="Water Clarity"
                value={environment.water.waterClarity}
                onCommit={(waterClarity) =>
                  commitEnv((prev) => ({ ...prev, water: { ...prev.water, waterClarity } }))
                }
              />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] text-[#9aa3b5]">Foam</span>
              <BufferedNumberInput
                step={0.05}
                min={0}
                max={1.5}
                decimals={2}
                disabled={readOnly}
                ariaLabel="Water Foam"
                value={environment.water.foamStrength}
                onCommit={(foamStrength) =>
                  commitEnv((prev) => ({ ...prev, water: { ...prev.water, foamStrength } }))
                }
              />
            </label>
          </div>
        )}
      </section>
    </div>
  );
};
