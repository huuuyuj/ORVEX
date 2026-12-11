import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  Cloud,
  Code2,
  Command,
  Compass,
  Download,
  Eye,
  Focus,
  FolderKanban,
  FolderOpen,
  Grid3x3,
  Languages,
  Layers,
  LayoutGrid,
  Magnet,
  Maximize,
  Maximize2,
  Mountain,
  MousePointer,
  Move,
  Navigation,
  Pause,
  Play,
  Plus,
  Radio,
  Redo2,
  Rewind,
  RotateCcw,
  RotateCw,
  Ruler,
  Save,
  Settings,
  SkipForward,
  Sliders,
  Sparkles,
  Square,
  Undo2,
  Users,
  Video,
} from 'lucide-react';
import {
  CameraNavMode,
  CardinalCameraView,
} from '../engine/cameraNav';
import { EntityCreationPreset } from '../engine/sceneOps';
import {
  CollaboratorPeer,
  EnvironmentPhase,
  GizmoOperation,
  GizmoSpace,
  PlayState,
  SystemWorkspaceMode,
  ViewMode,
  ViewportDebugMode,
  WorkspaceLayoutPreset,
  WorkspaceSettings,
} from '../engine/types';

const ACCENT_SWATCHES = [
  { id: '#3b82f6', label: 'Unity Pro Blue' },
  { id: '#06b6d4', label: 'Studio Cyan' },
  { id: '#10b981', label: 'Emerald' },
  { id: '#8b5cf6', label: 'Violet' },
  { id: '#f59e0b', label: 'Amber' },
] as const;

const QUICK_DEBUG_MODES: ViewportDebugMode[] = [
  'Lit',
  'HDR',
  'Shadow',
  'ShadowCascades',
  'Depth',
  'Lighting',
  'Normal',
  'Roughness',
  'AO',
  'OverdrawHeatmap',
  'Wireframe',
  'PassShadowOnly',
  'PassPostOnly',
];

interface ToolbarProps {
  projectName: string;
  sceneName: string;
  isCoreMode?: boolean;
  playState: PlayState;
  viewMode: ViewMode;
  gizmoOp: GizmoOperation;
  gizmoSpace: GizmoSpace;
  showGrid: boolean;
  workspaceSettings: WorkspaceSettings;
  navMode: CameraNavMode;
  projectionMode: 'perspective' | 'ortho';
  isDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  timeOfDayHours: number;
  phaseName: EnvironmentPhase;
  liveSyncConnected?: boolean;
  remotePeers?: CollaboratorPeer[];
  liveSyncLocks?: Record<string, { clientId: string; displayName: string; lockedAt: number }>;
  localClientId?: string;
  localDisplayName?: string;
  onChangeDisplayName?: (name: string) => void;
  onFocusPeerEntity?: (entityId: string) => void;
  terrainActive?: boolean;
  hasTerrainEntity?: boolean;
  onToggleTerrainQuick?: () => void;
  onOpenSettings?: () => void;
  onOpenLightingDebugger?: () => void;
  onOpenAiCopilot?: () => void;
  onOpenCloudStore?: () => void;
  onOpenCSharpIde?: () => void;
  onCreateQuickEntity?: (preset: EntityCreationPreset) => void;
  onOpenDockTab?: (tab: 'assets' | 'csharp' | 'timeline' | 'shader' | 'profiler' | 'console' | 'workbench') => void;
  debugMode?: ViewportDebugMode;
  snapEnabled?: boolean;
  onChangeDebugMode?: (mode: ViewportDebugMode) => void;
  onToggleSnap?: () => void;
  onOpenProjectHub?: () => void;
  onOpenCommandPalette?: () => void;
  onExportGame?: () => void;
  onNewScene: () => void;
  onSaveScene: () => void;
  onLoadScene: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onChangeGizmoOp: (op: GizmoOperation) => void;
  onToggleGizmoSpace: () => void;
  onToggleGrid: () => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onChangeNavMode: (mode: CameraNavMode) => void;
  onToggleProjectionMode: () => void;
  onTriggerCameraCommand: (cmd: { type: 'view' | 'frameAll'; view?: CardinalCameraView }) => void;
  onFocusSelected: () => void;
  onToggleFullscreen: () => void;
  onTogglePlayStop: () => void;
  onTogglePauseResume: () => void;
  onStepFrame: () => void;
  onRewindFrame?: () => void;
  onSelectLayoutPreset: (preset: WorkspaceLayoutPreset) => void;
  onUpdateWorkspaceSettings: (patch: Partial<WorkspaceSettings>) => void;
  onCaptureScreenshot?: () => void;
  onSpawnCsgOrKitbash?: (item: { category: 'csg' | 'kitbash' | 'uikit'; id: string }) => void;
  systemMode?: SystemWorkspaceMode;
  onSelectSystemMode?: (mode: SystemWorkspaceMode) => void;
  uiEditorActive?: boolean;
  onToggleUiEditor?: () => void;
  measureMode?: boolean;
  onToggleMeasureMode?: () => void;
  onGenerateDungeon?: () => void;
  netRoomId?: string;
  netConnected?: boolean;
  netPeerCount?: number;
  onJoinNetRoom?: (roomId: string) => void;
  onLeaveNetRoom?: () => void;
}

type UnityMenuId = 'file' | 'edit' | 'gameobject' | 'window' | null;

export const Toolbar: React.FC<ToolbarProps> = ({
  projectName,
  sceneName,
  isCoreMode = false,
  playState,
  viewMode,
  gizmoOp,
  gizmoSpace,
  showGrid,
  workspaceSettings,
  navMode,
  projectionMode,
  isDirty,
  canUndo,
  canRedo,
  timeOfDayHours,
  phaseName,
  liveSyncConnected = false,
  remotePeers = [],
  liveSyncLocks = {},
  localClientId,
  localDisplayName = '',
  onChangeDisplayName,
  onFocusPeerEntity,
  terrainActive = false,
  hasTerrainEntity = false,
  onToggleTerrainQuick,
  onOpenSettings,
  onOpenLightingDebugger,
  onOpenAiCopilot,
  onOpenCloudStore,
  onOpenCSharpIde,
  onCreateQuickEntity,
  onOpenDockTab,
  debugMode = 'Lit',
  snapEnabled = false,
  onChangeDebugMode,
  onToggleSnap,
  onOpenProjectHub,
  onOpenCommandPalette,
  onExportGame,
  onNewScene,
  onSaveScene,
  onLoadScene,
  onUndo,
  onRedo,
  onChangeGizmoOp,
  onToggleGizmoSpace,
  onToggleGrid,
  onChangeViewMode,
  onChangeNavMode,
  onToggleProjectionMode,
  onTriggerCameraCommand,
  onFocusSelected,
  onToggleFullscreen,
  onTogglePlayStop,
  onTogglePauseResume,
  onStepFrame,
  onRewindFrame,
  onSelectLayoutPreset,
  onUpdateWorkspaceSettings,
  onCaptureScreenshot,
  onSpawnCsgOrKitbash,
  systemMode = 'Scene',
  onSelectSystemMode,
  uiEditorActive = false,
  onToggleUiEditor,
  measureMode = false,
  onToggleMeasureMode,
  onGenerateDungeon,
  netRoomId = 'arena-1',
  netConnected = false,
  netPeerCount = 0,
  onJoinNetRoom,
  onLeaveNetRoom,
}) => {
  const isRuntime = playState !== 'edit';
  const isPaused = playState === 'paused';
  const lang = workspaceSettings.language === 'vi' ? 'vi' : 'en';
  const tr = (en: string, vi: string) => (lang === 'vi' ? vi : en);
  const showUiOverlay = workspaceSettings.showUiOverlay ?? true;
  const [openMenu, setOpenMenu] = useState<UnityMenuId>(null);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [collabMenuOpen, setCollabMenuOpen] = useState(false);
  const [studioMenuOpen, setStudioMenuOpen] = useState(false);
  const [viewPopoverPos, setViewPopoverPos] = useState<{ top: number; left: number }>({
    top: 82,
    left: 16,
  });
  const [nameDraft, setNameDraft] = useState(localDisplayName);
  const [roomDraft, setRoomDraft] = useState(netRoomId);
  const menuBarRef = useRef<HTMLDivElement | null>(null);
  const workspaceMenuRef = useRef<HTMLDivElement | null>(null);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const collabMenuRef = useRef<HTMLDivElement | null>(null);
  const studioMenuRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!viewMenuOpen) return;
    const updatePos = () => {
      const el = viewMenuRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const popWidth = 176;
      const left = Math.min(Math.max(8, rect.right - popWidth), Math.max(8, window.innerWidth - popWidth - 8));
      const top = Math.min(rect.bottom + 6, Math.max(8, window.innerHeight - 240));
      setViewPopoverPos({ top, left });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    return () => window.removeEventListener('resize', updatePos);
  }, [viewMenuOpen]);

  useEffect(() => {
    setNameDraft(localDisplayName);
  }, [localDisplayName]);

  useEffect(() => {
    if (!openMenu && !workspaceMenuOpen && !viewMenuOpen && !collabMenuOpen && !studioMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuBarRef.current && !menuBarRef.current.contains(target)) {
        setOpenMenu(null);
      }
      if (workspaceMenuRef.current && !workspaceMenuRef.current.contains(target)) {
        setWorkspaceMenuOpen(false);
      }
      if (viewMenuRef.current && !viewMenuRef.current.contains(target)) {
        setViewMenuOpen(false);
      }
      if (collabMenuRef.current && !collabMenuRef.current.contains(target)) {
        setCollabMenuOpen(false);
      }
      if (studioMenuRef.current && !studioMenuRef.current.contains(target)) {
        setStudioMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setWorkspaceMenuOpen(false);
        setViewMenuOpen(false);
        setCollabMenuOpen(false);
        setStudioMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu, workspaceMenuOpen, viewMenuOpen, collabMenuOpen, studioMenuOpen]);

  const peerCount = Math.max(remotePeers.length, liveSyncConnected ? 1 : 0);

  return (
    <header
      data-ui-capture="true"
      className="flex flex-col border-b border-zinc-800 bg-zinc-950 shrink-0 select-none relative z-30"
    >
      {/* Row 1: Unity Top Menu Bar + Studio Services */}
      <div className="h-9 px-3 flex items-center justify-between gap-3 border-b border-zinc-800/80 bg-zinc-950">
        {/* Left: Brand + Unity Menus */}
        <div className="flex items-center gap-2 min-w-0 shrink-0" ref={menuBarRef}>
          <div className="flex items-center gap-2 shrink-0">
            <div
              className="w-6 h-6 rounded flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--orvex-accent, #3b82f6) 16%, transparent)',
                borderColor: 'color-mix(in srgb, var(--orvex-accent, #3b82f6) 42%, transparent)',
              }}
            >
              <svg
                viewBox="0 0 24 24"
                className="w-3.5 h-3.5"
                style={{ color: 'var(--orvex-accent, #3b82f6)' }}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2 20 6.5v11L12 22 4 17.5v-11Z" />
                <path d="M12 22V12m0 0 8-5.5M12 12 4 6.5" />
              </svg>
            </div>
            <span className="text-[13px] font-bold tracking-tight text-zinc-100 whitespace-nowrap shrink-0">
              ORVEX
            </span>
          </div>

          {onOpenProjectHub && (
            <button
              type="button"
              data-testid="open-hub-btn"
              onClick={onOpenProjectHub}
              title="Return to ORVEX Project Hub"
              className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <FolderKanban className="w-3 h-3 text-blue-400" aria-hidden="true" />
              <span>Hub</span>
            </button>
          )}

          <span className="h-3.5 w-px bg-zinc-800 shrink-0 hidden sm:inline-block" aria-hidden="true" />

          {/* Unity-style Menu Bar Dropdowns */}
          <nav className="hidden sm:flex items-center gap-0.5 text-[11px] text-zinc-300 relative">
            {/* File Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'file' ? null : 'file'))}
                className={`px-2 py-1 rounded transition-colors ${
                  openMenu === 'file' ? 'bg-zinc-800 text-white' : 'hover:bg-zinc-900 hover:text-white'
                }`}
              >
                File
              </button>
              {openMenu === 'file' && (
                <div className="orvex-modal-enter absolute left-0 mt-1 w-48 rounded-md bg-zinc-900 border border-zinc-700/80 shadow-2xl py-1 z-50 text-xs">
                  <button
                    type="button"
                    disabled={isRuntime}
                    onClick={() => {
                      onNewScene();
                      setOpenMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    New Scene
                  </button>
                  <button
                    type="button"
                    disabled={isRuntime}
                    onClick={() => {
                      onSaveScene();
                      setOpenMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 flex justify-between"
                  >
                    <span>Save Scene</span>
                    <span className="font-mono text-[10px] text-zinc-500">Ctrl+S</span>
                  </button>
                  <button
                    type="button"
                    disabled={isRuntime}
                    onClick={() => {
                      onLoadScene();
                      setOpenMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Reload Active Scene
                  </button>
                  <div className="h-px bg-zinc-800 my-1" />
                  {onExportGame && (
                    <button
                      type="button"
                      disabled={isRuntime}
                      onClick={() => {
                        onExportGame();
                        setOpenMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                    >
                      Build &amp; Export...
                    </button>
                  )}
                  {onOpenProjectHub && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenProjectHub();
                        setOpenMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
                    >
                      Back to Project Hub
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Edit Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'edit' ? null : 'edit'))}
                className={`px-2 py-1 rounded transition-colors ${
                  openMenu === 'edit' ? 'bg-zinc-800 text-white' : 'hover:bg-zinc-900 hover:text-white'
                }`}
              >
                Edit
              </button>
              {openMenu === 'edit' && (
                <div className="orvex-modal-enter absolute left-0 mt-1 w-48 rounded-md bg-zinc-900 border border-zinc-700/80 shadow-2xl py-1 z-50 text-xs">
                  <button
                    type="button"
                    disabled={isRuntime || !canUndo}
                    onClick={() => {
                      onUndo();
                      setOpenMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 flex justify-between"
                  >
                    <span>Undo</span>
                    <span className="font-mono text-[10px] text-zinc-500">Ctrl+Z</span>
                  </button>
                  <button
                    type="button"
                    disabled={isRuntime || !canRedo}
                    onClick={() => {
                      onRedo();
                      setOpenMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 flex justify-between"
                  >
                    <span>Redo</span>
                    <span className="font-mono text-[10px] text-zinc-500">Ctrl+Y</span>
                  </button>
                  <div className="h-px bg-zinc-800 my-1" />
                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenSettings();
                        setOpenMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
                    >
                      Project Settings...
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* GameObject Menu */}
            {onCreateQuickEntity && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'gameobject' ? null : 'gameobject'))}
                  className={`px-2 py-1 rounded transition-colors ${
                    openMenu === 'gameobject' ? 'bg-zinc-800 text-white' : 'hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  GameObject
                </button>
                {openMenu === 'gameobject' && (
                  <div className="orvex-modal-enter absolute left-0 mt-1 w-56 max-h-96 overflow-y-auto rounded-md bg-zinc-900 border border-zinc-700/80 shadow-2xl py-1 z-50 text-xs">
                    {(
                      [
                        { preset: 'Empty', label: tr('Create Empty', 'Tạo Entity Rỗng') },
                        { preset: 'Cube', label: tr('3D Object / Cube', 'Khối 3D / Lập phương') },
                        { preset: 'Sphere', label: tr('3D Object / Sphere', 'Khối 3D / Hình cầu') },
                        { preset: 'Plane', label: tr('3D Object / Plane', 'Mặt phẳng / Plane') },
                        { preset: 'Terrain', label: tr('3D Object / Terrain', 'Địa hình / Terrain') },
                        { preset: 'WaterPlane', label: tr('3D Object / Water', 'Mặt nước / Water') },
                        { preset: 'DirectionalLight', label: tr('Light / Directional Sun', 'Ánh sáng / Mặt trời') },
                        { preset: 'PointLight', label: tr('Light / Point Light', 'Ánh sáng / Đèn điểm') },
                        { preset: 'Camera', label: 'Camera' },
                        { preset: 'UICanvas', label: tr('UI / Canvas (2D HUD)', 'Giao diện 2D / Canvas') },
                        { preset: 'UIButton', label: tr('UI / Button', 'Giao diện / Nút bấm') },
                        { preset: 'UIText', label: tr('UI / Text', 'Giao diện / Văn bản') },
                        { preset: 'UIProgressBar', label: tr('UI / Health Progress Bar', 'Giao diện / Thanh máu') },
                        { preset: 'UIRadialProgress', label: tr('UI / Radial Ring', 'Giao diện / Vòng tròn') },
                        { preset: 'UIDialogueBox', label: tr('UI / Dialogue Box', 'Giao diện / Hộp thoại') },
                        { preset: 'ParticleSystem', label: 'Effects / Particle System' },
                        { preset: 'PostProcessVolume', label: 'Effects / Post-Process Volume' },
                        { preset: 'FluidEmitter', label: 'Physics / 3D Fluid Emitter' },
                        { preset: 'Hitbox', label: 'Combat / Hitbox Volume' },
                        { preset: 'GuardNPC', label: 'Gameplay / Guard NPC (AI)' },
                        { preset: 'HealthPickup', label: 'Gameplay / Health Pickup' },
                        { preset: 'ChestTrigger', label: 'Gameplay / Chest Interactable' },
                        { preset: 'NetEntity', label: 'Multiplayer / Net Entity' },
                      ] as Array<{ preset: EntityCreationPreset; label: string }>
                    ).map((item) => (
                      <button
                        key={item.preset}
                        type="button"
                        disabled={isRuntime}
                        onClick={() => {
                          onCreateQuickEntity(item.preset);
                          setOpenMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                      >
                        {item.label}
                      </button>
                    ))}
                    {onSpawnCsgOrKitbash && (
                      <>
                        <div className="h-px bg-zinc-800 my-1" />
                        <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          {tr('CSG & Kitbash & Kits', 'Kiến trúc CSG & Mẫu HUD')}
                        </div>
                        {(
                          [
                            { category: 'csg', id: 'Stairs', label: tr('CSG / Straight Stairs', 'CSG / Cầu thang thẳng') },
                            { category: 'csg', id: 'SpiralStairs', label: tr('CSG / Spiral Stairs', 'CSG / Cầu thang xoắn') },
                            { category: 'csg', id: 'Arch', label: tr('CSG / Stone Archway', 'CSG / Cổng vòm') },
                            { category: 'kitbash', id: 'ExplosiveBarrel', label: tr('Prop / Explosive Barrel', 'Đạo cụ / Thùng nổ') },
                            { category: 'kitbash', id: 'WoodenCrate', label: tr('Prop / Wooden Crate', 'Đạo cụ / Thùng gỗ') },
                            { category: 'kitbash', id: 'JumpPad', label: tr('Prop / Jump Pad', 'Đạo cụ / Bệ phóng') },
                            { category: 'uikit', id: 'ActionRPG', label: tr('HUD Kit / Action RPG', 'Mẫu HUD / Nhập vai') },
                            { category: 'uikit', id: 'SciFiShooter', label: tr('HUD Kit / Sci-Fi Visor', 'Mẫu HUD / Bắn súng') },
                          ] as Array<{ category: 'csg' | 'kitbash' | 'uikit'; id: string; label: string }>
                        ).map((extra) => (
                          <button
                            key={`${extra.category}-${extra.id}`}
                            type="button"
                            disabled={isRuntime}
                            onClick={() => {
                              onSpawnCsgOrKitbash({ category: extra.category, id: extra.id });
                              setOpenMenu(null);
                            }}
                            className="w-full px-3 py-1.5 text-left text-sky-300 hover:bg-zinc-800 disabled:opacity-40"
                          >
                            {extra.label}
                          </button>
                        ))}
                      </>
                    )}
                    {onGenerateDungeon && (
                      <>
                        <div className="h-px bg-zinc-800 my-1" />
                        <button
                          type="button"
                          disabled={isRuntime}
                          data-testid="generate-dungeon-btn"
                          onClick={() => {
                            onGenerateDungeon();
                            setOpenMenu(null);
                          }}
                          className="w-full px-3 py-1.5 text-left text-emerald-300 hover:bg-zinc-800 disabled:opacity-40"
                        >
                          {tr('Procedural / Generate BSP Dungeon', 'Tạo Hầm Ngục BSP Tự Động')}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Window Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'window' ? null : 'window'))}
                className={`px-2 py-1 rounded transition-colors ${
                  openMenu === 'window' ? 'bg-zinc-800 text-white' : 'hover:bg-zinc-900 hover:text-white'
                }`}
              >
                Window
              </button>
              {openMenu === 'window' && (
                <div className="orvex-modal-enter absolute left-0 mt-1 w-52 rounded-md bg-zinc-900 border border-zinc-700/80 shadow-2xl py-1 z-50 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateWorkspaceSettings({ showHierarchy: !(workspaceSettings.showHierarchy ?? true) });
                      setOpenMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800 flex justify-between"
                  >
                    <span>Hierarchy</span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {(workspaceSettings.showHierarchy ?? true) ? 'Shown' : 'Hidden'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateWorkspaceSettings({ showInspector: !(workspaceSettings.showInspector ?? true) });
                      setOpenMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800 flex justify-between"
                  >
                    <span>Inspector</span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {(workspaceSettings.showInspector ?? true) ? 'Shown' : 'Hidden'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateWorkspaceSettings({ showBottomDock: !(workspaceSettings.showBottomDock ?? true) });
                      setOpenMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800 flex justify-between"
                  >
                    <span>Project &amp; Console Dock</span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {(workspaceSettings.showBottomDock ?? true) ? 'Shown' : 'Hidden'}
                    </span>
                  </button>
                  <div className="h-px bg-zinc-800 my-1" />
                  {onOpenDockTab && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenDockTab('shader');
                          setOpenMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
                      >
                        Shader Graph Editor
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenDockTab('timeline');
                          setOpenMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
                      >
                        Animation Timeline
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenDockTab('profiler');
                          setOpenMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
                      >
                        Rendering Profiler
                      </button>
                    </>
                  )}
                  {onOpenLightingDebugger && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenLightingDebugger();
                        setOpenMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
                    >
                      {isCoreMode ? 'Lighting & Shadow Debugger' : 'Lighting & HDR Debugger'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </nav>
        </div>

        {/* Center: Core Workspace Mode Switcher + Scene Breadcrumb */}
        <div className="hidden md:flex items-center gap-2 min-w-0 overflow-x-auto no-scrollbar">
          {onSelectSystemMode && (
            <div
              data-testid="system-mode-switcher"
              className="flex items-center gap-0.5 bg-zinc-900/90 p-0.5 rounded border border-zinc-800 shrink-0"
            >
              {(
                [
                  { id: 'Scene', label: 'Scene' },
                  { id: 'Assets', label: 'Assets' },
                  { id: 'PhysicsAudio', label: 'Physics & Audio' },
                  { id: 'CSharp', label: 'C# Runtime' },
                  { id: 'BuildIO', label: 'Build & I/O' },
                ] as const
              ).map((m) => {
                const active = systemMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`workspace-mode-${m.id}`}
                    onClick={() => onSelectSystemMode(m.id)}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-zinc-800 text-white border border-zinc-700'
                        : 'text-zinc-400 hover:text-zinc-100 border border-transparent'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          )}
          <div className="hidden 2xl:flex items-center gap-1 text-[11px] font-mono text-zinc-400 truncate max-w-[180px]">
            <span className="truncate text-zinc-200">{sceneName}</span>
            {isDirty && (
              <span
                className="font-semibold"
                style={{ color: 'var(--orvex-accent, #3b82f6)' }}
                title="Unsaved changes"
              >
                *
              </span>
            )}
          </div>
        </div>

        {/* Right: Studio Tools, LiveSync, Workspace, Settings */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenCSharpIde && (
            <button
              type="button"
              data-testid="toolbar-csharp-ide-btn"
              onClick={onOpenCSharpIde}
              title="Open Dedicated C# (.cs) IDE"
              className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded bg-zinc-900 hover:bg-zinc-800 border border-emerald-500/30 text-zinc-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Code2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>C# IDE</span>
            </button>
          )}

          {(onOpenAiCopilot || onOpenCloudStore || onOpenCommandPalette) && (
            <div ref={studioMenuRef} className="relative" data-ui-capture="true">
              <button
                type="button"
                data-testid="studio-services-menu-btn"
                onClick={() => setStudioMenuOpen((o) => !o)}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
                <span>Studio</span>
                <ChevronDown className="w-3 h-3 opacity-70" aria-hidden="true" />
              </button>
              {studioMenuOpen && (
                <div className="absolute right-0 top-full mt-1 w-52 rounded bg-zinc-900 border border-zinc-800 shadow-2xl py-1 text-xs z-50">
                  {onOpenAiCopilot && (
                    <button
                      type="button"
                      data-testid="ai-copilot-btn"
                      disabled={isRuntime}
                      onClick={() => {
                        setStudioMenuOpen(false);
                        onOpenAiCopilot();
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
                      <span>AI Copilot</span>
                    </button>
                  )}
                  {onOpenCloudStore && (
                    <button
                      type="button"
                      data-testid="cloud-store-btn"
                      disabled={isRuntime}
                      onClick={() => {
                        setStudioMenuOpen(false);
                        onOpenCloudStore();
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                    >
                      <Cloud className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                      <span>Cloud &amp; Store</span>
                    </button>
                  )}
                  {onOpenCommandPalette && (
                    <button
                      type="button"
                      data-testid="command-palette-btn"
                      onClick={() => {
                        setStudioMenuOpen(false);
                        onOpenCommandPalette();
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 text-zinc-200 hover:bg-zinc-800"
                    >
                      <span className="flex items-center gap-2">
                        <Command className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                        <span>Command Palette</span>
                      </span>
                      <kbd className="text-[9px] font-mono text-zinc-500 border border-zinc-700 rounded px-1">
                        Ctrl+K
                      </kbd>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Collaborator LiveSync Presence Popover */}
          <div ref={collabMenuRef} className="relative" data-ui-capture="true">
            <button
              type="button"
              data-testid="collab-popover-btn"
              aria-expanded={collabMenuOpen}
              title={
                liveSyncConnected
                  ? `LiveSync connected (${peerCount} active)`
                  : 'LiveSync local / offline'
              }
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setCollabMenuOpen((o) => !o);
              }}
              className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                collabMenuOpen
                  ? 'bg-zinc-800 text-white border-zinc-600'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300'
              }`}
            >
              <Radio
                className={`w-3 h-3 ${liveSyncConnected ? 'text-emerald-400' : 'text-zinc-500'}`}
                aria-hidden="true"
              />
              <span>{liveSyncConnected ? 'Sync' : 'Local'}</span>
              <span className="text-zinc-600">·</span>
              <Users className="w-3 h-3 text-sky-400" aria-hidden="true" />
              <span>{peerCount}</span>
            </button>

            {collabMenuOpen && (
              <div
                data-testid="collab-popover"
                data-ui-capture="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="orvex-modal-enter absolute right-0 mt-1.5 w-72 rounded-lg bg-zinc-900 border border-zinc-700/80 shadow-2xl p-3 space-y-3 z-50 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-400">
                    LiveSync Session
                  </span>
                  <span
                    className={`text-[11px] font-mono ${
                      liveSyncConnected ? 'text-emerald-400' : 'text-zinc-500'
                    }`}
                  >
                    {liveSyncConnected ? 'WebSocket Active' : 'Offline'}
                  </span>
                </div>

                {onChangeDisplayName && (
                  <div className="space-y-1">
                    <span className="block text-[10px] font-semibold text-zinc-500">
                      Your Studio Name
                    </span>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        aria-label="Collaborator Display Name"
                        maxLength={24}
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && nameDraft.trim()) {
                            onChangeDisplayName(nameDraft.trim());
                          }
                        }}
                        className="flex-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-blue-500 min-w-0"
                      />
                      <button
                        type="button"
                        disabled={!nameDraft.trim()}
                        onClick={() => onChangeDisplayName(nameDraft.trim())}
                        className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-medium text-white disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-zinc-500">
                    Connected Peers ({remotePeers.length})
                  </div>
                  {remotePeers.length === 0 ? (
                    <div className="text-[11px] text-zinc-500 py-1">
                      Open a second browser tab to collaborate live.
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {remotePeers.map((peer) => {
                        const isSelf = peer.clientId === localClientId;
                        return (
                          <div
                            key={peer.clientId}
                            className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-zinc-950 border border-zinc-800"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-sm shrink-0"
                                style={{ backgroundColor: peer.color }}
                                aria-hidden="true"
                              />
                              <span className="text-xs text-white truncate">
                                {peer.displayName}
                                {isSelf ? ' (You)' : ''}
                              </span>
                            </div>
                            {!isSelf && peer.selectedEntityId && onFocusPeerEntity ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onFocusPeerEntity(peer.selectedEntityId!);
                                  setCollabMenuOpen(false);
                                }}
                                className="text-[10px] font-mono text-sky-400 hover:underline whitespace-nowrap shrink-0"
                              >
                                Jump
                              </button>
                            ) : (
                              <span className="text-[10px] font-mono text-zinc-500 truncate max-w-[85px]">
                                {peer.sceneName}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {Object.keys(liveSyncLocks).length > 0 && (
                    <div className="pt-1 border-t border-zinc-800/80 flex items-center justify-between text-[10px] font-mono text-zinc-400">
                      <span>Active Entity Locks</span>
                      <span className="text-amber-400">{Object.keys(liveSyncLocks).length}</span>
                    </div>
                  )}

                  {onJoinNetRoom && (
                    <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold text-zinc-400">
                          Multiplayer Netcode (/ws/netcode)
                        </span>
                        <span
                          className={`text-[10px] font-mono ${
                            netConnected ? 'text-emerald-400' : 'text-zinc-500'
                          }`}
                        >
                          {netConnected ? `Joined (${netPeerCount} peers)` : 'Idle'}
                        </span>
                      </div>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          aria-label="Netcode Room ID"
                          maxLength={32}
                          value={roomDraft}
                          onChange={(e) => setRoomDraft(e.target.value)}
                          placeholder="arena-1"
                          className="flex-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-emerald-500 min-w-0"
                        />
                        {netConnected && onLeaveNetRoom ? (
                          <button
                            type="button"
                            onClick={onLeaveNetRoom}
                            className="px-2.5 py-1 rounded bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 text-[11px] font-medium text-red-300 whitespace-nowrap shrink-0"
                          >
                            Leave
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!roomDraft.trim()}
                            onClick={() => onJoinNetRoom(roomDraft.trim())}
                            className="px-2.5 py-1 rounded bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-[11px] font-medium text-emerald-200 disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            Join
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div ref={workspaceMenuRef} className="relative" data-ui-capture="true">
            <button
              type="button"
              data-testid="workspace-menu-btn"
              aria-expanded={workspaceMenuOpen}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setWorkspaceMenuOpen((o) => !o);
              }}
              className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                workspaceMenuOpen
                  ? 'bg-zinc-800 text-white border-zinc-600'
                  : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Layout</span>
            </button>

            {workspaceMenuOpen && (
              <div
                data-testid="workspace-popover"
                data-ui-capture="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="orvex-modal-enter absolute right-0 mt-1.5 w-72 rounded-lg bg-zinc-900 border border-zinc-700/80 shadow-2xl p-3 space-y-3 z-50"
              >
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                    Layout Preset
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['Default', 'Lighting', 'SceneEditing', 'Animation', 'Scripting'] as const).map(
                      (preset) => {
                        const active = workspaceSettings.layoutPreset === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            data-testid={`layout-preset-${preset}`}
                            onClick={() => onSelectLayoutPreset(preset)}
                            className={`px-1.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                              active
                                ? 'text-white border-transparent'
                                : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
                            }`}
                            style={
                              active
                                ? { backgroundColor: 'var(--orvex-accent, #3b82f6)' }
                                : undefined
                            }
                          >
                            {preset === 'SceneEditing' ? 'Scene' : preset}
                          </button>
                        );
                      },
                    )}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                    Panel Visibility
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateWorkspaceSettings({
                          showHierarchy: !(workspaceSettings.showHierarchy ?? true),
                        })
                      }
                      className={`px-2 py-1 rounded border text-left ${
                        workspaceSettings.showHierarchy ?? true
                          ? 'bg-zinc-800 text-white border-zinc-600'
                          : 'bg-zinc-950 text-zinc-500 border-zinc-800'
                      }`}
                    >
                      Hierarchy: {workspaceSettings.showHierarchy ?? true ? 'Shown' : 'Hidden'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateWorkspaceSettings({
                          showInspector: !(workspaceSettings.showInspector ?? true),
                        })
                      }
                      className={`px-2 py-1 rounded border text-left ${
                        workspaceSettings.showInspector ?? true
                          ? 'bg-zinc-800 text-white border-zinc-600'
                          : 'bg-zinc-950 text-zinc-500 border-zinc-800'
                      }`}
                    >
                      Inspector: {workspaceSettings.showInspector ?? true ? 'Shown' : 'Hidden'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateWorkspaceSettings({
                          showBottomDock: !(workspaceSettings.showBottomDock ?? true),
                        })
                      }
                      className={`px-2 py-1 rounded border text-left ${
                        workspaceSettings.showBottomDock ?? true
                          ? 'bg-zinc-800 text-white border-zinc-600'
                          : 'bg-zinc-950 text-zinc-500 border-zinc-800'
                      }`}
                    >
                      Dock: {workspaceSettings.showBottomDock ?? true ? 'Shown' : 'Hidden'}
                    </button>
                    <button
                      type="button"
                      data-testid="toggle-zen-focus"
                      onClick={() =>
                        onUpdateWorkspaceSettings({
                          focusViewport: !(workspaceSettings.focusViewport ?? false),
                        })
                      }
                      className={`px-2 py-1 rounded border text-left ${
                        workspaceSettings.focusViewport
                          ? 'bg-blue-600 text-white border-transparent'
                          : 'bg-zinc-950 text-zinc-300 border-zinc-800'
                      }`}
                    >
                      Zen Focus (Shift+Space)
                    </button>
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                    Accent Color
                  </div>
                  <div className="flex items-center gap-2">
                    {ACCENT_SWATCHES.map((swatch) => {
                      const active =
                        workspaceSettings.accentColor.toLowerCase() === swatch.id.toLowerCase();
                      return (
                        <button
                          key={swatch.id}
                          type="button"
                          title={swatch.label}
                          aria-label={swatch.label}
                          data-testid={`accent-swatch-${swatch.id.replace('#', '')}`}
                          onClick={() =>
                            onUpdateWorkspaceSettings({ accentColor: swatch.id })
                          }
                          className={`w-6 h-6 rounded border-2 transition-transform ${
                            active ? 'border-white scale-110' : 'border-zinc-700 hover:scale-105'
                          }`}
                          style={{ backgroundColor: swatch.id }}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                      Font Scale
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['sm', 'md', 'lg'] as const).map((scale) => {
                        const active = workspaceSettings.fontScale === scale;
                        return (
                          <button
                            key={scale}
                            type="button"
                            data-testid={`font-scale-${scale}`}
                            onClick={() => onUpdateWorkspaceSettings({ fontScale: scale })}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium border uppercase ${
                              active
                                ? 'bg-zinc-800 text-white border-zinc-600'
                                : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
                            }`}
                          >
                            {scale}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="pt-4">
                    <label className="flex items-center gap-1.5 text-[11px] text-zinc-300">
                      <input
                        type="checkbox"
                        checked={Boolean(workspaceSettings.reducedMotion)}
                        onChange={(e) =>
                          onUpdateWorkspaceSettings({ reducedMotion: e.target.checked })
                        }
                      />
                      <span>Reduced Motion</span>
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>

          {onOpenSettings && (
            <button
              type="button"
              data-testid="settings-btn"
              onClick={onOpenSettings}
              title="Open ORVEX Settings Center"
              aria-label="Open Settings"
              className="p-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white shrink-0"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Unity Transform Tools | Centered Play/Pause/Step Bar | Camera & Render Tools */}
      <div className="h-11 px-2 flex items-center justify-between gap-1 bg-zinc-900/95 overflow-x-auto no-scrollbar">
        {/* Left: Scene I/O + Gizmo Tools */}
        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center gap-0.5 bg-zinc-950 p-0.5 rounded-md border border-zinc-800">
            <button
              type="button"
              disabled={isRuntime}
              onClick={onNewScene}
              title="New Scene"
              aria-label="New"
              className="flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded hover:bg-zinc-800 disabled:opacity-40 text-zinc-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3 h-3 text-blue-400" aria-hidden="true" />
              <span className="hidden 2xl:inline">New</span>
            </button>
            <button
              type="button"
              disabled={isRuntime}
              onClick={onSaveScene}
              title="Save Scene (Ctrl+S)"
              className="flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded hover:bg-zinc-800 disabled:opacity-40 text-zinc-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3 h-3 text-zinc-400" aria-hidden="true" />
              <span>Save</span>
            </button>
            <button
              type="button"
              disabled={isRuntime}
              onClick={onLoadScene}
              title="Reload Scene"
              aria-label="Reload"
              className="flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded hover:bg-zinc-800 disabled:opacity-40 text-zinc-300 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3 h-3 text-zinc-400" aria-hidden="true" />
              <span className="hidden 2xl:inline">Reload</span>
            </button>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              disabled={isRuntime || !canUndo}
              onClick={onUndo}
              className="p-1.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-30 text-zinc-300 transition-colors shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
              disabled={isRuntime || !canRedo}
              onClick={onRedo}
              className="p-1.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-30 text-zinc-300 transition-colors shrink-0"
            >
              <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div
            data-testid="gizmo-toolbar"
            className="flex items-center gap-0.5 bg-zinc-950 p-0.5 rounded-md border border-zinc-800 shrink-0"
          >
            {(
              [
                { id: 'select', label: 'Select', short: 'Q', icon: MousePointer },
                { id: 'translate', label: 'Move', short: 'W', icon: Move },
                { id: 'rotate', label: 'Rotate', short: 'E', icon: RotateCw },
                { id: 'scale', label: 'Scale', short: 'R', icon: Maximize2 },
              ] as const
            ).map((tool) => {
              const Icon = tool.icon;
              const active = gizmoOp === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  data-gizmo-op={tool.id}
                  data-active={active ? 'true' : 'false'}
                  disabled={isRuntime}
                  title={`${tool.label} (${tool.short} in Orbit mode)`}
                  onClick={() => onChangeGizmoOp(tool.id)}
                  style={
                    active ? { backgroundColor: 'var(--orvex-accent, #3b82f6)' } : undefined
                  }
                  className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                    active
                      ? 'text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-800/80'
                  }`}
                >
                  <Icon className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden 2xl:inline">{tool.label} ({tool.short})</span>
                  <span className="2xl:hidden">{tool.short}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={isRuntime}
            onClick={onToggleGizmoSpace}
            title="Toggle World / Local Space"
            className="px-1.5 py-1 text-[11px] font-medium rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-zinc-300 transition-colors whitespace-nowrap shrink-0"
          >
            {gizmoSpace === 'world' ? 'Global' : 'Local'}
          </button>

          {onToggleSnap && (
            <button
              type="button"
              disabled={isRuntime}
              onClick={onToggleSnap}
              title="Toggle Transform Grid Snap"
              className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                snapEnabled
                  ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                  : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
              }`}
            >
              <Magnet className="w-3 h-3" aria-hidden="true" />
              <span>Snap</span>
            </button>
          )}

          {onToggleTerrainQuick && (
            <button
              type="button"
              data-testid="terrain-quick-toggle"
              disabled={isRuntime}
              onClick={onToggleTerrainQuick}
              title={
                hasTerrainEntity
                  ? 'Toggle Terrain Sculpt & Foliage Brush'
                  : 'Spawn Terrain & Enable Sculpt Brush'
              }
              className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                terrainActive
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45'
                  : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
              }`}
            >
              <Mountain className="w-3 h-3" aria-hidden="true" />
              <span>Terrain</span>
            </button>
          )}

          {onToggleMeasureMode && (
            <button
              type="button"
              data-testid="measure-tool-toggle"
              disabled={isRuntime}
              onClick={onToggleMeasureMode}
              title={tr('3D Distance & Slope Measure Tool (2-Click)', 'Đo Khoảng Cách & Độ Dốc 3D')}
              className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                measureMode
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/45'
                  : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
              }`}
            >
              <Ruler className="w-3 h-3" aria-hidden="true" />
              <span>Measure</span>
            </button>
          )}
        </div>

        {/* Center: Signature Unity Play / Pause / Step Controls */}
        <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded-md p-0.5 shrink-0 shadow-inner">
          <button
            type="button"
            onClick={onTogglePlayStop}
            className={`flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
              isRuntime
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-blue-600 hover:bg-blue-500 text-white'
            }`}
          >
            {isRuntime ? (
              <>
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                <span>Play</span>
              </>
            )}
          </button>

          {isRuntime && (
            <button
              type="button"
              onClick={onTogglePauseResume}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                isPaused
                  ? 'bg-amber-600 hover:bg-amber-500 text-white'
                  : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-200'
              }`}
            >
              {isPaused ? (
                <>
                  <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>Resume</span>
                </>
              ) : (
                <>
                  <Pause className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>Pause</span>
                </>
              )}
            </button>
          )}

          {isPaused && onRewindFrame && (
            <button
              type="button"
              data-testid="rewind-frame-btn"
              onClick={onRewindFrame}
              title="Rewind 1 replay snapshot back"
              className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded bg-zinc-900 hover:bg-zinc-800 text-sky-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Rewind className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Rewind</span>
            </button>
          )}

          {isPaused && (
            <button
              type="button"
              onClick={onStepFrame}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-200 transition-colors whitespace-nowrap shrink-0"
            >
              <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Step</span>
            </button>
          )}
        </div>

        {/* Right: Scene/Game, Camera Nav, Render Mode, Export, Fullscreen */}
        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center gap-0.5 bg-zinc-950 p-0.5 rounded-md border border-zinc-800 shrink-0">
            <button
              type="button"
              onClick={() => onChangeViewMode('scene')}
              className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'scene'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Eye className="w-3 h-3" aria-hidden="true" />
              <span>Scene</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('game')}
              className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'game'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Video className="w-3 h-3" aria-hidden="true" />
              <span>Game</span>
            </button>
          </div>

          <div className="flex items-center gap-0.5 bg-zinc-950 p-0.5 rounded-md border border-zinc-800 shrink-0">
            <button
              type="button"
              data-testid="nav-mode-orbit"
              onClick={() => onChangeNavMode('orbit')}
              title="Orbit Mode (RMB hold to temporarily Fly WASD)"
              className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                navMode === 'orbit'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Compass className="w-3 h-3" aria-hidden="true" />
              <span>Orbit</span>
            </button>
            <button
              type="button"
              data-testid="nav-mode-fly"
              onClick={() => onChangeNavMode('fly')}
              title="Dedicated Fly Mode (WASD + QE + Shift sprint + Ctrl slow)"
              className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                navMode === 'fly'
                  ? 'bg-blue-600 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Navigation className="w-3 h-3" aria-hidden="true" />
              <span>Fly</span>
            </button>
          </div>

          {/* Camera View Switcher Dropdown */}
          <div ref={viewMenuRef} className="relative" data-ui-capture="true">
            <button
              type="button"
              data-testid="camera-view-menu-btn"
              aria-expanded={viewMenuOpen}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setViewMenuOpen((o) => !o);
              }}
              className="flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 whitespace-nowrap shrink-0"
            >
              <Focus className="w-3 h-3 text-sky-400" aria-hidden="true" />
              <span>{projectionMode === 'ortho' ? 'Ortho' : 'Persp'}</span>
              <ChevronDown className="w-3 h-3 text-zinc-500" aria-hidden="true" />
            </button>
            {viewMenuOpen && (
              <div
                data-testid="camera-view-popover"
                data-ui-capture="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                style={{ top: viewPopoverPos.top, left: viewPopoverPos.left }}
                className="orvex-modal-enter fixed w-44 rounded-lg bg-zinc-900 border border-zinc-700/80 shadow-2xl p-1.5 space-y-1 z-50 text-[11px]"
              >
                <button
                  type="button"
                  data-testid="toggle-projection-btn"
                  onClick={() => {
                    onToggleProjectionMode();
                    setViewMenuOpen(false);
                  }}
                  className="w-full text-left px-2 py-1 rounded hover:bg-zinc-800 text-white font-medium"
                >
                  Switch to {projectionMode === 'perspective' ? 'Orthographic' : 'Perspective'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onFocusSelected();
                    setViewMenuOpen(false);
                  }}
                  className="w-full text-left px-2 py-1 rounded hover:bg-zinc-800 text-zinc-300"
                >
                  Focus Selected (F)
                </button>
                <button
                  type="button"
                  data-testid="frame-all-btn"
                  onClick={() => {
                    onTriggerCameraCommand({ type: 'frameAll' });
                    setViewMenuOpen(false);
                  }}
                  className="w-full text-left px-2 py-1 rounded hover:bg-zinc-800 text-zinc-300"
                >
                  Frame All Scene
                </button>
                <div className="h-px bg-zinc-800 my-1" />
                <div className="grid grid-cols-2 gap-1">
                  {(['front', 'back', 'left', 'right', 'top', 'bottom'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      data-testid={`cardinal-view-${v}`}
                      onClick={() => {
                        onTriggerCameraCommand({ type: 'view', view: v });
                        setViewMenuOpen(false);
                      }}
                      className="px-2 py-1 rounded bg-zinc-950 hover:bg-zinc-800 text-zinc-300 capitalize text-left"
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onTriggerCameraCommand({ type: 'view', view: 'reset' });
                    setViewMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-zinc-800 text-amber-400"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset Camera</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleGrid}
            title={tr('Toggle Editor Grid', 'Bật/tắt lưới không gian')}
            className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              showGrid
                ? 'bg-zinc-800 text-white border-zinc-600'
                : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
            }`}
          >
            <Grid3x3 className="w-3 h-3" aria-hidden="true" />
            <span className="hidden 2xl:inline">Grid</span>
          </button>

          <button
            type="button"
            data-testid="toggle-ui-overlay-btn"
            onClick={() => onUpdateWorkspaceSettings({ showUiOverlay: !showUiOverlay })}
            title={tr('Toggle 2D HUD Overlay in Viewport', 'Hiện/ẩn lớp giao diện 2D HUD')}
            className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              showUiOverlay
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
            }`}
          >
            <Layers className="w-3 h-3" aria-hidden="true" />
            <span>HUD</span>
          </button>

          {onToggleUiEditor && (
            <button
              type="button"
              data-testid="toggle-ui-editor-btn"
              disabled={isRuntime}
              onClick={onToggleUiEditor}
              title={tr('Toggle Direct 2D UI Editor in Viewport', 'Bật/tắt trình sửa UI 2D trực tiếp trong Viewport')}
              className={`flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                uiEditorActive
                  ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400/50'
                  : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3 h-3" aria-hidden="true" />
              <span>UI Edit</span>
            </button>
          )}

          {onCaptureScreenshot && (
            <button
              type="button"
              data-testid="capture-screenshot-btn"
              onClick={onCaptureScreenshot}
              title={tr('Capture High-Res PNG Screenshot', 'Chụp ảnh Viewport PNG nét cao')}
              aria-label={tr('Capture Screenshot', 'Chụp ảnh Viewport')}
              className="flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Camera className="w-3 h-3 text-emerald-400" aria-hidden="true" />
              <span className="hidden 2xl:inline">{tr('SnapShot', 'Chụp ảnh')}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="toggle-language-btn"
            onClick={() =>
              onUpdateWorkspaceSettings({ language: lang === 'en' ? 'vi' : 'en' })
            }
            title={tr('Switch Tooltip Language (EN / VI)', 'Đổi ngôn ngữ gợi ý (EN / VI)')}
            aria-label="Toggle Language EN/VI"
            className="flex items-center gap-1 px-1.5 py-1 text-[11px] font-mono font-semibold rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Languages className="w-3 h-3 text-amber-400" aria-hidden="true" />
            <span>{lang.toUpperCase()}</span>
          </button>

          {onChangeDebugMode && (
            <select
              aria-label="Viewport Debug View"
              value={debugMode}
              onChange={(e) => onChangeDebugMode(e.target.value as ViewportDebugMode)}
              className="bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-[11px] font-mono text-zinc-300 shrink-0"
            >
              {(isCoreMode
                ? QUICK_DEBUG_MODES.filter((m) => m !== 'HDR' && m !== 'AO')
                : QUICK_DEBUG_MODES
              ).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}

          {onOpenLightingDebugger && (
            <button
              type="button"
              data-testid="lighting-debugger-btn"
              onClick={onOpenLightingDebugger}
              title={isCoreMode ? 'Open Lighting & Shadow Debugger' : 'Open Lighting & HDR Debugger'}
              className="hidden sm:flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Sliders className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              <span>{isCoreMode ? 'Lighting' : 'HDR'}</span>
            </button>
          )}

          {onExportGame && (
            <button
              type="button"
              data-testid="export-game-btn"
              disabled={isRuntime}
              onClick={onExportGame}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-zinc-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>Export</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleFullscreen}
            title="Toggle Fullscreen (F11)"
            aria-label="Toggle Fullscreen"
            className="p-1.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white shrink-0"
          >
            <Maximize className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
};
