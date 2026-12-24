import React, { useMemo, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Box,
  CheckCircle2,
  Compass,
  Cpu,
  GitCompare,
  Layers,
  Network,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Sparkles,
  Swords,
  Wind,
} from 'lucide-react';
import {
  buildSceneBvhTree,
  computeAnamorphicLensFlare,
  computeFsrUpscaleDimensions,
  computeHaltonJitterOffset,
  computeHybridRayShadowPlan,
  computeWeatherSurfaceWetness,
  evaluatePerObjectMotionBlur,
  evaluateSubsurfaceScattering,
  projectDecalBoxOntoPoint,
  traceBvhShadowRay,
  VirtualShadowMapPageCache,
} from '../../engine/systems/nextGen/nextGenGraphics';
import {
  applyAndStepStatusEffects,
  CombatRuntimeState,
  createCombatRuntimeState,
  createDefaultBehaviorTreeConfig,
  DialogueSessionState,
  evaluateNpcDailySchedule,
  evaluateUtilityAiAndReserveSlot,
  selectDialogueChoice,
  startDialogueSession,
  stepBehaviorTreeGraph,
  stepCombatComboState,
} from '../../engine/systems/nextGen/nextGenGameplay';
import {
  createXpbdClothGrid,
  evaluateAudioLipSyncMorphs,
  evaluateMotionMatchingPose,
  instantiateWfcToScene,
  retargetBonePositions,
  runWaveFunctionCollapse,
  sliceBoxMeshAlongPlane,
  solveDualFootTerrainLock,
  stepRaycastVehicleDrivetrain,
  stepXpbdCloth,
  VehicleDrivetrainState,
} from '../../engine/systems/nextGen/nextGenPhysicsAndProcgen';
import {
  applySelectiveEntityMerge,
  applyVertexPaintBrushStroke,
  buildCollaboratorFrustumLines,
  buildCrashTelemetrySnapshot,
  buildMeshletClusters,
  computeBinauralHrtfAndRoomOcclusion,
  computeSemanticSceneDiff,
  createDefaultAdaptiveMusicStems,
  createNamedSceneCheckpoint,
  evaluateFoliageWindDisplacement,
  evaluateProgressiveStreamQueue,
  FlamegraphRingBuffer,
  NEXTGEN_30_FEATURES,
  remapKeybindSafe,
  restoreSceneFromCheckpoint,
  runGameplayUnitTestSuite,
  runPlaytestMacroAssertion,
  ServerHitboxRewindBuffer,
  stepAdaptiveMusicStems,
  validateModBundleManifest,
} from '../../engine/systems/nextGen/nextGenEditorAndAudioNet';
import { createDefaultComponent, createEntityInScene } from '../../engine/scene/sceneOps';
import type {
  AdaptiveMusicStemState,
  EntityData,
  EnvironmentSettings,
  SceneCheckpointMeta,
  SceneDocument,
  ViewportTelemetry,
} from '../../engine/core/types';

type NextGenTab = 'graphics' | 'gameplay' | 'physics' | 'editor' | 'audioNet' | 'catalog';

interface NextGen30WorkbenchProps {
  sceneDoc: SceneDocument;
  selectedEntity: EntityData | null;
  telemetry: ViewportTelemetry | null;
  readOnly?: boolean;
  onUpdateScene: (updater: (prev: SceneDocument) => SceneDocument, logMsg?: string) => void;
  onUpdateEnvironment: (updater: (prev: EnvironmentSettings) => EnvironmentSettings) => void;
  onSelectEntity: (id: string | null) => void;
  onLog: (level: 'INFO' | 'WARN' | 'ERROR', category: string, message: string) => void;
}

export const NextGen30Workbench: React.FC<NextGen30WorkbenchProps> = ({
  sceneDoc,
  selectedEntity,
  telemetry,
  readOnly = false,
  onUpdateScene,
  onUpdateEnvironment,
  onSelectEntity,
  onLog,
}) => {
  const [tab, setTab] = useState<NextGenTab>('graphics');
  const [catalogSearch, setCatalogSearch] = useState('');

  // Pillar A state
  const [vsmCache] = useState(() => new VirtualShadowMapPageCache(16, 128));
  const [vsmReport, setVsmReport] = useState('Ready');
  const [bvhResult, setBvhResult] = useState<string>('Not traced');
  const [fsrRatio, setFsrRatio] = useState<number>(sceneDoc.environment?.postProcess.fsrScaleRatio ?? 0.75);

  // Pillar B state
  const [btBlackboard, setBtBlackboard] = useState<Record<string, boolean | number | string>>({
    canSeeTarget: true,
    isAlerted: false,
  });
  const [btTraceText, setBtTraceText] = useState<string>('Click Step BT to evaluate');
  const [dialogueState, setDialogueState] = useState<DialogueSessionState | null>(null);
  const [combatState, setCombatState] = useState<CombatRuntimeState>(() => createCombatRuntimeState());
  const [combatFeedback, setCombatFeedback] = useState<string>('Idle');
  const [season, setSeason] = useState<'Spring' | 'Summer' | 'Autumn' | 'Winter'>('Autumn');

  // Pillar C state
  const [clothState, setClothState] = useState(() => createXpbdClothGrid(5, 4, 0.25));
  const [clothStepCount, setClothStepCount] = useState(0);
  const [motionSpeed, setMotionSpeed] = useState(4.2);
  const [footLeftY, setFootLeftY] = useState(0.22);
  const [footRightY, setFootRightY] = useState(0.0);
  const [wfcSeed, setWfcSeed] = useState(sceneDoc.wfcLastSeed ?? 2026);
  const [wfcSize, setWfcSize] = useState(5);
  const [wfcPreview, setWfcPreview] = useState(() => runWaveFunctionCollapse(5, 5, 2026));
  const [vehicleState, setVehicleState] = useState<VehicleDrivetrainState>({
    speedMs: 0,
    rpm: 900,
    gear: 1,
    slipRatio: 0,
    wheelCompressions: [0.4, 0.4, 0.4, 0.4],
  });
  const [sliceSummary, setSliceSummary] = useState('Ready to slice box');

  // Pillar D state
  const [brushRadius, setBrushRadius] = useState(1.2);
  const [brushStrength, setBrushStrength] = useState(0.8);
  const [flameBuffer] = useState(() => new FlamegraphRingBuffer(30));
  const [flameTicks, setFlameTicks] = useState(0);
  const [testResults, setTestResults] = useState(() => runGameplayUnitTestSuite(sceneDoc));
  const [checkpointName, setCheckpointName] = useState('Before Boss Arena Edit');
  const [diffSummary, setDiffSummary] = useState<string>('Create a checkpoint to diff changes');

  // Pillar E state
  const [wallCount, setWallCount] = useState(1);
  const [rewindPingMs, setRewindPingMs] = useState(120);
  const [rewindResult, setRewindResult] = useState('Not tested');
  const [musicMood, setMusicMood] = useState<AdaptiveMusicStemState['activeMood']>(
    sceneDoc.musicStems?.activeMood ?? 'Exploration',
  );
  const [keybinds, setKeybinds] = useState<Record<string, string>>({
    Attack: 'Mouse0',
    Jump: 'Space',
    Interact: 'E',
    Dodge: 'LeftShift',
  });
  const [modJson, setModJson] = useState(
    '{"modId":"orvex.desert.pack","name":"Desert Outpost Mod","version":"1.2.0","author":"Studio","entries":[1,2,3]}',
  );

  const env = sceneDoc.environment;
  const pp = env?.postProcess;
  const shadows = env?.shadows;

  const fsrInfo = useMemo(() => computeFsrUpscaleDimensions(1920, 1080, fsrRatio), [fsrRatio]);
  const halton = useMemo(() => computeHaltonJitterOffset(telemetry?.fps ?? 1, fsrInfo.internalWidth, fsrInfo.internalHeight), [telemetry?.fps, fsrInfo]);
  const wetnessInfo = useMemo(
    () =>
      computeWeatherSurfaceWetness(
        [0.45, 0.48, 0.5],
        0.75,
        1.0,
        { weather: env?.weather ?? 'Clear', weatherIntensity: env?.weatherIntensity ?? 0.5 },
        pp?.weatherWetnessStrength ?? 0,
      ),
    [env?.weather, env?.weatherIntensity, pp?.weatherWetnessStrength],
  );
  const motionMatch = useMemo(() => evaluateMotionMatchingPose(motionSpeed, 0), [motionSpeed]);
  const footLock = useMemo(() => solveDualFootTerrainLock(1.15, footLeftY, footRightY), [footLeftY, footRightY]);
  const hrtf = useMemo(() => computeBinauralHrtfAndRoomOcclusion([0, 1.7, 0], [1, 0, 0], [4.5, 1.7, -3.0], wallCount, 140, 0.28), [wallCount]);
  const streamQueue = useMemo(() => evaluateProgressiveStreamQueue(sceneDoc.entities, [0, 3, 8], 5), [sceneDoc.entities]);
  const modValidation = useMemo(() => validateModBundleManifest(modJson), [modJson]);
  const scheduleInfo = useMemo(() => evaluateNpcDailySchedule([], env?.timeOfDayHours ?? 12, season), [env?.timeOfDayHours, season]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return NEXTGEN_30_FEATURES;
    return NEXTGEN_30_FEATURES.filter(
      (f) =>
        f.title.toLowerCase().includes(q) ||
        f.summary.toLowerCase().includes(q) ||
        f.pillar.toLowerCase().includes(q) ||
        String(f.id) === q,
    );
  }, [catalogSearch]);

  const latestFlame = useMemo(() => {
    const recent = flameBuffer.getRecentFrames();
    return recent[recent.length - 1] ?? null;
  }, [flameBuffer, flameTicks]);

  const handleStepFlamegraph = () => {
    if (!telemetry?.frameMs) {
      onLog('WARN', 'Profiler', 'Waiting for live viewport frame telemetry before capturing flame span.');
      return;
    }
    const baseMs = Math.max(0.5, telemetry.frameMs);
    flameBuffer.pushFrame(
      flameTicks + 1,
      [
        { name: 'ECS Sync', category: 'ECS', startMs: 0, durationMs: Number((baseMs * 0.14).toFixed(2)) },
        { name: 'Rapier Physics + XPBD', category: 'Physics', startMs: baseMs * 0.14, durationMs: Number((baseMs * 0.22).toFixed(2)) },
        { name: 'Motion Matching & IK', category: 'Animation', startMs: baseMs * 0.36, durationMs: Number((baseMs * 0.12).toFixed(2)) },
        { name: 'RenderGraph + TAA/VSM', category: 'Render', startMs: baseMs * 0.48, durationMs: Number((baseMs * 0.44).toFixed(2)) },
        { name: 'HRTF Audio & Net Rewind', category: 'AudioNet', startMs: baseMs * 0.92, durationMs: Number((baseMs * 0.08).toFixed(2)) },
      ],
      telemetry.jsHeapUsedMb ?? 0,
    );
    setFlameTicks((n) => n + 1);
  };

  return (
    <div className="flex flex-col h-full bg-[#09090b] text-zinc-200 text-xs">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/10 bg-[#121216] overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 shrink-0">
          {(
            [
              { id: 'graphics', label: '01-04 · 21-22 Graphics', icon: Sparkles },
              { id: 'gameplay', label: '05-08 · 23-24 AI & Combat', icon: Swords },
              { id: 'physics', label: '09-12 · 25-26 Physics & WFC', icon: Box },
              { id: 'editor', label: '13-16 · 27-28 Editor & Flame', icon: Activity },
              { id: 'audioNet', label: '17-20 · 29-30 Audio & Net', icon: Network },
              { id: 'catalog', label: 'All 30 Catalog', icon: Layers },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nextgen-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'bg-blue-600/25 text-white border border-blue-500/40' : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
        <div className="text-[11px] font-mono tabular-nums text-zinc-400 whitespace-nowrap shrink-0">
          30 Upgrades Active · {sceneDoc.entities.length} Entities
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {tab === 'graphics' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">01 & 21. Hybrid BVH Shadow & VSM Cache</div>
              <p className="text-[11px] text-zinc-400">
                Mode: {computeHybridRayShadowPlan((telemetry?.renderBackend ?? 'WebGL2') as 'WebGPU' | 'WebGL2' | 'CPU', sceneDoc.entities.length).mode}
              </p>
              <div className="flex flex-wrap gap-2">
                <label className="flex items-center gap-1.5 text-[11px]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(shadows?.hybridRayShadowEnabled)}
                    onChange={(e) =>
                      onUpdateEnvironment((prev) => ({
                        ...prev,
                        shadows: { ...prev.shadows, hybridRayShadowEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>BVH Contact Shadow</span>
                </label>
                <label className="flex items-center gap-1.5 text-[11px]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(shadows?.vsmPageCacheEnabled ?? true)}
                    onChange={(e) =>
                      onUpdateEnvironment((prev) => ({
                        ...prev,
                        shadows: { ...prev.shadows, vsmPageCacheEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>VSM Page Cache</span>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const bvh = buildSceneBvhTree(sceneDoc.entities);
                    const hit = traceBvhShadowRay(bvh, [0, 0.5, 0], [0.4, 0.85, 0.3], 24);
                    setBvhResult(hit.occluded ? `Hit ${hit.hitEntityId?.slice(0, 8)} @ ${hit.hitDistance}m (${hit.steps} steps)` : `Clear (${hit.steps} BVH steps)`);
                    const pageRes = vsmCache.requestPagesForBounds([-10, -10], [10, 10], 40, telemetry?.fps ?? 1);
                    const st = vsmCache.getStats();
                    setVsmReport(`Pages ${st.cachedPageCount} · Hit ${st.cacheHitRatePct}% · Re-rendered ${pageRes.reRenderedPages}`);
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px] whitespace-nowrap shrink-0"
                >
                  Trace BVH + VSM Tick
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const inv = vsmCache.invalidateDynamicBounds([-4, -4], [4, 4], 40);
                    setVsmReport(`Invalidated ${inv} dirty VSM pages`);
                  }}
                  className="px-2 py-1 rounded bg-zinc-900 border border-white/10 hover:bg-zinc-800 text-[11px] whitespace-nowrap shrink-0"
                >
                  Invalidate Dirty
                </button>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-sky-300">{bvhResult}</div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">{vsmReport}</div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">02 & 22. TAA, FSR-Lite & Anamorphic Blur</div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>FSR Render Scale</span>
                  <span className="font-mono tabular-nums text-white">{Math.round(fsrRatio * 100)}% ({fsrInfo.internalWidth}x{fsrInfo.internalHeight})</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.0}
                  step={0.05}
                  disabled={readOnly}
                  value={fsrRatio}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setFsrRatio(val);
                    onUpdateEnvironment((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, fsrScaleRatio: val, renderScale: val },
                    }));
                  }}
                  className="w-full"
                />
              </label>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                Saved Pixels: {fsrInfo.pixelSavingsPct}% · Jitter: [{halton[0]}, {halton[1]}]
              </div>
              <div className="flex flex-wrap gap-3 pt-1">
                <label className="flex items-center gap-1.5 text-[11px]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(pp?.perObjectMotionBlur)}
                    onChange={(e) =>
                      onUpdateEnvironment((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, perObjectMotionBlur: e.target.checked, motionBlurEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>Object Motion Blur</span>
                </label>
                <label className="flex items-center gap-1.5 text-[11px]">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(pp?.anamorphicFlareEnabled)}
                    onChange={(e) =>
                      onUpdateEnvironment((prev) => ({
                        ...prev,
                        postProcess: { ...prev.postProcess, anamorphicFlareEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span>Anamorphic Flare</span>
                </label>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                Streak Gain: {computeAnamorphicLensFlare([1.8, 1.4, 1.2], 1.0, pp?.anamorphicFlareIntensity ?? 0.65).streakWidthRatio} · Blur Px: {evaluatePerObjectMotionBlur([0.48, 0.5], [0.51, 0.5]).blurLengthPx}
              </div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">03 & 04. Subsurface SSS & Weather Wetness</div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                Wetness Factor: {wetnessInfo.wetnessFactor} · Surface Roughness: {wetnessInfo.wetRoughness} · Ripples: {wetnessInfo.puddleRippleStrength}
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Manual Weather Wetness Override</span>
                  <span className="font-mono tabular-nums text-white">{(pp?.weatherWetnessStrength ?? 0).toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  disabled={readOnly}
                  value={pp?.weatherWetnessStrength ?? 0}
                  onChange={(e) =>
                    onUpdateEnvironment((prev) => ({
                      ...prev,
                      postProcess: { ...prev.postProcess, weatherWetnessStrength: Number(e.target.value) },
                    }))
                  }
                  className="w-full"
                />
              </label>
              {selectedEntity?.meshRenderer ? (
                <div className="pt-1 border-t border-white/10 space-y-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span>SSS on {selectedEntity.name}</span>
                    <span className="font-mono tabular-nums text-sky-300">
                      {evaluateSubsurfaceScattering({
                        normal: [0, 1, 0],
                        lightDir: [0.2, 0.6, -0.7],
                        viewDir: [0, 0.3, 0.95],
                        baseColor: [0.85, 0.65, 0.55],
                        subsurfaceColor: [0.95, 0.32, 0.22],
                        strength: selectedEntity.meshRenderer.subsurfaceStrength ?? 0.4,
                        thickness: selectedEntity.meshRenderer.subsurfaceThickness ?? 0.35,
                        dualSpecularLobe: selectedEntity.meshRenderer.dualSpecularLobe ?? 0.25,
                      }).dualSpecGain}x spec
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    disabled={readOnly}
                    value={selectedEntity.meshRenderer.subsurfaceStrength ?? 0}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onUpdateScene((prev) => ({
                        ...prev,
                        entities: prev.entities.map((ent) =>
                          ent.id === selectedEntity.id && ent.meshRenderer
                            ? {
                                ...ent,
                                meshRenderer: {
                                  ...ent.meshRenderer,
                                  subsurfaceStrength: val,
                                  subsurfaceColor: ent.meshRenderer.subsurfaceColor ?? [0.92, 0.35, 0.25],
                                  dualSpecularLobe: ent.meshRenderer.dualSpecularLobe ?? 0.35,
                                },
                              }
                            : ent,
                        ),
                      }));
                    }}
                    className="w-full"
                  />
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500">Select a Mesh entity to tune SSS & Dual-Specular.</p>
              )}
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  onUpdateScene((prev) => {
                    const res = createEntityInScene(prev, { name: 'Puddle_Decal', preset: 'Decal' });
                    return {
                      ...res.scene,
                      entities: res.scene.entities.map((e) =>
                        e.id === res.createdId
                          ? { ...e, transform: { ...e.transform, position: [0, 0.05, 0] } }
                          : e,
                      ),
                    };
                  }, 'Spawned 3D Decal Projector');
                  const proj = projectDecalBoxOntoPoint([0, 0, 0], [1, 1, 1], [0.2, 0.1, -0.3]);
                  onLog('INFO', 'Decals', `Spawned 3D Decal Projector (test UV ${proj.uv[0]}, ${proj.uv[1]})`);
                }}
                className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px] whitespace-nowrap shrink-0"
              >
                + Spawn 3D Decal Projector
              </button>
            </div>
          </div>
        )}

        {tab === 'gameplay' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">05 & 23. Behavior Tree & Utility AI Slots</div>
              <div className="flex flex-wrap gap-2">
                {(['canSeeTarget', 'isAlerted'] as const).map((k) => (
                  <label key={k} className="flex items-center gap-1 text-[11px]">
                    <input
                      type="checkbox"
                      checked={Boolean(btBlackboard[k])}
                      onChange={(e) => setBtBlackboard((prev) => ({ ...prev, [k]: e.target.checked }))}
                    />
                    <span>{k}</span>
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const tree = createDefaultBehaviorTreeConfig();
                    const res = stepBehaviorTreeGraph(tree, btBlackboard);
                    setBtTraceText(`Root=${res.rootStatus} · Actions=[${res.executedActions.join(', ')}]`);
                  }}
                  className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] whitespace-nowrap shrink-0"
                >
                  Step Behavior Tree
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const smartRes = evaluateUtilityAiAndReserveSlot(
                      selectedEntity?.id ?? 'npc_demo',
                      selectedEntity?.transform.position ?? [0, 0, 0],
                      { fatigue: 0.82, injury: 0.45, smithing: 0.3 },
                      sceneDoc.entities
                        .filter((e) => e.smartObject?.enabled)
                        .map((e) => ({ entityId: e.id, pos: e.transform.position, smartObject: e.smartObject! })),
                    );
                    setBtTraceText(
                      smartRes.chosenEntityId
                        ? `Utility reserved ${smartRes.chosenType} (score ${smartRes.utilityScore})`
                        : 'No SmartObject in scene — add SmartObject component',
                    );
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px] whitespace-nowrap shrink-0"
                >
                  Test Utility Slot
                </button>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-sky-300">{btTraceText}</div>
              <div className="pt-1 border-t border-white/10 flex items-center justify-between text-[11px]">
                <span>08. Season & NPC Schedule ({scheduleInfo.activity})</span>
                <select
                  value={season}
                  onChange={(e) => setSeason(e.target.value as 'Spring' | 'Summer' | 'Autumn' | 'Winter')}
                  className="bg-[#09090b] border border-white/10 rounded px-1.5 py-0.5 text-[11px]"
                >
                  <option value="Spring">Spring</option>
                  <option value="Summer">Summer</option>
                  <option value="Autumn">Autumn</option>
                  <option value="Winter">Winter</option>
                </select>
              </div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">06. Branching Dialogue Graph Runner</div>
              {dialogueState?.active ? (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-amber-300">{dialogueState.speaker}</div>
                  <div className="p-2 rounded bg-[#09090b] border border-white/10 text-[11px] text-zinc-200">
                    {dialogueState.fullText}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {dialogueState.availableChoices.map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          const dlg = selectedEntity?.dialogueGraph ?? createDefaultComponent('dialogueGraph').dialogueGraph!;
                          setDialogueState((prev) => (prev ? selectDialogueChoice(dlg, prev, ch.id) : null));
                        }}
                        className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px]"
                      >
                        {ch.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] text-zinc-400">
                    Preview branching NPC dialogue with quest/item conditions and subtitle cadence.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const dlg = selectedEntity?.dialogueGraph ?? createDefaultComponent('dialogueGraph').dialogueGraph!;
                      setDialogueState(startDialogueSession(dlg));
                    }}
                    className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px]"
                  >
                    Start Dialogue Preview
                  </button>
                </div>
              )}
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">07 & 24. Combat Combo, Hit-Stop & Statuses</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const actor = selectedEntity?.combatActor ?? createDefaultComponent('combatActor').combatActor!;
                    const res = stepCombatComboState(actor, combatState, 0.08, true, combatState.phase === 'Active');
                    setCombatState(res.nextState);
                    setCombatFeedback(
                      `Step #${res.nextState.comboIndex + 1} · ${res.nextState.phase} · Dmg ${res.activeDamage} · Trauma ${res.nextState.cameraTrauma.toFixed(2)}`,
                    );
                  }}
                  className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[11px]"
                >
                  Buffer Attack + Step
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const actor = selectedEntity?.combatActor ?? createDefaultComponent('combatActor').combatActor!;
                    const res = stepCombatComboState(actor, combatState, 0.09, false, true);
                    setCombatState(res.nextState);
                    setCombatFeedback(
                      `Tick · ${res.nextState.phase} · HitStop ${res.nextState.hitStopRemainingMs.toFixed(0)}ms · Dilation ${res.timeDilation}`,
                    );
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px]"
                >
                  Advance + Confirm Hit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const st = applyAndStepStatusEffects([], { id: 'Burn', durationSec: 4, dps: 12 }, 0.5, { Burn: 0.2 });
                    setCombatFeedback(`Status Burn x${st.nextStatuses[0]?.stacks ?? 0} · DoT=${st.totalDotDamage}`);
                  }}
                  className="px-2 py-1 rounded bg-zinc-900 border border-white/10 hover:bg-zinc-800 text-[11px]"
                >
                  Apply Burn Stack
                </button>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-amber-300">{combatFeedback}</div>
            </div>
          </div>
        )}

        {tab === 'physics' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">09 & 25. XPBD Cloth & Mesh Slicer</div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    stepXpbdCloth(clothState, 0.016, { windVec: [3.2, 0.4, 1.4], sphereColliders: [{ center: [0, 1.8, 0.2], radius: 0.4 }] });
                    setClothStepCount((c) => c + 1);
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px]"
                >
                  Step XPBD ({clothStepCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const sliced = sliceBoxMeshAlongPlane([1, 1, 1], [0.1, 0, 0], [1, 0.3, 0]);
                    setSliceSummary(`Split Vols: ${sliced.positiveHalf.estimatedVolume} / ${sliced.negativeHalf.estimatedVolume} m³ · Cut Area ${sliced.cutArea}`);
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px]"
                >
                  Slice Box Plane
                </button>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-sky-300">
                Bottom Cloth Tip Y: {clothState.particles[clothState.particles.length - 1].pos[1].toFixed(3)}m
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">{sliceSummary}</div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">10, 12 & 26. Motion Match, Vehicle & Lip-Sync</div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Character Speed (m/s)</span>
                  <span className="font-mono tabular-nums text-white">{motionSpeed.toFixed(1)} → {motionMatch.matchedClip}</span>
                </div>
                <input type="range" min={0} max={9} step={0.2} value={motionSpeed} onChange={(e) => setMotionSpeed(Number(e.target.value))} className="w-full" />
              </label>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label>
                  <span>Left Ground Y ({footLeftY.toFixed(2)})</span>
                  <input type="range" min={-0.3} max={0.5} step={0.05} value={footLeftY} onChange={(e) => setFootLeftY(Number(e.target.value))} className="w-full" />
                </label>
                <label>
                  <span>Right Ground Y ({footRightY.toFixed(2)})</span>
                  <input type="range" min={-0.3} max={0.5} step={0.05} value={footRightY} onChange={(e) => setFootRightY(Number(e.target.value))} className="w-full" />
                </label>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                Pelvis Drop: {footLock.pelvisDrop}m · LipSync AA: {evaluateAudioLipSyncMorphs([0.2, -0.4, 0.5, -0.3]).viseme_AA} · Retarget Scale: {retargetBonePositions({ Spine: [0, 1, 0] }, { Spine: 'Spine_01' }, 1.7, 2.04).Spine_01[1]}
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-white/10">
                <span className="font-mono tabular-nums text-[11px] text-emerald-300">
                  G{vehicleState.gear} · {vehicleState.rpm} RPM · {(vehicleState.speedMs * 3.6).toFixed(0)} km/h
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const vComp = createDefaultComponent('vehicle').vehicle!;
                    const step = stepRaycastVehicleDrivetrain(vComp, vehicleState, [0.28, 0.28, 0.28, 0.28], 1.0, 0, 0.1);
                    setVehicleState(step.nextState);
                  }}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px]"
                >
                  Throttle +
                </button>
              </div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">11. Wave Function Collapse (WFC) Level Gen</div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={wfcSeed}
                  onChange={(e) => setWfcSeed(Number(e.target.value) || 1)}
                  className="w-20 bg-[#09090b] border border-white/10 rounded px-2 py-1 text-[11px] font-mono"
                />
                <select
                  value={wfcSize}
                  onChange={(e) => setWfcSize(Number(e.target.value))}
                  className="bg-[#09090b] border border-white/10 rounded px-2 py-1 text-[11px]"
                >
                  <option value={4}>4x4</option>
                  <option value={5}>5x5</option>
                  <option value={6}>6x6</option>
                </select>
                <button
                  type="button"
                  onClick={() => setWfcPreview(runWaveFunctionCollapse(wfcSize, wfcSize, wfcSeed))}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px]"
                >
                  Solve
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    onUpdateScene((prev) => instantiateWfcToScene(prev, wfcPreview, 3.5), `Generated WFC ${wfcPreview.cols}x${wfcPreview.rows} layout`);
                    onLog('INFO', 'WFC', `Spawned WFC level (seed ${wfcPreview.seed})`);
                  }}
                  className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] whitespace-nowrap shrink-0"
                >
                  Spawn in Scene
                </button>
              </div>
              <div
                className="grid gap-0.5 pt-1"
                style={{ gridTemplateColumns: `repeat(${wfcPreview.cols}, minmax(0, 1fr))` }}
              >
                {wfcPreview.tiles.map((t, i) => (
                  <div
                    key={i}
                    title={t}
                    className={`h-4 rounded-[2px] text-[9px] flex items-center justify-center font-mono ${
                      t === 'WallBlock'
                        ? 'bg-zinc-700 text-zinc-300'
                        : t === 'PillarHall'
                        ? 'bg-amber-600/40 text-amber-200'
                        : t.startsWith('Corridor')
                        ? 'bg-sky-600/35 text-sky-200'
                        : 'bg-emerald-900/40 text-emerald-300'
                    }`}
                  >
                    {t === 'WallBlock' ? '#' : t === 'PillarHall' ? 'O' : t === 'Floor' ? '.' : '+'}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'editor' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">13 & 28. Vertex Paint Brush & Wind Zones</div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label>
                  <span>Radius ({brushRadius.toFixed(1)}m)</span>
                  <input type="range" min={0.4} max={5} step={0.2} value={brushRadius} onChange={(e) => setBrushRadius(Number(e.target.value))} className="w-full" />
                </label>
                <label>
                  <span>Strength ({brushStrength.toFixed(2)})</span>
                  <input type="range" min={0.1} max={1} step={0.05} value={brushStrength} onChange={(e) => setBrushStrength(Number(e.target.value))} className="w-full" />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={readOnly || !selectedEntity?.meshRenderer}
                  onClick={() => {
                    if (!selectedEntity?.meshRenderer) return;
                    const stroke = applyVertexPaintBrushStroke(
                      [0, 0, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 1],
                      selectedEntity.meshRenderer.vertexColorMask ?? [0, 0, 0, 0],
                      [0, 0, 0],
                      brushRadius,
                      brushStrength,
                      1.0,
                    );
                    onUpdateScene(
                      (prev) => ({
                        ...prev,
                        entities: prev.entities.map((e) =>
                          e.id === selectedEntity.id && e.meshRenderer
                            ? { ...e, meshRenderer: { ...e.meshRenderer, vertexColorMask: stroke.updatedWeights } }
                            : e,
                        ),
                      }),
                      `Painted ${stroke.paintedVertexCount} vertices on ${selectedEntity.name}`,
                    );
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-white text-[11px]"
                >
                  Apply Vertex Stroke
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    onUpdateScene((prev) => {
                      const res = createEntityInScene(prev, { name: 'Foliage_WindZone', preset: 'Empty' });
                      const wz = createDefaultComponent('windZone').windZone!;
                      return {
                        ...res.scene,
                        entities: res.scene.entities.map((e) =>
                          e.id === res.createdId
                            ? { ...e, transform: { ...e.transform, position: [0, 2, 0] }, windZone: wz }
                            : e,
                        ),
                      };
                    }, 'Spawned Foliage Wind Zone');
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px] flex items-center gap-1"
                >
                  <Wind className="w-3 h-3 text-cyan-400" aria-hidden="true" />
                  <span>+ Wind Zone</span>
                </button>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                Sample Wind Sway: [{evaluateFoliageWindDisplacement([1, 0, 1], [{ pos: [0, 0, 0], zone: createDefaultComponent('windZone').windZone! }], 1.2).join(', ')}]
              </div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">14 & 19. Scene Diff & Named Checkpoints</div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={checkpointName}
                  onChange={(e) => setCheckpointName(e.target.value)}
                  className="flex-1 bg-[#09090b] border border-white/10 rounded px-2 py-1 text-[11px]"
                />
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const chk = createNamedSceneCheckpoint(sceneDoc, checkpointName);
                    onUpdateScene(
                      (prev) => ({ ...prev, checkpoints: [chk, ...(prev.checkpoints ?? [])].slice(0, 12) }),
                      `Saved checkpoint '${chk.name}'`,
                    );
                  }}
                  className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] whitespace-nowrap shrink-0"
                >
                  Save Checkpoint
                </button>
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {(sceneDoc.checkpoints ?? []).map((chk: SceneCheckpointMeta) => (
                  <div key={chk.id} className="flex items-center justify-between gap-2 text-[11px] bg-[#09090b] px-2 py-1 rounded border border-white/5">
                    <span className="truncate">{chk.name} · {chk.entityCount} ent</span>
                    <div className="flex gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const base = JSON.parse(chk.snapshotJson) as SceneDocument;
                          const diff = computeSemanticSceneDiff(base, sceneDoc);
                          setDiffSummary(`+${diff.added.length} / -${diff.removed.length} / ~${diff.modified.length} modified`);
                        }}
                        className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                      >
                        Diff
                      </button>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => {
                          onUpdateScene((prev) => restoreSceneFromCheckpoint(chk, prev.checkpoints ?? []), `Restored checkpoint '${chk.name}'`);
                        }}
                        className="px-1.5 py-0.5 rounded bg-amber-600/30 hover:bg-amber-600/50 text-amber-200"
                      >
                        Restore
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-sky-300">{diffSummary}</div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">15, 16 & 27. Flamegraph & Gameplay Tests</div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleStepFlamegraph}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px]"
                >
                  Capture Flame Span
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const suite = runGameplayUnitTestSuite(sceneDoc);
                    const bot = runPlaytestMacroAssertion(sceneDoc, [{ tick: 1, moveAxis: [0, 1], jump: false, attack: false }], telemetry?.fps ? [telemetry.fps] : []);
                    setTestResults([...suite, { id: 'bot_macro', name: 'Playtest Bot Macro', passed: bot.passed, details: bot.summary }]);
                  }}
                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px]"
                >
                  Run All Tests
                </button>
              </div>
              {latestFlame && (
                <div className="flex h-3 w-full rounded overflow-hidden bg-zinc-900">
                  {latestFlame.spans.map((sp) => (
                    <div
                      key={sp.name}
                      title={`${sp.name}: ${sp.durationMs}ms`}
                      style={{ width: `${Math.max(8, (sp.durationMs / Math.max(0.1, latestFlame.totalMs)) * 100)}%` }}
                      className={
                        sp.category === 'Render'
                          ? 'bg-sky-500'
                          : sp.category === 'Physics'
                          ? 'bg-amber-500'
                          : sp.category === 'Animation'
                          ? 'bg-emerald-500'
                          : 'bg-zinc-500'
                      }
                    />
                  ))}
                </div>
              )}
              <div className="space-y-1 max-h-20 overflow-y-auto">
                {testResults.map((t) => (
                  <div key={t.id} className="flex items-center justify-between text-[11px]">
                    <span className={t.passed ? 'text-emerald-400' : 'text-red-400'}>
                      {t.passed ? 'PASS' : 'FAIL'} · {t.name}
                    </span>
                    <span className="text-zinc-500 truncate max-w-[130px]">{t.details}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'audioNet' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">17 & 29. Spatial HRTF & Adaptive Music Stems</div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Occluding Walls (Ray Audio)</span>
                  <span className="font-mono tabular-nums text-white">{wallCount} walls → {hrtf.lowPassCutoffHz} Hz</span>
                </div>
                <input type="range" min={0} max={4} step={1} value={wallCount} onChange={(e) => setWallCount(Number(e.target.value))} className="w-full" />
              </label>
              <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                Pan: {hrtf.panStereo} · ITD: {hrtf.itdDelayMs}ms · RT60: {hrtf.rt60Seconds}s
              </div>
              <div className="pt-1 border-t border-white/10 space-y-1.5">
                <div className="text-[11px] text-zinc-300">Beat-Synced Stem Mood (120 BPM)</div>
                <div className="flex flex-wrap gap-1">
                  {(['Exploration', 'Tension', 'Combat', 'Victory'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        setMusicMood(m);
                        const cur = sceneDoc.musicStems ?? createDefaultAdaptiveMusicStems();
                        const stepped = stepAdaptiveMusicStems(cur, m, 2.4, 0.25);
                        onUpdateScene((prev) => ({ ...prev, musicStems: stepped.nextState }), `Music mood -> ${m}`);
                      }}
                      className={`px-2 py-0.5 rounded text-[11px] ${
                        musicMood === m ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">18 & 20. Lag Rewind & Meshlet Streaming</div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Simulated Client Ping</span>
                  <span className="font-mono tabular-nums text-white">{rewindPingMs} ms</span>
                </div>
                <input type="range" min={0} max={250} step={10} value={rewindPingMs} onChange={(e) => setRewindPingMs(Number(e.target.value))} className="w-full" />
              </label>
              <button
                type="button"
                onClick={() => {
                  const buf = new ServerHitboxRewindBuffer(250);
                  buf.recordFrame(1000, [{ entityId: 'target', position: [0, 1, 0], halfExtents: [0.6, 1, 0.6] }]);
                  buf.recordFrame(1120, [{ entityId: 'target', position: [1.2, 1, 0], halfExtents: [0.6, 1, 0.6] }]);
                  buf.recordFrame(1240, [{ entityId: 'target', position: [2.4, 1, 0], halfExtents: [0.6, 1, 0.6] }]);
                  const res = buf.evaluateRewoundHit('target', [1.2, 1, 6], [0, 0, -1], rewindPingMs, 1240);
                  const clusters = buildMeshletClusters([0, 0, 0, 1, 0, 0, 0, 1, 0], 64);
                  setRewindResult(`Rewind@${res.rewoundToMs}ms hit=${res.hit} · Meshlets=${clusters.length}`);
                }}
                className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px]"
              >
                Verify Hitbox Rewind
              </button>
              <div className="text-[11px] font-mono tabular-nums text-sky-300">{rewindResult}</div>
              <div className="text-[11px] text-zinc-400">
                Progressive Stream Top: {streamQueue.slice(0, 3).map((q) => `${q.name}(${q.distance}m)`).join(' · ') || 'Empty'}
              </div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#141418] space-y-2">
              <div className="font-semibold text-white">30. Keybind Remapper, Crash & Mod Loader</div>
              <div className="grid grid-cols-2 gap-1.5">
                {Object.entries(keybinds).map(([act, key]) => (
                  <button
                    key={act}
                    type="button"
                    onClick={() => {
                      const nextKey = key === 'Space' ? 'F' : key === 'F' ? 'Space' : key === 'E' ? 'Q' : 'E';
                      setKeybinds((prev) => remapKeybindSafe(prev, act, nextKey).bindings);
                    }}
                    className="flex items-center justify-between px-2 py-1 rounded bg-[#09090b] border border-white/10 text-[11px] hover:border-blue-500/40"
                  >
                    <span className="text-zinc-400">{act}</span>
                    <span className="font-mono text-white">{key}</span>
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                value={modJson}
                onChange={(e) => setModJson(e.target.value)}
                className="w-full bg-[#09090b] border border-white/10 rounded p-1.5 text-[10px] font-mono text-zinc-300"
              />
              <div className="flex items-center justify-between text-[11px]">
                <span className={modValidation.valid ? 'text-emerald-400' : 'text-red-400'}>
                  {modValidation.valid ? `Mod Valid: ${modValidation.name} (${modValidation.entryCount})` : modValidation.errors.join(', ')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const snap = buildCrashTelemetrySnapshot(sceneDoc, 'Manual diagnostic snapshot');
                    onLog('INFO', 'Telemetry', `Snapshot ${snap.checksum} (${snap.entityCount} entities)`);
                  }}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-white"
                >
                  Export Snapshot
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'catalog' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <input
                type="text"
                placeholder="Filter 30 Next-Gen upgrade features..."
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                className="w-72 bg-[#141418] border border-white/10 rounded px-2.5 py-1 text-xs text-white"
              />
              <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                Showing {filteredCatalog.length} of 30 features
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {filteredCatalog.map((feat) => (
                <div key={feat.id} className="p-2.5 rounded border border-white/10 bg-[#141418] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-white truncate">
                      {String(feat.id).padStart(2, '0')}. {feat.title}
                    </span>
                    <span className="text-[10px] font-mono text-sky-400 shrink-0">{feat.pillar}</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-snug">{feat.summary}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
