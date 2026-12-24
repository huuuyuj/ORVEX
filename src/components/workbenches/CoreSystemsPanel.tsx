import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  FileCode2,
  FolderTree,
  HardDrive,
  Package,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AssetDatabase, buildAssetDependencyGraph } from '../../engine/assets/assetPipeline';
import {
  clearIndexedDbCache,
  getIndexedDbStats,
  sharedAddressables,
} from '../../engine/assets/assetBundles';
import {
  AUDIO_MIXER_GROUPS,
  AudioBusConfig,
  AudioRuntimeTelemetry,
  OrvexAudioRuntime,
} from '../../engine/audio/audio';
import { CSharpRuntime } from '../../engine/scripting/csharpRuntime';
import {
  CollisionLayerMatrix,
  PHYSICS_LAYER_NAMES,
  getPhysicsSceneStats,
} from '../../engine/physics/physicsWorld';
import {
  SceneRecoverySnapshot,
  clearRecoverySnapshot,
  loadRecoverySnapshot,
  saveRecoverySnapshot,
} from '../../engine/editor/sceneRecovery';
import {
  CURRENT_SCENE_SCHEMA_VERSION,
  computeSceneChecksum,
  diffScenes,
  serializeSceneDeterministic,
  validateSceneIntegrity,
} from '../../engine/scene/sceneSerialization';
import {
  AddressablesCatalog,
  AssetEntry,
  AudioMixerGroup,
  SceneDocument,
  ScriptAssetFile,
} from '../../engine/core/types';
import { sharedEngineCore } from '../../engine/core/coreEngine';
import {
  InputActionId,
  formatKeyCodeLabel,
  sharedInputManager,
} from '../../engine/gameplay/inputSystem';
import {
  clampWorldPartitionSettings,
  createDefaultWorldPartitionSettings,
  evaluateWorldPartition,
} from '../../engine/world/worldPartition';
import {
  createGameplayRuntimeState,
  deleteRuntimeSlot,
  listRuntimeSlots,
  loadRuntimeSlot,
  saveRuntimeSlot,
} from '../../engine/gameplay/gameplaySystems';
import {
  loadEncryptedSlot,
  saveEncryptedSlot,
} from '../../engine/gameplay/saveSystem';

export type CoreSystemsSubTab =
  | 'assets'
  | 'physicsAudio'
  | 'serialization'
  | 'runtimeExport'
  | 'engineCore';

const DEFAULT_SLOT_INDEX = 0;

interface CoreSystemsPanelProps {
  sceneDoc: SceneDocument;
  lastSavedScene?: SceneDocument | null;
  projectRoot?: string;
  activeSceneFilename: string;
  projectName: string;
  assetsList: AssetEntry[];
  scripts: ScriptAssetFile[];
  csharpRuntime?: CSharpRuntime;
  audioRuntime?: OrvexAudioRuntime | null;
  readOnly: boolean;
  subTab?: CoreSystemsSubTab;
  onChangeSubTab?: (tab: CoreSystemsSubTab) => void;
  onUpdateScene: (updater: (prev: SceneDocument) => SceneDocument, logMsg?: string) => void;
  onUpdateSceneDirect?: (nextDoc: SceneDocument) => void;
  onRestoreRecoveryScene?: (snapshot: SceneRecoverySnapshot) => void;
  onSelectEntity?: (entityId: string | null) => void;
  onSpawnAsset?: (assetPath: string) => void;
  onOpenExportModal?: () => void;
  onLog?: (level: 'INFO' | 'WARN' | 'ERROR', category: string, message: string) => void;
}

const SUB_TABS: Array<{ id: CoreSystemsSubTab; label: string }> = [
  { id: 'assets', label: 'Assets & GUIDs' },
  { id: 'physicsAudio', label: 'Physics & Audio' },
  { id: 'serialization', label: 'Serialization & Recovery' },
  { id: 'engineCore', label: 'Engine Core & Input' },
  { id: 'runtimeExport', label: 'Runtime & Export' },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const CoreSystemsPanel: React.FC<CoreSystemsPanelProps> = ({
  sceneDoc,
  lastSavedScene,
  projectRoot = 'default',
  activeSceneFilename,
  projectName,
  assetsList,
  scripts,
  csharpRuntime,
  audioRuntime,
  readOnly,
  subTab: controlledSubTab,
  onChangeSubTab,
  onUpdateScene,
  onUpdateSceneDirect,
  onRestoreRecoveryScene,
  onSelectEntity,
  onSpawnAsset,
  onOpenExportModal,
  onLog,
}) => {
  const [internalTab, setInternalTab] = useState<CoreSystemsSubTab>('physicsAudio');
  const activeSubTab = controlledSubTab ?? internalTab;
  const setSubTab = (next: CoreSystemsSubTab) => {
    setInternalTab(next);
    onChangeSubTab?.(next);
  };

  const [busConfigs, setBusConfigs] = useState<AudioBusConfig[]>(() =>
    audioRuntime
      ? audioRuntime.getBusConfigs()
      : AUDIO_MIXER_GROUPS.map((group) => ({
          group,
          volume: group === 'Music' || group === 'Ambient' ? 0.85 : 1,
          muted: false,
          solo: false,
        })),
  );
  const [audioTelemetry, setAudioTelemetry] = useState<AudioRuntimeTelemetry | null>(() =>
    audioRuntime ? audioRuntime.getAudioTelemetry() : null,
  );
  const [recoverySnap, setRecoverySnap] = useState<SceneRecoverySnapshot | null>(() =>
    loadRecoverySnapshot(projectRoot, activeSceneFilename),
  );
  const [copiedJson, setCopiedJson] = useState(false);
  const [coreTick, setCoreTick] = useState(0);
  const [rebindingAction, setRebindingAction] = useState<InputActionId | null>(null);
  const [savedSlots, setSavedSlots] = useState(() => listRuntimeSlots(projectName));
  const [bundleNameInput, setBundleNameInput] = useState('core-assets.orvexbundle');
  const [buildingBundle, setBuildingBundle] = useState(false);
  const [bundleCatalog, setBundleCatalog] = useState<AddressablesCatalog | null>(null);
  const [idbStats, setIdbStats] = useState<{ count: number; totalBytes: number }>({ count: 0, totalBytes: 0 });
  const [lastLoadReport, setLastLoadReport] = useState<string>('');

  const refreshBundlesAndCache = () => {
    sharedAddressables.refreshCatalog().then((cat) => {
      if (cat) setBundleCatalog(cat);
    });
    getIndexedDbStats().then(setIdbStats);
  };

  useEffect(() => {
    setSavedSlots(listRuntimeSlots(projectName));
    refreshBundlesAndCache();
  }, [projectName]);

  useEffect(() => {
    if (!rebindingAction) return;
    const onKeyCapture = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.code !== 'Escape') {
        sharedInputManager.rebindAction(rebindingAction, ev.code);
        onLog?.('INFO', 'Input', `Bound ${rebindingAction} -> ${formatKeyCodeLabel(ev.code)}`);
      }
      setRebindingAction(null);
      setCoreTick((t) => t + 1);
    };
    window.addEventListener('keydown', onKeyCapture, { capture: true, once: true });
    return () => window.removeEventListener('keydown', onKeyCapture, { capture: true });
  }, [rebindingAction, onLog]);

  useEffect(() => {
    setRecoverySnap(loadRecoverySnapshot(projectRoot, activeSceneFilename));
  }, [projectRoot, activeSceneFilename]);

  useEffect(() => {
    if (!audioRuntime || activeSubTab !== 'physicsAudio') return;
    setBusConfigs(audioRuntime.getBusConfigs());
    setAudioTelemetry(audioRuntime.getAudioTelemetry());
    const id = window.setInterval(() => {
      setAudioTelemetry(audioRuntime.getAudioTelemetry());
    }, 220);
    return () => window.clearInterval(id);
  }, [audioRuntime, activeSubTab]);

  const depGraph = useMemo(
    () => buildAssetDependencyGraph(sceneDoc, assetsList, scripts),
    [sceneDoc, assetsList, scripts],
  );

  const totalAssetBytes = useMemo(
    () => depGraph.nodes.reduce((acc, n) => acc + n.sizeBytes, 0),
    [depGraph.nodes],
  );

  const physicsStats = useMemo(() => getPhysicsSceneStats(sceneDoc), [sceneDoc]);

  const layerMatrix = useMemo(() => {
    const m = new CollisionLayerMatrix();
    m.syncFromScene(sceneDoc);
    return m;
  }, [sceneDoc]);

  const checksum = useMemo(() => computeSceneChecksum(sceneDoc), [sceneDoc]);
  const integrityIssues = useMemo(
    () => validateSceneIntegrity(sceneDoc, assetsList, scripts),
    [sceneDoc, assetsList, scripts],
  );
  const sceneDiff = useMemo(
    () => diffScenes(lastSavedScene ?? sceneDoc, sceneDoc),
    [lastSavedScene, sceneDoc],
  );

  const scriptDiagCount = useMemo(() => {
    if (!csharpRuntime) return 0;
    return scripts.reduce((acc, sc) => {
      const res = csharpRuntime.compileScriptSource(sc.filename, sc.content);
      return acc + (res.success ? 0 : res.diagnostics.length);
    }, 0);
  }, [csharpRuntime, scripts]);

  const handleToggleLayerCell = (a: number, b: number) => {
    if (readOnly) return;
    const next = new CollisionLayerMatrix();
    next.syncFromScene(sceneDoc);
    const current = next.canCollide(a, b);
    next.setLayerCollision(a, b, !current);
    onUpdateScene(
      (prev) => next.applyToScene(prev),
      `Updated physics matrix: ${PHYSICS_LAYER_NAMES[a]} × ${PHYSICS_LAYER_NAMES[b]} = ${!current ? 'Collide' : 'Ignore'}`,
    );
  };

  const handleUpdateBus = (
    group: AudioMixerGroup,
    patch: Partial<Omit<AudioBusConfig, 'group'>>,
  ) => {
    setBusConfigs((prev) =>
      prev.map((cfg) => (cfg.group === group ? { ...cfg, ...patch } : cfg)),
    );
    if (audioRuntime) {
      audioRuntime.unlock();
      audioRuntime.setBusConfig(group, patch);
      setBusConfigs(audioRuntime.getBusConfigs());
      setAudioTelemetry(audioRuntime.getAudioTelemetry());
    }
  };

  const handleSaveSnapshotNow = () => {
    const saved = saveRecoverySnapshot(projectRoot, activeSceneFilename, sceneDoc);
    setRecoverySnap(loadRecoverySnapshot(projectRoot, activeSceneFilename));
    onLog?.(
      saved ? 'INFO' : 'WARN',
      'Recovery',
      saved
        ? `Saved local recovery snapshot (${checksum.slice(0, 8)}).`
        : 'Unable to persist localStorage recovery snapshot.',
    );
  };

  const handleClearSnapshot = () => {
    clearRecoverySnapshot(projectRoot, activeSceneFilename);
    setRecoverySnap(null);
    onLog?.('INFO', 'Recovery', 'Cleared local recovery snapshot.');
  };

  const handleCopyDeterministicJson = () => {
    const json = serializeSceneDeterministic(sceneDoc);
    navigator.clipboard?.writeText(json).then(() => {
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1600);
    });
  };

  const playerUrl = `/player.html?scene=${encodeURIComponent(activeSceneFilename)}`;
  const activeCameras = sceneDoc.entities.filter((e) => e.active && e.camera?.enabled);
  const isDirtyVsSaved =
    sceneDiff.added.length > 0 ||
    sceneDiff.removed.length > 0 ||
    sceneDiff.modified.length > 0 ||
    sceneDiff.environmentChanged;

  return (
    <div
      data-testid="core-systems-panel"
      className="h-full flex flex-col gap-2.5 text-xs text-zinc-200 min-h-0"
    >
      {/* Header & Sub-Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/90 shrink-0">
        <div className="flex items-center gap-1">
          {SUB_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`systems-subtab-${t.id}`}
              onClick={() => setSubTab(t.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeSubTab === t.id
                  ? 'bg-zinc-800 text-white border border-zinc-700'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 border border-transparent'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-zinc-400">
          <span>Schema v{CURRENT_SCENE_SCHEMA_VERSION}</span>
          <span className="text-zinc-700">·</span>
          <span>CRC #{checksum}</span>
          <span className="text-zinc-700">·</span>
          <span className={depGraph.missingCount > 0 ? 'text-amber-400' : 'text-emerald-400'}>
            {depGraph.missingCount > 0
              ? `${depGraph.missingCount} Missing Refs`
              : 'Assets Verified'}
          </span>
        </div>
      </div>

      {/* Sub-tab 1: Assets, Addressables & Bundles */}
      {activeSubTab === 'assets' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 flex-1 min-h-0 overflow-auto">
          <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 flex flex-col min-h-0">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-800/80 mb-2">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <FolderTree className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>Asset Dependency Graph</span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                {depGraph.edges.length + depGraph.assetDependencies.length} edges · {depGraph.cycles.length} cycles
              </div>
            </div>
            {depGraph.cycles.length > 0 && (
              <div className="mb-2 px-2 py-1 rounded bg-red-950/60 border border-red-800/70 text-[10px] text-red-200 font-mono">
                Circular dependency detected: {depGraph.cycles[0].join(' -> ')}
              </div>
            )}
            <div className="overflow-y-auto space-y-1 flex-1 pr-1">
              {depGraph.edges.length === 0 && depGraph.assetDependencies.length === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  No external asset references in active scene entities.
                </p>
              ) : (
                <>
                  {depGraph.assetDependencies.map((ad, idx) => (
                    <div
                      key={`ad-${ad.fromAssetPath}-${idx}`}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-zinc-900/70 border border-zinc-800/80 text-[11px]"
                    >
                      <span className="truncate font-mono text-zinc-300">
                        {ad.fromAssetPath.split('/').pop()} → {ad.toAssetPath.split('/').pop()}
                      </span>
                      <span className={`shrink-0 font-mono text-[10px] ${ad.status === 'Resolved' ? 'text-emerald-400' : 'text-red-400'}`}>
                        {ad.kind} · {ad.status}
                      </span>
                    </div>
                  ))}
                  {depGraph.edges.map((edge, idx) => (
                    <div
                      key={`${edge.fromEntityId}-${edge.targetPath}-${idx}`}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-zinc-900/70 border border-zinc-800/80 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectEntity?.(edge.fromEntityId)}
                        className="text-left truncate min-w-0 hover:text-white"
                      >
                        <span className="text-zinc-200 font-medium">{edge.fromEntityName}</span>
                        <span className="text-zinc-500 mx-1">·</span>
                        <span className="font-mono text-zinc-400">{edge.referenceKind}</span>
                        <span className="text-zinc-500 mx-1">→</span>
                        <span className="font-mono text-sky-300">{edge.targetPath}</span>
                      </button>
                      <span
                        className={`shrink-0 font-mono text-[10px] ${
                          edge.status === 'Resolved' ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {edge.status}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>

          <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 flex flex-col min-h-0">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-800/80 mb-2">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <Database className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Asset GUID Registry ({depGraph.nodes.length})</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const db = new AssetDatabase(assetsList);
                    const { scene: relinked, relinkedCount } = db.relinkSceneReferences(sceneDoc);
                    if (relinkedCount > 0) {
                      onUpdateScene(() => relinked, `Relinked ${relinkedCount} scene asset GUID references`);
                    }
                    onLog?.(
                      'INFO',
                      'Assets',
                      relinkedCount > 0
                        ? `Relinked ${relinkedCount} asset GUID/path references in active scene.`
                        : 'All scene asset GUID references are already up to date.',
                    );
                  }}
                  className="px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-40 text-[10px] text-sky-300"
                  title="Synchronize entity asset paths & GUIDs against GUID Database"
                >
                  Relink GUIDs
                </button>
                <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                  {formatBytes(totalAssetBytes)}
                </div>
              </div>
            </div>
            <div className="overflow-y-auto space-y-1 flex-1 pr-1">
              {depGraph.nodes.length === 0 ? (
                <p className="text-[11px] text-zinc-500">No project assets indexed.</p>
              ) : (
                depGraph.nodes.map((node) => {
                  const rawEntry = assetsList.find((a) => a.path === node.path || a.uuid === node.uuid);
                  return (
                    <div
                      key={node.path}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-zinc-900/70 border border-zinc-800/80 text-[11px] font-mono tabular-nums"
                    >
                      <div className="min-w-0 truncate">
                        <span className="text-zinc-100">{node.name}</span>
                        <span className="text-zinc-500 mx-1.5">·</span>
                        <span className="text-zinc-400">{node.category}</span>
                        {rawEntry?.compression && rawEntry.compression !== 'None' && (
                          <span className="ml-1.5 px-1 py-0.2 rounded bg-emerald-950/70 border border-emerald-700/40 text-emerald-300 text-[9px]">
                            {rawEntry.compression}
                          </span>
                        )}
                        {rawEntry?.lodCount && rawEntry.lodCount > 1 && (
                          <span className="ml-1 px-1 py-0.2 rounded bg-sky-950/70 border border-sky-700/40 text-sky-300 text-[9px]">
                            {rawEntry.lodCount} LODs
                          </span>
                        )}
                        <span className="text-zinc-500 mx-1.5">·</span>
                        <span className="text-zinc-500">
                          {node.uuid ? node.uuid.slice(0, 10) : 'no-guid'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-zinc-400">{node.referencedBy.length} refs</span>
                        {onSpawnAsset && node.category !== 'Script' && (
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => onSpawnAsset(node.path)}
                            className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] font-sans text-zinc-200"
                          >
                            Spawn
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 flex flex-col gap-2 min-h-0">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/80">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <Package className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <span>Bundles &amp; Addressables</span>
              </div>
              <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                IDB: {idbStats.count} ({formatBytes(idbStats.totalBytes)})
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                aria-label="Bundle Filename"
                value={bundleNameInput}
                onChange={(e) => setBundleNameInput(e.target.value)}
                className="flex-1 bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-[11px] font-mono text-zinc-100 min-w-0"
              />
              <button
                type="button"
                disabled={buildingBundle || readOnly}
                onClick={async () => {
                  setBuildingBundle(true);
                  try {
                    const res = await fetch('/api/assets/bundle/build', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ bundleName: bundleNameInput }),
                    });
                    const data = await res.json();
                    if (data.ok && data.catalog) {
                      sharedAddressables.setCatalog(data.catalog);
                      setBundleCatalog(data.catalog);
                      onLog?.(
                        'INFO',
                        'Assets',
                        `Built ${data.bundleName} (${data.manifest?.entries?.length ?? 0} addressables, ${formatBytes(data.manifest?.totalBytes ?? 0)})`,
                      );
                    }
                  } finally {
                    setBuildingBundle(false);
                  }
                }}
                className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap"
              >
                {buildingBundle ? 'Packing...' : 'Build Bundle'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await clearIndexedDbCache();
                  refreshBundlesAndCache();
                  onLog?.('INFO', 'Assets', 'Cleared ORVEX_AssetCache IndexedDB store.');
                }}
                className="px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300"
                title="Clear IndexedDB Cache"
              >
                Purge IDB
              </button>
            </div>
            {lastLoadReport && (
              <div className="px-2 py-1 rounded bg-zinc-900 border border-zinc-800 text-[10px] font-mono text-emerald-300">
                {lastLoadReport}
              </div>
            )}
            <div className="overflow-y-auto space-y-1 flex-1 pr-1">
              {!bundleCatalog || Object.keys(bundleCatalog.addressMap).length === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  No bundles built yet. Click Build Bundle to pack project assets into .orvexbundle &amp; generate AddressablesCatalog.json.
                </p>
              ) : (
                Object.values(bundleCatalog.addressMap).map((addr) => (
                  <div
                    key={addr.address}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-zinc-900/70 border border-zinc-800/80 text-[10px] font-mono"
                  >
                    <div className="min-w-0 truncate">
                      <span className="text-amber-300">{addr.address}</span>
                      <span className="text-zinc-500 mx-1">·</span>
                      <span className="text-zinc-400">{addr.bundleName}</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const loaded = await sharedAddressables.loadAssetAsync(addr.address);
                        await getIndexedDbStats().then(setIdbStats);
                        if (loaded) {
                          setLastLoadReport(
                            `Loaded "${loaded.address}" via ${loaded.source} (${formatBytes(loaded.bytes.byteLength)}) in ${loaded.loadTimeMs}ms`,
                          );
                        }
                      }}
                      className="shrink-0 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                    >
                      LoadAsync
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Physics & Audio */}
      {activeSubTab === 'physicsAudio' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 flex-1 min-h-0 overflow-auto">
          {/* Physics Layer Matrix */}
          <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 flex flex-col gap-2 min-h-0">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/80">
              <div className="font-semibold text-zinc-100">
                Physics Collision Layer Matrix ({physicsStats.backend})
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                {physicsStats.rigidbodyCount} bodies · {physicsStats.colliderCount} colliders ·{' '}
                {physicsStats.jointCount} joints · {physicsStats.clothCount} cloth
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[10px] font-mono tabular-nums">
                <thead>
                  <tr>
                    <th className="text-left text-zinc-500 py-1 pr-2 font-normal">Layer</th>
                    {PHYSICS_LAYER_NAMES.map((name, colIdx) => (
                      <th
                        key={name}
                        className="text-center text-zinc-400 py-1 px-1 font-normal"
                        title={`Layer ${colIdx}: ${name}`}
                      >
                        {name.slice(0, 4)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PHYSICS_LAYER_NAMES.map((rowName, rowIdx) => (
                    <tr key={rowName} className="border-t border-zinc-900">
                      <td className="py-1 pr-2 text-zinc-300 whitespace-nowrap">
                        {rowIdx}: {rowName}
                      </td>
                      {PHYSICS_LAYER_NAMES.map((colName, colIdx) => {
                        const collides = layerMatrix.canCollide(rowIdx, colIdx);
                        return (
                          <td key={colName} className="text-center py-0.5 px-1">
                            <button
                              type="button"
                              disabled={readOnly}
                              aria-label={`${rowName} vs ${colName}`}
                              onClick={() => handleToggleLayerCell(rowIdx, colIdx)}
                              className={`w-5 h-5 rounded border text-[10px] inline-flex items-center justify-center transition-colors disabled:opacity-50 ${
                                collides
                                  ? 'bg-sky-500/20 border-sky-500/45 text-sky-300'
                                  : 'bg-zinc-900 border-zinc-800 text-zinc-600 hover:text-zinc-400'
                              }`}
                            >
                              {collides ? '✓' : '·'}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Audio Mixer Buses */}
          <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 flex flex-col gap-2 min-h-0">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/80">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Audio Mixer Buses (WebAudio HRTF)</span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                {audioTelemetry
                  ? `${audioTelemetry.activeVoices} voices · RMS ${(audioTelemetry.rmsLevel * 100).toFixed(0)}% · Peak ${audioTelemetry.peakDb.toFixed(1)} dB`
                  : 'Runtime idle (Play to meter live voices)'}
              </div>
            </div>

            <div className="space-y-1.5 flex-1 overflow-y-auto pr-1">
              {busConfigs.map((cfg) => {
                const group = cfg.group;
                return (
                  <div
                    key={group}
                    className="flex items-center gap-2.5 px-2 py-1.5 rounded bg-zinc-900/75 border border-zinc-800/80"
                  >
                    <span className="w-14 text-[11px] font-medium text-zinc-200 shrink-0">
                      {group}
                    </span>
                    <input
                      type="range"
                      aria-label={`${group} Gain`}
                      min={0}
                      max={1.5}
                      step={0.01}
                      value={cfg.volume}
                      onChange={(e) =>
                        handleUpdateBus(group, { volume: parseFloat(e.target.value) })
                      }
                      className="flex-1 accent-[#3b82f6]"
                    />
                    <span className="w-11 text-right text-[11px] font-mono tabular-nums text-zinc-300 shrink-0">
                      {Math.round(cfg.volume * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => handleUpdateBus(group, { muted: !cfg.muted })}
                      title={cfg.muted ? `Unmute ${group}` : `Mute ${group}`}
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-mono shrink-0 ${
                        cfg.muted
                          ? 'bg-red-500/20 border-red-500/40 text-red-300'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {cfg.muted ? <VolumeX className="w-3 h-3" aria-hidden="true" /> : 'M'}
                    </button>
                    {group !== 'Master' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateBus(group, { solo: !cfg.solo })}
                        title={cfg.solo ? `Unsolo ${group}` : `Solo ${group}`}
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono shrink-0 ${
                          cfg.solo
                            ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                        }`}
                      >
                        S
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Serialization & Recovery */}
      {activeSubTab === 'serialization' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 flex-1 min-h-0 overflow-auto">
          <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 flex flex-col gap-2 min-h-0">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/80">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <FileCode2 className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>Scene Diff &amp; Integrity</span>
              </div>
              <button
                type="button"
                onClick={handleCopyDeterministicJson}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-200"
              >
                {copiedJson ? (
                  <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="w-3 h-3" aria-hidden="true" />
                )}
                <span>{copiedJson ? 'Copied Canonical JSON' : 'Copy Canonical JSON'}</span>
              </button>
            </div>

            <div className="text-[11px] font-mono tabular-nums text-zinc-300">
              {isDirtyVsSaved
                ? `+${sceneDiff.added.length} added · -${sceneDiff.removed.length} removed · ~${sceneDiff.modified.length} modified${sceneDiff.environmentChanged ? ' · Env changed' : ''}`
                : 'Working scene matches last saved disk snapshot.'}
            </div>

            <div className="overflow-y-auto space-y-1 flex-1 pr-1">
              {integrityIssues.length === 0 ? (
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Scene integrity verified ({sceneDoc.entities.length} entities).</span>
                </div>
              ) : (
                integrityIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-zinc-900/75 border border-zinc-800/80 text-[11px]"
                  >
                    <div className="min-w-0 truncate">
                      <span
                        className={`font-mono mr-1.5 ${
                          issue.severity === 'Error' ? 'text-red-400' : 'text-amber-400'
                        }`}
                      >
                        [{issue.category}]
                      </span>
                      <span className="text-zinc-200">{issue.message}</span>
                    </div>
                    {issue.entityId && onSelectEntity && (
                      <button
                        type="button"
                        onClick={() => onSelectEntity(issue.entityId!)}
                        className="shrink-0 text-[10px] font-mono text-sky-400 hover:underline"
                      >
                        Locate
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 flex flex-col gap-2 min-h-0">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/80">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <HardDrive className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <span>Crash Recovery Snapshot</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSaveSnapshotNow}
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-200"
                >
                  <Save className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  <span>Save Snapshot</span>
                </button>
                {recoverySnap && (
                  <button
                    type="button"
                    onClick={handleClearSnapshot}
                    title="Clear Snapshot"
                    className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-red-400"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {recoverySnap ? (
              <div className="p-2.5 rounded bg-zinc-900/75 border border-zinc-800 space-y-2 text-[11px]">
                <div className="font-mono text-zinc-300 tabular-nums">
                  {recoverySnap.sceneFilename} · {recoverySnap.entityCount} entities · Saved{' '}
                  {new Date(recoverySnap.savedAtIso).toLocaleTimeString()}
                </div>
                {onRestoreRecoveryScene && (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => onRestoreRecoveryScene(recoverySnap)}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-medium"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Restore Snapshot Into Editor</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="text-[11px] text-zinc-500">
                No local recovery snapshot stored yet. Snapshots save automatically during editing or via Save Snapshot.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 4: Engine Core, World Partition, Input & Save Slots */}
      {activeSubTab === 'engineCore' && (
        <div
          data-testid="engine-core-subpanel"
          className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 flex-1 min-h-0 overflow-auto"
        >
          {/* Column 1: ComponentRegistry, ResourceManager & Plugins */}
          <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 space-y-2.5 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-1.5">
              <span className="font-semibold text-zinc-100">Core Registry &amp; Resources</span>
              <span className="text-[10px] font-mono text-zinc-400">
                {sharedEngineCore.components.listAll().length} Components · {coreTick >= 0 ? (sharedEngineCore.resources.getStats().totalBytes / (1024 * 1024)).toFixed(1) : '0.0'} MB
              </span>
            </div>

            {(() => {
              const compIssues = sharedEngineCore.components.validateScene(sceneDoc);
              const resStats = sharedEngineCore.resources.getStats();
              const totalMb = (resStats.totalBytes / (1024 * 1024)).toFixed(1);
              const budgetMb = (resStats.budgetBytes / (1024 * 1024)).toFixed(0);
              const plugins = sharedEngineCore.plugins.list();
              return (
                <>
                  <div className="p-2 rounded bg-zinc-900/75 border border-zinc-800 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-300 font-medium">Scene Dependency Audit</span>
                      <span className={compIssues.length === 0 ? 'text-emerald-400 font-mono' : 'text-amber-400 font-mono'}>
                        {compIssues.length === 0 ? 'Clean' : `${compIssues.length} Notices`}
                      </span>
                    </div>
                    {compIssues.slice(0, 4).map((iss, idx) => (
                      <div key={idx} className="text-[10px] text-amber-200/90 truncate">
                        {iss.entityName} ({iss.componentKey}): {iss.message}
                      </div>
                    ))}
                  </div>

                  <div className="p-2 rounded bg-zinc-900/75 border border-zinc-800 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-300 font-medium">
                        Resources ({resStats.entryCount} · {totalMb}/{budgetMb} MB)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const evicted = sharedEngineCore.resources.evictUnused();
                          onLog?.('INFO', 'ResourceManager', `Evicted ${evicted.length} unreferenced assets`);
                          setCoreTick((t) => t + 1);
                        }}
                        className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] text-zinc-200 whitespace-nowrap"
                      >
                        Evict Unused
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-mono text-zinc-400">
                      {Object.entries(resStats.byCategory).map(([cat, stat]) => (
                        <span key={cat} className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                          {cat}: {stat.count}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Engine Plugins ({plugins.filter((p) => p.enabled).length}/{plugins.length})</span>
                      <button
                        type="button"
                        onClick={() => {
                          sharedEngineCore.eventBus.emit('global', 'core:diagnosticPing', {
                            entities: sceneDoc.entities.length,
                          });
                          setCoreTick((t) => t + 1);
                        }}
                        className="text-[10px] text-sky-400 hover:underline"
                      >
                        Emit Event
                      </button>
                    </div>
                    {plugins.map((pl) => (
                      <label
                        key={pl.manifest.id}
                        className="flex items-center justify-between px-2 py-1 rounded bg-zinc-900/60 border border-zinc-800 text-[10px] text-zinc-200"
                      >
                        <span className="truncate font-mono">{pl.manifest.name} v{pl.manifest.version}</span>
                        <input
                          type="checkbox"
                          checked={pl.enabled}
                          onChange={(e) => {
                            sharedEngineCore.plugins.setEnabled(pl.manifest.id, e.target.checked, sharedEngineCore);
                            setCoreTick((t) => t + 1);
                          }}
                          className="accent-blue-500"
                        />
                      </label>
                    ))}
                  </div>
                </>
              );
            })()}
          </div>

          {/* Column 2: World Partition & Rebindable Input */}
          <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 space-y-2.5 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-1.5">
              <span className="font-semibold text-zinc-100">World Partition &amp; Input Map</span>
              <span className="text-[10px] font-mono text-zinc-400">
                {sceneDoc.worldPartition?.enabled ? 'Streaming ON' : 'Streaming OFF'}
              </span>
            </div>

            {(() => {
              const wp = clampWorldPartitionSettings(
                sceneDoc.worldPartition ?? createDefaultWorldPartitionSettings(),
              );
              const wpPreview = evaluateWorldPartition({ ...sceneDoc, worldPartition: wp }, [0, 0, 0]);
              const updateWp = (patch: Partial<typeof wp>) =>
                onUpdateScene(
                  (prev) => ({
                    ...prev,
                    worldPartition: clampWorldPartitionSettings({
                      ...(prev.worldPartition ?? createDefaultWorldPartitionSettings()),
                      ...patch,
                    }),
                  }),
                  'Updated World Partition settings',
                );
              return (
                <div className="p-2 rounded bg-zinc-900/75 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <label className="flex items-center gap-1.5 text-zinc-200 font-medium">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={wp.enabled}
                        onChange={(e) => updateWp({ enabled: e.target.checked })}
                        className="accent-blue-500"
                      />
                      <span>Enable World Partition</span>
                    </label>
                    <span className="font-mono text-[10px] text-zinc-400">
                      Cells: {wpPreview.activeCellCount}/{wpPreview.totalCellCount}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                    <label className="space-y-0.5">
                      <span className="text-zinc-400">Cell (m)</span>
                      <input
                        type="number"
                        min={16}
                        max={256}
                        disabled={readOnly}
                        value={wp.cellSize}
                        onChange={(e) => updateWp({ cellSize: parseFloat(e.target.value) || 64 })}
                        className="w-full bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 font-mono text-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-zinc-400">Load (m)</span>
                      <input
                        type="number"
                        min={24}
                        max={512}
                        disabled={readOnly}
                        value={wp.loadRadius}
                        onChange={(e) => updateWp({ loadRadius: parseFloat(e.target.value) || 96 })}
                        className="w-full bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 font-mono text-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-zinc-400">Unload (m)</span>
                      <input
                        type="number"
                        min={32}
                        max={640}
                        disabled={readOnly}
                        value={wp.unloadRadius}
                        onChange={(e) => updateWp({ unloadRadius: parseFloat(e.target.value) || 128 })}
                        className="w-full bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 font-mono text-white"
                      />
                    </label>
                  </div>
                </div>
              );
            })()}

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Input Bindings</span>
                <button
                  type="button"
                  onClick={() => {
                    sharedInputManager.resetToDefaults();
                    setCoreTick((t) => t + 1);
                  }}
                  className="text-[10px] text-sky-400 hover:underline"
                >
                  Reset Defaults
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {Object.values(sharedInputManager.getConfig().bindings).map((binding) => (
                  <button
                    key={binding.action}
                    type="button"
                    onClick={() => setRebindingAction(binding.action)}
                    className={`flex items-center justify-between px-2 py-1 rounded border text-[10px] font-mono ${
                      rebindingAction === binding.action
                        ? 'bg-blue-600/25 border-blue-500 text-white'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    <span className="truncate">{binding.action}</span>
                    <span className="text-sky-300 shrink-0">
                      {rebindingAction === binding.action ? '...' : formatKeyCodeLabel(binding.primaryCode)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Column 3: Atomic Save / Load Slots & Event Log */}
          <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 space-y-2.5 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-1.5">
              <span className="font-semibold text-zinc-100">Save Slots &amp; Event Bus</span>
              <span className="text-[10px] font-mono text-zinc-400">
                {sharedEngineCore.eventBus.getHistory(20).length} Events
              </span>
            </div>

            <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-zinc-900/90 border border-emerald-500/20 text-[10px]">
              <span className="text-emerald-300 font-mono shrink-0">AES-256-GCM + HMAC</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={async () => {
                    const key = `${projectName}:orvex-slot-${DEFAULT_SLOT_INDEX}`;
                    const env = await saveEncryptedSlot(projectName, sceneDoc, DEFAULT_SLOT_INDEX, key);
                    onLog?.('INFO', 'SaveSystem', `Encrypted Slot 0 sealed (${env.algorithm}, ${env.ciphertextB64.length} B64)`);
                  }}
                  className="px-1.5 py-0.5 rounded bg-emerald-600/80 hover:bg-emerald-500 text-white"
                >
                  Seal Enc
                </button>
                <button
                  type="button"
                  disabled={readOnly || !onUpdateSceneDirect}
                  onClick={async () => {
                    const key = `${projectName}:orvex-slot-${DEFAULT_SLOT_INDEX}`;
                    const res = await loadEncryptedSlot(projectName, DEFAULT_SLOT_INDEX, key);
                    if (res.ok && res.payload && onUpdateSceneDirect) {
                      onUpdateSceneDirect(res.payload.scene);
                      onLog?.('INFO', 'SaveSystem', `Verified HMAC & decrypted Slot 0 (${res.payload.sceneName})`);
                    } else {
                      onLog?.('WARN', 'SaveSystem', res.error || 'Encrypted slot empty');
                    }
                  }}
                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                >
                  Open Enc
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {[0, 1, 2].map((slotIdx) => {
                const slot = savedSlots.find((s) => s !== null && s.slotIndex === slotIdx) ?? null;
                return (
                  <div
                    key={slotIdx}
                    className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded bg-zinc-900/75 border border-zinc-800 text-[10px]"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-zinc-200 font-medium">
                        Slot {slotIdx} {slot ? `· ${slot.sceneName}` : '· Empty'}
                      </div>
                      {slot && (
                        <div className="font-mono text-zinc-500">
                          {slot.scene.entities.length} ents · Score {slot.score} · {slot.checksum}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => {
                          saveRuntimeSlot(projectName, sceneDoc, slotIdx, { score: 0 });
                          setSavedSlots(listRuntimeSlots(projectName));
                          onLog?.('INFO', 'SaveSystem', `Saved scene checkpoint to Slot ${slotIdx}`);
                        }}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 disabled:opacity-40"
                      >
                        Save
                      </button>
                      {slot && (
                        <>
                          <button
                            type="button"
                            disabled={readOnly || !onUpdateSceneDirect}
                            onClick={() => {
                              const loaded = loadRuntimeSlot(projectName, slotIdx);
                              if (loaded.ok && loaded.slot && onUpdateSceneDirect) {
                                onUpdateSceneDirect(loaded.slot.scene);
                                onLog?.('INFO', 'SaveSystem', `Loaded Slot ${slotIdx} (${loaded.slot.scene.sceneName})`);
                              }
                            }}
                            className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40"
                          >
                            Load
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              deleteRuntimeSlot(projectName, slotIdx);
                              setSavedSlots(listRuntimeSlots(projectName));
                            }}
                            className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-red-900/50 text-zinc-400 hover:text-red-300"
                          >
                            ×
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Recent Event Bus Traffic
              </div>
              <div className="max-h-24 overflow-y-auto space-y-0.5 font-mono text-[10px]">
                {sharedEngineCore.eventBus.getHistory(8).length === 0 ? (
                  <div className="text-zinc-500">No events emitted yet.</div>
                ) : (
                  sharedEngineCore.eventBus
                    .getHistory(8)
                    .slice()
                    .reverse()
                    .map((ev, idx) => (
                      <div key={idx} className="truncate text-zinc-300">
                        <span className="text-sky-400">[{ev.channel}]</span> {ev.name}
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 5: Runtime & Export */}
      {activeSubTab === 'runtimeExport' && (
        <div className="rounded bg-zinc-950 border border-zinc-800 p-3 flex flex-col justify-between gap-3 flex-1 min-h-0 overflow-auto">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/80">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <ShieldCheck className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>Standalone Runtime Readiness ({projectName})</span>
              </div>
              <span className="text-[11px] font-mono text-zinc-400">{activeSceneFilename}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
              <div className="p-2 rounded bg-zinc-900/75 border border-zinc-800">
                <div className="text-zinc-400">Primary Camera</div>
                <div
                  className={`font-mono mt-0.5 ${
                    activeCameras.length > 0 ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {activeCameras.length > 0
                    ? `${activeCameras.length} Active`
                    : 'Fallback Camera'}
                </div>
              </div>
              <div className="p-2 rounded bg-zinc-900/75 border border-zinc-800">
                <div className="text-zinc-400">C# VM Diagnostics</div>
                <div
                  className={`font-mono mt-0.5 tabular-nums ${
                    scriptDiagCount === 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {scriptDiagCount === 0 ? '0 Errors' : `${scriptDiagCount} Errors`}
                </div>
              </div>
              <div className="p-2 rounded bg-zinc-900/75 border border-zinc-800">
                <div className="text-zinc-400">Asset Integrity</div>
                <div
                  className={`font-mono mt-0.5 tabular-nums ${
                    depGraph.missingCount === 0 ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {depGraph.missingCount === 0
                    ? 'All Resolved'
                    : `${depGraph.missingCount} Missing`}
                </div>
              </div>
              <div className="p-2 rounded bg-zinc-900/75 border border-zinc-800">
                <div className="text-zinc-400">Scene Integrity</div>
                <div
                  className={`font-mono mt-0.5 tabular-nums ${
                    integrityIssues.length === 0 ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {integrityIssues.length === 0
                    ? `Schema v${CURRENT_SCENE_SCHEMA_VERSION} OK`
                    : `${integrityIssues.length} Notices`}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              {scriptDiagCount > 0 ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  <span>Resolve C# compiler errors before publishing a production package.</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Ready to package WebGL2 Standalone Player + SHA-256 AssetManifest.</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <a
                href={playerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-zinc-100"
              >
                <ExternalLink className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>Launch Standalone Player</span>
              </a>
              {onOpenExportModal && (
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={onOpenExportModal}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-[11px] font-semibold text-white"
                >
                  <Package className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Build &amp; Export Package</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
