import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AICopilotModal, GeneratedSceneEntitySpec } from './components/modals/AICopilotModal';
import { CameraSequencerCut } from './components/animation/AnimationTimeline';
import { BottomDock, BottomDockTab } from './components/layout/BottomDock';
import { CloudStoreModal } from './components/modals/CloudStoreModal';
import { CommandPalette, CommandPaletteAction } from './components/layout/CommandPalette';
import { CoreSystemsSubTab } from './components/workbenches/CoreSystemsPanel';
import { EditorErrorBoundary } from './components/layout/EditorErrorBoundary';
import { WorkbenchDebugRay } from './components/workbenches/EngineWorkbenchPanel';
import { ExportBuildModal } from './components/modals/ExportBuildModal';
import { HierarchyPanel } from './components/layout/HierarchyPanel';
import { InspectorPanel } from './components/inspector/InspectorPanel';
import { LightingDebuggerModal } from './components/modals/LightingDebuggerModal';
import { ProjectHub } from './components/layout/ProjectHub';
import { RuntimeDevConsole } from './components/diagnostics/RuntimeDevConsole';
import { SceneDiffModal } from './components/modals/SceneDiffModal';
import { SettingsModal } from './components/modals/SettingsModal';
import { Toolbar } from './components/layout/Toolbar';
import { Viewport3D, type ViewportStudioBridge } from './components/viewport/Viewport3D';
import { ViewportPieMenu } from './components/viewport/ViewportPieMenu';
import {
  addSplineControlPoint,
  applyGreyboxFaceExtrude,
} from './components/viewport/ViewportInteractiveTools';
import {
  AdditiveSceneManager,
  DeltaCommandManager,
  createTerrainHeightDeltaCommand,
} from './engine/core/runtimeUpgradeCore';
import { dropEntityToSurface } from './engine/systems/packs/studioUpgradePack';
import type { CollisionLogEntry, PivotMode, SelectionSetMap } from './engine/systems/packs/studioWave1';
import {
  type SteppedPreviewInterval,
  upsertAutoKeyframe,
} from './engine/animation/animationStudioWave1';
import { OrvexAudioRuntime } from './engine/audio/audio';
import {
  CameraNavMode,
  CameraNavigationSettings,
  CardinalCameraView,
  createDefaultCameraNavSettings,
} from './engine/scene/cameraNav';
import {
  CSharpDebugSnapshot,
  CSharpDiagnostic,
  CSharpRuntime,
} from './engine/scripting/csharpRuntime';
import {
  applyQualityPreset,
  clampEnvironmentSettings,
  createDefaultEnvironmentSettings,
  evaluateEnvironment,
  resolveProjectRenderMode,
} from './engine/graphics/environment';
import { EntityLockRecord, LiveSyncStatus, OrvexLiveSyncClient } from './engine/network/liveSync';
import { sharedEngineCore } from './engine/core/coreEngine';
import { generateProceduralDungeon } from './engine/systems/packs/advancedSystems';
import { bakeNavMesh } from './engine/world/navMesh';
import { NetEntitySnapshot, OrvexNetcodeClient, ReplicationGraphEngine } from './engine/network/netcode';
import { AssetDatabase } from './engine/assets/assetPipeline';
import {
  applyOverrideToPrefab,
  computePrefabOverrides,
  createPrefabFromEntity,
  createPrefabVariant,
  instantiatePrefabIntoScene,
  revertPrefabInstance,
  revertPrefabOverride,
} from './engine/scene/prefab';
import {
  KitbashPropKind,
  spawnCsgStructureInScene,
  spawnKitbashPropInScene,
} from './engine/world/csgBuilder';
import {
  EntityCreationPreset,
  createDefaultComponent,
  createDefaultScene,
  createEntityInScene,
  generateUuidHex,
  sanitizeEntityData,
} from './engine/scene/sceneOps';
import {
  UiTemplateKitId,
  clampUiElement,
  spawnUiTemplateKit,
} from './engine/scene/uiLayout';
import { compileShaderGraph } from './engine/graphics/shaderGraph';
import {
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  TerrainBrushSettings,
  createDefaultTerrainBrushSettings,
} from './engine/world/terrainBrush';
import {
  ProjectHealthIssue,
  applyHealthFix,
} from './engine/editor/projectHealth';
import {
  SceneRecoverySnapshot,
  clearDirtyRecoverySession,
  clearRecoverySnapshot,
  hasDirtyRecoverySession,
  loadRecoverySnapshot,
  markDirtyRecoverySession,
  saveRecoverySnapshot,
} from './engine/editor/sceneRecovery';
import {
  detectPbrTextureChannel,
  generatePbrMaterialFromAssetSet,
  parseOrvexMaterialJson,
} from './engine/assets/assetPipeline';
import {
  ComponentKey,
  AssetEntry,
  CollaboratorPeer,
  ConsoleLogEntry,
  EntityData,
  EnvironmentPhase,
  EnvironmentSettings,
  GizmoOperation,
  GizmoSpace,
  LightingMode,
  PlayState,
  PrefabDocument,
  PrefabOverrideEntry,
  ProjectConfig,
  ProjectHubEntry,
  ProjectRenderMode,
  QualityPreset,
  SceneDocument,
  ScriptAssetFile,
  ShaderGraphDocument,
  SystemWorkspaceMode,
  TerrainFoliageInstance,
  UIElementKind,
  Vec3,
  Vec4,
  ViewMode,
  ViewportDebugMode,
  ViewportTelemetry,
  WorkspaceLayoutPreset,
  WorkspaceSettings,
} from './engine/core/types';
import type { DirtyComponentFlag } from './engine/core/coreEngine';
import { bakeSceneLightmapsAsync } from './engine/graphics/lightmapBaker';
import {
  editorStore,
  inferDirtyFlagsFromComponent,
  useEditorSelector,
  useEntitySelector,
  useEnvironmentSelector,
  useSelectionSelector,
} from './engine/editor/editorStore';
import {
  commitEntityPatchAction,
  commitTerrainEditAction,
  commitTransformAction,
  deleteEntitiesAction,
  duplicateEntityAction,
  redoSceneAction,
  reparentEntityAction,
  sharedUndoHistory,
  undoSceneAction,
  updateEnvironmentAction,
} from './engine/editor/editorActions';
import type { TerrainSnapshotSlice } from './engine/editor/undoHistory';
import type { OverlayVisibilityFlags } from './renderer/features/lightingOverlays';

const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  layoutPreset: 'Default',
  systemMode: 'Scene',
  accentColor: '#0e76d8',
  fontScale: 'md',
  reducedMotion: false,
  showHierarchy: true,
  showInspector: true,
  showBottomDock: true,
  focusViewport: false,
  showLightRanges: false,
  showShadowFrustums: false,
  showProbeGrid: false,
  showNavMesh: false,
  showAudioZones: false,
  showVolumes: true,
  showVoxelGi: false,
  showHitboxes: true,
  showNetGhosts: true,
  showUiOverlay: true,
  showWireframeColliders: false,
  showContactNormals: false,
  showPhysicsVelocities: false,
  showAiSightCones: false,
  showOverdrawHeatmap: false,
  language: 'en',
  snapEnabled: false,
  translationSnap: 0.5,
  rotationSnapDeg: 15,
  scaleSnap: 0.1,
  leftWidth: 244,
  rightWidth: 324,
  bottomHeight: 176,
  pivotMode: 'Pivot',
  quadSplitView: false,
  cameraBookmarks: {},
  rulerActive: false,
  clearanceGaugeVisible: false,
  inspectorLockedEntityId: null,
  keymapProfile: 'Unity',
  layerVisibilityMask: -1,
  layerLockMask: 0,
  enabledExtensions: ['orvex.spline-pro', 'orvex.lut-cinema'],
  isolatedEntityId: null,
  swapSidePanels: false,
  dockDetachedPanels: false,
  devicePreviewPreset: 'Desktop',
  safeAreaPreview: false,
  showTouchControls: false,
  prefabStageAssetPath: null,
  greyboxFaceEditActive: false,
  splineEditModeActive: false,
};

function makeTimestamp(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

export default function App() {
  const [appScreen, setAppScreen] = useState<'hub' | 'editor'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1' || params.get('project')) {
        return 'editor';
      }
    }
    return 'hub';
  });
  const [activeProjectRoot, setActiveProjectRoot] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(
    DEFAULT_WORKSPACE_SETTINGS,
  );
  const [inspectorTab, setInspectorTab] = useState<'entity' | 'environment' | 'script'>('entity');
  const [bottomTab, setBottomTab] = useState<BottomDockTab>('assets');
  const [systemsSubTab, setSystemsSubTab] = useState<CoreSystemsSubTab>('physicsAudio');
  const [bottomDockCollapsed, setBottomDockCollapsed] = useState<boolean>(true);
  const [audioRuntimeInstance, setAudioRuntimeInstance] = useState<OrvexAudioRuntime | null>(null);
  const [timelineScrubTime, setTimelineScrubTime] = useState<number>(0);
  const [timelinePreviewActive, setTimelinePreviewActive] = useState<boolean>(false);
  const [autoKeyEnabled, setAutoKeyEnabled] = useState<boolean>(false);
  const [timelineFps, setTimelineFps] = useState<number>(30);
  const [loopIn, setLoopIn] = useState<number>(0);
  const [loopOut, setLoopOut] = useState<number>(5.0);
  const [steppedInterval, setSteppedInterval] = useState<SteppedPreviewInterval>(1);
  const [animLodEnabled, setAnimLodEnabled] = useState<boolean>(true);
  const studioBridgeRef = useRef<ViewportStudioBridge | null>(null);
  const autoKeyEnabledRef = useRef(autoKeyEnabled);
  autoKeyEnabledRef.current = autoKeyEnabled;
  const timelineScrubTimeRef = useRef(timelineScrubTime);
  timelineScrubTimeRef.current = timelineScrubTime;
  const timelineFpsRef = useRef(timelineFps);
  timelineFpsRef.current = timelineFps;
  const handleRegisterStudioBridge = useCallback((bridge: ViewportStudioBridge | null) => {
    studioBridgeRef.current = bridge;
  }, []);
  const handleRequestGpuSnapshot = useCallback(
    () => studioBridgeRef.current?.requestGpuSnapshot() ?? null,
    [],
  );
  const handlePurgeGpuCache = useCallback(
    () => studioBridgeRef.current?.purgeGpuCache() ?? 0,
    [],
  );
  const handleCaptureEntityBones = useCallback(
    (entityId: string) => studioBridgeRef.current?.captureEntityBones(entityId),
    [],
  );
  const [jumpToScriptLine, setJumpToScriptLine] = useState<{
    filename: string;
    line: number;
    token: number;
  } | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [lightingDebuggerOpen, setLightingDebuggerOpen] = useState<boolean>(false);
  const [aiCopilotOpen, setAiCopilotOpen] = useState<boolean>(false);
  const [copilotInitialMode, setCopilotInitialMode] = useState<'scene' | 'entity' | 'shader' | 'script' | 'diagnose'>('scene');
  const [copilotInitialPrompt, setCopilotInitialPrompt] = useState<string>('');
  const [cloudStoreOpen, setCloudStoreOpen] = useState<boolean>(false);
  const [rewindSignal, setRewindSignal] = useState<number>(0);
  const [screenshotSignal, setScreenshotSignal] = useState<number>(0);
  const [debugRay, setDebugRay] = useState<WorkbenchDebugRay | null>(null);
  const [voxelBakeSignal, setVoxelBakeSignal] = useState<number>(0);
  const [netSnapshots, setNetSnapshots] = useState<NetEntitySnapshot[]>([]);
  const [debugSnapshot, setDebugSnapshot] = useState<CSharpDebugSnapshot | null>(null);
  const [showOnionSkin, setShowOnionSkin] = useState<boolean>(true);
  const [photoModeOpen, setPhotoModeOpen] = useState<boolean>(false);
  const [externalShaderGraph, setExternalShaderGraph] = useState<ShaderGraphDocument | null>(null);
  const [sceneDiffOpen, setSceneDiffOpen] = useState<boolean>(false);
  const [pieMenuState, setPieMenuState] = useState<{ open: boolean; x: number; y: number }>({
    open: false,
    x: 520,
    y: 340,
  });
  const [sculptModeActive, setSculptModeActive] = useState<boolean>(false);
  const [budgetWarningHud, setBudgetWarningHud] = useState<string | undefined>(undefined);

  const sceneDoc = useEditorSelector((s) => s.sceneDoc, Object.is, 'scene');
  const cameraSequencerCuts = sceneDoc.cameraSequencerCuts ?? [];
  const { selectedId, selectedIds } = useSelectionSelector();
  const playState = useEditorSelector((s) => s.playState, Object.is, 'playState');
  const isDirty = useEditorSelector((s) => s.isDirty, Object.is, 'dirty');
  const activeSceneFilename = useEditorSelector(
    (s) => s.activeSceneFilename,
    Object.is,
    'sceneMeta',
  );
  const storeEnv = useEnvironmentSelector();
  const selectedEntity = useEntitySelector(selectedId);

  const setPlayState = useCallback((next: PlayState) => editorStore.setPlayState(next), []);
  const setIsDirty = useCallback((dirty: boolean) => editorStore.setIsDirty(dirty), []);
  const setActiveSceneFilename = useCallback(
    (name: string) => editorStore.setActiveSceneFilename(name),
    [],
  );

  const [lastSavedScene, setLastSavedScene] = useState<SceneDocument | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('scene');
  const [debugMode, setDebugMode] = useState<ViewportDebugMode>('Lit');
  const [liveSyncConnected, setLiveSyncConnected] = useState<boolean>(false);
  const [remotePeers, setRemotePeers] = useState<CollaboratorPeer[]>([]);
  const [liveSyncLocks, setLiveSyncLocks] = useState<Record<string, EntityLockRecord>>({});
  const [localClientId, setLocalClientId] = useState<string>('');
  const [localDisplayName, setLocalDisplayName] = useState<string>('');
  const [stepSignal, setStepSignal] = useState<number>(0);
  const [focusSignal, setFocusSignal] = useState<number>(0);
  const [gizmoOp, setGizmoOp] = useState<GizmoOperation>('translate');
  const [gizmoSpace, setGizmoSpace] = useState<GizmoSpace>('world');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [historyVersion, setHistoryVersion] = useState<number>(0);
  const [runtimeEnvHud, setRuntimeEnvHud] = useState<{
    hours: number;
    phase: EnvironmentPhase;
  } | null>(null);
  const [navMode, setNavMode] = useState<CameraNavMode>('orbit');
  const [navSettings, setNavSettings] = useState<CameraNavigationSettings>(() =>
    createDefaultCameraNavSettings('Unity'),
  );
  const [projectionMode, setProjectionMode] = useState<'perspective' | 'ortho'>('perspective');
  const [cameraCommand, setCameraCommand] = useState<{
    type: 'view' | 'frameAll';
    view?: CardinalCameraView;
    token: number;
  } | null>(null);
  const [terrainBrush, setTerrainBrush] = useState<TerrainBrushSettings>(() =>
    createDefaultTerrainBrushSettings(),
  );
  const [viewportTelemetry, setViewportTelemetry] = useState<ViewportTelemetry | null>(null);
  const latestTelemetryRef = useRef<ViewportTelemetry | null>(null);
  const telemetryUiVisibleRef = useRef<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [uiEditorActive, setUiEditorActive] = useState<boolean>(false);
  const [measureMode, setMeasureMode] = useState<boolean>(false);
  const [netRoomId, setNetRoomId] = useState<string>('arena-1');
  const [netConnected, setNetConnected] = useState<boolean>(false);
  const [netPeerCount, setNetPeerCount] = useState<number>(0);
  const [playConsoleOpen, setPlayConsoleOpen] = useState<boolean>(false);
  const [devConsoleOpen, setDevConsoleOpen] = useState<boolean>(false);
  const [cameraBookmarkCommand, setCameraBookmarkCommand] = useState<{
    slot: number;
    mode: 'save' | 'recall';
    token: number;
  } | null>(null);
  const [isolatedIds, setIsolatedIds] = useState<string[]>([]);
  const [selectionSets, setSelectionSets] = useState<SelectionSetMap>({});
  const [pivotMode, setPivotMode] = useState<PivotMode>('Active');
  const [cursor3D, setCursor3D] = useState<[number, number, number]>([0, 0, 0]);
  const [simTimeScale, setSimTimeScale] = useState<number>(1);
  const [collisionLog, setCollisionLog] = useState<CollisionLogEntry[]>([]);
  const [favoriteAssets, setFavoriteAssets] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('orvex.favoriteAssets.v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  });

  const rightMouseHeldRef = useRef<boolean>(false);
  const terrainStrokePreSliceRef = useRef<{ entityId: string; slice: TerrainSnapshotSlice } | null>(
    null,
  );
  const dragResizeCleanupRef = useRef<(() => void) | null>(null);
  const liveSyncRef = useRef<OrvexLiveSyncClient | null>(null);
  const netClientRef = useRef<OrvexNetcodeClient | null>(null);
  const lastRemoteSceneRef = useRef<SceneDocument | null>(null);
  const lastRemotePlayStateRef = useRef<PlayState | null>(null);
  const undoHistory = sharedUndoHistory;
  const assetDb = useMemo(() => new AssetDatabase(), []);
  const prefabCacheRef = useRef<Map<string, PrefabDocument>>(new Map());
  const [prefabCacheVersion, setPrefabCacheVersion] = useState(0);
  const csharpRuntime = useMemo(() => new CSharpRuntime(), []);
  const netEngineRef = useRef<ReplicationGraphEngine>(new ReplicationGraphEngine());
  const additiveSceneMgrRef = useRef<AdditiveSceneManager>(new AdditiveSceneManager());
  const deltaCommandMgrRef = useRef<DeltaCommandManager<SceneDocument>>(new DeltaCommandManager<SceneDocument>(80));
  const lastPointerPosRef = useRef<{ x: number; y: number }>({ x: 520, y: 340 });
  const prefabStageReturnRef = useRef<{
    scene: SceneDocument;
    filename: string;
    selectedId: string | null;
  } | null>(null);
  const handleEnterPrefabStageRef = useRef<(assetPath: string) => void>(() => {});

  const [scripts, setScripts] = useState<ScriptAssetFile[]>([]);
  const [selectedScriptName, setSelectedScriptName] = useState<string>('HeroController.cs');

  useEffect(() => {
    return csharpRuntime.onDebugBreak((snap) => {
      setDebugSnapshot(snap);
      if (snap) {
        setPlayState('paused');
        setBottomTab('csharp');
        setBottomDockCollapsed(false);
        setWorkspaceSettings((prev) => ({
          ...prev,
          focusViewport: false,
          showBottomDock: true,
          bottomHeight: Math.max(prev.bottomHeight, 330),
        }));
        setScripts((currScripts) => {
          const match = currScripts.find((s) => s.className === snap.className);
          if (match) {
            setSelectedScriptName(match.filename);
          }
          return currScripts;
        });
      }
    });
  }, [csharpRuntime]);

  const [projectConfig, setProjectConfig] = useState<ProjectConfig>({
    name: 'Sandbox',
    engineVersion: '0.3.0',
    assetDirectory: 'Assets',
    scenesDirectory: 'Scenes',
    startScene: 'Scenes/MainScene.orvexscene',
    renderMode: '3DHDR',
  });
  const activeRenderMode =
    projectConfig.renderMode ?? resolveProjectRenderMode(projectConfig.template);
  const isCoreMode = activeRenderMode === '3DCore';
  const [sceneFiles, setSceneFiles] = useState<string[]>(['MainScene.orvexscene']);
  const [assetFiles, setAssetFiles] = useState<string[]>(['OrvexCopper.orvexmat']);
  const [assetsList, setAssetsList] = useState<AssetEntry[]>([]);
  const [hotReloadSignal, setHotReloadSignal] = useState<{ path: string; timestamp: number } | null>(null);
  const [prefabList, setPrefabList] = useState<Array<{ name: string; assetPath: string }>>([]);
  const [recoveryPrompt, setRecoveryPrompt] = useState<SceneRecoverySnapshot | null>(null);
  const [logs, setLogs] = useState<ConsoleLogEntry[]>([
    {
      id: 'init-1',
      timestamp: makeTimestamp(),
      level: 'INFO',
      category: 'Engine',
      message: 'ORVEX v3 initialized (HDR IBL, Crisp CSM Shadows, Rapier3D, LiveSync WS, C# .NET 10 VM)',
    },
  ]);

  const appendLog = useCallback(
    (
      level: ConsoleLogEntry['level'],
      category: string,
      message: string,
      file?: string,
      line?: number,
    ) => {
      setLogs((prev) => [
        ...prev.slice(-249),
        {
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          timestamp: makeTimestamp(),
          level,
          category,
          message,
          file,
          line,
        },
      ]);
    },
    [],
  );

  const refreshScripts = useCallback(() => {
    fetch('/api/scripts')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data?.scripts)) {
          const list = data.scripts as ScriptAssetFile[];
          setScripts(list);
          for (const sc of list) {
            csharpRuntime.compileScriptSource(sc.filename, sc.content);
          }
          setSelectedScriptName((curr) =>
            list.length > 0 && !list.some((s) => s.filename === curr) ? list[0].filename : curr,
          );
        }
      })
      .catch(() => {});
  }, [csharpRuntime]);

  const refreshAssets = useCallback(() => {
    fetch('/api/assets/list')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data?.assets)) {
          const list = data.assets as AssetEntry[];
          setAssetsList(list);
          assetDb.rebuild(list);
          editorStore.setScene(
            (prev) => {
              const relinked = assetDb.relinkSceneReferences(prev);
              return relinked.relinkedCount > 0 ? relinked.scene : prev;
            },
            { markDirty: false, dirtyFlags: ['MaterialDirty'], dirtyEntityId: '*' },
          );
        }
      })
      .catch(() => {});
    fetch('/api/prefabs/list')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data?.prefabs)) {
          setPrefabList(data.prefabs);
        }
      })
      .catch(() => {});
  }, [assetDb]);

  const refreshProject = useCallback(async (): Promise<ProjectConfig | null> => {
    try {
      const res = await fetch('/api/project');
      const data = await res.json();
      let resolvedCfg: ProjectConfig | null = null;
      if (data?.config) {
        resolvedCfg = {
          ...data.config,
          renderMode:
            data.config.renderMode ?? resolveProjectRenderMode(data.config.template),
        } as ProjectConfig;
        setProjectConfig(resolvedCfg);
      }
      const root = data?.projectRoot ?? data?.rootPath;
      if (root) setActiveProjectRoot(root);
      if (Array.isArray(data?.scenes)) setSceneFiles(data.scenes);
      if (Array.isArray(data?.assets)) setAssetFiles(data.assets);
      return resolvedCfg;
    } catch {
      return null;
    }
  }, []);

  const loadSceneByName = useCallback(
    (filename: string, renderModeOverride?: ProjectRenderMode) => {
      const targetMode = renderModeOverride ?? activeRenderMode;
      fetch(`/api/scene?name=${encodeURIComponent(filename)}`)
        .then((res) => {
          if (!res.ok) throw new Error('Scene not found');
          return res.json();
        })
        .then((data) => {
          if (data?.scene && Array.isArray(data.scene.entities)) {
            const loadedDoc: SceneDocument = {
              ...data.scene,
              environment: clampEnvironmentSettings({
                ...data.scene.environment,
                renderMode: targetMode,
              }),
            };
            undoHistory.clear();
            setHistoryVersion((v) => v + 1);
            editorStore.setScene(loadedDoc, {
              dirtyFlags: ['SceneReset'],
              dirtyEntityId: '*',
              markDirty: false,
            });
            setLastSavedScene(loadedDoc);
            setActiveSceneFilename(data.filename || filename);
            const preferred =
              data.scene.entities.find((e: EntityData) => e.name === 'Directional Light') ??
              data.scene.entities[0];
            const firstId = preferred?.id ?? null;
            editorStore.setSelection(firstId, firstId ? [firstId] : []);
            setIsDirty(false);
            const targetFile = data.filename || filename;
            if (hasDirtyRecoverySession(activeProjectRoot ?? 'default', targetFile)) {
              const snap = loadRecoverySnapshot(activeProjectRoot ?? 'default', targetFile);
              if (snap && JSON.stringify(snap.scene.entities) !== JSON.stringify(loadedDoc.entities)) {
                setRecoveryPrompt(snap);
              } else {
                clearDirtyRecoverySession(activeProjectRoot ?? 'default', targetFile);
              }
            }
            appendLog('INFO', 'SceneSerializer', `Loaded ${targetFile}`);
          }
        })
        .catch(() => {
          appendLog('WARN', 'SceneSerializer', `Could not load ${filename}; using active scene`);
        });
    },
    [activeRenderMode, activeProjectRoot, appendLog, undoHistory, setActiveSceneFilename, setIsDirty],
  );

  const deepLinkAppliedRef = useRef<boolean>(false);
  const bootedEditorRef = useRef<boolean>(false);

  useEffect(() => {
    if (appScreen !== 'editor') {
      bootedEditorRef.current = false;
      return;
    }
    if (bootedEditorRef.current) return;
    bootedEditorRef.current = true;
    let cancelled = false;
    const bootEditor = async () => {
      if (!deepLinkAppliedRef.current && typeof window !== 'undefined') {
        deepLinkAppliedRef.current = true;
        const param = new URLSearchParams(window.location.search).get('project')?.trim();
        if (param) {
          try {
            await fetch('/api/hub/open', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: param, projectPath: param }),
            });
          } catch {
            // fallback to currently active project
          }
        }
      }
      if (cancelled) return;
      const cfg = await refreshProject();
      if (cancelled) return;
      const resolvedMode =
        cfg?.renderMode ?? resolveProjectRenderMode(cfg?.template) ?? activeRenderMode;
      refreshAssets();
      refreshScripts();
      loadSceneByName('MainScene.orvexscene', resolvedMode);
    };
    void bootEditor();
    return () => {
      cancelled = true;
    };
  }, [appScreen, activeRenderMode, refreshProject, refreshAssets, refreshScripts, loadSceneByName]);

  const handleOpenProjectFromHub = useCallback(
    (entry: ProjectHubEntry) => {
      const mode = entry.renderMode ?? resolveProjectRenderMode(entry.template);
      bootedEditorRef.current = false;
      setPlayState('edit');
      setRuntimeEnvHud(null);
      csharpRuntime.resetInstances();
      undoHistory.clear();
      setHistoryVersion((v) => v + 1);
      setTimelinePreviewActive(false);
      setTimelineScrubTime(0);
      editorStore.setScene(createDefaultScene(mode), {
        dirtyFlags: ['SceneReset'],
        dirtyEntityId: '*',
        markDirty: false,
      });
      setIsDirty(false);
      setProjectConfig((prev) => ({
        ...prev,
        name: entry.name,
        template: entry.template,
        renderMode: mode,
      }));
      setActiveProjectRoot(entry.projectPath);
      setActiveProjectId(entry.id);
      setIsolatedIds([]);
      setCollisionLog([]);
      setAppScreen('editor');
      appendLog('INFO', 'Project', `Opened project '${entry.name}' (${mode})`);
    },
    [csharpRuntime, undoHistory, appendLog, setPlayState, setIsDirty],
  );

  const applySceneMutation = useCallback(
    (
      updater: (prev: SceneDocument) => SceneDocument,
      options?: {
        dirtyFlags?: DirtyComponentFlag[];
        dirtyEntityId?: string;
        componentKey?: ComponentKey;
      },
    ) => {
      editorStore.setScene((prev) => {
        undoHistory.pushSnapshot(prev);
        return updater(prev);
      }, options);
      setHistoryVersion((v) => v + 1);
    },
    [undoHistory],
  );

  const handleUndo = useCallback(() => {
    if (playState !== 'edit') return;
    const prev = undoSceneAction(undoHistory);
    if (prev) {
      setHistoryVersion((v) => v + 1);
      appendLog('INFO', 'Editor', 'Undo last edit');
    }
  }, [playState, undoHistory, appendLog]);

  const handleRedo = useCallback(() => {
    if (playState !== 'edit') return;
    const next = redoSceneAction(undoHistory);
    if (next) {
      setHistoryVersion((v) => v + 1);
      appendLog('INFO', 'Editor', 'Redo edit');
    }
  }, [playState, undoHistory, appendLog]);

  const handleSaveScene = useCallback(
    (targetFilename?: string) => {
      const filename = targetFilename || activeSceneFilename;
      const curScene = editorStore.getScene();
      const payload: SceneDocument = {
        ...curScene,
        version: Math.max(5, curScene.version ?? 5),
        sceneName: filename.replace(/\.orvexscene$/i, ''),
        environment: clampEnvironmentSettings({
          ...curScene.environment,
          renderMode: activeRenderMode,
        }),
      };
      fetch('/api/scene', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, scene: payload }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data?.ok) {
            setActiveSceneFilename(data.filename);
            editorStore.setScene(payload, { markDirty: false });
            setLastSavedScene(payload);
            setIsDirty(false);
            clearDirtyRecoverySession(activeProjectRoot ?? 'default', data.filename || filename);
            clearRecoverySnapshot(activeProjectRoot ?? 'default', data.filename || filename);
            setRecoveryPrompt(null);
            refreshProject();
            appendLog('INFO', 'SceneSerializer', `Saved ${data.filename} to disk`);
          } else {
            appendLog('ERROR', 'SceneSerializer', 'Failed to save scene');
          }
        })
        .catch(() => appendLog('ERROR', 'SceneSerializer', 'Network error saving scene'));
    },
    [activeSceneFilename, activeRenderMode, activeProjectRoot, refreshProject, appendLog, setActiveSceneFilename, setIsDirty],
  );

  const isReadOnly = playState !== 'edit';

  const handleSelectEntity = useCallback((id: string | null, additive = false) => {
    if (!id) {
      editorStore.setSelection(null, []);
      return;
    }
    if (additive) {
      const prev = editorStore.getSelectedIds();
      const exists = prev.includes(id);
      const next = exists ? prev.filter((item) => item !== id) : [...prev, id];
      editorStore.setSelection(next.length > 0 ? next[next.length - 1] : null, next);
    } else {
      editorStore.setSelection(id, [id]);
    }
  }, []);

  const handleNewScene = () => {
    if (isReadOnly) return;
    const fresh = createDefaultScene(activeRenderMode);
    undoHistory.pushSnapshot(editorStore.getScene());
    editorStore.setScene(fresh, { dirtyFlags: ['SceneReset'], dirtyEntityId: '*' });
    setHistoryVersion((v) => v + 1);
    editorStore.setSelection('0000000000000102', ['0000000000000102']);
    appendLog('INFO', 'Editor', `Created new empty ${activeRenderMode} scene`);
  };

  const handleCreateEntity = (preset: EntityCreationPreset, parentId?: string | null) => {
    if (isReadOnly) return;
    const cur = editorStore.getScene();
    const { scene, createdId } = createEntityInScene(cur, {
      name: preset === 'Empty' ? 'Entity' : preset,
      parentId,
      preset,
    });
    undoHistory.pushSnapshot(cur);
    editorStore.setScene(scene, {
      dirtyFlags: ['HierarchyDirty'],
      dirtyEntityId: createdId ?? '*',
    });
    setHistoryVersion((v) => v + 1);
    if (createdId) handleSelectEntity(createdId, false);
    appendLog('INFO', 'Scene', `Created ${preset} entity`);
  };

  const handleDuplicateEntity = useCallback(
    (id: string) => {
      if (isReadOnly) return;
      const duplicated = duplicateEntityAction(id, undoHistory);
      if (duplicated) {
        setHistoryVersion((v) => v + 1);
        appendLog('INFO', 'Scene', 'Duplicated entity subtree');
      }
    },
    [isReadOnly, undoHistory, appendLog],
  );

  const handleDeleteEntity = useCallback(
    (id: string) => {
      if (isReadOnly) return;
      const lock = liveSyncLocks[id];
      if (lock && lock.clientId !== localClientId) {
        appendLog('WARN', 'LiveSync', `Cannot delete locked entity (owned by ${lock.displayName})`);
        return;
      }
      deleteEntitiesAction([id], undoHistory);
      setHistoryVersion((v) => v + 1);
      sharedEngineCore.eventBus.emit('entity', 'entity:deleted', { entityId: id });
      appendLog('INFO', 'Scene', 'Deleted entity');
    },
    [isReadOnly, undoHistory, appendLog, liveSyncLocks, localClientId],
  );

  const handleUpdateEntity = useCallback(
    (updated: EntityData) => {
      if (isReadOnly) return;
      const lock = liveSyncLocks[updated.id];
      if (lock && lock.clientId !== localClientId) {
        appendLog('WARN', 'LiveSync', `Entity "${updated.name}" is locked by ${lock.displayName}`);
        return;
      }
      const existing = editorStore.getEntity(updated.id);
      if (!existing) return;

      const patch: Partial<EntityData> = {};
      const flags = new Set<DirtyComponentFlag>();
      let primaryKey: ComponentKey | undefined;

      for (const k of Object.keys(updated) as (keyof EntityData)[]) {
        if (updated[k] !== existing[k]) {
          (patch as Record<string, unknown>)[k as string] = updated[k];
          if (k === 'transform') {
            flags.add('TransformDirty');
          } else if (k === 'parentId' || k === 'active') {
            flags.add('HierarchyDirty');
          } else if (k !== 'id' && k !== 'name' && k !== 'tag') {
            const compKey = k as ComponentKey;
            if (!primaryKey) primaryKey = compKey;
            for (const f of inferDirtyFlagsFromComponent(compKey)) {
              flags.add(f);
            }
          }
        }
      }

      if (Object.keys(patch).length === 0) return;
      commitEntityPatchAction(updated.id, patch, {
        label: `Edit ${updated.name}`,
        mergeKey: `edit:${updated.id}:${primaryKey ?? 'props'}`,
        dirtyFlags: flags.size > 0 ? Array.from(flags) : ['MaterialDirty'],
        componentKey: primaryKey,
        history: undoHistory,
      });
      setHistoryVersion((v) => v + 1);
    },
    [isReadOnly, liveSyncLocks, localClientId, appendLog, undoHistory],
  );

  const handleReparentEntity = useCallback(
    (childId: string, newParentId: string | null) => {
      if (isReadOnly) return;
      reparentEntityAction(childId, newParentId, undoHistory);
      setHistoryVersion((v) => v + 1);
      appendLog('INFO', 'Hierarchy', 'Updated entity parent');
    },
    [isReadOnly, undoHistory, appendLog],
  );

  const handleUpdateUiElementOffset = useCallback(
    (entityId: string, nextOffset: [number, number]) => {
      if (isReadOnly) return;
      applySceneMutation((prev) => ({
        ...prev,
        entities: prev.entities.map((e) =>
          e.id === entityId && e.uiElement
            ? {
                ...e,
                uiElement: clampUiElement({
                  ...e.uiElement,
                  offset: nextOffset,
                }),
              }
            : e,
        ),
      }));
    },
    [isReadOnly, applySceneMutation],
  );

  const handleUpdateUiElementRect = useCallback(
    (entityId: string, nextOffset: [number, number], nextSize: [number, number]) => {
      if (isReadOnly) return;
      applySceneMutation((prev) => ({
        ...prev,
        entities: prev.entities.map((e) =>
          e.id === entityId && e.uiElement
            ? {
                ...e,
                uiElement: clampUiElement({
                  ...e.uiElement,
                  offset: nextOffset,
                  size: nextSize,
                }),
              }
            : e,
        ),
      }));
    },
    [isReadOnly, applySceneMutation],
  );

  const handleCreateUiWidget = useCallback(
    (kind: UIElementKind | 'WorldCanvas') => {
      if (isReadOnly) return;
      let createdId = '';
      applySceneMutation((prev) => {
        if (kind === 'WorldCanvas') {
          const canvasId = generateUuidHex();
          const labelId = generateUuidHex();
          createdId = canvasId;
          const worldCanvas: EntityData = {
            id: canvasId,
            name: 'WorldSpaceHUD',
            parentId: null,
            active: true,
            tag: 'UI',
            layer: 'UI',
            transform: { position: [0, 2.2, -2], rotation: [0, 0, 0], scale: [1, 1, 1] },
            uiCanvas: {
              ...createDefaultComponent('uiCanvas').uiCanvas!,
              renderMode: 'WorldSpace',
              billboardMode: 'FaceCamera',
              worldSize: [4, 2.25],
              worldScale: 1,
              maxInteractDistance: 18,
              referenceResolution: [640, 360],
            },
          };
          const worldLabel: EntityData = {
            id: labelId,
            name: 'WorldLabel',
            parentId: canvasId,
            active: true,
            tag: 'UI',
            layer: 'UI',
            transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
            uiElement: clampUiElement({
              ...createDefaultComponent('uiElement').uiElement!,
              kind: 'Panel',
              anchor: 'Stretch',
              offset: [12, 12],
              size: [360, 120],
              text: 'WORLD SPACE 3D HUD',
              fontSize: 22,
              bgColor: [0.05, 0.09, 0.16, 0.88],
              borderRadius: 12,
            }),
          };
          return { ...prev, entities: [...prev.entities, worldCanvas, worldLabel] };
        }

        const existingCanvas = prev.entities.find(
          (e) => e.active && e.uiCanvas?.enabled && e.uiCanvas.renderMode === 'ScreenSpaceOverlay',
        ) ?? prev.entities.find((e) => e.active && e.uiCanvas?.enabled);
        let nextEntities = [...prev.entities];
        let targetCanvasId = existingCanvas?.id;
        if (!targetCanvasId) {
          targetCanvasId = generateUuidHex();
          nextEntities.push({
            id: targetCanvasId,
            name: 'HUD Canvas',
            parentId: null,
            active: true,
            tag: 'UI',
            layer: 'UI',
            transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
            uiCanvas: createDefaultComponent('uiCanvas').uiCanvas!,
          });
        }

        const selectedEnt = prev.entities.find((e) => e.id === selectedId);
        const parentId =
          selectedEnt?.uiElement &&
          (selectedEnt.uiElement.kind === 'FlexContainer' ||
            selectedEnt.uiElement.kind === 'GridContainer' ||
            selectedEnt.uiElement.kind === 'Panel')
            ? selectedEnt.id
            : targetCanvasId;

        const baseUi = createDefaultComponent('uiElement').uiElement!;
        baseUi.kind = kind;
        baseUi.anchor = 'TopLeft';
        baseUi.offset = [32, 32 + ((nextEntities.length % 5) * 28)];
        if (kind === 'Panel') {
          baseUi.size = [260, 140];
          baseUi.text = '';
          baseUi.bgColor = [0.07, 0.09, 0.13, 0.85];
        } else if (kind === 'FlexContainer') {
          baseUi.size = [320, 72];
          baseUi.layoutDirection = 'Row';
          baseUi.layoutAlignment = 'SpaceBetween';
          baseUi.layoutGap = 8;
          baseUi.layoutPadding = [8, 8, 8, 8];
          baseUi.bgColor = [0.06, 0.08, 0.12, 0.78];
          baseUi.text = '';
        } else if (kind === 'Button') {
          baseUi.size = [164, 40];
          baseUi.text = 'Action Button';
          baseUi.interactive = true;
          baseUi.bgColor = [0.16, 0.45, 0.92, 0.94];
        } else if (kind === 'Slider') {
          baseUi.size = [210, 44];
          baseUi.text = 'Volume';
          baseUi.interactive = true;
          baseUi.sliderMin = 0;
          baseUi.sliderMax = 100;
          baseUi.sliderStep = 5;
          baseUi.sliderValue = 65;
          baseUi.progress = 0.65;
        } else if (kind === 'Image') {
          baseUi.size = [96, 96];
          baseUi.text = 'IMG';
          baseUi.bgColor = [0.1, 0.12, 0.16, 0.9];
        } else if (kind === 'Text') {
          baseUi.size = [200, 36];
          baseUi.text = 'HUD Label';
          baseUi.bgColor = [0.05, 0.07, 0.1, 0.55];
        }

        const widgetId = generateUuidHex();
        createdId = widgetId;
        nextEntities.push({
          id: widgetId,
          name: `UI_${kind}`,
          parentId,
          active: true,
          tag: 'UI',
          layer: 'UI',
          transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
          uiElement: clampUiElement(baseUi),
        });
        return { ...prev, entities: nextEntities };
      });
      if (createdId) handleSelectEntity(createdId, false);
      appendLog('INFO', 'UI', `Created UI ${kind} in Viewport UI Editor`);
    },
    [isReadOnly, selectedId, applySceneMutation, handleSelectEntity, appendLog],
  );

  const handleSpawnUiTemplate = useCallback(
    (templateId: UiTemplateKitId) => {
      if (isReadOnly) return;
      let createdCanvasId = '';
      applySceneMutation((prev) => {
        const res = spawnUiTemplateKit(prev, templateId, generateUuidHex);
        createdCanvasId = res.canvasId;
        return res.scene;
      });
      if (createdCanvasId) handleSelectEntity(createdCanvasId, false);
      appendLog('INFO', 'UI', `Spawned 2D HUD Kit '${templateId}'`);
    },
    [isReadOnly, applySceneMutation, handleSelectEntity, appendLog],
  );

  const handleSpawnCsgOrKitbash = useCallback(
    (item: { category: 'csg' | 'kitbash' | 'uikit'; id: string }) => {
      if (isReadOnly) return;
      if (item.category === 'uikit') {
        handleSpawnUiTemplate(item.id as UiTemplateKitId);
        return;
      }
      if (item.category === 'csg') {
        let rootId = '';
        applySceneMutation((prev) => {
          const res = spawnCsgStructureInScene(
            prev,
            item.id as 'Stairs' | 'SpiralStairs' | 'Arch',
            [0, 0, -2],
          );
          rootId = res.rootId;
          return res.scene;
        });
        if (rootId) handleSelectEntity(rootId, false);
        appendLog('INFO', 'CSG', `Spawned modular CSG structure '${item.id}'`);
        return;
      }
      let createdId = '';
      applySceneMutation((prev) => {
        const res = spawnKitbashPropInScene(prev, item.id as KitbashPropKind, [0, 0.8, 0]);
        createdId = res.createdId;
        return res.scene;
      });
      if (createdId) handleSelectEntity(createdId, false);
      appendLog('INFO', 'Kitbash', `Spawned gameplay prop '${item.id}'`);
    },
    [isReadOnly, applySceneMutation, handleSelectEntity, handleSpawnUiTemplate, appendLog],
  );

  const handleGenerateDungeon = useCallback(() => {
    if (isReadOnly) return;
    const seed = (Date.now() & 0xffff) || 1337;
    const dungeon = generateProceduralDungeon(28, 28, seed);
    const tileScale = 2.0;
    const ox = -28 * tileScale * 0.5;
    const oz = -28 * tileScale * 0.5;
    const generated: EntityData[] = [];

    for (const room of dungeon.rooms) {
      const cx = ox + (room.x + room.w * 0.5) * tileScale;
      const cz = oz + (room.z + room.d * 0.5) * tileScale;
      const wM = room.w * tileScale;
      const dM = room.d * tileScale;
      generated.push(
        sanitizeEntityData({
          id: generateUuidHex(),
          name: `Dungeon_${room.kind}_${room.id}`,
          tag: 'Environment',
          layer: 'Default',
          active: true,
          parentId: null,
          transform: { position: [cx, 0, cz], rotation: [0, 0, 0], scale: [wM, 0.3, dM] },
          meshRenderer: {
            ...createDefaultComponent('meshRenderer').meshRenderer!,
            enabled: true,
            meshType: 'Cube',
            albedoColor: room.kind === 'Boss' ? [0.42, 0.24, 0.26, 1] : room.kind === 'Treasure' ? [0.45, 0.39, 0.24, 1] : [0.34, 0.36, 0.4, 1],
            metallic: 0.1,
            roughness: 0.85,
            castShadows: true,
            receiveShadows: true,
          },
          collider: {
            ...createDefaultComponent('collider').collider!,
            enabled: true,
            shape: 'Box',
            size: [1, 1, 1],
            center: [0, 0, 0],
            isTrigger: false,
          },
          rigidbody: {
            ...createDefaultComponent('rigidbody').rigidbody!,
            enabled: true,
            bodyType: 'Static',
            mass: 0,
            useGravity: false,
            drag: 0,
            angularDrag: 0.05,
            velocity: [0, 0, 0],
          },
        }),
      );
      if (room.kind === 'Start' || room.kind === 'Treasure' || room.kind === 'Boss') {
        generated.push(
          sanitizeEntityData({
            id: generateUuidHex(),
            name: `Torch_${room.kind}_${room.id}`,
            tag: 'Light',
            layer: 'Default',
            active: true,
            parentId: null,
            transform: { position: [cx, 2.6, cz], rotation: [0, 0, 0], scale: [0.3, 0.3, 0.3] },
            pointLight: {
              ...createDefaultComponent('pointLight').pointLight!,
              enabled: true,
              color: room.kind === 'Boss' ? [1, 0.35, 0.25] : room.kind === 'Treasure' ? [1, 0.82, 0.38] : [0.55, 0.8, 1],
              intensity: 4.5,
              range: 14,
              castShadows: false,
            },
          }),
        );
      }
    }

    const h = dungeon.grid.length;
    const w = dungeon.grid[0]?.length ?? 0;
    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        if (dungeon.grid[z][x] !== 0) continue;
        const adjFloor =
          dungeon.grid[z - 1]?.[x] === 1 ||
          dungeon.grid[z + 1]?.[x] === 1 ||
          dungeon.grid[z]?.[x - 1] === 1 ||
          dungeon.grid[z]?.[x + 1] === 1;
        if (!adjFloor) continue;
        generated.push(
          sanitizeEntityData({
            id: generateUuidHex(),
            name: `Wall_${x}_${z}`,
            tag: 'Environment',
            layer: 'Default',
            active: true,
            parentId: null,
            transform: {
              position: [ox + (x + 0.5) * tileScale, 1.5, oz + (z + 0.5) * tileScale],
              rotation: [0, 0, 0],
              scale: [tileScale, 3.0, tileScale],
            },
            meshRenderer: {
              ...createDefaultComponent('meshRenderer').meshRenderer!,
              enabled: true,
              meshType: 'Cube',
              albedoColor: [0.25, 0.27, 0.31, 1],
              metallic: 0.08,
              roughness: 0.9,
              castShadows: true,
              receiveShadows: true,
            },
            collider: {
              ...createDefaultComponent('collider').collider!,
              enabled: true,
              shape: 'Box',
              size: [1, 1, 1],
              center: [0, 0, 0],
              isTrigger: false,
            },
            rigidbody: {
              ...createDefaultComponent('rigidbody').rigidbody!,
              enabled: true,
              bodyType: 'Static',
              mass: 0,
              useGravity: false,
              drag: 0,
              angularDrag: 0.05,
              velocity: [0, 0, 0],
            },
          }),
        );
      }
    }

    applySceneMutation((prev) => ({
      ...prev,
      entities: [...prev.entities, ...generated],
    }));
    if (generated[0]) handleSelectEntity(generated[0].id, false);
    appendLog(
      'INFO',
      'Procedural',
      `Generated BSP Dungeon (${dungeon.rooms.length} rooms, ${generated.length} entities)`,
    );
  }, [isReadOnly, applySceneMutation, handleSelectEntity, appendLog]);

  const handleUpdateEnvironment = useCallback(
    (
      patchOrUpdater:
        | Partial<EnvironmentSettings>
        | ((prev: EnvironmentSettings) => EnvironmentSettings),
    ) => {
      if (isReadOnly) return;
      updateEnvironmentAction(
        (prev) => {
          const base = clampEnvironmentSettings({
            ...prev,
            renderMode: activeRenderMode,
          });
          const nextEnv =
            typeof patchOrUpdater === 'function'
              ? patchOrUpdater(base)
              : { ...base, ...patchOrUpdater };
          return clampEnvironmentSettings({
            ...nextEnv,
            renderMode: activeRenderMode,
          });
        },
        undoHistory,
      );
      setHistoryVersion((v) => v + 1);
    },
    [isReadOnly, activeRenderMode, undoHistory],
  );

  const handleTransformCommit = useCallback(
    (
      entityId: string,
      position: [number, number, number],
      rotation: [number, number, number],
      scale: [number, number, number],
    ) => {
      if (isReadOnly) return;
      const lock = liveSyncLocks[entityId];
      if (lock && lock.clientId !== localClientId) {
        appendLog('WARN', 'LiveSync', `Transform blocked: locked by ${lock.displayName}`);
        return;
      }
      const target = editorStore.getEntity(entityId);
      if (!target) return;
      commitTransformAction(
        entityId,
        structuredClone(target.transform),
        { position, rotation, scale },
        `gizmo:${entityId}`,
        undoHistory,
      );
      if (autoKeyEnabledRef.current) {
        const latest = editorStore.getEntity(entityId);
        const baseAnim = latest?.animator ?? createDefaultComponent('animator').animator;
        if (latest && baseAnim) {
          const nextKeyframes = upsertAutoKeyframe(
            { ...latest, animator: baseAnim },
            timelineScrubTimeRef.current,
            timelineFpsRef.current,
          );
          if (nextKeyframes) {
            commitEntityPatchAction(
              entityId,
              { animator: { ...baseAnim, enabled: true, keyframes: nextKeyframes } },
              {
                label: `Auto-Key ${latest.name}`,
                mergeKey: `autokey:${entityId}:${timelineScrubTimeRef.current.toFixed(3)}`,
                dirtyFlags: ['AnimatorDirty'],
                componentKey: 'animator',
                history: undoHistory,
              },
            );
            appendLog(
              'INFO',
              'Animation',
              `Auto-keyed "${latest.name}" at ${timelineScrubTimeRef.current.toFixed(2)}s`,
            );
          }
        }
      }
      setHistoryVersion((v) => v + 1);
    },
    [isReadOnly, undoHistory, liveSyncLocks, localClientId, appendLog],
  );

  const handleSaveAndCompileScript = useCallback(
    (
      filename: string,
      content: string,
    ): { success: boolean; className: string; diagnostics: CSharpDiagnostic[] } => {
      const result = csharpRuntime.hotReloadScript(filename, content);
      if (result.success) {
        fetch('/api/script', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename, content }),
        })
          .then((res) => res.json())
          .then((data) => {
            if (data?.ok) {
              setScripts((prev) => {
                const exists = prev.some((s) => s.filename === data.filename);
                if (exists) {
                  return prev.map((s) =>
                    s.filename === data.filename ? { ...s, content } : s,
                  );
                }
                return [
                  ...prev,
                  {
                    filename: data.filename,
                    className: data.className,
                    assetPath: data.assetPath,
                    content,
                  },
                ];
              });
              refreshProject();
              appendLog(
                'INFO',
                'C# Compiler',
                `Compiled & hot-reloaded ${data.filename} (gen ${csharpRuntime.getRuntimeSummary().hotReloadGeneration})`,
              );
            }
          })
          .catch(() => {});
      } else {
        appendLog(
          'ERROR',
          'C# Compiler',
          `Compilation failed in ${filename}: ${result.diagnostics[0]?.message ?? 'Syntax error'}`,
        );
      }
      return result;
    },
    [csharpRuntime, appendLog, refreshProject],
  );

  const handleAttachScriptToSelected = useCallback(
    (className: string, assetPath?: string) => {
      if (isReadOnly || !selectedId) return;
      applySceneMutation((prev) => ({
        ...prev,
        entities: prev.entities.map((e) =>
          e.id === selectedId
            ? {
                ...e,
                script: {
                  enabled: true,
                  className,
                  scriptAssetPath: assetPath ?? `Assets/Scripts/${className}.cs`,
                  speed: e.script?.speed ?? 45,
                  amplitude: e.script?.amplitude ?? 0.5,
                  phaseOffset: e.script?.phaseOffset ?? 0,
                  serializedValues: e.script?.serializedValues,
                },
              }
            : e,
        ),
      }));
      appendLog('INFO', 'C#', `Attached ${className} to selected entity`);
    },
    [isReadOnly, selectedId, applySceneMutation, appendLog],
  );

  const handleCreateCSharpScript = useCallback(
    async (payload: {
      filename: string;
      content: string;
      attachToEntityId?: string;
    }): Promise<boolean> => {
      if (isReadOnly) return false;
      const compiled = csharpRuntime.compileScriptSource(payload.filename, payload.content);
      try {
        const res = await fetch('/api/script', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: payload.filename, content: payload.content }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          appendLog('ERROR', 'C# Compiler', data?.error || `Failed to create ${payload.filename}`);
          return false;
        }
        setScripts((prev) => {
          const nextEntry: ScriptAssetFile = {
            filename: data.filename,
            className: data.className,
            assetPath: data.assetPath,
            content: payload.content,
          };
          return prev.some((s) => s.filename === data.filename)
            ? prev.map((s) => (s.filename === data.filename ? nextEntry : s))
            : [...prev, nextEntry];
        });
        setSelectedScriptName(data.filename);
        if (payload.attachToEntityId) {
          applySceneMutation((prev) => ({
            ...prev,
            entities: prev.entities.map((e) =>
              e.id === payload.attachToEntityId
                ? {
                    ...e,
                    script: {
                      enabled: true,
                      className: data.className,
                      scriptAssetPath: data.assetPath,
                      speed: e.script?.speed ?? 45,
                      amplitude: e.script?.amplitude ?? 0.5,
                      phaseOffset: e.script?.phaseOffset ?? 0,
                    },
                  }
                : e,
            ),
          }));
        }
        refreshProject();
        appendLog(
          compiled.success ? 'INFO' : 'WARN',
          'C#',
          `Created ${data.filename} (${data.className})`,
          data.filename,
          1,
        );
        return true;
      } catch {
        appendLog('ERROR', 'C#', `Network error creating ${payload.filename}`);
        return false;
      }
    },
    [isReadOnly, csharpRuntime, applySceneMutation, refreshProject, appendLog],
  );

  const handleRenameCSharpScript = useCallback(
    async (oldFilename: string, newFilename: string): Promise<boolean> => {
      if (isReadOnly) return false;
      try {
        const res = await fetch('/api/script/rename', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ oldFilename, newFilename, updateClassName: true }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          appendLog('ERROR', 'C#', data?.error || `Failed to rename ${oldFilename}`);
          return false;
        }
        csharpRuntime.unregisterClass(data.oldClassName || oldFilename);
        csharpRuntime.compileScriptSource(data.newFilename, data.content);
        setScripts((prev) =>
          prev.map((s) =>
            s.filename === oldFilename
              ? {
                  filename: data.newFilename,
                  className: data.newClassName,
                  assetPath: data.newAssetPath,
                  content: data.content,
                }
              : s,
          ),
        );
        if (selectedScriptName === oldFilename) {
          setSelectedScriptName(data.newFilename);
        }
        applySceneMutation((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.script && e.script.className === data.oldClassName
              ? {
                  ...e,
                  script: {
                    ...e.script,
                    className: data.newClassName,
                    scriptAssetPath: data.newAssetPath,
                  },
                }
              : e,
          ),
        }));
        refreshProject();
        appendLog('INFO', 'C#', `Renamed ${oldFilename} -> ${data.newFilename}`);
        return true;
      } catch {
        appendLog('ERROR', 'C#', `Failed to rename ${oldFilename}`);
        return false;
      }
    },
    [isReadOnly, csharpRuntime, selectedScriptName, applySceneMutation, refreshProject, appendLog],
  );

  const handleDeleteCSharpScript = useCallback(
    async (filename: string): Promise<boolean> => {
      if (isReadOnly) return false;
      try {
        const target = scripts.find((s) => s.filename === filename);
        const res = await fetch(`/api/script?filename=${encodeURIComponent(filename)}`, {
          method: 'DELETE',
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          appendLog('ERROR', 'C#', data?.error || `Failed to delete ${filename}`);
          return false;
        }
        const clsName = target?.className || filename.split('/').pop()?.replace(/\.cs$/i, '') || filename;
        csharpRuntime.unregisterClass(clsName);
        setScripts((prev) => prev.filter((s) => s.filename !== filename));
        applySceneMutation((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.script?.className === clsName ? { ...e, script: undefined } : e,
          ),
        }));
        refreshProject();
        appendLog('INFO', 'C#', `Deleted ${filename} and detached ${clsName}`);
        return true;
      } catch {
        appendLog('ERROR', 'C#', `Failed to delete ${filename}`);
        return false;
      }
    },
    [isReadOnly, scripts, csharpRuntime, applySceneMutation, refreshProject, appendLog],
  );

  const handleTogglePlayStop = () => {
    if (playState === 'edit') {
      csharpRuntime.startDebugSession();
      setPlayState('play');
      appendLog(
        'INFO',
        'Runtime',
        'Entered Play Mode (isolated scene + C# VM + 3D Physics + Day/Night runtime)',
      );
    } else {
      csharpRuntime.stopDebug();
      setDebugSnapshot(null);
      setPlayState('edit');
      setRuntimeEnvHud(null);
      appendLog('INFO', 'Runtime', 'Stopped Play Mode and restored Editor scene');
    }
  };

  const handleDebugContinue = () => {
    csharpRuntime.continueDebug();
    setDebugSnapshot(null);
    setPlayState('play');
  };

  const handleDebugStepOver = () => {
    csharpRuntime.stepOverDebug();
    setPlayState('paused');
    setStepSignal((n) => n + 1);
  };

  const handleDebugStepInto = () => {
    csharpRuntime.stepIntoDebug();
    setPlayState('paused');
    setStepSignal((n) => n + 1);
  };

  const handleDebugStop = () => {
    csharpRuntime.stopDebug();
    setDebugSnapshot(null);
    setPlayState('edit');
    setRuntimeEnvHud(null);
  };

  const handleTogglePauseResume = () => {
    if (playState === 'play') {
      setPlayState('paused');
      appendLog('INFO', 'Runtime', 'Paused Play Mode');
    } else if (playState === 'paused') {
      csharpRuntime.continueDebug();
      setDebugSnapshot(null);
      setPlayState('play');
      appendLog('INFO', 'Runtime', 'Resumed Play Mode');
    }
  };

  const handleStepFrame = () => {
    if (playState === 'paused') {
      setStepSignal((n) => n + 1);
    }
  };

  const handleRewindFrame = () => {
    if (playState === 'paused') {
      setRewindSignal((n) => n + 1);
    }
  };

  const handleSpawnAsset = (assetPath: string) => {
    if (isReadOnly) return;
    const lower = assetPath.toLowerCase();
    const baseName = assetPath.split('/').pop()?.replace(/\.[^.]+$/, '') || 'Asset';

    if (lower.endsWith('.cs')) {
      const cleanName = assetPath.replace(/^Assets\//i, '').replace(/^Scripts\//i, '');
      setSelectedScriptName(cleanName);
      setBottomTab('csharp');
      setWorkspaceSettings((prev) => ({
        ...prev,
        focusViewport: false,
        showBottomDock: true,
        bottomHeight: Math.max(prev.bottomHeight, 330),
      }));
      appendLog('INFO', 'Assets', `Opened C# script ${cleanName} in C# IDE`, cleanName, 1);
      return;
    }

    if (lower.endsWith('.blend')) {
      appendLog(
        'WARN',
        'Assets',
        `${assetPath} requires Blender CLI conversion to .glb to preview 3D geometry in WebGL.`,
      );
      return;
    }

    const normalizedAssetPath = assetPath.startsWith('Assets/') ? assetPath : `Assets/${assetPath}`;

    if (/\.(glb|gltf|fbx|obj|dae|stl|ply)$/i.test(lower)) {
      const { scene, createdId } = createEntityInScene(sceneDoc, {
        name: baseName,
        preset: 'Cube',
      });
      const nextScene: SceneDocument = {
        ...scene,
        entities: scene.entities.map((e) =>
          e.id === createdId && e.meshRenderer
            ? {
                ...e,
                transform: { ...e.transform, position: [0, 0.5, 0] },
                meshRenderer: {
                  ...e.meshRenderer,
                  meshType: 'ImportedMesh',
                  meshAssetPath: normalizedAssetPath,
                  albedoColor: [1, 1, 1, 1],
                },
              }
            : e,
        ),
      };
      undoHistory.pushSnapshot(sceneDoc);
      editorStore.setScene(nextScene, {
        dirtyFlags: ['HierarchyDirty'],
        dirtyEntityId: createdId ?? '*',
      });
      setHistoryVersion((v) => v + 1);
      if (createdId) handleSelectEntity(createdId, false);
      appendLog('INFO', 'Assets', `Spawned 3D model ${assetPath} into scene`);
      return;
    }

    if (/\.(mp4|webm|mov)$/i.test(lower)) {
      const { scene, createdId } = createEntityInScene(sceneDoc, {
        name: `${baseName}_Screen`,
        preset: 'Plane',
      });
      const nextScene: SceneDocument = {
        ...scene,
        entities: scene.entities.map((e) =>
          e.id === createdId
            ? {
                ...e,
                transform: { position: [0, 1.8, -3], rotation: [90, 0, 0], scale: [3.2, 1, 1.8] },
                meshRenderer: e.meshRenderer
                  ? {
                      ...e.meshRenderer,
                      albedoColor: [1, 1, 1, 1],
                      videoTexturePath: normalizedAssetPath,
                      doubleSided: true,
                    }
                  : undefined,
                videoPlayer: {
                  enabled: true,
                  videoPath: normalizedAssetPath,
                  playOnAwake: true,
                  loop: true,
                  muted: false,
                  volume: 0.8,
                  playbackSpeed: 1.0,
                },
              }
            : e,
        ),
      };
      undoHistory.pushSnapshot(sceneDoc);
      editorStore.setScene(nextScene, {
        dirtyFlags: ['HierarchyDirty'],
        dirtyEntityId: createdId ?? '*',
      });
      setHistoryVersion((v) => v + 1);
      if (createdId) handleSelectEntity(createdId, false);
      appendLog('INFO', 'Assets', `Spawned VideoPlayer screen for ${assetPath}`);
      return;
    }

    if (/\.(wav|mp3|ogg|flac)$/i.test(lower)) {
      const { scene, createdId } = createEntityInScene(sceneDoc, {
        name: `${baseName}_Audio`,
        preset: 'Empty',
      });
      const nextScene: SceneDocument = {
        ...scene,
        entities: scene.entities.map((e) =>
          e.id === createdId
            ? {
                ...e,
                audioSource: {
                  enabled: true,
                  clipPath: normalizedAssetPath,
                  volume: 0.8,
                  pitch: 1.0,
                  loop: true,
                  playOnAwake: true,
                  spatial3D: true,
                  minDistance: 2.0,
                  maxDistance: 35.0,
                },
              }
            : e,
        ),
      };
      undoHistory.pushSnapshot(sceneDoc);
      editorStore.setScene(nextScene, {
        dirtyFlags: ['HierarchyDirty'],
        dirtyEntityId: createdId ?? '*',
      });
      setHistoryVersion((v) => v + 1);
      if (createdId) handleSelectEntity(createdId, false);
      appendLog('INFO', 'Assets', `Spawned AudioSource for ${assetPath}`);
      return;
    }

    if (lower.endsWith('.orvexmat')) {
      const matUrl = `/project-assets/${normalizedAssetPath.replace(/^Assets\//i, '').split('/').map(encodeURIComponent).join('/')}`;
      fetch(matUrl)
        .then((r) => (r.ok ? r.text() : null))
        .then((txt) => {
          const parsed = txt ? parseOrvexMaterialJson(txt) : null;
          const selected = sceneDoc.entities.find((e) => e.id === selectedId);
          if (selected?.meshRenderer) {
            handleUpdateEntity({
              ...selected,
              meshRenderer: {
                ...selected.meshRenderer,
                materialAssetPath: normalizedAssetPath,
                ...(parsed?.albedoColor ? { albedoColor: parsed.albedoColor } : {}),
                ...(typeof parsed?.metallic === 'number' ? { metallic: parsed.metallic } : {}),
                ...(typeof parsed?.roughness === 'number' ? { roughness: parsed.roughness } : {}),
                ...(parsed?.albedoTexturePath ? { albedoTexturePath: parsed.albedoTexturePath } : {}),
                ...(parsed?.normalMapPath ? { normalMapPath: parsed.normalMapPath } : {}),
                ...(parsed?.roughnessMapPath ? { roughnessMapPath: parsed.roughnessMapPath } : {}),
                ...(parsed?.metallicMapPath ? { metallicMapPath: parsed.metallicMapPath } : {}),
                ...(parsed?.aoMapPath ? { aoMapPath: parsed.aoMapPath } : {}),
                ...(parsed?.emissiveMapPath ? { emissiveMapPath: parsed.emissiveMapPath } : {}),
              },
            });
            appendLog('INFO', 'Assets', `Applied PBR material ${assetPath} to ${selected.name}`);
          } else {
            const { scene, createdId } = createEntityInScene(sceneDoc, {
              name: `${baseName}_Preview`,
              preset: 'Sphere',
            });
            const nextScene: SceneDocument = {
              ...scene,
              entities: scene.entities.map((e) =>
                e.id === createdId && e.meshRenderer
                  ? {
                      ...e,
                      transform: { ...e.transform, position: [0, 1.0, 0] },
                      meshRenderer: {
                        ...e.meshRenderer,
                        materialAssetPath: normalizedAssetPath,
                        ...(parsed?.albedoColor ? { albedoColor: parsed.albedoColor } : {}),
                        ...(typeof parsed?.metallic === 'number' ? { metallic: parsed.metallic } : {}),
                        ...(typeof parsed?.roughness === 'number' ? { roughness: parsed.roughness } : {}),
                        ...(parsed?.albedoTexturePath ? { albedoTexturePath: parsed.albedoTexturePath } : {}),
                        ...(parsed?.normalMapPath ? { normalMapPath: parsed.normalMapPath } : {}),
                        ...(parsed?.roughnessMapPath ? { roughnessMapPath: parsed.roughnessMapPath } : {}),
                        ...(parsed?.metallicMapPath ? { metallicMapPath: parsed.metallicMapPath } : {}),
                        ...(parsed?.aoMapPath ? { aoMapPath: parsed.aoMapPath } : {}),
                        ...(parsed?.emissiveMapPath ? { emissiveMapPath: parsed.emissiveMapPath } : {}),
                      },
                    }
                  : e,
              ),
            };
            undoHistory.pushSnapshot(sceneDoc);
            editorStore.setScene(nextScene, { dirtyFlags: ['HierarchyDirty'], dirtyEntityId: createdId ?? '*' });
            setHistoryVersion((v) => v + 1);
            if (createdId) handleSelectEntity(createdId, false);
            appendLog('INFO', 'Assets', `Spawned material preview sphere for ${assetPath}`);
          }
        })
        .catch(() => {});
      return;
    }

    if (/\.(hdr|exr)$/i.test(lower)) {
      const selected = sceneDoc.entities.find((e) => e.id === selectedId);
      if (!selected?.meshRenderer) {
        editorStore.setScene(
          (prev) => ({
            ...prev,
            environment: clampEnvironmentSettings({
              ...prev.environment,
              environmentHdriPath: normalizedAssetPath,
            }),
          }),
          { dirtyFlags: ['EnvironmentDirty'], dirtyEntityId: '__env__' },
        );
        appendLog('INFO', 'Assets', `Bound HDRI skybox ${normalizedAssetPath} to Scene Environment`);
        return;
      }
    }

    if (/\.(png|jpg|jpeg|webp|tga|ktx2|hdr|exr)$/i.test(lower)) {
      const selected = sceneDoc.entities.find((e) => e.id === selectedId);
      if (selected?.meshRenderer) {
        const channel = detectPbrTextureChannel(normalizedAssetPath);
        const autoMat = generatePbrMaterialFromAssetSet(normalizedAssetPath, assetsList);
        const mrPatch =
          channel === 'normal'
            ? { normalMapPath: normalizedAssetPath }
            : channel === 'roughness'
            ? { roughnessMapPath: normalizedAssetPath, roughness: 1.0 }
            : channel === 'metallic'
            ? { metallicMapPath: normalizedAssetPath, metallic: 1.0 }
            : channel === 'ao'
            ? { aoMapPath: normalizedAssetPath }
            : channel === 'emissive'
            ? { emissiveMapPath: normalizedAssetPath, emissiveStrength: 1.2 }
            : {
                albedoTexturePath: normalizedAssetPath,
                albedoColor: [1, 1, 1, 1] as [number, number, number, number],
                ...(autoMat.material.normalMapPath && !selected.meshRenderer.normalMapPath
                  ? { normalMapPath: autoMat.material.normalMapPath }
                  : {}),
                ...(autoMat.material.roughnessMapPath && !selected.meshRenderer.roughnessMapPath
                  ? { roughnessMapPath: autoMat.material.roughnessMapPath, roughness: 1.0 }
                  : {}),
                ...(autoMat.material.metallicMapPath && !selected.meshRenderer.metallicMapPath
                  ? { metallicMapPath: autoMat.material.metallicMapPath, metallic: 1.0 }
                  : {}),
                ...(autoMat.material.aoMapPath && !selected.meshRenderer.aoMapPath
                  ? { aoMapPath: autoMat.material.aoMapPath }
                  : {}),
              };
        handleUpdateEntity({
          ...selected,
          meshRenderer: {
            ...selected.meshRenderer,
            ...mrPatch,
          },
        });
        appendLog(
          'INFO',
          'Assets',
          `Assigned PBR texture ${assetPath}${autoMat.matchedChannels.length > 1 ? ` (+${autoMat.matchedChannels.length - 1} paired maps)` : ''} to ${selected.name}`,
        );
        return;
      }
    }

    const { scene, createdId } = createEntityInScene(sceneDoc, {
      name: baseName,
      preset: 'Cube',
    });
    const nextScene: SceneDocument = {
      ...scene,
      entities: scene.entities.map((e) =>
        e.id === createdId && e.meshRenderer
          ? {
              ...e,
              transform: { ...e.transform, position: [1.8, 0.75, 0.5] },
              meshRenderer: {
                ...e.meshRenderer,
                materialAssetPath: normalizedAssetPath,
                albedoColor: [0.92, 0.44, 0.18, 1.0],
                metallic: 0.25,
                roughness: 0.3,
              },
            }
          : e,
      ),
    };
    undoHistory.pushSnapshot(sceneDoc);
    editorStore.setScene(nextScene, {
      dirtyFlags: ['HierarchyDirty'],
      dirtyEntityId: createdId ?? '*',
    });
    setHistoryVersion((v) => v + 1);
    if (createdId) handleSelectEntity(createdId, false);
    appendLog('INFO', 'Assets', `Spawned asset ${assetPath} into scene`);
  };

  const handleOpenExportModal = () => {
    setExportModalOpen(true);
  };

  const handleUpdateProjectName = (name: string) => {
    fetch('/api/project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, startScene: projectConfig.startScene }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data?.ok) {
          setProjectConfig(data.config);
          appendLog('INFO', 'Project', `Saved project config '${name}'`);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (appScreen !== 'editor') {
      liveSyncRef.current?.dispose();
      liveSyncRef.current = null;
      setLiveSyncConnected(false);
      setRemotePeers([]);
      setLiveSyncLocks({});
      return;
    }
    const client = new OrvexLiveSyncClient({
      onStatus: (status: LiveSyncStatus) => {
        setLiveSyncConnected(status === 'connected');
        if (liveSyncRef.current) {
          setLocalClientId(liveSyncRef.current.getClientId());
        }
      },
      onPeersChange: (peers) => {
        setRemotePeers(peers);
      },
      onLocksChange: (locks) => {
        setLiveSyncLocks(locks);
      },
      onSyncNotice: (notice) => {
        appendLog('WARN', 'LiveSync', notice.message);
      },
      onRemoteScene: (remoteScene) => {
        if (!remoteScene || !Array.isArray(remoteScene.entities)) return;
        const normalized: SceneDocument = {
          ...remoteScene,
          environment: clampEnvironmentSettings({
            ...remoteScene.environment,
            renderMode: activeRenderMode,
          }),
          entities: remoteScene.entities.map(sanitizeEntityData),
        };
        lastRemoteSceneRef.current = normalized;
        editorStore.setScene(normalized, {
          dirtyFlags: ['SceneReset'],
          dirtyEntityId: '*',
          markDirty: false,
          sourceId: 'livesync',
        });
      },
      onRemoteEntityPatch: (entityId, patch) => {
        const nextDoc = editorStore.setScene(
          (prev) => {
            const next: SceneDocument = {
              ...prev,
              entities: prev.entities.map((e) =>
                e.id === entityId ? sanitizeEntityData({ ...e, ...patch }) : e,
              ),
            };
            return next;
          },
          {
            dirtyEntityId: entityId,
            markDirty: false,
            sourceId: 'livesync',
          },
        );
        lastRemoteSceneRef.current = nextDoc;
      },
      onRemotePlayState: (nextPlay) => {
        lastRemotePlayStateRef.current = nextPlay;
        setPlayState(nextPlay);
      },
      onAssetChanged: (ev) => {
        setHotReloadSignal({ path: ev.assetPath, timestamp: ev.timestamp });
        appendLog('INFO', 'Assets', `Hot reload (${ev.eventKind}): ${ev.assetPath}`);
        fetch('/api/assets/list')
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (Array.isArray(data?.assets)) {
              setAssetsList(data.assets);
              setAssetFiles(data.assets.map((a: AssetEntry) => a.path));
            }
          })
          .catch(() => {
            // ignore transient refresh failure
          });
      },
    });
    liveSyncRef.current = client;
    setLocalClientId(client.getClientId());
    setLocalDisplayName(client.getDisplayName());
    client.setProjectScope(activeProjectRoot ?? 'default', projectConfig.name);
    client.connect();
    return () => {
      client.dispose();
      if (liveSyncRef.current === client) {
        liveSyncRef.current = null;
      }
      setLiveSyncConnected(false);
      setRemotePeers([]);
      setLiveSyncLocks({});
    };
  }, [appScreen]);

  const handleLeaveNetRoom = useCallback(() => {
    netClientRef.current?.disconnect();
    netClientRef.current = null;
    setNetConnected(false);
    setNetPeerCount(0);
  }, []);

  const handleJoinNetRoom = useCallback(
    (roomId: string) => {
      const cleanRoom = roomId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'arena-1';
      netClientRef.current?.disconnect();
      const client = new OrvexNetcodeClient({
        roomId: cleanRoom,
        displayName: localDisplayName || 'Developer',
        onTelemetry: (t) => {
          setNetConnected(t.transportMode !== 'offline');
          setNetPeerCount(t.peers.length);
        },
        onRpcReceived: (pkt) => {
          appendLog('INFO', 'Netcode', `RPC ${pkt.kind}.${pkt.methodName} from ${pkt.senderPeerId || 'server'}`);
        },
      });
      netClientRef.current = client;
      setNetRoomId(cleanRoom);
      client.connect();
      appendLog('INFO', 'Netcode', `Connecting to multiplayer room '${cleanRoom}' via /ws/netcode`);
    },
    [localDisplayName, appendLog],
  );

  useEffect(() => {
    return () => {
      netClientRef.current?.disconnect();
      netClientRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (appScreen !== 'editor') return;
    if (lastRemoteSceneRef.current === sceneDoc) {
      lastRemoteSceneRef.current = null;
      return;
    }
    liveSyncRef.current?.broadcastScene(sceneDoc, activeSceneFilename, projectConfig.name);
  }, [appScreen, sceneDoc, activeSceneFilename, projectConfig.name]);

  useEffect(() => {
    if (appScreen !== 'editor') return;
    liveSyncRef.current?.setProjectScope(activeProjectRoot ?? 'default', projectConfig.name);
  }, [appScreen, activeProjectRoot, projectConfig.name]);

  useEffect(() => {
    try {
      localStorage.setItem('orvex.favoriteAssets.v1', JSON.stringify(favoriteAssets));
    } catch {
      // ignore storage quota errors
    }
  }, [favoriteAssets]);

  useEffect(() => {
    if (appScreen !== 'editor') return;
    if (lastRemotePlayStateRef.current === playState) {
      lastRemotePlayStateRef.current = null;
      return;
    }
    liveSyncRef.current?.broadcastPlayState(playState);
  }, [appScreen, playState]);

  useEffect(() => {
    if (appScreen !== 'editor') return;
    liveSyncRef.current?.sendPresence({
      sceneName: activeSceneFilename,
      selectedEntityId: selectedId,
    });
  }, [appScreen, activeSceneFilename, selectedId]);

  useEffect(() => {
    document.documentElement.style.setProperty('--orvex-accent', workspaceSettings.accentColor);
  }, [workspaceSettings.accentColor]);

  useEffect(() => {
    editorStore.setScene(
      (prev) => {
        if (prev.environment?.renderMode === activeRenderMode) return prev;
        return {
          ...prev,
          environment: clampEnvironmentSettings({
            ...prev.environment,
            renderMode: activeRenderMode,
          }),
        };
      },
      { markDirty: false, dirtyFlags: ['EnvironmentDirty'], dirtyEntityId: '__env__' },
    );
  }, [activeRenderMode]);

  const handleSaveSceneRef = useRef(handleSaveScene);
  handleSaveSceneRef.current = handleSaveScene;
  const sceneDocRef = useRef(sceneDoc);
  sceneDocRef.current = sceneDoc;

  useEffect(() => {
    if (appScreen !== 'editor' || playState !== 'edit' || !isDirty) return;
    const projectKey = activeProjectRoot ?? 'default';
    markDirtyRecoverySession(projectKey, activeSceneFilename);
    const saveTimer = window.setTimeout(() => {
      saveRecoverySnapshot(projectKey, activeSceneFilename, sceneDocRef.current);
    }, 1500);
    return () => window.clearTimeout(saveTimer);
  }, [appScreen, playState, isDirty, activeProjectRoot, activeSceneFilename, sceneDoc]);

  useEffect(() => {
    if (appScreen !== 'editor' || playState !== 'edit' || !isDirty) return;
    const projectKey = activeProjectRoot ?? 'default';
    const onBeforeUnload = () => {
      markDirtyRecoverySession(projectKey, activeSceneFilename);
      saveRecoverySnapshot(projectKey, activeSceneFilename, editorStore.getScene());
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    const intervalSec = workspaceSettings.autoSaveIntervalSec ?? 15;
    const timer =
      intervalSec > 0
        ? window.setInterval(() => {
            saveRecoverySnapshot(projectKey, activeSceneFilename, editorStore.getScene());
            handleSaveSceneRef.current();
          }, intervalSec * 1000)
        : null;
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [appScreen, playState, isDirty, workspaceSettings.autoSaveIntervalSec, activeProjectRoot, activeSceneFilename]);

  useEffect(() => {
    return () => {
      dragResizeCleanupRef.current?.();
      dragResizeCleanupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const validIds = new Set(sceneDoc.entities.map((e) => e.id));
    const nextSelectedId = selectedId !== null && !validIds.has(selectedId) ? null : selectedId;
    const filteredIds = selectedIds.filter((id) => validIds.has(id));
    if (nextSelectedId !== selectedId || filteredIds.length !== selectedIds.length) {
      editorStore.setSelection(nextSelectedId, filteredIds);
    }
  }, [selectedId, selectedIds, sceneDoc.entities]);

  const handleUpdateWorkspaceSettings = useCallback((patch: Partial<WorkspaceSettings>) => {
    setWorkspaceSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSelectLayoutPreset = useCallback((preset: WorkspaceLayoutPreset) => {
    if (preset === 'Default') {
      setWorkspaceSettings((prev) => ({
        ...prev,
        layoutPreset: 'Default',
        showHierarchy: true,
        showInspector: true,
        showBottomDock: true,
        focusViewport: false,
        leftWidth: 240,
        rightWidth: 320,
        bottomHeight: 168,
      }));
    } else if (preset === 'Lighting') {
      setWorkspaceSettings((prev) => ({
        ...prev,
        layoutPreset: 'Lighting',
        showHierarchy: true,
        showInspector: true,
        showBottomDock: true,
        focusViewport: false,
        leftWidth: 224,
        rightWidth: 360,
        bottomHeight: 168,
        showLightRanges: true,
        showProbeGrid: true,
      }));
      setInspectorTab('environment');
    } else if (preset === 'Animation') {
      setWorkspaceSettings((prev) => ({
        ...prev,
        layoutPreset: 'Animation',
        showHierarchy: true,
        showInspector: true,
        showBottomDock: true,
        focusViewport: false,
        leftWidth: 220,
        rightWidth: 320,
        bottomHeight: 228,
      }));
      setBottomTab('timeline');
    } else if (preset === 'Scripting') {
      setWorkspaceSettings((prev) => ({
        ...prev,
        layoutPreset: 'Scripting',
        showHierarchy: true,
        showInspector: true,
        showBottomDock: true,
        focusViewport: false,
        leftWidth: 220,
        rightWidth: 340,
        bottomHeight: 340,
      }));
      setInspectorTab('script');
      setBottomTab('csharp');
    } else {
      setWorkspaceSettings((prev) => ({
        ...prev,
        layoutPreset: 'SceneEditing',
        showHierarchy: true,
        showInspector: true,
        showBottomDock: true,
        focusViewport: false,
        leftWidth: 280,
        rightWidth: 300,
        bottomHeight: 176,
      }));
    }
  }, []);

  const handleToggleOverlayFlag = useCallback((key: keyof OverlayVisibilityFlags) => {
    setWorkspaceSettings((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }, []);

  const handleChangeBottomTab = useCallback((tab: BottomDockTab) => {
    setBottomTab(tab);
    setBottomDockCollapsed(false);
    if (
      tab === 'hub' ||
      tab === 'csharp' ||
      tab === 'systems' ||
      tab === 'studio50' ||
      tab === 'nextgen30' ||
      tab === 'nextwave50' ||
      tab === 'shader' ||
      tab === 'profiler' ||
      tab === 'history' ||
      tab === 'gpu' ||
      tab === 'timeline' ||
      tab === 'visualScript' ||
      tab === 'workbench' ||
      tab === 'health' ||
      tab === 'pipeline'
    ) {
      setWorkspaceSettings((prev) => ({
        ...prev,
        focusViewport: false,
        showBottomDock: true,
        bottomHeight: Math.max(
          prev.bottomHeight,
          tab === 'csharp' ? 330 : tab === 'hub' ? 320 : tab === 'studio50' || tab === 'nextgen30' || tab === 'nextwave50' ? 290 : 270,
        ),
      }));
    } else {
      setWorkspaceSettings((prev) => ({
        ...prev,
        focusViewport: false,
        showBottomDock: true,
      }));
    }
  }, []);

  const handleSelectSystemMode = useCallback((mode: SystemWorkspaceMode) => {
    setWorkspaceSettings((prev) => ({
      ...prev,
      systemMode: mode,
      focusViewport: false,
      showHierarchy: true,
      showInspector: true,
      showBottomDock: true,
      ...(mode === 'PhysicsAudio'
        ? { showHitboxes: true, showAudioZones: true }
        : {}),
      bottomHeight:
        mode === 'CSharp'
          ? Math.max(prev.bottomHeight, 330)
          : mode === 'Scene'
            ? prev.bottomHeight
            : Math.max(prev.bottomHeight, 260),
    }));
    if (mode === 'Assets') {
      setSystemsSubTab('assets');
      setBottomTab('systems');
      setBottomDockCollapsed(false);
    } else if (mode === 'PhysicsAudio') {
      setSystemsSubTab('physicsAudio');
      setBottomTab('systems');
      setBottomDockCollapsed(false);
    } else if (mode === 'CSharp') {
      setBottomTab('csharp');
      setBottomDockCollapsed(false);
      setInspectorTab('script');
    } else if (mode === 'BuildIO') {
      setSystemsSubTab('runtimeExport');
      setBottomTab('systems');
      setBottomDockCollapsed(false);
    } else {
      setInspectorTab('entity');
    }
  }, []);

  const handleRestoreRecoveryScene = useCallback(
    (snapshot: SceneRecoverySnapshot) => {
      if (isReadOnly) return;
      undoHistory.pushSnapshot(editorStore.getScene());
      editorStore.setScene(snapshot.scene, {
        dirtyFlags: ['SceneReset'],
        dirtyEntityId: '*',
      });
      setActiveSceneFilename(snapshot.sceneFilename);
      setHistoryVersion((v) => v + 1);
      appendLog(
        'INFO',
        'Recovery',
        `Restored recovery snapshot '${snapshot.sceneFilename}' (${snapshot.scene.entities.length} entities).`,
      );
    },
    [isReadOnly, undoHistory, appendLog, setActiveSceneFilename],
  );

  const handleTriggerCameraCommand = useCallback(
    (cmd: { type: 'view' | 'frameAll'; view?: CardinalCameraView }) => {
      setCameraCommand({ ...cmd, token: Date.now() + Math.random() });
    },
    [],
  );

  const captureTerrainSlice = useCallback((entityId: string): TerrainSnapshotSlice => {
    const mr = editorStore.getEntity(entityId)?.meshRenderer;
    return {
      heightmapData: mr?.heightmapData ? mr.heightmapData.slice() : undefined,
      splatmapWeights: mr?.splatmapWeights ? mr.splatmapWeights.slice() : undefined,
      terrainHoles: mr?.terrainHoles ? mr.terrainHoles.slice() : undefined,
      foliageInstances: mr?.foliageInstances ? structuredClone(mr.foliageInstances) : undefined,
    };
  }, []);

  const handleTerrainHeightmapChange = useCallback(
    (entityId: string, heightmap: number[], commitUndo?: boolean) => {
      if (isReadOnly) return;
      if (!commitUndo) {
        if (!terrainStrokePreSliceRef.current || terrainStrokePreSliceRef.current.entityId !== entityId) {
          terrainStrokePreSliceRef.current = { entityId, slice: captureTerrainSlice(entityId) };
        }
        editorStore.updateEntity(
          entityId,
          (e) =>
            e.meshRenderer
              ? {
                  ...e,
                  meshRenderer: {
                    ...e.meshRenderer,
                    heightmapData: heightmap,
                    heightmapWidth: TERRAIN_SEG_X + 1,
                    heightmapDepth: TERRAIN_SEG_Z + 1,
                  },
                }
              : e,
          ['TerrainDirty'],
          'meshRenderer',
        );
      } else {
        const beforeSlice =
          terrainStrokePreSliceRef.current?.entityId === entityId
            ? terrainStrokePreSliceRef.current.slice
            : captureTerrainSlice(entityId);
        terrainStrokePreSliceRef.current = null;
        if (beforeSlice?.heightmapData) {
          deltaCommandMgrRef.current.recordApplied(
            createTerrainHeightDeltaCommand(entityId, beforeSlice.heightmapData, heightmap, 'Terrain Sculpt Delta'),
          );
        }
        commitTerrainEditAction(
          entityId,
          beforeSlice,
          { heightmapData: heightmap },
          'Terrain Sculpt',
          `terrain:height:${entityId}`,
          undoHistory,
        );
        setHistoryVersion((v) => v + 1);
      }
    },
    [isReadOnly, captureTerrainSlice, undoHistory],
  );

  const handleTerrainSplatChange = useCallback(
    (entityId: string, splat: number[], commitUndo?: boolean) => {
      if (isReadOnly) return;
      if (!commitUndo) {
        if (!terrainStrokePreSliceRef.current || terrainStrokePreSliceRef.current.entityId !== entityId) {
          terrainStrokePreSliceRef.current = { entityId, slice: captureTerrainSlice(entityId) };
        }
        editorStore.updateEntity(
          entityId,
          (e) =>
            e.meshRenderer
              ? { ...e, meshRenderer: { ...e.meshRenderer, splatmapWeights: splat } }
              : e,
          ['TerrainDirty'],
          'meshRenderer',
        );
      } else {
        const beforeSlice =
          terrainStrokePreSliceRef.current?.entityId === entityId
            ? terrainStrokePreSliceRef.current.slice
            : captureTerrainSlice(entityId);
        terrainStrokePreSliceRef.current = null;
        commitTerrainEditAction(
          entityId,
          beforeSlice,
          { splatmapWeights: splat },
          'Terrain Splat Paint',
          `terrain:splat:${entityId}`,
          undoHistory,
        );
        setHistoryVersion((v) => v + 1);
      }
    },
    [isReadOnly, captureTerrainSlice, undoHistory],
  );

  const handleTerrainExtraSplatChange = useCallback(
    (entityId: string, splatExtra: number[], commitUndo?: boolean) => {
      if (isReadOnly) return;
      if (!commitUndo) {
        if (!terrainStrokePreSliceRef.current || terrainStrokePreSliceRef.current.entityId !== entityId) {
          terrainStrokePreSliceRef.current = { entityId, slice: captureTerrainSlice(entityId) };
        }
        editorStore.updateEntity(
          entityId,
          (e) =>
            e.meshRenderer
              ? { ...e, meshRenderer: { ...e.meshRenderer, splatmapWeightsExtra: splatExtra } }
              : e,
          ['TerrainDirty'],
          'meshRenderer',
        );
      } else {
        const preEnt = editorStore.getEntity(entityId);
        const beforeExtra = preEnt?.meshRenderer?.splatmapWeightsExtra?.slice();
        terrainStrokePreSliceRef.current = null;
        commitEntityPatchAction(
          entityId,
          {
            meshRenderer: preEnt?.meshRenderer
              ? { ...preEnt.meshRenderer, splatmapWeightsExtra: splatExtra }
              : undefined,
          },
          {
            label: 'Terrain Extra Splat',
            dirtyFlags: ['TerrainDirty'],
            componentKey: 'meshRenderer',
            history: undoHistory,
          },
        );
        void beforeExtra;
        setHistoryVersion((v) => v + 1);
      }
    },
    [isReadOnly, captureTerrainSlice, undoHistory],
  );

  const handleTerrainHolesChange = useCallback(
    (entityId: string, holes: number[], commitUndo?: boolean) => {
      if (isReadOnly) return;
      if (!commitUndo) {
        if (!terrainStrokePreSliceRef.current || terrainStrokePreSliceRef.current.entityId !== entityId) {
          terrainStrokePreSliceRef.current = { entityId, slice: captureTerrainSlice(entityId) };
        }
        editorStore.updateEntity(
          entityId,
          (e) =>
            e.meshRenderer
              ? { ...e, meshRenderer: { ...e.meshRenderer, terrainHoles: holes } }
              : e,
          ['TerrainDirty'],
          'meshRenderer',
        );
      } else {
        const beforeSlice =
          terrainStrokePreSliceRef.current?.entityId === entityId
            ? terrainStrokePreSliceRef.current.slice
            : captureTerrainSlice(entityId);
        terrainStrokePreSliceRef.current = null;
        commitTerrainEditAction(
          entityId,
          beforeSlice,
          { terrainHoles: holes },
          'Terrain Holes',
          `terrain:holes:${entityId}`,
          undoHistory,
        );
        setHistoryVersion((v) => v + 1);
      }
    },
    [isReadOnly, captureTerrainSlice, undoHistory],
  );

  const handleTerrainFoliageChange = useCallback(
    (entityId: string, foliage: TerrainFoliageInstance[], commitUndo?: boolean) => {
      if (isReadOnly) return;
      if (!commitUndo) {
        if (!terrainStrokePreSliceRef.current || terrainStrokePreSliceRef.current.entityId !== entityId) {
          terrainStrokePreSliceRef.current = { entityId, slice: captureTerrainSlice(entityId) };
        }
        editorStore.updateEntity(
          entityId,
          (e) =>
            e.meshRenderer
              ? { ...e, meshRenderer: { ...e.meshRenderer, foliageInstances: foliage } }
              : e,
          ['TerrainDirty'],
          'meshRenderer',
        );
      } else {
        const beforeSlice =
          terrainStrokePreSliceRef.current?.entityId === entityId
            ? terrainStrokePreSliceRef.current.slice
            : captureTerrainSlice(entityId);
        terrainStrokePreSliceRef.current = null;
        commitTerrainEditAction(
          entityId,
          beforeSlice,
          { foliageInstances: foliage },
          'Terrain Foliage',
          `terrain:foliage:${entityId}`,
          undoHistory,
        );
        setHistoryVersion((v) => v + 1);
      }
    },
    [isReadOnly, captureTerrainSlice, undoHistory],
  );

  const handleSavePrefab = useCallback(
    (entityId: string) => {
      if (isReadOnly) return;
      const prefab = createPrefabFromEntity(editorStore.getScene(), entityId);
      if (!prefab) return;
      const filename = `${prefab.name.replace(/[^a-zA-Z0-9_-]/g, '') || 'Prefab'}.orvexprefab`;
      fetch('/api/prefab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: prefab.name, filename, prefab }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data?.ok) {
            const assetPath = data.assetPath || `Assets/Prefabs/${filename}`;
            editorStore.updateEntity(entityId, {
              prefabRef: {
                prefabAssetPath: assetPath,
                prefabName: prefab.name,
                sourceEntityId: entityId,
              },
            });
            refreshAssets();
            appendLog('INFO', 'Prefab', `Saved prefab '${prefab.name}' (${assetPath})`);
          }
        })
        .catch(() => appendLog('ERROR', 'Prefab', 'Failed to save prefab'));
    },
    [isReadOnly, refreshAssets, appendLog],
  );

  const handleInstantiatePrefab = useCallback(
    (assetPath: string, worldPosition?: Vec3) => {
      if (isReadOnly) return;
      fetch(`/api/prefab?path=${encodeURIComponent(assetPath)}`)
        .then((res) => res.json())
        .then((data) => {
          const prefab = data?.prefab as PrefabDocument | undefined;
          if (!prefab) return;
          prefabCacheRef.current.set(assetPath, prefab);
          if (prefab.guid) prefabCacheRef.current.set(prefab.guid, prefab);
          setPrefabCacheVersion((v) => v + 1);
          const lookup = (key: string) => prefabCacheRef.current.get(key);
          let spawnedRoot: string | null = null;
          applySceneMutation((prev) => {
            const resScene = instantiatePrefabIntoScene(
              prev,
              prefab,
              assetPath,
              worldPosition,
              null,
              lookup,
            );
            spawnedRoot = resScene.rootEntityId;
            return resScene.scene;
          });
          if (spawnedRoot) handleSelectEntity(spawnedRoot, false);
          appendLog('INFO', 'Prefab', `Instantiated prefab '${prefab.name}'`);
        })
        .catch(() => appendLog('ERROR', 'Prefab', `Failed to load prefab ${assetPath}`));
    },
    [isReadOnly, applySceneMutation, handleSelectEntity, appendLog],
  );

  const handleRevertPrefab = useCallback(
    (entityId: string) => {
      if (isReadOnly) return;
      const target = sceneDoc.entities.find((e) => e.id === entityId);
      const assetPath = target?.prefabRef?.prefabAssetPath;
      if (!assetPath) return;
      fetch(`/api/prefab?path=${encodeURIComponent(assetPath)}`)
        .then((res) => res.json())
        .then((data) => {
          const prefab = data?.prefab as PrefabDocument | undefined;
          if (!prefab) return;
          prefabCacheRef.current.set(assetPath, prefab);
          if (prefab.guid) prefabCacheRef.current.set(prefab.guid, prefab);
          setPrefabCacheVersion((v) => v + 1);
          const lookup = (key: string) => prefabCacheRef.current.get(key);
          applySceneMutation((prev) => revertPrefabInstance(prev, entityId, prefab, lookup));
          appendLog('INFO', 'Prefab', `Reverted prefab overrides for ${target.name}`);
        })
        .catch(() => {});
    },
    [isReadOnly, sceneDoc.entities, applySceneMutation, appendLog],
  );

  const handleRevertPrefabOverride = useCallback(
    (entityId: string, overrideEntry: PrefabOverrideEntry) => {
      if (isReadOnly) return;
      const target = sceneDoc.entities.find((e) => e.id === entityId);
      const assetPath = target?.prefabRef?.prefabAssetPath;
      if (!assetPath) return;
      const prefab = prefabCacheRef.current.get(assetPath);
      if (!prefab) return;
      const lookup = (key: string) => prefabCacheRef.current.get(key);
      applySceneMutation((prev) =>
        revertPrefabOverride(prev, entityId, overrideEntry, prefab, lookup),
      );
      appendLog('INFO', 'Prefab', `Reverted override ${overrideEntry.path} on ${target.name}`);
    },
    [isReadOnly, sceneDoc.entities, applySceneMutation, appendLog],
  );

  const handleApplyPrefabOverride = useCallback(
    (entityId: string, overrideEntry: PrefabOverrideEntry) => {
      if (isReadOnly) return;
      const target = sceneDoc.entities.find((e) => e.id === entityId);
      const assetPath = target?.prefabRef?.prefabAssetPath;
      if (!assetPath) return;
      const prefab = prefabCacheRef.current.get(assetPath);
      if (!prefab) return;
      const updatedPrefab = applyOverrideToPrefab(prefab, overrideEntry);
      fetch('/api/prefab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: assetPath.split('/').pop() || updatedPrefab.name,
          prefab: updatedPrefab,
        }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data?.ok) {
            prefabCacheRef.current.set(assetPath, updatedPrefab);
            if (updatedPrefab.guid) prefabCacheRef.current.set(updatedPrefab.guid, updatedPrefab);
            setPrefabCacheVersion((v) => v + 1);
            appendLog('INFO', 'Prefab', `Applied override ${overrideEntry.path} to '${updatedPrefab.name}'`);
          }
        })
        .catch(() => appendLog('ERROR', 'Prefab', `Failed to apply override to ${assetPath}`));
    },
    [isReadOnly, sceneDoc.entities, appendLog],
  );

  const handleCreatePrefabVariant = useCallback(
    (entityId: string) => {
      if (isReadOnly) return;
      const target = sceneDoc.entities.find((e) => e.id === entityId);
      const assetPath = target?.prefabRef?.prefabAssetPath;
      if (!assetPath) return;
      const basePrefab = prefabCacheRef.current.get(assetPath);
      if (!basePrefab) return;
      const lookup = (key: string) => prefabCacheRef.current.get(key);
      const overrides = computePrefabOverrides(sceneDoc, entityId, basePrefab, lookup);
      const variantName = `${basePrefab.name}_Variant`;
      const variantDoc = createPrefabVariant(basePrefab, assetPath, variantName, overrides);
      fetch('/api/prefab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: variantName, prefab: variantDoc }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data?.ok) {
            const varPath = data.assetPath || `Assets/Prefabs/${variantName}.orvexprefab`;
            prefabCacheRef.current.set(varPath, variantDoc);
            if (variantDoc.guid) prefabCacheRef.current.set(variantDoc.guid, variantDoc);
            setPrefabCacheVersion((v) => v + 1);
            refreshAssets();
            appendLog('INFO', 'Prefab', `Created Prefab Variant '${variantName}' (${overrides.length} overrides)`);
          }
        })
        .catch(() => appendLog('ERROR', 'Prefab', 'Failed to create prefab variant'));
    },
    [isReadOnly, sceneDoc, refreshAssets, appendLog],
  );

  const handleBakeNavMesh = useCallback(() => {
    const baked = bakeNavMesh(editorStore.getScene());
    applySceneMutation((prev) => ({
      ...prev,
      navMesh: baked,
    }));
    setWorkspaceSettings((prev) => ({ ...prev, showNavMesh: true }));
    appendLog(
      'INFO',
      'NavMesh',
      `Baked ${baked.gridWidth}x${baked.gridDepth} grid (${baked.walkableCount} walkable cells)`,
    );
  }, [applySceneMutation, appendLog]);

  const handleBakeLightmaps = useCallback(async () => {
    if (isReadOnly) return;
    appendLog('INFO', 'Lighting', 'Baking static scene lightmaps asynchronously...');
    try {
      const curScene = editorStore.getScene();
      const result = await bakeSceneLightmapsAsync(curScene, {
        resolution: 32,
        samplesPerTexel: 4,
      });
      undoHistory.pushSnapshot(curScene);
      editorStore.setScene(result.updatedScene, {
        dirtyFlags: ['MaterialDirty', 'SceneReset'],
        dirtyEntityId: '*',
      });
      setHistoryVersion((v) => v + 1);
      appendLog(
        'INFO',
        'Lighting',
        `Baked ${result.bakedCount} static lightmaps in ${Math.round(result.durationMs)}ms (${result.usedWorker ? 'Web Worker' : 'Main Thread'})`,
      );
    } catch (err) {
      appendLog(
        'ERROR',
        'Lighting',
        `Lightmap bake failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }, [isReadOnly, undoHistory, appendLog]);

  const handleSpawnAssetRef = useRef(handleSpawnAsset);
  handleSpawnAssetRef.current = handleSpawnAsset;

  const handleViewportAssetDrop = useCallback(
    (payload: {
      type: string;
      path: string;
      name: string;
      worldPosition: [number, number, number];
      targetEntityId: string | null;
    }) => {
      if (isReadOnly) return;
      const lower = payload.path.toLowerCase();
      if (payload.type === 'prefab' || lower.endsWith('.orvexprefab')) {
        handleInstantiatePrefab(payload.path, payload.worldPosition);
        return;
      }
      if (lower.endsWith('.hdr') || lower.endsWith('.exr')) {
        handleUpdateEnvironment({ environmentHdriPath: payload.path });
        appendLog('INFO', 'Lighting', `Assigned HDRI Skybox '${payload.name}'`);
        return;
      }
      if (/\.(png|jpg|jpeg|webp|tga)$/i.test(lower) && payload.targetEntityId) {
        const target = editorStore.getScene().entities.find((e) => e.id === payload.targetEntityId);
        if (target?.meshRenderer) {
          const normalized = payload.path.startsWith('Assets/')
            ? payload.path
            : `Assets/${payload.path}`;
          handleUpdateEntity({
            ...target,
            meshRenderer: {
              ...target.meshRenderer,
              albedoTexturePath: normalized,
              albedoColor: [1, 1, 1, 1],
            },
          });
          appendLog('INFO', 'Assets', `Applied texture '${payload.name}' to ${target.name}`);
          return;
        }
      }
      handleSpawnAssetRef.current(payload.path);
    },
    [isReadOnly, handleInstantiatePrefab, handleUpdateEnvironment, handleUpdateEntity, appendLog],
  );

  const handleHudButtonClick = useCallback(
    (entityId: string, methodName: string) => {
      csharpRuntime.queueEntityMethod(entityId, methodName);
      appendLog('INFO', 'HUD', `Dispatched UI handler '${methodName}'`);
    },
    [csharpRuntime, appendLog],
  );

  const handleApplyShaderGraphMaterial = useCallback(
    (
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
    ) => {
      if (isReadOnly) return;
      applySceneMutation((prev) => ({
        ...prev,
        entities: prev.entities.map((e) =>
          e.id === entityId && e.meshRenderer
            ? {
                ...e,
                meshRenderer: {
                  ...e.meshRenderer,
                  ...patch,
                },
              }
            : e,
        ),
      }));
      appendLog('INFO', 'Render', `Applied Shader Graph '${patch.shaderGraphName}' to entity`);
    },
    [isReadOnly, applySceneMutation, appendLog],
  );

  const handleGenerateCSharpAnimationScript = useCallback(
    ({
      filename,
      className,
      content,
      attachToEntityId,
    }: {
      filename: string;
      className: string;
      content: string;
      attachToEntityId: string;
    }) => {
      if (isReadOnly) return;
      const result = handleSaveAndCompileScript(filename, content);
      setSelectedScriptName(filename);
      if (result.success) {
        applySceneMutation((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.id === attachToEntityId
              ? {
                  ...e,
                  script: {
                    enabled: true,
                    className,
                    scriptAssetPath: `Assets/Scripts/${filename}`,
                    speed: e.script?.speed ?? 1,
                    amplitude: e.script?.amplitude ?? 1,
                    phaseOffset: e.script?.phaseOffset ?? 0,
                    serializedValues: e.script?.serializedValues ?? {},
                  },
                }
              : e,
          ),
        }));
        appendLog('INFO', 'C#', `Generated & attached ${className} (${filename})`);
      }
    },
    [isReadOnly, handleSaveAndCompileScript, applySceneMutation, appendLog],
  );

  const handleOpenCopilotWithContext = useCallback(
    (prompt: string, mode?: 'scene' | 'shader' | 'script' | 'diagnose') => {
      setCopilotInitialMode(mode ?? 'diagnose');
      setCopilotInitialPrompt(prompt);
      setAiCopilotOpen(true);
    },
    [],
  );

  const handleAddAiEntities = useCallback(
    (specs: GeneratedSceneEntitySpec[], summary?: string) => {
      if (isReadOnly || specs.length === 0) return;
      let lastCreatedId: string | null = null;
      applySceneMutation((prev) => {
        let next = prev;
        for (const spec of specs) {
          const preset: EntityCreationPreset =
            spec.meshType === 'ImportedMesh' ? 'Cube' : spec.meshType;
          const created = createEntityInScene(next, {
            name: spec.name,
            preset,
          });
          next = created.scene;
          if (!created.createdId) continue;
          lastCreatedId = created.createdId;
          next = {
            ...next,
            entities: next.entities.map((ent) => {
              if (ent.id !== created.createdId) return ent;
              const nextEnt: EntityData = {
                ...ent,
                transform: {
                  position: spec.position,
                  rotation: spec.rotation,
                  scale: spec.scale,
                },
                meshRenderer: ent.meshRenderer
                  ? {
                      ...ent.meshRenderer,
                      albedoColor: spec.color,
                      metallic: spec.metallic,
                      roughness: spec.roughness,
                      emissiveColor:
                        spec.emissiveStrength > 0
                          ? [spec.color[0], spec.color[1], spec.color[2]]
                          : ent.meshRenderer.emissiveColor,
                      emissiveStrength: spec.emissiveStrength,
                    }
                  : undefined,
                ...(spec.addRigidbody ? createDefaultComponent('rigidbody') : {}),
                ...(spec.addSoftBody ? createDefaultComponent('softBody') : {}),
                ...(spec.addVehicle ? createDefaultComponent('vehicle') : {}),
              };
              return sanitizeEntityData(nextEnt);
            }),
          };
        }
        return next;
      });
      if (lastCreatedId) handleSelectEntity(lastCreatedId, false);
      appendLog(
        'INFO',
        'AI Copilot',
        summary || `Spawned ${specs.length} AI-generated entities into scene`,
      );
    },
    [isReadOnly, applySceneMutation, handleSelectEntity, appendLog],
  );

  const handleApplyAiShaderGraph = useCallback(
    (graph: ShaderGraphDocument, applyToSelected: boolean) => {
      setExternalShaderGraph(graph);
      handleChangeBottomTab('shader');
      if (applyToSelected && selectedId && !isReadOnly) {
        const compiled = compileShaderGraph(graph);
        handleApplyShaderGraphMaterial(selectedId, {
          ...compiled.pbrPreview,
          shaderGraphName: graph.name,
          shaderGraph: graph,
        });
      }
      appendLog('INFO', 'AI Copilot', `Loaded Shader Graph '${graph.name}'`);
    },
    [
      handleChangeBottomTab,
      selectedId,
      isReadOnly,
      handleApplyShaderGraphMaterial,
      appendLog,
    ],
  );

  const handleRestoreCloudScene = useCallback(
    (restoredScene: SceneDocument, sceneName: string, label: string) => {
      if (isReadOnly || !restoredScene || !Array.isArray(restoredScene.entities)) return;
      const normalized: SceneDocument = {
        ...restoredScene,
        environment: clampEnvironmentSettings({
          ...restoredScene.environment,
          renderMode: activeRenderMode,
        }),
        entities: restoredScene.entities.map(sanitizeEntityData),
      };
      undoHistory.pushSnapshot(editorStore.getScene());
      editorStore.setScene(normalized, { dirtyFlags: ['SceneReset'], dirtyEntityId: '*' });
      setHistoryVersion((v) => v + 1);
      if (sceneName) {
        setActiveSceneFilename(
          sceneName.endsWith('.orvexscene') ? sceneName : `${sceneName}.orvexscene`,
        );
      }
      const firstId = normalized.entities[0]?.id ?? null;
      editorStore.setSelection(firstId, firstId ? [firstId] : []);
      appendLog('INFO', 'Cloud Vault', `Restored snapshot '${label}'`);
    },
    [isReadOnly, activeRenderMode, undoHistory, appendLog, setActiveSceneFilename],
  );

  const handleWorkbenchSceneUpdate = useCallback(
    (updater: (prev: SceneDocument) => SceneDocument, logMsg?: string) => {
      if (isReadOnly) return;
      applySceneMutation(updater);
      if (logMsg) appendLog('INFO', 'Workbench', logMsg);
    },
    [isReadOnly, applySceneMutation, appendLog],
  );

  const handleApplyQualityPreset = useCallback(
    (preset: Exclude<QualityPreset, 'Custom'>) => {
      handleUpdateEnvironment((prev) => applyQualityPreset(prev, preset));
      appendLog('INFO', 'Render', `Applied quality preset '${preset}'`);
    },
    [handleUpdateEnvironment, appendLog],
  );

  const handleApplyProfilerAction = useCallback(
    (action: { kind: string; value?: string }) => {
      if (action.kind === 'enableDynamicRes') {
        handleUpdateEnvironment((prev) => ({
          ...prev,
          postProcess: {
            ...prev.postProcess,
            dynamicResolutionEnabled: true,
            dynamicResolutionMin: prev.postProcess.dynamicResolutionMin ?? 0.65,
            targetFrameMs: prev.postProcess.targetFrameMs ?? 16.67,
          },
        }));
        appendLog('INFO', 'Profiler', 'Enabled closed-loop Dynamic Resolution targeting 60 FPS');
      } else if (action.kind === 'enableGpuOcclusion') {
        handleUpdateEnvironment((prev) => ({
          ...prev,
          postProcess: {
            ...prev.postProcess,
            gpuOcclusionCulling: true,
          },
        }));
        appendLog('INFO', 'Profiler', 'Enabled WebGL2 Hardware GPU Occlusion Culling');
      } else if (action.kind === 'disableExpensivePass') {
        handleUpdateEnvironment((prev) => ({
          ...prev,
          postProcess: {
            ...prev.postProcess,
            ssrEnabled: false,
            ssgiIntensity: 0,
            volumetricFogEnabled: false,
          },
        }));
        appendLog('INFO', 'Profiler', 'Simplified heavy post-process passes (SSR/SSGI/Volumetric)');
      }
    },
    [handleUpdateEnvironment, appendLog],
  );

  const handleChangeLightingMode = useCallback(
    (mode: LightingMode) => {
      const effectiveMode: LightingMode = isCoreMode ? 'Standard' : mode;
      handleUpdateEnvironment((prev) => ({
        ...prev,
        postProcess: {
          ...prev.postProcess,
          lightingMode: effectiveMode,
          hdrEnabled: effectiveMode === 'AdvancedHDR',
        },
      }));
      appendLog('INFO', 'Render', `Switched pipeline mode to ${effectiveMode}`);
    },
    [isCoreMode, handleUpdateEnvironment, appendLog],
  );

  const handleToggleEntityActive = useCallback(
    (id: string, active: boolean) => {
      if (isReadOnly) return;
      applySceneMutation((prev) => ({
        ...prev,
        entities: prev.entities.map((e) => (e.id === id ? { ...e, active } : e)),
      }));
    },
    [isReadOnly, applySceneMutation],
  );

  const handleToggleEntityLocked = useCallback(
    (id: string, locked: boolean) => {
      if (isReadOnly) return;
      applySceneMutation((prev) => ({
        ...prev,
        entities: prev.entities.map((e) => (e.id === id ? { ...e, lockedInViewport: locked } : e)),
      }));
    },
    [isReadOnly, applySceneMutation],
  );

  const handleToggleSoloSelection = useCallback(() => {
    setIsolatedIds((prev) => {
      if (prev.length > 0) return [];
      return selectedIds.length > 0 ? [...selectedIds] : selectedId ? [selectedId] : [];
    });
  }, [selectedIds, selectedId]);

  const handleSaveSelectionSet = useCallback(
    (slot: number) => {
      const ids = selectedIds.length > 0 ? [...selectedIds] : selectedId ? [selectedId] : [];
      if (ids.length === 0) {
        appendLog('INFO', 'Editor', `Select at least one entity to save Selection Set ${slot}.`);
        return;
      }
      setSelectionSets((prev) => ({ ...prev, [slot]: ids }));
      appendLog('INFO', 'Editor', `Saved Selection Set ${slot} (${ids.length} entities).`);
    },
    [selectedIds, selectedId, appendLog],
  );

  const handleRecallSelectionSet = useCallback(
    (slot: number) => {
      const ids = selectionSets[slot];
      if (!ids || ids.length === 0) {
        appendLog('INFO', 'Editor', `Selection Set ${slot} is empty.`);
        return;
      }
      const existing = new Set(editorStore.getScene().entities.map((e) => e.id));
      const valid = ids.filter((id) => existing.has(id));
      if (valid.length === 0) {
        appendLog('WARN', 'Editor', `Selection Set ${slot} has no remaining entities in this scene.`);
        return;
      }
      editorStore.setSelection(valid[0], valid);
    },
    [selectionSets, appendLog],
  );

  const handleClearSelectionSet = useCallback((slot: number) => {
    setSelectionSets((prev) => {
      const next = { ...prev };
      delete next[slot];
      return next;
    });
  }, []);

  const handleCollisionEvents = useCallback((events: CollisionLogEntry[]) => {
    if (events.length === 0) return;
    setCollisionLog((prev) => [...events, ...prev].slice(0, 200));
  }, []);

  const handleToggleFavoriteAsset = useCallback((assetPath: string) => {
    setFavoriteAssets((prev) =>
      prev.includes(assetPath) ? prev.filter((p) => p !== assetPath) : [assetPath, ...prev],
    );
  }, []);

  const handleExportEmergencyScene = useCallback(() => {
    try {
      const doc = editorStore.getScene();
      const json = JSON.stringify(doc, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(doc.sceneName || 'emergency_scene').replace(/[^a-zA-Z0-9_-]/g, '_')}.orvexscene.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      // ignore download error during crash recovery
    }
  }, []);

  const handleToggleTerrainQuick = useCallback(() => {
    if (isReadOnly) return;
    const terrainEnt = sceneDoc.entities.find((e) => e.meshRenderer?.meshType === 'Terrain');
    if (terrainEnt) {
      if (selectedId !== terrainEnt.id) {
        handleSelectEntity(terrainEnt.id, false);
        setTerrainBrush((prev) => ({ ...prev, enabled: true }));
      } else {
        setTerrainBrush((prev) => ({ ...prev, enabled: !prev.enabled }));
      }
      setInspectorTab('entity');
      setWorkspaceSettings((prev) => ({ ...prev, focusViewport: false, showInspector: true }));
      return;
    }
    const cur = editorStore.getScene();
    const { scene, createdId } = createEntityInScene(cur, {
      name: 'Terrain',
      preset: 'Terrain',
    });
    undoHistory.pushSnapshot(cur);
    editorStore.setScene(scene, {
      dirtyFlags: ['HierarchyDirty', 'TerrainDirty'],
      dirtyEntityId: createdId ?? '*',
    });
    setHistoryVersion((v) => v + 1);
    if (createdId) handleSelectEntity(createdId, false);
    setTerrainBrush((prev) => ({ ...prev, enabled: true }));
    setInspectorTab('entity');
    setWorkspaceSettings((prev) => ({ ...prev, focusViewport: false, showInspector: true }));
    appendLog('INFO', 'Terrain', 'Spawned Terrain and activated Sculpt & Foliage Brush');
  }, [isReadOnly, sceneDoc, selectedId, handleSelectEntity, undoHistory, appendLog]);

  const handleApplyHealthFix = useCallback(
    (issue: ProjectHealthIssue) => {
      if (isReadOnly) return;
      applySceneMutation((prev) => applyHealthFix(prev, issue));
      appendLog('INFO', 'Health', `Applied auto-fix for '${issue.title}'`);
    },
    [isReadOnly, applySceneMutation, appendLog],
  );

  const handleToggleFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const startPanelResize = useCallback(
    (axis: 'left' | 'right' | 'bottom', startEvent: React.PointerEvent<HTMLDivElement>) => {
      startEvent.preventDefault();
      startEvent.stopPropagation();
      dragResizeCleanupRef.current?.();
      const startX = startEvent.clientX;
      const startY = startEvent.clientY;
      const initLeft = workspaceSettings.leftWidth;
      const initRight = workspaceSettings.rightWidth;
      const initBottom = workspaceSettings.bottomHeight;

      const onMove = (ev: PointerEvent) => {
        if (axis === 'left') {
          const next = Math.max(180, Math.min(420, initLeft + (ev.clientX - startX)));
          setWorkspaceSettings((prev) => ({ ...prev, leftWidth: next }));
        } else if (axis === 'right') {
          const next = Math.max(260, Math.min(520, initRight - (ev.clientX - startX)));
          setWorkspaceSettings((prev) => ({ ...prev, rightWidth: next }));
        } else {
          const next = Math.max(110, Math.min(540, initBottom - (ev.clientY - startY)));
          setWorkspaceSettings((prev) => ({ ...prev, bottomHeight: next }));
        }
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
        dragResizeCleanupRef.current = null;
      };

      dragResizeCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
    },
    [workspaceSettings.leftWidth, workspaceSettings.rightWidth, workspaceSettings.bottomHeight],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'u') {
        e.preventDefault();
        if (bottomTab === 'hub' && !bottomDockCollapsed) {
          setBottomDockCollapsed(true);
        } else {
          handleChangeBottomTab('hub');
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.code === 'Space') {
        e.preventDefault();
        setWorkspaceSettings((prev) => ({ ...prev, showBottomDock: true, focusViewport: false }));
        setBottomDockCollapsed((c) => !c);
        return;
      }

      if (e.shiftKey && e.code === 'Space') {
        e.preventDefault();
        setWorkspaceSettings((prev) => ({ ...prev, focusViewport: !prev.focusViewport }));
        return;
      }

      if (e.key === 'F11') {
        e.preventDefault();
        handleToggleFullscreen();
        return;
      }

      if (e.code === 'Backquote') {
        e.preventDefault();
        setDevConsoleOpen((prev) => !prev);
        if (isReadOnly) setPlayConsoleOpen((prev) => !prev);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!isReadOnly) handleSaveScene();
        return;
      }

      if (isReadOnly) return;

      if (e.shiftKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setWorkspaceSettings((prev) => ({
          ...prev,
          isolatedEntityId: prev.isolatedEntityId ? null : selectedId,
        }));
        return;
      }

      if (e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setPieMenuState({
          open: true,
          x: lastPointerPosRef.current.x,
          y: lastPointerPosRef.current.y,
        });
        return;
      }

      const digitMatch = /^Digit([1-9])$/.exec(e.code);
      if (digitMatch) {
        const slot = Number(digitMatch[1]);
        if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
          e.preventDefault();
          handleSaveSelectionSet(slot);
          return;
        }
        if (e.shiftKey && !e.altKey) {
          e.preventDefault();
          handleRecallSelectionSet(slot);
          return;
        }
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          setCameraBookmarkCommand({ slot, mode: 'save', token: Date.now() + Math.random() });
          return;
        }
        if (e.altKey) {
          e.preventDefault();
          setCameraBookmarkCommand({ slot, mode: 'recall', token: Date.now() + Math.random() });
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (target && target.closest('[data-ui-capture="true"]')) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedId) {
        e.preventDefault();
        handleDuplicateEntity(selectedId);
        return;
      }

      if (rightMouseHeldRef.current || navMode === 'fly') return;

      const key = e.key.toLowerCase();
      if (key === 'q') setGizmoOp('select');
      else if (key === 'w') setGizmoOp('translate');
      else if (key === 'e') setGizmoOp('rotate');
      else if (key === 'r') setGizmoOp('scale');
      else if (key === 'f' && selectedId) setFocusSignal((n) => n + 1);
      else if (e.key === 'Delete' && selectedId) handleDeleteEntity(selectedId);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isReadOnly,
    selectedId,
    navMode,
    handleDeleteEntity,
    handleDuplicateEntity,
    handleSaveScene,
    handleUndo,
    handleRedo,
    handleToggleFullscreen,
    bottomTab,
    bottomDockCollapsed,
    handleChangeBottomTab,
    handleSaveSelectionSet,
    handleRecallSelectionSet,
  ]);

  const editorEnv =
    storeEnv ?? sceneDoc.environment ?? createDefaultEnvironmentSettings(activeRenderMode);
  const editorEnvEval = evaluateEnvironment(editorEnv);
  const displayedTimeHours =
    isReadOnly && runtimeEnvHud ? runtimeEnvHud.hours : editorEnv.timeOfDayHours;
  const displayedPhase =
    isReadOnly && runtimeEnvHud ? runtimeEnvHud.phase : editorEnvEval.phaseName;

  useEffect(() => {
    sharedEngineCore.ecs.syncFromScene(sceneDoc);
    sharedEngineCore.ecs.updateWorldTransforms();
  }, [sceneDoc]);

  useEffect(() => {
    const assetPath = selectedEntity?.prefabRef?.prefabAssetPath;
    if (!assetPath || prefabCacheRef.current.has(assetPath)) return;
    fetch(`/api/prefab?path=${encodeURIComponent(assetPath)}`)
      .then((res) => res.json())
      .then((data) => {
        const prefab = data?.prefab as PrefabDocument | undefined;
        if (!prefab) return;
        prefabCacheRef.current.set(assetPath, prefab);
        if (prefab.guid) prefabCacheRef.current.set(prefab.guid, prefab);
        if (prefab.basePrefabPath && !prefabCacheRef.current.has(prefab.basePrefabPath)) {
          fetch(`/api/prefab?path=${encodeURIComponent(prefab.basePrefabPath)}`)
            .then((r2) => r2.json())
            .then((d2) => {
              if (d2?.prefab) {
                prefabCacheRef.current.set(prefab.basePrefabPath!, d2.prefab);
                if (d2.prefab.guid) prefabCacheRef.current.set(d2.prefab.guid, d2.prefab);
                setPrefabCacheVersion((v) => v + 1);
              }
            })
            .catch(() => {});
        }
        setPrefabCacheVersion((v) => v + 1);
      })
      .catch(() => {});
  }, [selectedEntity?.id, selectedEntity?.prefabRef?.prefabAssetPath]);

  const selectedPrefabOverrides = useMemo(() => {
    void prefabCacheVersion;
    if (!selectedEntity?.prefabRef?.prefabAssetPath) return [];
    const prefab = prefabCacheRef.current.get(selectedEntity.prefabRef.prefabAssetPath);
    if (!prefab) return [];
    return computePrefabOverrides(sceneDoc, selectedEntity.id, prefab, (k) =>
      prefabCacheRef.current.get(k),
    );
  }, [sceneDoc, selectedEntity, prefabCacheVersion]);

  const hasTerrainEntity = useMemo(
    () => sceneDoc.entities.some((e) => e.meshRenderer?.meshType === 'Terrain'),
    [sceneDoc.entities],
  );
  const overlayFlags: OverlayVisibilityFlags = useMemo(
    () => ({
      showLightRanges: workspaceSettings.showLightRanges,
      showShadowFrustums: workspaceSettings.showShadowFrustums,
      showProbeGrid: workspaceSettings.showProbeGrid,
      showNavMesh: Boolean(workspaceSettings.showNavMesh),
      showAudioZones: Boolean(workspaceSettings.showAudioZones),
      showVolumes: workspaceSettings.showVolumes ?? true,
      showVoxelGi: Boolean(workspaceSettings.showVoxelGi),
      showHitboxes: workspaceSettings.showHitboxes ?? true,
      showNetGhosts: workspaceSettings.showNetGhosts ?? true,
      showWireframeColliders: Boolean(workspaceSettings.showWireframeColliders),
      showContactNormals: Boolean(workspaceSettings.showContactNormals),
      showPhysicsVelocities: Boolean(workspaceSettings.showPhysicsVelocities),
      showAiSightCones: Boolean(workspaceSettings.showAiSightCones),
      showOverdrawHeatmap: Boolean(workspaceSettings.showOverdrawHeatmap),
    }),
    [
      workspaceSettings.showLightRanges,
      workspaceSettings.showShadowFrustums,
      workspaceSettings.showProbeGrid,
      workspaceSettings.showNavMesh,
      workspaceSettings.showAudioZones,
      workspaceSettings.showVolumes,
      workspaceSettings.showVoxelGi,
      workspaceSettings.showHitboxes,
      workspaceSettings.showNetGhosts,
      workspaceSettings.showWireframeColliders,
      workspaceSettings.showContactNormals,
      workspaceSettings.showPhysicsVelocities,
      workspaceSettings.showAiSightCones,
      workspaceSettings.showOverdrawHeatmap,
    ],
  );
  const undoTimeline = useMemo(() => {
    void historyVersion;
    return undoHistory.getHistoryTimeline();
  }, [historyVersion, undoHistory]);

  const handleJumpToUndoCount = useCallback(
    (targetUndoCount: number) => {
      if (isReadOnly) return;
      const jumped = undoHistory.jumpToUndoCount(targetUndoCount, editorStore.getScene());
      if (jumped) {
        editorStore.setScene(jumped, { dirtyFlags: ['SceneReset'], dirtyEntityId: '*' });
        setHistoryVersion((v) => v + 1);
        appendLog('INFO', 'Editor', `Jumped history to step #${targetUndoCount}`);
      }
    },
    [isReadOnly, undoHistory, appendLog],
  );

  const handleSaveCameraBookmark = useCallback(
    (
      slot: number,
      pose: {
        name: string;
        position: [number, number, number];
        target: [number, number, number];
        fov: number;
      },
    ) => {
      setWorkspaceSettings((prev) => ({
        ...prev,
        cameraBookmarks: { ...(prev.cameraBookmarks ?? {}), [slot]: pose },
      }));
      appendLog('INFO', 'Camera', `Saved camera bookmark #${slot}`);
    },
    [appendLog],
  );

  const handleToggleLayerBit = useCallback((bit: number) => {
    setWorkspaceSettings((prev) => {
      const cur = prev.layerVisibilityMask ?? -1;
      return { ...prev, layerVisibilityMask: cur ^ (1 << bit) };
    });
  }, []);

  const handleSetEntityColor = useCallback(
    (id: string, color: string | undefined) => {
      if (isReadOnly) return;
      applySceneMutation((prev) => ({
        ...prev,
        entities: prev.entities.map((e) => (e.id === id ? { ...e, folderColor: color } : e)),
      }));
    },
    [isReadOnly, applySceneMutation],
  );

  const handleBatchTransformOffset = useCallback(
    (deltaPos: [number, number, number]) => {
      if (isReadOnly || selectedIds.length === 0) return;
      const selSet = new Set(selectedIds);
      applySceneMutation(
        (prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            selSet.has(e.id)
              ? {
                  ...e,
                  transform: {
                    ...e.transform,
                    position: [
                      e.transform.position[0] + deltaPos[0],
                      e.transform.position[1] + deltaPos[1],
                      e.transform.position[2] + deltaPos[2],
                    ],
                  },
                }
              : e,
          ),
        }),
        { dirtyFlags: ['TransformDirty'], dirtyEntityId: '*' },
      );
      appendLog('INFO', 'Transform', `Batch offset ${selectedIds.length} entities`);
    },
    [isReadOnly, selectedIds, applySceneMutation, appendLog],
  );

  const handleExecuteDevConsoleAction = useCallback(
    (action: {
      type: 'timescale' | 'noclip' | 'god' | 'fov' | 'spawn' | 'tp' | 'stat' | 'clear';
      value?: unknown;
    }) => {
      if (action.type === 'spawn' && typeof action.value === 'string' && !isReadOnly) {
        const presetMap: Record<string, EntityCreationPreset> = {
          cube: 'Cube',
          sphere: 'Sphere',
          plane: 'Plane',
          light: 'PointLight',
          camera: 'Camera',
          npc: 'GuardNPC',
          spline: 'SplineRoad',
          rope: 'VerletRope',
        };
        const preset = presetMap[action.value.toLowerCase()] ?? 'Cube';
        const cur = editorStore.getScene();
        const res = createEntityInScene(cur, { name: `Dev_${preset}`, preset });
        undoHistory.pushSnapshot(cur);
        editorStore.setScene(res.scene, { dirtyFlags: ['HierarchyDirty'], dirtyEntityId: res.createdId ?? '*' });
        setHistoryVersion((v) => v + 1);
        if (res.createdId) handleSelectEntity(res.createdId, false);
      } else if (action.type === 'tp' && Array.isArray(action.value) && selectedId && !isReadOnly) {
        const pos = action.value as [number, number, number];
        applySceneMutation((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.id === selectedId ? { ...e, transform: { ...e.transform, position: pos } } : e,
          ),
        }));
      } else if (action.type === 'fov' && typeof action.value === 'number' && !isReadOnly) {
        const fovVal = action.value;
        applySceneMutation((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.camera ? { ...e, camera: { ...e.camera, fov: fovVal } } : e,
          ),
        }));
      } else if (action.type === 'stat') {
        handleChangeBottomTab('profiler');
      }
      appendLog('INFO', 'DevConsole', `Executed ${action.type}`);
    },
    [isReadOnly, selectedId, undoHistory, applySceneMutation, handleSelectEntity, handleChangeBottomTab, appendLog],
  );

  const handleSelectScriptDiagnostic = useCallback(
    (filename: string, line: number) => {
      const cleanName = filename.replace(/^Assets\/Scripts\//i, '').replace(/^Scripts\//i, '');
      setSelectedScriptName(cleanName);
      setJumpToScriptLine({ filename: cleanName, line, token: Date.now() });
      setBottomTab('csharp');
      setWorkspaceSettings((prev) => ({
        ...prev,
        focusViewport: false,
        showBottomDock: true,
        bottomHeight: Math.max(prev.bottomHeight, 330),
      }));
    },
    [],
  );

  const commandActions = useMemo<CommandPaletteAction[]>(
    () => [
      {
        id: 'play-toggle',
        label: playState === 'edit' ? 'Enter Play Mode' : 'Stop Play Mode',
        category: 'Runtime',
        run: handleTogglePlayStop,
      },
      {
        id: 'save-scene',
        label: 'Save Active Scene',
        category: 'Scene',
        shortcut: 'Ctrl+S',
        run: () => {
          if (!isReadOnly) handleSaveScene();
        },
      },
      {
        id: 'nav-fly-toggle',
        label: navMode === 'fly' ? 'Switch Camera to Orbit Mode' : 'Switch Camera to WASD Fly Mode',
        category: 'Navigation',
        run: () => setNavMode((m) => (m === 'fly' ? 'orbit' : 'fly')),
      },
      {
        id: 'proj-toggle',
        label:
          projectionMode === 'perspective'
            ? 'Switch Viewport to Orthographic'
            : 'Switch Viewport to Perspective',
        category: 'Camera',
        run: () => setProjectionMode((m) => (m === 'perspective' ? 'ortho' : 'perspective')),
      },
      {
        id: 'frame-all',
        label: 'Frame All Scene Entities',
        category: 'Camera',
        run: () => handleTriggerCameraCommand({ type: 'frameAll' }),
      },
      {
        id: 'cam-front',
        label: 'Camera View: Front',
        category: 'Camera',
        run: () => handleTriggerCameraCommand({ type: 'view', view: 'front' }),
      },
      {
        id: 'cam-top',
        label: 'Camera View: Top',
        category: 'Camera',
        run: () => handleTriggerCameraCommand({ type: 'view', view: 'top' }),
      },
      {
        id: 'cam-reset',
        label: 'Camera View: Reset',
        category: 'Camera',
        run: () => handleTriggerCameraCommand({ type: 'view', view: 'reset' }),
      },
      {
        id: 'zen-focus',
        label: workspaceSettings.focusViewport ? 'Exit Zen Viewport Focus' : 'Enter Zen Viewport Focus',
        category: 'Workspace',
        shortcut: 'Shift+Space',
        run: () => setWorkspaceSettings((prev) => ({ ...prev, focusViewport: !prev.focusViewport })),
      },
      {
        id: 'fullscreen',
        label: 'Toggle Fullscreen Window',
        category: 'Workspace',
        shortcut: 'F11',
        run: handleToggleFullscreen,
      },
      {
        id: 'tab-csharp',
        label: 'Open C# Code Explorer & IDE',
        category: 'Dock',
        run: () => handleChangeBottomTab('csharp'),
      },
      {
        id: 'tab-shader',
        label: 'Open Shader Graph Editor',
        category: 'Dock',
        run: () => handleChangeBottomTab('shader'),
      },
      {
        id: 'tab-profiler',
        label: 'Open Graphics & Pipeline Profiler',
        category: 'Dock',
        run: () => handleChangeBottomTab('profiler'),
      },
      {
        id: 'tab-timeline',
        label: 'Open Animation Timeline',
        category: 'Dock',
        run: () => handleChangeBottomTab('timeline'),
      },
      {
        id: 'tab-workbench',
        label: 'Open 3D Tools Workbench',
        category: 'Dock',
        run: () => handleChangeBottomTab('workbench'),
      },
      {
        id: 'open-ai-copilot',
        label: 'Open AI Copilot (Scene / Shader / C#)',
        category: 'Tools',
        run: () => setAiCopilotOpen(true),
      },
      {
        id: 'open-cloud-store',
        label: 'Open Cloud Vault & Asset Store',
        category: 'Tools',
        run: () => setCloudStoreOpen(true),
      },
      {
        id: 'tab-env',
        label: 'Open Environment & Lighting Inspector',
        category: 'Inspector',
        run: () => {
          setWorkspaceSettings((prev) => ({ ...prev, focusViewport: false, showInspector: true }));
          setInspectorTab('environment');
        },
      },
      {
        id: 'preset-default',
        label: 'Workspace Layout: Default',
        category: 'Layout',
        run: () => handleSelectLayoutPreset('Default'),
      },
      {
        id: 'preset-lighting',
        label: 'Workspace Layout: Lighting',
        category: 'Layout',
        run: () => handleSelectLayoutPreset('Lighting'),
      },
      {
        id: 'preset-animation',
        label: 'Workspace Layout: Animation',
        category: 'Layout',
        run: () => handleSelectLayoutPreset('Animation'),
      },
      {
        id: 'preset-scripting',
        label: 'Workspace Layout: Scripting',
        category: 'Layout',
        run: () => handleSelectLayoutPreset('Scripting'),
      },
      ...(!isCoreMode
        ? [
            {
              id: 'quality-ultra',
              label: 'Apply Graphics Quality: Ultra',
              category: 'Quality',
              run: () => handleApplyQualityPreset('Ultra'),
            },
          ]
        : []),
      {
        id: 'quality-medium',
        label: 'Apply Graphics Quality: Medium',
        category: 'Quality',
        run: () => handleApplyQualityPreset('Medium'),
      },
      {
        id: 'quality-low',
        label: 'Apply Graphics Quality: Low',
        category: 'Quality',
        run: () => handleApplyQualityPreset('Low'),
      },
      {
        id: 'open-scene-diff',
        label: 'Open Visual Scene Diff & Merge',
        category: 'Tools',
        run: () => setSceneDiffOpen(true),
      },
      {
        id: 'swap-side-panels',
        label: 'Swap Hierarchy & Inspector Panels (L/R)',
        category: 'Workspace',
        run: () =>
          handleUpdateWorkspaceSettings({
            swapSidePanels: !(workspaceSettings.swapSidePanels ?? false),
          }),
      },
      ...(selectedEntity?.prefabRef?.prefabAssetPath
        ? [
            {
              id: 'prefab-stage-selected',
              label: `Edit Prefab in Isolated Stage (${selectedEntity.prefabRef.prefabName})`,
              category: 'Prefab',
              run: () =>
                handleEnterPrefabStageRef.current(selectedEntity.prefabRef!.prefabAssetPath),
            },
          ]
        : []),
    ],
    [
      playState,
      isReadOnly,
      isCoreMode,
      navMode,
      projectionMode,
      workspaceSettings.focusViewport,
      workspaceSettings.swapSidePanels,
      selectedEntity,
      handleSaveScene,
      handleTriggerCameraCommand,
      handleToggleFullscreen,
      handleSelectLayoutPreset,
      handleApplyQualityPreset,
      handleChangeBottomTab,
      handleUpdateWorkspaceSettings,
    ],
  );

  const showHierarchy = !workspaceSettings.focusViewport && (workspaceSettings.showHierarchy ?? true);
  const showInspector = !workspaceSettings.focusViewport && (workspaceSettings.showInspector ?? true);
  const showBottomDock =
    !workspaceSettings.focusViewport && (workspaceSettings.showBottomDock ?? true);
  const bottomDockActualHeight = bottomDockCollapsed ? 30 : workspaceSettings.bottomHeight;
  const sidePanelsBottomPx = showBottomDock ? bottomDockActualHeight : 0;

  const telemetryUiVisible =
    lightingDebuggerOpen ||
    (showBottomDock && !bottomDockCollapsed && (bottomTab === 'profiler' || bottomTab === 'pipeline'));
  telemetryUiVisibleRef.current = telemetryUiVisible;

  useEffect(() => {
    if (telemetryUiVisible && latestTelemetryRef.current) {
      setViewportTelemetry(latestTelemetryRef.current);
    }
  }, [telemetryUiVisible]);

  const handleTelemetrySample = useCallback((sample: ViewportTelemetry) => {
    latestTelemetryRef.current = sample;
    const nextWarn = sample.budgetWarning ?? undefined;
    setBudgetWarningHud((prev) => (prev === nextWarn ? prev : nextWarn));
    if (telemetryUiVisibleRef.current) {
      setViewportTelemetry(sample);
    }
  }, []);

  const handleEnterPrefabStage = useCallback(
    (assetPath: string) => {
      if (isReadOnly || !assetPath) return;
      fetch(`/api/prefab?path=${encodeURIComponent(assetPath)}`)
        .then((res) => res.json())
        .then((data) => {
          const prefab = data?.prefab as PrefabDocument | undefined;
          if (!prefab) {
            appendLog('WARN', 'Prefab', `Could not open prefab stage for ${assetPath}`);
            return;
          }
          prefabCacheRef.current.set(assetPath, prefab);
          if (!prefabStageReturnRef.current) {
            prefabStageReturnRef.current = {
              scene: editorStore.getScene(),
              filename: activeSceneFilename,
              selectedId,
            };
          }
          const stageBase = createDefaultScene(activeRenderMode);
          const stageScene: SceneDocument = {
            ...stageBase,
            sceneName: `PrefabStage:${prefab.name}`,
            entities: stageBase.entities.filter(
              (e) => e.directionalLight?.enabled || e.camera?.enabled || e.meshRenderer?.meshType === 'Plane',
            ),
          };
          const inst = instantiatePrefabIntoScene(stageScene, prefab, assetPath, [0, 0.5, 0], null, (k) =>
            prefabCacheRef.current.get(k),
          );
          editorStore.setScene(inst.scene, {
            dirtyFlags: ['SceneReset'],
            dirtyEntityId: '*',
            markDirty: false,
          });
          if (inst.rootEntityId) handleSelectEntity(inst.rootEntityId, false);
          setWorkspaceSettings((prev) => ({ ...prev, prefabStageAssetPath: assetPath }));
          appendLog('INFO', 'Prefab Stage', `Editing isolated Prefab Stage: ${assetPath}`);
        })
        .catch(() => appendLog('ERROR', 'Prefab Stage', `Failed opening ${assetPath}`));
    },
    [isReadOnly, activeSceneFilename, selectedId, activeRenderMode, handleSelectEntity, appendLog],
  );
  handleEnterPrefabStageRef.current = handleEnterPrefabStage;

  const handleSavePrefabStage = useCallback(() => {
    const assetPath = workspaceSettings.prefabStageAssetPath;
    if (!assetPath) return;
    const stageScene = editorStore.getScene();
    const rootEnt =
      stageScene.entities.find((e) => e.prefabRef?.prefabAssetPath === assetPath) ??
      stageScene.entities.find((e) => e.id === selectedId);
    if (!rootEnt) return;
    const updatedPrefab = createPrefabFromEntity(stageScene, rootEnt.id);
    if (!updatedPrefab) return;
    fetch('/api/prefab', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: assetPath.split('/').pop() || updatedPrefab.name,
        prefab: updatedPrefab,
      }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok) {
          prefabCacheRef.current.set(assetPath, updatedPrefab);
          setPrefabCacheVersion((v) => v + 1);
          refreshAssets();
          appendLog('INFO', 'Prefab Stage', `Saved Prefab Stage changes to ${assetPath}`);
        }
      })
      .catch(() => appendLog('ERROR', 'Prefab Stage', 'Failed saving prefab stage'));
  }, [workspaceSettings.prefabStageAssetPath, selectedId, refreshAssets, appendLog]);

  const handleExitPrefabStage = useCallback(() => {
    const saved = prefabStageReturnRef.current;
    prefabStageReturnRef.current = null;
    setWorkspaceSettings((prev) => ({ ...prev, prefabStageAssetPath: null }));
    if (saved) {
      editorStore.setScene(saved.scene, { dirtyFlags: ['SceneReset'], dirtyEntityId: '*' });
      handleSelectEntity(saved.selectedId, false);
      appendLog('INFO', 'Prefab Stage', `Returned to scene ${saved.filename}`);
    }
  }, [handleSelectEntity, appendLog]);

  const handleMeshSculptCommit = useCallback(
    (entityId: string, vertices: number[]) => {
      if (isReadOnly) return;
      const target = editorStore.getEntity(entityId);
      if (!target?.meshRenderer) return;
      commitEntityPatchAction(
        entityId,
        {
          meshRenderer: {
            ...target.meshRenderer,
            sculptedVertices: vertices,
          },
        },
        {
          label: `Mesh Sculpt ${target.name}`,
          dirtyFlags: ['MeshDirty'],
          componentKey: 'meshRenderer',
          history: undoHistory,
        },
      );
      setHistoryVersion((v) => v + 1);
    },
    [isReadOnly, undoHistory],
  );

  const handleSplinePointAdd = useCallback(
    (entityId: string, worldPt: [number, number, number]) => {
      if (isReadOnly) return;
      const target = editorStore.getEntity(entityId);
      if (!target) return;
      const baseSpline = target.spline ?? createDefaultComponent('spline').spline!;
      const nextSpline = addSplineControlPoint({ ...baseSpline, enabled: true }, worldPt);
      commitEntityPatchAction(
        entityId,
        { spline: nextSpline },
        {
          label: `Add Spline Point (${target.name})`,
          dirtyFlags: ['MeshDirty'],
          componentKey: 'spline',
          history: undoHistory,
        },
      );
      setHistoryVersion((v) => v + 1);
      appendLog('INFO', 'Spline', `Added control point [${worldPt.join(', ')}] to ${target.name}`);
    },
    [isReadOnly, undoHistory, appendLog],
  );

  const handleGreyboxExtrude = useCallback(
    (entityId: string, deltaY: number) => {
      if (isReadOnly) return;
      const target = editorStore.getEntity(entityId);
      if (!target) return;
      const updated = applyGreyboxFaceExtrude(target, deltaY, deltaY < 0 ? 0.15 : 0);
      commitEntityPatchAction(
        entityId,
        {
          transform: updated.transform,
          greybox: updated.greybox,
        },
        {
          label: `Greybox Extrude ${target.name}`,
          dirtyFlags: ['TransformDirty'],
          componentKey: 'greybox',
          history: undoHistory,
        },
      );
      handleSelectEntity(entityId, false);
      setHistoryVersion((v) => v + 1);
      appendLog('INFO', 'Greybox', `Extruded ${target.name} (${deltaY > 0 ? '+' : ''}${deltaY}m)`);
    },
    [isReadOnly, undoHistory, handleSelectEntity, appendLog],
  );

  const swapSides = Boolean(workspaceSettings.swapSidePanels);
  const hudInsets = useMemo(
    () => {
      const leftSideWidth = swapSides
        ? (showInspector ? workspaceSettings.rightWidth + 8 : 8)
        : (showHierarchy ? workspaceSettings.leftWidth + 8 : 8);
      const rightSideWidth = swapSides
        ? (showHierarchy ? workspaceSettings.leftWidth + 8 : 8)
        : (showInspector ? workspaceSettings.rightWidth + 8 : 8);
      return {
        top: 8,
        left: leftSideWidth,
        right: rightSideWidth,
        bottom: showBottomDock ? bottomDockActualHeight + 8 : 8,
      };
    },
    [swapSides, showHierarchy, workspaceSettings.leftWidth, showInspector, workspaceSettings.rightWidth, showBottomDock, bottomDockActualHeight],
  );

  const snapSettings = useMemo(
    () => ({
      enabled: Boolean(workspaceSettings.snapEnabled),
      translate: workspaceSettings.translationSnap ?? 0.5,
      rotateDeg: workspaceSettings.rotationSnapDeg ?? 15,
      scale: workspaceSettings.scaleSnap ?? 0.1,
    }),
    [
      workspaceSettings.snapEnabled,
      workspaceSettings.translationSnap,
      workspaceSettings.rotationSnapDeg,
      workspaceSettings.scaleSnap,
    ],
  );

  const handleUpdateNavSettings = useCallback(
    (patch: Partial<CameraNavigationSettings>) =>
      setNavSettings((prev) => ({ ...prev, ...patch })),
    [],
  );

  const handleRuntimeEnvSample = useCallback(
    (hours: number, phase: EnvironmentPhase) => setRuntimeEnvHud({ hours, phase }),
    [],
  );

  const handleRightMouseChange = useCallback((held: boolean) => {
    rightMouseHeldRef.current = held;
  }, []);

  const handleCursorWorldMove = useCallback(
    (pos: [number, number, number] | null) =>
      liveSyncRef.current?.sendPresence({ cursorWorldPos: pos }),
    [],
  );

  const handleToggleUiEditor = useCallback(() => {
    setUiEditorActive((v) => !v);
  }, []);

  const handleSceneLoadRequest = useCallback(
    (sceneTarget: string) => {
      if (sceneTarget.startsWith('additive:')) {
        const layerRaw = sceneTarget.slice('additive:'.length).trim();
        const filename = layerRaw.endsWith('.orvexscene') ? layerRaw : `${layerRaw}.orvexscene`;
        fetch(`/api/scene?filename=${encodeURIComponent(filename)}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            const loaded = data?.scene as SceneDocument | undefined;
            if (!loaded) return;
            editorStore.setScene(
              (prev) => additiveSceneMgrRef.current.mergeLayer(prev, filename, loaded),
              { dirtyFlags: ['HierarchyDirty', 'SceneReset'], dirtyEntityId: '*' },
            );
            appendLog('INFO', 'C# Script', `Additive scene layer merged: ${filename}`);
          })
          .catch(() => appendLog('WARN', 'C# Script', `Failed additive load for ${filename}`));
        return;
      }
      const target = sceneTarget.endsWith('.orvexscene')
        ? sceneTarget
        : `${sceneTarget}.orvexscene`;
      setPlayState('edit');
      loadSceneByName(target);
      appendLog('INFO', 'C# Script', `SceneManager.LoadScene switched to ${target}`);
    },
    [loadSceneByName, appendLog, setPlayState],
  );

  if (appScreen === 'hub') {
    return (
      <ProjectHub
        onOpenProject={handleOpenProjectFromHub}
        activeProjectRoot={activeProjectRoot}
        onResumeActiveEditor={activeProjectRoot ? () => setAppScreen('editor') : undefined}
      />
    );
  }

  return (
    <div
      className={`h-screen w-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden orvex-scale-${workspaceSettings.fontScale}`}
      data-play-state={playState}
      data-view-mode={viewMode}
      data-nav-mode={navMode}
      data-projection-mode={projectionMode}
      data-entity-count={sceneDoc.entities.length}
      data-time-of-day={displayedTimeHours.toFixed(2)}
      data-env-phase={displayedPhase}
      data-layout-preset={workspaceSettings.layoutPreset}
      data-reduced-motion={workspaceSettings.reducedMotion ? 'true' : 'false'}
    >
      <Toolbar
        projectName={projectConfig.name}
        sceneName={sceneDoc.sceneName}
        isCoreMode={isCoreMode}
        playState={playState}
        viewMode={viewMode}
        gizmoOp={gizmoOp}
        gizmoSpace={gizmoSpace}
        showGrid={showGrid}
        workspaceSettings={workspaceSettings}
        navMode={navMode}
        projectionMode={projectionMode}
        isDirty={isDirty}
        canUndo={undoHistory.canUndo()}
        canRedo={undoHistory.canRedo()}
        timeOfDayHours={displayedTimeHours}
        phaseName={displayedPhase}
        liveSyncConnected={liveSyncConnected}
        remotePeers={remotePeers}
        liveSyncLocks={liveSyncLocks}
        localClientId={localClientId}
        localDisplayName={localDisplayName}
        onChangeDisplayName={(name) => {
          setLocalDisplayName(name);
          liveSyncRef.current?.setDisplayName(name);
        }}
        onFocusPeerEntity={(entityId) => {
          handleSelectEntity(entityId, false);
          setFocusSignal((n) => n + 1);
        }}
        terrainActive={Boolean(terrainBrush.enabled)}
        hasTerrainEntity={hasTerrainEntity}
        onToggleTerrainQuick={handleToggleTerrainQuick}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenLightingDebugger={() => setLightingDebuggerOpen(true)}
        onOpenAiCopilot={() => setAiCopilotOpen(true)}
        onOpenCloudStore={() => setCloudStoreOpen(true)}
        onOpenCSharpIde={() => handleChangeBottomTab('csharp')}
        onCreateQuickEntity={(preset) => handleCreateEntity(preset)}
        onOpenDockTab={(tab) => handleChangeBottomTab(tab)}
        debugMode={debugMode}
        snapEnabled={Boolean(workspaceSettings.snapEnabled)}
        pivotMode={pivotMode}
        onChangePivotMode={setPivotMode}
        onChangeDebugMode={setDebugMode}
        onToggleSnap={() =>
          handleUpdateWorkspaceSettings({ snapEnabled: !workspaceSettings.snapEnabled })
        }
        onOpenProjectHub={() => {
          setPlayState('edit');
          setRuntimeEnvHud(null);
          setTimelinePreviewActive(false);
          setAppScreen('hub');
        }}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onExportGame={handleOpenExportModal}
        onNewScene={handleNewScene}
        onSaveScene={() => handleSaveScene()}
        onLoadScene={() => loadSceneByName(activeSceneFilename)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onChangeGizmoOp={setGizmoOp}
        onToggleGizmoSpace={() => setGizmoSpace((s) => (s === 'world' ? 'local' : 'world'))}
        onToggleGrid={() => setShowGrid((g) => !g)}
        onChangeViewMode={setViewMode}
        onChangeNavMode={setNavMode}
        onToggleProjectionMode={() =>
          setProjectionMode((m) => (m === 'perspective' ? 'ortho' : 'perspective'))
        }
        onTriggerCameraCommand={handleTriggerCameraCommand}
        onFocusSelected={() => setFocusSignal((n) => n + 1)}
        onToggleFullscreen={handleToggleFullscreen}
        onTogglePlayStop={handleTogglePlayStop}
        onTogglePauseResume={handleTogglePauseResume}
        onStepFrame={handleStepFrame}
        onRewindFrame={handleRewindFrame}
        onSelectLayoutPreset={handleSelectLayoutPreset}
        onUpdateWorkspaceSettings={handleUpdateWorkspaceSettings}
        onCaptureScreenshot={() => {
          setScreenshotSignal((n) => n + 1);
          appendLog('INFO', 'Viewport', 'Captured PNG Viewport Screenshot');
        }}
        onSpawnCsgOrKitbash={handleSpawnCsgOrKitbash}
        systemMode={workspaceSettings.systemMode ?? 'Scene'}
        onSelectSystemMode={handleSelectSystemMode}
        uiEditorActive={uiEditorActive}
        onToggleUiEditor={() => {
          setUiEditorActive((prev) => {
            const next = !prev;
            if (next) {
              handleUpdateWorkspaceSettings({ showUiOverlay: true });
            }
            return next;
          });
        }}
        measureMode={measureMode}
        onToggleMeasureMode={() => setMeasureMode((v) => !v)}
        onGenerateDungeon={handleGenerateDungeon}
        netRoomId={netRoomId}
        netConnected={netConnected}
        netPeerCount={netPeerCount}
        onJoinNetRoom={handleJoinNetRoom}
        onLeaveNetRoom={handleLeaveNetRoom}
        onOpenDevConsole={() => setDevConsoleOpen((o) => !o)}
        onBookmarkCommand={(slot, mode) =>
          setCameraBookmarkCommand({ slot, mode, token: Date.now() + Math.random() })
        }
        budgetWarning={budgetWarningHud}
        onOpenSceneDiff={() => setSceneDiffOpen(true)}
        onOpenPieMenu={() =>
          setPieMenuState({
            open: true,
            x: lastPointerPosRef.current.x,
            y: lastPointerPosRef.current.y,
          })
        }
        prefabStageAssetPath={workspaceSettings.prefabStageAssetPath ?? null}
        onSavePrefabStage={handleSavePrefabStage}
        onExitPrefabStage={handleExitPrefabStage}
        sculptModeActive={sculptModeActive}
        onToggleSculptMode={() => setSculptModeActive((v) => !v)}
        splineEditModeActive={Boolean(workspaceSettings.splineEditModeActive)}
        onToggleSplineEditMode={() =>
          handleUpdateWorkspaceSettings({
            splineEditModeActive: !(workspaceSettings.splineEditModeActive ?? false),
          })
        }
        greyboxFaceEditActive={Boolean(workspaceSettings.greyboxFaceEditActive)}
        onToggleGreyboxFaceEdit={() =>
          handleUpdateWorkspaceSettings({
            greyboxFaceEditActive: !(workspaceSettings.greyboxFaceEditActive ?? false),
          })
        }
      />

      <main
        className={`relative flex-1 min-h-0 overflow-hidden bg-[#111113] ${
          playState === 'play'
            ? 'orvex-play-frame'
            : playState === 'paused'
            ? 'orvex-pause-frame'
            : ''
        }`}
        onPointerMove={(e) => {
          lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
        }}
      >
        {/* Full-bleed 3D Viewport Layer */}
        <div className="absolute inset-0">
          <EditorErrorBoundary scope="3D Viewport" onExportEmergencyScene={handleExportEmergencyScene}>
          <Viewport3D
            sceneDoc={sceneDoc}
            selectedId={selectedId}
            selectedIds={selectedIds}
            playState={playState}
            viewMode={viewMode}
            stepSignal={stepSignal}
            rewindSignal={rewindSignal}
            focusSignal={focusSignal}
            gizmoOp={gizmoOp}
            gizmoSpace={gizmoSpace}
            showGrid={showGrid}
            timelinePreviewTime={timelinePreviewActive ? timelineScrubTime : null}
            overlayFlags={overlayFlags}
            onToggleOverlayFlag={handleToggleOverlayFlag}
            navSettings={navSettings}
            onUpdateNavSettings={handleUpdateNavSettings}
            navMode={navMode}
            projectionMode={projectionMode}
            cameraCommand={cameraCommand}
            terrainBrush={terrainBrush}
            debugMode={debugMode}
            debugRay={debugRay}
            netEngine={netEngineRef.current}
            voxelBakeSignal={voxelBakeSignal}
            onNetSnapshotsSample={setNetSnapshots}
            cameraSequencerCuts={cameraSequencerCuts}
            showOnionSkin={showOnionSkin}
            hudInsets={hudInsets}
            snapSettings={snapSettings}
            onTerrainHeightmapChange={handleTerrainHeightmapChange}
            onTerrainSplatChange={handleTerrainSplatChange}
            onTerrainExtraSplatChange={handleTerrainExtraSplatChange}
            onTerrainHolesChange={handleTerrainHolesChange}
            onTerrainFoliageChange={handleTerrainFoliageChange}
            onViewportAssetDrop={handleViewportAssetDrop}
            onHudButtonClick={handleHudButtonClick}
            hotReloadSignal={hotReloadSignal}
            onTelemetrySample={handleTelemetrySample}
            csharpRuntime={csharpRuntime}
            onSelectEntity={handleSelectEntity}
            onTransformCommit={handleTransformCommit}
            onRuntimeEnvSample={handleRuntimeEnvSample}
            onConsoleLog={appendLog}
            onRightMouseChange={handleRightMouseChange}
            remotePeers={remotePeers}
            localClientId={localClientId}
            onCursorWorldMove={handleCursorWorldMove}
            showUiOverlay={workspaceSettings.showUiOverlay ?? true}
            uiEditorActive={uiEditorActive}
            onToggleUiEditor={handleToggleUiEditor}
            screenshotSignal={screenshotSignal}
            onUpdateUiElementOffset={handleUpdateUiElementOffset}
            onUpdateUiElementRect={handleUpdateUiElementRect}
            onCreateUiWidget={handleCreateUiWidget}
            onAudioRuntimeReady={setAudioRuntimeInstance}
            onSceneLoadRequest={handleSceneLoadRequest}
            onPauseRuntime={() => setPlayState('paused')}
            measureMode={measureMode}
            netClient={netClientRef.current}
            quadSplitView={Boolean(workspaceSettings.quadSplitView)}
            clearanceGaugeVisible={Boolean(workspaceSettings.clearanceGaugeVisible)}
            isolatedEntityId={workspaceSettings.isolatedEntityId ?? null}
            isolatedIds={isolatedIds}
            layerVisibilityMask={workspaceSettings.layerVisibilityMask ?? -1}
            layerLockMask={workspaceSettings.layerLockMask ?? 0}
            pivotMode={pivotMode}
            cursor3D={cursor3D}
            simTimeScale={simTimeScale}
            onCollisionEvents={handleCollisionEvents}
            cameraBookmarkCommand={cameraBookmarkCommand}
            cameraBookmarks={workspaceSettings.cameraBookmarks}
            onSaveCameraBookmark={handleSaveCameraBookmark}
            safeFrameGuide={workspaceSettings.safeFrameGuide ?? 'None'}
            colorblindMode={workspaceSettings.colorblindMode ?? 'None'}
            showTelemetryHeatmap={Boolean(workspaceSettings.showTelemetryHeatmap)}
            photoModeOpen={photoModeOpen}
            onClosePhotoMode={() => setPhotoModeOpen(false)}
            sculptModeActive={sculptModeActive}
            splineEditModeActive={Boolean(workspaceSettings.splineEditModeActive)}
            greyboxFaceEditActive={Boolean(workspaceSettings.greyboxFaceEditActive)}
            onSplinePointAdd={handleSplinePointAdd}
            onGreyboxExtrude={handleGreyboxExtrude}
            onMeshSculptCommit={handleMeshSculptCommit}
            devicePreviewPreset={workspaceSettings.devicePreviewPreset ?? 'Desktop'}
            safeAreaPreview={Boolean(workspaceSettings.safeAreaPreview)}
            showTouchControls={Boolean(workspaceSettings.showTouchControls)}
            timelineFps={timelineFps}
            loopIn={loopIn}
            loopOut={loopOut}
            steppedInterval={steppedInterval}
            animLodEnabled={animLodEnabled}
            onRegisterStudioBridge={handleRegisterStudioBridge}
          />
          </EditorErrorBoundary>
        </div>

        {/* Play Mode Runtime Debug Console (~ Backquote) */}
        {playState !== 'edit' && playConsoleOpen && (
          <div
            data-testid="play-mode-console"
            className="absolute top-12 left-3 right-3 max-w-2xl z-40 rounded-lg bg-zinc-950/95 border border-zinc-700/80 shadow-2xl overflow-hidden text-xs font-mono"
          >
            <div className="flex items-center justify-between px-3 py-1.5 bg-zinc-900 border-b border-zinc-800">
              <span className="font-semibold text-zinc-200">
                Play Mode Console (~ to toggle) · {logs.length} entries
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLogs([])}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px]"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setPlayConsoleOpen(false)}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px]"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="max-h-52 overflow-y-auto p-2 space-y-1 text-[11px]">
              {logs.slice(-40).reverse().map((entry) => (
                <div key={entry.id} className="flex items-start gap-2 text-zinc-300">
                  <span className="text-zinc-500 shrink-0">{entry.timestamp}</span>
                  <span
                    className={`shrink-0 font-semibold ${
                      entry.level === 'ERROR'
                        ? 'text-red-400'
                        : entry.level === 'WARN'
                        ? 'text-amber-300'
                        : 'text-sky-400'
                    }`}
                  >
                    [{entry.category}]
                  </span>
                  <span className="break-words">{entry.message}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Crash Recovery Toast Bar */}
        {recoveryPrompt && (
          <div
            data-testid="crash-recovery-banner"
            className="absolute top-3 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-3 py-2 rounded border border-amber-500/45 bg-zinc-900 shadow-xl text-xs text-zinc-100"
          >
            <span className="text-amber-300 font-semibold">Crash Recovery</span>
            <span className="text-zinc-300">
              Autosaved session found ({recoveryPrompt.entityCount} entities · {new Date(recoveryPrompt.savedAtIso).toLocaleTimeString()})
            </span>
            <button
              type="button"
              onClick={() => {
                handleRestoreRecoveryScene(recoveryPrompt);
                clearDirtyRecoverySession(activeProjectRoot ?? 'default', recoveryPrompt.sceneFilename);
                setRecoveryPrompt(null);
              }}
              className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-[11px]"
            >
              Restore
            </button>
            <button
              type="button"
              onClick={() => {
                clearDirtyRecoverySession(activeProjectRoot ?? 'default', recoveryPrompt.sceneFilename);
                clearRecoverySnapshot(activeProjectRoot ?? 'default', recoveryPrompt.sceneFilename);
                setRecoveryPrompt(null);
              }}
              className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px]"
            >
              Discard
            </button>
          </div>
        )}

        {/* Seam-Docked Panel: World Outliner (Left default or Right when swapped) */}
        {showHierarchy && (
          <>
            <div
              className={`absolute ${swapSides ? 'right-0' : 'left-0'} top-0 z-20 flex flex-col`}
              style={{
                width: `${workspaceSettings.leftWidth}px`,
                bottom: `${sidePanelsBottomPx}px`,
              }}
            >
              <HierarchyPanel
                className="flex-1 w-full h-full"
                entities={sceneDoc.entities}
                selectedId={selectedId}
                selectedIds={selectedIds}
                remotePeers={remotePeers}
                localClientId={localClientId}
                readOnly={isReadOnly}
                width={workspaceSettings.leftWidth}
                onSelect={handleSelectEntity}
                onCreate={handleCreateEntity}
                onDuplicate={handleDuplicateEntity}
                onDelete={handleDeleteEntity}
                onToggleActive={handleToggleEntityActive}
                onToggleLocked={handleToggleEntityLocked}
                onSavePrefab={handleSavePrefab}
                isolatedEntityId={workspaceSettings.isolatedEntityId ?? null}
                isolatedIds={isolatedIds}
                onToggleSoloSelection={handleToggleSoloSelection}
                onToggleIsolate={(id) =>
                  handleUpdateWorkspaceSettings({ isolatedEntityId: id })
                }
                layerVisibilityMask={workspaceSettings.layerVisibilityMask ?? -1}
                onToggleLayerBit={handleToggleLayerBit}
                onSetEntityColor={handleSetEntityColor}
              />
            </div>

            {!swapSides && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize Hierarchy panel"
                data-testid="splitter-left"
                onPointerDown={(e) => startPanelResize('left', e)}
                style={{
                  left: `${workspaceSettings.leftWidth - 2}px`,
                  bottom: `${sidePanelsBottomPx}px`,
                }}
                className="studio-splitter absolute top-0 w-[4px] z-30 cursor-col-resize"
              />
            )}
          </>
        )}

        {/* Seam-Docked Panel: Details / Inspector (Right default or Left when swapped) */}
        {showInspector && (
          <>
            {!swapSides && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize Inspector panel"
                data-testid="splitter-right"
                onPointerDown={(e) => startPanelResize('right', e)}
                style={{
                  right: `${workspaceSettings.rightWidth - 2}px`,
                  bottom: `${sidePanelsBottomPx}px`,
                }}
                className="studio-splitter absolute top-0 w-[4px] z-30 cursor-col-resize"
              />
            )}

            <div
              className={`absolute ${swapSides ? 'left-0' : 'right-0'} top-0 z-20 flex flex-col`}
              style={{
                width: `${workspaceSettings.rightWidth}px`,
                bottom: `${sidePanelsBottomPx}px`,
              }}
            >
              <InspectorPanel
                className="flex-1 w-full h-full"
                entity={selectedEntity}
                allEntities={sceneDoc.entities}
                environment={editorEnv}
                isCoreMode={isCoreMode}
                runtimeTimeOfDayHours={isReadOnly ? runtimeEnvHud?.hours ?? null : null}
                readOnly={isReadOnly}
                width={workspaceSettings.rightWidth}
                activeTab={inspectorTab}
                onChangeTab={setInspectorTab}
                scripts={scripts}
                selectedScriptName={selectedScriptName}
                csharpRuntime={csharpRuntime}
                assetEntries={assetsList}
                jumpToScriptLine={jumpToScriptLine}
                onOpenTimeline={() => handleChangeBottomTab('timeline')}
                onOpenLightingDebugger={() => setLightingDebuggerOpen(true)}
                onOpenCSharpWorkspace={(fn) => {
                  if (fn) setSelectedScriptName(fn);
                  handleChangeBottomTab('csharp');
                }}
                onSelectScriptName={setSelectedScriptName}
                onSaveAndCompileScript={handleSaveAndCompileScript}
                onUpdateEntity={handleUpdateEntity}
                onReparentEntity={handleReparentEntity}
                onUpdateEnvironment={handleUpdateEnvironment}
                terrainBrush={terrainBrush}
                onChangeTerrainBrush={(patch) =>
                  setTerrainBrush((prev) => ({ ...prev, ...patch }))
                }
                onRevertPrefab={handleRevertPrefab}
                prefabOverrides={selectedPrefabOverrides}
                onApplyPrefabOverride={handleApplyPrefabOverride}
                onRevertPrefabOverride={handleRevertPrefabOverride}
                onCreatePrefabVariant={handleCreatePrefabVariant}
                onBakeNavMesh={handleBakeNavMesh}
                onBakeVoxelGi={() => setVoxelBakeSignal((n) => n + 1)}
                onBakeLightmaps={() => { void handleBakeLightmaps(); }}
                onSpawnUiTemplate={handleSpawnUiTemplate}
                selectedIds={selectedIds}
                inspectorLockedEntityId={workspaceSettings.inspectorLockedEntityId ?? null}
                onToggleInspectorLock={(id) =>
                  handleUpdateWorkspaceSettings({ inspectorLockedEntityId: id })
                }
                onBatchTransformOffset={handleBatchTransformOffset}
                onUpdateScene={handleWorkbenchSceneUpdate}
                onToggleSolo={handleToggleSoloSelection}
                isSoloActive={isolatedIds.length > 0}
              />
            </div>
          </>
        )}

        {/* Seam-Docked Bottom Content Drawer Bar (Ctrl+Space) */}
        {showBottomDock && (
          <>
            {!bottomDockCollapsed && !workspaceSettings.dockDetachedPanels && (
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize Bottom Dock"
                data-testid="splitter-bottom"
                onPointerDown={(e) => startPanelResize('bottom', e)}
                style={{ bottom: `${workspaceSettings.bottomHeight - 2}px` }}
                className="studio-splitter absolute left-0 right-0 h-[4px] z-30 cursor-row-resize"
              />
            )}

            <div
              className={
                workspaceSettings.dockDetachedPanels
                  ? 'absolute left-12 right-12 bottom-6 z-30 shadow-2xl'
                  : 'absolute left-0 right-0 bottom-0 z-20'
              }
            >
              <EditorErrorBoundary scope="Bottom Dock" compact onExportEmergencyScene={handleExportEmergencyScene}>
              <BottomDock
                projectConfig={projectConfig}
                isCoreMode={isCoreMode}
                sceneFiles={sceneFiles}
                assetFiles={assetFiles}
                assetsList={assetsList}
                prefabList={prefabList}
                sceneDoc={sceneDoc}
                selectedEntity={selectedEntity}
                allEntities={sceneDoc.entities}
                timelineScrubTime={timelineScrubTime}
                activeTab={bottomTab}
                scripts={scripts}
                selectedScriptName={selectedScriptName}
                jumpToScriptLine={jumpToScriptLine}
                csharpRuntime={csharpRuntime}
                debugSnapshot={debugSnapshot}
                onDebugContinue={handleDebugContinue}
                onDebugStepOver={handleDebugStepOver}
                onDebugStepInto={handleDebugStepInto}
                onDebugStop={handleDebugStop}
                netEngine={netEngineRef.current}
                netSnapshots={netSnapshots}
                onSelectScriptName={setSelectedScriptName}
                onSaveAndCompileScript={handleSaveAndCompileScript}
                onCreateCSharpScript={handleCreateCSharpScript}
                onRenameCSharpScript={handleRenameCSharpScript}
                onDeleteCSharpScript={handleDeleteCSharpScript}
                onAttachScriptToSelected={handleAttachScriptToSelected}
                externalShaderGraph={externalShaderGraph}
                cameraCuts={cameraSequencerCuts}
                showOnionSkin={showOnionSkin}
                onToggleOnionSkin={() => setShowOnionSkin((v) => !v)}
                onChangeCameraCuts={(nextCuts) => {
                  if (isReadOnly) return;
                  undoHistory.pushSnapshot(editorStore.getScene());
                  const cur = editorStore.getScene();
                  editorStore.setScene(
                    {
                      ...cur,
                      cameraSequencerCuts: nextCuts,
                    },
                    { dirtyFlags: ['SceneReset'], dirtyEntityId: '*' },
                  );
                  setHistoryVersion((v) => v + 1);
                }}
                debugRay={debugRay}
                onDebugRayChange={setDebugRay}
                onUpdateScene={handleWorkbenchSceneUpdate}
                onSelectEntity={(id) => handleSelectEntity(id, false)}
                onSendLockAction={(id, lock) => liveSyncRef.current?.sendEntityLock(id, lock)}
                onUpdateSceneDirect={(nextDoc) => {
                  if (isReadOnly) return;
                  undoHistory.pushSnapshot(editorStore.getScene());
                  editorStore.setScene(nextDoc, { dirtyFlags: ['SceneReset'], dirtyEntityId: '*' });
                  setHistoryVersion((v) => v + 1);
                }}
                onLog={appendLog}
                onChangeTab={handleChangeBottomTab}
                onChangeTimelineScrub={(t) => {
                  setTimelinePreviewActive(true);
                  setTimelineScrubTime(t);
                }}
                onUpdateEntity={handleUpdateEntity}
                onGenerateCSharpScript={handleGenerateCSharpAnimationScript}
                onApplyShaderGraphMaterial={handleApplyShaderGraphMaterial}
                viewportTelemetry={viewportTelemetry}
                onApplyQualityPreset={handleApplyQualityPreset}
                onOpenCopilotWithContext={handleOpenCopilotWithContext}
                onAssetsUploaded={(uploaded, warnings) => {
                  refreshAssets();
                  refreshScripts();
                  for (const item of uploaded) {
                    appendLog('INFO', 'Assets', `Imported ${item.name} -> ${item.path}`);
                  }
                  for (const warn of warnings ?? []) {
                    appendLog('WARN', 'Assets', warn);
                  }
                }}
                onSelectScriptDiagnostic={handleSelectScriptDiagnostic}
                onLocateEntity={(entityId) => {
                  handleSelectEntity(entityId, false);
                  setFocusSignal((n) => n + 1);
                }}
                onLocateScript={(filename) => handleSelectScriptDiagnostic(filename, 1)}
                onApplyHealthFix={handleApplyHealthFix}
                onOpenLightingDebugger={() => setLightingDebuggerOpen(true)}
                logs={logs}
                readOnly={isReadOnly}
                height={workspaceSettings.bottomHeight}
                collapsed={bottomDockCollapsed}
                onToggleCollapse={setBottomDockCollapsed}
                onLoadSceneByName={loadSceneByName}
                onSaveSceneAs={(name) => handleSaveScene(name)}
                onSpawnAsset={handleSpawnAsset}
                onInstantiatePrefab={(assetPath) => handleInstantiatePrefab(assetPath)}
                onUpdateProjectName={handleUpdateProjectName}
                onClearLogs={() => setLogs([])}
                lastSavedScene={lastSavedScene}
                projectRoot={activeProjectRoot ?? 'default'}
                activeSceneFilename={activeSceneFilename}
                audioRuntime={audioRuntimeInstance}
                systemsSubTab={systemsSubTab}
                onChangeSystemsSubTab={setSystemsSubTab}
                onRestoreRecoveryScene={handleRestoreRecoveryScene}
                onOpenExportModal={handleOpenExportModal}
                overlayFlags={overlayFlags}
                debugMode={debugMode}
                onChangeDebugMode={setDebugMode}
                onToggleOverlayFlag={handleToggleOverlayFlag}
                onApplyProfilerAction={handleApplyProfilerAction}
                selectedIds={selectedIds}
                workspaceSettings={workspaceSettings}
                onUpdateWorkspaceSettings={handleUpdateWorkspaceSettings}
                onUpdateEnvironment={handleUpdateEnvironment}
                undoTimeline={undoTimeline}
                onJumpToUndoCount={handleJumpToUndoCount}
                onOpenDevConsole={() => setDevConsoleOpen(true)}
                onJoinNetRoom={handleJoinNetRoom}
                onOpenPhotoMode={() => setPhotoModeOpen((v) => !v)}
                detached={Boolean(workspaceSettings.dockDetachedPanels)}
                onToggleDetach={() =>
                  handleUpdateWorkspaceSettings({
                    dockDetachedPanels: !(workspaceSettings.dockDetachedPanels ?? false),
                  })
                }
                playState={playState}
                activeProjectId={activeProjectId}
                isolatedIds={isolatedIds}
                onChangeIsolatedIds={setIsolatedIds}
                layerVisibilityMask={workspaceSettings.layerVisibilityMask ?? -1}
                layerLockMask={workspaceSettings.layerLockMask ?? 0}
                onChangeLayerVisibilityMask={(mask) =>
                  handleUpdateWorkspaceSettings({ layerVisibilityMask: mask })
                }
                onChangeLayerLockMask={(mask) =>
                  handleUpdateWorkspaceSettings({ layerLockMask: mask })
                }
                selectionSets={selectionSets}
                onSaveSelectionSet={handleSaveSelectionSet}
                onRecallSelectionSet={handleRecallSelectionSet}
                onClearSelectionSet={handleClearSelectionSet}
                pivotMode={pivotMode}
                onChangePivotMode={setPivotMode}
                cursor3D={cursor3D}
                onChangeCursor3D={setCursor3D}
                simTimeScale={simTimeScale}
                onChangeSimTimeScale={setSimTimeScale}
                onStepPhysicsOnce={handleStepFrame}
                collisionLog={collisionLog}
                onClearCollisionLog={() => setCollisionLog([])}
                favoriteAssets={favoriteAssets}
                onToggleFavoriteAsset={handleToggleFavoriteAsset}
                onAssetDeleted={(p) => {
                  setFavoriteAssets((prev) => prev.filter((x) => x !== p));
                  void refreshAssets();
                  void refreshScripts();
                }}
                onProjectRestored={() => {
                  void refreshProject();
                  void refreshAssets();
                  void refreshScripts();
                  void loadSceneByName(activeSceneFilename);
                }}
                onPreviewEntity={(updated) => {
                  if (isReadOnly) return;
                  editorStore.updateEntity(updated.id, updated, ['AnimatorDirty', 'TransformDirty']);
                }}
                autoKeyEnabled={autoKeyEnabled}
                onToggleAutoKey={() => setAutoKeyEnabled((v) => !v)}
                timelineFps={timelineFps}
                onChangeTimelineFps={setTimelineFps}
                loopIn={loopIn}
                loopOut={loopOut}
                onChangeLoopRange={(inSec, outSec) => {
                  setLoopIn(inSec);
                  setLoopOut(outSec);
                }}
                steppedInterval={steppedInterval}
                onChangeSteppedInterval={setSteppedInterval}
                onCaptureEntityBones={handleCaptureEntityBones}
                requestGpuSnapshot={handleRequestGpuSnapshot}
                onPurgeGpuCache={handlePurgeGpuCache}
                animLodEnabled={animLodEnabled}
                onToggleAnimLod={setAnimLodEnabled}
              />
              </EditorErrorBoundary>
            </div>
          </>
        )}
      </main>

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        actions={commandActions}
        entities={sceneDoc.entities}
        onSelectAndFocusEntity={(id) => {
          handleSelectEntity(id, false);
          setFocusSignal((n) => n + 1);
        }}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        workspaceSettings={workspaceSettings}
        onUpdateWorkspaceSettings={handleUpdateWorkspaceSettings}
        navSettings={navSettings}
        onUpdateNavSettings={(patch) => setNavSettings((prev) => ({ ...prev, ...patch }))}
        environment={editorEnv}
        isCoreMode={isCoreMode}
        onUpdateEnvironment={(patch) => handleUpdateEnvironment(patch)}
        onChangeLightingMode={handleChangeLightingMode}
      />

      <LightingDebuggerModal
        open={lightingDebuggerOpen}
        onClose={() => setLightingDebuggerOpen(false)}
        environment={editorEnv}
        isCoreMode={isCoreMode}
        telemetry={viewportTelemetry}
        debugMode={debugMode}
        onChangeDebugMode={setDebugMode}
        onChangeLightingMode={handleChangeLightingMode}
      />

      <ExportBuildModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        projectConfig={projectConfig}
        sceneFiles={sceneFiles}
        activeSceneFilename={activeSceneFilename}
        onExported={(msg: string) => appendLog('INFO', 'Export', msg)}
      />

      <RuntimeDevConsole
        open={devConsoleOpen}
        onClose={() => setDevConsoleOpen(false)}
        onExecuteAction={handleExecuteDevConsoleAction}
      />

      <AICopilotModal
        open={aiCopilotOpen}
        onClose={() => setAiCopilotOpen(false)}
        sceneDoc={sceneDoc}
        selectedEntity={selectedEntity}
        initialMode={copilotInitialMode}
        initialPrompt={copilotInitialPrompt}
        onApplyQualityPreset={handleApplyQualityPreset}
        onAddEntities={handleAddAiEntities}
        onApplyShaderGraph={handleApplyAiShaderGraph}
        onSaveScript={(filename, content) => {
          handleSaveAndCompileScript(filename, content);
          setSelectedScriptName(filename);
          setInspectorTab('script');
        }}
        onAssetsCreated={() => {
          refreshAssets();
          refreshProject();
        }}
      />

      <CloudStoreModal
        open={cloudStoreOpen}
        onClose={() => setCloudStoreOpen(false)}
        sceneDoc={sceneDoc}
        activeSceneFilename={activeSceneFilename}
        readOnly={isReadOnly}
        onRestoreScene={handleRestoreCloudScene}
        onAssetsInstalled={() => {
          refreshAssets();
          refreshProject();
        }}
        onLog={appendLog}
      />

      <SceneDiffModal
        open={sceneDiffOpen}
        onClose={() => setSceneDiffOpen(false)}
        localScene={sceneDoc}
        baselineScene={lastSavedScene}
        baselineLabel="Last Saved Disk Scene"
        onApplyMergedScene={(merged) => {
          if (isReadOnly) return;
          undoHistory.pushSnapshot(sceneDoc);
          editorStore.setScene(merged, { dirtyFlags: ['SceneReset'], dirtyEntityId: '*' });
          setHistoryVersion((v) => v + 1);
          appendLog('INFO', 'SceneDiff', 'Merged scene diff changes into working scene');
        }}
      />

      <ViewportPieMenu
        open={pieMenuState.open}
        position={{ x: pieMenuState.x, y: pieMenuState.y }}
        hasSelection={Boolean(selectedId)}
        sculptActive={sculptModeActive}
        splineActive={Boolean(workspaceSettings.splineEditModeActive)}
        onClose={() => setPieMenuState((p) => ({ ...p, open: false }))}
        onSpawnPreset={(preset) => handleCreateEntity(preset)}
        onChangeGizmo={setGizmoOp}
        onDropToSurface={() => {
          if (!selectedEntity || isReadOnly) return;
          const dropped = dropEntityToSurface(selectedEntity, sceneDoc);
          handleUpdateEntity(dropped);
        }}
        onToggleIsolate={() => {
          if (!selectedId) return;
          handleUpdateWorkspaceSettings({
            isolatedEntityId: workspaceSettings.isolatedEntityId === selectedId ? null : selectedId,
          });
        }}
        onToggleSculpt={() => setSculptModeActive((v) => !v)}
        onToggleSpline={() =>
          handleUpdateWorkspaceSettings({
            splineEditModeActive: !(workspaceSettings.splineEditModeActive ?? false),
          })
        }
      />
    </div>
  );
}
