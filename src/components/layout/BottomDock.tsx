import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Cpu,
  FileCode2,
  FileText,
  Film,
  Folder,
  HardDrive,
  History,
  Layers,
  LayoutGrid,
  Package,
  Palette,
  ShieldCheck,
  Star,
  Terminal,
  Trash2,
  Upload,
  Workflow,
  Wrench,
} from 'lucide-react';
import { OrvexAudioRuntime } from '../../engine/audio/audio';
import { CSharpDebugSnapshot, CSharpRuntime } from '../../engine/scripting/csharpRuntime';
import { NetEntitySnapshot, ReplicationGraphEngine } from '../../engine/network/netcode';
import { ProjectHealthIssue } from '../../engine/editor/projectHealth';
import { SceneRecoverySnapshot } from '../../engine/editor/sceneRecovery';
import { ProfilerRemediationAction } from '../../engine/editor/profilerTelemetry';
import { serializeSceneJson } from '../../engine/scene/sceneOps';
import {
  AssetImportMeta,
  fetchAssetImportMetaFromServer,
  getAssetImportMeta,
  saveAssetImportMeta,
  saveAssetImportMetaToServer,
} from '../../engine/assets/assetPipeline';
import { generateAssetThumbnail } from '../../engine/assets/assetThumbnail';
import { render3DAssetThumbnail } from '../../engine/assets/assetThumbnail3D';
import {
  AssetEntry,
  ConsoleLogEntry,
  EntityData,
  EnvironmentSettings,
  PlayState,
  ProjectConfig,
  QualityPreset,
  SceneDocument,
  ScriptAssetFile,
  ShaderGraphDocument,
  Vec3,
  Vec4,
  ViewportDebugMode,
  ViewportTelemetry,
  WorkspaceSettings,
} from '../../engine/core/types';
import type { CollisionLogEntry, PivotMode, SelectionSetMap } from '../../engine/systems/packs/studioWave1';
import type { SteppedPreviewInterval } from '../../engine/animation/animationStudioWave1';
import type { GpuMemorySnapshot } from '../../renderer/features/wave1ViewportTools';
import { OverlayVisibilityFlags } from '../../renderer/features/lightingOverlays';
import type { CameraSequencerCut } from '../animation/AnimationTimeline';
import type { CoreSystemsSubTab } from '../workbenches/CoreSystemsPanel';
import { EditorErrorBoundary } from './EditorErrorBoundary';
import type { WorkbenchDebugRay } from '../workbenches/EngineWorkbenchPanel';
import type { HubLegacySuite } from '../workbenches/UnifiedStudioHub';

const AnimationTimeline = lazy(() =>
  import('../animation/AnimationTimeline').then((m) => ({ default: m.AnimationTimeline })),
);
const CSharpExplorerPanel = lazy(() =>
  import('../code/CSharpExplorerPanel').then((m) => ({ default: m.CSharpExplorerPanel })),
);
const CoreSystemsPanel = lazy(() =>
  import('../workbenches/CoreSystemsPanel').then((m) => ({ default: m.CoreSystemsPanel })),
);
const ProfilerPanel = lazy(() =>
  import('../diagnostics/ProfilerPanel').then((m) => ({ default: m.ProfilerPanel })),
);
const ProjectHealthPanel = lazy(() =>
  import('../diagnostics/ProjectHealthPanel').then((m) => ({ default: m.ProjectHealthPanel })),
);
const ShaderGraphEditor = lazy(() =>
  import('../graphs/ShaderGraphEditor').then((m) => ({ default: m.ShaderGraphEditor })),
);
const SystemInspectorPanel = lazy(() =>
  import('../inspector/SystemInspectorPanel').then((m) => ({ default: m.SystemInspectorPanel })),
);
const UnifiedStudioHub = lazy(() =>
  import('../workbenches/UnifiedStudioHub').then((m) => ({ default: m.UnifiedStudioHub })),
);
const VisualScriptingEditor = lazy(() =>
  import('../graphs/VisualScriptingEditor').then((m) => ({ default: m.VisualScriptingEditor })),
);
const UndoHistoryPanel = lazy(() =>
  import('../diagnostics/HistoryAndGpuPanel').then((m) => ({ default: m.UndoHistoryPanel })),
);
const GpuMemoryPanel = lazy(() =>
  import('../diagnostics/HistoryAndGpuPanel').then((m) => ({ default: m.GpuMemoryPanel })),
);

const DockLazyFallback: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex items-center justify-center h-full min-h-[100px] text-xs text-zinc-400">
    Loading {label}...
  </div>
);

export type BottomDockTab =
  | 'assets'
  | 'systems'
  | 'hub'
  | 'studio50'
  | 'nextgen30'
  | 'nextwave50'
  | 'csharp'
  | 'timeline'
  | 'shader'
  | 'visualScript'
  | 'workbench'
  | 'profiler'
  | 'history'
  | 'gpu'
  | 'health'
  | 'pipeline'
  | 'console'
  | 'json';

interface BottomDockProps {
  projectConfig: ProjectConfig;
  isCoreMode?: boolean;
  sceneFiles: string[];
  assetFiles: string[];
  assetsList?: AssetEntry[];
  prefabList?: Array<{ name: string; assetPath: string }>;
  sceneDoc: SceneDocument;
  selectedEntity?: EntityData | null;
  allEntities?: EntityData[];
  timelineScrubTime?: number;
  activeTab?: BottomDockTab;
  scripts?: ScriptAssetFile[];
  selectedScriptName?: string;
  jumpToScriptLine?: { filename: string; line: number; token: number } | null;
  csharpRuntime?: CSharpRuntime;
  debugSnapshot?: CSharpDebugSnapshot | null;
  onDebugContinue?: () => void;
  onDebugStepOver?: () => void;
  onDebugStepInto?: () => void;
  onDebugStop?: () => void;
  netEngine?: ReplicationGraphEngine;
  netSnapshots?: NetEntitySnapshot[];
  className?: string;
  collapsed?: boolean;
  onToggleCollapse?: (collapsed: boolean) => void;
  onChangeTab?: (tab: BottomDockTab) => void;
  onChangeTimelineScrub?: (timeSec: number) => void;
  onUpdateEntity?: (updated: EntityData) => void;
  onSelectScriptName?: (filename: string) => void;
  onSaveAndCompileScript?: (filename: string, content: string) => {
    success: boolean;
    className: string;
    diagnostics: Array<{ line: number; column: number; message: string }>;
  };
  onCreateCSharpScript?: (payload: {
    filename: string;
    content: string;
    attachToEntityId?: string;
  }) => Promise<boolean> | boolean;
  onRenameCSharpScript?: (oldFilename: string, newFilename: string) => Promise<boolean> | boolean;
  onDeleteCSharpScript?: (filename: string) => Promise<boolean> | boolean;
  onAttachScriptToSelected?: (className: string, assetPath?: string) => void;
  onGenerateCSharpScript?: (payload: {
    filename: string;
    className: string;
    content: string;
    attachToEntityId: string;
  }) => void;
  onApplyShaderGraphMaterial?: (
    entityId: string,
    patch: {
      albedoColor: Vec4;
      metallic: number;
      roughness: number;
      clearcoat: number;
      emissiveColor: Vec3;
      emissiveStrength: number;
      shaderGraphName: string;
      shaderGraph?: ShaderGraphDocument;
    },
  ) => void;
  viewportTelemetry?: ViewportTelemetry | null;
  onApplyQualityPreset?: (preset: Exclude<QualityPreset, 'Custom'>) => void;
  onOpenCopilotWithContext?: (prompt: string, mode?: 'scene' | 'shader' | 'script' | 'diagnose') => void;
  onAssetsUploaded?: (uploaded: AssetEntry[], warnings?: string[]) => void;
  onSelectScriptDiagnostic?: (filename: string, line: number) => void;
  onLocateEntity?: (entityId: string) => void;
  onLocateScript?: (filename: string) => void;
  onApplyHealthFix?: (issue: ProjectHealthIssue) => void;
  onOpenLightingDebugger?: () => void;
  logs: ConsoleLogEntry[];
  readOnly: boolean;
  height?: number;
  onLoadSceneByName: (filename: string) => void;
  onSaveSceneAs: (filename: string) => void;
  onSpawnAsset: (assetName: string) => void;
  onInstantiatePrefab?: (assetPath: string) => void;
  onUpdateProjectName: (name: string) => void;
  onClearLogs: () => void;
  externalShaderGraph?: ShaderGraphDocument | null;
  cameraCuts?: CameraSequencerCut[];
  onChangeCameraCuts?: (cuts: CameraSequencerCut[]) => void;
  showOnionSkin?: boolean;
  onToggleOnionSkin?: () => void;
  debugRay?: WorkbenchDebugRay | null;
  onDebugRayChange?: (ray: WorkbenchDebugRay | null) => void;
  onUpdateScene?: (updater: (prev: SceneDocument) => SceneDocument, logMsg?: string) => void;
  onUpdateSceneDirect?: (nextDoc: SceneDocument) => void;
  onSelectEntity?: (id: string | null) => void;
  onSendLockAction?: (entityId: string, lock: boolean) => void;
  onLog?: (level: 'INFO' | 'WARN' | 'ERROR', category: string, message: string) => void;
  lastSavedScene?: SceneDocument | null;
  projectRoot?: string;
  activeSceneFilename?: string;
  audioRuntime?: OrvexAudioRuntime | null;
  systemsSubTab?: CoreSystemsSubTab;
  onChangeSystemsSubTab?: (tab: CoreSystemsSubTab) => void;
  onRestoreRecoveryScene?: (snapshot: SceneRecoverySnapshot) => void;
  onOpenExportModal?: () => void;
  overlayFlags?: OverlayVisibilityFlags;
  debugMode?: ViewportDebugMode;
  onChangeDebugMode?: (mode: ViewportDebugMode) => void;
  onToggleOverlayFlag?: (key: keyof OverlayVisibilityFlags) => void;
  onApplyProfilerAction?: (action: ProfilerRemediationAction) => void;
  selectedIds?: string[];
  workspaceSettings?: WorkspaceSettings;
  onUpdateWorkspaceSettings?: (patch: Partial<WorkspaceSettings>) => void;
  onUpdateEnvironment?: (updater: (prev: EnvironmentSettings) => EnvironmentSettings) => void;
  undoTimeline?: {
    undoItems: Array<{ index: number; label: string; kind: 'command' | 'snapshot'; timestampMs: number }>;
    redoItems: Array<{ index: number; label: string; kind: 'command' | 'snapshot'; timestampMs: number }>;
  };
  onJumpToUndoCount?: (targetUndoCount: number) => void;
  onOpenDevConsole?: () => void;
  onJoinNetRoom?: (roomId: string) => void;
  onOpenPhotoMode?: () => void;
  detached?: boolean;
  onToggleDetach?: () => void;
  playState?: PlayState;
  activeProjectId?: string | null;
  isolatedIds?: string[];
  onChangeIsolatedIds?: (ids: string[]) => void;
  layerVisibilityMask?: number;
  layerLockMask?: number;
  onChangeLayerVisibilityMask?: (mask: number) => void;
  onChangeLayerLockMask?: (mask: number) => void;
  selectionSets?: SelectionSetMap;
  onSaveSelectionSet?: (slot: number) => void;
  onRecallSelectionSet?: (slot: number) => void;
  onClearSelectionSet?: (slot: number) => void;
  pivotMode?: PivotMode;
  onChangePivotMode?: (mode: PivotMode) => void;
  cursor3D?: Vec3;
  onChangeCursor3D?: (pos: Vec3) => void;
  simTimeScale?: number;
  onChangeSimTimeScale?: (scale: number) => void;
  onStepPhysicsOnce?: () => void;
  collisionLog?: CollisionLogEntry[];
  onClearCollisionLog?: () => void;
  favoriteAssets?: string[];
  onToggleFavoriteAsset?: (assetPath: string) => void;
  onAssetDeleted?: (assetPath: string) => void;
  onProjectRestored?: () => void;
  onPreviewEntity?: (updated: EntityData) => void;
  autoKeyEnabled?: boolean;
  onToggleAutoKey?: () => void;
  timelineFps?: number;
  onChangeTimelineFps?: (fps: number) => void;
  loopIn?: number;
  loopOut?: number;
  onChangeLoopRange?: (inSec: number, outSec: number) => void;
  steppedInterval?: SteppedPreviewInterval;
  onChangeSteppedInterval?: (interval: SteppedPreviewInterval) => void;
  onCaptureEntityBones?: (entityId: string) => Record<string, Vec3> | undefined;
  requestGpuSnapshot?: () => GpuMemorySnapshot | null;
  onPurgeGpuCache?: () => number;
  animLodEnabled?: boolean;
  onToggleAnimLod?: (enabled: boolean) => void;
}

const CHANNEL_FILTERS = ['ALL', 'Engine', 'Render', 'C#', 'Assets', 'Physics'] as const;

function extTextColor(ext: string): string {
  const e = ext.toLowerCase();
  if (['.glb', '.gltf', '.fbx', '.obj', '.dae', '.stl', '.ply', '.blend'].includes(e)) return 'text-sky-400';
  if (e === '.cs') return 'text-emerald-400';
  if (e === '.orvexprefab') return 'text-sky-300';
  if (['.mp4', '.webm', '.mov'].includes(e)) return 'text-purple-400';
  if (['.wav', '.mp3', '.ogg', '.flac'].includes(e)) return 'text-amber-400';
  return 'text-zinc-400';
}

const AssetThumbImg: React.FC<{ asset: AssetEntry; fallbackUrl: string }> = ({ asset, fallbackUrl }) => {
  const [src, setSrc] = useState<string>(fallbackUrl);
  useEffect(() => {
    setSrc(fallbackUrl);
    const ext = (asset.extension || '').toLowerCase();
    if (!['.glb', '.gltf', '.orvexmat', '.orvexprefab'].includes(ext)) return;
    let cancelled = false;
    void render3DAssetThumbnail({ assetPath: asset.path, extension: ext, size: 64 }).then((rendered) => {
      if (!cancelled && rendered) setSrc(rendered);
    });
    return () => {
      cancelled = true;
    };
  }, [asset.path, asset.extension, fallbackUrl]);

  return (
    <img
      src={src}
      alt=""
      width={22}
      height={22}
      referrerPolicy="no-referrer"
      className="w-5.5 h-5.5 rounded-sm border border-white/10 shrink-0 bg-zinc-950"
    />
  );
};

export const BottomDock: React.FC<BottomDockProps> = ({
  projectConfig,
  isCoreMode = false,
  sceneFiles,
  assetFiles,
  assetsList = [],
  prefabList = [],
  sceneDoc,
  selectedEntity = null,
  allEntities,
  timelineScrubTime = 0,
  activeTab: controlledTab,
  scripts = [],
  selectedScriptName = '',
  jumpToScriptLine = null,
  csharpRuntime,
  debugSnapshot = null,
  onDebugContinue,
  onDebugStepOver,
  onDebugStepInto,
  onDebugStop,
  netEngine,
  netSnapshots,
  className = '',
  collapsed: controlledCollapsed,
  onToggleCollapse,
  onChangeTab,
  onChangeTimelineScrub,
  onUpdateEntity,
  onSelectScriptName,
  onSaveAndCompileScript,
  onCreateCSharpScript,
  onRenameCSharpScript,
  onDeleteCSharpScript,
  onAttachScriptToSelected,
  onGenerateCSharpScript,
  onApplyShaderGraphMaterial,
  viewportTelemetry = null,
  onApplyQualityPreset,
  onOpenCopilotWithContext,
  onAssetsUploaded,
  onSelectScriptDiagnostic,
  onLocateEntity,
  onLocateScript,
  onApplyHealthFix,
  onOpenLightingDebugger,
  logs,
  readOnly,
  height = 172,
  onLoadSceneByName,
  onSaveSceneAs,
  onSpawnAsset,
  onInstantiatePrefab,
  onUpdateProjectName,
  onClearLogs,
  externalShaderGraph = null,
  cameraCuts = [],
  onChangeCameraCuts,
  showOnionSkin = true,
  onToggleOnionSkin,
  debugRay = null,
  onDebugRayChange,
  onUpdateScene,
  onUpdateSceneDirect,
  onSelectEntity,
  onSendLockAction,
  onLog,
  lastSavedScene,
  projectRoot = 'default',
  activeSceneFilename = 'MainScene.orvexscene',
  audioRuntime = null,
  systemsSubTab,
  onChangeSystemsSubTab,
  onRestoreRecoveryScene,
  onOpenExportModal,
  overlayFlags,
  debugMode = 'Lit',
  onChangeDebugMode,
  onToggleOverlayFlag,
  onApplyProfilerAction,
  selectedIds = [],
  workspaceSettings,
  onUpdateWorkspaceSettings,
  onUpdateEnvironment,
  undoTimeline,
  onJumpToUndoCount,
  onOpenDevConsole,
  onJoinNetRoom,
  onOpenPhotoMode,
  detached = false,
  onToggleDetach,
  onToggleOverlayFlag: _onToggleOverlayFlag,
  playState = 'edit',
  activeProjectId = null,
  isolatedIds = [],
  onChangeIsolatedIds,
  layerVisibilityMask = -1,
  layerLockMask = 0,
  onChangeLayerVisibilityMask,
  onChangeLayerLockMask,
  selectionSets = {},
  onSaveSelectionSet,
  onRecallSelectionSet,
  onClearSelectionSet,
  pivotMode = 'Active',
  onChangePivotMode,
  cursor3D = [0, 0, 0],
  onChangeCursor3D,
  simTimeScale = 1,
  onChangeSimTimeScale,
  onStepPhysicsOnce,
  collisionLog = [],
  onClearCollisionLog,
  favoriteAssets = [],
  onToggleFavoriteAsset,
  onAssetDeleted,
  onProjectRestored,
  onPreviewEntity,
  autoKeyEnabled = false,
  onToggleAutoKey,
  timelineFps = 30,
  onChangeTimelineFps,
  loopIn = 0,
  loopOut = 5.0,
  onChangeLoopRange,
  steppedInterval = 1,
  onChangeSteppedInterval,
  onCaptureEntityBones,
  requestGpuSnapshot,
  onPurgeGpuCache,
  animLodEnabled = true,
  onToggleAnimLod,
}) => {
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const collapsed = controlledCollapsed ?? internalCollapsed;
  const setCollapsedState = (next: boolean) => {
    if (onToggleCollapse) onToggleCollapse(next);
    else setInternalCollapsed(next);
  };

  const [internalTab, setInternalTab] = useState<BottomDockTab>('assets');
  const activeTab = controlledTab ?? internalTab;
  const [authoringMenuOpen, setAuthoringMenuOpen] = useState(false);
  const [authoringMenuPos, setAuthoringMenuPos] = useState<{ bottom: number; left: number }>({
    bottom: 44,
    left: 16,
  });
  const authoringMenuRef = useRef<HTMLDivElement | null>(null);
  const [logFilter, setLogFilter] = useState<'ALL' | 'INFO' | 'WARN' | 'ERROR'>('ALL');
  const [channelFilter, setChannelFilter] = useState<(typeof CHANNEL_FILTERS)[number]>('ALL');
  const [newSceneName, setNewSceneName] = useState('');
  const [projectDraft, setProjectDraft] = useState(projectConfig.name);
  const [copiedJson, setCopiedJson] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [assetCategoryFilter, setAssetCategoryFilter] = useState<string>('ALL');
  const [editingMetaAsset, setEditingMetaAsset] = useState<AssetImportMeta | null>(null);
  const [pendingDeleteAsset, setPendingDeleteAsset] = useState<{
    assetPath: string;
    loading: boolean;
    references: Array<{ sourceType: string; sourcePath: string; detail: string }>;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!authoringMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (authoringMenuRef.current && !authoringMenuRef.current.contains(e.target as Node)) {
        setAuthoringMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [authoringMenuOpen]);

  useLayoutEffect(() => {
    if (!authoringMenuOpen) return;
    const updatePos = () => {
      const el = authoringMenuRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const menuWidth = 176;
      const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - menuWidth - 8));
      const bottom = Math.max(8, window.innerHeight - rect.top + 6);
      setAuthoringMenuPos({ bottom, left });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    return () => window.removeEventListener('resize', updatePos);
  }, [authoringMenuOpen]);

  useEffect(() => {
    setProjectDraft(projectConfig.name);
  }, [projectConfig.name]);

  const filteredLogs = logs.filter((entry) => {
    if (logFilter !== 'ALL' && entry.level !== logFilter) return false;
    if (channelFilter === 'ALL') return true;
    const cat = entry.category.toLowerCase();
    if (channelFilter === 'C#') return cat.includes('c#') || cat.includes('script');
    if (channelFilter === 'Render') return cat.includes('render') || cat.includes('light') || cat.includes('shadow');
    if (channelFilter === 'Assets') return cat.includes('asset');
    if (channelFilter === 'Physics') return cat.includes('phys');
    if (channelFilter === 'Engine') return cat.includes('engine') || cat.includes('scene') || cat.includes('project') || cat.includes('runtime') || cat.includes('editor') || cat.includes('export');
    return true;
  });
  const errorCount = logs.filter((l) => l.level === 'ERROR').length;

  const selectTab = (tab: BottomDockTab) => {
    if (onChangeTab) onChangeTab(tab);
    else setInternalTab(tab);
    if (collapsed) setCollapsedState(false);
  };

  const handleSaveAs = () => {
    const trimmed = newSceneName.trim();
    if (!trimmed || readOnly) return;
    onSaveSceneAs(trimmed);
    setNewSceneName('');
  };

  const handleCopyJson = () => {
    navigator.clipboard?.writeText(serializeSceneJson(sceneDoc)).then(() => {
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1400);
    });
  };

  const uploadFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0 || readOnly) return;
    setUploading(true);
    try {
      const encoded = await Promise.all(
        list.map(async (file) => {
          const buf = new Uint8Array(await file.arrayBuffer());
          let bin = '';
          const chunk = 0x8000;
          for (let i = 0; i < buf.length; i += chunk) {
            bin += String.fromCharCode(...buf.subarray(i, i + chunk));
          }
          return {
            filename: file.name,
            dataBase64: btoa(bin),
          };
        }),
      );
      const res = await fetch('/api/assets/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: encoded }),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        onAssetsUploaded?.(data.uploaded ?? [], data.warnings ?? []);
      }
    } catch {
      // ignore
    } finally {
      setUploading(false);
    }
  };

  const displayAssets: AssetEntry[] =
    assetsList.length > 0
      ? assetsList
      : assetFiles.map((f) => {
          const idx = f.lastIndexOf('.');
          const ext = idx >= 0 ? f.slice(idx).toLowerCase() : '';
          const clean = `Assets/${f.replace(/^Assets\//i, '')}`;
          return {
            uuid: f,
            name: f.split('/').pop() || f,
            path: clean,
            assetPath: clean,
            url: `/project-assets/${f.replace(/^Assets\//i, '')}`,
            category: ext === '.cs' ? 'Script' : ext === '.orvexmat' ? 'Material' : ext === '.orvexprefab' ? 'Prefab' : 'Other',
            extension: ext,
            ext,
            sizeBytes: 0,
            size: 0,
          };
        });

  return (
    <section
      data-testid="bottom-dock"
      data-ui-capture="true"
      onPointerDown={(e) => e.stopPropagation()}
      style={collapsed ? undefined : { height }}
      className={`${
        collapsed ? 'h-[30px]' : ''
      } shrink-0 bg-[#1e1e22] ${
        detached
          ? 'rounded-[4px] border border-white/[0.16] shadow-2xl'
          : 'border-t border-white/[0.08]'
      } flex flex-col min-h-0 overflow-hidden ${className}`}
    >
      <div className="h-[30px] px-1.5 border-b border-white/[0.06] flex items-center justify-between bg-[#161619] shrink-0 select-none overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-0.5 h-full shrink-0">
          <button
            type="button"
            data-testid="dock-tab-assets"
            onClick={() => selectTab('assets')}
            style={
              activeTab === 'assets' && !collapsed
                ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
                : undefined
            }
            className={`flex items-center gap-1.5 px-2.5 h-full text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'assets' && !collapsed
                ? 'bg-[#242429] text-white'
                : 'text-zinc-300 hover:text-white border-transparent hover:bg-white/[0.04]'
            }`}
          >
            <Folder className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
            <span>Content Drawer</span>
            <span className="hidden xl:inline text-[9px] font-mono text-zinc-500">Ctrl+Space</span>
          </button>
          <span className="h-3.5 w-px bg-white/[0.08] mx-0.5 shrink-0" aria-hidden="true" />
          <button
            type="button"
            data-testid="dock-tab-console"
            onClick={() => selectTab('console')}
            style={
              activeTab === 'console' && !collapsed
                ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
                : undefined
            }
            className={`flex items-center gap-1.5 px-2.5 h-full text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'console' && !collapsed
                ? 'bg-[#242429] text-white'
                : 'text-zinc-400 hover:text-white border-transparent hover:bg-white/[0.04]'
            }`}
          >
            <Terminal className="w-3 h-3 text-zinc-400" aria-hidden="true" />
            <span>Output Log</span>
            <span className="font-mono text-[10px] tabular-nums text-zinc-500">({logs.length})</span>
            {errorCount > 0 && (
              <span className="font-mono text-[10px] text-[#e05252]">· {errorCount} err</span>
            )}
          </button>
          <button
            type="button"
            data-testid="dock-tab-systems"
            onClick={() => selectTab('systems')}
            style={
              activeTab === 'systems' && !collapsed
                ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
                : undefined
            }
            className={`flex items-center gap-1.5 px-2 h-full text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'systems' && !collapsed
                ? 'bg-[#242429] text-white'
                : 'text-zinc-400 hover:text-white border-transparent hover:bg-white/[0.04]'
            }`}
          >
            <Cpu className="w-3 h-3 text-zinc-400" aria-hidden="true" />
            <span>Systems</span>
          </button>
          <button
            type="button"
            data-testid="dock-tab-hub"
            onClick={() => selectTab('hub')}
            title="Unified Studio Hub (Ctrl+Shift+U)"
            style={
              ['hub', 'studio50', 'nextgen30', 'nextwave50'].includes(activeTab) && !collapsed
                ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
                : undefined
            }
            className={`flex items-center gap-1.5 px-2 h-full text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              ['hub', 'studio50', 'nextgen30', 'nextwave50'].includes(activeTab) && !collapsed
                ? 'bg-[#242429] text-white'
                : 'text-zinc-400 hover:text-white border-transparent hover:bg-white/[0.04]'
            }`}
          >
            <LayoutGrid className="w-3 h-3 text-zinc-400" aria-hidden="true" />
            <span>Studio Hub</span>
          </button>
          {csharpRuntime && (
            <button
              type="button"
              data-testid="dock-tab-csharp"
              onClick={() => selectTab('csharp')}
              style={
                activeTab === 'csharp' && !collapsed
                  ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
                  : undefined
              }
              className={`flex items-center gap-1.5 px-2 h-full text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'csharp' && !collapsed
                  ? 'bg-[#242429] text-white'
                  : 'text-zinc-400 hover:text-white border-transparent hover:bg-white/[0.04]'
              }`}
            >
              <Code2 className="w-3 h-3 text-zinc-400" aria-hidden="true" />
              <span>C# ({scripts.length})</span>
              {debugSnapshot && (
                <span className="font-mono text-[9px] text-[#e59f1a]">· PAUSED</span>
              )}
            </button>
          )}
          {csharpRuntime && (
            <button
              type="button"
              data-testid="dock-tab-health"
              onClick={() => selectTab('health')}
              style={
                activeTab === 'health' && !collapsed
                  ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
                  : undefined
              }
              className={`flex items-center gap-1.5 px-2 h-full text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'health' && !collapsed
                  ? 'bg-[#242429] text-white'
                  : 'text-zinc-400 hover:text-white border-transparent hover:bg-white/[0.04]'
              }`}
            >
              <ShieldCheck className="w-3 h-3 text-zinc-400" aria-hidden="true" />
              <span>Health</span>
            </button>
          )}
          <button
            type="button"
            data-testid="dock-tab-profiler"
            onClick={() => selectTab('profiler')}
            style={
              activeTab === 'profiler' && !collapsed
                ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
                : undefined
            }
            className={`flex items-center gap-1.5 px-2 h-full text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'profiler' && !collapsed
                ? 'bg-[#242429] text-white'
                : 'text-zinc-400 hover:text-white border-transparent hover:bg-white/[0.04]'
            }`}
          >
            <Activity className="w-3 h-3 text-zinc-400" aria-hidden="true" />
            <span>Profiler</span>
          </button>
          <button
            type="button"
            data-testid="dock-tab-history"
            onClick={() => selectTab('history')}
            style={
              activeTab === 'history' && !collapsed
                ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
                : undefined
            }
            className={`flex items-center gap-1.5 px-2 h-full text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'history' && !collapsed
                ? 'bg-[#242429] text-white'
                : 'text-zinc-400 hover:text-white border-transparent hover:bg-white/[0.04]'
            }`}
          >
            <History className="w-3 h-3 text-zinc-400" aria-hidden="true" />
            <span>History</span>
          </button>
          <button
            type="button"
            data-testid="dock-tab-gpu"
            onClick={() => selectTab('gpu')}
            style={
              activeTab === 'gpu' && !collapsed
                ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
                : undefined
            }
            className={`flex items-center gap-1.5 px-2 h-full text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'gpu' && !collapsed
                ? 'bg-[#242429] text-white'
                : 'text-zinc-400 hover:text-white border-transparent hover:bg-white/[0.04]'
            }`}
          >
            <HardDrive className="w-3 h-3 text-zinc-400" aria-hidden="true" />
            <span>GPU</span>
          </button>

          {/* Compact Authoring Tools Switcher */}
          <div ref={authoringMenuRef} className="relative h-full shrink-0">
            <button
              type="button"
              data-testid="dock-authoring-menu-btn"
              onClick={() => setAuthoringMenuOpen((o) => !o)}
              style={
                ['timeline', 'shader', 'visualScript', 'workbench', 'pipeline', 'json'].includes(
                  activeTab,
                ) && !collapsed
                  ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
                  : undefined
              }
              className={`flex items-center gap-1 px-2 h-full text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                ['timeline', 'shader', 'visualScript', 'workbench', 'pipeline', 'json'].includes(
                  activeTab,
                ) && !collapsed
                  ? 'bg-[#242429] text-white'
                  : 'text-zinc-400 hover:text-white border-transparent hover:bg-white/[0.04]'
              }`}
            >
              <Wrench className="w-3 h-3 text-zinc-400" aria-hidden="true" />
              <span>
                {activeTab === 'timeline'
                  ? 'Sequencer'
                  : activeTab === 'shader'
                    ? 'Shader Graph'
                    : activeTab === 'visualScript'
                      ? 'Visual Script'
                      : activeTab === 'workbench'
                        ? '3D Tools'
                        : activeTab === 'pipeline'
                          ? 'Pipeline'
                          : activeTab === 'json'
                            ? 'Scene JSON'
                            : 'Authoring'}
              </span>
              <ChevronDown className="w-3 h-3 opacity-60" aria-hidden="true" />
            </button>
            {authoringMenuOpen && (
              <div
                style={{ bottom: authoringMenuPos.bottom, left: authoringMenuPos.left }}
                className="studio-floating-popover fixed z-50 w-44 rounded-[4px] py-1 text-[11px]"
              >
                {[
                  { id: 'timeline' as BottomDockTab, label: 'Sequencer / Timeline', icon: Film, testId: 'dock-tab-timeline' },
                  { id: 'shader' as BottomDockTab, label: 'Shader Graph', icon: Palette, testId: 'dock-tab-shader' },
                  { id: 'visualScript' as BottomDockTab, label: 'Visual Script', icon: Workflow, testId: 'dock-tab-visualScript' },
                  { id: 'workbench' as BottomDockTab, label: '3D Tools', icon: Wrench, testId: 'dock-tab-workbench' },
                  ...(csharpRuntime
                    ? [{ id: 'pipeline' as BottomDockTab, label: 'Render Pipeline', icon: Layers, testId: 'dock-tab-pipeline' }]
                    : []),
                  { id: 'json' as BottomDockTab, label: 'Scene JSON', icon: FileCode2, testId: 'dock-tab-json' },
                ].map((item) => {
                  const ItemIcon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={item.testId}
                      onClick={() => {
                        selectTab(item.id);
                        setAuthoringMenuOpen(false);
                      }}
                      className={`w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-white/[0.08] ${
                        activeTab === item.id ? 'text-white bg-white/[0.06]' : 'text-zinc-300'
                      }`}
                    >
                      <ItemIcon className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!collapsed && activeTab === 'assets' && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                disabled={readOnly}
                data-testid="asset-upload-input"
                accept=".glb,.gltf,.fbx,.obj,.mtl,.dae,.stl,.ply,.blend,.png,.jpg,.jpeg,.webp,.tga,.ktx2,.hdr,.exr,.wav,.mp3,.ogg,.flac,.mp4,.webm,.cs,.orvexmat,.orvexprefab"
                onChange={(e) => {
                  if (e.target.files) uploadFiles(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                data-testid="import-asset-btn"
                disabled={readOnly || uploading}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 h-[20px] px-2 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 disabled:opacity-40 text-[10px] font-medium text-white whitespace-nowrap shrink-0"
              >
                <Upload className="w-3 h-3" aria-hidden="true" />
                <span>{uploading ? 'Importing...' : 'Import'}</span>
              </button>
            </>
          )}

          {!collapsed && activeTab === 'console' && (
            <div className="flex items-center gap-1 mr-1">
              {CHANNEL_FILTERS.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannelFilter(ch)}
                  className={`px-1.5 h-[20px] text-[10px] font-medium rounded-[2px] border transition-colors ${
                    channelFilter === ch
                      ? 'bg-[#28282e] text-white border-white/[0.14]'
                      : 'text-zinc-400 border-transparent hover:text-zinc-200 hover:bg-white/[0.05]'
                  }`}
                >
                  {ch}
                </button>
              ))}
              <span className="h-3 w-px bg-white/[0.08] mx-0.5" />
              {(['ALL', 'INFO', 'WARN', 'ERROR'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLogFilter(lvl)}
                  className={`px-1.5 py-0.5 text-[10px] font-mono rounded ${
                    logFilter === lvl
                      ? 'bg-blue-600 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {lvl}
                </button>
              ))}
              <button
                type="button"
                onClick={onClearLogs}
                className="flex items-center gap-1 px-2 py-0.5 text-[11px] text-zinc-400 hover:text-white"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>
          )}

          {!collapsed && activeTab === 'json' && (
            <button
              type="button"
              onClick={handleCopyJson}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 text-[11px] text-zinc-300"
            >
              {copiedJson ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>Copy JSON</span>
                </>
              )}
            </button>
          )}

          {onToggleDetach && (
            <button
              type="button"
              data-testid="toggle-detach-dock-btn"
              title={detached ? 'Dock panel back to bottom' : 'Float panel over viewport'}
              onClick={onToggleDetach}
              className={`px-2 h-[20px] rounded-[3px] border text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                detached
                  ? 'bg-[#0e76d8]/25 border-[#0e76d8]/60 text-white'
                  : 'bg-[#222227] hover:bg-white/[0.08] border-white/[0.08] text-zinc-400 hover:text-white'
              }`}
            >
              {detached ? 'Dock' : 'Float'}
            </button>
          )}

          <button
            type="button"
            aria-label={collapsed ? 'Expand bottom dock' : 'Collapse bottom dock'}
            title={collapsed ? 'Expand Content Drawer (Ctrl+Space)' : 'Collapse Content Drawer (Ctrl+Space)'}
            onClick={() => setCollapsedState(!collapsed)}
            className="flex items-center gap-1 px-2 h-[20px] rounded-[3px] bg-[#222227] hover:bg-white/[0.08] border border-white/[0.08] text-[10px] font-medium text-zinc-300 hover:text-white whitespace-nowrap shrink-0 transition-colors"
          >
            {collapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Show</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Hide</span>
              </>
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div
          className="flex-1 overflow-y-auto p-2.5 min-h-0"
          onDragOver={(e) => {
            if (activeTab === 'assets' && !readOnly && e.dataTransfer?.types?.includes('Files')) {
              e.preventDefault();
              setDragActive(true);
            }
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            if (activeTab === 'assets' && !readOnly && e.dataTransfer?.files?.length) {
              e.preventDefault();
              setDragActive(false);
              uploadFiles(e.dataTransfer.files);
            }
          }}
        >
          {activeTab === 'assets' && (
            <div className="flex flex-col gap-2 h-full min-h-0">
              {favoriteAssets.length > 0 && (
                <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-zinc-950/80 border border-amber-500/25 overflow-x-auto no-scrollbar shrink-0">
                  <Star className="w-3 h-3 text-amber-400 shrink-0" fill="currentColor" aria-hidden="true" />
                  <span className="text-[10px] font-semibold text-amber-200 whitespace-nowrap shrink-0">
                    Pinned
                  </span>
                  {favoriteAssets.map((favPath) => {
                    const label = favPath.split('/').pop() || favPath;
                    return (
                      <button
                        key={favPath}
                        type="button"
                        disabled={readOnly}
                        onClick={() => onSpawnAsset(favPath)}
                        className="px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-white/10 font-mono text-[10px] text-zinc-200 whitespace-nowrap shrink-0 disabled:opacity-40"
                        title={favPath}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}
              {pendingDeleteAsset && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-amber-950/50 border border-amber-500/40 text-[11px] shrink-0">
                  <div className="flex items-center gap-1.5 text-amber-100 min-w-0">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate font-mono">
                      Delete {pendingDeleteAsset.assetPath}?{' '}
                      {pendingDeleteAsset.loading
                        ? 'Checking references...'
                        : pendingDeleteAsset.references.length === 0
                          ? 'No references found.'
                          : `${pendingDeleteAsset.references.length} ref(s): ${pendingDeleteAsset.references.map((r) => r.sourcePath).slice(0, 3).join(', ')}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={pendingDeleteAsset.loading}
                      onClick={async () => {
                        const target = pendingDeleteAsset.assetPath;
                        const force = pendingDeleteAsset.references.length > 0;
                        try {
                          const r = await fetch(
                            `/api/assets?path=${encodeURIComponent(target)}&force=${force ? 'true' : 'false'}`,
                            { method: 'DELETE' },
                          );
                          const d = await r.json();
                          if (r.ok && d?.ok) {
                            onAssetDeleted?.(target);
                            onLog?.('INFO', 'Assets', `Deleted ${target}`);
                          } else {
                            onLog?.('ERROR', 'Assets', d?.error || `Failed to delete ${target}`);
                          }
                        } catch {
                          onLog?.('ERROR', 'Assets', `Network error deleting ${target}`);
                        } finally {
                          setPendingDeleteAsset(null);
                        }
                      }}
                      className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-medium whitespace-nowrap shrink-0"
                    >
                      {pendingDeleteAsset.references.length > 0 ? 'Force Delete' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteAsset(null)}
                      className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            <div
              className={`grid grid-cols-1 md:grid-cols-3 gap-3 text-xs flex-1 min-h-0 ${
                dragActive ? 'ring-1 ring-blue-500 rounded-md' : ''
              }`}
            >
              {/* Project & Prefabs */}
              <div className="rounded-md bg-zinc-950/75 border border-zinc-800/90 p-2.5 space-y-2">
                <h3 className="text-[11px] font-semibold text-zinc-400">Project &amp; Prefabs</h3>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    aria-label="Project Name"
                    disabled={readOnly}
                    value={projectDraft}
                    onChange={(e) => setProjectDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && projectDraft.trim() && !readOnly) {
                        onUpdateProjectName(projectDraft.trim());
                      }
                    }}
                    className="flex-1 bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-xs text-white min-w-0 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={readOnly || !projectDraft.trim()}
                    onClick={() => onUpdateProjectName(projectDraft.trim())}
                    className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-40 text-[11px] font-medium text-white whitespace-nowrap"
                  >
                    Save
                  </button>
                </div>
                {prefabList.length > 0 ? (
                  <div className="flex flex-wrap gap-1 max-h-14 overflow-y-auto">
                    {prefabList.map((pf) => (
                      <button
                        key={pf.assetPath}
                        type="button"
                        draggable={!readOnly}
                        onDragStart={(e) => {
                          e.dataTransfer.setData(
                            'application/x-orvex-asset',
                            JSON.stringify({
                              type: 'prefab',
                              path: pf.assetPath,
                              name: pf.name,
                            }),
                          );
                        }}
                        disabled={readOnly}
                        onClick={() => onInstantiatePrefab?.(pf.assetPath)}
                        className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-sky-500/30 text-[11px] font-mono text-sky-300"
                        title="Click or drag into 3D Viewport to instantiate Prefab"
                      >
                        <Package className="w-3 h-3" aria-hidden="true" />
                        <span>{pf.name}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-zinc-500 font-mono truncate">
                    Start: {projectConfig.startScene}
                  </p>
                )}
              </div>

              {/* Scenes */}
              <div className="rounded-md bg-zinc-950/75 border border-zinc-800/90 p-2.5 space-y-2">
                <h3 className="text-[11px] font-semibold text-zinc-400">Scenes</h3>
                <div className="flex flex-wrap gap-1.5">
                  {sceneFiles.map((file) => (
                    <button
                      key={file}
                      type="button"
                      disabled={readOnly}
                      onClick={() => onLoadSceneByName(file)}
                      className="flex items-center gap-1.5 px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-100 disabled:opacity-40"
                    >
                      <FileText className="w-3 h-3 text-blue-400" aria-hidden="true" />
                      <span className="font-mono text-[11px]">{file}</span>
                    </button>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Level02"
                    aria-label="Save Scene As Filename"
                    disabled={readOnly}
                    value={newSceneName}
                    onChange={(e) => setNewSceneName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveAs();
                    }}
                    className="flex-1 bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-xs text-white min-w-0 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={readOnly || !newSceneName.trim()}
                    onClick={handleSaveAs}
                    className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap"
                  >
                    Save As
                  </button>
                </div>
              </div>

              {/* Assets & Drag-to-Viewport Importer */}
              <div className="rounded-md bg-zinc-950/75 border border-zinc-800/90 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[11px] font-semibold text-zinc-400">
                    Assets ({displayAssets.length})
                  </h3>
                  <select
                    aria-label="Filter Assets by Category"
                    value={assetCategoryFilter}
                    onChange={(e) => setAssetCategoryFilter(e.target.value)}
                    className="bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] text-zinc-200"
                  >
                    <option value="ALL">All Types</option>
                    <option value="Model3D">3D Models</option>
                    <option value="Texture">Textures</option>
                    <option value="Material">Materials</option>
                    <option value="HDRI">HDRI</option>
                    <option value="Audio">Audio</option>
                    <option value="Video">Video</option>
                    <option value="Script">Scripts</option>
                  </select>
                </div>
                {editingMetaAsset ? (
                  <div className="p-2 rounded bg-zinc-900 border border-zinc-700 space-y-1.5 text-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-sky-300 truncate block">{editingMetaAsset.assetPath}</span>
                        {editingMetaAsset.guid && (
                          <span className="font-mono text-[9px] text-zinc-500 block truncate">
                            GUID: {editingMetaAsset.guid}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {/\.(glb|gltf|fbx|obj|png|jpg|jpeg|webp|tga|ktx2)$/i.test(editingMetaAsset.assetPath) && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const r = await fetch('/api/assets/generate-material', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ assetPath: editingMetaAsset.assetPath }),
                                });
                                const d = await r.json();
                                if (d?.ok) {
                                  onLog?.(
                                    'INFO',
                                    'Assets',
                                    `Generated ${d.materialAssetPath} (${(d.matchedChannels || []).join(', ') || 'default PBR'})`,
                                  );
                                }
                              } catch {
                                // ignore network failure
                              }
                            }}
                            className="px-1.5 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-semibold"
                            title="Pair sibling PBR maps and generate .orvexmat asset"
                          >
                            Auto PBR Mat
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await saveAssetImportMetaToServer(editingMetaAsset, true);
                            onLog?.('INFO', 'Assets', `${editingMetaAsset.assetPath}: ${res.message || 'Reimported'}`);
                            setEditingMetaAsset(res.meta);
                          }}
                          className="px-1.5 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                        >
                          Save &amp; Reimport
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMetaAsset(null)}
                          className="text-zinc-400 hover:text-white"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <select
                        aria-label="Filter Mode"
                        value={editingMetaAsset.filterMode}
                        onChange={(e) => {
                          const next = {
                            ...editingMetaAsset,
                            filterMode: e.target.value as AssetImportMeta['filterMode'],
                          };
                          setEditingMetaAsset(next);
                          saveAssetImportMeta(next);
                        }}
                        className="bg-zinc-950 border border-zinc-800 rounded px-1 py-0.5 text-white"
                      >
                        <option value="Point">Point</option>
                        <option value="Bilinear">Bilinear</option>
                        <option value="Trilinear">Trilinear</option>
                      </select>
                      <select
                        aria-label="Compression Format"
                        value={editingMetaAsset.compression}
                        onChange={(e) => {
                          const next = {
                            ...editingMetaAsset,
                            compression: e.target.value as AssetImportMeta['compression'],
                          };
                          setEditingMetaAsset(next);
                          saveAssetImportMeta(next);
                        }}
                        className="bg-zinc-950 border border-zinc-800 rounded px-1 py-0.5 text-white"
                      >
                        <option value="None">No Comp</option>
                        <option value="KTX2_Basis">KTX2 Basis</option>
                        <option value="DXT">DXT/BC7</option>
                        <option value="ASTC">ASTC</option>
                      </select>
                      <select
                        aria-label="Max Texture Size"
                        value={editingMetaAsset.maxTextureSize ?? 2048}
                        onChange={(e) => {
                          const next = {
                            ...editingMetaAsset,
                            maxTextureSize: Number(e.target.value) as AssetImportMeta['maxTextureSize'],
                          };
                          setEditingMetaAsset(next);
                          saveAssetImportMeta(next);
                        }}
                        className="bg-zinc-950 border border-zinc-800 rounded px-1 py-0.5 text-white"
                      >
                        <option value={512}>512px</option>
                        <option value={1024}>1024px</option>
                        <option value={2048}>2048px</option>
                        <option value={4096}>4096px</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 items-center">
                      <label className="flex items-center gap-1 text-zinc-200">
                        <input
                          type="checkbox"
                          checked={editingMetaAsset.srgb}
                          onChange={(e) => {
                            const next = { ...editingMetaAsset, srgb: e.target.checked };
                            setEditingMetaAsset(next);
                            saveAssetImportMeta(next);
                          }}
                          className="accent-blue-500"
                        />
                        <span>sRGB</span>
                      </label>
                      <label className="flex items-center gap-1 text-zinc-200">
                        <input
                          type="checkbox"
                          checked={editingMetaAsset.generateMipmaps}
                          onChange={(e) => {
                            const next = { ...editingMetaAsset, generateMipmaps: e.target.checked };
                            setEditingMetaAsset(next);
                            saveAssetImportMeta(next);
                          }}
                          className="accent-blue-500"
                        />
                        <span>Mipmaps</span>
                      </label>
                      <label className="flex items-center gap-1 text-zinc-200">
                        <input
                          type="checkbox"
                          checked={editingMetaAsset.generateLods}
                          onChange={(e) => {
                            const next = { ...editingMetaAsset, generateLods: e.target.checked };
                            setEditingMetaAsset(next);
                            saveAssetImportMeta(next);
                          }}
                          className="accent-blue-500"
                        />
                        <span>Auto LODs</span>
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        aria-label="Addressable Address"
                        placeholder="Addressable key"
                        value={editingMetaAsset.addressableAddress ?? ''}
                        onChange={(e) => {
                          const next = { ...editingMetaAsset, addressableAddress: e.target.value };
                          setEditingMetaAsset(next);
                          saveAssetImportMeta(next);
                        }}
                        className="bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-zinc-100 font-mono"
                      />
                      <input
                        type="text"
                        aria-label="Asset Bundle Name"
                        placeholder="core-assets.orvexbundle"
                        value={editingMetaAsset.bundleName ?? ''}
                        onChange={(e) => {
                          const next = { ...editingMetaAsset, bundleName: e.target.value };
                          setEditingMetaAsset(next);
                          saveAssetImportMeta(next);
                        }}
                        className="bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-zinc-100 font-mono"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {displayAssets
                      .filter(
                        (a) =>
                          assetCategoryFilter === 'ALL' ||
                          a.category.toLowerCase() === assetCategoryFilter.toLowerCase(),
                      )
                      .map((asset) => {
                        const extLabel = asset.extension
                          ? asset.extension.replace('.', '').toUpperCase()
                          : 'FILE';
                        const dragType =
                          asset.extension === '.orvexprefab'
                            ? 'prefab'
                            : asset.category === 'Model3D'
                            ? 'model'
                            : asset.category === 'Texture'
                            ? 'texture'
                            : asset.category === 'HDRI'
                            ? 'hdri'
                            : 'asset';
                        const thumbUrl = generateAssetThumbnail(asset, { size: 48 });
                        return (
                          <div key={asset.uuid || asset.path} className="flex items-center">
                            <button
                              type="button"
                              draggable={!readOnly}
                              onDragStart={(e) => {
                                e.dataTransfer.setData(
                                  'application/x-orvex-asset',
                                  JSON.stringify({
                                    type: dragType,
                                    path: asset.path,
                                    guid: asset.uuid,
                                    name: asset.name,
                                  }),
                                );
                              }}
                              disabled={readOnly}
                              title={`${asset.path}${asset.uuid ? ` · GUID ${asset.uuid}` : ''}${asset.lodCount && asset.lodCount > 1 ? ` · ${asset.lodCount} LODs` : ''} (Drag to Viewport or Click)`}
                              onClick={() => onSpawnAsset(asset.path)}
                              className="flex items-center gap-1.5 px-1.5 py-1 rounded-l bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-100 disabled:opacity-40"
                            >
                              <AssetThumbImg asset={asset} fallbackUrl={thumbUrl} />
                              <span className={`font-mono text-[10px] font-semibold ${extTextColor(asset.extension)}`}>
                                {extLabel}
                              </span>
                              <span className="font-mono text-[11px]">{asset.name}</span>
                            </button>
                            {onToggleFavoriteAsset && (
                              <button
                                type="button"
                                title={favoriteAssets.includes(asset.path) ? 'Unpin favorite' : 'Pin to favorites'}
                                aria-label={`Favorite ${asset.name}`}
                                onClick={() => onToggleFavoriteAsset(asset.path)}
                                className={`px-1 py-1 bg-zinc-900 hover:bg-zinc-800 border-y border-r border-zinc-800 ${
                                  favoriteAssets.includes(asset.path)
                                    ? 'text-amber-400'
                                    : 'text-zinc-500 hover:text-amber-300'
                                }`}
                              >
                                <Star
                                  className="w-3 h-3"
                                  fill={favoriteAssets.includes(asset.path) ? 'currentColor' : 'none'}
                                />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Edit .meta import settings"
                              onClick={async () => {
                                const m = await fetchAssetImportMetaFromServer(asset.path, asset.category);
                                setEditingMetaAsset(m);
                              }}
                              className="px-1.5 py-1 bg-zinc-900 hover:bg-zinc-800 border-y border-r border-zinc-800 text-[10px] text-zinc-400 hover:text-sky-300"
                            >
                              ⚙
                            </button>
                            {!readOnly && (
                              <button
                                type="button"
                                title="Check references and delete asset"
                                aria-label={`Delete ${asset.name}`}
                                onClick={async () => {
                                  setPendingDeleteAsset({ assetPath: asset.path, loading: true, references: [] });
                                  try {
                                    const r = await fetch(
                                      `/api/assets/references?path=${encodeURIComponent(asset.path)}`,
                                    );
                                    const d = await r.json();
                                    setPendingDeleteAsset({
                                      assetPath: asset.path,
                                      loading: false,
                                      references: Array.isArray(d?.references) ? d.references : [],
                                    });
                                  } catch {
                                    setPendingDeleteAsset({ assetPath: asset.path, loading: false, references: [] });
                                  }
                                }}
                                className="px-1 py-1 rounded-r bg-zinc-900 hover:bg-zinc-800 border-y border-r border-zinc-800 text-zinc-500 hover:text-red-400"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
            </div>
          )}

          {activeTab === 'systems' && (
            <EditorErrorBoundary scope="Core Systems" compact>
              <Suspense fallback={<DockLazyFallback label="Core Systems" />}>
                <CoreSystemsPanel
                  sceneDoc={sceneDoc}
                  lastSavedScene={lastSavedScene}
                  projectRoot={projectRoot}
                  activeSceneFilename={activeSceneFilename}
                  projectName={projectConfig.name}
                  assetsList={displayAssets}
                  scripts={scripts}
                  csharpRuntime={csharpRuntime}
                  audioRuntime={audioRuntime}
                  readOnly={readOnly}
                  subTab={systemsSubTab}
                  onChangeSubTab={onChangeSystemsSubTab}
                  onUpdateScene={(updater, msg) => onUpdateScene?.(updater, msg)}
                  onUpdateSceneDirect={onUpdateSceneDirect}
                  onRestoreRecoveryScene={onRestoreRecoveryScene}
                  onSelectEntity={onSelectEntity}
                  onSpawnAsset={onSpawnAsset}
                  onOpenExportModal={onOpenExportModal}
                  onLog={onLog}
                />
              </Suspense>
            </EditorErrorBoundary>
          )}

          {['hub', 'studio50', 'nextgen30', 'nextwave50', 'workbench'].includes(activeTab) && (
            <EditorErrorBoundary scope="Studio Hub" compact>
              <Suspense fallback={<DockLazyFallback label="Studio Hub" />}>
                <UnifiedStudioHub
                  sceneDoc={sceneDoc}
                  selectedEntity={selectedEntity ?? null}
                  selectedIds={selectedIds}
                  assetsList={displayAssets}
                  telemetry={viewportTelemetry ?? null}
                  debugMode={debugMode}
                  playState={playState}
                  readOnly={readOnly}
                  workspaceSettings={workspaceSettings}
                  undoTimeline={undoTimeline}
                  debugRay={debugRay}
                  netEngine={netEngine}
                  netSnapshots={netSnapshots}
                  activeProjectId={activeProjectId}
                  projectName={projectConfig.name}
                  initialLegacySuite={
                    activeTab === 'studio50' ||
                    activeTab === 'nextgen30' ||
                    activeTab === 'nextwave50' ||
                    activeTab === 'workbench'
                      ? (activeTab as HubLegacySuite)
                      : null
                  }
                  isolatedIds={isolatedIds}
                  onChangeIsolatedIds={onChangeIsolatedIds}
                  layerVisibilityMask={layerVisibilityMask}
                  layerLockMask={layerLockMask}
                  onChangeLayerVisibilityMask={onChangeLayerVisibilityMask}
                  onChangeLayerLockMask={onChangeLayerLockMask}
                  selectionSets={selectionSets}
                  onSaveSelectionSet={onSaveSelectionSet}
                  onRecallSelectionSet={onRecallSelectionSet}
                  onClearSelectionSet={onClearSelectionSet}
                  pivotMode={pivotMode}
                  onChangePivotMode={onChangePivotMode}
                  cursor3D={cursor3D}
                  onChangeCursor3D={onChangeCursor3D}
                  simTimeScale={simTimeScale}
                  onChangeSimTimeScale={onChangeSimTimeScale}
                  onStepPhysicsOnce={onStepPhysicsOnce}
                  collisionLog={collisionLog}
                  onClearCollisionLog={onClearCollisionLog}
                  favoriteAssets={favoriteAssets}
                  onToggleFavoriteAsset={onToggleFavoriteAsset}
                  onAssetDeleted={onAssetDeleted}
                  onSpawnAsset={onSpawnAsset}
                  onCreateCSharpScript={onCreateCSharpScript}
                  onProjectRestored={onProjectRestored}
                  onChangeDebugMode={(m) => onChangeDebugMode?.(m)}
                  onUpdateScene={(updater, msg) => onUpdateScene?.(updater, msg)}
                  onUpdateEnvironment={(updater) => onUpdateEnvironment?.(updater)}
                  onUpdateWorkspaceSettings={(patch) => onUpdateWorkspaceSettings?.(patch)}
                  onSelectEntity={(id) => onSelectEntity?.(id)}
                  onDebugRayChange={(ray) => onDebugRayChange?.(ray)}
                  onSendLockAction={onSendLockAction}
                  onJumpToUndoCount={onJumpToUndoCount}
                  onOpenDevConsole={onOpenDevConsole}
                  onJoinNetRoom={onJoinNetRoom}
                  onOpenPhotoMode={onOpenPhotoMode}
                  onLog={(lvl, cat, msg) => onLog?.(lvl, cat, msg)}
                />
              </Suspense>
            </EditorErrorBoundary>
          )}

          {activeTab === 'csharp' && csharpRuntime && (
            <EditorErrorBoundary scope="C# Runtime" compact>
              <Suspense fallback={<DockLazyFallback label="C# Runtime" />}>
                <CSharpExplorerPanel
                  scripts={scripts}
                  entities={allEntities ?? sceneDoc.entities}
                  selectedEntity={selectedEntity}
                  csharpRuntime={csharpRuntime}
                  selectedScriptName={selectedScriptName}
                  jumpToScriptLine={jumpToScriptLine}
                  debugSnapshot={debugSnapshot}
                  onDebugContinue={onDebugContinue}
                  onDebugStepOver={onDebugStepOver}
                  onDebugStepInto={onDebugStepInto}
                  onDebugStop={onDebugStop}
                  readOnly={readOnly}
                  onSelectScriptName={(fn) => onSelectScriptName?.(fn)}
                  onSaveAndCompileScript={(fn, content) =>
                    onSaveAndCompileScript
                      ? onSaveAndCompileScript(fn, content)
                      : csharpRuntime.compileScriptSource(fn, content)
                  }
                  onCreateScript={async (payload) =>
                    onCreateCSharpScript ? onCreateCSharpScript(payload) : false
                  }
                  onRenameScript={async (oldFn, newFn) =>
                    onRenameCSharpScript ? onRenameCSharpScript(oldFn, newFn) : false
                  }
                  onDeleteScript={async (fn) =>
                    onDeleteCSharpScript ? onDeleteCSharpScript(fn) : false
                  }
                  onAttachScriptToSelected={onAttachScriptToSelected}
                  onLog={(lvl, cat, msg) => onLog?.(lvl, cat, msg)}
                />
              </Suspense>
            </EditorErrorBoundary>
          )}

          {activeTab === 'timeline' && (
            <EditorErrorBoundary scope="Animation Timeline" compact>
              <Suspense fallback={<DockLazyFallback label="Animation Timeline" />}>
                <AnimationTimeline
                  entity={selectedEntity ?? null}
                  allEntities={allEntities ?? sceneDoc.entities}
                  readOnly={readOnly}
                  scrubTime={timelineScrubTime}
                  onChangeScrubTime={(t) => onChangeTimelineScrub?.(t)}
                  onUpdateEntity={(updated) => onUpdateEntity?.(updated)}
                  onPreviewEntity={onPreviewEntity}
                  autoKeyEnabled={autoKeyEnabled}
                  onToggleAutoKey={onToggleAutoKey}
                  timelineFps={timelineFps}
                  onChangeTimelineFps={onChangeTimelineFps}
                  loopIn={loopIn}
                  loopOut={loopOut}
                  onChangeLoopRange={onChangeLoopRange}
                  steppedInterval={steppedInterval}
                  onChangeSteppedInterval={onChangeSteppedInterval}
                  onCaptureEntityBones={onCaptureEntityBones}
                  cameraCuts={cameraCuts}
                  onChangeCameraCuts={onChangeCameraCuts}
                  showOnionSkin={showOnionSkin}
                  onToggleOnionSkin={onToggleOnionSkin}
                  onGenerateCSharpScript={onGenerateCSharpScript}
                />
              </Suspense>
            </EditorErrorBoundary>
          )}

          {activeTab === 'shader' && (
            <EditorErrorBoundary scope="Shader Graph" compact>
              <Suspense fallback={<DockLazyFallback label="Shader Graph" />}>
                <ShaderGraphEditor
                  selectedEntity={selectedEntity}
                  externalGraph={externalShaderGraph}
                  onApplyToEntity={(patch) => {
                    if (selectedEntity && onApplyShaderGraphMaterial) {
                      onApplyShaderGraphMaterial(selectedEntity.id, patch);
                    }
                  }}
                />
              </Suspense>
            </EditorErrorBoundary>
          )}

          {activeTab === 'visualScript' && (
            <EditorErrorBoundary scope="Visual Script" compact>
              <Suspense fallback={<DockLazyFallback label="Visual Script" />}>
                <VisualScriptingEditor
                  selectedEntity={selectedEntity}
                  readOnly={readOnly}
                  onUpdateEntity={onUpdateEntity}
                  onGenerateCSharpScript={onGenerateCSharpScript}
                />
              </Suspense>
            </EditorErrorBoundary>
          )}

          {activeTab === 'profiler' && (
            <EditorErrorBoundary scope="Profiler" compact>
              <Suspense fallback={<DockLazyFallback label="Profiler" />}>
                {viewportTelemetry ? (
                  <ProfilerPanel
                    telemetry={viewportTelemetry}
                    scene={sceneDoc}
                    isCoreMode={isCoreMode}
                    overlayFlags={overlayFlags}
                    debugMode={debugMode}
                    onChangeDebugMode={onChangeDebugMode}
                    onToggleOverlayFlag={onToggleOverlayFlag}
                    onApplyQualityPreset={(preset) => onApplyQualityPreset?.(preset)}
                    onApplyProfilerAction={onApplyProfilerAction}
                    onOpenCopilotWithContext={onOpenCopilotWithContext}
                  />
                ) : (
                  <div className="flex items-center justify-center h-full min-h-[100px] text-xs text-zinc-400">
                    Waiting for live viewport telemetry frame...
                  </div>
                )}
              </Suspense>
            </EditorErrorBoundary>
          )}

          {activeTab === 'history' && (
            <EditorErrorBoundary scope="Undo History" compact>
              <Suspense fallback={<DockLazyFallback label="Undo History" />}>
                <UndoHistoryPanel
                  timeline={undoTimeline}
                  readOnly={readOnly}
                  onJumpToUndoCount={onJumpToUndoCount}
                />
              </Suspense>
            </EditorErrorBoundary>
          )}

          {activeTab === 'gpu' && (
            <EditorErrorBoundary scope="GPU Memory" compact>
              <Suspense fallback={<DockLazyFallback label="GPU Memory" />}>
                <GpuMemoryPanel
                  requestSnapshot={requestGpuSnapshot}
                  onPurgeCache={onPurgeGpuCache}
                  animLodEnabled={animLodEnabled}
                  onToggleAnimLod={(enabled) => onToggleAnimLod?.(enabled)}
                />
              </Suspense>
            </EditorErrorBoundary>
          )}

          {activeTab === 'health' && csharpRuntime && (
            <EditorErrorBoundary scope="Project Health" compact>
              <Suspense fallback={<DockLazyFallback label="Project Health" />}>
                <ProjectHealthPanel
                  scene={sceneDoc}
                  assetsList={displayAssets}
                  scripts={scripts}
                  csharpRuntime={csharpRuntime}
                  readOnly={readOnly}
                  onLocateEntity={(id) => onLocateEntity?.(id)}
                  onLocateScript={(filename) => onLocateScript?.(filename)}
                  onApplyFix={(issue) => onApplyHealthFix?.(issue)}
                />
              </Suspense>
            </EditorErrorBoundary>
          )}

          {activeTab === 'pipeline' && csharpRuntime && (
            <EditorErrorBoundary scope="Render Pipeline" compact>
              <Suspense fallback={<DockLazyFallback label="Render Pipeline" />}>
                <SystemInspectorPanel
                  scene={sceneDoc}
                  isCoreMode={isCoreMode}
                  telemetry={viewportTelemetry}
                  playState={readOnly ? 'play' : 'edit'}
                  scripts={scripts}
                  csharpRuntime={csharpRuntime}
                  onOpenLightingDebugger={() => onOpenLightingDebugger?.()}
                />
              </Suspense>
            </EditorErrorBoundary>
          )}

          {activeTab === 'console' && (
            <div className="space-y-0.5 font-mono text-[11px] tabular-nums">
              {filteredLogs.length === 0 ? (
                <p className="text-zinc-500">No console output.</p>
              ) : (
                filteredLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start justify-between gap-2 py-0.5 px-1.5 rounded hover:bg-zinc-800/50 leading-relaxed"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="text-zinc-500 shrink-0">[{entry.timestamp}]</span>
                      <span
                        className={`shrink-0 font-semibold ${
                          entry.level === 'ERROR'
                            ? 'text-red-400'
                            : entry.level === 'WARN'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        [{entry.level}]
                      </span>
                      <span className="text-zinc-400 shrink-0">[{entry.category}]</span>
                      <span className="text-zinc-100 break-words">{entry.message}</span>
                    </div>
                    {entry.file && entry.line && onSelectScriptDiagnostic && (
                      <button
                        type="button"
                        onClick={() => onSelectScriptDiagnostic(entry.file!, entry.line!)}
                        className="shrink-0 text-[10px] font-mono text-sky-400 hover:text-sky-300 underline decoration-dotted"
                      >
                        {entry.file}:{entry.line}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'json' && (
            <pre className="text-[11px] font-mono text-zinc-300 whitespace-pre overflow-x-auto leading-relaxed">
              {serializeSceneJson(sceneDoc)}
            </pre>
          )}
        </div>
      )}
    </section>
  );
};
