import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AICopilotModal, GeneratedSceneEntitySpec } from './components/AICopilotModal';
import { CameraSequencerCut } from './components/AnimationTimeline';
import { BottomDock, BottomDockTab } from './components/BottomDock';
import { CloudStoreModal } from './components/CloudStoreModal';
import { CommandPalette, CommandPaletteAction } from './components/CommandPalette';
import { CoreSystemsSubTab } from './components/CoreSystemsPanel';
import { WorkbenchDebugRay } from './components/EngineWorkbenchPanel';
import { ExportBuildModal } from './components/ExportBuildModal';
import { HierarchyPanel } from './components/HierarchyPanel';
import { InspectorPanel } from './components/InspectorPanel';
import { LightingDebuggerModal } from './components/LightingDebuggerModal';
import { ProjectHub } from './components/ProjectHub';
import { SettingsModal } from './components/SettingsModal';
import { Toolbar } from './components/Toolbar';
import { Viewport3D } from './components/Viewport3D';
import { OrvexAudioRuntime } from './engine/audio';
import {
  CameraNavMode,
  CameraNavigationSettings,
  CardinalCameraView,
  createDefaultCameraNavSettings,
} from './engine/cameraNav';
import {
  CSharpDebugSnapshot,
  CSharpDiagnostic,
  CSharpRuntime,
} from './engine/csharpRuntime';
import {
  applyQualityPreset,
  clampEnvironmentSettings,
  createDefaultEnvironmentSettings,
  evaluateEnvironment,
  resolveProjectRenderMode,
} from './engine/environment';
import { LiveSyncStatus, OrvexLiveSyncClient } from './engine/liveSync';
import { bakeNavMesh } from './engine/navMesh';
import { NetEntitySnapshot, ReplicationGraphEngine } from './engine/netcode';
import {
  createPrefabFromEntity,
  instantiatePrefabIntoScene,
  revertPrefabInstance,
} from './engine/prefab';
import {
  KitbashPropKind,
  spawnCsgStructureInScene,
  spawnKitbashPropInScene,
} from './engine/csgBuilder';
import {
  EntityCreationPreset,
  createDefaultComponent,
  createDefaultScene,
  createEntityInScene,
  destroyEntityInScene,
  duplicateEntityInScene,
  generateUuidHex,
  sanitizeEntityData,
  setEntityParentInScene,
} from './engine/sceneOps';
import {
  UiTemplateKitId,
  clampUiElement,
  spawnUiTemplateKit,
} from './engine/uiLayout';
import { compileShaderGraph } from './engine/shaderGraph';
import {
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  TerrainBrushSettings,
  createDefaultTerrainBrushSettings,
} from './engine/terrainBrush';
import {
  ProjectHealthIssue,
  applyHealthFix,
} from './engine/projectHealth';
import {
  SceneRecoverySnapshot,
  saveRecoverySnapshot,
} from './engine/sceneRecovery';
import {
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
  ProjectConfig,
  ProjectHubEntry,
  ProjectRenderMode,
  QualityPreset,
  SceneDocument,
  ScriptAssetFile,
  ShaderGraphDocument,
  SystemWorkspaceMode,
  TerrainFoliageInstance,
  Vec3,
  Vec4,
  ViewMode,
  ViewportDebugMode,
  ViewportTelemetry,
  WorkspaceLayoutPreset,
  WorkspaceSettings,
} from './engine/types';
import { UndoHistory } from './engine/undoHistory';
import type { OverlayVisibilityFlags } from './renderer/lightingOverlays';

const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  layoutPreset: 'Default',
  systemMode: 'Scene',
  accentColor: '#3b82f6',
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
  language: 'en',
  snapEnabled: false,
  translationSnap: 0.5,
  rotationSnapDeg: 15,
  scaleSnap: 0.1,
  leftWidth: 244,
  rightWidth: 324,
  bottomHeight: 176,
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
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(
    DEFAULT_WORKSPACE_SETTINGS,
  );
  const [inspectorTab, setInspectorTab] = useState<'entity' | 'environment' | 'script'>('entity');
  const [bottomTab, setBottomTab] = useState<BottomDockTab>('assets');
  const [systemsSubTab, setSystemsSubTab] = useState<CoreSystemsSubTab>('physicsAudio');
  const [bottomDockCollapsed, setBottomDockCollapsed] = useState<boolean>(false);
  const [audioRuntimeInstance, setAudioRuntimeInstance] = useState<OrvexAudioRuntime | null>(null);
  const [timelineScrubTime, setTimelineScrubTime] = useState<number>(0);
  const [timelinePreviewActive, setTimelinePreviewActive] = useState<boolean>(false);
  const [jumpToScriptLine, setJumpToScriptLine] = useState<{
    filename: string;
    line: number;
    token: number;
  } | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [lightingDebuggerOpen, setLightingDebuggerOpen] = useState<boolean>(false);
  const [aiCopilotOpen, setAiCopilotOpen] = useState<boolean>(false);
  const [cloudStoreOpen, setCloudStoreOpen] = useState<boolean>(false);
  const [rewindSignal, setRewindSignal] = useState<number>(0);
  const [screenshotSignal, setScreenshotSignal] = useState<number>(0);
  const [debugRay, setDebugRay] = useState<WorkbenchDebugRay | null>(null);
  const [voxelBakeSignal, setVoxelBakeSignal] = useState<number>(0);
  const [netSnapshots, setNetSnapshots] = useState<NetEntitySnapshot[]>([]);
  const [debugSnapshot, setDebugSnapshot] = useState<CSharpDebugSnapshot | null>(null);
  const [cameraSequencerCuts, setCameraSequencerCuts] = useState<CameraSequencerCut[]>([]);
  const [externalShaderGraph, setExternalShaderGraph] = useState<ShaderGraphDocument | null>(null);

  const [sceneDoc, setSceneDoc] = useState<SceneDocument>(() => createDefaultScene());
  const [lastSavedScene, setLastSavedScene] = useState<SceneDocument | null>(null);
  const [activeSceneFilename, setActiveSceneFilename] = useState<string>('MainScene.orvexscene');
  const [selectedId, setSelectedId] = useState<string | null>('0000000000000102');
  const [selectedIds, setSelectedIds] = useState<string[]>(['0000000000000102']);
  const [playState, setPlayState] = useState<PlayState>('edit');
  const [viewMode, setViewMode] = useState<ViewMode>('scene');
  const [debugMode, setDebugMode] = useState<ViewportDebugMode>('Lit');
  const [liveSyncConnected, setLiveSyncConnected] = useState<boolean>(false);
  const [remotePeers, setRemotePeers] = useState<CollaboratorPeer[]>([]);
  const [localClientId, setLocalClientId] = useState<string>('');
  const [localDisplayName, setLocalDisplayName] = useState<string>('');
  const [stepSignal, setStepSignal] = useState<number>(0);
  const [focusSignal, setFocusSignal] = useState<number>(0);
  const [gizmoOp, setGizmoOp] = useState<GizmoOperation>('translate');
  const [gizmoSpace, setGizmoSpace] = useState<GizmoSpace>('world');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [isDirty, setIsDirty] = useState<boolean>(false);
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
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);

  const rightMouseHeldRef = useRef<boolean>(false);
  const terrainStrokePreSnapshotRef = useRef<SceneDocument | null>(null);
  const dragResizeCleanupRef = useRef<(() => void) | null>(null);
  const liveSyncRef = useRef<OrvexLiveSyncClient | null>(null);
  const lastRemoteSceneRef = useRef<SceneDocument | null>(null);
  const lastRemotePlayStateRef = useRef<PlayState | null>(null);
  const undoHistory = useMemo(() => new UndoHistory(60), []);
  const csharpRuntime = useMemo(() => new CSharpRuntime(), []);
  const netEngineRef = useRef<ReplicationGraphEngine>(new ReplicationGraphEngine());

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
  const [prefabList, setPrefabList] = useState<Array<{ name: string; assetPath: string }>>([]);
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
          setAssetsList(data.assets as AssetEntry[]);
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
  }, []);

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
            setSceneDoc(loadedDoc);
            setLastSavedScene(loadedDoc);
            setActiveSceneFilename(data.filename || filename);
            const preferred =
              data.scene.entities.find((e: EntityData) => e.name === 'Directional Light') ??
              data.scene.entities[0];
            const firstId = preferred?.id ?? null;
            setSelectedId(firstId);
            setSelectedIds(firstId ? [firstId] : []);
            setIsDirty(false);
            appendLog('INFO', 'SceneSerializer', `Loaded ${data.filename || filename}`);
          }
        })
        .catch(() => {
          appendLog('WARN', 'SceneSerializer', `Could not load ${filename}; using active scene`);
        });
    },
    [activeRenderMode, appendLog, undoHistory],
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
      setSceneDoc(createDefaultScene(mode));
      setIsDirty(false);
      setProjectConfig((prev) => ({
        ...prev,
        name: entry.name,
        template: entry.template,
        renderMode: mode,
      }));
      setActiveProjectRoot(entry.projectPath);
      setAppScreen('editor');
      appendLog('INFO', 'Project', `Opened project '${entry.name}' (${mode})`);
    },
    [csharpRuntime, undoHistory, appendLog],
  );

  const applySceneMutation = useCallback(
    (updater: (prev: SceneDocument) => SceneDocument) => {
      setSceneDoc((prev) => {
        undoHistory.pushSnapshot(prev);
        return updater(prev);
      });
      setHistoryVersion((v) => v + 1);
      setIsDirty(true);
    },
    [undoHistory],
  );

  const handleUndo = useCallback(() => {
    if (playState !== 'edit') return;
    const prev = undoHistory.undo(sceneDoc);
    if (prev) {
      setSceneDoc(prev);
      setHistoryVersion((v) => v + 1);
      setIsDirty(true);
      appendLog('INFO', 'Editor', 'Undo last edit');
    }
  }, [playState, undoHistory, sceneDoc, appendLog]);

  const handleRedo = useCallback(() => {
    if (playState !== 'edit') return;
    const next = undoHistory.redo(sceneDoc);
    if (next) {
      setSceneDoc(next);
      setHistoryVersion((v) => v + 1);
      setIsDirty(true);
      appendLog('INFO', 'Editor', 'Redo edit');
    }
  }, [playState, undoHistory, sceneDoc, appendLog]);

  const handleSaveScene = useCallback(
    (targetFilename?: string) => {
      const filename = targetFilename || activeSceneFilename;
      const payload: SceneDocument = {
        ...sceneDoc,
        version: Math.max(3, sceneDoc.version ?? 3),
        sceneName: filename.replace(/\.orvexscene$/i, ''),
        environment: clampEnvironmentSettings({
          ...sceneDoc.environment,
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
            setSceneDoc(payload);
            setLastSavedScene(payload);
            setIsDirty(false);
            refreshProject();
            appendLog('INFO', 'SceneSerializer', `Saved ${data.filename} to disk`);
          } else {
            appendLog('ERROR', 'SceneSerializer', 'Failed to save scene');
          }
        })
        .catch(() => appendLog('ERROR', 'SceneSerializer', 'Network error saving scene'));
    },
    [activeSceneFilename, activeRenderMode, sceneDoc, refreshProject, appendLog],
  );

  const isReadOnly = playState !== 'edit';

  const handleSelectEntity = useCallback((id: string | null, additive = false) => {
    if (!id) {
      setSelectedId(null);
      setSelectedIds([]);
      return;
    }
    if (additive) {
      setSelectedIds((prev) => {
        const exists = prev.includes(id);
        const next = exists ? prev.filter((item) => item !== id) : [...prev, id];
        setSelectedId(next.length > 0 ? next[next.length - 1] : null);
        return next;
      });
    } else {
      setSelectedId(id);
      setSelectedIds([id]);
    }
  }, []);

  const handleNewScene = () => {
    if (isReadOnly) return;
    const fresh = createDefaultScene(activeRenderMode);
    undoHistory.pushSnapshot(sceneDoc);
    setSceneDoc(fresh);
    setHistoryVersion((v) => v + 1);
    setSelectedId('0000000000000102');
    setSelectedIds(['0000000000000102']);
    setIsDirty(true);
    appendLog('INFO', 'Editor', `Created new empty ${activeRenderMode} scene`);
  };

  const handleCreateEntity = (preset: EntityCreationPreset, parentId?: string | null) => {
    if (isReadOnly) return;
    const { scene, createdId } = createEntityInScene(sceneDoc, {
      name: preset === 'Empty' ? 'Entity' : preset,
      parentId,
      preset,
    });
    undoHistory.pushSnapshot(sceneDoc);
    setSceneDoc(scene);
    setHistoryVersion((v) => v + 1);
    setIsDirty(true);
    if (createdId) handleSelectEntity(createdId, false);
    appendLog('INFO', 'Scene', `Created ${preset} entity`);
  };

  const handleDuplicateEntity = useCallback(
    (id: string) => {
      if (isReadOnly) return;
      const { scene, duplicatedRootId } = duplicateEntityInScene(sceneDoc, id);
      undoHistory.pushSnapshot(sceneDoc);
      setSceneDoc(scene);
      setHistoryVersion((v) => v + 1);
      setIsDirty(true);
      if (duplicatedRootId) handleSelectEntity(duplicatedRootId, false);
      appendLog('INFO', 'Scene', 'Duplicated entity subtree');
    },
    [isReadOnly, sceneDoc, undoHistory, appendLog, handleSelectEntity],
  );

  const handleDeleteEntity = useCallback(
    (id: string) => {
      if (isReadOnly) return;
      applySceneMutation((prev) => destroyEntityInScene(prev, id));
      setSelectedId((curr) => (curr === id ? null : curr));
      setSelectedIds((prev) => prev.filter((item) => item !== id));
      appendLog('INFO', 'Scene', 'Deleted entity');
    },
    [isReadOnly, applySceneMutation, appendLog],
  );

  const handleUpdateEntity = (updated: EntityData) => {
    if (isReadOnly) return;
    applySceneMutation((prev) => ({
      ...prev,
      entities: prev.entities.map((e) => (e.id === updated.id ? updated : e)),
    }));
  };

  const handleReparentEntity = (childId: string, newParentId: string | null) => {
    if (isReadOnly) return;
    applySceneMutation((prev) => setEntityParentInScene(prev, childId, newParentId));
    appendLog('INFO', 'Hierarchy', 'Updated entity parent');
  };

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

  const handleUpdateEnvironment = useCallback(
    (
      patchOrUpdater:
        | Partial<EnvironmentSettings>
        | ((prev: EnvironmentSettings) => EnvironmentSettings),
    ) => {
      if (isReadOnly) return;
      applySceneMutation((prev) => {
        const base = clampEnvironmentSettings({
          ...prev.environment,
          renderMode: activeRenderMode,
        });
        const nextEnv =
          typeof patchOrUpdater === 'function'
            ? patchOrUpdater(base)
            : { ...base, ...patchOrUpdater };
        return {
          ...prev,
          environment: clampEnvironmentSettings({
            ...nextEnv,
            renderMode: activeRenderMode,
          }),
        };
      });
    },
    [isReadOnly, activeRenderMode, applySceneMutation],
  );

  const handleTransformCommit = useCallback(
    (
      entityId: string,
      position: [number, number, number],
      rotation: [number, number, number],
      scale: [number, number, number],
    ) => {
      if (isReadOnly) return;
      applySceneMutation((prev) => ({
        ...prev,
        entities: prev.entities.map((e) =>
          e.id === entityId ? { ...e, transform: { position, rotation, scale } } : e,
        ),
      }));
    },
    [isReadOnly, applySceneMutation],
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
      setSceneDoc(nextScene);
      setHistoryVersion((v) => v + 1);
      setIsDirty(true);
      if (createdId) setSelectedId(createdId);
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
      setSceneDoc(nextScene);
      setHistoryVersion((v) => v + 1);
      setIsDirty(true);
      if (createdId) setSelectedId(createdId);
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
      setSceneDoc(nextScene);
      setHistoryVersion((v) => v + 1);
      setIsDirty(true);
      if (createdId) setSelectedId(createdId);
      appendLog('INFO', 'Assets', `Spawned AudioSource for ${assetPath}`);
      return;
    }

    if (/\.(png|jpg|jpeg|webp|tga|hdr|exr)$/i.test(lower)) {
      const selected = sceneDoc.entities.find((e) => e.id === selectedId);
      if (selected?.meshRenderer) {
        handleUpdateEntity({
          ...selected,
          meshRenderer: {
            ...selected.meshRenderer,
            albedoTexturePath: normalizedAssetPath,
            albedoColor: [1, 1, 1, 1],
          },
        });
        appendLog('INFO', 'Assets', `Assigned texture ${assetPath} to ${selected.name}`);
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
    setSceneDoc(nextScene);
    setHistoryVersion((v) => v + 1);
    setIsDirty(true);
    if (createdId) setSelectedId(createdId);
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
      return;
    }
    const client = new OrvexLiveSyncClient({
      onStatus: (status: LiveSyncStatus) => {
        setLiveSyncConnected(status === 'connected');
      },
      onPeersChange: (peers) => {
        setRemotePeers(peers);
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
        setSceneDoc(normalized);
      },
      onRemoteEntityPatch: (entityId, patch) => {
        setSceneDoc((prev) => {
          const nextDoc: SceneDocument = {
            ...prev,
            entities: prev.entities.map((e) =>
              e.id === entityId ? sanitizeEntityData({ ...e, ...patch }) : e,
            ),
          };
          lastRemoteSceneRef.current = nextDoc;
          return nextDoc;
        });
      },
      onRemotePlayState: (nextPlay) => {
        lastRemotePlayStateRef.current = nextPlay;
        setPlayState(nextPlay);
      },
    });
    liveSyncRef.current = client;
    setLocalClientId(client.getClientId());
    setLocalDisplayName(client.getDisplayName());
    client.connect();
    return () => {
      client.dispose();
      if (liveSyncRef.current === client) {
        liveSyncRef.current = null;
      }
      setLiveSyncConnected(false);
      setRemotePeers([]);
    };
  }, [appScreen]);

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
    setSceneDoc((prev) => {
      if (prev.environment?.renderMode === activeRenderMode) return prev;
      return {
        ...prev,
        environment: clampEnvironmentSettings({
          ...prev.environment,
          renderMode: activeRenderMode,
        }),
      };
    });
  }, [activeRenderMode]);

  useEffect(() => {
    if (appScreen !== 'editor' || playState !== 'edit' || !isDirty) return;
    const intervalSec = workspaceSettings.autoSaveIntervalSec ?? 15;
    if (intervalSec <= 0) return;
    const timer = window.setInterval(() => {
      saveRecoverySnapshot(activeProjectRoot ?? 'default', activeSceneFilename, sceneDoc);
      handleSaveScene();
    }, intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [
    appScreen,
    playState,
    isDirty,
    workspaceSettings.autoSaveIntervalSec,
    handleSaveScene,
    activeProjectRoot,
    sceneDoc,
    activeSceneFilename,
  ]);

  useEffect(() => {
    return () => {
      dragResizeCleanupRef.current?.();
      dragResizeCleanupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const validIds = new Set(sceneDoc.entities.map((e) => e.id));
    if (selectedId !== null && !validIds.has(selectedId)) {
      setSelectedId(null);
    }
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [selectedId, sceneDoc.entities]);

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
      tab === 'csharp' ||
      tab === 'systems' ||
      tab === 'shader' ||
      tab === 'profiler' ||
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
        bottomHeight: Math.max(prev.bottomHeight, tab === 'csharp' ? 330 : 270),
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
      undoHistory.pushSnapshot(sceneDoc);
      setSceneDoc(snapshot.scene);
      setActiveSceneFilename(snapshot.sceneFilename);
      setHistoryVersion((v) => v + 1);
      setIsDirty(true);
      appendLog(
        'INFO',
        'Recovery',
        `Restored recovery snapshot '${snapshot.sceneFilename}' (${snapshot.scene.entities.length} entities).`,
      );
    },
    [isReadOnly, sceneDoc, undoHistory, appendLog],
  );

  const handleTriggerCameraCommand = useCallback(
    (cmd: { type: 'view' | 'frameAll'; view?: CardinalCameraView }) => {
      setCameraCommand({ ...cmd, token: Date.now() + Math.random() });
    },
    [],
  );

  const handleTerrainHeightmapChange = useCallback(
    (entityId: string, heightmap: number[], commitUndo?: boolean) => {
      if (isReadOnly) return;
      if (!commitUndo) {
        if (!terrainStrokePreSnapshotRef.current) {
          terrainStrokePreSnapshotRef.current = sceneDoc;
        }
        setSceneDoc((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.id === entityId && e.meshRenderer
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
          ),
        }));
        setIsDirty(true);
      } else {
        const pre = terrainStrokePreSnapshotRef.current ?? sceneDoc;
        undoHistory.pushSnapshot(pre);
        terrainStrokePreSnapshotRef.current = null;
        setSceneDoc((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.id === entityId && e.meshRenderer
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
          ),
        }));
        setHistoryVersion((v) => v + 1);
        setIsDirty(true);
      }
    },
    [isReadOnly, sceneDoc, undoHistory],
  );

  const handleTerrainSplatChange = useCallback(
    (entityId: string, splat: number[], commitUndo?: boolean) => {
      if (isReadOnly) return;
      if (!commitUndo) {
        if (!terrainStrokePreSnapshotRef.current) {
          terrainStrokePreSnapshotRef.current = sceneDoc;
        }
        setSceneDoc((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.id === entityId && e.meshRenderer
              ? { ...e, meshRenderer: { ...e.meshRenderer, splatmapWeights: splat } }
              : e,
          ),
        }));
        setIsDirty(true);
      } else {
        const pre = terrainStrokePreSnapshotRef.current ?? sceneDoc;
        undoHistory.pushSnapshot(pre);
        terrainStrokePreSnapshotRef.current = null;
        setSceneDoc((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.id === entityId && e.meshRenderer
              ? { ...e, meshRenderer: { ...e.meshRenderer, splatmapWeights: splat } }
              : e,
          ),
        }));
        setHistoryVersion((v) => v + 1);
        setIsDirty(true);
      }
    },
    [isReadOnly, sceneDoc, undoHistory],
  );

  const handleTerrainFoliageChange = useCallback(
    (entityId: string, foliage: TerrainFoliageInstance[], commitUndo?: boolean) => {
      if (isReadOnly) return;
      if (!commitUndo) {
        if (!terrainStrokePreSnapshotRef.current) {
          terrainStrokePreSnapshotRef.current = sceneDoc;
        }
        setSceneDoc((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.id === entityId && e.meshRenderer
              ? { ...e, meshRenderer: { ...e.meshRenderer, foliageInstances: foliage } }
              : e,
          ),
        }));
        setIsDirty(true);
      } else {
        const pre = terrainStrokePreSnapshotRef.current ?? sceneDoc;
        undoHistory.pushSnapshot(pre);
        terrainStrokePreSnapshotRef.current = null;
        setSceneDoc((prev) => ({
          ...prev,
          entities: prev.entities.map((e) =>
            e.id === entityId && e.meshRenderer
              ? { ...e, meshRenderer: { ...e.meshRenderer, foliageInstances: foliage } }
              : e,
          ),
        }));
        setHistoryVersion((v) => v + 1);
        setIsDirty(true);
      }
    },
    [isReadOnly, sceneDoc, undoHistory],
  );

  const handleSavePrefab = useCallback(
    (entityId: string) => {
      if (isReadOnly) return;
      const prefab = createPrefabFromEntity(sceneDoc, entityId);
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
            setSceneDoc((prev) => ({
              ...prev,
              entities: prev.entities.map((e) =>
                e.id === entityId
                  ? {
                      ...e,
                      prefabRef: {
                        prefabAssetPath: assetPath,
                        prefabName: prefab.name,
                        sourceEntityId: entityId,
                      },
                    }
                  : e,
              ),
            }));
            refreshAssets();
            appendLog('INFO', 'Prefab', `Saved prefab '${prefab.name}' (${assetPath})`);
          }
        })
        .catch(() => appendLog('ERROR', 'Prefab', 'Failed to save prefab'));
    },
    [isReadOnly, sceneDoc, refreshAssets, appendLog],
  );

  const handleInstantiatePrefab = useCallback(
    (assetPath: string, worldPosition?: Vec3) => {
      if (isReadOnly) return;
      fetch(`/api/prefab?path=${encodeURIComponent(assetPath)}`)
        .then((res) => res.json())
        .then((data) => {
          const prefab = data?.prefab as PrefabDocument | undefined;
          if (!prefab) return;
          let spawnedRoot: string | null = null;
          applySceneMutation((prev) => {
            const resScene = instantiatePrefabIntoScene(prev, prefab, assetPath, worldPosition);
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
          applySceneMutation((prev) => revertPrefabInstance(prev, entityId, prefab));
          appendLog('INFO', 'Prefab', `Reverted prefab overrides for ${target.name}`);
        })
        .catch(() => {});
    },
    [isReadOnly, sceneDoc.entities, applySceneMutation, appendLog],
  );

  const handleBakeNavMesh = useCallback(() => {
    const baked = bakeNavMesh(sceneDoc);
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
  }, [sceneDoc, applySceneMutation, appendLog]);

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
        const target = sceneDoc.entities.find((e) => e.id === payload.targetEntityId);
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
      handleSpawnAsset(payload.path);
    },
    [isReadOnly, handleInstantiatePrefab, handleUpdateEnvironment, sceneDoc.entities, appendLog],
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
      undoHistory.pushSnapshot(sceneDoc);
      setSceneDoc(normalized);
      setHistoryVersion((v) => v + 1);
      if (sceneName) {
        setActiveSceneFilename(
          sceneName.endsWith('.orvexscene') ? sceneName : `${sceneName}.orvexscene`,
        );
      }
      const firstId = normalized.entities[0]?.id ?? null;
      setSelectedId(firstId);
      setSelectedIds(firstId ? [firstId] : []);
      setIsDirty(true);
      appendLog('INFO', 'Cloud Vault', `Restored snapshot '${label}'`);
    },
    [isReadOnly, activeRenderMode, undoHistory, sceneDoc, appendLog],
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
    const { scene, createdId } = createEntityInScene(sceneDoc, {
      name: 'Terrain',
      preset: 'Terrain',
    });
    undoHistory.pushSnapshot(sceneDoc);
    setSceneDoc(scene);
    setHistoryVersion((v) => v + 1);
    setIsDirty(true);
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
      void document.exitFullscreen?.();
    } else {
      void document.documentElement.requestFullscreen?.();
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

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!isReadOnly) handleSaveScene();
        return;
      }

      if (isReadOnly) return;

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
  ]);

  const editorEnv =
    sceneDoc.environment ?? createDefaultEnvironmentSettings(activeRenderMode);
  const editorEnvEval = evaluateEnvironment(editorEnv);
  const displayedTimeHours =
    isReadOnly && runtimeEnvHud ? runtimeEnvHud.hours : editorEnv.timeOfDayHours;
  const displayedPhase =
    isReadOnly && runtimeEnvHud ? runtimeEnvHud.phase : editorEnvEval.phaseName;

  const selectedEntity = sceneDoc.entities.find((e) => e.id === selectedId) ?? null;
  const hasTerrainEntity = sceneDoc.entities.some((e) => e.meshRenderer?.meshType === 'Terrain');
  const overlayFlags: OverlayVisibilityFlags = {
    showLightRanges: workspaceSettings.showLightRanges,
    showShadowFrustums: workspaceSettings.showShadowFrustums,
    showProbeGrid: workspaceSettings.showProbeGrid,
    showNavMesh: Boolean(workspaceSettings.showNavMesh),
    showAudioZones: Boolean(workspaceSettings.showAudioZones),
    showVolumes: workspaceSettings.showVolumes ?? true,
    showVoxelGi: Boolean(workspaceSettings.showVoxelGi),
    showHitboxes: workspaceSettings.showHitboxes ?? true,
    showNetGhosts: workspaceSettings.showNetGhosts ?? true,
  };
  void historyVersion;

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
    ],
    [
      playState,
      isReadOnly,
      isCoreMode,
      navMode,
      projectionMode,
      workspaceSettings.focusViewport,
      handleSaveScene,
      handleTriggerCameraCommand,
      handleToggleFullscreen,
      handleSelectLayoutPreset,
      handleApplyQualityPreset,
      handleChangeBottomTab,
    ],
  );

  const showHierarchy = !workspaceSettings.focusViewport && (workspaceSettings.showHierarchy ?? true);
  const showInspector = !workspaceSettings.focusViewport && (workspaceSettings.showInspector ?? true);
  const showBottomDock =
    !workspaceSettings.focusViewport && (workspaceSettings.showBottomDock ?? true);
  const bottomDockActualHeight = bottomDockCollapsed ? 36 : workspaceSettings.bottomHeight;
  const sidePanelsBottomPx = showBottomDock ? bottomDockActualHeight + 20 : 10;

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
      />

      <main className="relative flex-1 min-h-0 overflow-hidden bg-zinc-950">
        {/* Full-bleed 3D Viewport Layer */}
        <div className="absolute inset-0">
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
            onUpdateNavSettings={(patch) => setNavSettings((prev) => ({ ...prev, ...patch }))}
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
            hudInsets={{
              top: 10,
              left: showHierarchy ? workspaceSettings.leftWidth + 20 : 12,
              right: showInspector ? workspaceSettings.rightWidth + 20 : 12,
              bottom: showBottomDock ? bottomDockActualHeight + 20 : 12,
            }}
            snapSettings={{
              enabled: Boolean(workspaceSettings.snapEnabled),
              translate: workspaceSettings.translationSnap ?? 0.5,
              rotateDeg: workspaceSettings.rotationSnapDeg ?? 15,
              scale: workspaceSettings.scaleSnap ?? 0.1,
            }}
            onTerrainHeightmapChange={handleTerrainHeightmapChange}
            onTerrainSplatChange={handleTerrainSplatChange}
            onTerrainFoliageChange={handleTerrainFoliageChange}
            onViewportAssetDrop={handleViewportAssetDrop}
            onHudButtonClick={handleHudButtonClick}
            onTelemetrySample={setViewportTelemetry}
            csharpRuntime={csharpRuntime}
            onSelectEntity={handleSelectEntity}
            onTransformCommit={handleTransformCommit}
            onRuntimeEnvSample={(hours, phase) => setRuntimeEnvHud({ hours, phase })}
            onConsoleLog={appendLog}
            onRightMouseChange={(held) => {
              rightMouseHeldRef.current = held;
            }}
            remotePeers={remotePeers}
            localClientId={localClientId}
            onCursorWorldMove={(pos) =>
              liveSyncRef.current?.sendPresence({ cursorWorldPos: pos })
            }
            showUiOverlay={workspaceSettings.showUiOverlay ?? true}
            screenshotSignal={screenshotSignal}
            onUpdateUiElementOffset={handleUpdateUiElementOffset}
            onAudioRuntimeReady={setAudioRuntimeInstance}
            onSceneLoadRequest={(sceneTarget) => {
              const target = sceneTarget.endsWith('.orvexscene')
                ? sceneTarget
                : `${sceneTarget}.orvexscene`;
              setPlayState('edit');
              loadSceneByName(target);
              appendLog('INFO', 'C# Script', `SceneManager.LoadScene switched to ${target}`);
            }}
          />
        </div>

        {/* Floating Left Glass Panel: Hierarchy */}
        {showHierarchy && (
          <>
            <div
              className="absolute left-2.5 top-2.5 z-20 flex flex-col"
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
                onSavePrefab={handleSavePrefab}
              />
            </div>

            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize Hierarchy panel"
              data-testid="splitter-left"
              onPointerDown={(e) => startPanelResize('left', e)}
              style={{
                left: `${workspaceSettings.leftWidth + 8}px`,
                bottom: `${sidePanelsBottomPx}px`,
              }}
              className="absolute top-2.5 w-1.5 z-30 cursor-col-resize bg-transparent hover:bg-blue-500/40 rounded-full transition-colors"
            />
          </>
        )}

        {/* Floating Right Glass Panel: Inspector */}
        {showInspector && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize Inspector panel"
              data-testid="splitter-right"
              onPointerDown={(e) => startPanelResize('right', e)}
              style={{
                right: `${workspaceSettings.rightWidth + 8}px`,
                bottom: `${sidePanelsBottomPx}px`,
              }}
              className="absolute top-2.5 w-1.5 z-30 cursor-col-resize bg-transparent hover:bg-blue-500/40 rounded-full transition-colors"
            />

            <div
              className="absolute right-2.5 top-2.5 z-20 flex flex-col"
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
                onBakeNavMesh={handleBakeNavMesh}
                onBakeVoxelGi={() => setVoxelBakeSignal((n) => n + 1)}
                onSpawnUiTemplate={handleSpawnUiTemplate}
              />
            </div>
          </>
        )}

        {/* Floating Bottom Glass Panel: Project / Console / C# IDE / Timeline / Shader / Profiler */}
        {showBottomDock && (
          <>
            {!bottomDockCollapsed && (
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize Bottom Dock"
                data-testid="splitter-bottom"
                onPointerDown={(e) => startPanelResize('bottom', e)}
                style={{ bottom: `${workspaceSettings.bottomHeight + 8}px` }}
                className="absolute left-2.5 right-2.5 h-1.5 z-30 cursor-row-resize bg-transparent hover:bg-blue-500/40 rounded-full transition-colors"
              />
            )}

            <div className="absolute left-2.5 right-2.5 bottom-2.5 z-20">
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
                onChangeCameraCuts={setCameraSequencerCuts}
                debugRay={debugRay}
                onDebugRayChange={setDebugRay}
                onUpdateScene={handleWorkbenchSceneUpdate}
                onSelectEntity={(id) => handleSelectEntity(id, false)}
                onSendLockAction={(id, lock) => liveSyncRef.current?.sendEntityLock(id, lock)}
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
              />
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

      <AICopilotModal
        open={aiCopilotOpen}
        onClose={() => setAiCopilotOpen(false)}
        sceneDoc={sceneDoc}
        selectedEntity={selectedEntity}
        onAddEntities={handleAddAiEntities}
        onApplyShaderGraph={handleApplyAiShaderGraph}
        onSaveScript={(filename, content) => {
          handleSaveAndCompileScript(filename, content);
          setSelectedScriptName(filename);
          setInspectorTab('script');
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
    </div>
  );
}
