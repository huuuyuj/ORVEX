import React, { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  Bookmark,
  Code2,
  Cpu,
  Layout,
  Navigation,
  Package,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
} from 'lucide-react';
import { AUDIO_MIXER_GROUPS, OrvexAudioRuntime, REVERB_PRESET_DEFAULTS } from '../engine/audio';
import { CSharpDiagnostic, CSharpRuntime } from '../engine/csharpRuntime';
import {
  applyCinematicProfile,
  applyQualityPreset,
  applyShadowPreset,
  CinematicProfileName,
  clampEnvironmentSettings,
  createDefaultEnvironmentSettings,
  createDefaultPostProcessSettings,
  createDefaultShadowSettings,
  createDefaultWaterSettings,
  evaluateEnvironment,
  formatTimeOfDay,
  kelvinToRgb,
} from '../engine/environment';
import {
  MATERIAL_PRESETS,
  applyMaterialPresetToMeshRenderer,
  findMaterialPreset,
} from '../engine/materialPresets';
import { buildAutoLodGroupComponent, buildBasePrimitiveGeometry } from '../engine/meshLod';
import { createDefaultComponent, sanitizeEntityData } from '../engine/sceneOps';
import {
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  TerrainBrushMode,
  TerrainBrushSettings,
  TerrainSplatLayer,
  createInitialTerrainHeightmap,
  createInitialTerrainSplatmap,
} from '../engine/terrainBrush';
import {
  AnimationCurveMode,
  AssetEntry,
  AudioMixerGroup,
  BlendTreeMode,
  BodyType,
  ColliderShape,
  ComponentKey,
  EntityData,
  EnvironmentSettings,
  FoliageKind,
  JointType,
  ParticleBlendMode,
  ParticleEmitterShape,
  PrimitiveMeshType,
  QualityPreset,
  ReverbPreset,
  ScriptAssetFile,
  ShadowQualityPreset,
  SkyMode,
  ToneMappingMode,
  UIAnchorPreset,
  UICanvasRenderMode,
  UICanvasScaleMode,
  WeatherType,
  UIElementKind,
  Vec3,
  Vec4,
} from '../engine/types';
import type { UiTemplateKitId } from '../engine/uiLayout';

interface InspectorPanelProps {
  entity: EntityData | null;
  allEntities: EntityData[];
  environment: EnvironmentSettings;
  isCoreMode?: boolean;
  runtimeTimeOfDayHours?: number | null;
  readOnly: boolean;
  width?: number;
  activeTab: 'entity' | 'environment' | 'script';
  onChangeTab: (tab: 'entity' | 'environment' | 'script') => void;
  scripts: ScriptAssetFile[];
  selectedScriptName: string;
  csharpRuntime: CSharpRuntime;
  assetEntries?: AssetEntry[];
  jumpToScriptLine?: { filename: string; line: number; token: number } | null;
  onOpenTimeline?: () => void;
  onOpenLightingDebugger?: () => void;
  onOpenCSharpWorkspace?: (filename?: string) => void;
  onSelectScriptName: (filename: string) => void;
  onSaveAndCompileScript: (filename: string, content: string) => {
    success: boolean;
    className: string;
    diagnostics: CSharpDiagnostic[];
  };
  onUpdateEntity: (updated: EntityData) => void;
  onReparentEntity: (childId: string, newParentId: string | null) => void;
  onUpdateEnvironment: (
    patchOrUpdater:
      | Partial<EnvironmentSettings>
      | ((prev: EnvironmentSettings) => EnvironmentSettings),
  ) => void;
  terrainBrush?: TerrainBrushSettings;
  onChangeTerrainBrush?: (patch: Partial<TerrainBrushSettings>) => void;
  onRevertPrefab?: (entityId: string) => void;
  onBakeNavMesh?: () => void;
  onBakeVoxelGi?: () => void;
  onSpawnUiTemplate?: (templateId: UiTemplateKitId) => void;
  className?: string;
}

function rgbFloatToHex(rgb: [number, number, number]): string {
  const toByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(rgb[0])}${toByte(rgb[1])}${toByte(rgb[2])}`;
}

function hexToRgbFloat(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [1, 1, 1];
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

const BufferedNumberInput: React.FC<{
  value: number;
  disabled?: boolean;
  step?: number;
  min?: number;
  max?: number;
  decimals?: number;
  ariaLabel?: string;
  title?: string;
  className?: string;
  onCommit: (next: number) => void;
}> = ({
  value,
  disabled,
  step = 0.1,
  min,
  max,
  decimals = 3,
  ariaLabel,
  title,
  className,
  onCommit,
}) => {
  const formatVal = (v: number) => String(Number(v.toFixed(decimals)));
  const [draft, setDraft] = useState<string>(() => formatVal(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatVal(value));
    }
  }, [value, focused]);

  const clampNum = (n: number) => {
    let out = n;
    if (min !== undefined) out = Math.max(min, out);
    if (max !== undefined) out = Math.min(max, out);
    return out;
  };

  return (
    <input
      type="number"
      step={step}
      min={min}
      max={max}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      value={focused ? draft : formatVal(value)}
      onFocus={() => {
        setFocused(true);
        setDraft(formatVal(value));
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw === '' || raw === '-' || raw.endsWith('.')) return;
        const parsed = parseFloat(raw);
        if (Number.isFinite(parsed)) {
          onCommit(clampNum(parsed));
        }
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = parseFloat(draft);
        if (Number.isFinite(parsed)) {
          const clamped = clampNum(parsed);
          setDraft(formatVal(clamped));
          onCommit(clamped);
        } else {
          setDraft(formatVal(value));
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className={
        className ??
        'w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-[#3b82f6]/60'
      }
    />
  );
};

const AXIS_STYLES = [
  { axis: 'X', color: 'text-[#ef4444]' },
  { axis: 'Y', color: 'text-[#22c55e]' },
  { axis: 'Z', color: 'text-[#3b82f6]' },
] as const;

const Vec3Input: React.FC<{
  label: string;
  value: Vec3;
  disabled: boolean;
  step?: number;
  min?: number;
  onChange: (next: Vec3) => void;
}> = ({ label, value, disabled, step = 0.1, min, onChange }) => {
  return (
    <div className="space-y-1">
      <span className="block text-[11px] text-[#9aa3b5]">{label}</span>
      <div className="grid grid-cols-3 gap-1">
        {AXIS_STYLES.map(({ axis, color }, idx) => (
          <label
            key={axis}
            className="flex items-center bg-[#09090b] border border-white/[0.08] focus-within:border-[#3b82f6]/60 rounded px-1.5 py-1 gap-1"
          >
            <span className={`text-[10px] font-mono font-semibold ${color}`}>{axis}</span>
            <BufferedNumberInput
              step={step}
              min={min}
              disabled={disabled}
              ariaLabel={`${label} ${axis}`}
              value={value[idx]}
              onCommit={(num) => {
                const copy: Vec3 = [value[0], value[1], value[2]];
                copy[idx] = num;
                onChange(copy);
              }}
              className="w-full bg-transparent text-xs font-mono tabular-nums text-white focus:outline-none min-w-0"
            />
          </label>
        ))}
      </div>
    </div>
  );
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  entity,
  allEntities,
  environment,
  isCoreMode: isCoreModeProp,
  runtimeTimeOfDayHours,
  readOnly,
  width,
  activeTab,
  onChangeTab,
  scripts,
  selectedScriptName,
  csharpRuntime,
  assetEntries = [],
  jumpToScriptLine,
  onOpenTimeline,
  onOpenLightingDebugger,
  onOpenCSharpWorkspace,
  onSelectScriptName,
  onSaveAndCompileScript,
  onUpdateEntity,
  onReparentEntity,
  onUpdateEnvironment,
  terrainBrush,
  onChangeTerrainBrush,
  onRevertPrefab,
  onBakeNavMesh,
  onBakeVoxelGi,
  onSpawnUiTemplate,
  className = '',
}) => {
  const isCoreMode = isCoreModeProp ?? environment.renderMode === '3DCore';
  const [addKey, setAddKey] = useState<ComponentKey | ''>('');
  const [scriptDraft, setScriptDraft] = useState<string>('');
  const [compileStatus, setCompileStatus] = useState<{
    success: boolean;
    message: string;
    diagnostics: CSharpDiagnostic[];
  } | null>(null);
  const [dotnetStatus, setDotnetStatus] = useState<string | null>(null);
  const [dotnetBusy, setDotnetBusy] = useState(false);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const [customPresetSaved, setCustomPresetSaved] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem('orvex_custom_lighting_preset_v1'));
    } catch {
      return false;
    }
  });
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const audioPreviewRef = useRef<OrvexAudioRuntime | null>(null);

  useEffect(() => {
    return () => {
      audioPreviewRef.current?.stop();
      audioPreviewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const found = scripts.find((s) => s.filename === selectedScriptName) ?? scripts[0];
    if (found) {
      setScriptDraft(found.content);
      setCompileStatus(null);
    } else {
      const fallback = csharpRuntime.getClassSource('HeroController') ?? '';
      setScriptDraft(fallback);
    }
  }, [selectedScriptName, scripts, csharpRuntime]);

  const jumpCursorToLine = (line: number) => {
    const ta = editorTextareaRef.current;
    setHighlightedLine(line);
    if (!ta) return;
    const lines = scriptDraft.split('\n');
    let offset = 0;
    for (let i = 0; i < Math.min(lines.length, Math.max(0, line - 1)); i++) {
      offset += lines[i].length + 1;
    }
    ta.focus();
    ta.setSelectionRange(offset, offset + (lines[line - 1]?.length ?? 0));
    const approxLineHeight = 17.8;
    ta.scrollTop = Math.max(0, (line - 4) * approxLineHeight);
    if (gutterRef.current) gutterRef.current.scrollTop = ta.scrollTop;
  };

  useEffect(() => {
    if (!jumpToScriptLine) return;
    if (jumpToScriptLine.filename && jumpToScriptLine.filename !== selectedScriptName) {
      onSelectScriptName(jumpToScriptLine.filename);
    }
    const timer = window.setTimeout(() => jumpCursorToLine(jumpToScriptLine.line), 40);
    return () => window.clearTimeout(timer);
  }, [jumpToScriptLine]);

  const commitEntity = (next: EntityData) => {
    onUpdateEntity(sanitizeEntityData(next));
  };

  const commitEnv = (
    patchOrUpdater:
      | Partial<EnvironmentSettings>
      | ((prev: EnvironmentSettings) => EnvironmentSettings),
  ) => {
    onUpdateEnvironment(patchOrUpdater);
  };

  const modelAssets = assetEntries.filter((a) => a.category === 'Model3D');
  const textureAssets = assetEntries.filter((a) => a.category === 'Texture');
  const hdriAssets = assetEntries.filter(
    (a) => a.category === 'HDRI' || /\.(hdr|exr)$/i.test(a.path),
  );
  const videoAssets = assetEntries.filter((a) => a.category === 'Video');
  const audioAssets = assetEntries.filter((a) => a.category === 'Audio');

  const componentCandidates: Array<{ key: ComponentKey; label: string }> = [
    { key: 'meshRenderer', label: 'MeshRenderer' },
    { key: 'camera', label: 'Camera' },
    { key: 'directionalLight', label: 'DirectionalLight' },
    { key: 'pointLight', label: 'PointLight' },
    { key: 'spotLight', label: 'SpotLight' },
    { key: 'lightProbe', label: 'LightProbe (GI)' },
    { key: 'rigidbody', label: 'Rigidbody' },
    { key: 'collider', label: 'Collider' },
    { key: 'joint', label: 'Joint' },
    { key: 'cloth', label: 'Cloth' },
    { key: 'softBody', label: 'SoftBody' },
    { key: 'vehicle', label: 'Vehicle (4-Wheel)' },
    { key: 'decal', label: 'Projected Decal' },
    { key: 'lodGroup', label: 'LOD Group' },
    { key: 'postProcessVolume', label: 'Post-Process Volume' },
    { key: 'fluidEmitter', label: 'SPH Fluid Emitter (3D)' },
    { key: 'hitbox', label: 'Combat Hitbox / Hurtbox' },
    { key: 'netReplication', label: 'Net Replication (MP)' },
    { key: 'particleEmitter', label: 'ParticleEmitter' },
    { key: 'animator', label: 'Animator' },
    { key: 'characterController', label: 'CharacterController' },
    { key: 'navMeshAgent', label: 'NavMesh Agent' },
    { key: 'uiCanvas', label: 'UI Canvas' },
    { key: 'uiElement', label: 'UI Element (HUD)' },
    { key: 'audioSource', label: 'AudioSource' },
    { key: 'audioReverbZone', label: 'AudioReverbZone' },
    { key: 'videoPlayer', label: 'VideoPlayer' },
    { key: 'script', label: 'Script' },
  ];
  const availableToAdd = entity ? componentCandidates.filter((item) => !entity[item.key]) : [];

  const handleAddComponent = (key: ComponentKey) => {
    if (!entity) return;
    const patch = createDefaultComponent(key);
    commitEntity({ ...entity, ...patch });
    setAddKey('');
  };

  const removeComponent = (key: ComponentKey) => {
    if (!entity) return;
    const copy = { ...entity };
    delete copy[key];
    commitEntity(copy);
  };

  const effectiveHours =
    readOnly && typeof runtimeTimeOfDayHours === 'number'
      ? runtimeTimeOfDayHours
      : environment.timeOfDayHours;
  const envPreview = evaluateEnvironment({ ...environment, timeOfDayHours: effectiveHours });

  const handleCompileClick = () => {
    const filename = selectedScriptName || 'HeroController.cs';
    const res = onSaveAndCompileScript(filename, scriptDraft);
    if (res.success) {
      setHighlightedLine(null);
      setCompileStatus({
        success: true,
        message: `Compiled & saved ${res.className}.cs cleanly (ORVEX AST + net10.0).`,
        diagnostics: [],
      });
    } else {
      if (res.diagnostics[0]) setHighlightedLine(res.diagnostics[0].line);
      setCompileStatus({
        success: false,
        message: `Compilation failed with ${res.diagnostics.length} error(s).`,
        diagnostics: res.diagnostics,
      });
    }
  };

  const handleDotNetBuild = async () => {
    setDotnetBusy(true);
    setDotnetStatus(null);
    try {
      const res = await fetch('/api/dotnet/build', { method: 'POST' });
      const data = await res.json();
      if (data.sdkAvailable && (data.ok || data.success)) {
        setDotnetStatus(`dotnet ${data.sdkVersion ?? data.version ?? '10.0'} build succeeded cleanly.`);
      } else if (data.sdkAvailable) {
        setDotnetStatus(`dotnet build failed: ${data.message || data.stderr || data.stdout || 'Unknown error'}`);
      } else {
        setDotnetStatus(data.message || '.NET 10 SDK unavailable in container; using ORVEX C# AST VM.');
      }
    } catch (err) {
      setDotnetStatus(`Build request failed: ${(err as Error).message}`);
    } finally {
      setDotnetBusy(false);
    }
  };

  const scriptLines = scriptDraft.split('\n');

  return (
    <aside
      data-testid="inspector-panel"
      data-ui-capture="true"
      onPointerDown={(e) => e.stopPropagation()}
      style={width ? { width: `${width}px` } : undefined}
      className={`w-80 shrink-0 unity-glass-panel rounded-lg flex flex-col min-h-0 overflow-hidden shadow-2xl ${className}`}
    >
      <div className="px-2.5 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2 select-none bg-zinc-950/60">
        <div className="w-full grid grid-cols-3 gap-0.5 bg-zinc-950/80 p-0.5 rounded-md border border-zinc-800">
          <button
            type="button"
            onClick={() => onChangeTab('entity')}
            className={`flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded transition-colors ${
              activeTab === 'entity'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Sliders className="w-3 h-3 text-blue-400" aria-hidden="true" />
            <span>Inspector</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('environment')}
            className={`flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded transition-colors ${
              activeTab === 'environment'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Sun className="w-3 h-3 text-amber-400" aria-hidden="true" />
            <span>Lighting</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('script')}
            className={`flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded transition-colors ${
              activeTab === 'script'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Code2 className="w-3 h-3 text-sky-400" aria-hidden="true" />
            <span>C# Script</span>
          </button>
        </div>
      </div>

      {activeTab === 'script' ? (
        <div className="flex-1 flex flex-col p-2.5 gap-2 min-h-0">
          <div className="flex items-center justify-between gap-1.5">
            <select
              aria-label="C# Script File"
              value={selectedScriptName}
              onChange={(e) => onSelectScriptName(e.target.value)}
              className="flex-1 bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white min-w-0"
            >
              {scripts.map((sc) => (
                <option key={sc.filename} value={sc.filename}>
                  {sc.filename}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={readOnly}
              onClick={handleCompileClick}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
            >
              <Play className="w-3 h-3 fill-current" aria-hidden="true" />
              <span>Compile</span>
            </button>
            <button
              type="button"
              data-testid="dotnet-build-btn"
              disabled={readOnly || dotnetBusy}
              onClick={handleDotNetBuild}
              title="Run dotnet build (.NET 10.0)"
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 disabled:opacity-40 text-[11px] font-mono text-[#cfd5e0] whitespace-nowrap shrink-0"
            >
              <Cpu className="w-3 h-3 text-[#60a5fa]" aria-hidden="true" />
              <span>{dotnetBusy ? '...' : '.NET 10'}</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 flex rounded border border-white/[0.08] bg-[#09090b] overflow-hidden">
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-8 shrink-0 py-2.5 bg-[#0d1016] border-r border-white/[0.06] overflow-hidden select-none text-right pr-1.5 font-mono text-[10px] leading-[17.8px] tabular-nums"
            >
              {scriptLines.map((_, idx) => {
                const ln = idx + 1;
                const isErr = compileStatus?.diagnostics.some((d) => d.line === ln);
                const isHl = highlightedLine === ln;
                return (
                  <div
                    key={ln}
                    className={
                      isErr
                        ? 'text-red-400 font-bold'
                        : isHl
                        ? 'text-[#3b82f6] font-bold'
                        : 'text-[#5b6476]'
                    }
                  >
                    {ln}
                  </div>
                );
              })}
            </div>
            <textarea
              ref={editorTextareaRef}
              aria-label="C# Script Editor"
              spellCheck={false}
              disabled={readOnly}
              value={scriptDraft}
              onScroll={(e) => {
                if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
              }}
              onChange={(e) => setScriptDraft(e.target.value)}
              className="flex-1 w-full bg-transparent px-2.5 py-2.5 text-[11px] font-mono text-[#e6e9ef] leading-[17.8px] resize-none focus:outline-none"
            />
          </div>

          {dotnetStatus && (
            <div className="px-2 py-1.5 rounded border border-sky-500/25 bg-sky-950/30 text-[10px] font-mono text-sky-200">
              {dotnetStatus}
            </div>
          )}

          {compileStatus && (
            <div
              className={`p-2 rounded border text-[11px] font-mono space-y-1 max-h-28 overflow-y-auto ${
                compileStatus.success
                  ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-950/40 border-red-500/30 text-red-300'
              }`}
            >
              <div className="font-semibold">{compileStatus.message}</div>
              {compileStatus.diagnostics.map((d, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => jumpCursorToLine(d.line)}
                  className="block w-full text-left underline decoration-dotted hover:text-white"
                >
                  Line {d.line}, Col {d.column}: {d.message}
                </button>
              ))}
            </div>
          )}

          <details className="rounded-sm border border-white/[0.08] bg-[#09090b] px-2 py-1.5 text-[10px]">
            <summary className="cursor-pointer font-semibold uppercase tracking-wider text-[#94A3B8]">
              ORVEX C# API Reference
            </summary>
            <div className="mt-1.5 space-y-1 font-mono text-[10px] text-[#cbd5e1] leading-relaxed">
              <div>Physics.Raycast(origin, dir, maxDist)</div>
              <div>Prefab.Instantiate(path, pos) / Object.Destroy(id)</div>
              <div>StartCoroutine(MethodName()) / WaitForSeconds(sec)</div>
              <div>Animator.SetTrigger(name) / SetFloat(name, val)</div>
              <div>NavMeshAgent.SetDestination(pos)</div>
              <div>UI.SetText(entity, text) / UI.SetProgress(entity, v)</div>
              <div>Audio.PlayOneShot(freq, duration)</div>
            </div>
          </details>
        </div>
      ) : activeTab === 'environment' ? (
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
                    className="px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#27272a] border border-white/[0.08] text-[10px] text-[#38BDF8] whitespace-nowrap"
                  >
                    {isCoreMode ? 'Inspect Lighting' : 'Inspect HDR'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={readOnly}
                  title="Reset all environment settings to defaults"
                  onClick={() =>
                    commitEnv(
                      createDefaultEnvironmentSettings(isCoreMode ? '3DCore' : '3DHDR'),
                    )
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
      ) : !entity ? (
        <div className="p-4 text-xs text-[#8b93a5]">
          Select an entity in Scene Hierarchy or click an object in the 3D Viewport to inspect and edit components.
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto divide-y divide-white/8">
          {/* Entity Header */}
          <section className="p-3 space-y-2.5">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                aria-label="Entity Active"
                disabled={readOnly}
                checked={entity.active}
                onChange={(e) => commitEntity({ ...entity, active: e.target.checked })}
                className="accent-[var(--orvex-accent,#3b82f6)]"
              />
              <input
                type="text"
                aria-label="Entity Name"
                disabled={readOnly}
                value={entity.name}
                onChange={(e) => commitEntity({ ...entity, name: e.target.value })}
                className="flex-1 bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-medium text-white focus:outline-none focus:border-[#3b82f6]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Tag</span>
                <input
                  type="text"
                  disabled={readOnly}
                  value={entity.tag}
                  onChange={(e) => commitEntity({ ...entity, tag: e.target.value })}
                  className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Parent</span>
                <select
                  disabled={readOnly}
                  aria-label="Parent Entity"
                  value={entity.parentId ?? ''}
                  onChange={(e) => onReparentEntity(entity.id, e.target.value || null)}
                  className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white focus:outline-none"
                >
                  <option value="">None (Root)</option>
                  {allEntities
                    .filter((candidate) => candidate.id !== entity.id)
                    .map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            {entity.prefabRef && (
              <div
                data-testid="prefab-instance-banner"
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-sm bg-[#27272a] border border-[#38BDF8]/30 text-[11px]"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Package className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
                  <span className="text-[#E6EBF5] font-mono truncate">
                    Prefab: {entity.prefabRef.prefabName}
                  </span>
                </div>
                {onRevertPrefab && (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => onRevertPrefab(entity.id)}
                    className="px-2 py-0.5 rounded-sm bg-[#18181b] hover:bg-white/10 border border-white/10 text-[10px] text-[#38BDF8] shrink-0 disabled:opacity-40"
                  >
                    Revert
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Transform */}
          <section className="p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-white">Transform</h3>
              <button
                type="button"
                disabled={readOnly}
                title="Reset Transform"
                onClick={() =>
                  commitEntity({
                    ...entity,
                    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
                  })
                }
                className="p-1 rounded hover:bg-white/10 text-[#8b93a5] hover:text-white disabled:opacity-40"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
            <Vec3Input
              label="Position"
              value={entity.transform.position}
              disabled={readOnly}
              step={0.1}
              onChange={(position) =>
                commitEntity({ ...entity, transform: { ...entity.transform, position } })
              }
            />
            <Vec3Input
              label="Rotation (Deg)"
              value={entity.transform.rotation}
              disabled={readOnly}
              step={1}
              onChange={(rotation) =>
                commitEntity({ ...entity, transform: { ...entity.transform, rotation } })
              }
            />
            <Vec3Input
              label="Scale"
              value={entity.transform.scale}
              disabled={readOnly}
              step={0.1}
              min={0.01}
              onChange={(scale) =>
                commitEntity({ ...entity, transform: { ...entity.transform, scale } })
              }
            />
          </section>

          {/* MeshRenderer */}
          {entity.meshRenderer && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.meshRenderer.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: { ...entity.meshRenderer!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>MeshRenderer</span>
                </label>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove MeshRenderer"
                  onClick={() => removeComponent('meshRenderer')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Primitive</span>
                  <select
                    disabled={readOnly}
                    aria-label="Mesh Type"
                    value={entity.meshRenderer.meshType}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: {
                          ...entity.meshRenderer!,
                          meshType: e.target.value as PrimitiveMeshType,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                  >
                    <option value="Cube">Cube</option>
                    <option value="Sphere">Sphere</option>
                    <option value="Plane">Plane</option>
                    <option value="Cylinder">Cylinder</option>
                    <option value="Capsule">Capsule</option>
                    <option value="Terrain">Terrain</option>
                    <option value="WaterPlane">WaterPlane</option>
                    <option value="ClothBanner">ClothBanner</option>
                    <option value="ImportedMesh">ImportedMesh</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Albedo Color</span>
                  <input
                    type="color"
                    disabled={readOnly}
                    aria-label="Albedo Color"
                    value={rgbFloatToHex([
                      entity.meshRenderer.albedoColor[0],
                      entity.meshRenderer.albedoColor[1],
                      entity.meshRenderer.albedoColor[2],
                    ])}
                    onChange={(e) => {
                      const [r, g, b] = hexToRgbFloat(e.target.value);
                      const nextColor: Vec4 = [r, g, b, entity.meshRenderer!.albedoColor[3]];
                      commitEntity({
                        ...entity,
                        meshRenderer: { ...entity.meshRenderer!, albedoColor: nextColor },
                      });
                    }}
                    className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
                  />
                </label>
              </div>

              {/* Curated PBR Material Library */}
              <div className="rounded border border-white/[0.07] bg-[#18181b] p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#cbd3e1]">Material Library</span>
                  {entity.meshRenderer.materialPresetId && (
                    <span className="text-[10px] font-mono text-[#3b82f6] truncate">
                      {findMaterialPreset(entity.meshRenderer.materialPresetId)?.name}
                    </span>
                  )}
                </div>
                <select
                  disabled={readOnly}
                  aria-label="Material Preset"
                  data-testid="material-preset-select"
                  value={entity.meshRenderer.materialPresetId ?? ''}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (!nextId) {
                      commitEntity({
                        ...entity,
                        meshRenderer: { ...entity.meshRenderer!, materialPresetId: undefined },
                      });
                      return;
                    }
                    const preset = findMaterialPreset(nextId);
                    if (preset) {
                      commitEntity({
                        ...entity,
                        meshRenderer: applyMaterialPresetToMeshRenderer(
                          entity.meshRenderer!,
                          preset.id,
                        ),
                      });
                    }
                  }}
                  className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="">Custom Material</option>
                  {MATERIAL_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.category})
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {MATERIAL_PRESETS.map((preset) => {
                    const active = entity.meshRenderer?.materialPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={readOnly}
                        title={`${preset.name} (${preset.category})`}
                        data-testid={`mat-swatch-${preset.id}`}
                        onClick={() =>
                          commitEntity({
                            ...entity,
                            meshRenderer: applyMaterialPresetToMeshRenderer(
                              entity.meshRenderer!,
                              preset.id,
                            ),
                          })
                        }
                        className={`w-5 h-5 rounded border transition-transform ${
                          active ? 'border-white scale-110' : 'border-white/20 hover:scale-105'
                        }`}
                        style={{
                          background: `radial-gradient(circle at 30% 28%, rgba(255,255,255,0.45) 0%, ${rgbFloatToHex([preset.albedoColor[0], preset.albedoColor[1], preset.albedoColor[2]])} 62%, #09090b 100%)`,
                        }}
                      />
                    );
                  })}
                </div>
              </div>

              {entity.meshRenderer.shaderGraph && (
                <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#3b82f6]/10 border border-[#3b82f6]/30 text-[11px]">
                  <span className="text-[#ffd6c2] truncate">
                    Live Shader: {entity.meshRenderer.shaderGraph.name}
                  </span>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      commitEntity({
                        ...entity,
                        meshRenderer: {
                          ...entity.meshRenderer!,
                          shaderGraph: undefined,
                          shaderGraphName: undefined,
                        },
                      })
                    }
                    className="text-[10px] text-[#3b82f6] hover:text-white underline shrink-0"
                  >
                    Detach
                  </button>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Metallic</span>
                  <BufferedNumberInput
                    min={0}
                    max={1}
                    step={0.05}
                    decimals={2}
                    disabled={readOnly}
                    ariaLabel="Metallic"
                    value={entity.meshRenderer.metallic}
                    onCommit={(metallic) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: { ...entity.meshRenderer!, metallic },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Roughness</span>
                  <BufferedNumberInput
                    min={0.08}
                    max={1}
                    step={0.05}
                    decimals={2}
                    disabled={readOnly}
                    ariaLabel="Roughness"
                    value={entity.meshRenderer.roughness}
                    onCommit={(roughness) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: { ...entity.meshRenderer!, roughness },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Clearcoat</span>
                  <BufferedNumberInput
                    min={0}
                    max={1}
                    step={0.05}
                    decimals={2}
                    disabled={readOnly}
                    ariaLabel="Clearcoat"
                    value={entity.meshRenderer.clearcoat ?? 0}
                    onCommit={(clearcoat) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: { ...entity.meshRenderer!, clearcoat },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Normal Str</span>
                  <BufferedNumberInput
                    min={0}
                    max={2.5}
                    step={0.1}
                    decimals={2}
                    disabled={readOnly}
                    ariaLabel="Normal Strength"
                    value={entity.meshRenderer.normalStrength ?? 1.0}
                    onCommit={(normalStrength) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: { ...entity.meshRenderer!, normalStrength },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Tile U</span>
                  <BufferedNumberInput
                    min={0.25}
                    max={16}
                    step={0.5}
                    decimals={2}
                    disabled={readOnly}
                    ariaLabel="Tile U"
                    value={entity.meshRenderer.textureTiling?.[0] ?? 1}
                    onCommit={(tx) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: {
                          ...entity.meshRenderer!,
                          textureTiling: [tx, entity.meshRenderer!.textureTiling?.[1] ?? 1],
                        },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Tile V</span>
                  <BufferedNumberInput
                    min={0.25}
                    max={16}
                    step={0.5}
                    decimals={2}
                    disabled={readOnly}
                    ariaLabel="Tile V"
                    value={entity.meshRenderer.textureTiling?.[1] ?? 1}
                    onCommit={(ty) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: {
                          ...entity.meshRenderer!,
                          textureTiling: [entity.meshRenderer!.textureTiling?.[0] ?? 1, ty],
                        },
                      })
                    }
                  />
                </label>
              </div>

              <div className="flex items-center gap-4 text-xs text-[#cfd5e0]">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.meshRenderer.castShadows}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: { ...entity.meshRenderer!, castShadows: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Cast Shadows</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.meshRenderer.receiveShadows}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: { ...entity.meshRenderer!, receiveShadows: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Receive Shadows</span>
                </label>
              </div>

              {entity.meshRenderer.meshType === 'ImportedMesh' && (
                <label className="block space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">3D Model Asset</span>
                  <select
                    disabled={readOnly}
                    value={entity.meshRenderer.meshAssetPath ?? ''}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        meshRenderer: {
                          ...entity.meshRenderer!,
                          meshAssetPath: e.target.value,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                  >
                    <option value="">-- Select 3D Asset --</option>
                    {modelAssets.map((a) => (
                      <option key={a.path} value={a.path}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {entity.meshRenderer.meshType === 'Terrain' && terrainBrush && onChangeTerrainBrush && (
                <div
                  data-testid="terrain-sculpt-panel"
                  className="rounded-sm border border-white/[0.08] bg-[#09090b] p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        data-testid="terrain-sculpt-toggle"
                        checked={terrainBrush.enabled}
                        onChange={(e) => onChangeTerrainBrush({ enabled: e.target.checked })}
                        className="accent-[var(--orvex-accent,#3b82f6)]"
                      />
                      <span>Terrain Brush Tools</span>
                    </label>
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        const freshH = createInitialTerrainHeightmap(TERRAIN_SEG_X, TERRAIN_SEG_Z);
                        commitEntity({
                          ...entity,
                          meshRenderer: {
                            ...entity.meshRenderer!,
                            heightmapData: freshH,
                            heightmapWidth: TERRAIN_SEG_X + 1,
                            heightmapDepth: TERRAIN_SEG_Z + 1,
                            splatmapWeights: createInitialTerrainSplatmap(
                              freshH,
                              TERRAIN_SEG_X,
                              TERRAIN_SEG_Z,
                            ),
                            foliageInstances: [],
                          },
                        });
                      }}
                      className="px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-white/10 border border-white/[0.08] text-[10px] text-[#cbd3e1]"
                    >
                      Reset Terrain
                    </button>
                  </div>

                  <div className="space-y-1">
                    <span className="block text-[9px] uppercase tracking-wider text-[#64748B]">
                      Height Sculpt
                    </span>
                    <div className="grid grid-cols-5 gap-1">
                      {(['Raise', 'Lower', 'Smooth', 'Flatten', 'Noise'] as TerrainBrushMode[]).map(
                        (mode) => (
                          <button
                            key={mode}
                            type="button"
                            disabled={readOnly}
                            onClick={() => onChangeTerrainBrush({ enabled: true, mode })}
                            className={`px-1 py-1 rounded-sm text-[10px] font-medium border ${
                              terrainBrush.mode === mode
                                ? 'bg-[#3b82f6] text-white border-transparent'
                                : 'bg-[#27272a] text-[#9aa3b5] border-white/[0.08] hover:text-white'
                            }`}
                          >
                            {mode}
                          </button>
                        ),
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="block text-[9px] uppercase tracking-wider text-[#64748B]">
                      Splatmap & Foliage Paint
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { mode: 'PaintSplat', label: 'Splat Layer' },
                          { mode: 'ScatterFoliage', label: '+ Foliage' },
                          { mode: 'EraseFoliage', label: '- Foliage' },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.mode}
                          type="button"
                          disabled={readOnly}
                          onClick={() => onChangeTerrainBrush({ enabled: true, mode: item.mode })}
                          className={`px-1 py-1 rounded-sm text-[10px] font-medium border ${
                            terrainBrush.mode === item.mode
                              ? 'bg-[#38BDF8] text-[#09090b] font-semibold border-transparent'
                              : 'bg-[#27272a] text-[#9aa3b5] border-white/[0.08] hover:text-white'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {terrainBrush.mode === 'PaintSplat' && (
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          { layer: 0, label: 'Grass' },
                          { layer: 1, label: 'Rock' },
                          { layer: 2, label: 'Sand' },
                          { layer: 3, label: 'Snow' },
                        ] as Array<{ layer: TerrainSplatLayer; label: string }>
                      ).map((sl) => (
                        <button
                          key={sl.layer}
                          type="button"
                          disabled={readOnly}
                          onClick={() => onChangeTerrainBrush({ splatLayer: sl.layer })}
                          className={`px-1 py-1 rounded-sm text-[10px] border ${
                            terrainBrush.splatLayer === sl.layer
                              ? 'bg-[#27272a] text-[#38BDF8] border-[#38BDF8]/60'
                              : 'bg-[#18181b] text-[#94A3B8] border-white/[0.08]'
                          }`}
                        >
                          {sl.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {(terrainBrush.mode === 'ScatterFoliage' ||
                    terrainBrush.mode === 'EraseFoliage') && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="space-y-0.5">
                        <span className="block text-[10px] text-[#8b93a5]">Foliage Kind</span>
                        <select
                          disabled={readOnly}
                          value={terrainBrush.foliageKind}
                          onChange={(e) =>
                            onChangeTerrainBrush({ foliageKind: e.target.value as FoliageKind })
                          }
                          className="w-full bg-[#27272a] border border-white/10 rounded-sm px-1.5 py-1 text-[10px] text-white"
                        >
                          <option value="PineTree">Pine Tree</option>
                          <option value="GrassTuft">Grass Tuft</option>
                          <option value="Boulder">Boulder</option>
                        </select>
                      </label>
                      <label className="space-y-0.5">
                        <span className="block text-[10px] text-[#8b93a5]">
                          Density ({entity.meshRenderer.foliageInstances?.length ?? 0} inst)
                        </span>
                        <BufferedNumberInput
                          step={1}
                          min={1}
                          max={12}
                          decimals={0}
                          disabled={readOnly}
                          value={terrainBrush.foliageDensity}
                          onCommit={(foliageDensity) => onChangeTerrainBrush({ foliageDensity })}
                        />
                      </label>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="space-y-0.5">
                      <span className="block text-[10px] text-[#8b93a5]">Radius</span>
                      <BufferedNumberInput
                        step={0.02}
                        min={0.04}
                        max={0.45}
                        decimals={2}
                        disabled={readOnly}
                        value={terrainBrush.radius}
                        onCommit={(radius) => onChangeTerrainBrush({ radius })}
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="block text-[10px] text-[#8b93a5]">Strength</span>
                      <BufferedNumberInput
                        step={0.05}
                        min={0.05}
                        max={2.0}
                        decimals={2}
                        disabled={readOnly}
                        value={terrainBrush.strength}
                        onCommit={(strength) => onChangeTerrainBrush({ strength })}
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="block text-[10px] text-[#8b93a5]">Flatten Y</span>
                      <BufferedNumberInput
                        step={0.1}
                        min={-1}
                        max={5}
                        decimals={2}
                        disabled={readOnly || terrainBrush.mode !== 'Flatten'}
                        value={terrainBrush.flattenHeight}
                        onCommit={(flattenHeight) => onChangeTerrainBrush({ flattenHeight })}
                      />
                    </label>
                  </div>
                </div>
              )}

              {(textureAssets.length > 0 || videoAssets.length > 0) && (
                <details className="rounded border border-white/[0.06] bg-[#18181b] p-2 space-y-2">
                  <summary className="cursor-pointer text-[11px] font-medium text-[#cbd3e1]">
                    PBR Texture & Video Maps
                  </summary>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    {(
                      [
                        { key: 'albedoTexturePath', label: 'Albedo Map', list: textureAssets },
                        { key: 'normalMapPath', label: 'Normal Map', list: textureAssets },
                        { key: 'roughnessMapPath', label: 'Roughness Map', list: textureAssets },
                        { key: 'metallicMapPath', label: 'Metallic Map', list: textureAssets },
                        { key: 'aoMapPath', label: 'AO Map', list: textureAssets },
                        { key: 'emissiveMapPath', label: 'Emissive Map', list: textureAssets },
                        { key: 'videoTexturePath', label: 'Video Map', list: videoAssets },
                      ] as const
                    ).map((slot) => (
                      <label key={slot.key} className="space-y-0.5">
                        <span className="block text-[10px] text-[#8b93a5]">{slot.label}</span>
                        <select
                          disabled={readOnly}
                          value={(entity.meshRenderer![slot.key] as string | undefined) ?? ''}
                          onChange={(e) =>
                            commitEntity({
                              ...entity,
                              meshRenderer: {
                                ...entity.meshRenderer!,
                                [slot.key]: e.target.value || undefined,
                              },
                            })
                          }
                          className="w-full bg-[#09090b] border border-white/10 rounded px-1.5 py-1 text-[10px] font-mono text-white"
                        >
                          <option value="">None</option>
                          {slot.list.map((a) => (
                            <option key={a.path} value={a.path}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </details>
              )}
            </section>
          )}

          {/* Camera */}
          {entity.camera && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.camera.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        camera: { ...entity.camera!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Camera</span>
                </label>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove Camera"
                  onClick={() => removeComponent('camera')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={entity.camera.primary}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      camera: { ...entity.camera!, primary: e.target.checked },
                    })
                  }
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>Primary Runtime Camera</span>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">FOV</span>
                  <BufferedNumberInput
                    min={20}
                    max={120}
                    step={1}
                    decimals={1}
                    disabled={readOnly}
                    ariaLabel="Camera FOV"
                    value={entity.camera.fov}
                    onCommit={(fov) =>
                      commitEntity({
                        ...entity,
                        camera: { ...entity.camera!, fov },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Follow Target</span>
                  <select
                    disabled={readOnly}
                    value={entity.camera.followTargetId ?? ''}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        camera: { ...entity.camera!, followTargetId: e.target.value || null },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded px-1.5 py-1 text-xs text-white"
                  >
                    <option value="">None (Static)</option>
                    {allEntities
                      .filter((c) => c.id !== entity.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            </section>
          )}

          {/* DirectionalLight */}
          {entity.directionalLight && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.directionalLight.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        directionalLight: { ...entity.directionalLight!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>DirectionalLight</span>
                </label>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={readOnly}
                    title="Reset DirectionalLight"
                    onClick={() =>
                      commitEntity({
                        ...entity,
                        directionalLight: createDefaultComponent('directionalLight').directionalLight,
                      })
                    }
                    className="p-1 text-[#8b93a5] hover:text-white disabled:opacity-40"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    aria-label="Remove DirectionalLight"
                    onClick={() => removeComponent('directionalLight')}
                    className="p-1 text-[#8b93a5] hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  aria-label="DirectionalLight Use Kelvin"
                  checked={Boolean(entity.directionalLight.useKelvin)}
                  onChange={(e) => {
                    const useKelvin = e.target.checked;
                    const kelvin = entity.directionalLight!.kelvin ?? 5800;
                    commitEntity({
                      ...entity,
                      directionalLight: {
                        ...entity.directionalLight!,
                        useKelvin,
                        kelvin,
                        color: useKelvin ? kelvinToRgb(kelvin) : entity.directionalLight!.color,
                      },
                    });
                  }}
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>Use Color Temperature (Kelvin)</span>
              </label>

              {entity.directionalLight.useKelvin && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9aa3b5]">
                    <span>Temperature</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(entity.directionalLight.kelvin ?? 5800)} K
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1800}
                    max={12000}
                    step={100}
                    disabled={readOnly}
                    aria-label="DirectionalLight Kelvin"
                    value={entity.directionalLight.kelvin ?? 5800}
                    onChange={(e) => {
                      const kelvin = parseFloat(e.target.value);
                      commitEntity({
                        ...entity,
                        directionalLight: {
                          ...entity.directionalLight!,
                          kelvin,
                          color: kelvinToRgb(kelvin),
                        },
                      });
                    }}
                    className="w-full"
                  />
                </label>
              )}

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Color</span>
                  <input
                    type="color"
                    disabled={readOnly}
                    value={rgbFloatToHex(entity.directionalLight.color)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        directionalLight: {
                          ...entity.directionalLight!,
                          useKelvin: false,
                          color: hexToRgbFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Intensity</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={0}
                    max={12}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.directionalLight.intensity}
                    onCommit={(intensity) =>
                      commitEntity({
                        ...entity,
                        directionalLight: { ...entity.directionalLight!, intensity },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 items-center">
                <label className="flex items-center gap-1.5 text-xs text-[#cfd5e0]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.directionalLight.castShadows}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        directionalLight: {
                          ...entity.directionalLight!,
                          castShadows: e.target.checked,
                        },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Cast Shadows</span>
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Softness</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.directionalLight.shadowSoftness ?? 0.16}
                    onCommit={(shadowSoftness) =>
                      commitEntity({
                        ...entity,
                        directionalLight: { ...entity.directionalLight!, shadowSoftness },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* PointLight */}
          {entity.pointLight && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.pointLight.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        pointLight: { ...entity.pointLight!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>PointLight</span>
                </label>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={readOnly}
                    title="Reset PointLight"
                    onClick={() =>
                      commitEntity({
                        ...entity,
                        pointLight: createDefaultComponent('pointLight').pointLight,
                      })
                    }
                    className="p-1 text-[#8b93a5] hover:text-white disabled:opacity-40"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    aria-label="Remove PointLight"
                    onClick={() => removeComponent('pointLight')}
                    className="p-1 text-[#8b93a5] hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  aria-label="PointLight Use Kelvin"
                  checked={Boolean(entity.pointLight.useKelvin)}
                  onChange={(e) => {
                    const useKelvin = e.target.checked;
                    const kelvin = entity.pointLight!.kelvin ?? 4200;
                    commitEntity({
                      ...entity,
                      pointLight: {
                        ...entity.pointLight!,
                        useKelvin,
                        kelvin,
                        color: useKelvin ? kelvinToRgb(kelvin) : entity.pointLight!.color,
                      },
                    });
                  }}
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>Use Color Temperature (Kelvin)</span>
              </label>

              {entity.pointLight.useKelvin && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9aa3b5]">
                    <span>Temperature</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(entity.pointLight.kelvin ?? 4200)} K
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1800}
                    max={12000}
                    step={100}
                    disabled={readOnly}
                    aria-label="PointLight Kelvin"
                    value={entity.pointLight.kelvin ?? 4200}
                    onChange={(e) => {
                      const kelvin = parseFloat(e.target.value);
                      commitEntity({
                        ...entity,
                        pointLight: {
                          ...entity.pointLight!,
                          kelvin,
                          color: kelvinToRgb(kelvin),
                        },
                      });
                    }}
                    className="w-full"
                  />
                </label>
              )}

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Color</span>
                  <input
                    type="color"
                    disabled={readOnly}
                    value={rgbFloatToHex(entity.pointLight.color)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        pointLight: {
                          ...entity.pointLight!,
                          useKelvin: false,
                          color: hexToRgbFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Intensity</span>
                  <BufferedNumberInput
                    step={0.2}
                    min={0}
                    max={60}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.pointLight.intensity}
                    onCommit={(intensity) =>
                      commitEntity({
                        ...entity,
                        pointLight: { ...entity.pointLight!, intensity },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Range</span>
                  <BufferedNumberInput
                    step={0.5}
                    min={0.5}
                    max={120}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.pointLight.range}
                    onCommit={(range) =>
                      commitEntity({
                        ...entity,
                        pointLight: { ...entity.pointLight!, range },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* SpotLight */}
          {entity.spotLight && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.spotLight.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        spotLight: { ...entity.spotLight!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>SpotLight</span>
                </label>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={readOnly}
                    title="Reset SpotLight"
                    onClick={() =>
                      commitEntity({
                        ...entity,
                        spotLight: createDefaultComponent('spotLight').spotLight,
                      })
                    }
                    className="p-1 text-[#8b93a5] hover:text-white disabled:opacity-40"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    aria-label="Remove SpotLight"
                    onClick={() => removeComponent('spotLight')}
                    className="p-1 text-[#8b93a5] hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  aria-label="SpotLight Use Kelvin"
                  checked={Boolean(entity.spotLight.useKelvin)}
                  onChange={(e) => {
                    const useKelvin = e.target.checked;
                    const kelvin = entity.spotLight!.kelvin ?? 4800;
                    commitEntity({
                      ...entity,
                      spotLight: {
                        ...entity.spotLight!,
                        useKelvin,
                        kelvin,
                        color: useKelvin ? kelvinToRgb(kelvin) : entity.spotLight!.color,
                      },
                    });
                  }}
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>Use Color Temperature (Kelvin)</span>
              </label>

              {entity.spotLight.useKelvin && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9aa3b5]">
                    <span>Temperature</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(entity.spotLight.kelvin ?? 4800)} K
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1800}
                    max={12000}
                    step={100}
                    disabled={readOnly}
                    aria-label="SpotLight Kelvin"
                    value={entity.spotLight.kelvin ?? 4800}
                    onChange={(e) => {
                      const kelvin = parseFloat(e.target.value);
                      commitEntity({
                        ...entity,
                        spotLight: {
                          ...entity.spotLight!,
                          kelvin,
                          color: kelvinToRgb(kelvin),
                        },
                      });
                    }}
                    className="w-full"
                  />
                </label>
              )}

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Color</span>
                  <input
                    type="color"
                    disabled={readOnly}
                    value={rgbFloatToHex(entity.spotLight.color)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        spotLight: {
                          ...entity.spotLight!,
                          useKelvin: false,
                          color: hexToRgbFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Intensity</span>
                  <BufferedNumberInput
                    step={0.2}
                    min={0}
                    max={80}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.spotLight.intensity}
                    onCommit={(intensity) =>
                      commitEntity({
                        ...entity,
                        spotLight: { ...entity.spotLight!, intensity },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Range</span>
                  <BufferedNumberInput
                    step={0.5}
                    min={0.5}
                    max={120}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.spotLight.range}
                    onCommit={(range) =>
                      commitEntity({
                        ...entity,
                        spotLight: { ...entity.spotLight!, range },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Inner Cone (°)</span>
                  <BufferedNumberInput
                    step={1}
                    min={1}
                    max={80}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.spotLight.innerConeDeg}
                    onCommit={(innerConeDeg) =>
                      commitEntity({
                        ...entity,
                        spotLight: { ...entity.spotLight!, innerConeDeg },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Outer Cone (°)</span>
                  <BufferedNumberInput
                    step={1}
                    min={2}
                    max={88}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.spotLight.outerConeDeg}
                    onCommit={(outerConeDeg) =>
                      commitEntity({
                        ...entity,
                        spotLight: { ...entity.spotLight!, outerConeDeg },
                      })
                    }
                  />
                </label>
              </div>

              <div className="flex items-center gap-4 text-xs text-[#cfd5e0]">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.spotLight.castShadows}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        spotLight: { ...entity.spotLight!, castShadows: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Cast Shadows</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(entity.spotLight.staticShadow)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        spotLight: { ...entity.spotLight!, staticShadow: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Static Cache</span>
                </label>
              </div>
            </section>
          )}

          {/* LightProbe (GI) */}
          {entity.lightProbe && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.lightProbe.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        lightProbe: { ...entity.lightProbe!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>LightProbe (SH GI)</span>
                </label>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={readOnly}
                    title="Reset LightProbe"
                    onClick={() =>
                      commitEntity({
                        ...entity,
                        lightProbe: createDefaultComponent('lightProbe').lightProbe,
                      })
                    }
                    className="p-1 text-[#8b93a5] hover:text-white disabled:opacity-40"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    aria-label="Remove LightProbe"
                    onClick={() => removeComponent('lightProbe')}
                    className="p-1 text-[#8b93a5] hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">GI Intensity</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={0}
                    max={5}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.lightProbe.intensity}
                    onCommit={(intensity) =>
                      commitEntity({
                        ...entity,
                        lightProbe: { ...entity.lightProbe!, intensity },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Influence Range</span>
                  <BufferedNumberInput
                    step={1}
                    min={1}
                    max={120}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.lightProbe.range}
                    onCommit={(range) =>
                      commitEntity({
                        ...entity,
                        lightProbe: { ...entity.lightProbe!, range },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Sky GI Tint</span>
                  <input
                    type="color"
                    disabled={readOnly}
                    value={rgbFloatToHex(entity.lightProbe.skyTint)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        lightProbe: {
                          ...entity.lightProbe!,
                          skyTint: hexToRgbFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Ground Bounce</span>
                  <input
                    type="color"
                    disabled={readOnly}
                    value={rgbFloatToHex(entity.lightProbe.groundTint)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        lightProbe: {
                          ...entity.lightProbe!,
                          groundTint: hexToRgbFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
                  />
                </label>
              </div>
            </section>
          )}

          {/* Rigidbody */}
          {entity.rigidbody && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.rigidbody.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        rigidbody: { ...entity.rigidbody!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Rigidbody</span>
                </label>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove Rigidbody"
                  onClick={() => removeComponent('rigidbody')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Body</span>
                  <select
                    disabled={readOnly}
                    value={entity.rigidbody.bodyType}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        rigidbody: { ...entity.rigidbody!, bodyType: e.target.value as BodyType },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded px-1.5 py-1 text-xs text-white"
                  >
                    <option value="Static">Static</option>
                    <option value="Dynamic">Dynamic</option>
                    <option value="Kinematic">Kinematic</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Mass</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={0.01}
                    max={10000}
                    decimals={2}
                    disabled={readOnly}
                    ariaLabel="Mass"
                    value={entity.rigidbody.mass}
                    onCommit={(mass) =>
                      commitEntity({
                        ...entity,
                        rigidbody: { ...entity.rigidbody!, mass },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Drag</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={50}
                    decimals={2}
                    disabled={readOnly}
                    ariaLabel="Drag"
                    value={entity.rigidbody.drag}
                    onCommit={(drag) =>
                      commitEntity({
                        ...entity,
                        rigidbody: { ...entity.rigidbody!, drag },
                      })
                    }
                  />
                </label>
              </div>
              <div className="flex items-center gap-4 text-xs text-[#cfd5e0]">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.rigidbody.useGravity}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        rigidbody: { ...entity.rigidbody!, useGravity: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Gravity</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(entity.rigidbody.useBuoyancy)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        rigidbody: { ...entity.rigidbody!, useBuoyancy: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Buoyancy</span>
                </label>
              </div>
            </section>
          )}

          {/* Collider */}
          {entity.collider && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Collider</span>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove Collider"
                  onClick={() => removeComponent('collider')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 items-end">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Shape</span>
                  <select
                    disabled={readOnly}
                    value={entity.collider.shape}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        collider: { ...entity.collider!, shape: e.target.value as ColliderShape },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded px-1.5 py-1 text-xs text-white"
                  >
                    <option value="Box">Box</option>
                    <option value="Sphere">Sphere</option>
                    <option value="Capsule">Capsule</option>
                    <option value="Mesh">Mesh</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Bounce</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    title="Bounciness / Restitution"
                    value={entity.collider.material?.restitution ?? 0.35}
                    onCommit={(restitution) =>
                      commitEntity({
                        ...entity,
                        collider: {
                          ...entity.collider!,
                          material: {
                            dynamicFriction: entity.collider!.material?.dynamicFriction ?? 0.45,
                            staticFriction: entity.collider!.material?.staticFriction ?? 0.55,
                            restitution,
                          },
                        },
                      })
                    }
                  />
                </label>
                <label className="flex items-center gap-1.5 pb-1 text-xs text-[#cfd5e0]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.collider.isTrigger}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        collider: { ...entity.collider!, isTrigger: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Trigger</span>
                </label>
              </div>
            </section>
          )}

          {/* Joint */}
          {entity.joint && (
            <section className="p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Joint</span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => removeComponent('joint')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Type</span>
                  <select
                    disabled={readOnly}
                    value={entity.joint.jointType}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        joint: { ...entity.joint!, jointType: e.target.value as JointType },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                  >
                    <option value="Distance">Distance</option>
                    <option value="Spring">Spring</option>
                    <option value="Hinge">Hinge</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Rest Length</span>
                  <BufferedNumberInput
                    step={0.2}
                    min={0.1}
                    max={50}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.joint.restLength}
                    onCommit={(restLength) =>
                      commitEntity({
                        ...entity,
                        joint: { ...entity.joint!, restLength },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* Cloth */}
          {entity.cloth && (
            <section className="p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Cloth Simulation</span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => removeComponent('cloth')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Wind Scale</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={0}
                    max={4}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.cloth.windScale}
                    onCommit={(windScale) =>
                      commitEntity({
                        ...entity,
                        cloth: { ...entity.cloth!, windScale },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Stiffness</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0.1}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.cloth.stiffness}
                    onCommit={(stiffness) =>
                      commitEntity({
                        ...entity,
                        cloth: { ...entity.cloth!, stiffness },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* ParticleEmitter */}
          {entity.particleEmitter && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#FB923C]" aria-hidden="true" />
                  <span>ParticleEmitter</span>
                </span>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove ParticleEmitter"
                  onClick={() => removeComponent('particleEmitter')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Emitter Shape</span>
                  <select
                    disabled={readOnly}
                    value={entity.particleEmitter.shape ?? 'Cone'}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: {
                          ...entity.particleEmitter!,
                          shape: e.target.value as ParticleEmitterShape,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                  >
                    <option value="Cone">Cone</option>
                    <option value="Sphere">Sphere</option>
                    <option value="Box">Box</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Blend Mode</span>
                  <select
                    disabled={readOnly}
                    value={entity.particleEmitter.blendMode ?? 'Additive'}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: {
                          ...entity.particleEmitter!,
                          blendMode: e.target.value as ParticleBlendMode,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                  >
                    <option value="Additive">Additive (Glow)</option>
                    <option value="Normal">Normal (Alpha)</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Rate /s</span>
                  <BufferedNumberInput
                    step={2}
                    min={0}
                    max={500}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.particleEmitter.emissionRate}
                    onCommit={(emissionRate) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, emissionRate },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Burst</span>
                  <BufferedNumberInput
                    step={5}
                    min={0}
                    max={500}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.particleEmitter.burstCount ?? 0}
                    onCommit={(burstCount) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, burstCount },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Max Count</span>
                  <BufferedNumberInput
                    step={10}
                    min={10}
                    max={2000}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.particleEmitter.maxParticles}
                    onCommit={(maxParticles) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, maxParticles },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Speed</span>
                  <BufferedNumberInput
                    step={0.2}
                    min={0}
                    max={50}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.particleEmitter.startSpeed}
                    onCommit={(startSpeed) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, startSpeed },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Lifetime (s)</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={0.1}
                    max={15}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.particleEmitter.lifetime}
                    onCommit={(lifetime) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, lifetime },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Spread °</span>
                  <BufferedNumberInput
                    step={5}
                    min={0}
                    max={180}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.particleEmitter.spreadDeg ?? 28}
                    onCommit={(spreadDeg) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, spreadDeg },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Start Size</span>
                  <BufferedNumberInput
                    step={0.02}
                    min={0.01}
                    max={5}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.particleEmitter.startSize}
                    onCommit={(startSize) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, startSize },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">End Size</span>
                  <BufferedNumberInput
                    step={0.02}
                    min={0}
                    max={5}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.particleEmitter.endSize ?? 0.03}
                    onCommit={(endSize) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, endSize },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Gravity</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={-5}
                    max={5}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.particleEmitter.gravityScale}
                    onCommit={(gravityScale) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, gravityScale },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center justify-between gap-2 bg-[#09090b] border border-white/[0.08] rounded-sm px-2 py-1">
                  <span className="text-[11px] text-[#9aa3b5]">Start Color</span>
                  <input
                    type="color"
                    disabled={readOnly}
                    value={rgbFloatToHex([
                      entity.particleEmitter.startColor[0],
                      entity.particleEmitter.startColor[1],
                      entity.particleEmitter.startColor[2],
                    ])}
                    onChange={(e) => {
                      const [r, g, b] = hexToRgbFloat(e.target.value);
                      commitEntity({
                        ...entity,
                        particleEmitter: {
                          ...entity.particleEmitter!,
                          startColor: [r, g, b, entity.particleEmitter!.startColor[3] ?? 1],
                        },
                      });
                    }}
                    className="w-6 h-5 bg-transparent border-0 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 bg-[#09090b] border border-white/[0.08] rounded-sm px-2 py-1">
                  <span className="text-[11px] text-[#9aa3b5]">End Color</span>
                  <input
                    type="color"
                    disabled={readOnly}
                    value={rgbFloatToHex([
                      (entity.particleEmitter.endColor ?? entity.particleEmitter.startColor)[0],
                      (entity.particleEmitter.endColor ?? entity.particleEmitter.startColor)[1],
                      (entity.particleEmitter.endColor ?? entity.particleEmitter.startColor)[2],
                    ])}
                    onChange={(e) => {
                      const [r, g, b] = hexToRgbFloat(e.target.value);
                      const prevEnd = entity.particleEmitter!.endColor ?? [r, g, b, 0];
                      commitEntity({
                        ...entity,
                        particleEmitter: {
                          ...entity.particleEmitter!,
                          endColor: [r, g, b, prevEnd[3] ?? 0],
                        },
                      });
                    }}
                    className="w-6 h-5 bg-transparent border-0 cursor-pointer"
                  />
                </label>
              </div>

              <div className="flex items-center gap-4 text-xs text-[#cfd5e0]">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.particleEmitter.playing !== false}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, playing: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Playing</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.particleEmitter.loop !== false}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        particleEmitter: { ...entity.particleEmitter!, loop: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Loop</span>
                </label>
              </div>
            </section>
          )}

          {/* Animator */}
          {entity.animator && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  Animator ({entity.animator.currentState})
                </span>
                <div className="flex items-center gap-1">
                  {onOpenTimeline && (
                    <button
                      type="button"
                      onClick={onOpenTimeline}
                      className="px-1.5 py-0.5 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-[#cfd5e0]"
                    >
                      Timeline
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => removeComponent('animator')}
                    className="p-1 text-[#8b93a5] hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Curve Mode</span>
                  <select
                    disabled={readOnly}
                    value={entity.animator.curveMode ?? 'Smooth'}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        animator: {
                          ...entity.animator!,
                          curveMode: e.target.value as AnimationCurveMode,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                  >
                    <option value="Linear">Linear</option>
                    <option value="Smooth">Smooth</option>
                    <option value="Bezier">Bezier</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Blend Tree</span>
                  <select
                    disabled={readOnly}
                    value={entity.animator.blendTreeMode ?? 'Blend1D'}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        animator: {
                          ...entity.animator!,
                          blendTreeMode: e.target.value as BlendTreeMode,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                  >
                    <option value="Single">Single</option>
                    <option value="Blend1D">Blend 1D</option>
                    <option value="Blend2D">Blend 2D</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[#9aa3b5]">
                  <span>Blend Weight</span>
                  <span className="font-mono tabular-nums">
                    {entity.animator.blendWeight.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  disabled={readOnly}
                  value={entity.animator.blendWeight}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      animator: { ...entity.animator!, blendWeight: parseFloat(e.target.value) },
                    })
                  }
                  className="w-full accent-[var(--orvex-accent,#3b82f6)]"
                />
              </label>

              <div className="grid grid-cols-3 gap-1.5 text-[11px] text-[#cfd5e0]">
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(entity.animator.showSkeleton)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        animator: { ...entity.animator!, showSkeleton: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Skeleton</span>
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(entity.animator.ikEnabled)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        animator: { ...entity.animator!, ikEnabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Look-At IK</span>
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(entity.animator.springMotionEnabled)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        animator: { ...entity.animator!, springMotionEnabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Spring</span>
                </label>
              </div>

              {entity.animator.ikEnabled && (
                <label className="block space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">IK Target</span>
                  <select
                    disabled={readOnly}
                    value={entity.animator.ikTargetEntityId ?? ''}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        animator: {
                          ...entity.animator!,
                          ikTargetEntityId: e.target.value || null,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                  >
                    <option value="">None</option>
                    {allEntities
                      .filter((c) => c.id !== entity.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}

              {/* Animator State Machine (FSM) */}
              <div className="rounded-sm border border-white/[0.08] bg-[#09090b] p-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    State Machine ({entity.animator.states?.length ?? 3} States)
                  </span>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => {
                      const curStates = entity.animator!.states ?? [
                        { name: 'Idle', clipName: 'Idle', speed: 1, loop: true },
                        { name: 'Walk', clipName: 'Walk', speed: 1.1, loop: true },
                        { name: 'Run', clipName: 'Run', speed: 1.4, loop: true },
                      ];
                      const curTransitions = entity.animator!.transitions ?? [];
                      commitEntity({
                        ...entity,
                        animator: {
                          ...entity.animator!,
                          states: curStates,
                          transitions: [
                            ...curTransitions,
                            {
                              fromState: curStates[0]?.name ?? 'Idle',
                              toState: curStates[1]?.name ?? 'Walk',
                              conditionParam: 'speed',
                              operator: '>',
                              threshold: 0.25,
                              duration: 0.2,
                            },
                          ],
                        },
                      });
                    }}
                    className="px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-white/10 border border-white/10 text-[10px] text-[#38BDF8]"
                  >
                    + Transition
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="space-y-0.5">
                    <span className="block text-[10px] text-[#8b93a5]">Current State</span>
                    <select
                      disabled={readOnly}
                      value={entity.animator.currentState}
                      onChange={(e) =>
                        commitEntity({
                          ...entity,
                          animator: { ...entity.animator!, currentState: e.target.value },
                        })
                      }
                      className="w-full bg-[#27272a] border border-white/10 rounded-sm px-1.5 py-1 text-[10px] font-mono text-white"
                    >
                      {(
                        entity.animator.states?.map((s) => s.name) ??
                        entity.animator.clipNames ?? ['Idle', 'Walk', 'Run']
                      ).map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="block text-[10px] text-[#8b93a5]">Crossfade (s)</span>
                    <BufferedNumberInput
                      step={0.05}
                      min={0}
                      max={2}
                      decimals={2}
                      disabled={readOnly}
                      value={entity.animator.crossFadeDuration ?? 0.2}
                      onCommit={(crossFadeDuration) =>
                        commitEntity({
                          ...entity,
                          animator: { ...entity.animator!, crossFadeDuration },
                        })
                      }
                    />
                  </label>
                </div>
                {(entity.animator.transitions?.length ?? 0) > 0 && (
                  <div className="space-y-1 max-h-24 overflow-y-auto pt-1 border-t border-white/[0.06]">
                    {entity.animator.transitions!.map((tr, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between text-[10px] font-mono text-[#cbd5e1] bg-[#27272a] px-1.5 py-0.5 rounded-sm"
                      >
                        <span className="truncate">
                          {tr.fromState} → {tr.toState} ({tr.conditionParam} {tr.operator}{' '}
                          {tr.threshold})
                        </span>
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() =>
                            commitEntity({
                              ...entity,
                              animator: {
                                ...entity.animator!,
                                transitions: entity.animator!.transitions!.filter(
                                  (_, i) => i !== idx,
                                ),
                              },
                            })
                          }
                          className="text-[#64748B] hover:text-red-400 ml-1"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* CharacterController */}
          {entity.characterController && (
            <section className="p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">CharacterController</span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => removeComponent('characterController')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Move Speed</span>
                  <BufferedNumberInput
                    step={0.5}
                    min={0.5}
                    max={40}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.characterController.moveSpeed}
                    onCommit={(moveSpeed) =>
                      commitEntity({
                        ...entity,
                        characterController: { ...entity.characterController!, moveSpeed },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Jump Force</span>
                  <BufferedNumberInput
                    step={0.5}
                    min={1}
                    max={40}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.characterController.jumpForce}
                    onCommit={(jumpForce) =>
                      commitEntity({
                        ...entity,
                        characterController: { ...entity.characterController!, jumpForce },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* AudioSource */}
          {entity.audioSource && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                  <span>AudioSource</span>
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (!audioPreviewRef.current) {
                        audioPreviewRef.current = new OrvexAudioRuntime();
                      }
                      audioPreviewRef.current.previewClip(
                        entity.audioSource!.clipPath,
                        entity.audioSource!.volume,
                        entity.audioSource!.pitch,
                      );
                    }}
                    className="flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#27272a] border border-white/[0.08] text-[10px] text-[#38BDF8]"
                  >
                    <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                    <span>Preview</span>
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    aria-label="Remove AudioSource"
                    onClick={() => removeComponent('audioSource')}
                    className="p-1 text-[#8b93a5] hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Audio Clip</span>
                <select
                  disabled={readOnly}
                  value={entity.audioSource.clipPath}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      audioSource: { ...entity.audioSource!, clipPath: e.target.value },
                    })
                  }
                  className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs font-mono text-white"
                >
                  <option value="ProceduralWind">ProceduralWind</option>
                  <option value="ProceduralOcean">ProceduralOcean</option>
                  <option value="ProceduralChime">ProceduralChime</option>
                  {audioAssets.map((a) => (
                    <option key={a.path} value={a.path}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Volume</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.audioSource.volume}
                    onCommit={(volume) =>
                      commitEntity({
                        ...entity,
                        audioSource: { ...entity.audioSource!, volume },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Pitch</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={0.25}
                    max={3}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.audioSource.pitch}
                    onCommit={(pitch) =>
                      commitEntity({
                        ...entity,
                        audioSource: { ...entity.audioSource!, pitch },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Min Dist (m)</span>
                  <BufferedNumberInput
                    step={0.5}
                    min={0.1}
                    max={100}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.audioSource.minDistance ?? 1.5}
                    onCommit={(minDistance) =>
                      commitEntity({
                        ...entity,
                        audioSource: { ...entity.audioSource!, minDistance },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Max Dist (m)</span>
                  <BufferedNumberInput
                    step={1}
                    min={1}
                    max={250}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.audioSource.maxDistance ?? 28}
                    onCommit={(maxDistance) =>
                      commitEntity({
                        ...entity,
                        audioSource: { ...entity.audioSource!, maxDistance },
                      })
                    }
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-[#cfd5e0]">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.audioSource.playOnAwake !== false}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        audioSource: { ...entity.audioSource!, playOnAwake: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Awake</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.audioSource.loop}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        audioSource: { ...entity.audioSource!, loop: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Loop</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(entity.audioSource.spatial3D)}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        audioSource: { ...entity.audioSource!, spatial3D: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Spatial 3D</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.audioSource.occlusionEnabled !== false}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        audioSource: {
                          ...entity.audioSource!,
                          occlusionEnabled: e.target.checked,
                        },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Occlusion</span>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-[#8f98ab]">Mixer Bus</span>
                <select
                  disabled={readOnly}
                  value={entity.audioSource.mixerGroup ?? 'SFX'}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      audioSource: {
                        ...entity.audioSource!,
                        mixerGroup: e.target.value as AudioMixerGroup,
                      },
                    })
                  }
                  className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                >
                  {AUDIO_MIXER_GROUPS.map((group) => (
                    <option key={group} value={group}>
                      {group}
                    </option>
                  ))}
                </select>
              </label>
            </section>
          )}

          {/* AudioReverbZone */}
          {entity.audioReverbZone && (
            <section data-testid="audio-reverb-zone-section" className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <AudioWaveform className="w-3.5 h-3.5 text-[#34D399]" aria-hidden="true" />
                  <span>AudioReverbZone</span>
                </span>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove AudioReverbZone"
                  onClick={() => removeComponent('audioReverbZone')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <label className="block space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Acoustic Preset</span>
                <select
                  disabled={readOnly}
                  value={entity.audioReverbZone.preset}
                  onChange={(e) => {
                    const preset = e.target.value as ReverbPreset;
                    const presetCfg = REVERB_PRESET_DEFAULTS[preset];
                    commitEntity({
                      ...entity,
                      audioReverbZone: {
                        ...entity.audioReverbZone!,
                        preset,
                        decaySeconds: presetCfg?.decaySeconds ?? entity.audioReverbZone!.decaySeconds,
                        wetLevel: presetCfg?.wetLevel ?? entity.audioReverbZone!.wetLevel,
                      },
                    });
                  }}
                  className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                >
                  <option value="SmallRoom">Small Room</option>
                  <option value="Hallway">Hallway</option>
                  <option value="Cave">Cave</option>
                  <option value="Cathedral">Cathedral</option>
                  <option value="Outdoor">Outdoor</option>
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Min Radius (m)</span>
                  <BufferedNumberInput
                    step={0.5}
                    min={0.5}
                    max={100}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.audioReverbZone.minDistance}
                    onCommit={(minDistance) =>
                      commitEntity({
                        ...entity,
                        audioReverbZone: { ...entity.audioReverbZone!, minDistance },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Max Radius (m)</span>
                  <BufferedNumberInput
                    step={1}
                    min={1}
                    max={150}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.audioReverbZone.maxDistance}
                    onCommit={(maxDistance) =>
                      commitEntity({
                        ...entity,
                        audioReverbZone: { ...entity.audioReverbZone!, maxDistance },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Wet Mix</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.audioReverbZone.wetLevel}
                    onCommit={(wetLevel) =>
                      commitEntity({
                        ...entity,
                        audioReverbZone: { ...entity.audioReverbZone!, wetLevel },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Decay (s)</span>
                  <BufferedNumberInput
                    step={0.2}
                    min={0.1}
                    max={8}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.audioReverbZone.decaySeconds}
                    onCommit={(decaySeconds) =>
                      commitEntity({
                        ...entity,
                        audioReverbZone: { ...entity.audioReverbZone!, decaySeconds },
                      })
                    }
                  />
                </label>
              </div>

              <label className="flex items-center gap-1.5 text-xs text-[#cfd5e0]">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={entity.audioReverbZone.enabled !== false}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      audioReverbZone: { ...entity.audioReverbZone!, enabled: e.target.checked },
                    })
                  }
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>Zone Active</span>
              </label>
            </section>
          )}

          {/* VideoPlayer */}
          {entity.videoPlayer && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">VideoPlayer</span>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove VideoPlayer"
                  onClick={() => removeComponent('videoPlayer')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <label className="block space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Video Asset (.mp4/.webm)</span>
                <select
                  disabled={readOnly}
                  value={entity.videoPlayer.videoPath}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      videoPlayer: { ...entity.videoPlayer!, videoPath: e.target.value },
                    })
                  }
                  className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                >
                  <option value="">-- Select Video Asset --</option>
                  {videoAssets.map((v) => (
                    <option key={v.path} value={v.path}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Volume</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.videoPlayer.volume}
                    onCommit={(volume) =>
                      commitEntity({
                        ...entity,
                        videoPlayer: { ...entity.videoPlayer!, volume },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#9aa3b5]">Speed</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={0.1}
                    max={4}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.videoPlayer.playbackSpeed}
                    onCommit={(playbackSpeed) =>
                      commitEntity({
                        ...entity,
                        videoPlayer: { ...entity.videoPlayer!, playbackSpeed },
                      })
                    }
                  />
                </label>
              </div>

              <div className="flex items-center gap-3 text-xs text-[#cfd5e0]">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.videoPlayer.loop}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        videoPlayer: { ...entity.videoPlayer!, loop: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Loop</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.videoPlayer.muted}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        videoPlayer: { ...entity.videoPlayer!, muted: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Muted</span>
                </label>
              </div>
            </section>
          )}

          {/* NavMeshAgent */}
          {entity.navMeshAgent && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-white">NavMesh Agent</span>
                </div>
                <div className="flex items-center gap-1">
                  {onBakeNavMesh && (
                    <button
                      type="button"
                      disabled={readOnly}
                      data-testid="bake-navmesh-btn"
                      onClick={onBakeNavMesh}
                      className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-white/10 border border-[#38BDF8]/40 text-[10px] font-medium text-[#38BDF8] disabled:opacity-40"
                    >
                      Bake NavMesh
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={readOnly}
                    aria-label="Remove NavMeshAgent"
                    onClick={() => removeComponent('navMeshAgent')}
                    className="p-1 text-[#8b93a5] hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Speed</span>
                  <BufferedNumberInput
                    step={0.2}
                    min={0.1}
                    max={25}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.navMeshAgent.speed}
                    onCommit={(speed) =>
                      commitEntity({
                        ...entity,
                        navMeshAgent: { ...entity.navMeshAgent!, speed },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Turn °/s</span>
                  <BufferedNumberInput
                    step={15}
                    min={15}
                    max={720}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.navMeshAgent.angularSpeed}
                    onCommit={(angularSpeed) =>
                      commitEntity({
                        ...entity,
                        navMeshAgent: { ...entity.navMeshAgent!, angularSpeed },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Stop Dist</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={0.05}
                    max={10}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.navMeshAgent.stoppingDistance}
                    onCommit={(stoppingDistance) =>
                      commitEntity({
                        ...entity,
                        navMeshAgent: { ...entity.navMeshAgent!, stoppingDistance },
                      })
                    }
                  />
                </label>
              </div>

              <Vec3Input
                label="Destination"
                value={entity.navMeshAgent.destination ?? [0, 0, 0]}
                disabled={readOnly}
                step={0.5}
                onChange={(destination) =>
                  commitEntity({
                    ...entity,
                    navMeshAgent: { ...entity.navMeshAgent!, destination },
                  })
                }
              />
            </section>
          )}

          {/* UICanvas */}
          {entity.uiCanvas && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Layout className="w-3.5 h-3.5 text-[#3b82f6]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-white">UI Canvas (HUD)</span>
                </div>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove UICanvas"
                  onClick={() => removeComponent('uiCanvas')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Render Mode</span>
                  <select
                    aria-label="Canvas Render Mode"
                    disabled={readOnly}
                    value={entity.uiCanvas.renderMode}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        uiCanvas: {
                          ...entity.uiCanvas!,
                          renderMode: e.target.value as UICanvasRenderMode,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                  >
                    <option value="ScreenSpaceOverlay">Screen Overlay</option>
                    <option value="WorldSpace">World Space</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Scale Mode</span>
                  <select
                    aria-label="Canvas Scale Mode"
                    disabled={readOnly}
                    value={entity.uiCanvas.scaleMode ?? 'ScaleWithScreenSize'}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        uiCanvas: {
                          ...entity.uiCanvas!,
                          scaleMode: e.target.value as UICanvasScaleMode,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                  >
                    <option value="ScaleWithScreenSize">Scale With Screen</option>
                    <option value="ConstantPixelSize">Constant Pixel</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Ref Width</span>
                  <BufferedNumberInput
                    ariaLabel="Reference Resolution Width"
                    step={64}
                    min={320}
                    max={3840}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.uiCanvas.referenceResolution?.[0] ?? 1280}
                    onCommit={(rw) =>
                      commitEntity({
                        ...entity,
                        uiCanvas: {
                          ...entity.uiCanvas!,
                          referenceResolution: [
                            rw,
                            entity.uiCanvas!.referenceResolution?.[1] ?? 720,
                          ],
                        },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Ref Height</span>
                  <BufferedNumberInput
                    ariaLabel="Reference Resolution Height"
                    step={32}
                    min={240}
                    max={2160}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.uiCanvas.referenceResolution?.[1] ?? 720}
                    onCommit={(rh) =>
                      commitEntity({
                        ...entity,
                        uiCanvas: {
                          ...entity.uiCanvas!,
                          referenceResolution: [
                            entity.uiCanvas!.referenceResolution?.[0] ?? 1280,
                            rh,
                          ],
                        },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Sort Order</span>
                  <BufferedNumberInput
                    ariaLabel="Canvas Sort Order"
                    step={1}
                    min={-100}
                    max={100}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.uiCanvas.sortOrder}
                    onCommit={(sortOrder) =>
                      commitEntity({
                        ...entity,
                        uiCanvas: { ...entity.uiCanvas!, sortOrder: Math.round(sortOrder) },
                      })
                    }
                  />
                </label>
              </div>
              {entity.uiCanvas.renderMode === 'WorldSpace' && (
                <label className="block space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">World UI Scale</span>
                  <BufferedNumberInput
                    ariaLabel="World Space UI Scale"
                    step={0.1}
                    min={0.2}
                    max={5}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.uiCanvas.worldScale ?? 1}
                    onCommit={(worldScale) =>
                      commitEntity({
                        ...entity,
                        uiCanvas: { ...entity.uiCanvas!, worldScale },
                      })
                    }
                  />
                </label>
              )}
              {onSpawnUiTemplate && (
                <div className="space-y-1 pt-1 border-t border-white/[0.06]">
                  <span className="block text-[10px] text-[#9aa3b5]">1-Click HUD Kits</span>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { id: 'ActionRPG', label: 'Action RPG' },
                        { id: 'SciFiShooter', label: 'Sci-Fi Visor' },
                        { id: 'MinimalTimer', label: 'Match Timer' },
                        { id: 'DialogueOverlay', label: 'Dialogue Box' },
                      ] as const
                    ).map((kit) => (
                      <button
                        key={kit.id}
                        type="button"
                        disabled={readOnly}
                        onClick={() => onSpawnUiTemplate(kit.id)}
                        className="px-2 py-1 rounded-sm bg-[#18181b] hover:bg-[#27272a] border border-white/10 text-[10px] text-[#E6EBF5] text-left disabled:opacity-40"
                      >
                        + {kit.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* UIElement */}
          {entity.uiElement && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Layout className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-white">UI Element</span>
                </div>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove UIElement"
                  onClick={() => removeComponent('uiElement')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Widget Kind</span>
                  <select
                    aria-label="UI Widget Kind"
                    disabled={readOnly}
                    value={entity.uiElement.kind}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        uiElement: {
                          ...entity.uiElement!,
                          kind: e.target.value as UIElementKind,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                  >
                    <option value="Panel">Panel</option>
                    <option value="Text">Text</option>
                    <option value="Image">Image</option>
                    <option value="Button">Button</option>
                    <option value="ProgressBar">ProgressBar</option>
                    <option value="RadialProgress">RadialProgress</option>
                    <option value="DialogueBox">DialogueBox</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Anchor</span>
                  <select
                    aria-label="UI Anchor Preset"
                    disabled={readOnly}
                    value={entity.uiElement.anchor}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        uiElement: {
                          ...entity.uiElement!,
                          anchor: e.target.value as UIAnchorPreset,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                  >
                    <option value="TopLeft">TopLeft</option>
                    <option value="TopCenter">TopCenter</option>
                    <option value="TopRight">TopRight</option>
                    <option value="CenterLeft">CenterLeft</option>
                    <option value="Center">Center</option>
                    <option value="CenterRight">CenterRight</option>
                    <option value="BottomLeft">BottomLeft</option>
                    <option value="BottomCenter">BottomCenter</option>
                    <option value="BottomRight">BottomRight</option>
                    <option value="Stretch">Stretch</option>
                  </select>
                </label>
              </div>

              {/* Visual 3x3 + Stretch Anchor Matrix */}
              <div className="space-y-1">
                <span className="block text-[10px] text-[#9aa3b5]">Anchor Grid</span>
                <div className="flex items-stretch gap-1.5">
                  <div className="grid grid-cols-3 gap-1 flex-1 bg-[#09090b] p-1 rounded-sm border border-white/10">
                    {(
                      [
                        'TopLeft',
                        'TopCenter',
                        'TopRight',
                        'CenterLeft',
                        'Center',
                        'CenterRight',
                        'BottomLeft',
                        'BottomCenter',
                        'BottomRight',
                      ] as UIAnchorPreset[]
                    ).map((preset) => {
                      const active = entity.uiElement!.anchor === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          disabled={readOnly}
                          aria-label={`Anchor ${preset}`}
                          title={preset}
                          onClick={() =>
                            commitEntity({
                              ...entity,
                              uiElement: { ...entity.uiElement!, anchor: preset },
                            })
                          }
                          className={`h-5 rounded-[2px] text-[9px] font-mono border transition-colors ${
                            active
                              ? 'bg-[#38BDF8] text-[#09090b] border-[#38BDF8] font-bold'
                              : 'bg-[#18181b] text-[#8b93a5] border-white/[0.06] hover:text-white'
                          }`}
                        >
                          {preset.replace(/[a-z]/g, '')}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={readOnly}
                    aria-label="Anchor Stretch"
                    onClick={() =>
                      commitEntity({
                        ...entity,
                        uiElement: { ...entity.uiElement!, anchor: 'Stretch' },
                      })
                    }
                    className={`px-2 rounded-sm text-[10px] font-mono border ${
                      entity.uiElement.anchor === 'Stretch'
                        ? 'bg-[#38BDF8] text-[#09090b] border-[#38BDF8] font-bold'
                        : 'bg-[#09090b] text-[#9aa3b5] border-white/10 hover:text-white'
                    }`}
                  >
                    Stretch
                  </button>
                </div>
              </div>

              {entity.uiElement.kind === 'DialogueBox' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="block text-[10px] text-[#9aa3b5]">Speaker Name</span>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={entity.uiElement.speakerName ?? ''}
                      onChange={(e) =>
                        commitEntity({
                          ...entity,
                          uiElement: { ...entity.uiElement!, speakerName: e.target.value },
                        })
                      }
                      className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[10px] text-[#9aa3b5]">Typewriter (ch/s)</span>
                    <BufferedNumberInput
                      step={4}
                      min={5}
                      max={120}
                      decimals={0}
                      disabled={readOnly}
                      value={entity.uiElement.typewriterSpeed ?? 36}
                      onCommit={(typewriterSpeed) =>
                        commitEntity({
                          ...entity,
                          uiElement: { ...entity.uiElement!, typewriterSpeed },
                        })
                      }
                    />
                  </label>
                </div>
              )}

              <label className="block space-y-1">
                <span className="block text-[10px] text-[#9aa3b5]">Label / Text</span>
                <input
                  type="text"
                  aria-label="UI Label Text"
                  disabled={readOnly}
                  value={entity.uiElement.text}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      uiElement: { ...entity.uiElement!, text: e.target.value },
                    })
                  }
                  className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Offset X</span>
                  <BufferedNumberInput
                    ariaLabel="UI Offset X"
                    step={4}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.uiElement.offset[0]}
                    onCommit={(ox) =>
                      commitEntity({
                        ...entity,
                        uiElement: {
                          ...entity.uiElement!,
                          offset: [ox, entity.uiElement!.offset[1]],
                        },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Offset Y</span>
                  <BufferedNumberInput
                    ariaLabel="UI Offset Y"
                    step={4}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.uiElement.offset[1]}
                    onCommit={(oy) =>
                      commitEntity({
                        ...entity,
                        uiElement: {
                          ...entity.uiElement!,
                          offset: [entity.uiElement!.offset[0], oy],
                        },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Width</span>
                  <BufferedNumberInput
                    ariaLabel="UI Width"
                    step={8}
                    min={16}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.uiElement.size[0]}
                    onCommit={(w) =>
                      commitEntity({
                        ...entity,
                        uiElement: {
                          ...entity.uiElement!,
                          size: [w, entity.uiElement!.size[1]],
                        },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Height</span>
                  <BufferedNumberInput
                    ariaLabel="UI Height"
                    step={4}
                    min={12}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.uiElement.size[1]}
                    onCommit={(h) =>
                      commitEntity({
                        ...entity,
                        uiElement: {
                          ...entity.uiElement!,
                          size: [entity.uiElement!.size[0], h],
                        },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Progress</span>
                  <BufferedNumberInput
                    ariaLabel="UI Progress"
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.uiElement.progress}
                    onCommit={(progress) =>
                      commitEntity({
                        ...entity,
                        uiElement: { ...entity.uiElement!, progress },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Font Size</span>
                  <BufferedNumberInput
                    ariaLabel="UI Font Size"
                    step={1}
                    min={8}
                    max={72}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.uiElement.fontSize}
                    onCommit={(fontSize) =>
                      commitEntity({
                        ...entity,
                        uiElement: { ...entity.uiElement!, fontSize },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Radius</span>
                  <BufferedNumberInput
                    ariaLabel="UI Border Radius"
                    step={2}
                    min={0}
                    max={48}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.uiElement.borderRadius ?? 6}
                    onCommit={(borderRadius) =>
                      commitEntity({
                        ...entity,
                        uiElement: { ...entity.uiElement!, borderRadius },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Opacity</span>
                  <BufferedNumberInput
                    ariaLabel="UI Opacity"
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.uiElement.opacity ?? 1}
                    onCommit={(opacity) =>
                      commitEntity({
                        ...entity,
                        uiElement: { ...entity.uiElement!, opacity },
                      })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Text Color</span>
                  <input
                    type="color"
                    aria-label="UI Text Color"
                    disabled={readOnly}
                    value={rgbFloatToHex([
                      entity.uiElement.color[0],
                      entity.uiElement.color[1],
                      entity.uiElement.color[2],
                    ])}
                    onChange={(e) => {
                      const [r, g, b] = hexToRgbFloat(e.target.value);
                      commitEntity({
                        ...entity,
                        uiElement: {
                          ...entity.uiElement!,
                          color: [r, g, b, entity.uiElement!.color[3] ?? 1],
                        },
                      });
                    }}
                    className="w-full h-7 bg-[#09090b] border border-white/10 rounded-sm cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">BG Color</span>
                  <input
                    type="color"
                    aria-label="UI Background Color"
                    disabled={readOnly}
                    value={rgbFloatToHex([
                      entity.uiElement.bgColor[0],
                      entity.uiElement.bgColor[1],
                      entity.uiElement.bgColor[2],
                    ])}
                    onChange={(e) => {
                      const [r, g, b] = hexToRgbFloat(e.target.value);
                      commitEntity({
                        ...entity,
                        uiElement: {
                          ...entity.uiElement!,
                          bgColor: [r, g, b, entity.uiElement!.bgColor[3] ?? 0.85],
                        },
                      });
                    }}
                    className="w-full h-7 bg-[#09090b] border border-white/10 rounded-sm cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Z-Index</span>
                  <BufferedNumberInput
                    ariaLabel="UI Z Index"
                    step={1}
                    min={-50}
                    max={500}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.uiElement.zIndex ?? 0}
                    onCommit={(zIndex) =>
                      commitEntity({
                        ...entity,
                        uiElement: { ...entity.uiElement!, zIndex: Math.round(zIndex) },
                      })
                    }
                  />
                </label>
              </div>

              {entity.uiElement.kind === 'Button' && (
                <label className="block space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">
                    OnClick C# Method
                  </span>
                  <input
                    type="text"
                    disabled={readOnly}
                    placeholder="OnActionClicked"
                    value={entity.uiElement.onClickScriptMethod ?? ''}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        uiElement: {
                          ...entity.uiElement!,
                          interactive: true,
                          onClickScriptMethod: e.target.value,
                        },
                      })
                    }
                    className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs font-mono text-white"
                  />
                </label>
              )}
            </section>
          )}

          {/* SoftBody */}
          {entity.softBody && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.softBody.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        softBody: { ...entity.softBody!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>SoftBody Volume</span>
                </label>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove SoftBody"
                  onClick={() => removeComponent('softBody')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Stiffness</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0.05}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.softBody.stiffness}
                    onCommit={(stiffness) =>
                      commitEntity({ ...entity, softBody: { ...entity.softBody!, stiffness } })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Pressure</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={0.1}
                    max={5}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.softBody.pressure}
                    onCommit={(pressure) =>
                      commitEntity({ ...entity, softBody: { ...entity.softBody!, pressure } })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Damping</span>
                  <BufferedNumberInput
                    step={0.02}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.softBody.damping}
                    onCommit={(damping) =>
                      commitEntity({ ...entity, softBody: { ...entity.softBody!, damping } })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Volume Keep</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.softBody.volumeConservation}
                    onCommit={(volumeConservation) =>
                      commitEntity({
                        ...entity,
                        softBody: { ...entity.softBody!, volumeConservation },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* Vehicle */}
          {entity.vehicle && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.vehicle.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        vehicle: { ...entity.vehicle!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Vehicle 4-Wheel Dynamics</span>
                </label>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove Vehicle"
                  onClick={() => removeComponent('vehicle')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Engine Force</span>
                  <BufferedNumberInput
                    step={100}
                    min={100}
                    max={20000}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.vehicle.engineForce}
                    onCommit={(engineForce) =>
                      commitEntity({ ...entity, vehicle: { ...entity.vehicle!, engineForce } })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Max Steer (°)</span>
                  <BufferedNumberInput
                    step={2}
                    min={5}
                    max={60}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.vehicle.maxSteerDeg}
                    onCommit={(maxSteerDeg) =>
                      commitEntity({ ...entity, vehicle: { ...entity.vehicle!, maxSteerDeg } })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Suspension Stiff</span>
                  <BufferedNumberInput
                    step={2}
                    min={5}
                    max={200}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.vehicle.suspensionStiffness}
                    onCommit={(suspensionStiffness) =>
                      commitEntity({
                        ...entity,
                        vehicle: { ...entity.vehicle!, suspensionStiffness },
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Gear Ratio</span>
                  <BufferedNumberInput
                    step={0.2}
                    min={0.5}
                    max={10}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.vehicle.gearRatio}
                    onCommit={(gearRatio) =>
                      commitEntity({ ...entity, vehicle: { ...entity.vehicle!, gearRatio } })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* Decal */}
          {entity.decal && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.decal.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        decal: { ...entity.decal!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Projected Decal</span>
                </label>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove Decal"
                  onClick={() => removeComponent('decal')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Tint</span>
                  <input
                    type="color"
                    disabled={readOnly}
                    value={rgbFloatToHex([
                      entity.decal.tint[0],
                      entity.decal.tint[1],
                      entity.decal.tint[2],
                    ])}
                    onChange={(e) => {
                      const [r, g, b] = hexToRgbFloat(e.target.value);
                      commitEntity({
                        ...entity,
                        decal: { ...entity.decal!, tint: [r, g, b, entity.decal!.opacity] },
                      });
                    }}
                    className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Opacity</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.decal.opacity}
                    onCommit={(opacity) =>
                      commitEntity({ ...entity, decal: { ...entity.decal!, opacity } })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[#9aa3b5]">Depth</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0.05}
                    max={5}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.decal.projectionDepth}
                    onCommit={(projectionDepth) =>
                      commitEntity({
                        ...entity,
                        decal: { ...entity.decal!, projectionDepth },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* LODGroup */}
          {entity.lodGroup && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.lodGroup.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        lodGroup: { ...entity.lodGroup!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>LOD Group ({entity.lodGroup.levels.length} levels)</span>
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="generate-auto-lod-btn"
                    disabled={readOnly}
                    onClick={() => {
                      const geom = buildBasePrimitiveGeometry(entity.meshRenderer?.meshType ?? 'Sphere');
                      const generated = buildAutoLodGroupComponent(geom, [1, 0.5, 0.22], [18, 42, 95]);
                      geom.dispose();
                      commitEntity({
                        ...entity,
                        lodGroup: generated,
                      });
                    }}
                    className="px-2 py-0.5 rounded bg-[#3b82f6]/20 hover:bg-[#3b82f6]/30 border border-[#3b82f6]/40 text-[10px] font-semibold text-sky-200 whitespace-nowrap"
                  >
                    Generate Auto-LOD
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    aria-label="Remove LODGroup"
                    onClick={() => removeComponent('lodGroup')}
                    className="p-1 text-[#8b93a5] hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              {entity.lodGroup.sourceTriangleCount ? (
                <div className="text-[10px] font-mono text-emerald-300">
                  Auto-LOD Pipeline · Base {entity.lodGroup.sourceTriangleCount} tris
                </div>
              ) : null}
              <div className="space-y-1 text-[10px] font-mono tabular-nums text-[#9AA3B5]">
                {entity.lodGroup.levels.map((lvl, idx) => (
                  <div key={idx} className="flex justify-between">
                    <span>LOD {idx}</span>
                    <span>
                      &le; {lvl.maxDistance}m · {(lvl.triangleRatio * 100).toFixed(0)}%
                      {lvl.triangleCount ? ` (${lvl.triangleCount} tris / ${lvl.vertexCount ?? 0}v)` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* PostProcessVolume */}
          {entity.postProcessVolume && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.postProcessVolume.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        postProcessVolume: { ...entity.postProcessVolume!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Post-Process Volume</span>
                </label>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove PostProcessVolume"
                  onClick={() => removeComponent('postProcessVolume')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <label className="flex items-center gap-1.5 text-[#cfd5e0]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.postProcessVolume.isGlobal}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        postProcessVolume: { ...entity.postProcessVolume!, isGlobal: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Global Volume</span>
                </label>
                <select
                  disabled={readOnly || entity.postProcessVolume.isGlobal}
                  value={entity.postProcessVolume.shape}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      postProcessVolume: {
                        ...entity.postProcessVolume!,
                        shape: e.target.value as 'Box' | 'Sphere',
                      },
                    })
                  }
                  className="bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="Box">Box Bounds</option>
                  <option value="Sphere">Sphere Bounds</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Priority</span>
                  <BufferedNumberInput
                    step={1}
                    min={-10}
                    max={50}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.postProcessVolume.priority}
                    onCommit={(priority) =>
                      commitEntity({
                        ...entity,
                        postProcessVolume: { ...entity.postProcessVolume!, priority: Math.round(priority) },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Weight</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.postProcessVolume.weight}
                    onCommit={(weight) =>
                      commitEntity({
                        ...entity,
                        postProcessVolume: { ...entity.postProcessVolume!, weight },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Blend Dist</span>
                  <BufferedNumberInput
                    step={0.5}
                    min={0}
                    max={25}
                    decimals={1}
                    disabled={readOnly}
                    value={entity.postProcessVolume.blendDistance}
                    onCommit={(blendDistance) =>
                      commitEntity({
                        ...entity,
                        postProcessVolume: { ...entity.postProcessVolume!, blendDistance },
                      })
                    }
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Bloom Int</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={3}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.postProcessVolume.bloomIntensity ?? 0.65}
                    onCommit={(bloomIntensity) =>
                      commitEntity({
                        ...entity,
                        postProcessVolume: {
                          ...entity.postProcessVolume!,
                          bloomIntensity,
                        },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Saturation</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={0}
                    max={2}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.postProcessVolume.colorSaturation ?? 1.15}
                    onCommit={(colorSaturation) =>
                      commitEntity({
                        ...entity,
                        postProcessVolume: {
                          ...entity.postProcessVolume!,
                          colorSaturation,
                        },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Temp</span>
                  <BufferedNumberInput
                    step={0.05}
                    min={-1}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.postProcessVolume.colorTemperature ?? 0.12}
                    onCommit={(colorTemperature) =>
                      commitEntity({
                        ...entity,
                        postProcessVolume: {
                          ...entity.postProcessVolume!,
                          colorTemperature,
                        },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* 3D SPH Fluid Emitter */}
          {entity.fluidEmitter && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.fluidEmitter.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        fluidEmitter: { ...entity.fluidEmitter!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>SPH Fluid Emitter (3D)</span>
                </label>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove FluidEmitter"
                  onClick={() => removeComponent('fluidEmitter')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Max Part</span>
                  <BufferedNumberInput
                    step={16}
                    min={16}
                    max={300}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.fluidEmitter.maxParticles}
                    onCommit={(maxParticles) =>
                      commitEntity({
                        ...entity,
                        fluidEmitter: { ...entity.fluidEmitter!, maxParticles: Math.round(maxParticles) },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Rate / s</span>
                  <BufferedNumberInput
                    step={5}
                    min={1}
                    max={120}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.fluidEmitter.emissionRate}
                    onCommit={(emissionRate) =>
                      commitEntity({
                        ...entity,
                        fluidEmitter: { ...entity.fluidEmitter!, emissionRate },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Viscosity</span>
                  <BufferedNumberInput
                    step={0.02}
                    min={0.01}
                    max={1}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.fluidEmitter.viscosity}
                    onCommit={(viscosity) =>
                      commitEntity({
                        ...entity,
                        fluidEmitter: { ...entity.fluidEmitter!, viscosity },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* Combat Hitbox / Hurtbox */}
          {entity.hitbox && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.hitbox.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        hitbox: { ...entity.hitbox!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Combat {entity.hitbox.role} ({entity.hitbox.shape})</span>
                </label>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove Hitbox"
                  onClick={() => removeComponent('hitbox')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  disabled={readOnly}
                  value={entity.hitbox.role}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      hitbox: { ...entity.hitbox!, role: e.target.value as 'Hitbox' | 'Hurtbox' },
                    })
                  }
                  className="bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="Hitbox">Hitbox (Attacker)</option>
                  <option value="Hurtbox">Hurtbox (Target)</option>
                </select>
                <select
                  disabled={readOnly}
                  value={entity.hitbox.shape}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      hitbox: {
                        ...entity.hitbox!,
                        shape: e.target.value as 'Sphere' | 'Box' | 'Capsule',
                      },
                    })
                  }
                  className="bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="Sphere">Sphere</option>
                  <option value="Box">Box</option>
                  <option value="Capsule">Capsule</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Team</span>
                  <BufferedNumberInput
                    step={1}
                    min={0}
                    max={8}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.hitbox.teamId}
                    onCommit={(teamId) =>
                      commitEntity({
                        ...entity,
                        hitbox: { ...entity.hitbox!, teamId: Math.round(teamId) },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Damage</span>
                  <BufferedNumberInput
                    step={5}
                    min={0}
                    max={500}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.hitbox.damage}
                    onCommit={(damage) =>
                      commitEntity({
                        ...entity,
                        hitbox: { ...entity.hitbox!, damage },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Radius</span>
                  <BufferedNumberInput
                    step={0.1}
                    min={0.1}
                    max={10}
                    decimals={2}
                    disabled={readOnly}
                    value={entity.hitbox.radius}
                    onCommit={(radius) =>
                      commitEntity({
                        ...entity,
                        hitbox: { ...entity.hitbox!, radius },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* Multiplayer NetReplication */}
          {entity.netReplication && (
            <section className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.netReplication.enabled}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        netReplication: { ...entity.netReplication!, enabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Net Replication (#{entity.netReplication.netId})</span>
                </label>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="Remove NetReplication"
                  onClick={() => removeComponent('netReplication')}
                  className="p-1 text-[#8b93a5] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  disabled={readOnly}
                  value={entity.netReplication.ownerPeerId}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      netReplication: {
                        ...entity.netReplication!,
                        ownerPeerId: e.target.value,
                      },
                    })
                  }
                  className="bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="local-player">local-player</option>
                  <option value="server">server</option>
                  <option value="remote-peer">remote-peer</option>
                </select>
                <label className="flex items-center gap-1.5 text-[11px] text-[#cfd5e0]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={entity.netReplication.clientPredicted}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        netReplication: {
                          ...entity.netReplication!,
                          clientPredicted: e.target.checked,
                        },
                      })
                    }
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                  <span>Prediction</span>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Net ID</span>
                  <BufferedNumberInput
                    step={1}
                    min={1}
                    max={99999}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.netReplication.netId}
                    onCommit={(netId) =>
                      commitEntity({
                        ...entity,
                        netReplication: { ...entity.netReplication!, netId: Math.round(netId) },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Relevancy (m)</span>
                  <BufferedNumberInput
                    step={2}
                    min={4}
                    max={250}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.netReplication.relevancyRadius}
                    onCommit={(relevancyRadius) =>
                      commitEntity({
                        ...entity,
                        netReplication: { ...entity.netReplication!, relevancyRadius },
                      })
                    }
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] text-[#9aa3b5]">Rate (Hz)</span>
                  <BufferedNumberInput
                    step={5}
                    min={1}
                    max={60}
                    decimals={0}
                    disabled={readOnly}
                    value={entity.netReplication.updateRateHz}
                    onCommit={(updateRateHz) =>
                      commitEntity({
                        ...entity,
                        netReplication: { ...entity.netReplication!, updateRateHz },
                      })
                    }
                  />
                </label>
              </div>
            </section>
          )}

          {/* Script */}
          {entity.script && (() => {
            const compiledNames = Array.from(
              new Set([
                ...csharpRuntime.getCompiledClassNames(),
                ...scripts.map((s) => s.className),
                'HeroController',
                'OrbitCameraRig',
                'BuoyantCrate',
                'TriggerBeacon',
                'SpinCube',
                'OrbitLight',
                'BouncePhysics',
                'PlayerMover',
              ]),
            );
            const serializedFields = csharpRuntime.getSerializedFields(entity.script.className);
            const overrides = entity.script.serializedValues ?? {};

            return (
              <section className="p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">C# Script Behaviour</span>
                  <button
                    type="button"
                    disabled={readOnly}
                    aria-label="Remove Script"
                    onClick={() => removeComponent('script')}
                    className="p-1 text-[#8b93a5] hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    disabled={readOnly}
                    aria-label="Script Class"
                    value={entity.script.className}
                    onChange={(e) =>
                      commitEntity({
                        ...entity,
                        script: { ...entity.script!, className: e.target.value },
                      })
                    }
                    className="flex-1 bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                  >
                    {compiledNames.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const match = scripts.find(
                        (s) => s.className === entity.script?.className,
                      );
                      if (match) onSelectScriptName(match.filename);
                      if (onOpenCSharpWorkspace) {
                        onOpenCSharpWorkspace(match?.filename);
                      } else {
                        onChangeTab('script');
                      }
                    }}
                    className="px-2 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.07] text-[11px] text-[#cfd5e0] whitespace-nowrap"
                  >
                    Open in C# IDE
                  </button>
                </div>

                {serializedFields.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#8f98ab]">
                      Serialized Fields
                    </div>
                    {serializedFields.map((field) => {
                      const currentVal = Object.prototype.hasOwnProperty.call(overrides, field.name)
                        ? overrides[field.name]
                        : field.defaultValue;
                      const updateOverride = (val: number | string | boolean) =>
                        commitEntity({
                          ...entity,
                          script: {
                            ...entity.script!,
                            serializedValues: {
                              ...(entity.script!.serializedValues ?? {}),
                              [field.name]: val,
                            },
                          },
                        });

                      if (field.fieldType === 'bool') {
                        return (
                          <label
                            key={field.name}
                            className="flex items-center justify-between text-xs text-[#cfd5e0]"
                          >
                            <span className="font-mono text-[11px]">{field.name}</span>
                            <input
                              type="checkbox"
                              disabled={readOnly}
                              checked={Boolean(currentVal)}
                              onChange={(e) => updateOverride(e.target.checked)}
                              className="accent-[var(--orvex-accent,#3b82f6)]"
                            />
                          </label>
                        );
                      }
                      if (field.fieldType === 'string') {
                        return (
                          <label key={field.name} className="block space-y-0.5">
                            <span className="block font-mono text-[10px] text-[#9aa3b5]">
                              {field.name}
                            </span>
                            <input
                              type="text"
                              disabled={readOnly}
                              value={String(currentVal ?? '')}
                              onChange={(e) => updateOverride(e.target.value)}
                              className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                            />
                          </label>
                        );
                      }
                      return (
                        <label key={field.name} className="block space-y-0.5">
                          <span className="block font-mono text-[10px] text-[#9aa3b5]">
                            {field.name}
                          </span>
                          <BufferedNumberInput
                            step={field.fieldType === 'int' ? 1 : 0.1}
                            decimals={field.fieldType === 'int' ? 0 : 2}
                            disabled={readOnly}
                            ariaLabel={`Field ${field.name}`}
                            value={Number(currentVal ?? 0)}
                            onCommit={(num) => updateOverride(field.fieldType === 'int' ? Math.round(num) : num)}
                          />
                        </label>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })()}

          {/* Add Component */}
          {availableToAdd.length > 0 && (
            <section className="p-3">
              <div className="flex gap-1.5">
                <select
                  disabled={readOnly}
                  aria-label="Add Component"
                  value={addKey}
                  onChange={(e) => setAddKey(e.target.value as ComponentKey | '')}
                  className="flex-1 bg-[#09090b] border border-white/10 rounded px-2 py-1.5 text-xs text-white"
                >
                  <option value="">Select component...</option>
                  {availableToAdd.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={readOnly || !addKey}
                  onClick={() => addKey && handleAddComponent(addKey)}
                  className="px-3 py-1.5 rounded bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-xs font-medium text-white whitespace-nowrap"
                >
                  + Add
                </button>
              </div>
            </section>
          )}
        </div>
      )}
    </aside>
  );
};
