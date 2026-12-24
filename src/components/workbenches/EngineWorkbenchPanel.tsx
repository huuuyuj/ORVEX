import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Box,
  Crosshair,
  Droplets,
  Hammer,
  Languages,
  Layers,
  Lock,
  Play,
  RefreshCw,
  Search,
  Sun,
  Unlock,
  Volume2,
} from 'lucide-react';
import {
  BehaviorTreeNode,
  CraftingRecipe,
  DEFAULT_INPUT_BINDINGS,
  DialogueNode,
  FsmTransition,
  LOCALIZATION_TABLE,
  LocaleCode,
  SphFluidSolver,
  applyHydraulicErosion,
  bakeSceneLightmaps,
  castDebugRayInScene,
  craftItem,
  generateProceduralDungeon,
  generateVoronoiFractureShards,
  generateVoxelGridSurface,
  playProceduralSynthTone,
  stepFiniteStateMachine,
  stepSoftBodyVolume,
  stepVehicleSuspension,
  tickBehaviorTree,
} from '../../engine/systems/packs/advancedSystems';
import {
  ENGINE_100_CAPABILITIES,
  KitbashPropKind,
  spawnCsgStructureInScene,
  spawnKitbashPropInScene,
} from '../../engine/world/csgBuilder';
import {
  NetcodeLatencySimulator,
  WfcTileKind,
  computeAdaptiveMusicMix,
  computeOceanBuoyancyForces,
  computeSpatialAudioAcoustics,
  evaluateBlendShapeWeights,
  evaluateCombatHitMatrix,
  evaluateJointConstraint,
  evaluateNlaMixerTracks,
  generateWfcTileGrid,
  parseBvhMotionHeader,
  planGoapActions,
  retargetRigPose,
  scatterProceduralBiome,
  solveFabrikIk,
  stepProjectileBallistics,
} from '../../engine/systems/packs/engineSystems80';
import { buildAutoLodGroupComponent, buildBasePrimitiveGeometry } from '../../engine/graphics/meshLod';
import {
  LagCompHitResult,
  NetEntitySnapshot,
  NetcodeRoomTelemetry,
  NetworkReplayPlayer,
  NetworkReplayRecorder,
  OrvexNetcodeClient,
  OrvexReplayFile,
  ReplicationGraphEngine,
} from '../../engine/network/netcode';
import {
  ShapeCastKind,
  evaluateHitboxHurtboxOverlaps,
  shapeCastScene,
} from '../../engine/physics/physicsWorld';
import { createEntityInScene, generateUuidHex } from '../../engine/scene/sceneOps';
import type { EntityData, SceneDocument, Vec3 } from '../../engine/core/types';
import { OrvexLocaleCode, getFontStackForLocale, sharedLocalization } from '../../engine/gameplay/localization';
import { UiTemplateKitId, spawnUiTemplateKit } from '../../engine/scene/uiLayout';

export interface WorkbenchDebugRay {
  origin: Vec3;
  dir: Vec3;
  maxDist: number;
  hitPoint?: Vec3;
  shape?: ShapeCastKind;
  radius?: number;
  halfExtents?: Vec3;
  capsuleHeight?: number;
}

interface EngineWorkbenchPanelProps {
  sceneDoc: SceneDocument;
  selectedEntity: EntityData | null;
  readOnly: boolean;
  debugRay: WorkbenchDebugRay | null;
  netEngine?: ReplicationGraphEngine;
  netSnapshots?: NetEntitySnapshot[];
  onUpdateScene: (updater: (prev: SceneDocument) => SceneDocument, logMsg?: string) => void;
  onSelectEntity: (id: string | null) => void;
  onDebugRayChange: (ray: WorkbenchDebugRay | null) => void;
  onSendLockAction?: (entityId: string, lock: boolean) => void;
  onLog: (level: 'INFO' | 'WARN' | 'ERROR', category: string, message: string) => void;
}

type WorkbenchTab = 'physics' | 'procgen' | 'csg' | 'rig' | 'ai' | 'audio' | 'matrix';

const SAMPLE_BT: BehaviorTreeNode = {
  id: 'root',
  kind: 'Selector',
  label: 'GuardRoot',
  children: [
    {
      id: 'combat',
      kind: 'Sequence',
      label: 'CombatSeq',
      children: [
        { id: 'c1', kind: 'Condition', label: 'HasTarget', key: 'hasTarget' },
        { id: 'c2', kind: 'Condition', label: 'InRange', key: 'inRange' },
        { id: 'a1', kind: 'Action', label: 'FireBurst', key: 'didFire' },
      ],
    },
    { id: 'patrol', kind: 'Action', label: 'PatrolWaypoint', key: 'didPatrol' },
  ],
};

const SAMPLE_FSM_TRANSITIONS: FsmTransition[] = [
  { fromId: 'Idle', toId: 'Patrol', event: 'StartPatrol' },
  { fromId: 'Patrol', toId: 'Chase', event: 'SpotEnemy' },
  { fromId: 'Chase', toId: 'Attack', event: 'EnterRange' },
  { fromId: 'Attack', toId: 'Patrol', event: 'LostEnemy' },
  { fromId: 'Chase', toId: 'Idle', event: 'Reset' },
];

const DIALOGUE_GRAPH: Record<string, DialogueNode> = {
  start: {
    id: 'start',
    speaker: 'Chief Engineer Vex',
    text: 'The orbital beacon lost telemetry. Can you inspect the lower thruster bay?',
    questObjective: 'Inspect Orbital Beacon',
    choices: [
      { label: 'Accept mission (+1 Titanium Cell)', nextId: 'accept' },
      { label: 'Ask about local hazards', nextId: 'hazards' },
    ],
  },
  accept: {
    id: 'accept',
    speaker: 'Chief Engineer Vex',
    text: 'Uploading beacon coordinates to your HUD now. Stay sharp.',
    questObjective: 'Active: Reach Sector 4 Beacon',
    choices: [{ label: 'Restart dialogue', nextId: 'start' }],
  },
  hazards: {
    id: 'hazards',
    speaker: 'Chief Engineer Vex',
    text: 'Watch for plasma vents and fractured hull debris near the ridge.',
    choices: [{ label: 'Got it, I will take the mission', nextId: 'accept' }],
  },
};

const CRAFT_RECIPE: CraftingRecipe = {
  id: 'shield_cell',
  outputItem: 'Aegis Shield Cell',
  ingredients: [
    { item: 'TitaniumScrap', count: 2 },
    { item: 'PlasmaCore', count: 1 },
  ],
};

export const EngineWorkbenchPanel: React.FC<EngineWorkbenchPanelProps> = ({
  sceneDoc,
  selectedEntity,
  readOnly,
  debugRay,
  netEngine,
  netSnapshots,
  onUpdateScene,
  onSelectEntity,
  onDebugRayChange,
  onSendLockAction,
  onLog,
}) => {
  const [subTab, setSubTab] = useState<WorkbenchTab>('physics');

  // Physics & ShapeCast state
  const sphRef = useRef<SphFluidSolver>(new SphFluidSolver(48));
  const [sphTickCount, setSphTickCount] = useState(0);
  const [softState, setSoftState] = useState({ compressionY: 0.14, velocityY: 0, radialBulge: 1.05 });
  const [vehThrottle, setVehThrottle] = useState(0.75);
  const [vehSteer, setVehSteer] = useState(0.2);
  const [vehSpeedMs, setVehSpeedMs] = useState(4.5);
  const [vehInfo, setVehInfo] = useState('0 km/h · Gear 1 · 900 RPM');

  const [castShape, setCastShape] = useState<ShapeCastKind>('Sphere');
  const [castRadius, setCastRadius] = useState(0.5);
  const [castCapsuleH, setCastCapsuleH] = useState(1.6);
  const [rayOrigin, setRayOrigin] = useState<Vec3>([0, 2.2, 6]);
  const [rayDir, setRayDir] = useState<Vec3>([0, -0.22, -1]);
  const [rayReport, setRayReport] = useState<string>('No shape cast yet.');

  // ProcGen & Lightmap state
  const [dungeonSeed, setDungeonSeed] = useState(1337);
  const [dungeonGrid, setDungeonGrid] = useState<number[][] | null>(null);
  const [lightmapReport, setLightmapReport] = useState<string | null>(null);

  // AI, Quest, Crafting, Input & Locale state
  const [blackboard, setBlackboard] = useState<Record<string, boolean>>({
    hasTarget: true,
    inRange: false,
  });
  const [btResult, setBtResult] = useState<string>('Ready');
  const [fsmState, setFsmState] = useState('Idle');
  const [dialogueId, setDialogueId] = useState('start');
  const [inventory, setInventory] = useState<Record<string, number>>({
    TitaniumScrap: 4,
    PlasmaCore: 2,
    'Aegis Shield Cell': 0,
  });
  const [locale, setLocale] = useState<LocaleCode>('en');

  // Audio Synth + Hot-Reload & Sync state
  const [waveform, setWaveform] = useState<OscillatorType>('sawtooth');
  const [freqHz, setFreqHz] = useState(220);
  const [lowShelfDb, setLowShelfDb] = useState(3);
  const [highShelfDb, setHighShelfDb] = useState(-2);
  const [dotnetOut, setDotnetOut] = useState<string | null>(null);
  const [entityLocked, setEntityLocked] = useState(false);

  // 80-Feature Lab States
  const [buoyPosY, setBuoyPosY] = useState(-0.35);
  const [buoyVelY, setBuoyVelY] = useState(0);
  const [ballisticsPos, setBallisticsPos] = useState<Vec3>([0, 1.5, 0]);
  const [ballisticsVel, setBallisticsVel] = useState<Vec3>([14, 7.5, 0]);
  const [ikTarget, setIkTarget] = useState<Vec3>([1.3, 1.4, 0.4]);
  const [nlaTime, setNlaTime] = useState(1.1);
  const [wfcSeed, setWfcSeed] = useState(42);
  const [wfcGrid, setWfcGrid] = useState<WfcTileKind[][]>(() => generateWfcTileGrid(8, 6, 42));
  const [combatZone, setCombatZone] = useState<'Head' | 'Torso' | 'Limb'>('Head');
  const [combatArmor, setCombatArmor] = useState(35);
  const [netRtt, setNetRtt] = useState(64);
  const [netJitter, setNetJitter] = useState(10);
  const [netLoss, setNetLoss] = useState(4);
  const fallbackNetEngineRef = useRef<ReplicationGraphEngine>(new ReplicationGraphEngine());
  const activeNetEngine = netEngine ?? fallbackNetEngineRef.current;
  const [manualNetTick, setManualNetTick] = useState(0);
  const [manualNetSnapshots, setManualNetSnapshots] = useState<NetEntitySnapshot[]>([]);
  const netSimRef = useRef<NetcodeLatencySimulator>(new NetcodeLatencySimulator());
  const netClientRef = useRef<OrvexNetcodeClient | null>(null);
  const [netClientTelemetry, setNetClientTelemetry] = useState<NetcodeRoomTelemetry | null>(null);
  const [netRoomInput, setNetRoomInput] = useState('arena-1');
  const [netStateReport, setNetStateReport] = useState('Replication Graph ready.');
  const [roomsList, setRoomsList] = useState<
    Array<{
      roomId: string;
      roomName?: string;
      sceneName?: string;
      maxPlayers?: number;
      tickRateHz?: number;
      peerCount: number;
      tick: number;
    }>
  >([]);
  const [newRoomName, setNewRoomName] = useState('Arena Alpha');
  const [newRoomMaxPlayers, setNewRoomMaxPlayers] = useState(16);
  const [lagCompStatus, setLagCompStatus] = useState<string>('Ready (1500ms server rewind)');
  const replayRecorderRef = useRef<NetworkReplayRecorder>(new NetworkReplayRecorder(3600));
  const replayPlayerRef = useRef<NetworkReplayPlayer>(new NetworkReplayPlayer());
  const [isRecordingReplay, setIsRecordingReplay] = useState(false);
  const [savedReplaysList, setSavedReplaysList] = useState<
    Array<{ filename: string; name?: string; durationMs?: number; frameCount?: number }>
  >([]);
  const [activeReplayMeta, setActiveReplayMeta] = useState<OrvexReplayFile | null>(null);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1.0);
  const [replayScrubMs, setReplayScrubMs] = useState(0);
  const [musicIntensity, setMusicIntensity] = useState(0.55);
  const [matrixQuery, setMatrixQuery] = useState('');
  const [matrixCategory, setMatrixCategory] = useState<string>('ALL');

  const refreshMultiplayerDirectories = async () => {
    try {
      const [roomsRes, replaysRes] = await Promise.all([
        fetch('/api/netcode/rooms'),
        fetch('/api/netcode/replays'),
      ]);
      if (roomsRes.ok) {
        const d = await roomsRes.json();
        if (Array.isArray(d.rooms)) setRoomsList(d.rooms);
      }
      if (replaysRes.ok) {
        const d = await replaysRes.json();
        if (Array.isArray(d.replays)) setSavedReplaysList(d.replays);
      }
    } catch {
      // ignore offline
    }
  };

  React.useEffect(() => {
    if (subTab === 'audio') {
      void refreshMultiplayerDirectories();
    }
  }, [subTab]);

  React.useEffect(() => {
    if (!replayPlaying) return;
    const timer = window.setInterval(() => {
      replayPlayerRef.current.step(0.05);
      setReplayScrubMs(replayPlayerRef.current.getPlayheadMs());
      if (!replayPlayerRef.current.isPlaying()) {
        setReplayPlaying(false);
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [replayPlaying]);

  const sphPreviewPoints = useMemo(() => {
    void sphTickCount;
    return sphRef.current.particles.slice(0, 64).map((p) => ({
      x: 50 + (p.x / 3.4) * 44,
      y: 88 - Math.min(3.5, Math.max(0, p.y)) * 22,
    }));
  }, [sphTickCount]);

  const handleStepSph = () => {
    for (let i = 0; i < 6; i++) sphRef.current.step(0.016);
    setSphTickCount((n) => n + 1);
  };

  const handleStepSoftVehicle = () => {
    const sb = selectedEntity?.softBody ?? {
      enabled: true,
      stiffness: 0.72,
      damping: 0.08,
      pressure: 1.25,
      volumeConservation: 0.9,
      vertexResolution: 12,
    };
    setSoftState((prev) => stepSoftBodyVolume(prev, sb, 0.02, 0.016));
    const veh = selectedEntity?.vehicle ?? {
      enabled: true,
      engineForce: 1850,
      brakeForce: 95,
      maxSteerDeg: 32,
      suspensionStiffness: 42,
      suspensionDamping: 5.5,
      suspensionRestLength: 0.45,
      wheelRadius: 0.38,
      gearRatio: 3.4,
    };
    const res = stepVehicleSuspension(veh, vehThrottle, vehSteer, false, vehSpeedMs, 0.05);
    setVehSpeedMs(res.nextSpeedMs);
    setVehInfo(`${res.telemetry.speedKmh} km/h · Gear ${res.telemetry.gear} · ${res.telemetry.rpm} RPM`);
  };

  const handleCastRay = () => {
    const hit = shapeCastScene(sceneDoc, {
      shape: castShape,
      origin: rayOrigin,
      dir: rayDir,
      maxDist: 60,
      radius: castRadius,
      halfExtents: [castRadius, castRadius, castRadius],
      capsuleHeight: castCapsuleH,
    });
    onDebugRayChange({
      origin: rayOrigin,
      dir: rayDir,
      maxDist: hit.distance,
      hitPoint: hit.hit ? hit.point : undefined,
      shape: castShape,
      radius: castRadius,
      halfExtents: [castRadius, castRadius, castRadius],
      capsuleHeight: castCapsuleH,
    });
    if (hit.hit && hit.entityId) {
      const target = sceneDoc.entities.find((e) => e.id === hit.entityId);
      setRayReport(`${castShape}Cast HIT ${target?.name ?? hit.entityId} at ${hit.distance}m`);
      onSelectEntity(hit.entityId);
    } else {
      setRayReport(`${castShape}Cast MISS (max ${hit.distance}m)`);
    }
  };

  const hitboxOverlaps = useMemo(
    () => evaluateHitboxHurtboxOverlaps(sceneDoc.entities),
    [sceneDoc.entities],
  );

  const displayedNetSnapshots = useMemo(() => {
    void manualNetTick;
    return netSnapshots && netSnapshots.length > 0 ? netSnapshots : manualNetSnapshots;
  }, [netSnapshots, manualNetSnapshots, manualNetTick]);

  const handleGenerateDungeon = () => {
    if (readOnly) return;
    const dun = generateProceduralDungeon(20, 20, dungeonSeed);
    setDungeonGrid(dun.grid);
    onUpdateScene((prev) => {
      let next = prev;
      let lastId: string | null = null;
      for (const room of dun.rooms) {
        const res = createEntityInScene(next, {
          name: `Dungeon_${room.kind}_${room.id}`,
          preset: 'Cube',
        });
        next = {
          ...res.scene,
          entities: res.scene.entities.map((e) =>
            e.id === res.createdId
              ? {
                  ...e,
                  transform: {
                    position: [room.x - 10 + room.w * 0.5, 0.25, room.z - 10 + room.d * 0.5],
                    rotation: [0, 0, 0],
                    scale: [room.w, 0.5, room.d],
                  },
                }
              : e,
          ),
        };
        lastId = res.createdId;
      }
      if (lastId) onSelectEntity(lastId);
      return next;
    }, `Generated BSP Dungeon (${dun.rooms.length} rooms, seed ${dungeonSeed})`);
  };

  const handleFractureSelected = () => {
    if (readOnly || !selectedEntity) return;
    const shards = generateVoronoiFractureShards(selectedEntity.transform.position, 6, 5.5, 91);
    onUpdateScene((prev) => {
      let next = prev;
      for (const sh of shards) {
        const res = createEntityInScene(next, {
          name: `${selectedEntity.name}_Shard_${sh.id + 1}`,
          preset: 'Cube',
        });
        next = {
          ...res.scene,
          entities: res.scene.entities.map((e) =>
            e.id === res.createdId
              ? {
                  ...e,
                  transform: { position: sh.offset, rotation: [sh.id * 18, sh.id * 32, 0], scale: sh.scale },
                  rigidbody: {
                    enabled: true,
                    bodyType: 'Dynamic',
                    mass: 0.4,
                    drag: 0.08,
                    useGravity: true,
                    velocity: sh.velocity,
                  },
                }
              : e,
          ),
        };
      }
      return next;
    }, `Spawned ${shards.length} Voronoi fracture shards for ${selectedEntity.name}`);
  };

  const handleSpawnVoxelHill = () => {
    if (readOnly) return;
    const vox = generateVoxelGridSurface(6, 5, 6, 0.0);
    onUpdateScene((prev) => {
      let next = prev;
      for (let i = 0; i < Math.min(18, vox.cells.length); i++) {
        const pos = vox.cells[i];
        const res = createEntityInScene(next, { name: `Voxel_${i + 1}`, preset: 'Cube' });
        next = {
          ...res.scene,
          entities: res.scene.entities.map((e) =>
            e.id === res.createdId
              ? { ...e, transform: { position: [pos[0], pos[1] + 0.5, pos[2]], rotation: [0, 0, 0], scale: [0.95, 0.5, 0.95] } }
              : e,
          ),
        };
      }
      return next;
    }, `Spawned ${Math.min(18, vox.cells.length)} voxel surface blocks (${vox.solidCount} solid cells)`);
  };

  const handleErodeTerrain = () => {
    if (readOnly || !selectedEntity?.meshRenderer?.heightmapData) return;
    const w = selectedEntity.meshRenderer.heightmapWidth ?? 33;
    const d = selectedEntity.meshRenderer.heightmapDepth ?? 33;
    const eroded = applyHydraulicErosion(selectedEntity.meshRenderer.heightmapData, w, d, 80, 0.16);
    onUpdateScene((prev) => ({
      ...prev,
      entities: prev.entities.map((e) =>
        e.id === selectedEntity.id && e.meshRenderer
          ? { ...e, meshRenderer: { ...e.meshRenderer, heightmapData: eroded } }
          : e,
      ),
    }), `Applied 80-droplet hydraulic erosion to ${selectedEntity.name}`);
  };

  const handleBakeLightmaps = () => {
    const stats = bakeSceneLightmaps(sceneDoc, 64);
    setLightmapReport(
      `${stats.texelCount.toLocaleString()} texels · ${stats.probeCount} GI probes · ${stats.avgBounceLuminance} avg bounce (${stats.durationMs}ms)`,
    );
    onLog('INFO', 'Lightmapper', `Baked ${stats.probeCount} probes (${stats.texelCount} texels)`);
  };

  const activeDialogue = DIALOGUE_GRAPH[dialogueId] ?? DIALOGUE_GRAPH.start;

  const ikResult = useMemo(
    () =>
      solveFabrikIk(
        [
          [0, 0, 0],
          [0, 0.85, 0],
          [0.45, 1.45, 0],
          [0.95, 1.45, 0],
        ],
        ikTarget,
      ),
    [ikTarget],
  );
  const nlaResult = useMemo(
    () =>
      evaluateNlaMixerTracks(
        [
          { name: 'IdleBreath', startTime: 0, duration: 3, weight: 0.4, value: 0.25 },
          { name: 'RunStride', startTime: 0.4, duration: 2.2, weight: 0.85, value: 1.0 },
          { name: 'AimUpper', startTime: 0.8, duration: 1.6, weight: 0.65, value: 0.72 },
        ],
        nlaTime,
      ),
    [nlaTime],
  );
  const goapPlan = useMemo(
    () =>
      planGoapActions(
        { hasWeapon: false, ammoReady: false, enemyDead: false },
        { enemyDead: true },
        [
          { name: 'PickupRifle', cost: 1, preconditions: {}, effects: { hasWeapon: true } },
          { name: 'LoadMag', cost: 1, preconditions: { hasWeapon: true }, effects: { ammoReady: true } },
          { name: 'EliminateTarget', cost: 2, preconditions: { hasWeapon: true, ammoReady: true }, effects: { enemyDead: true } },
        ],
      ),
    [],
  );
  const combatResult = useMemo(
    () => evaluateCombatHitMatrix({ baseDamage: 45, zone: combatZone, armorRating: combatArmor, critChance: 0.25, roll: 0.12 }),
    [combatZone, combatArmor],
  );
  const musicMix = useMemo(() => computeAdaptiveMusicMix(musicIntensity), [musicIntensity]);
  const spatialAudio = useMemo(
    () =>
      computeSpatialAudioAcoustics({
        distanceM: 12,
        minDist: 2,
        maxDist: 36,
        relativeSpeedMs: 14,
        occludedByWall: musicIntensity > 0.65,
      }),
    [musicIntensity],
  );
  const filteredMatrix = useMemo(() => {
    const q = matrixQuery.trim().toLowerCase();
    return ENGINE_100_CAPABILITIES.filter((cap) => {
      if (matrixCategory !== 'ALL' && cap.group !== matrixCategory) return false;
      if (!q) return true;
      return (
        cap.title.toLowerCase().includes(q) ||
        cap.group.toLowerCase().includes(q) ||
        cap.module.toLowerCase().includes(q)
      );
    });
  }, [matrixQuery, matrixCategory]);

  return (
    <div data-testid="engine-workbench-panel" className="h-full flex flex-col gap-2 text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-1.5 shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'physics', label: 'Physics & Ballistics', icon: Crosshair },
              { id: 'procgen', label: 'World & ProcGen', icon: Hammer },
              { id: 'csg', label: 'CSG, Kitbash & HUD', icon: Box },
              { id: 'rig', label: 'IK, NLA & Mocap', icon: Activity },
              { id: 'ai', label: 'AI, GOAP & Combat', icon: Bot },
              { id: 'audio', label: 'Audio & Netcode', icon: Volume2 },
              { id: 'matrix', label: `100-Feature Matrix (${ENGINE_100_CAPABILITIES.length})`, icon: Layers },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`workbench-tab-${id}`}
              onClick={() => setSubTab(id)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-[11px] font-medium whitespace-nowrap shrink-0 ${
                subTab === id
                  ? 'bg-[#27272a] text-white border border-white/[0.12]'
                  : 'text-[#8F98AB] hover:text-white'
              }`}
            >
              <Icon className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <span className="text-[10px] font-mono text-[#7C8598] shrink-0">
          Selected: {selectedEntity?.name ?? 'None'}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {subTab === 'physics' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {/* SPH Fluid Solver */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-white text-[11px]">
                  <Droplets className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                  <span>SPH Fluid Solver</span>
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => {
                      onUpdateScene((prev) => {
                        const res = createEntityInScene(prev, {
                          name: 'FluidFountain',
                          preset: 'FluidEmitter',
                        });
                        onSelectEntity(res.createdId);
                        return res.scene;
                      }, 'Spawned 3D SPH Fluid Emitter');
                    }}
                    className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] disabled:opacity-40 border border-white/[0.08] text-[10px] text-sky-300"
                  >
                    +3D Emitter
                  </button>
                  <button
                    type="button"
                    onClick={handleStepSph}
                    className="px-2 py-0.5 rounded-sm bg-[#38BDF8] text-[#09090b] font-semibold text-[10px]"
                  >
                    Step
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      sphRef.current.reset(48);
                      setSphTickCount((n) => n + 1);
                    }}
                    className="px-2 py-0.5 rounded-sm bg-[#27272a] border border-white/[0.08] text-[10px] text-[#CBD3E1]"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <svg viewBox="0 0 100 95" className="w-full h-24 bg-[#05070B] border border-white/[0.06] rounded-sm">
                {sphPreviewPoints.map((pt, i) => (
                  <circle key={i} cx={pt.x} cy={pt.y} r={1.8} fill="#38BDF8" opacity={0.85} />
                ))}
              </svg>
              <div className="text-[10px] font-mono tabular-nums text-[#8F98AB]">
                {sphRef.current.particles.length} particles · avg rho{' '}
                {(
                  sphRef.current.particles.reduce((a, p) => a + p.density, 0) /
                  Math.max(1, sphRef.current.particles.length)
                ).toFixed(2)}
              </div>
            </div>

            {/* Soft Body & Vehicle Lab */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white text-[11px]">SoftBody &amp; Vehicle</span>
                <button
                  type="button"
                  onClick={handleStepSoftVehicle}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#3b82f6] text-white font-semibold text-[10px]"
                >
                  <Play className="w-2.5 h-2.5" aria-hidden="true" />
                  <span>Step Sim</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                <label className="space-y-0.5">
                  <span className="text-[#8F98AB]">Throttle ({vehThrottle.toFixed(2)})</span>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={vehThrottle}
                    onChange={(e) => setVehThrottle(parseFloat(e.target.value))}
                    className="w-full accent-[#3b82f6]"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[#8F98AB]">Steer ({vehSteer.toFixed(2)})</span>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={vehSteer}
                    onChange={(e) => setVehSteer(parseFloat(e.target.value))}
                    className="w-full accent-[#38BDF8]"
                  />
                </label>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-[#CBD3E1] space-y-1">
                <div>Vehicle: {vehInfo}</div>
                <div>
                  SoftBody: squash {softState.compressionY.toFixed(3)} · bulge {softState.radialBulge.toFixed(3)}
                </div>
              </div>
            </div>

            {/* 3D ShapeCast Debugger */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold text-white text-[11px]">3D ShapeCast</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    data-testid="workbench-shapecast-btn"
                    onClick={handleCastRay}
                    className="px-2 py-0.5 rounded-sm bg-emerald-600 text-white font-semibold text-[10px]"
                  >
                    Cast
                  </button>
                  {debugRay && (
                    <button
                      type="button"
                      onClick={() => onDebugRayChange(null)}
                      className="px-2 py-0.5 rounded-sm bg-[#27272a] text-[#9AA3B5] text-[10px]"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1 text-[10px] font-mono">
                <label className="space-y-0.5">
                  <span className="text-[#7C8598]">Shape</span>
                  <select
                    aria-label="ShapeCast Mode"
                    value={castShape}
                    onChange={(e) => setCastShape(e.target.value as ShapeCastKind)}
                    className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm px-1 py-0.5 text-white"
                  >
                    <option value="Ray">Ray</option>
                    <option value="Sphere">Sphere</option>
                    <option value="Box">Box</option>
                    <option value="Capsule">Capsule</option>
                  </select>
                </label>
                <label className="space-y-0.5">
                  <span className="text-[#7C8598]">Rad/Ext</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0.1}
                    max={5}
                    value={castRadius}
                    onChange={(e) => setCastRadius(parseFloat(e.target.value) || 0.5)}
                    className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-white"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[#7C8598]">Caps H</span>
                  <input
                    type="number"
                    step={0.2}
                    min={0.4}
                    max={6}
                    disabled={castShape !== 'Capsule'}
                    value={castCapsuleH}
                    onChange={(e) => setCastCapsuleH(parseFloat(e.target.value) || 1.6)}
                    className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-white disabled:opacity-40"
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-1 text-[10px] font-mono">
                {(['X', 'Y', 'Z'] as const).map((ax, i) => (
                  <label key={ax} className="space-y-0.5">
                    <span className="text-[#7C8598]">Orig {ax}</span>
                    <input
                      type="number"
                      step={0.5}
                      value={rayOrigin[i]}
                      onChange={(e) => {
                        const copy: Vec3 = [...rayOrigin] as Vec3;
                        copy[i] = parseFloat(e.target.value) || 0;
                        setRayOrigin(copy);
                      }}
                      className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-white"
                    />
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-1 text-[10px] font-mono">
                {(['X', 'Y', 'Z'] as const).map((ax, i) => (
                  <label key={ax} className="space-y-0.5">
                    <span className="text-[#7C8598]">Dir {ax}</span>
                    <input
                      type="number"
                      step={0.1}
                      value={rayDir[i]}
                      onChange={(e) => {
                        const copy: Vec3 = [...rayDir] as Vec3;
                        copy[i] = parseFloat(e.target.value) || 0;
                        setRayDir(copy);
                      }}
                      className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-white"
                    />
                  </label>
                ))}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-emerald-300 truncate">
                {rayReport}
              </div>
            </div>

            {/* Live Hitbox / Hurtbox Combat Overlaps */}
            <div className="md:col-span-3 p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-1.5 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white">
                  Combat Hitbox / Hurtbox Swept Overlaps ({hitboxOverlaps.length} active hits)
                </span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    onUpdateScene((prev) => {
                      const atk = createEntityInScene(prev, {
                        name: 'Combat_Hitbox',
                        preset: 'Hitbox',
                      });
                      const def = createEntityInScene(atk.scene, {
                        name: 'Target_Hurtbox',
                        preset: 'Hitbox',
                      });
                      const nextEntities = def.scene.entities.map((e) =>
                        e.id === def.createdId && e.hitbox
                          ? {
                              ...e,
                              hitbox: {
                                ...e.hitbox,
                                role: 'Hurtbox' as const,
                                teamId: 2,
                                armorRating: 25,
                              },
                            }
                          : e,
                      );
                      return { ...def.scene, entities: nextEntities };
                    }, 'Spawned Hitbox + Hurtbox pair');
                  }}
                  className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-amber-300 disabled:opacity-40"
                >
                  + Spawn Combat Pair
                </button>
              </div>
              {hitboxOverlaps.length === 0 ? (
                <div className="text-[#7C8598] font-mono">
                  No cross-team Hitbox/Hurtbox intersections in scene.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1 font-mono">
                  {hitboxOverlaps.map((ov, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between px-2 py-0.5 rounded-sm bg-[#18181b] border border-amber-400/20 text-amber-200"
                    >
                      <span>
                        {ov.attackerName} &rarr; {ov.defenderName}
                      </span>
                      <span className="text-emerald-300">
                        {ov.mitigatedDamage.toFixed(1)} DMG (raw {ov.rawDamage})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Buoyancy, Ballistics & Joint Constraints */}
            <div className="md:col-span-3 p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[10px]">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">Archimedes Buoyancy Solver</span>
                  <button
                    type="button"
                    onClick={() => {
                      const out = computeOceanBuoyancyForces({
                        position: [0, buoyPosY, 0],
                        velocity: [0, buoyVelY, 0],
                        mass: 120,
                        volumeM3: 0.28,
                        waterLevelY: 0,
                        waveAmplitude: 0.35,
                        waveFreq: 0.8,
                        timeSec: sphTickCount * 0.2,
                      });
                      setBuoyPosY(out.nextPosY);
                      setBuoyVelY(out.nextVelocityY);
                    }}
                    className="px-2 py-0.5 rounded-sm bg-[#38BDF8] text-[#09090b] font-semibold"
                  >
                    Step Wave
                  </button>
                </div>
                <div className="font-mono tabular-nums text-[#9AA3B5]">
                  Depth Y: {buoyPosY.toFixed(3)}m · VelY: {buoyVelY.toFixed(3)}m/s
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">Projectile Ballistics (Wind + Drag)</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = stepProjectileBallistics(
                        { position: ballisticsPos, velocity: ballisticsVel, ageSec: 0 },
                        [2.4, 0, -1.2],
                        0.025,
                        -9.81,
                        0.05,
                      );
                      setBallisticsPos(next.position);
                      setBallisticsVel(next.velocity);
                    }}
                    className="px-2 py-0.5 rounded-sm bg-[#3b82f6] text-white font-semibold"
                  >
                    Step Shot
                  </button>
                </div>
                <div className="font-mono tabular-nums text-[#9AA3B5]">
                  Pos ({ballisticsPos.map((v) => v.toFixed(1)).join(', ')})
                </div>
              </div>

              <div className="space-y-1">
                <span className="font-semibold text-white block">Spring &amp; Hinge Joint Constraint</span>
                <div className="font-mono tabular-nums text-[#38BDF8]">
                  {(() => {
                    const j = evaluateJointConstraint('Spring', 0.42, 0.0, -1.2, 1.2, 48, 0.25);
                    return `Clamped ${j.clampedValue}rad · Torque ${j.restoringTorqueOrForce}Nm`;
                  })()}
                </div>
              </div>
            </div>
          </div>
        )}

        {subTab === 'procgen' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white text-[11px]">BSP Procedural Dungeon</span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={handleGenerateDungeon}
                  className="px-2 py-0.5 rounded-sm bg-[#3b82f6] disabled:opacity-40 text-white font-semibold text-[10px]"
                >
                  Spawn Rooms
                </button>
              </div>
              <label className="flex items-center justify-between gap-2 text-[10px]">
                <span className="text-[#8F98AB]">Seed</span>
                <input
                  type="number"
                  value={dungeonSeed}
                  onChange={(e) => setDungeonSeed(parseInt(e.target.value, 10) || 1337)}
                  className="w-24 bg-[#18181b] border border-white/[0.1] rounded-sm px-2 py-0.5 font-mono text-white"
                />
              </label>
              {dungeonGrid && (
                <div className="grid grid-cols-20 gap-px bg-[#05070B] p-1 rounded-sm">
                  {dungeonGrid.flatMap((row, z) =>
                    row.map((cell, x) => (
                      <div
                        key={`${x}-${z}`}
                        className={`h-1.5 ${cell ? 'bg-[#38BDF8]' : 'bg-[#27272a]'}`}
                      />
                    )),
                  )}
                </div>
              )}
            </div>

            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <span className="font-semibold text-white text-[11px] block">
                Voronoi Fracture &amp; Voxel Meshing
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={readOnly || !selectedEntity}
                  onClick={handleFractureSelected}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.1] disabled:opacity-40 text-[11px] text-white"
                >
                  <Box className="w-3 h-3 text-[#3b82f6]" aria-hidden="true" />
                  <span>Fracture Selected</span>
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={handleSpawnVoxelHill}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.1] disabled:opacity-40 text-[11px] text-white"
                >
                  <Hammer className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
                  <span>Spawn Voxel Hill</span>
                </button>
              </div>
              <p className="text-[10px] text-[#8F98AB]">
                Splits selected entity into rigid-body shards or generates surface voxels.
              </p>
            </div>

            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <span className="font-semibold text-white text-[11px] block">
                Hydraulic Erosion &amp; Lightmapper
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={readOnly || !selectedEntity?.meshRenderer?.heightmapData}
                  onClick={handleErodeTerrain}
                  className="px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.1] disabled:opacity-40 text-[11px] text-white"
                >
                  Erode Terrain
                </button>
                <button
                  type="button"
                  onClick={handleBakeLightmaps}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-[11px] text-amber-200"
                >
                  <Sun className="w-3 h-3" aria-hidden="true" />
                  <span>Bake Lightmaps</span>
                </button>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-[#9AA3B5]">
                {lightmapReport ?? 'Select a Terrain to erode or bake scene GI probes.'}
              </div>
            </div>

            {/* WFC 2D Generator + Procedural Biome Scatter */}
            <div className="md:col-span-3 p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] grid grid-cols-1 md:grid-cols-2 gap-3 text-[10px]">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">Wave Function Collapse (WFC) Tile Grid</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const nextSeed = wfcSeed + 7;
                        setWfcSeed(nextSeed);
                        setWfcGrid(generateWfcTileGrid(8, 6, nextSeed));
                      }}
                      className="px-2 py-0.5 rounded-sm bg-[#38BDF8] text-[#09090b] font-semibold"
                    >
                      Collapse Seed {wfcSeed}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-8 gap-0.5 bg-[#05070B] p-1 rounded-sm">
                  {wfcGrid.flatMap((row, rz) =>
                    row.map((tile, rx) => (
                      <div
                        key={`${rx}-${rz}`}
                        title={tile}
                        className={`h-3 rounded-[1px] ${
                          tile === 'Water'
                            ? 'bg-sky-600'
                            : tile === 'Coast'
                            ? 'bg-amber-300/70'
                            : tile === 'Road'
                            ? 'bg-slate-500'
                            : tile === 'Plaza'
                            ? 'bg-orange-400/80'
                            : 'bg-emerald-600/80'
                        }`}
                      />
                    )),
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">Elevation-Driven Biome Scatter</span>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => {
                      const items = scatterProceduralBiome(18, 18, wfcSeed, 6);
                      onUpdateScene((prev) => {
                        let next = prev;
                        for (let i = 0; i < items.length; i++) {
                          const it = items[i];
                          const res = createEntityInScene(next, {
                            name: `${it.kind}_${i + 1}`,
                            preset: it.kind === 'Boulder' ? 'Sphere' : 'Cylinder',
                          });
                          next = {
                            ...res.scene,
                            entities: res.scene.entities.map((e) =>
                              e.id === res.createdId
                                ? {
                                    ...e,
                                    transform: {
                                      position: [it.position[0], it.position[1] + 0.5, it.position[2]],
                                      rotation: [0, i * 25, 0],
                                      scale: [it.scale, it.kind === 'PineTree' ? it.scale * 2.2 : it.scale, it.scale],
                                    },
                                  }
                                : e,
                            ),
                          };
                        }
                        return next;
                      }, `Scattered ${items.length} procedural biome props (seed ${wfcSeed})`);
                    }}
                    className="px-2 py-0.5 rounded-sm bg-emerald-600 disabled:opacity-40 text-white font-semibold"
                  >
                    Scatter 6 Props
                  </button>
                </div>
                <p className="text-[#8F98AB]">
                  Places boulders on ridges, pine trees on mid-slopes, and ferns in valleys deterministically.
                </p>
              </div>
            </div>

            {/* Asset & Auto-LOD Mesh Simplification Pipeline */}
            <div className="md:col-span-3 p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white">
                  Asset Pipeline &amp; Auto-LOD Mesh Simplification
                </span>
                <button
                  type="button"
                  data-testid="workbench-batch-autolod-btn"
                  disabled={readOnly}
                  onClick={() => {
                    let count = 0;
                    onUpdateScene((prev) => ({
                      ...prev,
                      entities: prev.entities.map((ent) => {
                        if (!ent.meshRenderer || ent.meshRenderer.meshType === 'Terrain') return ent;
                        count++;
                        const geom = buildBasePrimitiveGeometry(ent.meshRenderer.meshType);
                        const lodGroup = buildAutoLodGroupComponent(geom, [1, 0.5, 0.22], [18, 42, 95]);
                        geom.dispose();
                        return {
                          ...ent,
                          lodGroup,
                        };
                      }),
                    }), `Batch generated Auto-LOD chains for ${count} mesh entities`);
                  }}
                  className="px-2.5 py-1 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-white font-semibold whitespace-nowrap"
                >
                  Batch Auto-LOD Scene
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5 font-mono max-h-24 overflow-y-auto">
                {sceneDoc.entities
                  .filter((e) => e.meshRenderer)
                  .map((e) => (
                    <div
                      key={e.id}
                      className="flex items-center justify-between px-2 py-1 rounded-sm bg-[#18181b] border border-white/[0.06]"
                    >
                      <span className="text-[#E6EBF5] truncate">{e.name}</span>
                      <span className="text-[#38BDF8] shrink-0">
                        {e.lodGroup
                          ? `${e.lodGroup.levels.length} LODs · ${e.lodGroup.sourceTriangleCount ?? '—'}t`
                          : e.meshRenderer!.meshType}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        {subTab === 'rig' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <span className="font-semibold text-white text-[11px] block">FABRIK Full-Body / Limb IK Solver</span>
              <div className="grid grid-cols-3 gap-1 text-[10px] font-mono">
                {(['X', 'Y', 'Z'] as const).map((ax, i) => (
                  <label key={ax} className="space-y-0.5">
                    <span className="text-[#7C8598]">Target {ax}</span>
                    <input
                      type="number"
                      step={0.15}
                      value={ikTarget[i]}
                      onChange={(e) => {
                        const copy: Vec3 = [...ikTarget] as Vec3;
                        copy[i] = parseFloat(e.target.value) || 0;
                        setIkTarget(copy);
                      }}
                      className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-white"
                    />
                  </label>
                ))}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-[#38BDF8]">
                {ikResult.iterationsUsed} iters · Error {ikResult.endDistance}m ·{' '}
                {ikResult.converged ? 'CONVERGED' : 'STRETCHED'}
              </div>
            </div>

            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <span className="font-semibold text-white text-[11px] block">NLA Multi-Track Animation Mixer</span>
              <label className="block space-y-0.5 text-[10px]">
                <span className="text-[#8F98AB]">Mixer Time: {nlaTime.toFixed(2)}s</span>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.05}
                  value={nlaTime}
                  onChange={(e) => setNlaTime(parseFloat(e.target.value))}
                  className="w-full accent-[#3b82f6]"
                />
              </label>
              <div className="text-[10px] font-mono tabular-nums text-[#CFD5E0]">
                Active: {nlaResult.activeTracks.join(', ') || 'None'} · Blend {nlaResult.blendedValue}
              </div>
            </div>

            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-1.5 text-[10px] font-mono">
              <span className="font-sans font-semibold text-white text-[11px] block">
                Retargeting, Blendshapes &amp; BVH Mocap
              </span>
              <div className="text-[#38BDF8]">
                Retarget (1.8m→1.5m): HipY={retargetRigPose({ Hips: [0, 0.96, 0] }, 1.8, 1.5).Hips[1]}m
              </div>
              <div className="text-emerald-300">
                Blendshapes: {JSON.stringify(evaluateBlendShapeWeights([{ name: 'Smile', weight: 0.72 }, { name: 'Blink', weight: 0.1 }]))}
              </div>
              <div className="text-[#9AA3B5]">
                BVH Parsed: {parseBvhMotionHeader('ROOT Hips\nJOINT Spine\nFrames: 240\nFrame Time: 0.016667').joints.join(' → ')} (240f)
              </div>
            </div>
          </div>
        )}

        {subTab === 'ai' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {/* BT + FSM */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white text-[11px]">Behavior Tree &amp; FSM</span>
                <button
                  type="button"
                  onClick={() => {
                    const trace: string[] = [];
                    const bb = { ...blackboard };
                    const st = tickBehaviorTree(SAMPLE_BT, bb, trace);
                    setBtResult(`${st}: ${trace.join(' -> ')}`);
                  }}
                  className="px-2 py-0.5 rounded-sm bg-emerald-600 text-white font-semibold text-[10px]"
                >
                  Tick BT
                </button>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-[#CBD3E1]">
                {(['hasTarget', 'inRange'] as const).map((k) => (
                  <label key={k} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={Boolean(blackboard[k])}
                      onChange={(e) => setBlackboard((prev) => ({ ...prev, [k]: e.target.checked }))}
                    />
                    <span className="font-mono">{k}</span>
                  </label>
                ))}
              </div>
              <div className="text-[10px] font-mono text-[#38BDF8] break-words">{btResult}</div>
              {selectedEntity?.aiBrain?.lastBtTrace && (
                <div className="p-1.5 rounded bg-[#18181b] border border-white/[0.06] space-y-1">
                  <div className="text-[9px] uppercase tracking-wider text-[#9AA3B5]">
                    Live Entity Trace: {selectedEntity.name}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(selectedEntity.aiBrain.lastBtTrace).map(([nid, st]) => (
                      <span
                        key={nid}
                        className={`px-1 py-0.5 rounded text-[9px] font-mono ${
                          st === 'Success'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : st === 'Running'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {nid}:{st}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between pt-1 border-t border-white/[0.06]">
                <span className="font-mono text-[10px] text-white">FSM: {fsmState}</span>
                <div className="flex gap-1">
                  {(['StartPatrol', 'SpotEnemy', 'EnterRange', 'LostEnemy'] as const).map((ev) => (
                    <button
                      key={ev}
                      type="button"
                      onClick={() => setFsmState((s) => stepFiniteStateMachine(s, ev, SAMPLE_FSM_TRANSITIONS))}
                      className="px-1.5 py-0.5 rounded-sm bg-[#27272a] border border-white/[0.08] text-[9px] text-[#CBD3E1]"
                    >
                      {ev}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Dialogue & Crafting */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <span className="font-semibold text-white text-[11px] block">
                Quest Dialogue &amp; Crafting
              </span>
              <div className="p-2 rounded-sm bg-[#18181b] border border-white/[0.06] space-y-1">
                <div className="text-[10px] font-semibold text-[#3b82f6]">{activeDialogue.speaker}</div>
                <div className="text-[10px] text-[#D7DCE5]">{activeDialogue.text}</div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {activeDialogue.choices.map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      onClick={() => c.nextId && setDialogueId(c.nextId)}
                      className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-white"
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                <span className="text-[#9AA3B5] truncate">
                  Scrap:{inventory.TitaniumScrap ?? 0} Core:{inventory.PlasmaCore ?? 0} Shield:{inventory['Aegis Shield Cell'] ?? 0}
                </span>
                <button
                  type="button"
                  onClick={() => setInventory((inv) => craftItem(inv, CRAFT_RECIPE).inventory)}
                  className="px-2 py-0.5 rounded-sm bg-[#38BDF8] text-[#09090b] font-semibold shrink-0"
                >
                  Craft Cell
                </button>
              </div>
            </div>

            {/* Input Bindings & Localization */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 font-semibold text-white text-[11px]">
                  <Languages className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                  <span>Input Map &amp; Locale</span>
                </span>
                <select
                  value={locale}
                  onChange={(e) => {
                    const next = e.target.value as LocaleCode;
                    setLocale(next);
                    sharedLocalization.setLocale(next as OrvexLocaleCode);
                  }}
                  className="bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-[10px] font-mono text-white"
                >
                  <option value="en">EN</option>
                  <option value="vi">VI</option>
                  <option value="ja">JA</option>
                  <option value="es">ES</option>
                </select>
              </div>
              <div
                style={{ fontFamily: getFontStackForLocale(locale as OrvexLocaleCode) }}
                className="text-[10px] text-emerald-300 font-medium truncate"
              >
                {sharedLocalization.t('hud.quest_start', undefined, locale as OrvexLocaleCode)}
              </div>
              <div className="space-y-0.5 max-h-20 overflow-y-auto text-[10px] font-mono text-[#9AA3B5]">
                {DEFAULT_INPUT_BINDINGS.map((b) => (
                  <div key={b.action} className="flex justify-between">
                    <span className="text-[#CBD3E1]">{b.action}</span>
                    <span>{b.keyboard} / {b.gamepad}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* GOAP A* Planner + Combat Hitbox Matrix */}
            <div className="md:col-span-3 p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] grid grid-cols-1 md:grid-cols-2 gap-3 text-[10px]">
              <div className="space-y-1">
                <span className="font-semibold text-white block">GOAP A* Goal-Oriented Action Planner</span>
                <div className="font-mono text-emerald-300">
                  Plan ({goapPlan.totalCost} cost): {goapPlan.plan.join(' → ')}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-white">Combat Hit-Box:</span>
                  <select
                    value={combatZone}
                    onChange={(e) => setCombatZone(e.target.value as 'Head' | 'Torso' | 'Limb')}
                    className="bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-white"
                  >
                    <option value="Head">Head (2.0x)</option>
                    <option value="Torso">Torso (1.0x)</option>
                    <option value="Limb">Limb (0.75x)</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    max={250}
                    value={combatArmor}
                    onChange={(e) => setCombatArmor(parseInt(e.target.value, 10) || 0)}
                    className="w-16 bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 font-mono text-white"
                  />
                </div>
                <span className="font-mono tabular-nums text-[#3b82f6] font-semibold">
                  {combatResult.finalDamage} DMG ({combatResult.isCritical ? 'CRIT' : 'HIT'})
                </span>
              </div>
            </div>
          </div>
        )}

        {subTab === 'audio' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {/* Procedural Audio Synth + DSP */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white text-[11px]">
                  WebAudio Synth &amp; Dual-Shelf EQ DSP
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playProceduralSynthTone({
                      waveform,
                      frequencyHz: freqHz,
                      durationSec: 0.45,
                      lowShelfDb,
                      highShelfDb,
                      gain: 0.25,
                    });
                    onLog('INFO', 'Audio', `Triggered ${waveform} synth @ ${freqHz}Hz`);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] text-white font-semibold text-[10px]"
                >
                  <Volume2 className="w-3 h-3" aria-hidden="true" />
                  <span>Play Tone</span>
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                <label className="space-y-0.5">
                  <span className="text-[#8F98AB]">Wave</span>
                  <select
                    value={waveform}
                    onChange={(e) => setWaveform(e.target.value as OscillatorType)}
                    className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-1 text-white"
                  >
                    <option value="sine">Sine</option>
                    <option value="square">Square</option>
                    <option value="sawtooth">Saw</option>
                    <option value="triangle">Triangle</option>
                  </select>
                </label>
                <label className="space-y-0.5">
                  <span className="text-[#8F98AB]">Freq ({freqHz}Hz)</span>
                  <input
                    type="number"
                    min={50}
                    max={2000}
                    value={freqHz}
                    onChange={(e) => setFreqHz(parseInt(e.target.value, 10) || 220)}
                    className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-1 font-mono text-white"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[#8F98AB]">Low dB</span>
                  <input
                    type="number"
                    min={-12}
                    max={12}
                    value={lowShelfDb}
                    onChange={(e) => setLowShelfDb(parseFloat(e.target.value) || 0)}
                    className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-1 font-mono text-white"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[#8F98AB]">High dB</span>
                  <input
                    type="number"
                    min={-12}
                    max={12}
                    value={highShelfDb}
                    onChange={(e) => setHighShelfDb(parseFloat(e.target.value) || 0)}
                    className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-1 font-mono text-white"
                  />
                </label>
              </div>
            </div>

            {/* LiveSync Locking + .NET Hot Reload */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <span className="font-semibold text-white text-[11px] block">
                Collaborative Lock &amp; .NET 10 Build Sync
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!selectedEntity || !onSendLockAction}
                  onClick={() => {
                    if (!selectedEntity || !onSendLockAction) return;
                    const next = !entityLocked;
                    setEntityLocked(next);
                    onSendLockAction(selectedEntity.id, next);
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.1] disabled:opacity-40 text-[11px] text-white"
                >
                  {entityLocked ? (
                    <Unlock className="w-3 h-3 text-amber-400" aria-hidden="true" />
                  ) : (
                    <Lock className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
                  )}
                  <span>{entityLocked ? 'Unlock Selected Entity' : 'Lock Selected Entity'}</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const res = await fetch('/api/dotnet/build', { method: 'POST' });
                    const data = await res.json();
                    setDotnetOut(data.message || data.output || (data.ok ? 'Build OK' : 'OrvexAST fallback'));
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.1] text-[11px] text-white"
                >
                  <RefreshCw className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  <span>Hot-Reload C# Build</span>
                </button>
              </div>
              {dotnetOut && (
                <div className="text-[10px] font-mono text-[#9AA3B5] truncate">{dotnetOut}</div>
              )}
            </div>

            {/* Multiplayer Replication Graph Inspector + Adaptive Music & Spatial Doppler */}
            <div className="md:col-span-2 p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] grid grid-cols-1 md:grid-cols-2 gap-3 text-[10px]">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-white">Replication Graph &amp; Netcode Inspector</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        onUpdateScene((prev) => {
                          const res = createEntityInScene(prev, {
                            name: 'ReplicatedPlayer',
                            preset: 'NetEntity',
                          });
                          onSelectEntity(res.createdId);
                          return res.scene;
                        }, 'Spawned Replicated Network Entity');
                      }}
                      className="px-1.5 py-0.5 rounded-sm bg-[#27272a] border border-white/[0.08] text-sky-300"
                    >
                      +NetEntity
                    </button>
                    <button
                      type="button"
                      data-testid="workbench-net-step-btn"
                      onClick={() => {
                        activeNetEngine.setNetworkConditions({
                          rttMs: netRtt,
                          jitterMs: netJitter,
                          packetLossPct: netLoss,
                        });
                        const out = activeNetEngine.step(sceneDoc, [0, 0, 0], 0.016);
                        setManualNetSnapshots(out.snapshots);
                        setManualNetTick((n) => n + 1);
                        if (replayRecorderRef.current.isRecording()) {
                          replayRecorderRef.current.captureFrame(out.snapshots, out.deliveredRpcs);
                        }
                        const sim = netSimRef.current.step(0.25, netRtt, netLoss);
                        const binInfo = out.metrics.lastBinaryDeltaBytes
                          ? ` · Δ ${out.metrics.lastBinaryDeltaBytes}B (${Math.round((out.metrics.lastCompressionRatio ?? 1) * 100)}%)`
                          : '';
                        setNetStateReport(
                          `${out.metrics.relevantCount} rel / ${out.metrics.culledCount} culled · ${(out.metrics.usedBytesPerSec / 1024).toFixed(1)} KB/s · PredErr ${sim.reconciliationError}m${binInfo}`,
                        );
                      }}
                      className="px-2 py-0.5 rounded-sm bg-[#38BDF8] text-[#09090b] font-semibold"
                    >
                      Step Graph
                    </button>
                    <button
                      type="button"
                      data-testid="workbench-net-connect-room-btn"
                      onClick={() => {
                        if (netClientRef.current && netClientTelemetry?.transportMode !== 'offline') {
                          netClientRef.current.disconnect();
                          netClientRef.current = null;
                          setNetClientTelemetry(null);
                          return;
                        }
                        const client = new OrvexNetcodeClient({
                          roomId: netRoomInput,
                          onTelemetry: (t) => setNetClientTelemetry(t),
                          onRpcReceived: (pkt) =>
                            onLog('INFO', 'DedicatedNet', `[${pkt.kind}] ${pkt.methodName} (${pkt.byteSize}B)`),
                          onLagCompResult: (res: LagCompHitResult) => {
                            const msg = res.hit
                              ? `HIT Net#${res.hitNetId} @ ${res.rewoundDistance}m (rewound ${res.rewindMs}ms)`
                              : `MISS (rewound ${res.rewindMs}ms)`;
                            setLagCompStatus(msg);
                            onLog('INFO', 'LagComp', msg);
                          },
                        });
                        netClientRef.current = client;
                        client.connect();
                        onLog('INFO', 'DedicatedNet', `Connecting to dedicated room '${netRoomInput}' via /ws/netcode`);
                        void refreshMultiplayerDirectories();
                      }}
                      className={`px-2 py-0.5 rounded-sm border text-[10px] font-semibold ${
                        netClientTelemetry?.transportMode && netClientTelemetry.transportMode !== 'offline'
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                          : 'bg-[#27272a] border-white/[0.08] text-[#E6EBF5]'
                      }`}
                    >
                      {netClientTelemetry && netClientTelemetry.transportMode !== 'offline'
                        ? `Room #${netClientTelemetry.roomId} (${netClientTelemetry.peers.length})`
                        : 'Join Server Room'}
                    </button>
                  </div>
                </div>
                {netClientTelemetry && netClientTelemetry.transportMode !== 'offline' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1.5 py-1 rounded-sm bg-[#18181b] border border-emerald-500/20 text-[9px] font-mono text-emerald-300">
                    <span className="tabular-nums">
                      {netClientTelemetry.transportMode.toUpperCase()} · Tick #{netClientTelemetry.serverTick} · Δ{netClientTelemetry.lastDeltaBytes}B · Pred {netClientTelemetry.pendingInputs} · Reconcile #{netClientTelemetry.reconciliations} ({netClientTelemetry.lastCorrectionError}m)
                    </span>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        aria-label="Room ID"
                        value={netRoomInput}
                        onChange={(e) => setNetRoomInput(e.target.value)}
                        className="w-16 bg-[#09090b] border border-white/10 rounded px-1 text-[#E6EBF5]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          netClientRef.current?.sendPlayerInput({ dt: 0.05, moveX: 0, moveZ: -1 });
                        }}
                        className="px-1.5 py-0.5 rounded-sm bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200"
                      >
                        Step Input
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          netClientRef.current?.sendLagCompHitCheck(
                            [0, 1.2, 4],
                            [0, -0.05, -1],
                            Date.now() - Math.round(netRtt * 0.5),
                            80,
                          );
                        }}
                        className="px-1.5 py-0.5 rounded-sm bg-amber-500/20 hover:bg-amber-500/30 text-amber-200"
                      >
                        LagComp Raycast
                      </button>
                    </div>
                  </div>
                )}
                <div className="text-[9px] font-mono text-[#9AA3B5] truncate">
                  LagComp: {lagCompStatus}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <label className="space-y-0.5">
                    <span className="text-[#8F98AB]">RTT ({netRtt}ms)</span>
                    <input
                      type="range"
                      min={10}
                      max={280}
                      value={netRtt}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setNetRtt(val);
                        activeNetEngine.setNetworkConditions({ rttMs: val });
                      }}
                      className="w-full accent-[#38BDF8]"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[#8F98AB]">Jitter ({netJitter}ms)</span>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      value={netJitter}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setNetJitter(val);
                        activeNetEngine.setNetworkConditions({ jitterMs: val });
                      }}
                      className="w-full accent-emerald-400"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[#8F98AB]">Loss ({netLoss}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={netLoss}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setNetLoss(val);
                        activeNetEngine.setNetworkConditions({ packetLossPct: val });
                      }}
                      className="w-full accent-[#3b82f6]"
                    />
                  </label>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const pkt = activeNetEngine.sendRpc({
                        kind: 'ServerRpc',
                        entityId: selectedEntity?.id ?? 'server',
                        entityName: selectedEntity?.name ?? 'Player',
                        netId: selectedEntity?.netReplication?.netId ?? 1001,
                        methodName: 'CmdFireAbility',
                        args: ['PlasmaBolt'],
                      });
                      setManualNetTick((n) => n + 1);
                      onLog('INFO', 'Netcode', `[ServerRpc] ${pkt.methodName} (${pkt.byteSize}B)`);
                    }}
                    className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-sky-300"
                  >
                    Send [ServerRpc]
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const pkt = activeNetEngine.sendRpc({
                        kind: 'ClientRpc',
                        entityId: selectedEntity?.id ?? 'server',
                        entityName: selectedEntity?.name ?? 'Player',
                        netId: selectedEntity?.netReplication?.netId ?? 1001,
                        methodName: 'RpcBroadcastHitVfx',
                        args: [42],
                      });
                      setManualNetTick((n) => n + 1);
                      onLog('INFO', 'Netcode', `[ClientRpc] ${pkt.methodName} (${pkt.byteSize}B)`);
                    }}
                    className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-amber-300"
                  >
                    Send [ClientRpc]
                  </button>
                  <span className="font-mono text-[#9AA3B5] truncate">{netStateReport}</span>
                </div>
                {displayedNetSnapshots.length > 0 && (
                  <div className="space-y-0.5 max-h-16 overflow-y-auto font-mono text-[9px]">
                    {displayedNetSnapshots.map((s) => (
                      <div
                        key={s.entityId}
                        className="flex justify-between px-1.5 py-0.5 rounded-sm bg-[#18181b]"
                      >
                        <span className="text-[#E6EBF5]">
                          #{s.netId} {s.entityName}
                        </span>
                        <span className={s.isRelevant ? 'text-emerald-300' : 'text-zinc-500'}>
                          {s.distanceToObserver}m · {s.isRelevant ? `${s.effectiveHz}Hz` : 'CULLED'} · err {s.reconcileError}m
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">Adaptive Music Stems &amp; Doppler Acoustics</span>
                  <span className="font-mono tabular-nums text-[#38BDF8]">
                    Intensity {(musicIntensity * 100).toFixed(0)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={musicIntensity}
                  onChange={(e) => setMusicIntensity(parseFloat(e.target.value))}
                  className="w-full accent-emerald-400"
                />
                <div className="font-mono tabular-nums text-[#9AA3B5] flex flex-wrap gap-2">
                  <span>Amb:{musicMix.ambientStem}</span>
                  <span>Exp:{musicMix.explorationStem}</span>
                  <span>Perc:{musicMix.combatPercussionStem}</span>
                  <span>Brass:{musicMix.orchestraBrassStem}</span>
                  <span>Pitch:{spatialAudio.dopplerPitch}x</span>
                  <span>LPF:{spatialAudio.lowpassCutoffHz}Hz</span>
                </div>
              </div>
            </div>

            {/* Multiplayer Session Browser + Network Replay Theater */}
            <div className="md:col-span-2 p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] grid grid-cols-1 md:grid-cols-2 gap-3 text-[10px]">
              {/* Session Browser */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">Multiplayer Session Browser</span>
                  <button
                    type="button"
                    data-testid="refresh-sessions-btn"
                    onClick={() => void refreshMultiplayerDirectories()}
                    className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[#E6EBF5]"
                  >
                    Refresh
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newRoomName}
                    onChange={(e) => setNewRoomName(e.target.value)}
                    placeholder="Room Name"
                    className="flex-1 bg-[#18181b] border border-white/10 rounded-sm px-1.5 py-0.5 text-white"
                  />
                  <input
                    type="number"
                    min={2}
                    max={64}
                    value={newRoomMaxPlayers}
                    onChange={(e) => setNewRoomMaxPlayers(parseInt(e.target.value, 10) || 16)}
                    className="w-12 bg-[#18181b] border border-white/10 rounded-sm px-1 py-0.5 font-mono text-white"
                  />
                  <button
                    type="button"
                    data-testid="create-room-btn"
                    onClick={async () => {
                      const slug = newRoomName
                        .toLowerCase()
                        .replace(/[^a-z0-9_-]/g, '-')
                        .replace(/-+/g, '-')
                        .slice(0, 24) || `room-${Date.now().toString(36).slice(-4)}`;
                      await fetch('/api/netcode/rooms', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          roomId: slug,
                          roomName: newRoomName.trim() || slug,
                          sceneName: sceneDoc.sceneName,
                          maxPlayers: newRoomMaxPlayers,
                          tickRateHz: 20,
                          isPublic: true,
                        }),
                      });
                      setNetRoomInput(slug);
                      await refreshMultiplayerDirectories();
                    }}
                    className="px-2 py-0.5 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] text-white font-semibold"
                  >
                    + Create
                  </button>
                </div>
                <div className="space-y-1 max-h-24 overflow-y-auto">
                  {roomsList.length === 0 ? (
                    <div className="text-[#7C8598] font-mono">No active dedicated rooms listed.</div>
                  ) : (
                    roomsList.map((r) => (
                      <div
                        key={r.roomId}
                        className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-sm bg-[#18181b] border border-white/[0.06] font-mono"
                      >
                        <div className="min-w-0 truncate">
                          <span className="text-white">{r.roomName || r.roomId}</span>
                          <span className="text-[#7C8598] ml-1.5 tabular-nums">
                            {r.peerCount}/{r.maxPlayers ?? 16} · {r.tickRateHz ?? 20}Hz · T{r.tick}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setNetRoomInput(r.roomId);
                              netClientRef.current?.disconnect();
                              const client = new OrvexNetcodeClient({
                                roomId: r.roomId,
                                onTelemetry: (t) => setNetClientTelemetry(t),
                                onRpcReceived: (pkt) =>
                                  onLog('INFO', 'DedicatedNet', `[${pkt.kind}] ${pkt.methodName}`),
                                onLagCompResult: (res) =>
                                  setLagCompStatus(
                                    res.hit
                                      ? `HIT Net#${res.hitNetId} @ ${res.rewoundDistance}m (${res.rewindMs}ms)`
                                      : `MISS (${res.rewindMs}ms)`,
                                  ),
                              });
                              netClientRef.current = client;
                              client.connect();
                            }}
                            className="px-1.5 py-0.5 rounded-sm bg-emerald-600/80 hover:bg-emerald-600 text-white"
                          >
                            Join
                          </button>
                          {r.roomId !== 'arena-1' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch(`/api/netcode/rooms/${encodeURIComponent(r.roomId)}`, {
                                  method: 'DELETE',
                                });
                                await refreshMultiplayerDirectories();
                              }}
                              className="px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-red-500/30 text-[#9AA3B5]"
                            >
                              Del
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Network Replay Theater */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">Network Replay (.orvexreplay)</span>
                  <div className="flex items-center gap-1">
                    {!isRecordingReplay ? (
                      <button
                        type="button"
                        data-testid="replay-record-btn"
                        onClick={() => {
                          replayRecorderRef.current.start(netRoomInput, sceneDoc.sceneName);
                          setIsRecordingReplay(true);
                          onLog('INFO', 'Replay', `Started recording room '${netRoomInput}'`);
                        }}
                        className="px-2 py-0.5 rounded-sm bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                      >
                        Record
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="replay-stop-save-btn"
                        onClick={async () => {
                          const replay = replayRecorderRef.current.stop();
                          setIsRecordingReplay(false);
                          replayPlayerRef.current.load(replay);
                          setActiveReplayMeta(replay);
                          setReplayScrubMs(0);
                          if (replay.frames.length > 0) {
                            await fetch('/api/netcode/replays', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ replay }),
                            });
                            await refreshMultiplayerDirectories();
                          }
                          onLog('INFO', 'Replay', `Saved ${replay.frames.length} frames (${replay.durationMs}ms)`);
                        }}
                        className="px-2 py-0.5 rounded-sm bg-amber-500 text-[#09090b] font-semibold"
                      >
                        Stop &amp; Save ({replayRecorderRef.current.getFrameCount()})
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Saved Network Replays"
                    value={activeReplayMeta?.id ?? ''}
                    onChange={async (e) => {
                      const filename = e.target.value;
                      if (!filename) return;
                      const res = await fetch(`/api/netcode/replays/${encodeURIComponent(filename)}`);
                      if (res.ok) {
                        const file = (await res.json()) as OrvexReplayFile;
                        replayPlayerRef.current.load(file);
                        setActiveReplayMeta(file);
                        setReplayScrubMs(0);
                        setReplayPlaying(false);
                      }
                    }}
                    className="flex-1 bg-[#18181b] border border-white/10 rounded-sm px-1.5 py-0.5 text-white font-mono"
                  >
                    <option value="">Select .orvexreplay ({savedReplaysList.length})</option>
                    {savedReplaysList.map((rp) => (
                      <option key={rp.filename} value={rp.filename}>
                        {rp.name || rp.filename} ({rp.frameCount ?? 0}f)
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Replay Speed"
                    value={replaySpeed}
                    onChange={(e) => {
                      const spd = parseFloat(e.target.value) || 1;
                      setReplaySpeed(spd);
                      replayPlayerRef.current.setSpeed(spd);
                    }}
                    className="w-14 bg-[#18181b] border border-white/10 rounded-sm px-1 py-0.5 font-mono text-white"
                  >
                    <option value={0.25}>0.25x</option>
                    <option value={0.5}>0.5x</option>
                    <option value={1}>1.0x</option>
                    <option value={2}>2.0x</option>
                  </select>
                  <button
                    type="button"
                    disabled={!activeReplayMeta || activeReplayMeta.frames.length === 0}
                    onClick={() => {
                      if (replayPlaying) {
                        replayPlayerRef.current.pause();
                        setReplayPlaying(false);
                      } else {
                        replayPlayerRef.current.play();
                        setReplayPlaying(true);
                      }
                    }}
                    className="px-2 py-0.5 rounded-sm bg-[#38BDF8] text-[#09090b] font-semibold disabled:opacity-40"
                  >
                    {replayPlaying ? 'Pause' : 'Play'}
                  </button>
                </div>

                {(() => {
                  const sample = replayPlayerRef.current.sampleCurrentFrame();
                  const maxMs = Math.max(1, activeReplayMeta?.durationMs ?? 1);
                  return (
                    <div className="space-y-1">
                      <input
                        type="range"
                        min={0}
                        max={maxMs}
                        step={25}
                        disabled={!activeReplayMeta}
                        value={replayScrubMs}
                        onChange={(e) => {
                          const t = parseFloat(e.target.value) || 0;
                          replayPlayerRef.current.seekTimeMs(t);
                          setReplayScrubMs(t);
                        }}
                        className="w-full accent-[#38BDF8]"
                      />
                      <div className="font-mono tabular-nums text-[#9AA3B5] flex justify-between">
                        <span>
                          {sample
                            ? `Frame ${sample.frameIndex + 1}/${activeReplayMeta?.frames.length ?? 0} · ${(sample.timeMs / 1000).toFixed(2)}s`
                            : 'Record or select a .orvexreplay file'}
                        </span>
                        {sample && (
                          <span className="text-sky-300">
                            Pred↔Srv Drift avg {sample.avgDriftM}m · max {sample.maxDriftM}m
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        )}

        {subTab === 'csg' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {/* Modular CSG Architecture Builders */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white text-[11px]">
                  Modular CSG Architecture
                </span>
                <span className="text-[10px] font-mono text-[#38BDF8]">Box Colliders Included</span>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    { kind: 'Stairs', label: 'Spawn Straight Stairs (8 Steps)' },
                    { kind: 'SpiralStairs', label: 'Spawn Spiral Staircase (12 Steps)' },
                    { kind: 'Arch', label: 'Spawn Stone Archway' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    disabled={readOnly}
                    data-testid={`csg-spawn-${item.kind}`}
                    onClick={() => {
                      let spawnedRoot = '';
                      onUpdateScene((prev) => {
                        const res = spawnCsgStructureInScene(prev, item.kind, [0, 0, -2]);
                        spawnedRoot = res.rootId;
                        return res.scene;
                      }, `Spawned modular CSG ${item.kind}`);
                      if (spawnedRoot) onSelectEntity(spawnedRoot);
                    }}
                    className="px-2.5 py-1.5 rounded-sm bg-[#18181b] hover:bg-[#27272a] border border-white/10 text-left text-[11px] text-[#E6EBF5] disabled:opacity-40"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-[#8F98AB]">
                Hold <kbd className="font-mono text-white">Shift</kbd> during viewport click-drag or spawn to snap props onto surface normals.
              </p>
            </div>

            {/* Kitbash 3D Gameplay Props */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white text-[11px]">
                  Kitbash 3D Gameplay Props
                </span>
                <span className="text-[10px] font-mono text-amber-300">Physics Ready</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { kind: 'WoodenCrate', label: 'Wooden Crate' },
                    { kind: 'ExplosiveBarrel', label: 'Explosive Barrel' },
                    { kind: 'StreetLamp', label: 'Street Lamp' },
                    { kind: 'TreasureChest', label: 'Treasure Chest' },
                    { kind: 'CrystalBeacon', label: 'Crystal Beacon' },
                    { kind: 'JumpPad', label: 'Jump Pad' },
                    { kind: 'SlidingDoor', label: 'Sliding Door' },
                  ] as Array<{ kind: KitbashPropKind; label: string }>
                ).map((prop) => (
                  <button
                    key={prop.kind}
                    type="button"
                    disabled={readOnly}
                    data-testid={`kitbash-spawn-${prop.kind}`}
                    onClick={() => {
                      let createdId = '';
                      onUpdateScene((prev) => {
                        const offset = (prev.entities.length % 5) * 1.1 - 2.2;
                        const res = spawnKitbashPropInScene(prev, prop.kind, [offset, 0.8, 0]);
                        createdId = res.createdId;
                        return res.scene;
                      }, `Spawned Kitbash prop '${prop.kind}'`);
                      if (createdId) onSelectEntity(createdId);
                    }}
                    className="px-2 py-1.5 rounded-sm bg-[#18181b] hover:bg-[#27272a] border border-white/10 text-left text-[11px] text-[#E6EBF5] disabled:opacity-40"
                  >
                    + {prop.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 1-Click 2D UI Template Kits */}
            <div className="p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white text-[11px]">
                  1-Click 2D HUD Template Kits
                </span>
                <span className="text-[10px] font-mono text-emerald-400">Zero-Clip Anchors</span>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    { id: 'ActionRPG', label: 'Action RPG HUD (Health + Stamina Ring + Score)' },
                    { id: 'SciFiShooter', label: 'Sci-Fi Visor HUD (Shield + Ammo + Boost)' },
                    { id: 'MinimalTimer', label: 'Minimal Match Countdown Timer' },
                    { id: 'DialogueOverlay', label: 'NPC Typewriter Dialogue Box' },
                  ] as Array<{ id: UiTemplateKitId; label: string }>
                ).map((kit) => (
                  <button
                    key={kit.id}
                    type="button"
                    disabled={readOnly}
                    data-testid={`ui-kit-spawn-${kit.id}`}
                    onClick={() => {
                      let canvasId = '';
                      onUpdateScene((prev) => {
                        const res = spawnUiTemplateKit(prev, kit.id, generateUuidHex);
                        canvasId = res.canvasId;
                        return res.scene;
                      }, `Spawned 2D UI Kit '${kit.id}'`);
                      if (canvasId) onSelectEntity(canvasId);
                    }}
                    className="px-2.5 py-1.5 rounded-sm bg-[#18181b] hover:bg-[#27272a] border border-sky-500/25 text-left text-[11px] text-[#E6EBF5] disabled:opacity-40"
                  >
                    {kit.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {subTab === 'matrix' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 bg-[#09090b] border border-white/[0.1] rounded-sm px-2 py-1 flex-1 min-w-[180px]">
                <Search className="w-3 h-3 text-[#7C8598]" aria-hidden="true" />
                <input
                  type="text"
                  value={matrixQuery}
                  onChange={(e) => setMatrixQuery(e.target.value)}
                  placeholder="Search 100 ORVEX features..."
                  className="w-full bg-transparent text-[11px] text-white placeholder-[#6D768A] focus:outline-none"
                />
              </div>
              <select
                aria-label="Filter Category"
                value={matrixCategory}
                onChange={(e) => setMatrixCategory(e.target.value)}
                className="bg-[#09090b] border border-white/[0.1] rounded-sm px-2 py-1 text-[11px] text-white"
              >
                <option value="ALL">All Categories ({ENGINE_100_CAPABILITIES.length})</option>
                <option value="2D UI & HUD">2D UI &amp; HUD</option>
                <option value="Animation">Animation</option>
                <option value="Shader Graph">Shader Graph</option>
                <option value="Gameplay">Gameplay</option>
                <option value="Audio">Audio</option>
                <option value="Physics">Physics</option>
                <option value="Graphics">Graphics</option>
                <option value="AI & Scripting">AI &amp; Scripting</option>
                <option value="World & CSG">World &amp; CSG</option>
                <option value="Editor & Tools">Editor &amp; Tools</option>
              </select>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-1.5">
              {filteredMatrix.map((item) => (
                <div
                  key={item.id}
                  className="px-2 py-1.5 rounded-sm bg-[#09090b] border border-white/[0.08] flex flex-col gap-0.5"
                >
                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="font-mono tabular-nums text-[#3b82f6] font-semibold">
                      #{String(item.id).padStart(3, '0')}
                    </span>
                    <span className="text-[9px] text-[#7C8598] truncate">{item.group}</span>
                  </div>
                  <div className="text-[11px] font-medium text-[#E6EBF5] leading-snug">
                    {item.title}
                  </div>
                  <div className="font-mono text-[9px] text-[#38BDF8] truncate">
                    {item.module}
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
