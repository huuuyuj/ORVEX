import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Box,
  CheckCircle2,
  Compass,
  Cpu,
  History,
  Layers,
  Network,
  Play,
  Plus,
  RefreshCw,
  Ruler,
  Search,
  Sliders,
  Spline,
  Sparkles,
  Terminal,
  Trash2,
  Users,
} from 'lucide-react';
import { runOffThreadMeshOptimization } from '../../engine/assets/assetWorker';
import {
  advanceQuestObjective,
  applyGamepadDeadzone,
  buildHlodClustersFromScene,
  computeAudioMixerEffectiveGains,
  createDefaultAudioMixer,
  dispatchEventChannels,
  LootTableEntry,
  packTextureAtlasShelf,
  projectMinimapMarkers,
  rollWeightedLootTable,
  STUDIO_50_FEATURES,
  STUDIO_EXTENSIONS,
} from '../../engine/systems/packs/gameplayUpgradePack';
import { createEntityInScene, generateUuidHex } from '../../engine/scene/sceneOps';
import {
  applyGreyboxExtrudeScale,
  buildSplineRibbonMesh,
  computeMultiEntityCentroid,
  computePrefabVisualDiff,
  createComponentPresetRecord,
  createDefaultCollisionMatrix,
  dropEntityToSurface,
  evaluate2DDirectionalBlendTree,
  evaluateFCurveTrack,
  evaluateStructuralStressCollapse,
  LutPresetId,
  parseCubeLutText,
  stepDynamicResolutionScale,
  StructuralChunkNode,
  toggleCollisionLayerPair,
} from '../../engine/systems/packs/studioUpgradePack';
import {
  EntityData,
  EnvironmentSettings,
  EventChannelConfig,
  FCurveTrackDef,
  PrefabDocument,
  QuestNodeConfig,
  SceneDocument,
  StudioAudioMixerConfig,
  Vec3,
  ViewportDebugMode,
  ViewportTelemetry,
  WorkspaceSettings,
} from '../../engine/core/types';

type StudioTab = 'render' | 'level' | 'animPhysics' | 'gameplayAudio' | 'perfNet' | 'catalog';

interface LobbyRoomEntry {
  roomId: string;
  roomName: string;
  sceneName: string;
  peerCount: number;
  maxPlayers: number;
  tickRateHz: number;
  isPublic: boolean;
}

interface StudioUpgradeWorkbenchProps {
  sceneDoc: SceneDocument;
  selectedEntity: EntityData | null;
  selectedIds?: string[];
  telemetry: ViewportTelemetry | null;
  debugMode: ViewportDebugMode;
  workspaceSettings: WorkspaceSettings;
  undoTimeline?: {
    undoItems: Array<{ index: number; label: string; kind: 'command' | 'snapshot'; timestampMs: number }>;
    redoItems: Array<{ index: number; label: string; kind: 'command' | 'snapshot'; timestampMs: number }>;
  };
  prefabs?: PrefabDocument[];
  onChangeDebugMode: (mode: ViewportDebugMode) => void;
  onUpdateScene: (updater: (prev: SceneDocument) => SceneDocument, logMsg?: string) => void;
  onUpdateEnvironment: (updater: (prev: EnvironmentSettings) => EnvironmentSettings) => void;
  onUpdateWorkspaceSettings: (patch: Partial<WorkspaceSettings>) => void;
  onSelectEntity: (id: string | null) => void;
  onJumpToUndoCount?: (targetUndoCount: number) => void;
  onOpenDevConsole?: () => void;
  onJoinNetRoom?: (roomId: string) => void;
  onLog: (level: 'INFO' | 'WARN' | 'ERROR', category: string, message: string) => void;
}

const FRAME_DEBUG_MODES: Array<{ mode: ViewportDebugMode; label: string }> = [
  { mode: 'Lit', label: 'Final Lit' },
  { mode: 'HDR', label: 'HDR EV' },
  { mode: 'AlbedoBuffer', label: 'Albedo' },
  { mode: 'Normal', label: 'Normals' },
  { mode: 'Depth', label: 'Depth' },
  { mode: 'Shadow', label: 'Shadow Map' },
  { mode: 'ShadowCascades', label: 'CSM Cascades' },
  { mode: 'BloomMip', label: 'Bloom Mip' },
  { mode: 'SSRBuffer', label: 'SSR Mask' },
  { mode: 'FroxelFogBuffer', label: 'Froxel Fog' },
  { mode: 'StencilMask', label: 'Stencil/Edge' },
  { mode: 'OverdrawHeatmap', label: 'Overdraw' },
];

const LUT_PRESETS: LutPresetId[] = [
  'None',
  'CinematicTealOrange',
  'NoirMonochrome',
  'WarmKodak',
  'SciFiCool',
  'CyberAmber',
];

const SAMPLE_LOOT_TABLE: LootTableEntry[] = [
  { itemId: 'medkit_01', itemName: 'Field Medkit', weight: 45, minQty: 1, maxQty: 2 },
  { itemId: 'ammo_plasma', itemName: 'Plasma Cell', weight: 30, minQty: 3, maxQty: 8 },
  { itemId: 'core_relic', itemName: 'Orvex Quantum Core', weight: 10, minQty: 1, maxQty: 1 },
  { itemId: 'scrap_alloy', itemName: 'Titanium Scrap', weight: 55, minQty: 2, maxQty: 6 },
];

export const StudioUpgradeWorkbench: React.FC<StudioUpgradeWorkbenchProps> = ({
  sceneDoc,
  selectedEntity,
  selectedIds = [],
  telemetry,
  debugMode,
  workspaceSettings,
  undoTimeline,
  prefabs = [],
  onChangeDebugMode,
  onUpdateScene,
  onUpdateEnvironment,
  onUpdateWorkspaceSettings,
  onSelectEntity,
  onJumpToUndoCount,
  onOpenDevConsole,
  onJoinNetRoom,
  onLog,
}) => {
  const [tab, setTab] = useState<StudioTab>('render');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [blendXY, setBlendXY] = useState<[number, number]>([0.0, 0.5]);
  const [fCurveSampleTime, setFCurveSampleTime] = useState(0.5);
  const [fCurveTrack, setFCurveTrack] = useState<FCurveTrackDef>({
    id: 'pos_y',
    property: 'transform.position.y',
    points: [
      { time: 0, value: 0.2, inTangent: 0, outTangent: 2.2, mode: 'Free' },
      { time: 0.5, value: 1.6, inTangent: 0.4, outTangent: -0.4, mode: 'Auto' },
      { time: 1.0, value: 0.2, inTangent: -2.0, outTangent: 0, mode: 'Clamped' },
    ],
  });
  const [lootResult, setLootResult] = useState<string | null>(null);
  const [workerStats, setWorkerStats] = useState<string | null>(null);
  const [atlasStats, setAtlasStats] = useState<string | null>(null);
  const [lobbyRooms, setLobbyRooms] = useState<LobbyRoomEntry[]>([]);
  const [newRoomName, setNewRoomName] = useState('Orvex Arena #1');
  const [voiceActiveSim, setVoiceActiveSim] = useState(false);
  const [gamepadStick, setGamepadStick] = useState<[number, number]>([0.12, 0.72]);
  const [presetStore, setPresetStore] = useState<Array<{ id: string; componentKey: string; name: string; payload: unknown }>>([]);
  const [stressChunks, setStressChunks] = useState<StructuralChunkNode[]>([
    { id: 'Pillar_Base', isAnchored: true, neighbors: ['Beam_Mid'], destroyed: false },
    { id: 'Beam_Mid', isAnchored: false, neighbors: ['Pillar_Base', 'Roof_A', 'Roof_B'], destroyed: false },
    { id: 'Roof_A', isAnchored: false, neighbors: ['Beam_Mid'], destroyed: false },
    { id: 'Roof_B', isAnchored: false, neighbors: ['Beam_Mid'], destroyed: false },
  ]);

  const post = sceneDoc.environment?.postProcess;
  const audioMixer: StudioAudioMixerConfig = sceneDoc.audioMixer ?? createDefaultAudioMixer();
  const collisionMatrix = sceneDoc.collisionLayerMatrix ?? createDefaultCollisionMatrix();
  const quests: QuestNodeConfig[] = sceneDoc.questGraph ?? [
    {
      id: 'q_main_1',
      title: 'Activate Reactor Beacons',
      kind: 'Main',
      status: 'Active',
      nextQuestIds: ['q_main_2'],
      objectives: [
        {
          id: 'obj_1',
          title: 'Inspect Crystal Beacon',
          markerPos: [4, 0, -4],
          completed: false,
          requiredCount: 2,
          currentCount: 0,
        },
      ],
    },
    {
      id: 'q_main_2',
      title: 'Escape Sector Gate',
      kind: 'Main',
      status: 'Locked',
      nextQuestIds: [],
      objectives: [
        { id: 'obj_2', title: 'Reach Exit Portal', markerPos: [12, 0, 10], completed: false, requiredCount: 1, currentCount: 0 },
      ],
    },
  ];

  // Pseudo-live EV Histogram bars derived from current scene exposure & frame luminance
  const histogramBins = useMemo(() => {
    const exp = sceneDoc.environment?.exposure ?? 1.0;
    const bins: number[] = [];
    for (let i = 0; i < 24; i++) {
      const x = i / 23;
      const center = Math.min(0.85, Math.max(0.15, 0.42 * exp));
      const v = Math.exp(-Math.pow((x - center) * 3.8, 2)) * 0.9 + 0.08 * Math.sin(i * 1.3 + exp);
      bins.push(Math.max(0.06, Math.min(1, Number(v.toFixed(2)))));
    }
    return bins;
  }, [sceneDoc.environment?.exposure, sceneDoc.environment?.timeOfDayHours]);

  const drsSuggestedScale = useMemo(() => {
    if (!telemetry?.frameMs) return post?.renderScale ?? 1.0;
    return stepDynamicResolutionScale(
      post?.renderScale ?? 1.0,
      telemetry.frameMs,
      post?.drsTargetFps ?? 60,
      post?.dynamicResolutionMin ?? 0.65,
    );
  }, [post?.renderScale, post?.drsTargetFps, post?.dynamicResolutionMin, telemetry?.frameMs]);

  const blendWeights = useMemo(() => {
    return evaluate2DDirectionalBlendTree(blendXY[0], blendXY[1], [
      { clipName: 'Idle', position: [0, 0] },
      { clipName: 'Walk', position: [0, 0.5] },
      { clipName: 'Run', position: [0, 1.0] },
      { clipName: 'StrafeL', position: [-0.8, 0.2] },
      { clipName: 'StrafeR', position: [0.8, 0.2] },
    ]);
  }, [blendXY]);

  const mixerGains = useMemo(
    () => computeAudioMixerEffectiveGains(audioMixer, voiceActiveSim),
    [audioMixer, voiceActiveSim],
  );

  const minimapMarkers = useMemo(
    () => projectMinimapMarkers(quests, selectedEntity?.transform.position ?? [0, 0, 0]),
    [quests, selectedEntity?.transform.position],
  );

  const refreshLobbyRooms = async () => {
    try {
      const res = await fetch('/api/netcode/rooms');
      if (res.ok) {
        const data = await res.json();
        setLobbyRooms(Array.isArray(data?.rooms) ? data.rooms : []);
      }
    } catch {
      // Ignore offline fetch
    }
  };

  useEffect(() => {
    if (tab === 'perfNet') {
      void refreshLobbyRooms();
    }
  }, [tab]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return STUDIO_50_FEATURES;
    return STUDIO_50_FEATURES.filter(
      (f) => f.title.toLowerCase().includes(q) || f.group.toLowerCase().includes(q) || String(f.id) === q,
    );
  }, [catalogSearch]);

  const prefabDiffs = useMemo(() => {
    if (!selectedEntity?.prefabRef) return [];
    const matched = prefabs.find(
      (p) => p.guid === selectedEntity.prefabRef?.prefabGuid || p.name === selectedEntity.prefabRef?.prefabName,
    );
    return computePrefabVisualDiff(matched, selectedEntity);
  }, [prefabs, selectedEntity]);

  const multiCentroid = useMemo(
    () => computeMultiEntityCentroid(sceneDoc.entities, selectedIds),
    [sceneDoc.entities, selectedIds],
  );

  return (
    <div data-testid="studio-upgrade-workbench" className="h-full flex flex-col bg-zinc-950/90 text-zinc-200 overflow-hidden">
      {/* Sub-Navigation Bar */}
      <div className="px-3 py-1.5 border-b border-white/[0.08] flex items-center justify-between gap-2 bg-zinc-900/70 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          {(
            [
              ['render', 'Graphics & FrameDbg'],
              ['level', 'Level, Prefab & History'],
              ['animPhysics', 'Anim, Curves & Physics'],
              ['gameplayAudio', 'Gameplay, AI & Mixer'],
              ['perfNet', 'HLOD, Lobby & Console'],
              ['catalog', 'All 50 Upgrades'],
            ] as Array<[StudioTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === id
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 border border-transparent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 shrink-0 text-[10px] font-mono tabular-nums text-zinc-400">
          <span>{STUDIO_50_FEATURES.length} Modules</span>
          <span className="text-zinc-600">·</span>
          <button
            type="button"
            onClick={() => onOpenDevConsole?.()}
            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-amber-300 flex items-center gap-1 whitespace-nowrap"
          >
            <Terminal className="w-3 h-3" />
            Dev Console (~)
          </button>
        </div>
      </div>

      {/* Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        {tab === 'render' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* Frame Debugger */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">Render Pipeline Frame Debugger</span>
                <span className="text-[10px] font-mono tabular-nums text-sky-300">{debugMode}</span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {FRAME_DEBUG_MODES.map((item) => (
                  <button
                    key={item.mode}
                    type="button"
                    onClick={() => onChangeDebugMode(item.mode)}
                    className={`px-2 py-1 rounded text-[10px] font-medium truncate border transition-colors ${
                      debugMode === item.mode
                        ? 'bg-sky-500/25 border-sky-400/50 text-sky-200'
                        : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="pt-1 border-t border-white/[0.06] flex items-center justify-between text-[10px] text-zinc-400 font-mono tabular-nums">
                <span>Passes: {telemetry?.renderPassCount ?? '—'}</span>
                <span>DrawCalls: {telemetry ? telemetry.drawCalls : '—'}</span>
                <span>DRS Suggest: {telemetry?.frameMs ? `${(drsSuggestedScale * 100).toFixed(0)}%` : '—'}</span>
              </div>
            </div>

            {/* 3D LUT Color Grading & Histogram */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">3D LUT Grading & EV Histogram</span>
                <span className="text-[10px] font-mono tabular-nums text-emerald-300">
                  EV {((sceneDoc.environment?.exposure ?? 1) - 1).toFixed(2)}
                </span>
              </div>
              <div className="h-16 bg-zinc-950 rounded border border-zinc-800 px-1.5 py-1 flex items-end gap-0.5">
                {histogramBins.map((val, idx) => (
                  <div
                    key={idx}
                    style={{ height: `${Math.round(val * 100)}%` }}
                    className="flex-1 bg-gradient-to-t from-sky-600/80 to-emerald-400/80 rounded-t-[1px]"
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={post?.lutPreset ?? 'None'}
                  onChange={(e) => {
                    const lutPreset = e.target.value as LutPresetId;
                    onUpdateEnvironment((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, lutPreset },
                    }));
                  }}
                  className="bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[11px] text-zinc-200"
                >
                  {LUT_PRESETS.map((p) => (
                    <option key={p} value={p}>
                      LUT: {p}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-2 text-[10px] text-zinc-400 font-mono tabular-nums">
                  <span>Mix</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={post?.lutIntensity ?? 1}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onUpdateEnvironment((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, lutIntensity: val },
                      }));
                    }}
                    className="flex-1 accent-sky-400"
                  />
                  <span>{Math.round((post?.lutIntensity ?? 1) * 100)}%</span>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseCubeLutText('TITLE "Studio Sample"\nLUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1');
                    onLog('INFO', 'LUT', `Parsed .CUBE LUT '${parsed.title}' (${parsed.size}³)`);
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                >
                  Validate .CUBE LUT Parser
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateEnvironment((prev) => ({
                      ...prev,
                      postProcess: {
                        ...prev.postProcess,
                        dynamicResolutionEnabled: !prev.postProcess.dynamicResolutionEnabled,
                        renderScale: drsSuggestedScale,
                      },
                    }));
                  }}
                  className={`px-2 py-1 rounded text-[10px] border ${
                    post?.dynamicResolutionEnabled
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                  }`}
                >
                  DRS: {post?.dynamicResolutionEnabled ? 'Active' : 'Off'}
                </button>
              </div>
            </div>

            {/* Volumetric, Probes, Clouds & Stencil Spawn */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="text-xs font-semibold text-zinc-100">Probes, Froxel Fog, Clouds & Stencil</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const res = createEntityInScene(sceneDoc, { name: 'Reflection Probe', preset: 'ReflectionProbe' });
                    onUpdateScene(() => res.scene, 'Spawned Reflection Probe');
                    onSelectEntity(res.createdId);
                  }}
                  className="px-2 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-sky-300 flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Reflection Probe
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = createEntityInScene(sceneDoc, { name: 'Froxel Fog Volume', preset: 'FogVolume' });
                    onUpdateScene(() => res.scene, 'Spawned Fog Volume');
                    onSelectEntity(res.createdId);
                  }}
                  className="px-2 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-violet-300 flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Froxel Fog Volume
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] pt-1">
                <span className="text-zinc-400">Cloud Layer Coverage</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={sceneDoc.environment?.cloudCoverage ?? 0.35}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onUpdateEnvironment((prev) => ({ ...prev, cloudCoverage: val }));
                  }}
                  className="w-28 accent-sky-400"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-zinc-400">Selected Stencil / X-Ray</span>
                <button
                  type="button"
                  disabled={!selectedEntity?.meshRenderer}
                  onClick={() => {
                    if (!selectedEntity?.meshRenderer) return;
                    const nextVal = !selectedEntity.meshRenderer.stencilOutlineEnabled;
                    onUpdateScene(
                      (prev) => ({
                        ...prev,
                        entities: prev.entities.map((ent) =>
                          ent.id === selectedEntity.id && ent.meshRenderer
                            ? {
                                ...ent,
                                meshRenderer: {
                                  ...ent.meshRenderer,
                                  stencilOutlineEnabled: nextVal,
                                  xrayOccludedEnabled: nextVal,
                                },
                              }
                            : ent,
                        ),
                      }),
                      'Toggled Stencil Outline & X-Ray',
                    );
                  }}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] text-emerald-300"
                >
                  {selectedEntity?.meshRenderer?.stencilOutlineEnabled ? 'Outline ON' : 'Enable Outline'}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'level' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* Spline, Greybox & Placement */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2.5">
              <div className="text-xs font-semibold text-zinc-100">Spline, Greybox & Precision Tools</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(['Road', 'River', 'Fence', 'Pipe'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => {
                      const res = createEntityInScene(sceneDoc, { name: `Spline ${kind}`, preset: 'SplineRoad' });
                      const patched: SceneDocument = {
                        ...res.scene,
                        entities: res.scene.entities.map((e) =>
                          e.id === res.createdId && e.spline ? { ...e, spline: { ...e.spline, kind } } : e,
                        ),
                      };
                      const built = buildSplineRibbonMesh(patched.entities.find((e) => e.id === res.createdId)!.spline!);
                      onUpdateScene(() => patched, `Spawned ${kind} Spline (${built.totalLengthMeters}m)`);
                      onSelectEntity(res.createdId);
                    }}
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-sky-300 flex items-center gap-1"
                  >
                    <Spline className="w-3 h-3" /> Spawn {kind}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    const res = createEntityInScene(sceneDoc, { name: 'Greybox Block', preset: 'GreyboxBlock' });
                    onUpdateScene(() => res.scene, 'Spawned Greybox Blockout');
                    onSelectEntity(res.createdId);
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                >
                  + Greybox Block
                </button>
                <button
                  type="button"
                  disabled={!selectedEntity}
                  onClick={() => {
                    if (!selectedEntity) return;
                    const gb = selectedEntity.greybox ?? {
                      enabled: true,
                      faceExtrudeDepth: 0.6,
                      insetAmount: 0.1,
                      bevelAmount: 0.05,
                      booleanOp: 'Union' as const,
                    };
                    const extruded = applyGreyboxExtrudeScale(selectedEntity, gb, 'y');
                    onUpdateScene(
                      (prev) => ({
                        ...prev,
                        entities: prev.entities.map((e) => (e.id === selectedEntity.id ? extruded : e)),
                      }),
                      'Extruded Greybox Face +Y',
                    );
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] text-amber-300"
                >
                  Extrude +Y
                </button>
                <button
                  type="button"
                  disabled={!selectedEntity}
                  onClick={() => {
                    if (!selectedEntity) return;
                    const dropped = dropEntityToSurface(selectedEntity, sceneDoc);
                    onUpdateScene(
                      (prev) => ({
                        ...prev,
                        entities: prev.entities.map((e) => (e.id === selectedEntity.id ? dropped : e)),
                      }),
                      `Dropped '${selectedEntity.name}' to surface (End)`,
                    );
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] text-emerald-300"
                >
                  Drop to Ground (End)
                </button>
              </div>
              <div className="flex items-center justify-between text-[10px] text-zinc-400 pt-1">
                <span>Multi-Select: {selectedIds.length} · Centroid [{multiCentroid.map((v) => v.toFixed(1)).join(', ')}]</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateWorkspaceSettings({ clearanceGaugeVisible: !workspaceSettings.clearanceGaugeVisible })
                  }
                  className={`px-2 py-0.5 rounded border ${
                    workspaceSettings.clearanceGaugeVisible
                      ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                      : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                  }`}
                >
                  <Ruler className="w-3 h-3 inline mr-1" />
                  Clearance Gauge
                </button>
              </div>
            </div>

            {/* Component Presets & Nested Prefab Diff Viewer */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">Component Presets & Prefab Diff</span>
                <button
                  type="button"
                  disabled={!selectedEntity?.meshRenderer}
                  onClick={() => {
                    if (!selectedEntity?.meshRenderer) return;
                    const rec = createComponentPresetRecord(
                      'meshRenderer',
                      `${selectedEntity.name} Mat`,
                      selectedEntity.meshRenderer,
                    );
                    setPresetStore((prev) => [rec, ...prev].slice(0, 8));
                    onLog('INFO', 'Preset', `Saved Component Preset '${rec.name}'`);
                  }}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] text-sky-300"
                >
                  Save Material Preset
                </button>
              </div>
              {presetStore.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {presetStore.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!selectedEntity?.meshRenderer}
                      onClick={() => {
                        if (!selectedEntity?.meshRenderer) return;
                        onUpdateScene(
                          (prev) => ({
                            ...prev,
                            entities: prev.entities.map((e) =>
                              e.id === selectedEntity.id
                                ? { ...e, meshRenderer: structuredClone(p.payload) as EntityData['meshRenderer'] }
                                : e,
                            ),
                          }),
                          `Applied Preset '${p.name}'`,
                        );
                      }}
                      className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 hover:border-sky-500/50 text-[10px] text-zinc-300"
                    >
                      Apply {p.name}
                    </button>
                  ))}
                </div>
              )}
              <div className="border-t border-white/[0.06] pt-2">
                <div className="text-[10px] text-zinc-400 mb-1">
                  Prefab Override Diff ({selectedEntity?.prefabRef?.prefabName ?? 'Select a Prefab instance'})
                </div>
                {prefabDiffs.length === 0 ? (
                  <div className="text-[10px] text-zinc-500">No overrides detected or entity is not a prefab instance.</div>
                ) : (
                  <div className="max-h-24 overflow-y-auto space-y-1 font-mono text-[10px]">
                    {prefabDiffs.map((d) => (
                      <div key={d.path} className="grid grid-cols-3 gap-1 bg-zinc-950/70 px-1.5 py-0.5 rounded">
                        <span className="text-sky-300 truncate">{d.path}</span>
                        <span className="text-zinc-500 truncate">{d.prefabValue}</span>
                        <span className="text-amber-300 truncate">{d.instanceValue}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Visual Undo/Redo History Stack Timeline */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 flex flex-col">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-sky-400" /> Undo / Redo History Browser
                </span>
                <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                  {undoTimeline?.undoItems.length ?? 0} Undo · {undoTimeline?.redoItems.length ?? 0} Redo
                </span>
              </div>
              <div className="flex-1 max-h-36 overflow-y-auto space-y-1 pr-1 font-mono text-[10px]">
                {(undoTimeline?.undoItems ?? []).map((item) => (
                  <button
                    key={`u_${item.index}`}
                    type="button"
                    onClick={() => onJumpToUndoCount?.(item.index + 1)}
                    className="w-full text-left px-2 py-1 rounded bg-zinc-950/80 hover:bg-sky-500/20 border border-zinc-800 flex items-center justify-between"
                  >
                    <span className="truncate text-zinc-200">{item.index + 1}. {item.label}</span>
                    <span className="text-zinc-500 shrink-0">{item.kind}</span>
                  </button>
                ))}
                {(undoTimeline?.redoItems ?? []).map((item, idx) => (
                  <button
                    key={`r_${idx}`}
                    type="button"
                    onClick={() =>
                      onJumpToUndoCount?.((undoTimeline?.undoItems.length ?? 0) + idx + 1)
                    }
                    className="w-full text-left px-2 py-1 rounded bg-zinc-900/40 hover:bg-emerald-500/15 border border-zinc-800/60 flex items-center justify-between text-zinc-500"
                  >
                    <span className="truncate">Redo: {item.label}</span>
                    <span>future</span>
                  </button>
                ))}
                {(!undoTimeline || (undoTimeline.undoItems.length === 0 && undoTimeline.redoItems.length === 0)) && (
                  <div className="text-zinc-500 text-center py-4">Edit entities to populate history timeline.</div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'animPhysics' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* F-Curve Bezier Editor */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">F-Curve Keyframe Bezier Editor</span>
                <span className="text-[10px] font-mono tabular-nums text-sky-300">
                  y({fCurveSampleTime.toFixed(2)}) = {evaluateFCurveTrack(fCurveTrack, fCurveSampleTime).toFixed(2)}
                </span>
              </div>
              <svg viewBox="0 0 220 90" className="w-full h-24 bg-zinc-950 rounded border border-zinc-800">
                <polyline
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2"
                  points={Array.from({ length: 33 }, (_, i) => {
                    const t = i / 32;
                    const v = evaluateFCurveTrack(fCurveTrack, t);
                    const px = 10 + t * 200;
                    const py = 80 - Math.max(0, Math.min(2, v)) * 35;
                    return `${px},${py}`;
                  }).join(' ')}
                />
                {fCurveTrack.points.map((pt, i) => (
                  <circle
                    key={i}
                    cx={10 + pt.time * 200}
                    cy={80 - Math.max(0, Math.min(2, pt.value)) * 35}
                    r="3.5"
                    fill="#f59e0b"
                  />
                ))}
              </svg>
              <div className="flex items-center gap-2 text-[10px]">
                <span className="text-zinc-400">Scrub</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={fCurveSampleTime}
                  onChange={(e) => setFCurveSampleTime(Number(e.target.value))}
                  className="flex-1 accent-sky-400"
                />
                <button
                  type="button"
                  onClick={() =>
                    setFCurveTrack((prev) => ({
                      ...prev,
                      points: prev.points.map((p, i) =>
                        i === 1 ? { ...p, value: p.value > 1.3 ? 0.9 : 1.7 } : p,
                      ),
                    }))
                  }
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                >
                  Toggle Peak
                </button>
              </div>
            </div>

            {/* 2D Blend Tree & Bone Masks */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">2D Directional Blend Tree</span>
                <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                  [{blendXY[0].toFixed(2)}, {blendXY[1].toFixed(2)}]
                </span>
              </div>
              <div className="flex gap-2 items-center">
                <div
                  onPointerDown={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
                    const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
                    setBlendXY([Number(nx.toFixed(2)), Number(Math.max(0, ny).toFixed(2))]);
                  }}
                  className="w-24 h-24 shrink-0 rounded bg-zinc-950 border border-zinc-800 relative cursor-crosshair"
                >
                  <div
                    style={{
                      left: `${((blendXY[0] + 1) * 0.5) * 100}%`,
                      top: `${(1 - blendXY[1]) * 100}%`,
                    }}
                    className="w-2.5 h-2.5 -ml-1 -mt-1 rounded-full bg-emerald-400 absolute"
                  />
                </div>
                <div className="flex-1 space-y-1 text-[10px] font-mono tabular-nums">
                  {blendWeights.map((bw) => (
                    <div key={bw.clipName} className="flex items-center justify-between gap-2">
                      <span className="text-zinc-300">{bw.clipName}</span>
                      <div className="flex-1 h-1.5 bg-zinc-800 rounded overflow-hidden">
                        <div style={{ width: `${bw.weight * 100}%` }} className="h-full bg-sky-400" />
                      </div>
                      <span className="w-8 text-right text-zinc-400">{(bw.weight * 100).toFixed(0)}%</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Verlet Rope, Structural Stress & 16x16 Collision Matrix */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">Physics Pro, Rope & Collision Matrix</span>
                <button
                  type="button"
                  onClick={() => {
                    const res = createEntityInScene(sceneDoc, { name: 'Verlet Cable', preset: 'VerletRope' });
                    onUpdateScene(() => res.scene, 'Spawned Verlet Rope/Cable');
                    onSelectEntity(res.createdId);
                  }}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-amber-300"
                >
                  + Verlet Rope
                </button>
              </div>
              <div className="flex items-center justify-between gap-1 text-[10px]">
                <span className="text-zinc-400">Collision Layers (0–5):</span>
                <button
                  type="button"
                  onClick={() => {
                    const nextChunks = stressChunks.map((c) =>
                      c.id === 'Pillar_Base' ? { ...c, destroyed: !c.destroyed } : c,
                    );
                    setStressChunks(nextChunks);
                    const collapse = evaluateStructuralStressCollapse(nextChunks);
                    onLog('INFO', 'StressGraph', `Unsupported chunks: ${collapse.unsupportedIds.join(', ') || 'None'}`);
                  }}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-rose-300"
                >
                  Test Stress Collapse
                </button>
              </div>
              <div className="grid grid-cols-6 gap-0.5 font-mono text-[9px] w-fit">
                {[0, 1, 2, 3, 4, 5].map((r) =>
                  [0, 1, 2, 3, 4, 5].map((c) => {
                    const enabled = collisionMatrix[r * 16 + c] ?? true;
                    return (
                      <button
                        key={`${r}_${c}`}
                        type="button"
                        onClick={() =>
                          onUpdateScene(
                            (prev) => ({
                              ...prev,
                              collisionLayerMatrix: toggleCollisionLayerPair(
                                prev.collisionLayerMatrix ?? createDefaultCollisionMatrix(),
                                r,
                                c,
                              ),
                            }),
                            `Toggled Collision Layer ${r} ↔ ${c}`,
                          )
                        }
                        className={`w-6 h-5 rounded border ${
                          enabled
                            ? 'bg-emerald-500/25 border-emerald-500/40 text-emerald-200'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-600'
                        }`}
                        title={`Layer ${r} vs Layer ${c}`}
                      >
                        {r},{c}
                      </button>
                    );
                  }),
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'gameplayAudio' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* Studio 4-Bus Audio Mixer Console */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                  <AudioWaveform className="w-3.5 h-3.5 text-emerald-400" /> Studio Audio Mixer
                </span>
                <select
                  value={audioMixer.activeSnapshot}
                  onChange={(e) => {
                    const snap = e.target.value as StudioAudioMixerConfig['activeSnapshot'];
                    onUpdateScene((prev) => ({
                      ...prev,
                      audioMixer: { ...(prev.audioMixer ?? createDefaultAudioMixer()), activeSnapshot: snap },
                    }));
                  }}
                  className="bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-[10px]"
                >
                  <option value="Default">Snapshot: Default</option>
                  <option value="Interior">Snapshot: Interior</option>
                  <option value="Combat">Snapshot: Combat</option>
                  <option value="Pause">Snapshot: Pause</option>
                </select>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {(['Master', 'SFX', 'Music', 'Voice'] as const).map((busName) => {
                  const bus = audioMixer.buses[busName];
                  return (
                    <div key={busName} className="bg-zinc-950/80 border border-zinc-800 rounded p-1.5 space-y-1 text-center">
                      <div className="text-[10px] font-medium text-zinc-200">{busName}</div>
                      <input
                        type="range"
                        min={-24}
                        max={6}
                        step={0.5}
                        value={bus.gainDb}
                        onChange={(e) => {
                          const gainDb = Number(e.target.value);
                          onUpdateScene((prev) => {
                            const base = prev.audioMixer ?? createDefaultAudioMixer();
                            return {
                              ...prev,
                              audioMixer: {
                                ...base,
                                buses: { ...base.buses, [busName]: { ...base.buses[busName], gainDb } },
                              },
                            };
                          });
                        }}
                        className="w-full accent-emerald-400"
                      />
                      <div className="text-[9px] font-mono tabular-nums text-zinc-400">
                        {bus.gainDb.toFixed(1)}dB ({mixerGains[busName].toFixed(2)})
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateScene((prev) => {
                            const base = prev.audioMixer ?? createDefaultAudioMixer();
                            return {
                              ...prev,
                              audioMixer: {
                                ...base,
                                buses: { ...base.buses, [busName]: { ...base.buses[busName], muted: !bus.muted } },
                              },
                            };
                          });
                        }}
                        className={`w-full py-0.5 rounded text-[9px] ${
                          bus.muted ? 'bg-rose-500/30 text-rose-200' : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {bus.muted ? 'Muted' : 'Mute'}
                      </button>
                    </div>
                  );
                })}
              </div>
              <label className="flex items-center gap-2 text-[10px] text-zinc-400">
                <input
                  type="checkbox"
                  checked={voiceActiveSim}
                  onChange={(e) => setVoiceActiveSim(e.target.checked)}
                />
                Simulate Voice Dialogue Active (Tests Music Sidechain Ducking)
              </label>
            </div>

            {/* Quest Graph & Minimap Markers + Loot Table */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">Quest Graph, Minimap & Loot</span>
                <button
                  type="button"
                  onClick={() => {
                    const drop = rollWeightedLootTable(SAMPLE_LOOT_TABLE, Date.now());
                    setLootResult(drop ? `${drop.qty}× ${drop.itemName}` : 'None');
                  }}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-amber-300"
                >
                  Roll Loot Table
                </button>
              </div>
              {lootResult && (
                <div className="text-[10px] font-mono text-emerald-300 bg-zinc-950 px-2 py-1 rounded border border-emerald-500/30">
                  Loot Rolled: {lootResult}
                </div>
              )}
              <div className="space-y-1">
                {quests.map((q) => (
                  <div key={q.id} className="bg-zinc-950/70 border border-zinc-800 rounded px-2 py-1 flex items-center justify-between text-[10px]">
                    <div>
                      <span className="font-medium text-zinc-200">{q.title}</span>
                      <span className="ml-2 text-zinc-500 font-mono">[{q.status}]</span>
                    </div>
                    {q.status === 'Active' && (
                      <button
                        type="button"
                        onClick={() => {
                          const updated = advanceQuestObjective(quests, q.id, q.objectives[0].id, 1);
                          onUpdateScene((prev) => ({ ...prev, questGraph: updated }), `Advanced Quest '${q.title}'`);
                        }}
                        className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300"
                      >
                        +1 Obj
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="text-[10px] text-zinc-400 font-mono">
                Active Minimap Markers: {minimapMarkers.map((m) => `${m.title} (${m.distanceMeters}m)`).join(' · ') || 'All complete'}
              </div>
            </div>

            {/* Event Channels & Input Action Deadzone */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">No-Code Event Channels & Input</span>
                <button
                  type="button"
                  onClick={() => {
                    const src = selectedEntity?.id ?? sceneDoc.entities[0]?.id ?? '';
                    const tgt = sceneDoc.entities[1]?.id ?? src;
                    const ch: EventChannelConfig = {
                      id: `ev_${generateUuidHex().slice(0, 6)}`,
                      name: 'Switch_Signal',
                      sourceEntityId: src,
                      triggerEvent: 'OnInteract',
                      targetEntityId: tgt,
                      targetAction: 'ToggleActive',
                    };
                    onUpdateScene(
                      (prev) => ({ ...prev, eventChannels: [...(prev.eventChannels ?? []), ch] }),
                      'Linked No-Code Event Channel',
                    );
                  }}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-sky-300"
                >
                  + Link Signal
                </button>
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto text-[10px]">
                {(sceneDoc.eventChannels ?? []).map((ch) => (
                  <div key={ch.id} className="bg-zinc-950/80 border border-zinc-800 rounded px-2 py-1 flex items-center justify-between">
                    <span className="truncate">{ch.name}: {ch.triggerEvent} → {ch.targetAction}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const res = dispatchEventChannels(sceneDoc, ch.sourceEntityId, ch.triggerEvent);
                        onUpdateScene(() => res.scene, res.logs[0] || 'Fired Event Channel');
                      }}
                      className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 shrink-0"
                    >
                      Fire
                    </button>
                  </div>
                ))}
                {(sceneDoc.eventChannels ?? []).length === 0 && (
                  <div className="text-zinc-500 text-[10px]">No event channels linked yet.</div>
                )}
              </div>
              <div className="pt-1 border-t border-white/[0.06] text-[10px] font-mono text-zinc-400">
                Gamepad Stick Raw [{gamepadStick.join(', ')}] → Deadzone [{applyGamepadDeadzone(gamepadStick, 0.18).join(', ')}]
              </div>
            </div>
          </div>
        )}

        {tab === 'perfNet' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* HLOD, Atlas & Web Worker */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="text-xs font-semibold text-zinc-100">HLOD, Texture Atlas & Web Worker</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const res = buildHlodClustersFromScene(sceneDoc, 20);
                    onUpdateScene(
                      (prev) => ({ ...prev, hlodClusters: res.clusters }),
                      `Built ${res.clusters.length} HLOD clusters (Saved ${res.totalSavedDrawCalls} draw calls)`,
                    );
                  }}
                  className="px-2 py-1 rounded bg-sky-500/20 border border-sky-500/40 text-[10px] text-sky-200"
                >
                  Build HLOD Clusters
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const packed = packTextureAtlasShelf(
                      [
                        { id: 't1', name: 'Albedo_Crate', width: 512, height: 512 },
                        { id: 't2', name: 'Normal_Brick', width: 512, height: 512 },
                        { id: 't3', name: 'Rough_Metal', width: 256, height: 256 },
                        { id: 't4', name: 'Decal_Scorch', width: 256, height: 256 },
                      ],
                      1024,
                    );
                    setAtlasStats(
                      `${packed.regions.length} textures packed · ${packed.occupancyPct}% fill · Saved ${packed.vramSavedMb} MB VRAM`,
                    );
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                >
                  Pack 1K Atlas
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const sample = new Float32Array(3000);
                    for (let i = 0; i < sample.length; i++) sample[i] = Math.sin(i * 0.13) * 2;
                    const res = await runOffThreadMeshOptimization(sample, 10);
                    setWorkerStats(
                      `Worker quantized ${res.vertexCount} verts → ${res.uniqueVertexEstimate} unique in ${res.elapsedMs}ms`,
                    );
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-emerald-300"
                >
                  Run Worker Optimizer
                </button>
              </div>
              <div className="text-[10px] font-mono text-zinc-400 space-y-1">
                <div>HLOD Clusters: {(sceneDoc.hlodClusters ?? []).length}</div>
                {atlasStats && <div className="text-sky-300">{atlasStats}</div>}
                {workerStats && <div className="text-emerald-300">{workerStats}</div>}
              </div>
            </div>

            {/* Multiplayer Lobby Browser */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                  <Network className="w-3.5 h-3.5 text-sky-400" /> Multiplayer Lobby Browser
                </span>
                <button
                  type="button"
                  onClick={() => void refreshLobbyRooms()}
                  className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                  title="Refresh Lobby Rooms"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              </div>
              <div className="flex gap-1.5">
                <input
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="Room Name..."
                  className="flex-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[10px]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const roomId = `room_${Date.now().toString(36)}`;
                    await fetch('/api/netcode/rooms', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ roomId, roomName: newRoomName, sceneName: sceneDoc.sceneName }),
                    });
                    await refreshLobbyRooms();
                    onJoinNetRoom?.(roomId);
                  }}
                  className="px-2 py-1 rounded bg-emerald-600/25 border border-emerald-500/40 text-[10px] text-emerald-200 whitespace-nowrap"
                >
                  Create & Join
                </button>
              </div>
              <div className="max-h-24 overflow-y-auto space-y-1">
                {lobbyRooms.map((r) => (
                  <div key={r.roomId} className="bg-zinc-950/80 border border-zinc-800 rounded px-2 py-1 flex items-center justify-between text-[10px]">
                    <span className="truncate">{r.roomName} · {r.peerCount}/{r.maxPlayers} · {r.tickRateHz}Hz</span>
                    <button
                      type="button"
                      onClick={() => onJoinNetRoom?.(r.roomId)}
                      className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300"
                    >
                      Join
                    </button>
                  </div>
                ))}
                {lobbyRooms.length === 0 && (
                  <div className="text-[10px] text-zinc-500">Click Create & Join to open an authoritative room.</div>
                )}
              </div>
            </div>

            {/* Extensions & Keymap Profiles */}
            <div className="rounded-md border border-white/[0.08] bg-zinc-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">Extensions & Keymap Profile</span>
                <select
                  value={workspaceSettings.keymapProfile ?? 'ORVEX'}
                  onChange={(e) =>
                    onUpdateWorkspaceSettings({
                      keymapProfile: e.target.value as WorkspaceSettings['keymapProfile'],
                    })
                  }
                  className="bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-[10px]"
                >
                  <option value="ORVEX">Keymap: ORVEX</option>
                  <option value="Unity">Keymap: Unity</option>
                  <option value="Unreal">Keymap: Unreal</option>
                  <option value="Blender">Keymap: Blender</option>
                </select>
              </div>
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {STUDIO_EXTENSIONS.map((ext) => {
                  const enabledList =
                    workspaceSettings.enabledExtensions ?? STUDIO_EXTENSIONS.map((x) => x.id);
                  const isOn = enabledList.includes(ext.id);
                  return (
                    <label
                      key={ext.id}
                      className="flex items-center justify-between gap-2 bg-zinc-950/70 border border-zinc-800 rounded px-2 py-1 text-[10px] cursor-pointer"
                    >
                      <span className="truncate text-zinc-200">{ext.name}</span>
                      <input
                        type="checkbox"
                        checked={isOn}
                        onChange={() => {
                          const next = isOn
                            ? enabledList.filter((id) => id !== ext.id)
                            : [...enabledList, ext.id];
                          onUpdateWorkspaceSettings({ enabledExtensions: next });
                        }}
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {tab === 'catalog' && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Search 50 AAA upgrades..."
                  className="w-full pl-8 pr-3 py-1 rounded bg-zinc-900 border border-zinc-800 text-xs text-zinc-200"
                />
              </div>
              <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                Showing {filteredCatalog.length} / 50 features
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1.5">
              {filteredCatalog.map((feat) => (
                <button
                  key={feat.id}
                  type="button"
                  onClick={() => setTab(feat.workbenchTab)}
                  className="text-left px-2.5 py-1.5 rounded bg-zinc-900/70 hover:bg-zinc-800/80 border border-white/[0.06] flex items-center justify-between gap-2 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-zinc-100 truncate">
                      {String(feat.id).padStart(2, '0')}. {feat.title}
                    </div>
                    <div className="text-[10px] text-zinc-500">{feat.group}</div>
                  </div>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
