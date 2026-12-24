import React, { useEffect, useState } from 'react';
import { ScrubAxisInput } from '../layout/StudioPrimitives';
import { CSharpDiagnostic, CSharpRuntime } from '../../engine/scripting/csharpRuntime';
import { TerrainBrushSettings } from '../../engine/world/terrainBrush';
import {
  AssetEntry,
  ComponentKey,
  EntityData,
  EnvironmentSettings,
  PrefabOverrideEntry,
  SceneDocument,
  ScriptAssetFile,
  Vec3,
} from '../../engine/core/types';
import type { UiTemplateKitId } from '../../engine/scene/uiLayout';

export interface InspectorPanelProps {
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
  prefabOverrides?: PrefabOverrideEntry[];
  onApplyPrefabOverride?: (entityId: string, overrideEntry: PrefabOverrideEntry) => void;
  onRevertPrefabOverride?: (entityId: string, overrideEntry: PrefabOverrideEntry) => void;
  onCreatePrefabVariant?: (entityId: string) => void;
  onBakeNavMesh?: () => void;
  onBakeVoxelGi?: () => void;
  onBakeLightmaps?: () => void;
  onSpawnUiTemplate?: (templateId: UiTemplateKitId) => void;
  selectedIds?: string[];
  inspectorLockedEntityId?: string | null;
  onToggleInspectorLock?: (entityId: string | null) => void;
  onBatchTransformOffset?: (deltaPos: [number, number, number]) => void;
  onUpdateScene?: (updater: (prev: SceneDocument) => SceneDocument, logMsg?: string) => void;
  onToggleSolo?: () => void;
  isSoloActive?: boolean;
  className?: string;
}

export interface ComponentInspectorContext {
  entity: EntityData;
  allEntities: EntityData[];
  readOnly: boolean;
  commitEntity: (next: EntityData, componentKey?: ComponentKey) => void;
  removeComponent: (key: ComponentKey) => void;
  modelAssets: AssetEntry[];
  textureAssets: AssetEntry[];
  videoAssets: AssetEntry[];
  audioAssets: AssetEntry[];
  scripts: ScriptAssetFile[];
  selectedScriptName: string;
  csharpRuntime: CSharpRuntime;
  terrainBrush?: TerrainBrushSettings;
  onChangeTerrainBrush?: (patch: Partial<TerrainBrushSettings>) => void;
  onOpenTimeline?: () => void;
  onOpenCSharpWorkspace?: (filename?: string) => void;
  onSelectScriptName: (filename: string) => void;
  onChangeTab: (tab: 'entity' | 'environment' | 'script') => void;
  onBakeNavMesh?: () => void;
  onBakeLightmaps?: () => void;
  onSpawnUiTemplate?: (templateId: UiTemplateKitId) => void;
}

export function rgbFloatToHex(rgb: [number, number, number]): string {
  const toByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(rgb[0])}${toByte(rgb[1])}${toByte(rgb[2])}`;
}

export function hexToRgbFloat(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [1, 1, 1];
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

export const BufferedNumberInput: React.FC<{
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
        'w-full h-[22px] bg-[#141417] border border-white/[0.09] hover:border-white/[0.18] rounded-[3px] px-2 text-[11px] font-mono tabular-nums text-[#ececef] focus:outline-none focus:border-[var(--orvex-accent,#0e76d8)] transition-colors'
      }
    />
  );
};

const AXES = ['X', 'Y', 'Z'] as const;

export const Vec3Input: React.FC<{
  label: string;
  value: Vec3;
  disabled: boolean;
  step?: number;
  min?: number;
  onChange: (next: Vec3) => void;
}> = ({ label, value, disabled, step = 0.1, min, onChange }) => {
  return (
    <div className="grid grid-cols-[minmax(68px,32%)_minmax(0,1fr)] items-center gap-1.5 min-h-[22px]">
      <span className="text-[11px] text-[#a1a1aa] truncate whitespace-nowrap" title={label}>
        {label}
      </span>
      <div className="grid grid-cols-3 gap-1 min-w-0">
        {AXES.map((axis, idx) => (
          <ScrubAxisInput
            key={axis}
            axis={axis}
            step={step}
            min={min}
            disabled={disabled}
            ariaLabel={`${label} ${axis}`}
            value={value[idx]}
            onChange={(num) => {
              const copy: Vec3 = [value[0], value[1], value[2]];
              copy[idx] = num;
              onChange(copy);
            }}
          />
        ))}
      </div>
    </div>
  );
};
