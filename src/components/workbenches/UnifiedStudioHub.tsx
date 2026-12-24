import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Box,
  Boxes,
  Check,
  Code2,
  Compass,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  HardDrive,
  Layers,
  LayoutGrid,
  ListChecks,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  StepForward,
  Table2,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  CSHARP_SCRIPT_TEMPLATES,
  renderCSharpTemplate,
} from '../../engine/scripting/csharpTemplates';
import {
  DataTableColumnType,
  DataTableDocument,
  coerceCellValue,
  createSampleDataTable,
  parseCsvToDataTable,
  serializeDataTableToCsv,
} from '../../engine/gameplay/dataTables';
import { NetEntitySnapshot, ReplicationGraphEngine } from '../../engine/network/netcode';
import {
  ObjectPoolConfig,
  ObjectPoolStats,
  PoolEvictionPolicy,
  SceneObjectPoolManager,
} from '../../engine/core/objectPool';
import {
  AlignAxis,
  AlignMode,
  CollisionLogEntry,
  DEFAULT_ENGINE_LAYERS,
  FeaturePillar,
  FeatureWave,
  PivotMode,
  SelectionSetMap,
  WAVE1_50_CATALOG,
  alignEntities,
  computeTransformPivot,
  distributeEntities,
  formatBytesCompact,
  generateCircularArray,
  generateGridArray,
  generateLinearArray,
} from '../../engine/systems/packs/studioWave1';
import {
  UPGRADE_CATEGORIES_60,
  UPGRADE_ROADMAP_60,
  UpgradeCategory60,
  UpgradePriority,
} from '../../engine/systems/packs/upgradeRoadmap60';
import type {
  AssetEntry,
  EntityData,
  EnvironmentSettings,
  PlayState,
  SceneDocument,
  Vec3,
  ViewportDebugMode,
  ViewportTelemetry,
  WorkspaceSettings,
} from '../../engine/core/types';
import { EditorErrorBoundary } from '../layout/EditorErrorBoundary';
import type { WorkbenchDebugRay } from './EngineWorkbenchPanel';

const LazyStudioUpgradeWorkbench = lazy(() =>
  import('./StudioUpgradeWorkbench').then((m) => ({ default: m.StudioUpgradeWorkbench })),
);
const LazyNextGen30Workbench = lazy(() =>
  import('./NextGen30Workbench').then((m) => ({ default: m.NextGen30Workbench })),
);
const LazyNextWave50Workbench = lazy(() =>
  import('./NextWave50Workbench').then((m) => ({ default: m.NextWave50Workbench })),
);
const LazyEngineWorkbenchPanel = lazy(() =>
  import('./EngineWorkbenchPanel').then((m) => ({ default: m.EngineWorkbenchPanel })),
);
const LazyHorizon100Panel = lazy(() =>
  import('./Horizon100Panel').then((m) => ({ default: m.Horizon100Panel })),
);

export type HubLegacySuite = 'studio50' | 'nextgen30' | 'nextwave50' | 'workbench';

export type HubToolKey =
  | 'overview'
  | 'shading'
  | 'transform'
  | 'layers'
  | 'physics'
  | 'datatables'
  | 'pools'
  | 'templates'
  | 'assets'
  | 'buildsize'
  | 'backups'
  | 'roadmap'
  | 'upgrades60'
  | 'horizon'
  | 'legacy';

export interface UnifiedStudioHubProps {
  sceneDoc: SceneDocument;
  selectedEntity: EntityData | null;
  selectedIds: string[];
  assetsList: AssetEntry[];
  telemetry: ViewportTelemetry | null;
  debugMode: ViewportDebugMode;
  playState?: PlayState;
  readOnly?: boolean;
  workspaceSettings?: WorkspaceSettings;
  undoTimeline?: {
    undoItems: Array<{ index: number; label: string; kind: 'command' | 'snapshot'; timestampMs: number }>;
    redoItems: Array<{ index: number; label: string; kind: 'command' | 'snapshot'; timestampMs: number }>;
  };
  debugRay?: WorkbenchDebugRay | null;
  netEngine?: ReplicationGraphEngine;
  netSnapshots?: NetEntitySnapshot[];
  activeProjectId?: string | null;
  projectName?: string;
  initialLegacySuite?: HubLegacySuite | null;
  // Wave-1 state & callbacks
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
  onSpawnAsset?: (assetPath: string) => void;
  onCreateCSharpScript?: (payload: {
    filename: string;
    content: string;
    attachToEntityId?: string;
  }) => Promise<boolean> | boolean;
  onProjectRestored?: () => void;
  // Existing scene/editor callbacks
  onChangeDebugMode: (mode: ViewportDebugMode) => void;
  onUpdateScene: (updater: (prev: SceneDocument) => SceneDocument, logMsg?: string) => void;
  onUpdateEnvironment: (updater: (prev: EnvironmentSettings) => EnvironmentSettings) => void;
  onUpdateWorkspaceSettings: (patch: Partial<WorkspaceSettings>) => void;
  onSelectEntity: (id: string | null) => void;
  onDebugRayChange?: (ray: WorkbenchDebugRay | null) => void;
  onSendLockAction?: (entityId: string, lock: boolean) => void;
  onJumpToUndoCount?: (targetUndoCount: number) => void;
  onOpenDevConsole?: () => void;
  onJoinNetRoom?: (roomId: string) => void;
  onOpenPhotoMode?: () => void;
  onLog?: (level: 'INFO' | 'WARN' | 'ERROR', category: string, message: string) => void;
}

interface DataTableSummary {
  filename: string;
  name: string;
  columnCount: number;
  rowCount: number;
  updatedAt: string | null;
  corrupt?: boolean;
}

interface BuildAnalysisResponse {
  ok: boolean;
  projectName: string;
  totalBytes: number;
  assetFileCount: number;
  sceneFileCount: number;
  webBudgetBytes: number;
  mobileBudgetBytes: number;
  breakdown: Array<{ category: string; bytes: number; count: number; percent: number }>;
  oversized: Array<{ path: string; category: string; sizeBytes: number; recommendation: string }>;
}

interface ProjectBackupEntry {
  name: string;
  createdAt: string;
  fileCount: number;
  sceneCount: number;
  sizeBytes: number;
  isPreRestoreSafety: boolean;
}

interface AssetRefEntry {
  sourceType: 'Scene' | 'Prefab' | 'Material' | 'Script';
  sourcePath: string;
  detail: string;
}

const TOOL_NAV: Array<{
  key: HubToolKey;
  label: string;
  pillar: FeaturePillar | 'All';
  icon: React.FC<{ className?: string }>;
  description: string;
}> = [
  { key: 'overview', label: 'Overview', pillar: 'All', icon: LayoutGrid, description: 'All active Wave-1 studio tools and roadmap progress.' },
  { key: 'horizon', label: 'Horizon 100', pillar: 'All', icon: ListChecks, description: '100-feature upgrade roadmap, starter templates, Game Feel, Cutscenes, Quest Graph, Physics & AI Studio.' },
  { key: 'shading', label: 'Shading Modes', pillar: 'Graphics', icon: Palette, description: 'MatCap clay, Zebra curvature, Normal, Wireframe, Depth, and PBR buffers.' },
  { key: 'transform', label: 'Transform & Array', pillar: 'World & UX', icon: Compass, description: 'Align, distribute, procedural arrays, pivot modes, and 3D cursor.' },
  { key: 'layers', label: 'Layers & Sets', pillar: 'World & UX', icon: Layers, description: '32-layer visibility/lock mask, selection solo, and sets 1–9.' },
  { key: 'physics', label: 'Physics Stepper', pillar: 'Physics & Anim', icon: Activity, description: 'Slow-motion scale, +1 fixed tick stepping, and collision event log.' },
  { key: 'datatables', label: 'Data Tables', pillar: 'Gameplay & AI', icon: Table2, description: 'Typed spreadsheet editor with CSV/JSON import, export, and disk save.' },
  { key: 'pools', label: 'Object Pools', pillar: 'Gameplay & AI', icon: Boxes, description: 'Reusable entity pool config, warm-up sizing, and live acquire/release test.' },
  { key: 'templates', label: 'C# Templates', pillar: 'Netcode & Pipeline', icon: Code2, description: '8 starter C# scripts (FPS, TPS, Patrol AI, Platform, Pickup, Door, Shake).' },
  { key: 'assets', label: 'Assets & Delete', pillar: 'Netcode & Pipeline', icon: FolderOpen, description: 'Favorite assets and reference-checked safe deletion.' },
  { key: 'buildsize', label: 'Build Size', pillar: 'Netcode & Pipeline', icon: HardDrive, description: 'Category byte breakdown vs Web (15 MB) and Mobile (8 MB) budgets.' },
  { key: 'backups', label: 'Backups', pillar: 'Netcode & Pipeline', icon: Archive, description: 'Browse, restore (with safety snapshot), and prune project backups.' },
  { key: 'roadmap', label: 'Roadmap 50', pillar: 'All', icon: ListChecks, description: 'Complete 50-feature upgrade catalog across Waves Đ1, Đ2, and Đ3.' },
  { key: 'upgrades60', label: 'Upgrades 60', pillar: 'All', icon: ListChecks, description: '60 newly proposed non-duplicative upgrades across Shader, Animation, UX, Graphics, AI & Pipeline.' },
  { key: 'legacy', label: 'Legacy Suites', pillar: 'All', icon: Box, description: 'Lazy-loaded Studio Pro, Next-Gen 30, Next-Wave 50, and 3D Tools.' },
];

const SHADING_OPTIONS: Array<{ mode: ViewportDebugMode; label: string; note: string }> = [
  { mode: 'Lit', label: 'Lit (PBR)', note: 'Full shading & lighting' },
  { mode: 'MatCap', label: 'MatCap Clay', note: 'Studio clay silhouette check' },
  { mode: 'Zebra', label: 'Zebra Stripes', note: 'Reflection curvature bands' },
  { mode: 'Normal', label: 'World Normal', note: 'Surface orientation vectors' },
  { mode: 'Wireframe', label: 'Wireframe', note: 'Triangle topology overlay' },
  { mode: 'Depth', label: 'Depth Buffer', note: 'Linearized camera distance' },
  { mode: 'Roughness', label: 'Roughness', note: 'Material roughness channel' },
  { mode: 'Metallic', label: 'Metallic', note: 'Material metalness channel' },
  { mode: 'OverdrawHeatmap', label: 'Overdraw', note: 'Fragment density heatmap' },
];

const CATEGORY_BAR_COLORS: Record<string, string> = {
  Texture: 'bg-sky-500',
  Model3D: 'bg-emerald-500',
  Audio: 'bg-amber-500',
  Video: 'bg-violet-500',
  Scene: 'bg-cyan-500',
  Script: 'bg-teal-500',
  Material: 'bg-indigo-500',
  Runtime: 'bg-zinc-500',
};

const PIVOT_MODES: PivotMode[] = ['Active', 'Median', 'BoundingBox', 'WorldOrigin', 'Cursor3D'];
const TIME_SCALES = [0.1, 0.25, 0.5, 1, 2];

function triggerTextDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const LazyFallback: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex items-center justify-center h-full min-h-[120px] text-xs text-zinc-400">
    Loading {label}...
  </div>
);

export const UnifiedStudioHub: React.FC<UnifiedStudioHubProps> = ({
  sceneDoc,
  selectedEntity,
  selectedIds,
  assetsList,
  telemetry,
  debugMode,
  playState = 'edit',
  readOnly = false,
  workspaceSettings,
  undoTimeline,
  debugRay,
  netEngine,
  netSnapshots,
  activeProjectId = null,
  projectName = 'SandboxProject',
  initialLegacySuite = null,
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
  onSpawnAsset,
  onCreateCSharpScript,
  onProjectRestored,
  onChangeDebugMode,
  onUpdateScene,
  onUpdateEnvironment,
  onUpdateWorkspaceSettings,
  onSelectEntity,
  onDebugRayChange,
  onSendLockAction,
  onJumpToUndoCount,
  onOpenDevConsole,
  onJoinNetRoom,
  onOpenPhotoMode,
  onLog,
}) => {
  const [activeTool, setActiveTool] = useState<HubToolKey>(initialLegacySuite ? 'legacy' : 'overview');
  const [legacySuite, setLegacySuite] = useState<HubLegacySuite>(initialLegacySuite ?? 'studio50');
  const [searchQuery, setSearchQuery] = useState('');
  const [pillarFilter, setPillarFilter] = useState<FeaturePillar | 'All'>('All');
  const [statusBanner, setStatusBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (initialLegacySuite) {
      setLegacySuite(initialLegacySuite);
      setActiveTool('legacy');
    }
  }, [initialLegacySuite]);

  const showStatus = useCallback(
    (kind: 'ok' | 'err', text: string) => {
      setStatusBanner({ kind, text });
      onLog?.(kind === 'err' ? 'ERROR' : 'INFO', 'StudioHub', text);
    },
    [onLog],
  );

  // --- Transform & Array (#14/#15) ---
  const [arrayKind, setArrayKind] = useState<'linear' | 'grid' | 'circular'>('linear');
  const [linCount, setLinCount] = useState(5);
  const [linOffset, setLinOffset] = useState<Vec3>([2, 0, 0]);
  const [gridDims, setGridDims] = useState<[number, number, number]>([3, 1, 3]);
  const [gridSpacing, setGridSpacing] = useState<Vec3>([2, 2, 2]);
  const [circCount, setCircCount] = useState(8);
  const [circRadius, setCircRadius] = useState(4);
  const [circFaceCenter, setCircFaceCenter] = useState(true);

  const computedPivot = useMemo(
    () =>
      computeTransformPivot(
        sceneDoc.entities,
        selectedIds,
        selectedEntity?.id ?? null,
        pivotMode,
        cursor3D,
      ),
    [sceneDoc.entities, selectedIds, selectedEntity?.id, pivotMode, cursor3D],
  );

  const handleAlign = (axis: AlignAxis, mode: AlignMode) => {
    if (readOnly || selectedIds.length < 2) return;
    onUpdateScene(
      (prev) => ({
        ...prev,
        entities: alignEntities(prev.entities, selectedIds, axis, mode, selectedEntity?.id),
      }),
      `Align ${selectedIds.length} entities (${['X', 'Y', 'Z'][axis]} ${mode})`,
    );
  };

  const handleDistribute = (axis: AlignAxis) => {
    if (readOnly || selectedIds.length < 3) return;
    onUpdateScene(
      (prev) => ({
        ...prev,
        entities: distributeEntities(prev.entities, selectedIds, axis),
      }),
      `Distribute ${selectedIds.length} entities along ${['X', 'Y', 'Z'][axis]}`,
    );
  };

  const handleGenerateArray = () => {
    if (readOnly || !selectedEntity) return;
    let spawned: EntityData[] = [];
    if (arrayKind === 'linear') {
      spawned = generateLinearArray(selectedEntity, linCount, linOffset);
    } else if (arrayKind === 'grid') {
      spawned = generateGridArray(selectedEntity, gridDims[0], gridDims[1], gridDims[2], gridSpacing);
    } else {
      spawned = generateCircularArray(
        selectedEntity,
        circCount,
        circRadius,
        selectedEntity.transform.position,
        circFaceCenter,
      );
    }
    if (spawned.length === 0) return;
    onUpdateScene(
      (prev) => ({ ...prev, entities: [...prev.entities, ...spawned] }),
      `Spawned ${spawned.length} ${arrayKind} array clone(s) of ${selectedEntity.name}`,
    );
    showStatus('ok', `Added ${spawned.length} ${arrayKind} clone(s) of ${selectedEntity.name}.`);
  };

  // --- Data Tables (#31) ---
  const [tableList, setTableList] = useState<DataTableSummary[]>([]);
  const [activeTable, setActiveTable] = useState<DataTableDocument | null>(null);
  const [newTableName, setNewTableName] = useState('ItemsTable');
  const [newColLabel, setNewColLabel] = useState('');
  const [newColType, setNewColType] = useState<DataTableColumnType>('string');
  const [confirmDeleteTable, setConfirmDeleteTable] = useState<string | null>(null);
  const [tablesLoading, setTablesLoading] = useState(false);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const loadTableList = useCallback(async () => {
    setTablesLoading(true);
    try {
      const r = await fetch('/api/datatables');
      const d = await r.json();
      if (d?.ok && Array.isArray(d.tables)) setTableList(d.tables);
    } catch {
      showStatus('err', 'Failed to load data tables.');
    } finally {
      setTablesLoading(false);
    }
  }, [showStatus]);

  const openTable = async (name: string) => {
    try {
      const r = await fetch(`/api/datatables/${encodeURIComponent(name)}`);
      const d = await r.json();
      if (!r.ok || !d?.ok) {
        showStatus('err', d?.error || 'Could not open data table.');
        return;
      }
      setActiveTable(d.table as DataTableDocument);
      setConfirmDeleteTable(null);
    } catch {
      showStatus('err', 'Network error opening data table.');
    }
  };

  const saveTable = async (doc: DataTableDocument) => {
    try {
      const r = await fetch('/api/datatables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: doc.name, table: doc }),
      });
      const d = await r.json();
      if (!r.ok || !d?.ok) {
        showStatus('err', d?.error || 'Failed to save data table.');
        return;
      }
      setActiveTable(d.table as DataTableDocument);
      showStatus('ok', `Saved data table "${d.name}".`);
      void loadTableList();
    } catch {
      showStatus('err', 'Network error saving data table.');
    }
  };

  const deleteTable = async (name: string) => {
    try {
      const r = await fetch(`/api/datatables/${encodeURIComponent(name)}`, { method: 'DELETE' });
      const d = await r.json();
      if (!r.ok || !d?.ok) {
        showStatus('err', d?.error || 'Failed to delete data table.');
        return;
      }
      if (activeTable?.name === name) setActiveTable(null);
      setConfirmDeleteTable(null);
      showStatus('ok', `Deleted data table "${name}".`);
      void loadTableList();
    } catch {
      showStatus('err', 'Network error deleting data table.');
    }
  };

  // --- Object Pools (#37) ---
  const [poolConfigs, setPoolConfigs] = useState<ObjectPoolConfig[]>([]);
  const [poolStats, setPoolStats] = useState<Record<string, ObjectPoolStats>>({});
  const poolMgrRef = useRef<SceneObjectPoolManager>(new SceneObjectPoolManager());
  const leasedInstancesRef = useRef<Record<string, Array<Record<string, unknown>>>>({});
  const [newPoolName, setNewPoolName] = useState('BulletPool');
  const [newPoolPrefab, setNewPoolPrefab] = useState('Assets/Prefabs/Bullet.orvexprefab');
  const [newPoolInit, setNewPoolInit] = useState(8);
  const [newPoolMax, setNewPoolMax] = useState(64);
  const [newPoolEviction, setNewPoolEviction] = useState<PoolEvictionPolicy>('oldest');

  const syncPoolManager = useCallback((configs: ObjectPoolConfig[]) => {
    const mgr = new SceneObjectPoolManager();
    const statsMap: Record<string, ObjectPoolStats> = {};
    for (const cfg of configs) {
      statsMap[cfg.id] = mgr.registerPool(cfg);
    }
    poolMgrRef.current = mgr;
    leasedInstancesRef.current = {};
    setPoolStats(statsMap);
  }, []);

  const refreshPoolStats = () => {
    const next: Record<string, ObjectPoolStats> = {};
    for (const st of poolMgrRef.current.listStats()) {
      next[st.id] = st;
    }
    setPoolStats(next);
  };

  const loadPools = useCallback(async () => {
    try {
      const r = await fetch('/api/object-pools');
      const d = await r.json();
      if (d?.ok && Array.isArray(d.pools)) {
        setPoolConfigs(d.pools as ObjectPoolConfig[]);
        syncPoolManager(d.pools as ObjectPoolConfig[]);
      }
    } catch {
      showStatus('err', 'Failed to load object pools.');
    }
  }, [showStatus, syncPoolManager]);

  const persistPools = async (next: ObjectPoolConfig[]) => {
    setPoolConfigs(next);
    syncPoolManager(next);
    try {
      const r = await fetch('/api/object-pools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pools: next }),
      });
      const d = await r.json();
      if (!r.ok || !d?.ok) {
        showStatus('err', d?.error || 'Failed to save object pools.');
        return;
      }
      showStatus('ok', `Saved ${next.length} object pool config(s).`);
    } catch {
      showStatus('err', 'Network error saving object pools.');
    }
  };

  // --- C# Templates (#44) ---
  const [selectedTemplateId, setSelectedTemplateId] = useState(CSHARP_SCRIPT_TEMPLATES[0].id);
  const [templateClassName, setTemplateClassName] = useState(CSHARP_SCRIPT_TEMPLATES[0].defaultClassName);
  const [creatingScript, setCreatingScript] = useState(false);

  const renderedTemplate = useMemo(
    () => renderCSharpTemplate(selectedTemplateId, templateClassName),
    [selectedTemplateId, templateClassName],
  );

  const handleCreateTemplateScript = async () => {
    if (readOnly || creatingScript) return;
    setCreatingScript(true);
    try {
      const filename = `${renderedTemplate.className}.cs`;
      if (onCreateCSharpScript) {
        const ok = await onCreateCSharpScript({ filename, content: renderedTemplate.code });
        if (ok) showStatus('ok', `Created script ${filename}.`);
        else showStatus('err', `Could not create script ${filename}.`);
      } else {
        const r = await fetch('/api/script', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename, content: renderedTemplate.code }),
        });
        if (r.ok) showStatus('ok', `Created script ${filename}.`);
        else showStatus('err', `Failed to save ${filename}.`);
      }
    } finally {
      setCreatingScript(false);
    }
  };

  // --- Assets & Safe Delete (#41/#17) ---
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [assetFilter, setAssetFilter] = useState('');
  const [pendingDelete, setPendingDelete] = useState<{
    assetPath: string;
    loading: boolean;
    references: AssetRefEntry[];
  } | null>(null);

  const inspectAssetForDelete = async (assetPath: string) => {
    setPendingDelete({ assetPath, loading: true, references: [] });
    try {
      const r = await fetch(`/api/assets/references?path=${encodeURIComponent(assetPath)}`);
      const d = await r.json();
      setPendingDelete({
        assetPath,
        loading: false,
        references: Array.isArray(d?.references) ? d.references : [],
      });
    } catch {
      setPendingDelete({ assetPath, loading: false, references: [] });
    }
  };

  const confirmDeleteAsset = async (assetPath: string, force: boolean) => {
    try {
      const r = await fetch(
        `/api/assets?path=${encodeURIComponent(assetPath)}&force=${force ? 'true' : 'false'}`,
        { method: 'DELETE' },
      );
      const d = await r.json();
      if (!r.ok || !d?.ok) {
        showStatus('err', d?.error || 'Failed to delete asset.');
        return;
      }
      setPendingDelete(null);
      onAssetDeleted?.(assetPath);
      showStatus('ok', `Deleted ${assetPath}.`);
    } catch {
      showStatus('err', 'Network error deleting asset.');
    }
  };

  // --- Build Size (#46) ---
  const [buildAnalysis, setBuildAnalysis] = useState<BuildAnalysisResponse | null>(null);
  const [buildLoading, setBuildLoading] = useState(false);

  const loadBuildAnalysis = useCallback(async () => {
    setBuildLoading(true);
    try {
      const r = await fetch('/api/export/analyze');
      const d = await r.json();
      if (d?.ok) setBuildAnalysis(d as BuildAnalysisResponse);
    } catch {
      showStatus('err', 'Failed to analyze build size.');
    } finally {
      setBuildLoading(false);
    }
  }, [showStatus]);

  // --- Backups (#48) ---
  const [resolvedProjectId, setResolvedProjectId] = useState<string | null>(activeProjectId);
  const [backups, setBackups] = useState<ProjectBackupEntry[]>([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [confirmRestoreName, setConfirmRestoreName] = useState<string | null>(null);
  const [confirmDeleteBackup, setConfirmDeleteBackup] = useState<string | null>(null);

  useEffect(() => {
    if (activeProjectId) setResolvedProjectId(activeProjectId);
  }, [activeProjectId]);

  const loadBackups = useCallback(async () => {
    setBackupsLoading(true);
    try {
      let pid = resolvedProjectId;
      if (!pid) {
        const pr = await fetch('/api/hub/projects');
        const pd = await pr.json();
        const list = Array.isArray(pd?.projects) ? pd.projects : [];
        const match =
          list.find((p: { name?: string }) => p.name === projectName) ?? list[0] ?? null;
        if (match?.id) {
          pid = String(match.id);
          setResolvedProjectId(pid);
        }
      }
      if (!pid) {
        setBackups([]);
        return;
      }
      const r = await fetch(`/api/hub/projects/${encodeURIComponent(pid)}/backups`);
      const d = await r.json();
      if (d?.ok && Array.isArray(d.backups)) {
        setBackups(d.backups as ProjectBackupEntry[]);
      }
    } catch {
      showStatus('err', 'Failed to load backups.');
    } finally {
      setBackupsLoading(false);
    }
  }, [projectName, resolvedProjectId, showStatus]);

  const restoreBackup = async (backupName: string) => {
    if (!resolvedProjectId) return;
    try {
      const r = await fetch(
        `/api/hub/projects/${encodeURIComponent(resolvedProjectId)}/backups/restore`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ backupName }),
        },
      );
      const d = await r.json();
      if (!r.ok || !d?.ok) {
        showStatus('err', d?.error || 'Failed to restore backup.');
        return;
      }
      setConfirmRestoreName(null);
      showStatus(
        'ok',
        `Restored ${backupName}. Safety snapshot saved as ${d.safetyBackupName}.`,
      );
      onProjectRestored?.();
      void loadBackups();
    } catch {
      showStatus('err', 'Network error restoring backup.');
    }
  };

  const removeBackup = async (backupName: string) => {
    if (!resolvedProjectId) return;
    try {
      const r = await fetch(
        `/api/hub/projects/${encodeURIComponent(resolvedProjectId)}/backups/${encodeURIComponent(backupName)}`,
        { method: 'DELETE' },
      );
      const d = await r.json();
      if (!r.ok || !d?.ok) {
        showStatus('err', d?.error || 'Failed to delete backup.');
        return;
      }
      setConfirmDeleteBackup(null);
      showStatus('ok', `Deleted backup ${backupName}.`);
      void loadBackups();
    } catch {
      showStatus('err', 'Network error deleting backup.');
    }
  };

  // --- Roadmap 50 ---
  const [waveFilter, setWaveFilter] = useState<'All' | FeatureWave>('All');
  // --- Upgrades 60 ---
  const [upgradeCategoryFilter, setUpgradeCategoryFilter] = useState<'All' | UpgradeCategory60>('All');
  const [upgradePriorityFilter, setUpgradePriorityFilter] = useState<'All' | UpgradePriority>('All');

  // Auto-load backend views on tab activation
  useEffect(() => {
    if (activeTool === 'datatables') void loadTableList();
    if (activeTool === 'pools') void loadPools();
    if (activeTool === 'buildsize') void loadBuildAnalysis();
    if (activeTool === 'backups') void loadBackups();
  }, [activeTool, loadBackups, loadBuildAnalysis, loadPools, loadTableList]);

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return TOOL_NAV.filter((t) => {
      if (t.key === 'overview') return false;
      if (pillarFilter !== 'All' && t.pillar !== 'All' && t.pillar !== pillarFilter) return false;
      if (!q) return true;
      return t.label.toLowerCase().includes(q) || t.description.toLowerCase().includes(q) || t.pillar.toLowerCase().includes(q);
    });
  }, [pillarFilter, searchQuery]);

  const filteredRoadmap = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return WAVE1_50_CATALOG.filter((item) => {
      if (pillarFilter !== 'All' && item.pillar !== pillarFilter) return false;
      if (waveFilter !== 'All' && item.wave !== waveFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        String(item.num) === q
      );
    });
  }, [pillarFilter, searchQuery, waveFilter]);

  const filteredUpgrades60 = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return UPGRADE_ROADMAP_60.filter((item) => {
      if (upgradeCategoryFilter !== 'All' && item.category !== upgradeCategoryFilter) return false;
      if (upgradePriorityFilter !== 'All' && item.priority !== upgradePriorityFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        String(item.num) === q
      );
    });
  }, [searchQuery, upgradeCategoryFilter, upgradePriorityFilter]);

  const favoriteSet = useMemo(() => new Set(favoriteAssets), [favoriteAssets]);
  const filteredAssets = useMemo(() => {
    const q = assetFilter.trim().toLowerCase();
    return assetsList.filter((a) => {
      if (favoritesOnly && !favoriteSet.has(a.path)) return false;
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || a.path.toLowerCase().includes(q) || a.category.toLowerCase().includes(q);
    });
  }, [assetFilter, assetsList, favoriteSet, favoritesOnly]);

  const waveCounts = useMemo(() => {
    let d1 = 0;
    let d2 = 0;
    let d3 = 0;
    for (const f of WAVE1_50_CATALOG) {
      if (f.wave === 'Đ1') d1 += 1;
      else if (f.wave === 'Đ2') d2 += 1;
      else d3 += 1;
    }
    return { d1, d2, d3 };
  }, []);

  const toggleLayerBit = (mask: number, index: number) => mask ^ (1 << (index & 31));

  return (
    <div
      data-testid="unified-studio-hub"
      className="flex flex-col h-full bg-[#09090b] text-zinc-200 text-xs min-h-0"
    >
      {/* Top Search & Pillar Filter Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/10 bg-[#101014] shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tools or 50 features..."
              aria-label="Search Studio Hub"
              className="pl-6 pr-2 py-1 w-48 bg-zinc-950 border border-white/10 rounded text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
            />
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {(
              ['All', 'Graphics', 'World & UX', 'Physics & Anim', 'Gameplay & AI', 'Netcode & Pipeline'] as const
            ).map((pillar) => (
              <button
                key={pillar}
                type="button"
                onClick={() => setPillarFilter(pillar)}
                className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                  pillarFilter === pillar
                    ? 'bg-zinc-800 text-white font-medium'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {pillar}
              </button>
            ))}
          </div>
        </div>
        <div className="text-[11px] text-zinc-400 font-mono tabular-nums whitespace-nowrap shrink-0">
          {waveCounts.d1} Active · {waveCounts.d2} Đ2 · {waveCounts.d3} Đ3 · {sceneDoc.entities.length} Entities
        </div>
      </div>

      {statusBanner && (
        <div
          className={`flex items-center justify-between gap-2 px-3 py-1 text-[11px] border-b border-white/10 shrink-0 ${
            statusBanner.kind === 'err' ? 'bg-red-950/70 text-red-200' : 'bg-emerald-950/60 text-emerald-200'
          }`}
        >
          <span className="truncate">{statusBanner.text}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-zinc-400 hover:text-white whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Body: Compact Left Sidebar + Main Content */}
      <div className="flex flex-1 min-h-0">
        <nav
          aria-label="Studio Hub Tools"
          className="w-40 shrink-0 border-r border-white/10 bg-[#0d0d11] overflow-y-auto p-1.5 space-y-0.5"
        >
          {TOOL_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeTool === item.key;
            return (
              <button
                key={item.key}
                type="button"
                data-testid={`hub-nav-${item.key}`}
                onClick={() => setActiveTool(item.key)}
                className={`w-full flex items-center gap-2 px-2 py-1 rounded text-[11px] text-left whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-sky-600/25 text-white font-medium'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex-1 min-w-0 overflow-y-auto p-3">
          {/* OVERVIEW */}
          {activeTool === 'overview' && (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-white tracking-tight">ORVEX Studio Hub</h2>
                <span className="text-[11px] text-zinc-400 font-mono tabular-nums">
                  Shortcut Ctrl+Shift+U · {selectedIds.length} selected · {assetsList.length} assets
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {filteredTools.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.key}
                      type="button"
                      onClick={() => setActiveTool(tool.key)}
                      className="text-left p-2.5 rounded border border-white/10 bg-[#121216] hover:bg-zinc-900 hover:border-sky-500/40 transition-colors space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-medium text-zinc-100">
                          <Icon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span>{tool.label}</span>
                        </span>
                        <span className="text-[10px] text-zinc-500 whitespace-nowrap shrink-0">
                          {tool.pillar}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-snug">{tool.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* #08 SHADING MODES */}
          {activeTool === 'shading' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Viewport Shading Modes</h2>
                <span className="text-[11px] font-mono text-sky-300">Active: {debugMode}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SHADING_OPTIONS.map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    data-testid={`hub-shading-${opt.mode}`}
                    onClick={() => onChangeDebugMode(opt.mode)}
                    className={`text-left p-2.5 rounded border transition-colors ${
                      debugMode === opt.mode
                        ? 'bg-sky-600/20 border-sky-400/60 text-white'
                        : 'bg-[#121216] border-white/10 text-zinc-300 hover:bg-zinc-900'
                    }`}
                  >
                    <div className="font-medium text-xs">{opt.label}</div>
                    <div className="text-[10px] text-zinc-400 mt-0.5">{opt.note}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* #14/#15 TRANSFORM, ARRAY & PIVOT */}
          {activeTool === 'transform' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              {/* Align & Distribute */}
              <div className="p-3 rounded border border-white/10 bg-[#121216] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">Align &amp; Distribute</span>
                  <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
                    {selectedIds.length} sel
                  </span>
                </div>
                {([0, 1, 2] as AlignAxis[]).map((axis) => (
                  <div key={axis} className="space-y-1">
                    <div className="text-[10px] text-zinc-400 font-mono">
                      Axis {['X', 'Y', 'Z'][axis]}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(['min', 'center', 'max', 'active'] as AlignMode[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          disabled={readOnly || selectedIds.length < 2}
                          onClick={() => handleAlign(axis, mode)}
                          className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-white/10 disabled:opacity-40 text-[10px] capitalize whitespace-nowrap shrink-0"
                        >
                          {mode}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={readOnly || selectedIds.length < 3}
                        onClick={() => handleDistribute(axis)}
                        className="px-2 py-0.5 rounded bg-sky-700/40 hover:bg-sky-600/50 border border-sky-500/40 disabled:opacity-40 text-[10px] text-sky-100 whitespace-nowrap shrink-0"
                      >
                        Distribute
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Procedural Array */}
              <div className="p-3 rounded border border-white/10 bg-[#121216] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">Procedural Array</span>
                  <span className="text-[10px] text-zinc-400 truncate max-w-[120px]">
                    {selectedEntity ? selectedEntity.name : 'Select an entity'}
                  </span>
                </div>
                <div className="flex gap-1">
                  {(['linear', 'grid', 'circular'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setArrayKind(k)}
                      className={`px-2 py-0.5 rounded text-[11px] capitalize whitespace-nowrap shrink-0 ${
                        arrayKind === k ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {k}
                    </button>
                  ))}
                </div>
                {arrayKind === 'linear' && (
                  <div className="space-y-1.5 text-[11px]">
                    <label className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Total Count</span>
                      <input
                        type="number"
                        min={2}
                        max={200}
                        value={linCount}
                        onChange={(e) => setLinCount(Number(e.target.value) || 2)}
                        className="w-20 bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 font-mono tabular-nums"
                      />
                    </label>
                    <div className="grid grid-cols-3 gap-1">
                      {(['X', 'Y', 'Z'] as const).map((lbl, i) => (
                        <label key={lbl} className="space-y-0.5">
                          <span className="text-[10px] text-zinc-500">Step {lbl}</span>
                          <input
                            type="number"
                            step={0.5}
                            value={linOffset[i]}
                            onChange={(e) => {
                              const next: Vec3 = [...linOffset] as Vec3;
                              next[i] = Number(e.target.value) || 0;
                              setLinOffset(next);
                            }}
                            className="w-full bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 font-mono tabular-nums"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                {arrayKind === 'grid' && (
                  <div className="space-y-1.5 text-[11px]">
                    <div className="grid grid-cols-3 gap-1">
                      {(['Count X', 'Count Y', 'Count Z'] as const).map((lbl, i) => (
                        <label key={lbl} className="space-y-0.5">
                          <span className="text-[10px] text-zinc-500">{lbl}</span>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={gridDims[i]}
                            onChange={(e) => {
                              const next: [number, number, number] = [...gridDims];
                              next[i] = Math.max(1, Number(e.target.value) || 1);
                              setGridDims(next);
                            }}
                            className="w-full bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 font-mono tabular-nums"
                          />
                        </label>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['Gap X', 'Gap Y', 'Gap Z'] as const).map((lbl, i) => (
                        <label key={lbl} className="space-y-0.5">
                          <span className="text-[10px] text-zinc-500">{lbl}</span>
                          <input
                            type="number"
                            step={0.5}
                            value={gridSpacing[i]}
                            onChange={(e) => {
                              const next: Vec3 = [...gridSpacing] as Vec3;
                              next[i] = Number(e.target.value) || 0;
                              setGridSpacing(next);
                            }}
                            className="w-full bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 font-mono tabular-nums"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                {arrayKind === 'circular' && (
                  <div className="space-y-1.5 text-[11px]">
                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-zinc-500">Count</span>
                        <input
                          type="number"
                          min={2}
                          max={120}
                          value={circCount}
                          onChange={(e) => setCircCount(Number(e.target.value) || 2)}
                          className="w-full bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 font-mono tabular-nums"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-zinc-500">Radius</span>
                        <input
                          type="number"
                          step={0.5}
                          min={0.1}
                          value={circRadius}
                          onChange={(e) => setCircRadius(Number(e.target.value) || 1)}
                          className="w-full bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 font-mono tabular-nums"
                        />
                      </label>
                    </div>
                    <label className="flex items-center gap-1.5 text-zinc-300">
                      <input
                        type="checkbox"
                        checked={circFaceCenter}
                        onChange={(e) => setCircFaceCenter(e.target.checked)}
                      />
                      <span>Face center</span>
                    </label>
                  </div>
                )}
                <button
                  type="button"
                  disabled={readOnly || !selectedEntity}
                  onClick={handleGenerateArray}
                  className="w-full py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-medium whitespace-nowrap"
                >
                  Generate Array Clones
                </button>
              </div>

              {/* Pivot & 3D Cursor */}
              <div className="p-3 rounded border border-white/10 bg-[#121216] space-y-2.5">
                <div className="font-semibold text-white">Pivot Mode &amp; 3D Cursor</div>
                <div className="flex flex-wrap gap-1">
                  {PIVOT_MODES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onChangePivotMode?.(m)}
                      className={`px-2 py-0.5 rounded text-[10px] border whitespace-nowrap shrink-0 ${
                        pivotMode === m
                          ? 'bg-sky-600/25 border-sky-400/60 text-white'
                          : 'bg-zinc-900 border-white/10 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <div className="text-[10px] font-mono text-zinc-400 tabular-nums">
                  Pivot: ({computedPivot[0].toFixed(2)}, {computedPivot[1].toFixed(2)}, {computedPivot[2].toFixed(2)})
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(['X', 'Y', 'Z'] as const).map((lbl, i) => (
                    <label key={lbl} className="space-y-0.5">
                      <span className="text-[10px] text-zinc-500">Cursor {lbl}</span>
                      <input
                        type="number"
                        step={0.25}
                        value={cursor3D[i]}
                        onChange={(e) => {
                          const next: Vec3 = [...cursor3D] as Vec3;
                          next[i] = Number(e.target.value) || 0;
                          onChangeCursor3D?.(next);
                        }}
                        className="w-full bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 font-mono tabular-nums"
                      />
                    </label>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={!selectedEntity}
                    onClick={() => {
                      if (!selectedEntity) return;
                      onChangeCursor3D?.([...selectedEntity.transform.position] as Vec3);
                      onChangePivotMode?.('Cursor3D');
                    }}
                    className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] whitespace-nowrap"
                  >
                    Snap to Selected
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeCursor3D?.([0, 0, 0])}
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] whitespace-nowrap shrink-0"
                  >
                    Reset
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* #13 32-LAYER VISIBILITY/LOCK, SOLO & SELECTION SETS */}
          {activeTool === 'layers' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-white">Layers, Solo &amp; Selection Sets</h2>
                  <button
                    type="button"
                    disabled={selectedIds.length === 0 && isolatedIds.length === 0}
                    onClick={() =>
                      onChangeIsolatedIds?.(isolatedIds.length > 0 ? [] : [...selectedIds])
                    }
                    className={`px-2 py-0.5 rounded text-[11px] border whitespace-nowrap shrink-0 ${
                      isolatedIds.length > 0
                        ? 'bg-amber-600/30 border-amber-400/60 text-amber-100'
                        : 'bg-zinc-900 border-white/10 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40'
                    }`}
                  >
                    {isolatedIds.length > 0 ? `Exit Solo (${isolatedIds.length})` : 'Solo Selected'}
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeLayerVisibilityMask?.(-1)}
                    className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-[10px] whitespace-nowrap shrink-0"
                  >
                    Show All Layers
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeLayerLockMask?.(0)}
                    className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-[10px] whitespace-nowrap shrink-0"
                  >
                    Unlock All
                  </button>
                </div>
              </div>

              {/* Selection Sets 1-9 */}
              <div className="p-2.5 rounded border border-white/10 bg-[#121216] space-y-1.5">
                <div className="text-[11px] font-medium text-zinc-300">
                  Selection Sets (Ctrl+Shift+1..9 Save · Shift+1..9 Recall)
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-9 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((slot) => {
                    const count = selectionSets[slot]?.length ?? 0;
                    return (
                      <div
                        key={slot}
                        className="p-1.5 rounded bg-zinc-950 border border-white/10 flex flex-col gap-1"
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                          <span className="text-zinc-300">#{slot}</span>
                          <span className="text-zinc-500">{count}</span>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            disabled={selectedIds.length === 0}
                            onClick={() => onSaveSelectionSet?.(slot)}
                            className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[9px]"
                            title="Save current selection"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            disabled={count === 0}
                            onClick={() => onRecallSelectionSet?.(slot)}
                            className="flex-1 py-0.5 rounded bg-sky-700/50 hover:bg-sky-600/60 disabled:opacity-40 text-[9px]"
                            title="Recall selection set"
                          >
                            Load
                          </button>
                        </div>
                        {count > 0 && (
                          <button
                            type="button"
                            onClick={() => onClearSelectionSet?.(slot)}
                            className="text-[9px] text-zinc-500 hover:text-red-400"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 32 Layers Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {DEFAULT_ENGINE_LAYERS.map((layer) => {
                  const visible = (layerVisibilityMask & (1 << layer.index)) !== 0;
                  const locked = (layerLockMask & (1 << layer.index)) !== 0;
                  return (
                    <div
                      key={layer.index}
                      className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#121216] border border-white/10"
                    >
                      <span className="text-[11px] truncate font-mono tabular-nums text-zinc-300">
                        <span className="text-zinc-500 mr-1">{String(layer.index).padStart(2, '0')}</span>
                        {layer.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Toggle visibility for ${layer.name}`}
                          onClick={() =>
                            onChangeLayerVisibilityMask?.(toggleLayerBit(layerVisibilityMask, layer.index))
                          }
                          className={`p-0.5 rounded ${visible ? 'text-sky-400 hover:bg-zinc-800' : 'text-zinc-600 hover:text-zinc-400'}`}
                        >
                          {visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Toggle lock for ${layer.name}`}
                          onClick={() =>
                            onChangeLayerLockMask?.(toggleLayerBit(layerLockMask, layer.index))
                          }
                          className={`p-0.5 rounded ${locked ? 'text-amber-400 hover:bg-zinc-800' : 'text-zinc-600 hover:text-zinc-400'}`}
                        >
                          {locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* #29 PHYSICS STEPPER & COLLISION LOG */}
          {activeTool === 'physics' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-white mr-1">Time Scale</span>
                  {TIME_SCALES.map((scale) => (
                    <button
                      key={scale}
                      type="button"
                      onClick={() => onChangeSimTimeScale?.(scale)}
                      className={`px-2 py-0.5 rounded font-mono tabular-nums text-[11px] border whitespace-nowrap shrink-0 ${
                        Math.abs(simTimeScale - scale) < 0.01
                          ? 'bg-sky-600/30 border-sky-400/60 text-white'
                          : 'bg-zinc-900 border-white/10 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {scale}×
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={playState !== 'paused'}
                    onClick={() => onStepPhysicsOnce?.()}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white text-[11px] whitespace-nowrap shrink-0 ml-1"
                    title="Pause Play Mode to step one fixed physics tick"
                  >
                    <StepForward className="w-3 h-3" />
                    +1 Tick
                  </button>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-zinc-400 font-mono tabular-nums">
                  <span>State: {playState} · {collisionLog.length} events</span>
                  <button
                    type="button"
                    disabled={collisionLog.length === 0}
                    onClick={() => onClearCollisionLog?.()}
                    className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-white/10 disabled:opacity-40 text-zinc-200 whitespace-nowrap shrink-0"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="rounded border border-white/10 bg-[#121216] overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px] tabular-nums">
                  <thead className="border-b border-white/10 text-zinc-400 bg-zinc-950/60">
                    <tr>
                      <th className="px-2.5 py-1.5">Time</th>
                      <th className="px-2.5 py-1.5">Kind</th>
                      <th className="px-2.5 py-1.5">Bodies</th>
                      <th className="px-2.5 py-1.5 text-right">Impulse</th>
                    </tr>
                  </thead>
                  <tbody>
                    {collisionLog.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-2.5 py-4 text-center text-zinc-500 font-sans">
                          No collision events recorded yet. Enter Play Mode to capture contacts.
                        </td>
                      </tr>
                    ) : (
                      collisionLog.slice(0, 100).map((evt) => (
                        <tr key={evt.id} className="border-b border-white/[0.04] hover:bg-zinc-900/60">
                          <td className="px-2.5 py-1 text-zinc-400">{evt.timeSec.toFixed(3)}s</td>
                          <td className={`px-2.5 py-1 ${evt.kind === 'Trigger' ? 'text-amber-300' : 'text-sky-300'}`}>
                            {evt.kind}
                          </td>
                          <td className="px-2.5 py-1 text-zinc-200">
                            {evt.entityA} ↔ {evt.entityB}
                          </td>
                          <td className="px-2.5 py-1 text-right text-zinc-300">{evt.impulse.toFixed(2)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* #31 DATA TABLE EDITOR */}
          {activeTool === 'datatables' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newTableName}
                    onChange={(e) => setNewTableName(e.target.value)}
                    placeholder="TableName"
                    aria-label="New Data Table Name"
                    className="w-36 bg-zinc-950 border border-white/10 rounded px-2 py-1 text-[11px] font-mono"
                  />
                  <button
                    type="button"
                    disabled={!newTableName.trim()}
                    onClick={() => {
                      const doc = createSampleDataTable(newTableName.trim());
                      void saveTable(doc);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-[11px] whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    New Table
                  </button>
                  <input
                    ref={csvInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const text = await file.text();
                      const base = file.name.replace(/\.csv$/i, '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'ImportedTable';
                      const parsed = parseCsvToDataTable(text, base);
                      setActiveTable(parsed);
                      showStatus('ok', `Imported ${parsed.rows.length} rows from ${file.name}. Click Save to persist.`);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => csvInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3 h-3" />
                    Import CSV
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void loadTableList()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-900 border border-white/10 hover:bg-zinc-800 text-[11px] whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${tablesLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {tableList.map((t) => (
                  <div key={t.filename} className="inline-flex items-center rounded border border-white/10 bg-[#121216]">
                    <button
                      type="button"
                      onClick={() => void openTable(t.name)}
                      className={`px-2 py-1 text-[11px] font-mono ${
                        activeTable?.name === t.name ? 'text-sky-300 font-semibold' : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {t.name} · {t.rowCount}r
                    </button>
                    {confirmDeleteTable === t.name ? (
                      <button
                        type="button"
                        onClick={() => void deleteTable(t.name)}
                        className="px-1.5 py-1 text-[10px] text-red-300 hover:text-red-200 border-l border-white/10"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete table ${t.name}`}
                        onClick={() => setConfirmDeleteTable(t.name)}
                        className="px-1.5 py-1 text-zinc-500 hover:text-red-400 border-l border-white/10"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {activeTable && (
                <div className="rounded border border-white/10 bg-[#121216] p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-white">
                      {activeTable.name} ({activeTable.columns.length} cols · {activeTable.rows.length} rows)
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        value={newColLabel}
                        onChange={(e) => setNewColLabel(e.target.value)}
                        placeholder="Column name"
                        className="w-28 bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 text-[11px]"
                      />
                      <select
                        value={newColType}
                        onChange={(e) => setNewColType(e.target.value as DataTableColumnType)}
                        className="bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 text-[11px]"
                      >
                        <option value="string">string</option>
                        <option value="number">number</option>
                        <option value="boolean">boolean</option>
                        <option value="json">json</option>
                      </select>
                      <button
                        type="button"
                        disabled={!newColLabel.trim()}
                        onClick={() => {
                          const label = newColLabel.trim();
                          const key = label.replace(/[^a-zA-Z0-9_]/g, '_') || `col_${activeTable.columns.length + 1}`;
                          if (activeTable.columns.some((c) => c.key === key)) return;
                          setActiveTable({
                            ...activeTable,
                            columns: [...activeTable.columns, { key, label, type: newColType }],
                            rows: activeTable.rows.map((r) => ({
                              ...r,
                              [key]: coerceCellValue('', newColType),
                            })),
                          });
                          setNewColLabel('');
                        }}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[11px] whitespace-nowrap shrink-0"
                      >
                        + Col
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const blank: Record<string, ReturnType<typeof coerceCellValue>> = {};
                          for (const c of activeTable.columns) blank[c.key] = coerceCellValue('', c.type);
                          setActiveTable({ ...activeTable, rows: [...activeTable.rows, blank] });
                        }}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] whitespace-nowrap shrink-0"
                      >
                        + Row
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerTextDownload(`${activeTable.name}.csv`, serializeDataTableToCsv(activeTable), 'text/csv')
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3 h-3" />
                        CSV
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerTextDownload(
                            `${activeTable.name}.json`,
                            JSON.stringify(activeTable, null, 2),
                            'application/json',
                          )
                        }
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] whitespace-nowrap shrink-0"
                      >
                        JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveTable(activeTable)}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-[11px] whitespace-nowrap shrink-0"
                      >
                        <Check className="w-3 h-3" />
                        Save
                      </button>
                    </div>
                  </div>
                  <div className="overflow-x-auto max-h-48">
                    <table className="w-full text-left text-[11px] font-mono">
                      <thead className="border-b border-white/10 text-zinc-400">
                        <tr>
                          {activeTable.columns.map((c) => (
                            <th key={c.key} className="px-1.5 py-1 whitespace-nowrap">
                              {c.label} <span className="text-zinc-500">· {c.type}</span>
                            </th>
                          ))}
                          <th className="w-8" />
                        </tr>
                      </thead>
                      <tbody>
                        {activeTable.rows.map((row, rIdx) => (
                          <tr key={rIdx} className="border-b border-white/[0.04]">
                            {activeTable.columns.map((c) => {
                              const val = row[c.key];
                              const display =
                                val === null || val === undefined
                                  ? ''
                                  : typeof val === 'object'
                                    ? JSON.stringify(val)
                                    : String(val);
                              return (
                                <td key={c.key} className="p-1">
                                  <input
                                    type="text"
                                    value={display}
                                    onChange={(e) => {
                                      const nextRows = activeTable.rows.map((r, i) =>
                                        i === rIdx
                                          ? { ...r, [c.key]: coerceCellValue(e.target.value, c.type) }
                                          : r,
                                      );
                                      setActiveTable({ ...activeTable, rows: nextRows });
                                    }}
                                    className="w-full min-w-[72px] bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 text-zinc-100"
                                  />
                                </td>
                              );
                            })}
                            <td className="p-1 text-right">
                              <button
                                type="button"
                                aria-label={`Remove row ${rIdx + 1}`}
                                onClick={() =>
                                  setActiveTable({
                                    ...activeTable,
                                    rows: activeTable.rows.filter((_, i) => i !== rIdx),
                                  })
                                }
                                className="text-zinc-500 hover:text-red-400"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* #37 OBJECT POOL MANAGER */}
          {activeTool === 'pools' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5 p-2.5 rounded border border-white/10 bg-[#121216]">
                <input
                  type="text"
                  value={newPoolName}
                  onChange={(e) => setNewPoolName(e.target.value)}
                  placeholder="Pool name"
                  className="bg-zinc-950 border border-white/10 rounded px-2 py-1 text-[11px]"
                />
                <input
                  type="text"
                  value={newPoolPrefab}
                  onChange={(e) => setNewPoolPrefab(e.target.value)}
                  placeholder="Prefab path"
                  className="sm:col-span-2 bg-zinc-950 border border-white/10 rounded px-2 py-1 text-[11px] font-mono"
                />
                <input
                  type="number"
                  min={0}
                  value={newPoolInit}
                  onChange={(e) => setNewPoolInit(Number(e.target.value) || 0)}
                  placeholder="Warm-up"
                  aria-label="Initial Size"
                  className="bg-zinc-950 border border-white/10 rounded px-2 py-1 text-[11px] font-mono tabular-nums"
                />
                <input
                  type="number"
                  min={1}
                  value={newPoolMax}
                  onChange={(e) => setNewPoolMax(Math.max(1, Number(e.target.value) || 1))}
                  placeholder="Max"
                  aria-label="Max Size"
                  className="bg-zinc-950 border border-white/10 rounded px-2 py-1 text-[11px] font-mono tabular-nums"
                />
                <div className="flex gap-1">
                  <select
                    value={newPoolEviction}
                    onChange={(e) => setNewPoolEviction(e.target.value as PoolEvictionPolicy)}
                    className="flex-1 bg-zinc-950 border border-white/10 rounded px-1 py-1 text-[11px]"
                  >
                    <option value="oldest">oldest</option>
                    <option value="none">none</option>
                  </select>
                  <button
                    type="button"
                    disabled={!newPoolName.trim()}
                    onClick={() => {
                      const cfg: ObjectPoolConfig = {
                        id: `pool_${Date.now().toString(36)}`,
                        name: newPoolName.trim(),
                        prefabPath: newPoolPrefab.trim(),
                        initialSize: newPoolInit,
                        maxSize: Math.max(1, newPoolMax),
                        eviction: newPoolEviction,
                      };
                      void persistPools([...poolConfigs, cfg]);
                    }}
                    className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] whitespace-nowrap shrink-0"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {poolConfigs.length === 0 ? (
                  <p className="text-zinc-500 text-[11px]">No object pools configured yet.</p>
                ) : (
                  poolConfigs.map((cfg) => {
                    const st = poolStats[cfg.id];
                    return (
                      <div
                        key={cfg.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded border border-white/10 bg-[#121216]"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">
                            {cfg.name}{' '}
                            <span className="font-mono text-[10px] text-zinc-400 font-normal">
                              · {cfg.prefabPath || 'no prefab'} · {cfg.eviction}
                            </span>
                          </div>
                          {st && (
                            <div className="text-[10px] font-mono tabular-nums text-zinc-400 mt-0.5">
                              active {st.active} / {st.maxSize} · idle {st.inactive} · peak {st.peakActive} · hits {st.hits} · misses {st.misses} · evictions {st.evictions}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const inst = poolMgrRef.current.acquire(cfg.id);
                              if (inst) {
                                leasedInstancesRef.current[cfg.id] = [
                                  ...(leasedInstancesRef.current[cfg.id] ?? []),
                                  inst,
                                ];
                              }
                              refreshPoolStats();
                            }}
                            className="px-2 py-0.5 rounded bg-emerald-700/70 hover:bg-emerald-600 text-[10px] text-white whitespace-nowrap shrink-0"
                          >
                            Acquire
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const list = leasedInstancesRef.current[cfg.id] ?? [];
                              const item = list.pop();
                              if (item) poolMgrRef.current.release(cfg.id, item);
                              refreshPoolStats();
                            }}
                            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] whitespace-nowrap shrink-0"
                          >
                            Release
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              leasedInstancesRef.current[cfg.id] = [];
                              poolMgrRef.current.releaseAll(cfg.id);
                              refreshPoolStats();
                            }}
                            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] whitespace-nowrap shrink-0"
                          >
                            Reset
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove pool ${cfg.name}`}
                            onClick={() => void persistPools(poolConfigs.filter((p) => p.id !== cfg.id))}
                            className="p-1 text-zinc-500 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* #44 C# SCRIPT TEMPLATES GALLERY */}
          {activeTool === 'templates' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                {CSHARP_SCRIPT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setSelectedTemplateId(tpl.id);
                      setTemplateClassName(tpl.defaultClassName);
                    }}
                    className={`w-full text-left p-2 rounded border transition-colors ${
                      selectedTemplateId === tpl.id
                        ? 'bg-sky-600/20 border-sky-400/60 text-white'
                        : 'bg-[#121216] border-white/10 text-zinc-300 hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-xs">{tpl.label}</span>
                      <span className="text-[10px] text-zinc-400">{tpl.category}</span>
                    </div>
                    <p className="text-[10px] text-zinc-400 mt-0.5">{tpl.description}</p>
                  </button>
                ))}
              </div>
              <div className="flex flex-col rounded border border-white/10 bg-[#121216] p-2.5 gap-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={templateClassName}
                    onChange={(e) => setTemplateClassName(e.target.value)}
                    aria-label="C# Class Name"
                    className="flex-1 bg-zinc-950 border border-white/10 rounded px-2 py-1 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={readOnly || creatingScript}
                    onClick={() => void handleCreateTemplateScript()}
                    className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-medium whitespace-nowrap shrink-0"
                  >
                    Create {renderedTemplate.className}.cs
                  </button>
                </div>
                <pre className="flex-1 overflow-auto max-h-56 p-2 rounded bg-zinc-950 border border-white/10 font-mono text-[10px] text-zinc-300 leading-relaxed">
                  {renderedTemplate.code}
                </pre>
              </div>
            </div>
          )}

          {/* #41/#17 ASSETS & SAFE DELETE */}
          {activeTool === 'assets' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={assetFilter}
                    onChange={(e) => setAssetFilter(e.target.value)}
                    placeholder="Filter project assets..."
                    className="w-48 bg-zinc-950 border border-white/10 rounded px-2 py-1 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => setFavoritesOnly((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border whitespace-nowrap shrink-0 ${
                      favoritesOnly
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                        : 'bg-zinc-900 border-white/10 text-zinc-300'
                    }`}
                  >
                    <Star className="w-3 h-3" />
                    Favorites ({favoriteAssets.length})
                  </button>
                </div>
                <span className="text-[11px] text-zinc-400 font-mono tabular-nums">
                  {filteredAssets.length} / {assetsList.length}
                </span>
              </div>

              {pendingDelete && (
                <div className="p-2.5 rounded border border-amber-500/40 bg-amber-950/30 space-y-2">
                  <div className="flex items-center gap-2 text-amber-200 font-medium text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Delete {pendingDelete.assetPath}?{' '}
                      {pendingDelete.loading
                        ? 'Scanning references...'
                        : pendingDelete.references.length === 0
                          ? 'No references found.'
                          : `${pendingDelete.references.length} reference(s) detected.`}
                    </span>
                  </div>
                  {pendingDelete.references.length > 0 && (
                    <ul className="text-[10px] font-mono text-zinc-300 space-y-0.5 max-h-24 overflow-y-auto">
                      {pendingDelete.references.map((ref, i) => (
                        <li key={i}>
                          {ref.sourceType} · {ref.sourcePath} — {ref.detail}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={pendingDelete.loading}
                      onClick={() =>
                        void confirmDeleteAsset(
                          pendingDelete.assetPath,
                          pendingDelete.references.length > 0,
                        )
                      }
                      className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-medium whitespace-nowrap shrink-0"
                    >
                      {pendingDelete.references.length > 0 ? 'Force Delete' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(null)}
                      className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1 max-h-56 overflow-y-auto">
                {filteredAssets.map((asset) => {
                  const isFav = favoriteSet.has(asset.path);
                  return (
                    <div
                      key={asset.uuid || asset.path}
                      className="flex items-center justify-between gap-2 px-2.5 py-1 rounded bg-[#121216] border border-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => onSpawnAsset?.(asset.path)}
                        className="flex items-center gap-2 min-w-0 text-left hover:text-sky-300"
                      >
                        <span className="font-mono text-[11px] truncate">{asset.name}</span>
                        <span className="text-[10px] text-zinc-500 font-mono truncate">
                          {asset.category} · {formatBytesCompact(asset.sizeBytes ?? asset.size ?? 0)}
                        </span>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Favorite ${asset.name}`}
                          onClick={() => onToggleFavoriteAsset?.(asset.path)}
                          className={`p-1 rounded ${isFav ? 'text-amber-400' : 'text-zinc-500 hover:text-amber-300'}`}
                        >
                          <Star className="w-3.5 h-3.5" fill={isFav ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => void inspectAssetForDelete(asset.path)}
                          className="p-1 rounded text-zinc-500 hover:text-red-400 disabled:opacity-40"
                          title="Check references and delete asset"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* #46 BUILD SIZE BREAKDOWN */}
          {activeTool === 'buildsize' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Live Build Size Breakdown</h2>
                <button
                  type="button"
                  onClick={() => void loadBuildAnalysis()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-900 border border-white/10 hover:bg-zinc-800 text-[11px] whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${buildLoading ? 'animate-spin' : ''}`} />
                  Re-analyze
                </button>
              </div>
              {buildAnalysis && (
                <>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums">
                    <span className="text-white font-semibold">
                      Total: {formatBytesCompact(buildAnalysis.totalBytes)}
                    </span>
                    <span
                      className={
                        buildAnalysis.totalBytes <= buildAnalysis.webBudgetBytes
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }
                    >
                      Web Budget: {formatBytesCompact(buildAnalysis.webBudgetBytes)}
                    </span>
                    <span
                      className={
                        buildAnalysis.totalBytes <= buildAnalysis.mobileBudgetBytes
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }
                    >
                      Mobile Budget: {formatBytesCompact(buildAnalysis.mobileBudgetBytes)}
                    </span>
                    <span className="text-zinc-400">
                      {buildAnalysis.assetFileCount} assets · {buildAnalysis.sceneFileCount} scenes
                    </span>
                  </div>
                  <div className="flex h-3 w-full rounded overflow-hidden bg-zinc-900 border border-white/10">
                    {buildAnalysis.breakdown.map((b) => (
                      <div
                        key={b.category}
                        style={{ width: `${Math.max(1, b.percent)}%` }}
                        className={CATEGORY_BAR_COLORS[b.category] ?? 'bg-zinc-600'}
                        title={`${b.category}: ${formatBytesCompact(b.bytes)} (${b.percent}%)`}
                      />
                    ))}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded border border-white/10 bg-[#121216] overflow-hidden">
                      <table className="w-full text-left text-[11px] font-mono tabular-nums">
                        <thead className="border-b border-white/10 text-zinc-400">
                          <tr>
                            <th className="px-2.5 py-1">Category</th>
                            <th className="px-2.5 py-1 text-right">Files</th>
                            <th className="px-2.5 py-1 text-right">Size</th>
                            <th className="px-2.5 py-1 text-right">Share</th>
                          </tr>
                        </thead>
                        <tbody>
                          {buildAnalysis.breakdown.map((b) => (
                            <tr key={b.category} className="border-b border-white/[0.04]">
                              <td className="px-2.5 py-1 text-zinc-200">{b.category}</td>
                              <td className="px-2.5 py-1 text-right text-zinc-400">{b.count}</td>
                              <td className="px-2.5 py-1 text-right text-zinc-200">{formatBytesCompact(b.bytes)}</td>
                              <td className="px-2.5 py-1 text-right text-zinc-400">{b.percent.toFixed(1)}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="rounded border border-white/10 bg-[#121216] p-2.5 space-y-1.5">
                      <div className="font-semibold text-white text-xs">Compression Advisor</div>
                      {buildAnalysis.oversized.length === 0 ? (
                        <p className="text-[11px] text-emerald-400">No oversized assets detected.</p>
                      ) : (
                        buildAnalysis.oversized.map((item) => (
                          <div key={item.path} className="text-[11px] border-b border-white/[0.05] pb-1.5">
                            <div className="font-mono text-amber-300 tabular-nums">
                              {item.path} · {formatBytesCompact(item.sizeBytes)}
                            </div>
                            <div className="text-zinc-400 text-[10px]">{item.recommendation}</div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* #48 PROJECT BACKUPS */}
          {activeTool === 'backups' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">
                  Project Backups {projectName ? `· ${projectName}` : ''}
                </h2>
                <button
                  type="button"
                  onClick={() => void loadBackups()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-900 border border-white/10 hover:bg-zinc-800 text-[11px] whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${backupsLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
              {backups.length === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  No backups found for this project yet. Create backups from the Project Hub.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {backups.map((bk) => (
                    <div
                      key={bk.name}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded border border-white/10 bg-[#121216]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-xs text-zinc-100 truncate">
                          {bk.name}{' '}
                          {bk.isPreRestoreSafety && (
                            <span className="text-[10px] text-amber-300">· Pre-Restore Safety</span>
                          )}
                        </div>
                        <div className="text-[10px] text-zinc-400 font-mono tabular-nums">
                          {new Date(bk.createdAt).toLocaleString()} · {bk.sceneCount} scenes · {bk.fileCount} files · {formatBytesCompact(bk.sizeBytes)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {confirmRestoreName === bk.name ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void restoreBackup(bk.name)}
                              className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-medium whitespace-nowrap shrink-0"
                            >
                              Confirm Restore
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRestoreName(null)}
                              className="px-2 py-1 rounded bg-zinc-800 text-[10px]"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRestoreName(bk.name)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restore
                          </button>
                        )}
                        {confirmDeleteBackup === bk.name ? (
                          <button
                            type="button"
                            onClick={() => void removeBackup(bk.name)}
                            className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] whitespace-nowrap shrink-0"
                          >
                            Confirm Delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Delete backup ${bk.name}`}
                            onClick={() => setConfirmDeleteBackup(bk.name)}
                            className="p-1 text-zinc-500 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 50-FEATURE ROADMAP */}
          {activeTool === 'roadmap' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white">50-Feature Upgrade Catalog</span>
                <div className="flex items-center gap-1">
                  {(['All', 'Đ1', 'Đ2', 'Đ3'] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setWaveFilter(w)}
                      className={`px-2 py-0.5 rounded text-[10px] whitespace-nowrap shrink-0 ${
                        waveFilter === w ? 'bg-zinc-800 text-white font-medium' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded border border-white/10 bg-[#121216] overflow-x-auto max-h-60">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-white/10 text-zinc-400 bg-zinc-950/60">
                    <tr>
                      <th className="px-2 py-1 w-10">#</th>
                      <th className="px-2 py-1">Feature</th>
                      <th className="px-2 py-1">Pillar</th>
                      <th className="px-2 py-1">Wave</th>
                      <th className="px-2 py-1 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRoadmap.map((item) => (
                      <tr key={item.id} className="border-b border-white/[0.04]">
                        <td className="px-2 py-1 font-mono tabular-nums text-zinc-500">
                          {String(item.num).padStart(2, '0')}
                        </td>
                        <td className="px-2 py-1">
                          <div className="text-zinc-100 font-medium">{item.title}</div>
                          <div className="text-[10px] text-zinc-400">{item.summary}</div>
                        </td>
                        <td className="px-2 py-1 text-zinc-400 whitespace-nowrap">{item.pillar}</td>
                        <td className="px-2 py-1 whitespace-nowrap font-mono">
                          <span className={item.status === 'Active' ? 'text-emerald-400' : 'text-zinc-500'}>
                            {item.wave} · {item.status}
                          </span>
                        </td>
                        <td className="px-2 py-1 text-right whitespace-nowrap">
                          {item.toolKey && (
                            <button
                              type="button"
                              onClick={() => setActiveTool(item.toolKey as HubToolKey)}
                              className="px-2 py-0.5 rounded bg-sky-700/40 hover:bg-sky-600/60 text-sky-100 text-[10px]"
                            >
                              Open
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 60-FEATURE UPGRADE ROADMAP */}
          {activeTool === 'upgrades60' && (
            <div className="space-y-2" data-testid="upgrades-60-panel">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white">60-Feature Upgrade Roadmap</span>
                  <span className="text-[10px] font-mono tabular-nums text-emerald-400">
                    {UPGRADE_ROADMAP_60.filter((i) => i.status === 'Active' || i.status === 'Fixed').length} active / {filteredUpgrades60.length} shown
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {(['All', 'P1', 'P2', 'P3'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setUpgradePriorityFilter(p)}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono whitespace-nowrap shrink-0 ${
                        upgradePriorityFilter === p
                          ? 'bg-[#0e76d8] text-white font-semibold'
                          : 'bg-zinc-900 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(['All', ...UPGRADE_CATEGORIES_60] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setUpgradeCategoryFilter(cat)}
                    className={`px-2 py-0.5 rounded text-[10px] border whitespace-nowrap shrink-0 ${
                      upgradeCategoryFilter === cat
                        ? 'bg-zinc-800 border-sky-500/50 text-white font-medium'
                        : 'bg-[#121216] border-white/[0.06] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="rounded border border-white/10 bg-[#121216] overflow-x-auto max-h-72">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-white/10 text-zinc-400 bg-zinc-950/60 sticky top-0">
                    <tr>
                      <th className="px-2 py-1 w-10">#</th>
                      <th className="px-2 py-1">Tính năng</th>
                      <th className="px-2 py-1">Nhóm</th>
                      <th className="px-2 py-1 w-14">Ưu tiên</th>
                      <th className="px-2 py-1 text-right w-20">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUpgrades60.map((item) => (
                      <tr key={item.id} className="border-b border-white/[0.04]">
                        <td className="px-2 py-1 font-mono tabular-nums text-zinc-500">
                          {String(item.num).padStart(2, '0')}
                        </td>
                        <td className="px-2 py-1">
                          <div className="text-zinc-100 font-medium">{item.title}</div>
                          <div className="text-[10px] text-zinc-400">{item.summary}</div>
                        </td>
                        <td className="px-2 py-1 text-zinc-400 whitespace-nowrap">{item.category}</td>
                        <td className="px-2 py-1 font-mono whitespace-nowrap">
                          <span
                            className={
                              item.priority === 'P1'
                                ? 'text-amber-400'
                                : item.priority === 'P2'
                                ? 'text-sky-400'
                                : 'text-zinc-500'
                            }
                          >
                            {item.priority}
                          </span>
                        </td>
                        <td className="px-2 py-1 text-right font-mono whitespace-nowrap">
                          <span
                            className={
                              item.status === 'Active' || item.status === 'Fixed'
                                ? 'text-emerald-400'
                                : 'text-zinc-500'
                            }
                          >
                            {item.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* HORIZON 100 UPGRADE SUITE */}
          {activeTool === 'horizon' && (
            <div className="h-full min-h-[280px]">
              <EditorErrorBoundary scope="Horizon 100 Studio" compact>
                <Suspense fallback={<LazyFallback label="Horizon 100" />}>
                  <LazyHorizon100Panel
                    sceneDoc={sceneDoc}
                    selectedEntity={selectedEntity}
                    workspaceSettings={workspaceSettings}
                    onUpdateScene={onUpdateScene}
                    onUpdateEnvironment={onUpdateEnvironment}
                    onUpdateWorkspaceSettings={onUpdateWorkspaceSettings}
                    onSelectEntity={onSelectEntity}
                    onLog={onLog}
                  />
                </Suspense>
              </EditorErrorBoundary>
            </div>
          )}

          {/* LAZY-LOADED LEGACY SUITES */}
          {activeTool === 'legacy' && (
            <div className="flex flex-col h-full min-h-[240px] gap-2">
              <div className="flex items-center gap-1 border-b border-white/10 pb-1.5 shrink-0">
                {(
                  [
                    { id: 'studio50' as HubLegacySuite, label: 'Studio Pro' },
                    { id: 'nextgen30' as HubLegacySuite, label: 'Next-Gen 30' },
                    { id: 'nextwave50' as HubLegacySuite, label: 'Next-Wave 50' },
                    { id: 'workbench' as HubLegacySuite, label: '3D Tools' },
                  ]
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    data-testid={`hub-legacy-${s.id}`}
                    onClick={() => setLegacySuite(s.id)}
                    className={`px-2.5 py-1 rounded text-[11px] whitespace-nowrap shrink-0 ${
                      legacySuite === s.id
                        ? 'bg-zinc-800 text-white font-medium'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="flex-1 min-h-0">
                <EditorErrorBoundary scope={`Suite: ${legacySuite}`} compact>
                  <Suspense fallback={<LazyFallback label={legacySuite} />}>
                    {legacySuite === 'studio50' && workspaceSettings && (
                      <LazyStudioUpgradeWorkbench
                        sceneDoc={sceneDoc}
                        selectedEntity={selectedEntity}
                        selectedIds={selectedIds}
                        telemetry={telemetry}
                        debugMode={debugMode}
                        workspaceSettings={workspaceSettings}
                        undoTimeline={undoTimeline}
                        onChangeDebugMode={onChangeDebugMode}
                        onUpdateScene={onUpdateScene}
                        onUpdateEnvironment={onUpdateEnvironment}
                        onUpdateWorkspaceSettings={onUpdateWorkspaceSettings}
                        onSelectEntity={onSelectEntity}
                        onJumpToUndoCount={onJumpToUndoCount}
                        onOpenDevConsole={onOpenDevConsole}
                        onJoinNetRoom={onJoinNetRoom}
                        onLog={(lvl, cat, msg) => onLog?.(lvl, cat, msg)}
                      />
                    )}
                    {legacySuite === 'nextgen30' && (
                      <LazyNextGen30Workbench
                        sceneDoc={sceneDoc}
                        selectedEntity={selectedEntity}
                        telemetry={telemetry}
                        readOnly={readOnly}
                        onUpdateScene={onUpdateScene}
                        onUpdateEnvironment={onUpdateEnvironment}
                        onSelectEntity={onSelectEntity}
                        onLog={(lvl, cat, msg) => onLog?.(lvl, cat, msg)}
                      />
                    )}
                    {legacySuite === 'nextwave50' && (
                      <LazyNextWave50Workbench
                        sceneDoc={sceneDoc}
                        selectedEntity={selectedEntity}
                        assetsList={assetsList}
                        workspaceSettings={workspaceSettings}
                        readOnly={readOnly}
                        onUpdateScene={onUpdateScene}
                        onUpdateEnvironment={onUpdateEnvironment}
                        onUpdateWorkspaceSettings={onUpdateWorkspaceSettings}
                        onSelectEntity={onSelectEntity}
                        onOpenPhotoMode={onOpenPhotoMode}
                        onLog={(lvl, cat, msg) => onLog?.(lvl, cat, msg)}
                      />
                    )}
                    {legacySuite === 'workbench' && (
                      <LazyEngineWorkbenchPanel
                        sceneDoc={sceneDoc}
                        selectedEntity={selectedEntity}
                        readOnly={readOnly}
                        debugRay={debugRay ?? null}
                        netEngine={netEngine}
                        netSnapshots={netSnapshots}
                        onUpdateScene={onUpdateScene}
                        onSelectEntity={onSelectEntity}
                        onDebugRayChange={(ray) => onDebugRayChange?.(ray)}
                        onSendLockAction={onSendLockAction}
                        onLog={(lvl, cat, msg) => onLog?.(lvl, cat, msg)}
                      />
                    )}
                  </Suspense>
                </EditorErrorBoundary>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
