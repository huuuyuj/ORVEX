import React, { useMemo, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Box,
  Camera,
  CheckCircle2,
  Compass,
  Cpu,
  Globe,
  Layers,
  Network,
  Package,
  Play,
  RefreshCw,
  Search,
  Sliders,
  Sparkles,
  Terminal,
  Wand2,
  Wind,
} from 'lucide-react';
import {
  bakeMeshGeometryMaps,
  buildSdfSceneGrid,
  compactIndirectDrawCommands,
  evaluateMarschnerHairSpecular,
  evaluateSdfGlobalIllumination,
  evaluateSpectralHalationAndDispersion,
  evaluateSsgiBounceWithTemporalCache,
  evaluateWaterCausticsAndAbsorption,
  TsrMotionVectorTracker,
  VirtualTextureTileCache,
} from '../../renderer/upgrades/nextWaveGraphics';
import {
  applyMeshSculptStroke,
  applySampledMaterialToEntity,
  auditSceneDependenciesAndBudget,
  buildRoadNetworkWithIntersections,
  computeSafeFrameGuideLines,
  computeUvDistortionAndRepackUv2,
  evaluateCameraRailDolly,
  evaluateSmartMaterialMasks,
  findNearestSocketSnapTransform,
  MeshSculptMode,
  SafeFrameGuideKind,
  sampleMaterialFromEntity,
  SampledMaterialSwatch,
  SculptSymmetryAxis,
  simulateHydraulicAndThermalErosion,
  validateModularRoomSeal,
} from '../../engine/systems/nextWave/nextWaveWorldUX';
import {
  bakePhysicsTrackKeyframes,
  createTearableClothState,
  deformTerrainAlongContact,
  evaluateCorrectiveMorphWeights,
  evaluateGravityWellForceAndUp,
  evaluateProceduralGait,
  FixedQ16,
  GaitRigPreset,
  stepAerodynamicBody,
  stepCoupledXpbdWinchRope,
  stepSpringBoneChain,
  stepTearableXpbdCloth,
} from '../../engine/systems/nextWave/nextWavePhysicsAnim';
import {
  AbilitySystemRuntime,
  applyColorblindMatrix,
  carveNavMeshDynamicObstacles,
  ColorblindFilterMode,
  computeDynamicMerchantPrice,
  computeGranularEngineSynthParams,
  computePhotoModeBokehRadiusPx,
  craftItemFromInventory,
  createDefaultHsmStates,
  decorateProceduralInteriorRooms,
  evaluateAcousticPortalTransmission,
  evaluateSquadCoverAndFlanking,
  findNavPathWithOffMeshLinks,
  FootstepSurfaceKind,
  formatDirectionalSubtitleCue,
  generateProceduralRoomImpulseResponse,
  stepHsmStatechart,
  triggerProceduralSurfaceFootstep,
} from '../../engine/systems/nextWave/nextWaveGameplayAudio';
import {
  buildBinaryDeltaPatch,
  buildStandalonePackageManifest,
  computeImagePixelDiff,
  evaluateLiveEntityExpression,
  extractLocalizationKeysFromScene,
  formatLocalizedPlural,
  matchPlayersByEloAndPing,
  MatchReplayRecorder,
  NEXTWAVE_50_FEATURES,
  NextWavePillar,
  packEntityDeltaPacket,
  resolveRtlAnchorSwap,
  runSchemaBinaryRoundTripFuzz,
  SpatialInterestGrid,
  SpatialTelemetryHeatmap,
  symbolicateCrashStack,
  unpackEntityDeltaPacket,
} from '../../engine/systems/nextWave/nextWavePipeline';
import { createEntityInScene } from '../../engine/scene/sceneOps';
import type {
  AssetEntry,
  EntityData,
  EnvironmentSettings,
  SceneDocument,
  Vec3,
  WorkspaceSettings,
} from '../../engine/core/types';

type NextWaveTab = 'graphics' | 'world' | 'physics' | 'gameplay' | 'pipeline' | 'catalog';

interface NextWave50WorkbenchProps {
  sceneDoc: SceneDocument;
  selectedEntity: EntityData | null;
  assetsList?: AssetEntry[];
  workspaceSettings?: WorkspaceSettings;
  readOnly?: boolean;
  onUpdateScene: (updater: (prev: SceneDocument) => SceneDocument, logMsg?: string) => void;
  onUpdateEnvironment: (updater: (prev: EnvironmentSettings) => EnvironmentSettings) => void;
  onUpdateWorkspaceSettings?: (patch: Partial<WorkspaceSettings>) => void;
  onSelectEntity?: (id: string | null) => void;
  onOpenPhotoMode?: () => void;
  onLog?: (level: 'INFO' | 'WARN' | 'ERROR', category: string, message: string) => void;
}

export const NextWave50Workbench: React.FC<NextWave50WorkbenchProps> = ({
  sceneDoc,
  selectedEntity,
  assetsList = [],
  workspaceSettings,
  readOnly,
  onUpdateScene,
  onUpdateEnvironment,
  onUpdateWorkspaceSettings,
  onSelectEntity,
  onOpenPhotoMode,
  onLog,
}) => {
  const [tab, setTab] = useState<NextWaveTab>('graphics');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogPillar, setCatalogPillar] = useState<NextWavePillar | 'All'>('All');

  // Wave 1 state
  const [vtCache] = useState(() => new VirtualTextureTileCache(64));
  const [tsrTracker] = useState(() => new TsrMotionVectorTracker());
  const [vtStats, setVtStats] = useState(() => vtCache.getStats());
  const [sdfSummary, setSdfSummary] = useState<string>('Ready');
  const [bakedMapSummary, setBakedMapSummary] = useState<string>('Not baked yet');

  // Wave 2 state
  const [sampledSwatch, setSampledSwatch] = useState<SampledMaterialSwatch | null>(null);
  const [roadSummary, setRoadSummary] = useState<string>('3 nodes · 2 segments');
  const [uvSummary, setUvSummary] = useState<string>('Not checked');

  // Wave 3 state
  const [aeroSummary, setAeroSummary] = useState<string>('AoA 4.0° · Lift 184N · Stable');
  const [gaitPreset, setGaitPreset] = useState<GaitRigPreset>('Quadruped');
  const [gaitTime, setGaitTime] = useState(0);
  const [clothState, setClothState] = useState(() => createTearableClothState(6, 5, 0.45));
  const [q16Summary, setQ16Summary] = useState<string>('Q16.16 Verified');

  // Wave 4 state
  const hsmDef = useMemo(() => createDefaultHsmStates(), []);
  const [hsmState, setHsmState] = useState({
    activeStateIds: ['Root', 'Locomotion', 'Idle'],
    historyMap: {} as Record<string, string>,
    transitionLog: [] as string[],
  });
  const [abilitySys] = useState(() => new AbilitySystemRuntime());
  const [abilityTick, setAbilityTick] = useState(0);
  const [audioSurface, setAudioSurface] = useState<FootstepSurfaceKind>('Stone');
  const [audioCtx] = useState<AudioContext | null>(() =>
    typeof window !== 'undefined' && (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      ? new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
      : null,
  );
  const [bag, setBag] = useState<Record<string, number>>({ iron_ore: 6, oak_wood: 4 });
  const [gold, setGold] = useState(120);

  // Wave 5 state
  const [replInput, setReplInput] = useState('entity.pos');
  const [replOutput, setReplOutput] = useState('Type an expression (e.g. transform.position.y = 2.5)');
  const [heatmap] = useState(() => {
    const h = new SpatialTelemetryHeatmap(2.5);
    h.recordEvent('FpsDrop', [2, 1, -2]);
    h.recordEvent('Death', [-4, 0.5, 3]);
    return h;
  });
  const [replayRecorder] = useState(() => {
    const r = new MatchReplayRecorder();
    for (let t = 0; t < 10; t++) {
      r.recordFrame({
        tick: t,
        timestampMs: t * 16,
        inputs: { p1: { moveX: 0, moveZ: 1, fire: t === 5 } },
        entityPosById: { p1: [0, 1, t * 0.5] },
      });
    }
    return r;
  });
  const [replayScrub, setReplayScrub] = useState(0.5);
  const [fuzzResult, setFuzzResult] = useState<string>('Not run');
  const [patchSummary, setPatchSummary] = useState<string>('No patch built');

  const env = sceneDoc.environment;
  const pp = env?.postProcess;

  const auditReport = useMemo(
    () => auditSceneDependenciesAndBudget(sceneDoc, assetsList),
    [sceneDoc, assetsList],
  );
  const i18nEntries = useMemo(() => extractLocalizationKeysFromScene(sceneDoc), [sceneDoc]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return NEXTWAVE_50_FEATURES.filter((item) => {
      if (catalogPillar !== 'All' && item.pillar !== catalogPillar) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.pillar.toLowerCase().includes(q)
      );
    });
  }, [catalogSearch, catalogPillar]);

  const applyEntityMeshPatch = (patch: Partial<NonNullable<EntityData['meshRenderer']>>, label: string) => {
    if (!selectedEntity?.meshRenderer || readOnly) return;
    onUpdateScene(
      (prev) => ({
        ...prev,
        entities: prev.entities.map((e) =>
          e.id === selectedEntity.id && e.meshRenderer
            ? { ...e, meshRenderer: { ...e.meshRenderer, ...patch } }
            : e,
        ),
      }),
      label,
    );
    onLog?.('INFO', 'NextWave50', `${label} on ${selectedEntity.name}`);
  };

  return (
    <div className="flex flex-col h-full bg-zinc-950 text-zinc-200 select-none overflow-hidden">
      {/* Sub-navigation bar */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-zinc-900/90 border-b border-white/10 overflow-x-auto no-scrollbar shrink-0">
        <div className="flex items-center gap-1 shrink-0">
          {(
            [
              { id: 'graphics', label: 'WebGPU & Mat (01-10)', icon: Sparkles },
              { id: 'world', label: 'World & Sculpt (11-20)', icon: Compass },
              { id: 'physics', label: 'Physics & Gait (21-30)', icon: Wind },
              { id: 'gameplay', label: 'AI, Audio & Photo (31-40)', icon: AudioWaveform },
              { id: 'pipeline', label: 'Net, REPL & Build (41-50)', icon: Network },
              { id: 'catalog', label: '50 Features Index', icon: Layers },
            ] as Array<{ id: NextWaveTab; label: string; icon: React.ComponentType<{ className?: string }> }>
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                data-testid={`nextwave-tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="hidden md:flex items-center gap-2 text-[10px] font-mono tabular-nums text-zinc-400 shrink-0">
          <span>{sceneDoc.entities.length} entities</span>
          <span className="text-zinc-600">·</span>
          <span>{auditReport.totalTriangles} tris</span>
          <span className="text-zinc-600">·</span>
          <span>{auditReport.totalEstimatedVramMb} MB VRAM</span>
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3 text-xs">
        {tab === 'graphics' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* 01 & 07 & 08: SVT, TSR & Indirect Compaction */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">01 / 07 / 08 · SVT, TSR & Indirect Draw</div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                Tiles: {vtStats.residentTiles} · {vtStats.usedMb}/{vtStats.budgetMb} MB · Hit {vtStats.hitRatePct}%
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    vtCache.beginFrame();
                    for (let i = 0; i < 6; i++) {
                      const mip = vtCache.computeRequiredMip(4 + i * 3, 2.0);
                      vtCache.requestTile({ assetId: 'terrain_albedo', mip, tileX: i % 3, tileY: Math.floor(i / 3) });
                    }
                    setVtStats(vtCache.getStats());
                    const comp = compactIndirectDrawCommands(
                      sceneDoc.entities.map((e, i) => ({
                        id: e.id,
                        position: e.transform.position,
                        radius: 2,
                        groupId: i % 3,
                        indexCount: 36,
                      })),
                      [0, 3, 8],
                    );
                    const tsr = tsrTracker.computeEntityVelocityAndReproject(
                      selectedEntity?.id ?? 'cam',
                      selectedEntity?.transform.position ?? [0, 0, 0],
                      [0.8, 0.7, 0.6],
                      [0.75, 0.68, 0.59],
                    );
                    onLog?.(
                      'INFO',
                      'Graphics',
                      `SVT streamed · Indirect Draw ${comp.commands.length} cmds (${comp.culledCount} culled) · TSR historyWeight=${tsr.historyWeight}`,
                    );
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
                >
                  Stream SVT & Run Indirect Cull
                </button>
              </div>
            </div>

            {/* 02 & 03 & 06 & 09: SDF GI, SSGI, Caustics & Spectral Halation */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">02 / 03 / 06 / 09 · SDF GI, SSGI, Caustics & Halation</div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(pp?.sdfGiEnabled)}
                    onChange={(e) =>
                      onUpdateEnvironment((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, sdfGiEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>SDF Bounce GI</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(pp?.waterCausticsEnabled)}
                    onChange={(e) =>
                      onUpdateEnvironment((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, waterCausticsEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>Water Caustics</span>
                </label>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <span className="text-zinc-400 w-24 shrink-0">Halation</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={pp?.halationIntensity ?? 0.25}
                  onChange={(e) =>
                    onUpdateEnvironment((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, halationIntensity: Number(e.target.value) },
                    }))
                  }
                  className="flex-1"
                />
                <span className="font-mono tabular-nums w-9 text-right">
                  {(pp?.halationIntensity ?? 0.25).toFixed(2)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const grid = buildSdfSceneGrid(sceneDoc.entities);
                  const gi = evaluateSdfGlobalIllumination(grid, [0, 1.2, 0], [0, 1, 0], [0.4, 0.8, 0.3]);
                  const ssgi = evaluateSsgiBounceWithTemporalCache(
                    [0, 1, 0],
                    4.0,
                    [{ color: [0.9, 0.5, 0.2], depth: 4.1, normal: [1, 0, 0] }],
                    gi.bounceIrradiance,
                  );
                  const caust = evaluateWaterCausticsAndAbsorption({
                    worldPos: [1, -1.5, 2],
                    waterLevelY: 0,
                    timeSec: 1.2,
                  });
                  const hal = evaluateSpectralHalationAndDispersion({ hdrColor: [1.5, 1.1, 0.8], uv: [0.9, 0.5] });
                  setSdfSummary(
                    `GI [${ssgi.join(',')}] · Shadow ${gi.softShadowFactor} · Caustic ${caust.causticIntensity} · Edge ${hal.edgeShiftPx}px`,
                  );
                }}
                className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
              >
                Sample SDF/SSGI & Caustics
              </button>
              <div className="text-[10px] font-mono tabular-nums text-sky-300 truncate">{sdfSummary}</div>
            </div>

            {/* 04 & 05 & 10: Hair, Iridescence, Micro-Flake & Mesh Map Baker */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">04 / 05 / 10 · Hair, Iridescence & Mesh Baker</div>
              <div className="text-[11px] text-zinc-400 truncate">
                Target: {selectedEntity?.meshRenderer ? selectedEntity.name : 'Select a Mesh entity'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={!selectedEntity?.meshRenderer || readOnly}
                  onClick={() =>
                    applyEntityMeshPatch(
                      { iridescence: 0.95, iridescenceIOR: 1.42, clearcoat: 1.0, microFlakeScale: 8 },
                      'Applied Thin-Film Iridescence + Micro-Flakes',
                    )
                  }
                  className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-medium whitespace-nowrap"
                >
                  Apply Iridescent Flake
                </button>
                <button
                  type="button"
                  disabled={!selectedEntity?.meshRenderer || readOnly}
                  onClick={() =>
                    applyEntityMeshPatch(
                      { hairShaderEnabled: !selectedEntity?.meshRenderer?.hairShaderEnabled, roughness: 0.32 },
                      'Toggled Marschner Hair Shader',
                    )
                  }
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
                >
                  Toggle Hair Shading
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const pos = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
                    const nrm = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
                    const baked = bakeMeshGeometryMaps(pos, nrm, [0, 1, 2, 0, 2, 3]);
                    const hair = evaluateMarschnerHairSpecular({
                      tangent: [0, 1, 0],
                      viewDir: [0, 0.4, 0.9],
                      lightDir: [0.5, 0.7, 0.5],
                      baseColor: [0.6, 0.35, 0.2],
                    });
                    setBakedMapSummary(
                      `${baked.vertexCount}v baked · Curv[0]=${baked.curvature[0].toFixed(2)} · HairSpec=[${hair.combined.join(',')}]`,
                    );
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
                >
                  Bake Curvature/Cavity
                </button>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-emerald-300 truncate">{bakedMapSummary}</div>
            </div>
          </div>
        )}

        {tab === 'world' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* 11 & 12: Terrain Erosion & Road Network */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">11 / 12 · Hydraulic Erosion & Road Graph</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const terrain = sceneDoc.entities.find((e) => e.meshRenderer?.meshType === 'Terrain');
                    if (!terrain?.meshRenderer) {
                      onLog?.('WARN', 'WorldUX', 'No Terrain entity found in scene.');
                      return;
                    }
                    const w = terrain.meshRenderer.heightmapWidth ?? 33;
                    const d = terrain.meshRenderer.heightmapDepth ?? 33;
                    const base = terrain.meshRenderer.heightmapData ?? new Array(w * d).fill(0);
                    const eroded = simulateHydraulicAndThermalErosion(base, w, d, { dropletCount: 450, thermalIterations: 4 });
                    onUpdateScene(
                      (prev) => ({
                        ...prev,
                        entities: prev.entities.map((e) =>
                          e.id === terrain.id && e.meshRenderer
                            ? { ...e, meshRenderer: { ...e.meshRenderer, heightmapData: eroded } }
                            : e,
                        ),
                      }),
                      'Simulated Hydraulic + Thermal Erosion on Terrain',
                    );
                  }}
                  className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-medium whitespace-nowrap"
                >
                  Run Hydraulic Erosion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = buildRoadNetworkWithIntersections(
                      [
                        { id: 'n1', position: [0, 0, 0], width: 6 },
                        { id: 'n2', position: [18, 0, 0], width: 6 },
                        { id: 'n3', position: [18, 0, 16], width: 6 },
                        { id: 'n4', position: [34, 0, 0], width: 6 },
                      ],
                      [
                        { id: 'e1', fromNodeId: 'n1', toNodeId: 'n2', lanes: 2 },
                        { id: 'e2', fromNodeId: 'n2', toNodeId: 'n3', lanes: 2 },
                        { id: 'e3', fromNodeId: 'n2', toNodeId: 'n4', lanes: 2 },
                      ],
                    );
                    const tj = res.intersections.find((i) => i.kind === 'TJunction');
                    setRoadSummary(`${res.segmentCount} segs · ${res.totalRoadLengthM}m · ${tj ? 'T-Junction filleted' : 'OK'}`);
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
                >
                  Build Intersections
                </button>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-zinc-400">{roadSummary}</div>
            </div>

            {/* 13 & 14 & 15 & 16 & 18: Sculpt, UV2, Smart Mat, Socket Snap & Eyedropper */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">13 / 14 / 15 / 16 / 18 · Sculpt, UV2 & Socket Snap</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['Clay', 'Smooth', 'Flatten', 'Inflate'] as MeshSculptMode[]).map((mode) => {
                  const active = workspaceSettings?.sculptModeActive && workspaceSettings?.sculptBrushKind === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        onUpdateWorkspaceSettings?.({
                          sculptModeActive: !active,
                          sculptBrushKind: mode,
                        })
                      }
                      className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                        active ? 'bg-amber-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                      }`}
                    >
                      {mode}
                    </button>
                  );
                })}
                <select
                  value={workspaceSettings?.sculptSymmetry ?? 'None'}
                  onChange={(e) =>
                    onUpdateWorkspaceSettings?.({ sculptSymmetry: e.target.value as SculptSymmetryAxis })
                  }
                  className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-[11px]"
                >
                  <option value="None">Sym: Off</option>
                  <option value="X">Sym: X</option>
                  <option value="Y">Sym: Y</option>
                  <option value="Z">Sym: Z</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onUpdateWorkspaceSettings?.({ eyedropperActive: !workspaceSettings?.eyedropperActive });
                    if (selectedEntity) {
                      const s = sampleMaterialFromEntity(selectedEntity);
                      if (s) setSampledSwatch(s);
                    }
                  }}
                  className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                    workspaceSettings?.eyedropperActive
                      ? 'bg-cyan-600 text-white'
                      : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                  }`}
                >
                  Eyedropper (Alt+Click)
                </button>
                {sampledSwatch && selectedEntity?.meshRenderer && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateScene(
                        (prev) => ({
                          ...prev,
                          entities: prev.entities.map((e) =>
                            e.id === selectedEntity.id ? applySampledMaterialToEntity(e, sampledSwatch) : e,
                          ),
                        }),
                        `Applied sampled swatch from ${sampledSwatch.label}`,
                      )
                    }
                    className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-medium whitespace-nowrap"
                  >
                    Paste Mat ({sampledSwatch.label})
                  </button>
                )}
                <button
                  type="button"
                  disabled={!selectedEntity || readOnly}
                  onClick={() => {
                    if (!selectedEntity) return;
                    const snap = findNearestSocketSnapTransform(
                      selectedEntity,
                      [{ id: 'port', localOffset: [0.5, 0, 0], normalDir: [1, 0, 0], kind: 'Corridor' }],
                      sceneDoc.entities,
                      8,
                    );
                    if (snap.snapped) {
                      onUpdateScene(
                        (prev) => ({
                          ...prev,
                          entities: prev.entities.map((e) =>
                            e.id === selectedEntity.id
                              ? { ...e, transform: { ...e.transform, position: snap.newPosition } }
                              : e,
                          ),
                        }),
                        `Socket-snapped ${selectedEntity.name}`,
                      );
                    }
                    const seal = validateModularRoomSeal([
                      { entityId: selectedEntity.id, socketId: 'port', worldPos: snap.newPosition },
                    ]);
                    const uv = computeUvDistortionAndRepackUv2([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 0, 1, 0, 0, 1]);
                    const smart = evaluateSmartMaterialMasks([0, 1, 0], 0.72, 7.2);
                    const sculptTest = applyMeshSculptStroke([0, 0, 0, 0.5, 0, 0], [0, 1, 0, 0, 1, 0], {
                      mode: 'Clay',
                      center: [0, 0, 0],
                      brushNormal: [0, 1, 0],
                      radius: 1.5,
                      strength: 0.2,
                    });
                    setUvSummary(
                      `UV2 ${uv.texelDensityPerMeter}px/m · Moss=${smart.mossWeight} · Seal=${seal.sealed ? 'OK' : seal.openSocketCount} · Sculpt ${sculptTest.modifiedVertices}v`,
                    );
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
                >
                  Socket Snap & UV2 Audit
                </button>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-zinc-400 truncate">{uvSummary}</div>
            </div>

            {/* 17 & 19 & 20: Camera Rail, Safe-Frames & Dependency Budget */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">17 / 19 / 20 · Safe-Frames, Rail & Budget Audit</div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-400 shrink-0">Safe-Frame</span>
                <select
                  data-testid="safe-frame-select"
                  value={workspaceSettings?.safeFrameGuide ?? 'None'}
                  onChange={(e) =>
                    onUpdateWorkspaceSettings?.({
                      safeFrameGuide: e.target.value as SafeFrameGuideKind,
                    })
                  }
                  className="flex-1 px-2 py-1 rounded bg-zinc-950 border border-white/10 text-[11px]"
                >
                  <option value="None">Off</option>
                  <option value="RuleOfThirds">Rule of Thirds</option>
                  <option value="GoldenRatio">Golden Ratio</option>
                  <option value="Scope239">2.39:1 Cinema Scope</option>
                  <option value="ActionTitleSafe">Action/Title Safe</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const pose = evaluateCameraRailDolly([[0, 2, 10], [6, 3, 6], [10, 2, 0]], 0.5, [0, 2, 10], 0.016);
                    const lines = computeSafeFrameGuideLines(workspaceSettings?.safeFrameGuide ?? 'RuleOfThirds', 1280, 720);
                    onLog?.('INFO', 'WorldUX', `Camera Rail @ [${pose.position.join(', ')}] · ${lines.length} guide lines`);
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] whitespace-nowrap"
                >
                  Test Rail
                </button>
              </div>
              <div className="max-h-24 overflow-y-auto divide-y divide-white/5 text-[10px] font-mono tabular-nums">
                {auditReport.entityFootprints.slice(0, 5).map((fp) => (
                  <button
                    key={fp.entityId}
                    type="button"
                    onClick={() => onSelectEntity?.(fp.entityId)}
                    className="w-full flex items-center justify-between py-1 text-left hover:bg-zinc-800/60 px-1 rounded"
                  >
                    <span className="truncate max-w-[130px] text-zinc-200">{fp.entityName}</span>
                    <span className="text-zinc-400">
                      {fp.estimatedTriangles} tris · {fp.estimatedVramKb} KB · {fp.budgetLevel}
                    </span>
                  </button>
                ))}
              </div>
              <div className="text-[10px] text-zinc-400">
                Orphan assets: {auditReport.orphanAssets.length} · Circular parents: {auditReport.circularParentIds.length}
              </div>
            </div>
          </div>
        )}

        {tab === 'physics' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* 21, 22, 23, 24: Aero, Winch Rope, Terrain Deform, Physics Baker */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">21–24 · Aero, Winch, Terrain Deform & Baker</div>
              <div className="text-[11px] font-mono tabular-nums text-sky-300">{aeroSummary}</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const aero = stepAerodynamicBody(
                      { position: [0, 20, 0], velocity: [22, -1, 0], forward: [1, 0, 0], up: [0, 1, 0], mass: 12, wingAreaM2: 1.8 },
                      [0, 0, -2],
                    );
                    const rope = stepCoupledXpbdWinchRope(
                      {
                        nodes: [[0, 6, 0], [0, 4, 0], [0, 2, 0]],
                        prevNodes: [[0, 6, 0], [0, 4, 0], [0, 2, 0]],
                        totalLength: 4.0,
                        attachedBodyPos: [0, 2, 0],
                        attachedBodyVel: [0, 0, 0],
                        attachedBodyMass: 10,
                      },
                      [0, 6, 0],
                      2.8,
                    );
                    const baked = bakePhysicsTrackKeyframes([
                      { timeSec: 0, position: [0, 5, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
                      { timeSec: 0.5, position: [0, 3.8, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
                      { timeSec: 1.0, position: [0, 0.5, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
                    ]);
                    setAeroSummary(
                      `AoA ${aero.angleOfAttackDeg}° · Lift ${aero.liftForceN}N · Rope ${rope.tensionN}N · ${baked.length} baked keys`,
                    );
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
                >
                  Step Aero / Winch / Baker
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const terrain = sceneDoc.entities.find((e) => e.meshRenderer?.meshType === 'Terrain');
                    if (!terrain?.meshRenderer) return;
                    const w = terrain.meshRenderer.heightmapWidth ?? 33;
                    const d = terrain.meshRenderer.heightmapDepth ?? 33;
                    const res = deformTerrainAlongContact(
                      terrain.meshRenderer.heightmapData ?? new Array(w * d).fill(0),
                      w,
                      d,
                      40,
                      selectedEntity?.transform.position ?? [0, 0, 0],
                      2.5,
                      0.45,
                    );
                    onUpdateScene(
                      (prev) => ({
                        ...prev,
                        entities: prev.entities.map((e) =>
                          e.id === terrain.id && e.meshRenderer
                            ? { ...e, meshRenderer: { ...e.meshRenderer, heightmapData: res.heights } }
                            : e,
                        ),
                      }),
                      `Deformed ${res.affectedCells} terrain cells`,
                    );
                  }}
                  className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-medium whitespace-nowrap"
                >
                  Dent Terrain at Selection
                </button>
              </div>
            </div>

            {/* 25, 26, 27: Spring-Bone, Gait IK & Corrective Morphs */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">25 / 26 / 27 · Spring-Bone, Gait IK & Morphs</div>
              <div className="flex items-center gap-2">
                <select
                  value={gaitPreset}
                  onChange={(e) => setGaitPreset(e.target.value as GaitRigPreset)}
                  className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-[11px]"
                >
                  <option value="Biped">Biped (2 Legs)</option>
                  <option value="Quadruped">Quadruped (4 Legs)</option>
                  <option value="Arachnid">Arachnid (8 Legs)</option>
                </select>
                <button
                  type="button"
                  onClick={() => setGaitTime((t) => Number((t + 0.15).toFixed(2)))}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
                >
                  Step Gait (t={gaitTime}s)
                </button>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-zinc-400">
                {(() => {
                  const feet = evaluateProceduralGait(gaitPreset, [0, 0, 0], 3.2, gaitTime);
                  const morphs = evaluateCorrectiveMorphWeights({ elbow_L: 115 }, [
                    { morphName: 'bicep_bulge', boneName: 'elbow_L', minAngleDeg: 30, maxAngleDeg: 135, maxWeight: 1 },
                  ]);
                  const sb = stepSpringBoneChain(
                    [
                      { pos: [0, 2, 0], prevPos: [0, 2, 0], boneLength: 0.4, restDir: [0, -1, 0] },
                      { pos: [0, 1.6, 0], prevPos: [0, 1.6, 0], boneLength: 0.4, restDir: [0, -1, 0] },
                    ],
                    [0, 2, 0],
                    [2.5, 0, 0],
                  );
                  return `${feet.length} legs · Swing=${feet.filter((f) => !f.stancePhase).length} · Bicep=${morphs.bicep_bulge} · SpringTip=[${sb[1].pos.join(',')}]`;
                })()}
              </div>
            </div>

            {/* 28, 29, 30: Gravity Wells, FixedQ16 & Tearable Cloth */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">28 / 29 / 30 · Gravity Well, FixedQ16 & Tearable Cloth</div>
              <div className="text-[11px] font-mono tabular-nums text-amber-300">
                Cloth Tears: {clothState.tearCount} · {q16Summary}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = {
                      ...clothState,
                      positions: clothState.positions.map((p) => [...p] as Vec3),
                      prevPositions: clothState.prevPositions.map((p) => [...p] as Vec3),
                      constraints: clothState.constraints.map((c) => ({ ...c })),
                    };
                    stepTearableXpbdCloth(next, [45, -18, 22], 1.25, 1 / 30);
                    setClothState(next);
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
                >
                  Apply Wind Tear Impulse
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const a = FixedQ16.fromFloat(3.5);
                    const b = FixedQ16.fromFloat(2.25);
                    const prod = FixedQ16.toFloat(FixedQ16.mul(a, b));
                    const g = evaluateGravityWellForceAndUp([0, 12, 0], [
                      { id: 'planet', kind: 'Spherical', position: [0, 0, 0], strength: 9.81, radius: 30 },
                    ]);
                    setQ16Summary(`3.5*2.25=${prod.toFixed(4)} · Up=[${g.targetUp.join(',')}]`);
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
                >
                  Verify Q16.16 & Planet Up
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'gameplay' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* 31, 32, 33, 34: HSM, Squad Tactics, NavCarving & GAS */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">31–34 · HSM, Squad Tactics, NavCarve & GAS</div>
              <div className="text-[11px] font-mono text-emerald-300 truncate">
                Active: {hsmState.activeStateIds.join(' > ')}
              </div>
              <div className="flex flex-wrap gap-1">
                {(['MoveFast', 'DrawWeapon', 'HeavyHit', 'Recover'] as const).map((evt) => (
                  <button
                    key={evt}
                    type="button"
                    onClick={() =>
                      setHsmState((prev) =>
                        stepHsmStatechart(hsmDef.nodes, hsmDef.transitions, prev, evt, { hasStamina: true }),
                      )
                    }
                    className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-100"
                  >
                    {evt}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    abilitySys.activate({
                      id: 'fireball',
                      name: 'Fireball',
                      manaCost: 15,
                      staminaCost: 0,
                      cooldownSec: 2,
                      castTimeSec: 0,
                      blockedByTags: ['Silenced'],
                      grantedTagsDuringCast: [],
                    });
                    abilitySys.step(0.5);
                    const squad = evaluateSquadCoverAndFlanking(
                      ['npc_1', 'npc_2', 'npc_3'],
                      [0, 0, 15],
                      [{ id: 'c1', position: [-3, 0, 4], coverNormal: [0, 0, 1], heightMeters: 1.5 }],
                      [0, 0, 0],
                    );
                    if (sceneDoc.navMesh) {
                      const carved = carveNavMeshDynamicObstacles(sceneDoc.navMesh, [{ position: [0, 0, 2], radius: 1.5 }]);
                      const path = findNavPathWithOffMeshLinks(carved, [-4, 0, -4], [4, 0, 4]);
                      onLog?.('INFO', 'GameplayAI', `Squad=${squad.map((s) => s.role).join(',')} · NavPath=${path.points.length} pts`);
                    }
                    setAbilityTick((v) => v + 1);
                  }}
                  className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-[11px] text-white"
                >
                  Cast & Eval Squad ({abilityTick})
                </button>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-zinc-400">
                Mana: {abilitySys.mana} · Cooldowns: {abilitySys.cooldowns.size}
              </div>
            </div>

            {/* 35, 36, 37, 38: Interior Decorator, Crafting DAG, IR Reverb & Granular Audio */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">35–38 · Interior, Crafting DAG & Granular Audio</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const props = decorateProceduralInteriorRooms([{ id: 'hall', center: [0, 0, 0], width: 10, depth: 10 }]);
                    onUpdateScene(
                      (prev) => {
                        let nextDoc = prev;
                        for (const p of props) {
                          const res = createEntityInScene(nextDoc, {
                            name: `${p.propKind}_${p.id.slice(-1)}`,
                            preset: 'Cube',
                          });
                          nextDoc = {
                            ...res.scene,
                            entities: res.scene.entities.map((ent) =>
                              ent.id === res.createdId
                                ? {
                                    ...ent,
                                    transform: {
                                      position: p.position,
                                      rotation: [0, p.rotationYDeg, 0],
                                      scale: p.propKind === 'Bookshelf' ? [0.6, 2.2, 1.4] : [1.1, 0.8, 0.9],
                                    },
                                  }
                                : ent,
                            ),
                          };
                        }
                        return nextDoc;
                      },
                      `Spawned ${props.length} nav-safe interior props`,
                    );
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[11px] text-zinc-100 whitespace-nowrap"
                >
                  Decorate Room
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const crafted = craftItemFromInventory(
                      {
                        id: 'r_sword',
                        outputItemId: 'iron_blade',
                        outputName: 'Iron Blade',
                        outputQty: 1,
                        ingredients: [
                          { itemId: 'iron_ore', qty: 2 },
                          { itemId: 'oak_wood', qty: 1 },
                        ],
                        craftGoldCost: 15,
                      },
                      bag,
                      gold,
                    );
                    if (crafted.ok) {
                      setBag(crafted.nextBag);
                      setGold(crafted.nextGold);
                    }
                    const price = computeDynamicMerchantPrice(50, 3, 9);
                    onLog?.('INFO', 'Economy', `Craft ${crafted.ok ? 'OK' : crafted.reason} · Dynamic Market Price=${price}g`);
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-100 whitespace-nowrap"
                >
                  Craft Blade ({bag.iron_blade ?? 0}) · {gold}g
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={audioSurface}
                  onChange={(e) => setAudioSurface(e.target.value as FootstepSurfaceKind)}
                  className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-[11px]"
                >
                  <option value="Stone">Stone</option>
                  <option value="Wood">Wood</option>
                  <option value="Grass">Grass</option>
                  <option value="Metal">Metal</option>
                  <option value="Water">Water</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const res = triggerProceduralSurfaceFootstep(audioCtx, audioSurface, 0.25);
                    const ir = generateProceduralRoomImpulseResponse(0.8, 8000);
                    const portal = evaluateAcousticPortalTransmission([0, 0, 0], [5, 0, 4], [2, 0, 2], 0.45);
                    const rpm = computeGranularEngineSynthParams(3800, 0.7);
                    onLog?.(
                      'INFO',
                      'Audio',
                      `Footstep ${audioSurface} (${res.frequencyHz}Hz) · IR=${ir.length} samples · Portal LPF=${portal.lowPassHz}Hz · Engine=${rpm.baseFreqHz}Hz`,
                    );
                  }}
                  className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-[11px] text-white whitespace-nowrap"
                >
                  Play Surface Footstep
                </button>
              </div>
            </div>

            {/* 39 & 40: Accessibility Colorblind LUT & Runtime Photo Mode */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">39 / 40 · Colorblind Accessibility & Photo Mode</div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-400 shrink-0">Colorblind LUT</span>
                <select
                  data-testid="colorblind-mode-select"
                  value={workspaceSettings?.colorblindMode ?? 'None'}
                  onChange={(e) =>
                    onUpdateWorkspaceSettings?.({
                      colorblindMode: e.target.value as ColorblindFilterMode,
                    })
                  }
                  className="flex-1 px-2 py-1 rounded bg-zinc-950 border border-white/10 text-[11px]"
                >
                  <option value="None">Standard (None)</option>
                  <option value="Protanopia">Protanopia</option>
                  <option value="Deuteranopia">Deuteranopia</option>
                  <option value="Tritanopia">Tritanopia</option>
                </select>
              </div>
              <div className="text-[10px] font-mono text-zinc-400">
                {formatDirectionalSubtitleCue('Guard', 'Contact North!', -0.7)} · Bokeh{' '}
                {computePhotoModeBokehRadiusPx(2.8, 6, 12)}px · CB={applyColorblindMatrix([1, 0.2, 0.2], workspaceSettings?.colorblindMode ?? 'None').join(',')}
              </div>
              <button
                type="button"
                data-testid="launch-photo-mode-btn"
                onClick={() => onOpenPhotoMode?.()}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Open In-Viewport Photo Mode Studio</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'pipeline' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* 41, 42, 43: Spatial Grid, Match Replay Scrubber & Matchmaker */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">41–43 · Interest Grid, Replay & Matchmaker</div>
              <div className="flex items-center gap-2 text-[11px]">
                <span className="text-zinc-400 shrink-0">Replay Scrub</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={replayScrub}
                  onChange={(e) => setReplayScrub(Number(e.target.value))}
                  className="flex-1"
                />
                <span className="font-mono tabular-nums">
                  Tick {replayRecorder.seekToNormalized(replayScrub)?.tick ?? 0}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const grid = new SpatialInterestGrid(20);
                  grid.rebuild(sceneDoc.entities.map((e) => ({ id: e.id, position: e.transform.position })));
                  const near = grid.queryRelevantEntities([0, 0, 0], 25);
                  const pkt = packEntityDeltaPacket(42, [12.34, 1.5, -4.2], 135, 0.82);
                  const unp = unpackEntityDeltaPacket(pkt);
                  const mm = matchPlayersByEloAndPing([
                    { playerId: 'A', elo: 1520, regionPingMs: 28, queuedAtMs: Date.now() - 4000 },
                    { playerId: 'B', elo: 1560, regionPingMs: 34, queuedAtMs: Date.now() - 3000 },
                  ]);
                  onLog?.(
                    'INFO',
                    'NetPipeline',
                    `Interest=${near.length} · Packet=${pkt.byteLength}B (netId=${unp.netId}) · Match=${mm.matches[0]?.matchId ?? 'pending'}`,
                  );
                }}
                className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium whitespace-nowrap"
              >
                Test Interest Grid & 14B Packet
              </button>
            </div>

            {/* 44 & 48: Live Entity REPL & Play-Mode Spatial Telemetry Heatmap */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">44 / 48 · Live Entity REPL & Telemetry Heatmap</div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  data-testid="live-repl-input"
                  value={replInput}
                  onChange={(e) => setReplInput(e.target.value)}
                  placeholder="transform.position.y = 2.5"
                  className="flex-1 px-2 py-1 rounded bg-zinc-950 border border-white/10 text-[11px] font-mono text-zinc-100"
                />
                <button
                  type="button"
                  data-testid="live-repl-run-btn"
                  onClick={() => {
                    const res = evaluateLiveEntityExpression(replInput, selectedEntity, sceneDoc.entities);
                    setReplOutput(res.output);
                    if (res.mutatedEntity && !readOnly) {
                      onUpdateScene(
                        (prev) => ({
                          ...prev,
                          entities: prev.entities.map((e) =>
                            e.id === res.mutatedEntity!.id ? res.mutatedEntity! : e,
                          ),
                        }),
                        `REPL: ${replInput}`,
                      );
                    }
                  }}
                  className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium whitespace-nowrap"
                >
                  Eval
                </button>
              </div>
              <div className="text-[10px] font-mono text-sky-300 truncate">{replOutput}</div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(workspaceSettings?.showTelemetryHeatmap)}
                    onChange={(e) =>
                      onUpdateWorkspaceSettings?.({ showTelemetryHeatmap: e.target.checked })
                    }
                  />
                  <span>Show Spatial Heatmap ({heatmap.getBins().length} bins)</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedEntity) heatmap.recordEvent('Stuck', selectedEntity.transform.position);
                    onUpdateWorkspaceSettings?.({ showTelemetryHeatmap: true });
                  }}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                >
                  Log Pin
                </button>
              </div>
            </div>

            {/* 45, 46, 47, 49, 50: Visual Diff, Delta Patch, Fuzzer, i18n & Standalone */}
            <div className="p-2.5 rounded bg-zinc-900 border border-white/10 space-y-2">
              <div className="font-semibold text-zinc-100">45–50 · Diff QA, .orvexpatch, Fuzz & i18n</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const fuzz = runSchemaBinaryRoundTripFuzz(128);
                    const diff = computeImagePixelDiff([120, 130, 140, 255], [122, 129, 140, 255], 1, 1);
                    const sym = symbolicateCrashStack('at 0x004A1F in OrvexUpdate', {
                      '0x004A1F': 'PhysicsWorld::StepSimulation',
                    });
                    setFuzzResult(
                      `Fuzz ${fuzz.iterationsRun}x err=${fuzz.maxFloatError}m · Diff=${diff.rmse} · Sym=${sym.resolvedCount}`,
                    );
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] whitespace-nowrap"
                >
                  Run ABI Fuzz & Visual Diff
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const patch = buildBinaryDeltaPatch(
                      [{ path: 'Scenes/Main.orvexscene', sha256: 'abc1', sizeBytes: 4200 }],
                      [
                        { path: 'Scenes/Main.orvexscene', sha256: 'abc2', sizeBytes: 4850 },
                        { path: 'Assets/Textures/Caustics.ktx2', sha256: 'def9', sizeBytes: 18200 },
                      ],
                      '1.0.0',
                      '1.0.1',
                    );
                    const pkg = buildStandalonePackageManifest({
                      appName: sceneDoc.sceneName || 'OrvexGame',
                      version: '1.0.1',
                      target: 'ItchWebGPU',
                      entryScene: sceneDoc.sceneName,
                      assetCount: assetsList.length,
                    });
                    const rtl = resolveRtlAnchorSwap('TopLeft', true);
                    const plural = formatLocalizedPlural('en', i18nEntries.length, {
                      one: '{n} i18n key',
                      other: '{n} i18n keys',
                    });
                    setPatchSummary(
                      `${patch.addedOrUpdated.length} delta files (${patch.totalDownloadBytes}B) · ${pkg.target} · ${plural} · RTL=${rtl}`,
                    );
                  }}
                  className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] whitespace-nowrap"
                >
                  Build .orvexpatch & Extract i18n
                </button>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-emerald-300 truncate">{fuzzResult}</div>
              <div className="text-[10px] font-mono tabular-nums text-zinc-400 truncate">{patchSummary}</div>
            </div>
          </div>
        )}

        {tab === 'catalog' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Search 50 Next-Wave features..."
                  className="w-full pl-8 pr-2.5 py-1 rounded bg-zinc-900 border border-white/10 text-xs text-zinc-100"
                />
              </div>
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {(
                  [
                    'All',
                    'WebGPU & Materials',
                    'World & ViewportUX',
                    'Physics & Anim',
                    'Gameplay & Audio',
                    'Netcode & Pipeline',
                  ] as const
                ).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setCatalogPillar(p)}
                    className={`px-2 py-1 rounded text-[11px] whitespace-nowrap shrink-0 ${
                      catalogPillar === p ? 'bg-blue-600 text-white' : 'bg-zinc-900 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {filteredCatalog.map((feat) => (
                <div
                  key={feat.id}
                  className="p-2 rounded bg-zinc-900 border border-white/10 flex items-start gap-2"
                >
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-blue-400 shrink-0">
                    {String(feat.id).padStart(2, '0')}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-zinc-100 truncate">{feat.title}</div>
                    <div className="text-[10px] text-zinc-500 truncate">{feat.pillar}</div>
                    <div className="text-[10px] text-zinc-400 mt-0.5 line-clamp-2">{feat.summary}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
