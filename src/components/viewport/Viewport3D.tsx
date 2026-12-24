import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import {
  AnimationSystem,
  evaluateCameraSequencer,
  evaluateSequencerTimeline,
} from '../../engine/animation/animation';
import { ReplayRingBuffer, generateVoronoiFractureShards } from '../../engine/systems/packs/advancedSystems';
import { OrvexAudioRuntime } from '../../engine/audio/audio';
import {
  CameraNavMode,
  CameraNavigationSettings,
  CardinalCameraView,
  applyMouseLookDelta,
  computeCardinalCameraPose,
  computeFocusFramingDistance,
  shouldIgnoreEditorKeyTarget,
  stepFlyVelocity,
  stepSmoothAngles,
} from '../../engine/scene/cameraNav';
import { DirtyComponentFlag, sharedEngineCore } from '../../engine/core/coreEngine';
import { CSharpRuntime } from '../../engine/scripting/csharpRuntime';
import {
  advanceEnvironment,
  clampEnvironmentSettings,
  computeCascadeSplits,
  evaluateEnvironment,
  formatTimeOfDay,
  getActiveLightBudget,
  resolveLightColor,
} from '../../engine/graphics/environment';
import {
  GameplayRuntimeState,
  applyDamageToEntity,
  createGameplayRuntimeState,
  findNearestInteractable,
  listRuntimeSlots,
  loadRuntimeSlot,
  saveRuntimeSlot,
  stepAIBrains,
  stepHealthAndCombat,
  triggerInteractable,
} from '../../engine/gameplay/gameplaySystems';
import { sharedInputManager } from '../../engine/gameplay/inputSystem';
import {
  ShadowCacheController,
  scaleShadowResolutionByDistance,
} from '../../engine/graphics/lightCulling';
import { stepNavMeshAgents } from '../../engine/world/navMesh';
import { NetEntitySnapshot, OrvexNetcodeClient, ReplicationGraphEngine } from '../../engine/network/netcode';
import {
  HitboxOverlapEvent,
  ShapeCastKind,
  evaluateHitboxHurtboxOverlaps,
  initRapierPhysics,
} from '../../engine/physics/physicsWorld';
import {
  evaluateCombatHitMatrix,
  stepProjectileBallistics,
} from '../../engine/systems/packs/engineSystems80';
import {
  ActiveProjectile,
  PhysicsGrabState,
  ProjectileAmmoKind,
  applyRadialExplosionImpulse,
  clampHoldDistance,
  createInitialPlayerPhysicsState,
  findGrabbableTarget,
  getAmmoPresetSpec,
  spawnPhysicsProjectile,
  stepPhysicsGrabber,
  throwGrabbedEntity,
  tryToggleGrabEntity,
} from '../../engine/physics/playerPhysicsRig';
import { evaluatePostProcessVolumes } from '../../engine/graphics/postProcessVolumes';
import { GpuTimerProfiler, MemoryLeakTracker } from '../../engine/editor/profilerTelemetry';
import { sharedProceduralAudio } from '../../engine/audio/proceduralAudio';
import { cloneScene, generateUuidHex } from '../../engine/scene/sceneOps';
import type { CollisionLogEntry, PivotMode } from '../../engine/systems/packs/studioWave1';
import { TerrainBrushSettings } from '../../engine/world/terrainBrush';
import {
  CollaboratorPeer,
  EntityData,
  EnvironmentPhase,
  EnvironmentState,
  GizmoOperation,
  GizmoSpace,
  PlayState,
  SceneDocument,
  TerrainFoliageInstance,
  UIElementKind,
  Vec3,
  ViewMode,
  ViewportDebugMode,
  ViewportTelemetry,
} from '../../engine/core/types';
import type { FloatingDamagePopup } from '../../engine/scene/uiLayout';
import {
  VisualScriptDebugTrace,
  VisualScriptDocument,
  VisualScriptExecState,
  createVisualScriptExecState,
  stepVisualScriptGraph,
} from '../../engine/scripting/visualScripting';
import {
  VoxelGiCell,
  VoxelGiGrid,
  bakeVoxelGiGrid,
  extractVoxelGiCells,
  sampleVoxelGiAt,
} from '../../engine/graphics/voxelGi';
import { evaluateWorldPartition } from '../../engine/world/worldPartition';
import {
  createGpuClusteredLightCullingCompute,
  createGpuParticleCompute,
} from '../../renderer/pipeline/gpuComputePipelines';
import {
  AutoInstancingManager,
  HardwareOcclusionQueryManager,
  HiZOcclusionBuffer,
  evaluateFrustumAndHiZCulling,
} from '../../renderer/pipeline/instancingCulling';
import {
  AISightConeOverlayManager,
  CollaboratorOverlayManager,
  ContactNormalsOverlayManager,
  DebugShapeCastRenderInfo,
  DynamicLightPool,
  Fluid3DOverlayManager,
  HitboxOverlayManager,
  ImpactDecalPool,
  JointConstraintOverlayManager,
  LightOverlayManager,
  NavMeshOverlayManager,
  NetcodeGhostOverlayManager,
  OnionSkinOverlayManager,
  OverlayVisibilityFlags,
  PhysicsVelocityOverlayManager,
  PostProcessVolumeOverlayManager,
  TrajectoryArcOverlay,
  VehicleSkidmarkOverlay,
  VoxelGiOverlayManager,
  WireframeColliderOverlayManager,
  evaluateLightProbeGiContribution,
} from '../../renderer/features/lightingOverlays';
import { createStandardRenderGraph } from '../../renderer/pipeline/renderGraph';
import {
  EmitterParticlesOverlay,
  NavMeshOverlayVisualizer,
  PlanarWaterReflectionPass,
  WeatherParticleField,
  createProceduralSurfaceTextures,
  syncWaterUniforms,
} from '../../renderer/features/waterTerrainWeather';
import { HUDCanvasOverlay, PlayModeHudSnapshot } from './HUDCanvasOverlay';
import { GizmoController } from './GizmoController';
import { PhysicsBridge } from './PhysicsBridge';
import { ViewportRenderPipeline } from './RenderPipeline';
import type { RenderBackendKind } from '../../renderer/backends/webgpuAdapter';
import { StudioViewportExtrasManager } from '../../renderer/upgrades/renderUpgrades';
import { dropEntityToSurface } from '../../engine/systems/packs/studioUpgradePack';
import { computeSafeFrameGuideLines, SafeFrameGuideKind } from '../../engine/systems/nextWave/nextWaveWorldUX';
import {
  ColorblindFilterMode,
  computePhotoModeBokehRadiusPx,
  createDefaultPhotoModeSettings,
  PhotoModeSettings,
} from '../../engine/systems/nextWave/nextWaveGameplayAudio';
import { SceneNodeManager, resolveProjectAssetUrl } from './SceneNodeManager';
import { TerrainToolController } from './TerrainToolController';
import {
  CoyoteTimeTracker,
  InputBufferSystem,
  UnifiedGameplayLoop,
  evaluateRuntimeBudgetGate,
} from '../../engine/core/runtimeUpgradeCore';
import {
  ReflectionProbeCaptureRig,
  SecondaryCameraRig,
  SurfaceDecalProjector,
  VfxCurveParticleEngine,
  blendPostProcessVolumesAtPoint,
  createWeatherSurfaceUniforms,
  syncWeatherSurfaceUniforms,
} from '../../renderer/upgrades/productionRenderUpgrades';
import {
  AnimationEventDispatcher,
  CutsceneDirectorRuntime,
} from '../../engine/systems/packs/simulationUpgrade';
import {
  MeshSculptController,
  parseViewportDragPayload,
} from './ViewportInteractiveTools';
import type { MeshSculptMode as SculptBrushKind, SculptSymmetryAxis } from '../../engine/systems/nextWave/nextWaveWorldUX';
import {
  AnimLodEvaluator,
  type SteppedPreviewInterval,
  quantizeSteppedTime,
} from '../../engine/animation/animationStudioWave1';
import {
  type GpuMemorySnapshot,
  MotionPathOverlayManager,
  PlayblastRecorder,
  SHADING_DIAGNOSTIC_OPTIONS,
  ShadingDiagnosticManager,
  type ShadingDiagnosticMode,
  downloadBlob,
  exportEntitiesToGlb,
  readGpuMemorySnapshot,
} from '../../renderer/features/wave1ViewportTools';
import {
  GATE_GUIDE_OPTIONS,
  GATE_MASK_OPTIONS,
  type GateGuidePreset,
  type GateMaskPreset,
  ViewportGateMask,
} from './ViewportGateMask';

export interface ViewportStudioBridge {
  requestGpuSnapshot: () => GpuMemorySnapshot | null;
  purgeGpuCache: () => number;
  captureEntityBones: (entityId: string) => Record<string, Vec3> | undefined;
}

interface Viewport3DProps {
  sceneDoc: SceneDocument;
  selectedId: string | null;
  selectedIds?: string[];
  playState: PlayState;
  viewMode: ViewMode;
  stepSignal: number;
  focusSignal: number;
  gizmoOp: GizmoOperation;
  gizmoSpace: GizmoSpace;
  showGrid: boolean;
  timelinePreviewTime?: number | null;
  showOnionSkin?: boolean;
  overlayFlags?: OverlayVisibilityFlags;
  onToggleOverlayFlag?: (key: keyof OverlayVisibilityFlags) => void;
  navSettings?: CameraNavigationSettings;
  navMode?: CameraNavMode;
  projectionMode?: 'perspective' | 'ortho';
  cameraCommand?: { type: 'view' | 'frameAll'; view?: CardinalCameraView; token: number } | null;
  terrainBrush?: TerrainBrushSettings;
  debugMode?: ViewportDebugMode;
  snapSettings?: {
    enabled: boolean;
    translate: number;
    rotateDeg: number;
    scale: number;
  };
  onTerrainHeightmapChange?: (entityId: string, heightmap: number[], commitUndo?: boolean) => void;
  onTerrainSplatChange?: (entityId: string, splat: number[], commitUndo?: boolean) => void;
  onTerrainExtraSplatChange?: (entityId: string, splatExtra: number[], commitUndo?: boolean) => void;
  onTerrainHolesChange?: (entityId: string, holes: number[], commitUndo?: boolean) => void;
  onTerrainFoliageChange?: (
    entityId: string,
    foliage: TerrainFoliageInstance[],
    commitUndo?: boolean,
  ) => void;
  onViewportAssetDrop?: (payload: {
    type: string;
    path: string;
    name: string;
    worldPosition: [number, number, number];
    targetEntityId: string | null;
  }) => void;
  onHudButtonClick?: (entityId: string, methodName: string) => void;
  onUpdateNavSettings?: (patch: Partial<CameraNavigationSettings>) => void;
  onTelemetrySample?: (telemetry: ViewportTelemetry) => void;
  csharpRuntime: CSharpRuntime;
  onSelectEntity: (id: string | null, additive?: boolean) => void;
  onTransformCommit: (
    entityId: string,
    position: [number, number, number],
    rotation: [number, number, number],
    scale: [number, number, number],
  ) => void;
  onRuntimeEnvSample?: (timeOfDayHours: number, phaseName: EnvironmentPhase) => void;
  onConsoleLog?: (
    level: 'INFO' | 'WARN' | 'ERROR',
    category: string,
    message: string,
    file?: string,
    line?: number,
  ) => void;
  onRightMouseChange?: (held: boolean) => void;
  remotePeers?: CollaboratorPeer[];
  localClientId?: string;
  onCursorWorldMove?: (pos: [number, number, number] | null) => void;
  rewindSignal?: number;
  debugRay?: {
    origin: [number, number, number];
    dir: [number, number, number];
    maxDist: number;
    hitPoint?: [number, number, number];
    shape?: ShapeCastKind;
    radius?: number;
    halfExtents?: [number, number, number];
    capsuleHeight?: number;
  } | null;
  netEngine?: ReplicationGraphEngine;
  voxelBakeSignal?: number;
  onNetSnapshotsSample?: (snaps: NetEntitySnapshot[]) => void;
  cameraSequencerCuts?: Array<{
    timeSec: number;
    cameraEntityId: string;
    fov?: number;
    blendSec?: number;
  }>;
  hudInsets?: {
    top?: number;
    left?: number;
    right?: number;
    bottom?: number;
  };
  showUiOverlay?: boolean;
  uiEditorActive?: boolean;
  onToggleUiEditor?: () => void;
  screenshotSignal?: number;
  onUpdateUiElementOffset?: (entityId: string, nextOffset: [number, number]) => void;
  onUpdateUiElementRect?: (
    entityId: string,
    nextOffset: [number, number],
    nextSize: [number, number],
  ) => void;
  onCreateUiWidget?: (kind: UIElementKind | 'WorldCanvas') => void;
  onAudioRuntimeReady?: (audio: OrvexAudioRuntime) => void;
  onSceneLoadRequest?: (sceneTarget: string) => void;
  onPauseRuntime?: () => void;
  measureMode?: boolean;
  netClient?: OrvexNetcodeClient | null;
  hotReloadSignal?: { path: string; timestamp: number } | null;
  quadSplitView?: boolean;
  clearanceGaugeVisible?: boolean;
  isolatedEntityId?: string | null;
  isolatedIds?: string[];
  layerVisibilityMask?: number;
  layerLockMask?: number;
  pivotMode?: PivotMode;
  cursor3D?: Vec3;
  simTimeScale?: number;
  onCollisionEvents?: (events: CollisionLogEntry[]) => void;
  cameraBookmarkCommand?: { slot: number; mode: 'save' | 'recall'; token: number } | null;
  cameraBookmarks?: Record<number, { name: string; position: [number, number, number]; target: [number, number, number]; fov: number }>;
  onSaveCameraBookmark?: (
    slot: number,
    pose: { name: string; position: [number, number, number]; target: [number, number, number]; fov: number },
  ) => void;
  safeFrameGuide?: SafeFrameGuideKind;
  colorblindMode?: ColorblindFilterMode;
  showTelemetryHeatmap?: boolean;
  photoModeOpen?: boolean;
  onClosePhotoMode?: () => void;
  sculptModeActive?: boolean;
  sculptBrushKind?: SculptBrushKind;
  sculptRadius?: number;
  sculptStrength?: number;
  sculptSymmetry?: SculptSymmetryAxis;
  splineEditModeActive?: boolean;
  greyboxFaceEditActive?: boolean;
  onSplinePointAdd?: (entityId: string, worldPt: [number, number, number]) => void;
  onGreyboxExtrude?: (entityId: string, deltaY: number) => void;
  onMeshSculptCommit?: (entityId: string, vertices: number[]) => void;
  devicePreviewPreset?: 'Desktop' | 'Phone19x9' | 'Tablet4x3';
  safeAreaPreview?: boolean;
  showTouchControls?: boolean;
  timelineFps?: number;
  loopIn?: number;
  loopOut?: number;
  steppedInterval?: SteppedPreviewInterval;
  animLodEnabled?: boolean;
  onRegisterStudioBridge?: (bridge: ViewportStudioBridge | null) => void;
}

const DEG_TO_RAD = Math.PI / 180;
const FIXED_DT = 1 / 60;
const NEAR_SHADOW_RES = 2048;
const FAR_SHADOW_RES = 1024;
const NEAR_HALF_EXTENT = 14;
const FAR_HALF_EXTENT = 46;

const SKY_VERTEX_SHADER = `
varying vec3 vWorldDir;
void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = worldPos.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const SKY_FRAGMENT_SHADER = `
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundColor;
uniform vec3 uEquatorColor;
uniform float uUseCustomAmbient;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSkyboxRotation;
uniform float uCloudCoverage;
uniform float uCloudDensity;
uniform float uCloudSpeed;
uniform float uCloudAltitude;
uniform vec3 uCloudTint;
uniform float uCirrusCoverage;
uniform vec2 uWindDir;
uniform float uFogHeightFalloff;
uniform float uVolumetricFogStrength;
uniform float uFogAnisotropy;
uniform float uTime;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

const mat2 CLOUD_ROT = mat2(0.80, -0.60, 0.60, 0.80);

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amp * valueNoise(p);
    p = CLOUD_ROT * p * 2.04 + vec2(11.3, 7.1);
    amp *= 0.5;
  }
  return sum;
}

void main() {
  vec3 rawDir = normalize(vWorldDir);
  float cs = cos(uSkyboxRotation);
  float sn = sin(uSkyboxRotation);
  vec3 dir = normalize(vec3(
    rawDir.x * cs - rawDir.z * sn,
    rawDir.y,
    rawDir.x * sn + rawDir.z * cs
  ));
  float y = clamp(dir.y, -1.0, 1.0);

  vec3 horizonBase = uUseCustomAmbient > 0.5 ? mix(uSkyHorizon, uEquatorColor, 0.65) : uSkyHorizon;
  vec3 col;
  if (y >= 0.0) {
    float t = pow(y, 0.52);
    col = mix(horizonBase, uSkyZenith, t);
  } else {
    float t = pow(-y, 0.65);
    col = mix(horizonBase, uGroundColor * 0.48 + horizonBase * 0.52, t);
  }

  vec3 sDir = normalize(uSunDir);
  float sunCos = max(dot(rawDir, sDir), 0.0);
  float dayMask = smoothstep(-0.08, 0.14, sDir.y);
  float fogFalloffScale = clamp(0.18 / max(0.025, uFogHeightFalloff), 0.35, 2.2);
  float horizonBand = 1.0 - smoothstep(0.0, 0.45 * fogFalloffScale, abs(y));
  float gAniso = clamp(uFogAnisotropy, 0.0, 0.85);
  float mieFog = pow(sunCos, mix(3.0, 14.0, gAniso)) * (0.14 + 0.34 * gAniso);
  col += uSunColor * (mieFog + pow(sunCos, 48.0) * 0.28) * (0.4 + 0.6 * horizonBand) * dayMask;
  float sunDisc = smoothstep(0.9987, 0.9997, sunCos) * dayMask;
  col += uSunColor * sunDisc * 1.65;
  float fogGlow = clamp(uVolumetricFogStrength, 0.0, 1.0) * horizonBand * dayMask;
  col = mix(col, mix(horizonBase, uSunColor * 0.88, 0.22 + 0.28 * gAniso), fogGlow * (0.20 + 0.24 * pow(sunCos, 3.0)));

  vec3 moonDir = normalize(vec3(-sDir.x, max(0.22, -sDir.y), -sDir.z));
  float moonCos = max(dot(dir, moonDir), 0.0);
  float nightMask = 1.0 - dayMask;
  col += vec3(0.45, 0.60, 0.90) * (pow(moonCos, 16.0) * 0.1 + smoothstep(0.9988, 0.9996, moonCos) * 0.55) * nightMask;

  vec2 windVec = normalize(uWindDir + vec2(0.0001, 0.0001));
  vec2 windDrift = windVec * (uTime * 0.018 * uCloudSpeed);

  if (y > 0.03 && uCirrusCoverage > 0.01) {
    vec2 cirrusUv = (dir.xz / (y + 0.14)) * 2.1 + windDrift * 0.52;
    vec2 sheared = vec2(cirrusUv.x * 0.45 + cirrusUv.y * 0.25, cirrusUv.y * 1.9);
    float c1 = fbm(sheared);
    float c2 = fbm(sheared * 2.2 - windDrift * 0.35);
    float wisp = smoothstep(clamp(0.72 - uCirrusCoverage * 0.36, 0.25, 0.78), 0.88, c1 * 0.65 + c2 * 0.35);
    float fadeCirrus = smoothstep(0.03, 0.24, y);
    vec3 cirrusCol = mix(uSkyZenith * 0.7 + vec3(0.28), uSunColor * 0.95 + vec3(0.12), clamp(0.35 + sunCos * 0.45, 0.0, 1.0)) * uCloudTint;
    col = mix(col, cirrusCol, clamp(wisp * fadeCirrus * 0.42 * uCirrusCoverage, 0.0, 0.48));
  }

  if (y > 0.012 && uCloudCoverage > 0.01 && uCloudDensity > 0.01) {
    float altScale = mix(1.48, 0.72, clamp((uCloudAltitude - 400.0) / 3600.0, 0.0, 1.0));
    vec2 cloudUv = (dir.xz / (y + 0.28)) * altScale + windDrift;
    float baseShape = fbm(cloudUv);
    float detail = fbm(cloudUv * 2.35 - windDrift * 1.35);
    float n = baseShape * 0.72 + detail * 0.28;
    float threshold = clamp(0.68 - uCloudCoverage * 0.44, 0.15, 0.72);
    float rawDensity = smoothstep(threshold, threshold + 0.22, n);
    float opticalDepth = rawDensity * clamp(uCloudDensity, 0.0, 2.0);
    float sunSample = fbm(cloudUv + sDir.xz * 0.12);
    float selfShadow = exp(-max(0.0, sunSample - threshold) * 2.4 * uCloudDensity);
    float mie = pow(sunCos, 6.0) * 0.48 + pow(sunCos, 24.0) * (0.32 + 0.35 * gAniso);
    float fadeHorizon = smoothstep(0.012, 0.15, y);
    vec3 shadowCol = mix(uSkyHorizon * 0.68 + vec3(0.08), uSkyZenith * 0.92 + vec3(0.11), 0.45);
    vec3 litCol = (uSunColor * (0.68 + mie) * selfShadow + uSkyHorizon * 0.44) * uCloudTint;
    vec3 cloudColor = mix(shadowCol, litCol, clamp(0.35 + selfShadow * 0.65, 0.0, 1.0));
    float alpha = (1.0 - exp(-opticalDepth * 1.35)) * fadeHorizon * 0.88;
    col = mix(col, cloudColor, clamp(alpha, 0.0, 0.92));
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

export const Viewport3D: React.FC<Viewport3DProps> = ({
  sceneDoc,
  selectedId,
  selectedIds = [],
  playState,
  viewMode,
  stepSignal,
  focusSignal,
  gizmoOp,
  gizmoSpace,
  showGrid,
  timelinePreviewTime,
  showOnionSkin = true,
  overlayFlags,
  onToggleOverlayFlag,
  navSettings,
  navMode = 'orbit',
  projectionMode = 'perspective',
  cameraCommand = null,
  terrainBrush,
  debugMode = 'Lit',
  snapSettings,
  onTerrainHeightmapChange,
  onTerrainSplatChange,
  onTerrainExtraSplatChange,
  onTerrainHolesChange,
  onTerrainFoliageChange,
  onViewportAssetDrop,
  onHudButtonClick,
  onUpdateNavSettings,
  onTelemetrySample,
  csharpRuntime,
  onSelectEntity,
  onTransformCommit,
  onRuntimeEnvSample,
  onConsoleLog,
  onRightMouseChange,
  remotePeers,
  localClientId,
  onCursorWorldMove,
  rewindSignal = 0,
  debugRay = null,
  netEngine,
  voxelBakeSignal = 0,
  onNetSnapshotsSample,
  cameraSequencerCuts = [],
  hudInsets,
  showUiOverlay = true,
  uiEditorActive = false,
  onToggleUiEditor,
  screenshotSignal = 0,
  onUpdateUiElementOffset,
  onUpdateUiElementRect,
  onCreateUiWidget,
  onAudioRuntimeReady,
  onSceneLoadRequest,
  onPauseRuntime,
  measureMode = false,
  netClient = null,
  hotReloadSignal = null,
  quadSplitView = false,
  clearanceGaugeVisible = false,
  isolatedEntityId = null,
  isolatedIds,
  layerVisibilityMask = -1,
  layerLockMask = 0,
  pivotMode = 'Active',
  cursor3D,
  simTimeScale,
  onCollisionEvents,
  cameraBookmarkCommand = null,
  cameraBookmarks,
  onSaveCameraBookmark,
  safeFrameGuide = 'None',
  colorblindMode = 'None',
  showTelemetryHeatmap = false,
  photoModeOpen = false,
  onClosePhotoMode,
  sculptModeActive = false,
  sculptBrushKind = 'Inflate',
  sculptRadius = 1.2,
  sculptStrength = 0.25,
  sculptSymmetry = 'None',
  splineEditModeActive = false,
  greyboxFaceEditActive = false,
  onSplinePointAdd,
  onGreyboxExtrude,
  onMeshSculptCommit,
  devicePreviewPreset = 'Desktop',
  safeAreaPreview = false,
  showTouchControls = false,
  timelineFps = 30,
  loopIn = 0,
  loopOut = 5.0,
  steppedInterval = 1,
  animLodEnabled = true,
  onRegisterStudioBridge,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [showMotionPath, setShowMotionPath] = useState(false);
  const [shadingDiag, setShadingDiag] = useState<ShadingDiagnosticMode>('Default');
  const [turntableEnabled, setTurntableEnabled] = useState(false);
  const [gateMask, setGateMask] = useState<GateMaskPreset>('Off');
  const [gateGuide, setGateGuide] = useState<GateGuidePreset>('None');
  const [studioMenuOpen, setStudioMenuOpen] = useState(false);
  const [playblastActive, setPlayblastActive] = useState(false);
  const [exportingGlb, setExportingGlb] = useState(false);
  const showMotionPathRef = useRef(showMotionPath);
  showMotionPathRef.current = showMotionPath;
  const shadingDiagRef = useRef<ShadingDiagnosticMode>(shadingDiag);
  shadingDiagRef.current = shadingDiag;
  const turntableRef = useRef(turntableEnabled);
  turntableRef.current = turntableEnabled;
  const playblastActiveRef = useRef(playblastActive);
  playblastActiveRef.current = playblastActive;
  const togglePlayblastRef = useRef<(() => void) | null>(null);
  const exportGlbRef = useRef<((scope: 'selected' | 'scene') => void) | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const virtualMoveRef = useRef<[number, number]>([0, 0]);
  const virtualJumpQueuedRef = useRef<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [contextRetryToken, setContextRetryToken] = useState(0);
  const [dragHoverActive, setDragHoverActive] = useState(false);
  const [xrSupported, setXrSupported] = useState(false);
  const [xrActive, setXrActive] = useState(false);
  const [photoMode, setPhotoMode] = useState<PhotoModeSettings>(() => createDefaultPhotoModeSettings());
  const [localOverlays, setLocalOverlays] = useState<OverlayVisibilityFlags>({
    showLightRanges: true,
    showShadowFrustums: false,
    showProbeGrid: true,
    showNavMesh: true,
    showAudioZones: true,
    showVolumes: true,
    showVoxelGi: false,
    showHitboxes: true,
    showNetGhosts: true,
    showWireframeColliders: false,
    showContactNormals: false,
    showAiSightCones: false,
    showOverdrawHeatmap: false,
  });
  const effectiveOverlays = overlayFlags ?? localOverlays;
  const effectiveNavSettings: CameraNavigationSettings = navSettings ?? {
    preset: 'Unity',
    defaultMode: 'orbit',
    moveSpeed: 8.5,
    sprintMultiplier: 2.4,
    slowMultiplier: 0.28,
    mouseSensitivity: 0.22,
    zoomSpeed: 1.0,
    smoothing: 0.28,
    invertY: false,
    wheelSpeedAdjust: true,
  };
  const toggleOverlay = (key: keyof OverlayVisibilityFlags) => {
    if (onToggleOverlayFlag) {
      onToggleOverlayFlag(key);
    } else {
      setLocalOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
    }
  };

  const [runtimeHudTime, setRuntimeHudTime] = useState<{
    hours: number;
    phase: EnvironmentPhase;
  } | null>(null);
  const [runtimeHudEntities, setRuntimeHudEntities] = useState<EntityData[] | null>(null);
  const [viewProjMatrix, setViewProjMatrix] = useState<number[] | null>(null);
  const [floatingPopups, setFloatingPopups] = useState<FloatingDamagePopup[]>([]);
  const [playHudSnapshot, setPlayHudSnapshot] = useState<PlayModeHudSnapshot | null>(null);
  const [runtimeTimeScale, setRuntimeTimeScale] = useState<number>(1.0);
  const [savedSlotIndices, setSavedSlotIndices] = useState<number[]>(() =>
    listRuntimeSlots(sceneDoc.sceneName).flatMap((s) => (s ? [s.slotIndex] : [])),
  );
  const [measureReadout, setMeasureReadout] = useState<{
    dist: number;
    dy: number;
    slopeDeg: number;
  } | null>(null);
  const clearMeasureRef = useRef<(() => void) | null>(null);
  const [perfHud, setPerfHud] = useState<{
    fps: number;
    frameMs: number;
    activeLights: number;
    totalLights: number;
    activeClusters: number;
    shadowCache: 'CACHED' | 'LIVE' | 'OFF';
    backendLabel: RenderBackendKind;
  }>({
    fps: 60,
    frameMs: 16.6,
    activeLights: 0,
    totalLights: 0,
    activeClusters: 0,
    shadowCache: 'LIVE',
    backendLabel: 'WebGL2',
  });

  const propsRef = useRef({
    sceneDoc,
    selectedId,
    selectedIds,
    playState,
    viewMode,
    gizmoOp,
    gizmoSpace,
    showGrid,
    timelinePreviewTime,
    showOnionSkin,
    overlayFlags: effectiveOverlays,
    navSettings: effectiveNavSettings,
    navMode,
    projectionMode,
    terrainBrush,
    debugMode,
    snapSettings,
    onTerrainHeightmapChange,
    onTerrainSplatChange,
    onTerrainExtraSplatChange,
    onTerrainHolesChange,
    onTerrainFoliageChange,
    onViewportAssetDrop,
    onUpdateNavSettings,
    onTelemetrySample,
    csharpRuntime,
    onSelectEntity,
    onTransformCommit,
    onRuntimeEnvSample,
    onConsoleLog,
    onRightMouseChange,
    remotePeers,
    localClientId,
    onCursorWorldMove,
    debugRay,
    netEngine,
    voxelBakeSignal,
    onNetSnapshotsSample,
    cameraSequencerCuts,
    onSceneLoadRequest,
    onPauseRuntime,
    measureMode,
    netClient,
    quadSplitView,
    clearanceGaugeVisible,
    isolatedEntityId,
    isolatedIds,
    layerVisibilityMask,
    layerLockMask,
    pivotMode,
    cursor3D,
    onCollisionEvents,
    cameraBookmarks,
    onSaveCameraBookmark,
    sculptModeActive,
    sculptBrushKind,
    sculptRadius,
    sculptStrength,
    sculptSymmetry,
    splineEditModeActive,
    greyboxFaceEditActive,
    onSplinePointAdd,
    onGreyboxExtrude,
    onMeshSculptCommit,
    timelineFps,
    loopIn,
    loopOut,
    steppedInterval,
    animLodEnabled,
    onRegisterStudioBridge,
  });
  propsRef.current = {
    sceneDoc,
    selectedId,
    selectedIds,
    playState,
    viewMode,
    gizmoOp,
    gizmoSpace,
    showGrid,
    timelinePreviewTime,
    showOnionSkin,
    overlayFlags: effectiveOverlays,
    navSettings: effectiveNavSettings,
    navMode,
    projectionMode,
    terrainBrush,
    debugMode,
    snapSettings,
    onTerrainHeightmapChange,
    onTerrainSplatChange,
    onTerrainExtraSplatChange,
    onTerrainHolesChange,
    onTerrainFoliageChange,
    onViewportAssetDrop,
    onUpdateNavSettings,
    onTelemetrySample,
    csharpRuntime,
    onSelectEntity,
    onTransformCommit,
    onRuntimeEnvSample,
    onConsoleLog,
    onRightMouseChange,
    remotePeers,
    localClientId,
    onCursorWorldMove,
    debugRay,
    netEngine,
    voxelBakeSignal,
    onNetSnapshotsSample,
    cameraSequencerCuts,
    onSceneLoadRequest,
    onPauseRuntime,
    measureMode,
    netClient,
    quadSplitView,
    clearanceGaugeVisible,
    isolatedEntityId,
    isolatedIds,
    layerVisibilityMask,
    layerLockMask,
    pivotMode,
    cursor3D,
    onCollisionEvents,
    cameraBookmarks,
    onSaveCameraBookmark,
    sculptModeActive,
    sculptBrushKind,
    sculptRadius,
    sculptStrength,
    sculptSymmetry,
    splineEditModeActive,
    greyboxFaceEditActive,
    onSplinePointAdd,
    onGreyboxExtrude,
    onMeshSculptCommit,
    timelineFps,
    loopIn,
    loopOut,
    steppedInterval,
    animLodEnabled,
    onRegisterStudioBridge,
  };

  const syncSceneRef = useRef<(() => void) | null>(null);
  const bookmarkHandlerRef = useRef<((slot: number, mode: 'save' | 'recall') => void) | null>(null);
  useEffect(() => {
    if (!cameraBookmarkCommand) return;
    bookmarkHandlerRef.current?.(cameraBookmarkCommand.slot, cameraBookmarkCommand.mode);
  }, [cameraBookmarkCommand]);
  const dirtyQueueRef = useRef<Map<string, Set<DirtyComponentFlag>>>(new Map());
  const forceFullSyncRef = useRef<boolean>(true);
  const startPlayRef = useRef<(() => void) | null>(null);
  const pausePlayRef = useRef<(() => void) | null>(null);
  const resumePlayRef = useRef<(() => void) | null>(null);
  const stepOnceRef = useRef<(() => void) | null>(null);
  const rewindOnceRef = useRef<(() => void) | null>(null);
  const quickSaveSlotRef = useRef<((slotIndex: number) => void) | null>(null);
  const quickLoadSlotRef = useRef<((slotIndex: number) => void) | null>(null);
  const setRuntimeTimeScaleRef = useRef<((scale: number) => void) | null>(null);
  const xrToggleRef = useRef<(() => void) | null>(null);
  const stopPlayRef = useRef<(() => void) | null>(null);
  const focusSelectedRef = useRef<(() => void) | null>(null);
  const applyCameraCommandRef = useRef<
    ((cmd: { type: 'view' | 'frameAll'; view?: CardinalCameraView }) => void) | null
  >(null);
  const syncCameraModeRef = useRef<(() => void) | null>(null);
  const captureScreenshotRef = useRef<(() => void) | null>(null);
  const hotReloadAssetRef = useRef<((assetPath: string, timestamp: number) => void) | null>(null);
  const selectAmmoRef = useRef<((kind: ProjectileAmmoKind) => void) | null>(null);
  const toggleFlashlightRef = useRef<(() => void) | null>(null);
  const handleRuntimeUiButtonRef = useRef<((entityId: string, methodName: string) => void) | null>(null);
  const handleRuntimeUiValueRef = useRef<
    ((entityId: string, methodName: string | undefined, value: number | boolean | string) => void) | null
  >(null);
  const viewportDropRef = useRef<
    ((clientX: number, clientY: number, payload: { type: string; path: string; name: string }) => void) | null
  >(null);
  const prevPlayStateRef = useRef<PlayState>('edit');

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let cleanupMain: (() => void) | null = null;

    let isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2', {
          failIfMajorPerformanceCaveat: false,
        });
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const threeScene = new THREE.Scene();
    threeScene.background = new THREE.Color(0x14171d);
    const sceneFog = new THREE.FogExp2(0x587490, 0.011);
    threeScene.fog = sceneFog;

    const editorCamera = new THREE.PerspectiveCamera(55, width / height, 0.1, 500);
    editorCamera.position.set(7.5, 5.4, 9.6);
    const orthoHalfH = 7.5;
    const orthoCamera = new THREE.OrthographicCamera(
      -orthoHalfH * (width / height),
      orthoHalfH * (width / height),
      orthoHalfH,
      -orthoHalfH,
      0.1,
      500,
    );
    orthoCamera.position.copy(editorCamera.position);
    const runtimeCamera = new THREE.PerspectiveCamera(55, width / height, 0.1, 500);

    let rafId = 0;
    let timeoutId = 0;
    const cancelPendingRender = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = 0;
      }
    };
    let renderBusy = false;
    let renderDirty = false;
    let triggerRenderExternal = () => {};
    let stopOnContextLost = () => {};

    const onContextLost = (e: Event) => {
      e.preventDefault();
      cancelPendingRender();
      stopOnContextLost();
      setWebglError('WebGL context lost. Reload viewport to restore.');
    };
    const onContextRestored = () => {
      setWebglError(null);
      triggerRenderExternal();
    };

    const bootstrap = async () => {
      let pipeline: ViewportRenderPipeline;
      try {
        pipeline = await ViewportRenderPipeline.create({
          width,
          height,
          isSoftwareGl,
          scene: threeScene,
          initialCamera: editorCamera,
          onWebGlContextLost: onContextLost,
          onWebGlContextRestored: onContextRestored,
        });
      } catch (err) {
        if (!disposed) {
          const reason = err instanceof Error ? err.message : String(err ?? '');
          propsRef.current.onConsoleLog?.('ERROR', 'Renderer', reason || 'WebGPU and WebGL2 contexts unavailable');
          setWebglError(
            reason
              ? `WebGPU and WebGL2 contexts are unavailable in this browser. (${reason})`
              : 'WebGPU and WebGL2 contexts are unavailable in this browser.',
          );
        }
        return;
      }

      if (disposed) {
        pipeline.dispose();
        return;
      }

      if (pipeline.backend === 'CPU') {
        isSoftwareGl = true;
      }
      const renderer = pipeline.renderer;
      pipeline.domElement.style.display = 'block';
      pipeline.domElement.style.width = '100%';
      pipeline.domElement.style.height = '100%';
      container.appendChild(pipeline.domElement);

      setPerfHud((prev) => ({ ...prev, backendLabel: pipeline.backend }));
      if (pipeline.fallbackReason && (pipeline.backend === 'WebGL2' || pipeline.backend === 'CPU')) {
        propsRef.current.onConsoleLog?.(
          'INFO',
          'Renderer',
          `Active Backend: ${pipeline.backend} (${pipeline.fallbackReason})`,
        );
      } else {
        propsRef.current.onConsoleLog?.(
          'INFO',
          'Renderer',
          `Active Backend: ${pipeline.backend} (${pipeline.backendLabel})`,
        );
      }

      const pmrem = pipeline.getPmremAdapter();
      const iblScene = new THREE.Scene();
      const iblUniforms = {
        uSkyZenith: { value: new THREE.Color(0.11, 0.34, 0.78) },
        uSkyHorizon: { value: new THREE.Color(0.56, 0.74, 0.91) },
        uEquatorColor: { value: new THREE.Color(0.58, 0.74, 0.9) },
        uGroundColor: { value: new THREE.Color(0.16, 0.17, 0.19) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.4) },
        uSunColor: { value: new THREE.Color(1.0, 0.975, 0.93) },
        uSunIntensity: { value: 2.0 },
      };
      const iblGeo = new THREE.SphereGeometry(20, 24, 16);
      const iblMatGl = new THREE.ShaderMaterial({
        uniforms: iblUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform vec3 uSkyZenith; uniform vec3 uSkyHorizon; uniform vec3 uEquatorColor;
          uniform vec3 uGroundColor; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunIntensity;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir); float y = d.y;
            vec3 horizon = mix(uSkyHorizon, uEquatorColor, 0.45);
            vec3 col = y >= 0.0 ? mix(horizon, uSkyZenith, pow(y, 0.55)) : mix(horizon * 0.75, uGroundColor, pow(-y, 0.55));
            float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
            float sunLobe = pow(sunDot, 28.0) * 1.4 + smoothstep(0.992, 0.999, sunDot) * 4.5;
            col += uSunColor * sunLobe * clamp(uSunIntensity * 0.55, 0.15, 2.2);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
      const iblBasicMat = new THREE.MeshBasicMaterial({
        color: 0x6ea0d4,
        side: THREE.BackSide,
        depthWrite: false,
      });
      iblScene.add(new THREE.Mesh(iblGeo, pipeline.backend === 'WebGPU' ? iblBasicMat : iblMatGl));

      let currentEnvTarget: THREE.WebGLRenderTarget = pmrem.fromScene(iblScene, 0.03);
      threeScene.environment = currentEnvTarget.texture;
      let activeHdriPathLoaded = '';
      let loadingHdriPath = '';
      let hdriCacheBustToken = 0;
      let lastPmremRegenMs = 0;
      let lastPmremSkySig = '';

      void initRapierPhysics();

      const procTextures = createProceduralSurfaceTextures();
      const rgbeLoader = new RGBELoader();
      const exrLoader = new EXRLoader();

      const debugNormalMat = new THREE.MeshNormalMaterial();
      const debugLightingMat = new THREE.MeshStandardMaterial({
        color: 0xdbe2ee,
        roughness: 0.78,
        metalness: 0.0,
      });
      const debugShadowMat = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.96,
        metalness: 0.0,
      });
      const debugWireframeMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        wireframe: true,
      });
      const debugDepthMat = new THREE.MeshDepthMaterial({
        depthPacking: THREE.BasicDepthPacking,
      });
      const matcapCanvas = document.createElement('canvas');
      matcapCanvas.width = 128;
      matcapCanvas.height = 128;
      const matcapCtx = matcapCanvas.getContext('2d');
      if (matcapCtx) {
        const grad = matcapCtx.createRadialGradient(46, 40, 6, 64, 64, 64);
        grad.addColorStop(0.0, '#f4efe8');
        grad.addColorStop(0.28, '#c9b39b');
        grad.addColorStop(0.68, '#6f5b4b');
        grad.addColorStop(0.92, '#3a3029');
        grad.addColorStop(1.0, '#5a6875');
        matcapCtx.fillStyle = grad;
        matcapCtx.fillRect(0, 0, 128, 128);
      }
      const debugMatcapTex = new THREE.CanvasTexture(matcapCanvas);
      debugMatcapTex.colorSpace = THREE.SRGBColorSpace;
      const debugMatcapMat = new THREE.MeshMatcapMaterial({ matcap: debugMatcapTex });
      const debugZebraMat = new THREE.ShaderMaterial({
        vertexShader: `
          varying vec3 vViewNormal;
          varying vec3 vViewPos;
          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mvPos.xyz;
            vViewNormal = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          varying vec3 vViewNormal;
          varying vec3 vViewPos;
          void main() {
            vec3 n = normalize(vViewNormal);
            vec3 v = normalize(vViewPos);
            vec3 r = reflect(-v, n);
            float stripe = step(0.0, cos((r.y * 18.0 + r.x * 6.0) * 3.14159));
            vec3 col = mix(vec3(0.09, 0.11, 0.14), vec3(0.94, 0.96, 0.99), stripe);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
      const cursor3DGroup = new THREE.Group();
      cursor3DGroup.name = '__orvex_cursor_3d';
      cursor3DGroup.visible = false;
      const makeCursorAxis = (dir: [number, number, number], color: number) => {
        const g = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-dir[0], -dir[1], -dir[2]),
          new THREE.Vector3(dir[0], dir[1], dir[2]),
        ]);
        const m = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 });
        const line = new THREE.Line(g, m);
        line.renderOrder = 999;
        return line;
      };
      cursor3DGroup.add(makeCursorAxis([0.45, 0, 0], 0xf87171));
      cursor3DGroup.add(makeCursorAxis([0, 0.45, 0], 0x4ade80));
      cursor3DGroup.add(makeCursorAxis([0, 0, 0.45], 0x60a5fa));
      threeScene.add(cursor3DGroup);
      const debugShadowCascadesMat = new THREE.ShaderMaterial({
        uniforms: {
          uCamPos: { value: new THREE.Vector3() },
        },
        vertexShader: `
          varying vec3 vWorldP;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldP = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uCamPos;
          varying vec3 vWorldP;
          void main() {
            float d = distance(vWorldP, uCamPos);
            vec3 c = d < 16.0 ? vec3(0.16, 0.86, 0.44)
              : d < 40.0 ? vec3(0.95, 0.82, 0.18)
              : d < 95.0 ? vec3(0.96, 0.48, 0.16)
              : vec3(0.88, 0.22, 0.34);
            gl_FragColor = vec4(c, 1.0);
          }
        `,
      });
      const debugOverdrawHeatmapMat =
        pipeline.backend === 'WebGPU'
          ? new THREE.MeshBasicMaterial({
              color: 0xff6622,
              transparent: true,
              opacity: 0.25,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          : new THREE.ShaderMaterial({
              vertexShader: `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
              fragmentShader: `void main() { gl_FragColor = vec4(0.22, 0.045, 0.015, 1.0); }`,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
              depthTest: true,
              transparent: true,
            });
      const savedMaterialMap = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
      const tempDebugMats: THREE.Material[] = [];
      let currentRenderScale = 1.0;
      let dynResFrameEmaMs = 16.67;

      const worldCanvasPlaneGeo = new THREE.PlaneGeometry(1, 1);
      const worldCanvasEdgesGeo = new THREE.EdgesGeometry(worldCanvasPlaneGeo);
      const worldCanvasGizmoMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
      });
      const worldCanvasGizmo = new THREE.LineSegments(worldCanvasEdgesGeo, worldCanvasGizmoMat);
      worldCanvasGizmo.visible = false;
      worldCanvasGizmo.renderOrder = 95;
      threeScene.add(worldCanvasGizmo);
      let lastDynResAdjustMs = 0;
      let adaptiveExposureEv = 1.02;
      let lastShadowMapType: THREE.ShadowMapType = renderer.shadowMap?.type ?? THREE.PCFSoftShadowMap;

      const skyUniforms = {
        uSkyZenith: { value: new THREE.Color(0.11, 0.34, 0.78) },
        uSkyHorizon: { value: new THREE.Color(0.56, 0.74, 0.91) },
        uGroundColor: { value: new THREE.Color(0.16, 0.17, 0.19) },
        uEquatorColor: { value: new THREE.Color(0.58, 0.74, 0.9) },
        uUseCustomAmbient: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.4) },
        uSunColor: { value: new THREE.Color(1.0, 0.975, 0.93) },
        uSkyboxRotation: { value: 0.0 },
        uCloudCoverage: { value: 0.3 },
        uCloudDensity: { value: 0.62 },
        uCloudSpeed: { value: 1.0 },
        uCloudAltitude: { value: 1200.0 },
        uCloudTint: { value: new THREE.Color(1.0, 0.99, 0.97) },
        uCirrusCoverage: { value: 0.25 },
        uWindDir: { value: new THREE.Vector2(1.0, 0.0) },
        uFogHeightFalloff: { value: 0.1 },
        uVolumetricFogStrength: { value: 0.18 },
        uFogAnisotropy: { value: 0.55 },
        uTime: { value: 0.0 },
      };
      const skyGeo = new THREE.SphereGeometry(220, 32, 20);
      const skyShaderMat = new THREE.ShaderMaterial({
        uniforms: skyUniforms,
        vertexShader: SKY_VERTEX_SHADER,
        fragmentShader: SKY_FRAGMENT_SHADER,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      });
      const skyGpuMat = new THREE.MeshBasicMaterial({
        color: 0x7aa5d6,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      });
      const skyDome = new THREE.Mesh(
        skyGeo,
        pipeline.backend === 'WebGPU' ? skyGpuMat : skyShaderMat,
      );
      skyDome.renderOrder = -100;
      skyDome.frustumCulled = false;
      threeScene.add(skyDome);

      const hemiFill = new THREE.HemisphereLight(0xcfe0ff, 0x1e222b, 0.55);
      threeScene.add(hemiFill);

      const envNearSun = new THREE.DirectionalLight(0xfff8f0, 2.0);
      envNearSun.castShadow = !isSoftwareGl;
      envNearSun.shadow.mapSize.set(NEAR_SHADOW_RES, NEAR_SHADOW_RES);
      envNearSun.shadow.camera.left = -NEAR_HALF_EXTENT;
      envNearSun.shadow.camera.right = NEAR_HALF_EXTENT;
      envNearSun.shadow.camera.top = NEAR_HALF_EXTENT;
      envNearSun.shadow.camera.bottom = -NEAR_HALF_EXTENT;
      envNearSun.shadow.camera.near = 0.5;
      envNearSun.shadow.camera.far = 280;
      envNearSun.shadow.bias = -0.00018;
      envNearSun.shadow.normalBias = 0.012;
      envNearSun.shadow.radius = 1.1;
      threeScene.add(envNearSun);
      threeScene.add(envNearSun.target);

      const envFarSun = new THREE.DirectionalLight(0xfff8f0, 0);
      envFarSun.castShadow = !isSoftwareGl;
      envFarSun.shadow.mapSize.set(FAR_SHADOW_RES, FAR_SHADOW_RES);
      envFarSun.shadow.camera.left = -FAR_HALF_EXTENT;
      envFarSun.shadow.camera.right = FAR_HALF_EXTENT;
      envFarSun.shadow.camera.top = FAR_HALF_EXTENT;
      envFarSun.shadow.camera.bottom = -FAR_HALF_EXTENT;
      envFarSun.shadow.camera.near = 0.5;
      envFarSun.shadow.camera.far = 280;
      envFarSun.shadow.bias = -0.00032;
      envFarSun.shadow.normalBias = 0.022;
      envFarSun.shadow.radius = 1.4;
      threeScene.add(envFarSun);
      threeScene.add(envFarSun.target);

      const dynamicLightPool = new DynamicLightPool(isSoftwareGl);
      threeScene.add(dynamicLightPool.group);

      const lightOverlayMgr = new LightOverlayManager(envNearSun, envFarSun);
      threeScene.add(lightOverlayMgr.group);
      const collaboratorOverlayMgr = new CollaboratorOverlayManager();
      threeScene.add(collaboratorOverlayMgr.group);
      const volumeOverlayMgr = new PostProcessVolumeOverlayManager();
      threeScene.add(volumeOverlayMgr.group);
      const voxelGiOverlayMgr = new VoxelGiOverlayManager();
      threeScene.add(voxelGiOverlayMgr.group);
      const hitboxOverlayMgr = new HitboxOverlayManager();
      threeScene.add(hitboxOverlayMgr.group);
      const netGhostOverlayMgr = new NetcodeGhostOverlayManager();
      threeScene.add(netGhostOverlayMgr.group);
      const fluidOverlayMgr = new Fluid3DOverlayManager();
      threeScene.add(fluidOverlayMgr.group);
      const colliderOverlayMgr = new WireframeColliderOverlayManager();
      threeScene.add(colliderOverlayMgr.group);
      const contactNormalsOverlayMgr = new ContactNormalsOverlayManager();
      threeScene.add(contactNormalsOverlayMgr.group);
      const velocityOverlayMgr = new PhysicsVelocityOverlayManager();
      threeScene.add(velocityOverlayMgr.group);
      const navMeshOverlayMgr = new NavMeshOverlayManager();
      threeScene.add(navMeshOverlayMgr.group);
      const aiSightConeOverlayMgr = new AISightConeOverlayManager();
      threeScene.add(aiSightConeOverlayMgr.group);
      const jointOverlayMgr = new JointConstraintOverlayManager();
      threeScene.add(jointOverlayMgr.group);
      const vehicleSkidOverlay = new VehicleSkidmarkOverlay();
      threeScene.add(vehicleSkidOverlay.group);
      const trajectoryArcOverlay = new TrajectoryArcOverlay();
      threeScene.add(trajectoryArcOverlay.group);
      const impactDecalPool = new ImpactDecalPool();
      threeScene.add(impactDecalPool.group);
      const surfaceDecalProjector = new SurfaceDecalProjector(64);
      threeScene.add(surfaceDecalProjector.group);
      const secondaryCameraRig = new SecondaryCameraRig();
      const reflectionProbeRig = new ReflectionProbeCaptureRig();
      const weatherUniforms = createWeatherSurfaceUniforms();
      const meshSculptCtrl = new MeshSculptController();
      threeScene.add(meshSculptCtrl.cursorMesh);
      const unifiedGameplayLoop = new UnifiedGameplayLoop();
      const vfxCurveEngine = new VfxCurveParticleEngine();
      const animEventDispatcher = new AnimationEventDispatcher();
      const cutsceneDirector = new CutsceneDirectorRuntime();
      const inputBuffer = new InputBufferSystem(160);
      const coyoteTracker = new CoyoteTimeTracker(135);
      const onionSkinOverlayMgr = new OnionSkinOverlayManager();
      threeScene.add(onionSkinOverlayMgr.group);
      const motionPathMgr = new MotionPathOverlayManager();
      threeScene.add(motionPathMgr.group);
      const shadingDiagMgr = new ShadingDiagnosticManager(
        renderer.capabilities?.getMaxAnisotropy?.() ?? 4,
      );
      const animLodEvaluator = new AnimLodEvaluator();
      const playblastRecorder = new PlayblastRecorder();
      const _ttOffset = new THREE.Vector3();
      const _ttUpAxis = new THREE.Vector3(0, 1, 0);
      let playblastAutoStopTimer: number | null = null;
      const studioExtrasMgr = new StudioViewportExtrasManager(threeScene);
      const quadOrthoTop = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
      const quadOrthoFront = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
      const quadOrthoRight = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
      const applyBookmarkRefLocal = (slot: number, mode: 'save' | 'recall') => {
        if (mode === 'save') {
          propsRef.current.onSaveCameraBookmark?.(slot, {
            name: `Cam ${slot}`,
            position: [
              Number(editorCamera.position.x.toFixed(2)),
              Number(editorCamera.position.y.toFixed(2)),
              Number(editorCamera.position.z.toFixed(2)),
            ],
            target: [
              Number(orbit.target.x.toFixed(2)),
              Number(orbit.target.y.toFixed(2)),
              Number(orbit.target.z.toFixed(2)),
            ],
            fov: editorCamera.fov,
          });
        } else {
          const bm = propsRef.current.cameraBookmarks?.[slot];
          if (bm) {
            editorCamera.position.set(bm.position[0], bm.position[1], bm.position[2]);
            orbit.target.set(bm.target[0], bm.target[1], bm.target[2]);
            editorCamera.fov = bm.fov;
            editorCamera.updateProjectionMatrix();
            orbit.update();
            requestRender();
          }
        }
      };
      bookmarkHandlerRef.current = applyBookmarkRefLocal;

      const gpuClusteredCuller = createGpuClusteredLightCullingCompute(128);
      const gpuParticles = createGpuParticleCompute(1024);
      threeScene.add(gpuParticles.points);

      const gpuTimerProfiler = new GpuTimerProfiler(
        pipeline.webglRenderer?.getContext() as WebGL2RenderingContext | null,
        isSoftwareGl,
      );
      const memoryLeakTracker = new MemoryLeakTracker();

      const fallbackNetEngine = new ReplicationGraphEngine();
      let cachedVoxelGiGrid: VoxelGiGrid | null = null;
      let cachedVoxelGiCells: VoxelGiCell[] = [];
      let lastVoxelSig = '';
      let lastBakeSignalSeen = -1;
      let lastVoxelBakeMs = 0;

      const shadowCache = new ShadowCacheController();
      const hiZBuffer = new HiZOcclusionBuffer(64, 36);
      const hwOcclusionMgr = new HardwareOcclusionQueryManager(
        pipeline.webglRenderer?.getContext() as WebGL2RenderingContext | null ?? null,
        isSoftwareGl,
      );
      let hwOcclusionCandidates: EntityData[] = [];
      const autoInstancing = new AutoInstancingManager();
      threeScene.add(autoInstancing.group);
      const planarWaterRefl = new PlanarWaterReflectionPass(512, 512);
      let renderFrameIndex = 0;
      let lastCullingStats = { frustumCulledCount: 0, occlusionCulledCount: 0 };
      let lastInstancingStats = { batchCount: 0, savedDrawCalls: 0 };
      let lastRenderPassCount = 0;
      let lastPassTimings = { shadowPassMs: 0, depthPassMs: 0, lightPassMs: 0, postProcessMs: 0 };
      let lastRenderGraphPasses: Array<{ id: string; durationMs: number; executed: boolean }> = [];
      let lastDrawCallBreakdown: Array<{
        entityId: string;
        entityName: string;
        triangles: number;
        materialLabel: string;
        instanced: boolean;
        culled: boolean;
        castShadow: boolean;
      }> = [];

      const gridGroup = new THREE.Group();
      const gridHelper = new THREE.GridHelper(32, 32, 0x526075, 0x333c4b);
      gridHelper.position.y = 0.004;
      const gridMaterials = Array.isArray(gridHelper.material)
        ? gridHelper.material
        : [gridHelper.material];
      for (const gm of gridMaterials) {
        gm.transparent = true;
        gm.opacity = 0.45;
        gm.depthWrite = false;
        gm.polygonOffset = true;
        gm.polygonOffsetFactor = -1;
        gm.polygonOffsetUnits = -1;
      }
      gridGroup.add(gridHelper);
      const axesHelper = new THREE.AxesHelper(1.5);
      axesHelper.position.y = 0.009;
      gridGroup.add(axesHelper);
      threeScene.add(gridGroup);

      const weatherField = new WeatherParticleField(
        750,
        procTextures.rainStreakTex,
        procTextures.snowFlakeTex,
      );
      threeScene.add(weatherField.points);
      const emitterOverlay = new EmitterParticlesOverlay(800);
      threeScene.add(emitterOverlay.points);
      const navMeshVis = new NavMeshOverlayVisualizer();
      threeScene.add(navMeshVis.points);

      const orbit = new OrbitControls(editorCamera, pipeline.domElement);
      orbit.target.set(0, 0.2, 0);
      orbit.enableDamping = !isSoftwareGl;
      orbit.dampingFactor = 0.085;
      orbit.rotateSpeed = 0.72;
      orbit.zoomSpeed = 0.85;
      orbit.panSpeed = 0.75;
      orbit.maxDistance = 150;
      orbit.minDistance = 0.6;
      orbit.update();

      const debugRayGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, 1),
      ]);
      const debugRayMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
      const debugRayLine = new THREE.Line(debugRayGeo, debugRayMat);
      debugRayLine.visible = false;
      debugRayLine.renderOrder = 30;
      threeScene.add(debugRayLine);

      const debugRayHitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xf06a35 }),
      );
      debugRayHitMesh.visible = false;
      threeScene.add(debugRayHitMesh);

      const measureLineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const measureLineMat = new THREE.LineBasicMaterial({ color: 0xfbbf24, depthTest: false });
      const measureLine = new THREE.Line(measureLineGeo, measureLineMat);
      measureLine.visible = false;
      measureLine.renderOrder = 32;
      threeScene.add(measureLine);
      const measureMarkerGeo = new THREE.SphereGeometry(0.11, 10, 8);
      const measureMarkerMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false });
      const measureStartMarker = new THREE.Mesh(measureMarkerGeo, measureMarkerMat);
      const measureEndMarker = new THREE.Mesh(measureMarkerGeo, measureMarkerMat);
      measureStartMarker.visible = false;
      measureEndMarker.visible = false;
      measureStartMarker.renderOrder = 33;
      measureEndMarker.renderOrder = 33;
      threeScene.add(measureStartMarker, measureEndMarker);
      let measurePtA: THREE.Vector3 | null = null;
      let measurePtB: THREE.Vector3 | null = null;

      clearMeasureRef.current = () => {
        measurePtA = null;
        measurePtB = null;
        measureLine.visible = false;
        measureStartMarker.visible = false;
        measureEndMarker.visible = false;
        setMeasureReadout(null);
        requestRender();
      };

      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();
      const _forward = new THREE.Vector3();
      const _right = new THREE.Vector3();
      const _camUp = new THREE.Vector3();
      const _up = new THREE.Vector3(0, 1, 0);
      const _sunDir = new THREE.Vector3();
      const _focusPos = new THREE.Vector3();
      const _farFocusPos = new THREE.Vector3();
      const _snapRight = new THREE.Vector3();
      const _snapUp = new THREE.Vector3();
      const _worldUp = new THREE.Vector3(0, 1, 0);
      const _altUp = new THREE.Vector3(0, 0, 1);
      const _worldBoxCenter = new THREE.Vector3();
      const _snappedPos = new THREE.Vector3();
      const _dirWorldQuat = new THREE.Quaternion();
      const _prevListenerPos = new THREE.Vector3();
      let hasPrevListenerPos = false;
      let lastNetSendMs = 0;
      const _savedVisMap = new Map<THREE.Object3D, boolean>();
      const camTween = {
        active: false,
        targetOrbit: new THREE.Vector3(),
        targetCamPos: new THREE.Vector3(),
      };
      let lastHudUiSig = '';
      let lastShadowCacheStatus: 'CACHED' | 'LIVE' | 'OFF' = 'OFF';
      let lastCulledLightMetrics = { activeLights: 0, totalLights: 0, activeClusterCount: 0 };

      const audioRuntime = new OrvexAudioRuntime();
      onAudioRuntimeReady?.(audioRuntime);
      const animSystem = new AnimationSystem();
      const physicsBridge = new PhysicsBridge();
      threeScene.add(physicsBridge.gpuFluidCompute.points);
      const physicsWorld = physicsBridge.physicsWorld;

      const replayBuffer = new ReplayRingBuffer(240);
      let replaySampleTick = 0;

      const playerFlashlight = new THREE.SpotLight(0xfff1d6, 0, 32, Math.PI / 5.2, 0.45, 1.35);
      const playerFlashlightTarget = new THREE.Object3D();
      playerFlashlight.visible = false;
      threeScene.add(playerFlashlight);
      threeScene.add(playerFlashlightTarget);
      playerFlashlight.target = playerFlashlightTarget;

      let runtimeSceneCopy: SceneDocument | null = null;
      let playElapsed = 0;
      let editElapsed = 0;
      let lastTickMs = performance.now();
      let lastHudPublishMs = 0;
      let lastPerfPublishMs = 0;
      let frameTimeSmoothMs = 16.6;
      let lastCpuUpdateMs = 0.8;
      let lastPhysicsMs = 0.4;
      let lastShadowRes = NEAR_SHADOW_RES;
      let rightMouseHeld = false;
      let flyLookActive = false;

      let playerPhysState: PhysicsGrabState = createInitialPlayerPhysicsState();
      let gameplayState: GameplayRuntimeState = createGameplayRuntimeState();
      let vsExecState: VisualScriptExecState = createVisualScriptExecState();
      const vsParsedCache = new Map<string, { sig: string; doc: VisualScriptDocument }>();
      let loadedPartitionKeys = new Set<string>();
      let lastPartitionStats = { activeCellCount: 0, culledEntityCount: 0 };
      let activeProjectiles: ActiveProjectile[] = [];
      let activePopups: FloatingDamagePopup[] = [];
      const fractureShardTTLs = new Map<string, number>();
      const _vpMat = new THREE.Matrix4();
      let lastPublishedVpElements: number[] | null = null;
      let cachedScrubSourceDoc: SceneDocument | null = null;
      let cachedScrubTime: number | null = null;
      let cachedScrubSig = '';
      let cachedScrubDoc: SceneDocument | null = null;

      const keysHeld = {
        w: false,
        a: false,
        s: false,
        d: false,
        q: false,
        e: false,
        v: false,
        space: false,
        shift: false,
        ctrl: false,
      };

      const getEditorCamera = (): THREE.PerspectiveCamera | THREE.OrthographicCamera =>
        propsRef.current.projectionMode === 'ortho' ? orthoCamera : editorCamera;

      const getActiveCamera = (): THREE.PerspectiveCamera | THREE.OrthographicCamera => {
        const current = propsRef.current;
        const useGameCam = current.playState !== 'edit' || current.viewMode === 'game';
        const activeDoc =
          current.playState !== 'edit' && runtimeSceneCopy ? runtimeSceneCopy : current.sceneDoc;

        if (useGameCam) {
          const camEntity =
            activeDoc.entities.find((e) => e.active && e.camera?.enabled && e.camera.primary) ??
            activeDoc.entities.find((e) => e.active && e.camera?.enabled);
          if (camEntity && camEntity.camera) {
            const camNode = nodeMgr.nodeMap.get(camEntity.id);
            if (camNode) {
              camNode.group.updateWorldMatrix(true, false);
              camNode.group.getWorldPosition(runtimeCamera.position);
              camNode.group.getWorldQuaternion(runtimeCamera.quaternion);
              const nearClip = Math.max(0.01, camEntity.camera.nearClip);
              const farClip = Math.max(nearClip + 0.5, camEntity.camera.farClip);
              runtimeCamera.fov = camEntity.camera.fov;
              runtimeCamera.near = nearClip;
              runtimeCamera.far = farClip;
              runtimeCamera.aspect = editorCamera.aspect;
              runtimeCamera.updateProjectionMatrix();
              return runtimeCamera;
            }
          }
        }
        return getEditorCamera();
      };

      let gizmoCtrl: GizmoController;
      let terrainCtrl: TerrainToolController;

      const nodeMgr = new SceneNodeManager({
        threeScene,
        backend: pipeline.backend,
        isSoftwareGl,
        procTextures,
        weatherUniforms,
        onConsoleLog: (...args) => propsRef.current.onConsoleLog?.(...args),
        onRequestRender: requestRender,
        getLatestScene: () =>
          propsRef.current.playState !== 'edit' && runtimeSceneCopy
            ? runtimeSceneCopy
            : propsRef.current.sceneDoc,
        getEditElapsed: () => editElapsed,
        getActiveCamera,
        getWebGlContext: () => pipeline.webglRenderer?.getContext() ?? null,
        isDraggingEntity: (id) => gizmoCtrl?.isDragging && gizmoCtrl?.draggingEntityId === id,
        detachGizmoIfMatches: (group) => gizmoCtrl?.detachIfMatches(group),
      });

      gizmoCtrl = new GizmoController(editorCamera, pipeline.domElement, threeScene, orbit, {
        getSelectedId: () => propsRef.current.selectedId,
        getGizmoOp: () => propsRef.current.gizmoOp,
        getGizmoSpace: () => propsRef.current.gizmoSpace,
        getSnapSettings: () => propsRef.current.snapSettings,
        getNodeGroup: (id) => nodeMgr.nodeMap.get(id)?.group,
        updateNodeSelectionBox: (id) => nodeMgr.nodeMap.get(id)?.selectionBox?.update(),
        getOtherPickables: (excludeId) =>
          nodeMgr.pickables.filter((p) => p.userData.entityId !== excludeId),
        isShiftHeld: () => keysHeld.shift,
        isVertexSnapHeld: () => keysHeld.v,
        canOrbit: () => {
          const isEditScene =
            propsRef.current.playState === 'edit' && propsRef.current.viewMode === 'scene';
          const inFly = propsRef.current.navMode === 'fly' || rightMouseHeld;
          const sculpting =
            Boolean(propsRef.current.terrainBrush?.enabled) && Boolean(terrainCtrl?.isSculpting);
          return isEditScene && !inFly && !sculpting;
        },
        onTransformCommit: (entityId, pos, rot, scale) =>
          propsRef.current.onTransformCommit(entityId, pos, rot, scale),
        onRequestRender: requestRender,
      });

      terrainCtrl = new TerrainToolController(threeScene, {
        getSelectedTerrain: () => {
          const selId = propsRef.current.selectedId;
          if (!selId) return null;
          const ent = propsRef.current.sceneDoc.entities.find((e) => e.id === selId);
          if (!ent || ent.meshRenderer?.meshType !== 'Terrain') return null;
          const node = nodeMgr.nodeMap.get(selId);
          if (!node || !node.mesh || !node.terrainGeo) return null;
          return {
            entity: ent,
            group: node.group,
            mesh: node.mesh,
            terrainGeo: node.terrainGeo,
            foliageRenderer: node.foliageRenderer,
            setHeightRef: (hm) => {
              node.terrainHmRef = hm;
            },
            setSplatRef: (s) => {
              node.terrainSplatRef = s;
            },
            setExtraSplatRef: (s) => {
              node.terrainExtraSplatRef = s;
            },
            setHolesRef: (h) => {
              node.terrainHolesRef = h;
            },
          };
        },
        getBrush: () => propsRef.current.terrainBrush,
        getPlayState: () => propsRef.current.playState,
        getViewMode: () => propsRef.current.viewMode,
        getDomElement: () => pipeline.domElement,
        getEditorCamera,
        onTerrainHeightmapChange: (id, hm, commit) =>
          propsRef.current.onTerrainHeightmapChange?.(id, hm, commit),
        onTerrainSplatChange: (id, s, commit) =>
          propsRef.current.onTerrainSplatChange?.(id, s, commit),
        onTerrainExtraSplatChange: (id, s, commit) =>
          propsRef.current.onTerrainExtraSplatChange?.(id, s, commit),
        onTerrainHolesChange: (id, h, commit) =>
          propsRef.current.onTerrainHolesChange?.(id, h, commit),
        onTerrainFoliageChange: (id, f, commit) =>
          propsRef.current.onTerrainFoliageChange?.(id, f, commit),
        onRequestRender: requestRender,
      });

      orbit.addEventListener('start', () => {
        if (turntableRef.current) {
          turntableRef.current = false;
          setTurntableEnabled(false);
        }
      });

      orbit.addEventListener('change', () => {
        if (propsRef.current.projectionMode === 'ortho') {
          editorCamera.position.copy(orthoCamera.position);
          syncOrthoFrustumFromDistance();
        }
        requestRender();
      });

      selectAmmoRef.current = (kind: ProjectileAmmoKind) => {
        playerPhysState.activeAmmo = kind;
        sharedProceduralAudio.playClick();
        setPlayHudSnapshot((prev) => (prev ? { ...prev, activeAmmo: kind } : null));
      };

      toggleFlashlightRef.current = () => {
        playerPhysState.flashlightOn = !playerPhysState.flashlightOn;
        sharedProceduralAudio.playClick();
        setPlayHudSnapshot((prev) =>
          prev ? { ...prev, flashlightOn: playerPhysState.flashlightOn } : null,
        );
      };

      if (typeof navigator !== 'undefined' && 'xr' in navigator && navigator.xr) {
        navigator.xr
          .isSessionSupported('immersive-vr')
          .then((ok) => {
            if (!disposed) setXrSupported(ok);
          })
          .catch(() => {});
      }

      xrToggleRef.current = async () => {
        if (typeof navigator === 'undefined' || !('xr' in navigator) || !navigator.xr) return;
        const xrApi = (renderer as unknown as { xr?: THREE.WebXRManager }).xr;
        if (!xrApi) return;
        const currentSession = xrApi.getSession();
        if (currentSession) {
          await currentSession.end();
          xrApi.enabled = false;
          setXrActive(false);
          return;
        }
        try {
          const session = await navigator.xr.requestSession('immersive-vr', {
            optionalFeatures: ['local-floor', 'bounded-floor'],
          });
          xrApi.enabled = true;
          await xrApi.setSession(session);
          setXrActive(true);
          session.addEventListener('end', () => {
            xrApi.enabled = false;
            if (!disposed) setXrActive(false);
          });
        } catch (err) {
          propsRef.current.onConsoleLog?.(
            'WARN',
            'WebXR',
            `VR session unavailable: ${(err as Error).message}`,
          );
        }
      };

      const snapLightTarget = (
        light: THREE.DirectionalLight,
        center: THREE.Vector3,
        halfExtent: number,
        resolution: number,
        dist: number,
      ) => {
        const upRef = Math.abs(_sunDir.y) > 0.96 ? _altUp : _worldUp;
        _snapRight.crossVectors(upRef, _sunDir).normalize();
        _snapUp.crossVectors(_sunDir, _snapRight).normalize();
        const texelSize = (halfExtent * 2) / resolution;
        const sx = Math.round(center.dot(_snapRight) / texelSize) * texelSize;
        const sy = Math.round(center.dot(_snapUp) / texelSize) * texelSize;
        const sz = center.dot(_sunDir);
        _snappedPos
          .set(0, 0, 0)
          .addScaledVector(_snapRight, sx)
          .addScaledVector(_snapUp, sy)
          .addScaledVector(_sunDir, sz);

        light.target.position.copy(_snappedPos);
        light.target.updateMatrixWorld();
        light.position.copy(_snappedPos).addScaledVector(_sunDir, dist);
        light.updateMatrixWorld();
      };

      const applyEnvironmentAndSun = (
        doc: SceneDocument,
        activeCam: THREE.Camera,
        clockTime: number,
      ) => {
        const envSettings = clampEnvironmentSettings(doc.environment);
        const envState: EnvironmentState = evaluateEnvironment(envSettings);

        skyUniforms.uSkyZenith.value.setRGB(...envState.skyZenithColor);
        skyUniforms.uSkyHorizon.value.setRGB(...envState.skyHorizonColor);
        skyUniforms.uGroundColor.value.setRGB(...envState.groundBounceColor);
        skyUniforms.uEquatorColor.value.setRGB(...envSettings.ambientEquatorColor);
        skyUniforms.uUseCustomAmbient.value = envSettings.useCustomAmbientColors ? 1.0 : 0.0;
        skyUniforms.uSunDir.value.set(...envState.sunDirection);
        skyUniforms.uSunColor.value.setRGB(...envState.sunColor);
        skyUniforms.uSkyboxRotation.value = envSettings.skyboxRotationDeg * DEG_TO_RAD;
        skyUniforms.uCloudCoverage.value = envState.cloudCoverage;
        skyUniforms.uCloudDensity.value = envState.cloudDensity;
        skyUniforms.uCloudSpeed.value = envState.cloudSpeed;
        skyUniforms.uCloudAltitude.value = envState.cloudAltitude;
        skyUniforms.uCloudTint.value.setRGB(...envState.cloudTint);
        skyUniforms.uCirrusCoverage.value = envState.cirrusCoverage ?? 0.25;
        skyUniforms.uWindDir.value.set(envState.windVector[0], envState.windVector[2]);
        skyUniforms.uFogHeightFalloff.value = envState.fogHeightFalloff;
        skyUniforms.uVolumetricFogStrength.value = envState.volumetricFogStrength;
        skyUniforms.uFogAnisotropy.value = envState.fogAnisotropy ?? 0.55;
        skyUniforms.uTime.value = clockTime;
        skyGpuMat.color.setRGB(...envState.skyHorizonColor);

        if (propsRef.current.playState === 'edit' && propsRef.current.viewMode === 'scene') {
          _focusPos.copy(orbit.target);
        } else {
          activeCam.getWorldDirection(_forward);
          _focusPos.copy(activeCam.position).addScaledVector(_forward, 6.0);
          _focusPos.y = Math.max(0, Math.min(4, _focusPos.y));
        }
        _farFocusPos.copy(_focusPos);

        const volEval = evaluatePostProcessVolumes(envSettings.postProcess, doc.entities, [
          activeCam.position.x,
          activeCam.position.y,
          activeCam.position.z,
        ]);
        const smoothBlend = blendPostProcessVolumesAtPoint(
          [activeCam.position.x, activeCam.position.y, activeCam.position.z],
          doc.entities,
          {
            exposure: volEval.blended.exposureCompensation ?? 0,
            bloomIntensity: volEval.blended.bloomIntensity,
            saturation: volEval.blended.colorSaturation,
            temperature: volEval.blended.colorTemperature,
            vignette: volEval.blended.vignetteIntensity ?? 0,
          },
        );
        const pp = {
          ...volEval.blended,
          bloomIntensity: smoothBlend.bloomIntensity,
          colorSaturation: smoothBlend.colorSaturation,
          colorTemperature: smoothBlend.colorTemperature,
          vignetteIntensity: smoothBlend.vignetteIntensity,
        };
        syncWeatherSurfaceUniforms(weatherUniforms, envSettings.weather, envSettings.weatherIntensity, clockTime);

        const wantsVoxelGi =
          (envSettings.renderMode !== '3DCore' && pp.voxelGiEnabled) ||
          Boolean(propsRef.current.overlayFlags.showVoxelGi);
        let lightsGiSig = '';
        for (let li = 0; li < doc.entities.length; li++) {
          const le = doc.entities[li];
          if (!le.active) continue;
          if (le.pointLight?.enabled || le.spotLight?.enabled) {
            lightsGiSig += `${le.id}:${Math.round(le.transform.position[0] * 2)},${Math.round(le.transform.position[1] * 2)},${Math.round(le.transform.position[2] * 2)};`;
          }
        }
        const voxelSig = `${doc.entities.length}:${pp.voxelGiResolution ?? 10}:${pp.voxelGiBounds ?? 24}:${Math.round(envState.sunIntensity * 10)}:${Math.round((envSettings.timeOfDayHours ?? 12) * 20)}:${lightsGiSig}`;
        const bakeSig = propsRef.current.voxelBakeSignal ?? 0;
        const giNowMs = performance.now();
        const manualRebake = bakeSig !== lastBakeSignalSeen || !cachedVoxelGiGrid;
        if (wantsVoxelGi && (manualRebake || (voxelSig !== lastVoxelSig && giNowMs - lastVoxelBakeMs > 900))) {
          lastVoxelSig = voxelSig;
          lastBakeSignalSeen = bakeSig;
          lastVoxelBakeMs = giNowMs;
          cachedVoxelGiGrid = bakeVoxelGiGrid(doc, pp.voxelGiResolution, pp.voxelGiBounds);
          cachedVoxelGiCells = extractVoxelGiCells(cachedVoxelGiGrid, 0.04, 480);
        }
        const sampledVoxelGi: [number, number, number] =
          pp.voxelGiEnabled && cachedVoxelGiGrid
            ? sampleVoxelGiAt(cachedVoxelGiGrid, [_focusPos.x, _focusPos.y, _focusPos.z])
            : [0, 0, 0];

        const probeFill = evaluateLightProbeGiContribution(doc.entities, _focusPos);
        const voxelGiBoost =
          envSettings.renderMode !== '3DCore' && pp.voxelGiEnabled ? 0.14 : 0.0;
        const eqMix = envSettings.useCustomAmbientColors ? 0.4 : 0.16;
        const skyR =
          envState.skyZenithColor[0] * (1 - eqMix) +
          envSettings.ambientEquatorColor[0] * eqMix +
          probeFill.skyTint[0] * probeFill.weight * 0.35 +
          sampledVoxelGi[0] * 0.18;
        const skyG =
          envState.skyZenithColor[1] * (1 - eqMix) +
          envSettings.ambientEquatorColor[1] * eqMix +
          probeFill.skyTint[1] * probeFill.weight * 0.35 +
          sampledVoxelGi[1] * 0.18;
        const skyB =
          envState.skyZenithColor[2] * (1 - eqMix) +
          envSettings.ambientEquatorColor[2] * eqMix +
          probeFill.skyTint[2] * probeFill.weight * 0.35 +
          sampledVoxelGi[2] * 0.18;
        const gndR = envState.groundBounceColor[0] + probeFill.groundTint[0] * probeFill.weight * 0.35;
        const gndG = envState.groundBounceColor[1] + probeFill.groundTint[1] * probeFill.weight * 0.35;
        const gndB = envState.groundBounceColor[2] + probeFill.groundTint[2] * probeFill.weight * 0.35;

        hemiFill.color.setRGB(skyR, skyG, skyB);
        hemiFill.groundColor.setRGB(gndR, gndG, gndB);
        hemiFill.intensity = envState.ambientIntensity + probeFill.weight * 0.22 + voxelGiBoost;
        (threeScene as unknown as { environmentIntensity: number }).environmentIntensity = Math.max(
          0.3,
          Math.min(
            2.5,
            (0.45 + pp.giStrength * 0.65 + voxelGiBoost) *
              Math.max(0.45, Math.min(1.5, envState.ambientIntensity)) *
              Math.max(0.25, envSettings.skyboxIntensity),
          ),
        );
        const envRot = (threeScene as unknown as { environmentRotation?: THREE.Euler }).environmentRotation;
        if (envRot) envRot.set(0, envSettings.skyboxRotationDeg * DEG_TO_RAD, 0);

        const desiredHdriPath = (envSettings.environmentHdriPath || '').trim();
        if (desiredHdriPath) {
          if (desiredHdriPath !== activeHdriPathLoaded && desiredHdriPath !== loadingHdriPath) {
            loadingHdriPath = desiredHdriPath;
            const baseHdriUrl = resolveProjectAssetUrl(desiredHdriPath);
            const url = hdriCacheBustToken
              ? `${baseHdriUrl}${baseHdriUrl.includes('?') ? '&' : '?'}v=${hdriCacheBustToken}`
              : baseHdriUrl;
            const isExr = baseHdriUrl.toLowerCase().endsWith('.exr');
            const finishHdri = (tex: THREE.DataTexture) => {
              if (disposed) {
                tex.dispose();
                return;
              }
              const nextEnv = pmrem.fromEquirectangular(tex);
              tex.dispose();
              const prevEnv = currentEnvTarget;
              currentEnvTarget = nextEnv;
              threeScene.environment = nextEnv.texture;
              prevEnv.dispose();
              activeHdriPathLoaded = desiredHdriPath;
              loadingHdriPath = '';
              requestRender();
            };
            const failHdri = () => {
              loadingHdriPath = '';
              propsRef.current.onConsoleLog?.('WARN', 'HDRI', `Could not load HDRI skybox: ${desiredHdriPath}`);
            };
            if (isExr) exrLoader.load(url, finishHdri, undefined, failHdri);
            else rgbeLoader.load(url, finishHdri, undefined, failHdri);
          }
        } else {
          const skySig = `${Math.round(skyR * 12)},${Math.round(skyG * 12)},${Math.round(skyB * 12)},${Math.round(gndR * 12)},${Math.round(envState.sunDirection[1] * 8)},${Math.round(envSettings.skyboxRotationDeg / 15)}`;
          const nowMs = performance.now();
          if (
            activeHdriPathLoaded !== '' ||
            (skySig !== lastPmremSkySig && nowMs - lastPmremRegenMs > 350)
          ) {
            activeHdriPathLoaded = '';
            lastPmremSkySig = skySig;
            lastPmremRegenMs = nowMs;
            iblUniforms.uSkyZenith.value.setRGB(...envState.skyZenithColor);
            iblUniforms.uSkyHorizon.value.setRGB(...envState.skyHorizonColor);
            iblUniforms.uEquatorColor.value.setRGB(...envSettings.ambientEquatorColor);
            iblUniforms.uGroundColor.value.setRGB(gndR, gndG, gndB);
            iblUniforms.uSunDir.value.set(...envState.sunDirection);
            iblUniforms.uSunColor.value.setRGB(...envState.sunColor);
            iblUniforms.uSunIntensity.value = envState.sunIntensity;
            iblBasicMat.color.setRGB(...envState.skyHorizonColor);
            const nextEnv = pmrem.fromScene(iblScene, 0.03);
            const prevEnv = currentEnvTarget;
            currentEnvTarget = nextEnv;
            threeScene.environment = nextEnv.texture;
            prevEnv.dispose();
          }
        }

        sceneFog.color.setRGB(...envState.fogColor);
        const effectiveFogDensity = envState.fogEnabled
          ? envState.fogDensity * Math.max(0.35, 1.15 - envState.fogHeightFalloff * 0.45)
          : 0;
        sceneFog.density = effectiveFogDensity;
        threeScene.fog = envState.fogEnabled ? sceneFog : null;
        (threeScene.background as THREE.Color).setRGB(...envState.skyHorizonColor);

        const isCoreProject = envSettings.renderMode === '3DCore';
        const lightingMode = isCoreProject
          ? 'Standard'
          : pp.lightingMode ?? (pp.hdrEnabled ? 'AdvancedHDR' : 'Standard');
        const isAdvancedHdr = !isCoreProject && lightingMode === 'AdvancedHDR' && pp.hdrEnabled;

        if (isAdvancedHdr && pp.autoExposure) {
          const skyLum =
            envState.skyHorizonColor[0] * 0.2126 +
            envState.skyHorizonColor[1] * 0.7152 +
            envState.skyHorizonColor[2] * 0.0722;
          const sceneKeyLum = Math.max(0.12, skyLum * 0.65 + envState.sunIntensity * 0.48);
          const rawTargetEv = envState.exposure * Math.pow(0.86 / sceneKeyLum, 0.22);
          const compEv = Math.pow(2, (pp.exposureCompensation ?? 0) * 0.45);
          const minEv = pp.minExposure ?? 0.6;
          const maxEv = pp.maxExposure ?? 1.75;
          const targetEv = Math.max(minEv, Math.min(maxEv, rawTargetEv * compEv));
          const speed = pp.adaptationSpeed ?? 2.2;
          adaptiveExposureEv += (targetEv - adaptiveExposureEv) * Math.min(1, 0.04 * speed);
        } else {
          adaptiveExposureEv = envState.exposure;
        }

        let targetScale = Math.max(0.5, Math.min(1.0, pp.renderScale ?? 1.0));
        if (!isSoftwareGl && pp.dynamicResolutionEnabled) {
          const minDyn = Math.max(0.5, Math.min(0.95, pp.dynamicResolutionMin ?? 0.65));
          const budgetMs = Math.max(8, Math.min(33.3, pp.targetFrameMs ?? 16.67));
          const nowDynMs = performance.now();
          if (nowDynMs - lastDynResAdjustMs > 350) {
            const errMs = dynResFrameEmaMs - budgetMs;
            if (errMs > 1.8) {
              currentRenderScale = Math.max(minDyn, Number((currentRenderScale - 0.05).toFixed(2)));
              lastDynResAdjustMs = nowDynMs;
              const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
              pipeline.setPixelRatio(Math.max(0.5, baseDpr * currentRenderScale));
            } else if (errMs < -2.4 && currentRenderScale < 1.0) {
              currentRenderScale = Math.min(1.0, Number((currentRenderScale + 0.05).toFixed(2)));
              lastDynResAdjustMs = nowDynMs;
              const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
              pipeline.setPixelRatio(Math.max(0.5, baseDpr * currentRenderScale));
            }
          }
        } else if (Math.abs(targetScale - currentRenderScale) > 0.02) {
          currentRenderScale = targetScale;
          const baseDpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
          pipeline.setPixelRatio(Math.max(0.5, baseDpr * currentRenderScale));
        }

        pipeline.applyToneMapping(
          isAdvancedHdr,
          pp.toneMappingMode,
          isAdvancedHdr ? adaptiveExposureEv : envState.exposure,
        );

        const dirEntity = doc.entities.find(
          (e) => e.active && e.directionalLight && e.directionalLight.enabled,
        );
        const useDynamicSun =
          envSettings.mode === 'DynamicDayNight' || envSettings.mode === 'NightClear';
        const shadowsGloballyEnabled =
          !isSoftwareGl && envSettings.shadows.enabled && envSettings.shadows.preset !== 'Off';

        let totalSunIntensity = envState.sunIntensity;
        let dirBias = envSettings.shadows.bias;
        let dirSoftness = envSettings.shadows.softnessPCSS;
        let allowDirShadows = shadowsGloballyEnabled;

        if (dirEntity && dirEntity.directionalLight) {
          const dl = dirEntity.directionalLight;
          const resolvedColor = resolveLightColor(dl.color, dl.useKelvin, dl.kelvin);
          dirBias = dl.shadowBias ?? envSettings.shadows.bias;
          dirSoftness = dl.shadowSoftness ?? envSettings.shadows.softnessPCSS;
          allowDirShadows = shadowsGloballyEnabled && dl.castShadows;

          envNearSun.visible = true;
          if (useDynamicSun) {
            _sunDir.set(...envState.sunDirection).normalize();
            envNearSun.color.setRGB(
              envState.sunColor[0] * resolvedColor[0],
              envState.sunColor[1] * resolvedColor[1],
              envState.sunColor[2] * resolvedColor[2],
            );
            totalSunIntensity = envState.sunIntensity * (dl.intensity / 1.85);
          } else {
            const dirNode = nodeMgr.nodeMap.get(dirEntity.id);
            if (dirNode) {
              dirNode.group.updateWorldMatrix(true, false);
              _sunDir
                .set(0, 0, 1)
                .applyQuaternion(dirNode.group.getWorldQuaternion(_dirWorldQuat))
                .normalize();
            } else {
              _sunDir.set(0.4, 0.8, 0.4).normalize();
            }
            envNearSun.color.setRGB(resolvedColor[0], resolvedColor[1], resolvedColor[2], THREE.SRGBColorSpace);
            totalSunIntensity = dl.intensity;
          }
        } else {
          const visible = envSettings.mode === 'DynamicDayNight';
          envNearSun.visible = visible;
          allowDirShadows = shadowsGloballyEnabled && visible;
          _sunDir.set(...envState.sunDirection).normalize();
          envNearSun.color.setRGB(...envState.sunColor);
        }

        if (envSettings.weather === 'Storm' && envSettings.weatherIntensity > 0.3) {
          const flashPhase = Math.sin(clockTime * 3.7) * Math.sin(clockTime * 17.3);
          if (flashPhase > 0.93) {
            totalSunIntensity += 1.6 * envSettings.weatherIntensity;
          }
        }

        const crispMode = envSettings.shadows.crispMode !== false;
        const desiredShadowType =
          crispMode && dirSoftness < 0.38 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
        if (!isSoftwareGl && renderer.shadowMap && desiredShadowType !== lastShadowMapType) {
          lastShadowMapType = desiredShadowType;
          renderer.shadowMap.type = desiredShadowType;
          if (envNearSun.shadow.map) {
            envNearSun.shadow.map.dispose();
            envNearSun.shadow.map = null;
          }
          if (envFarSun.shadow.map) {
            envFarSun.shadow.map.dispose();
            envFarSun.shadow.map = null;
          }
          renderer.shadowMap.needsUpdate = true;
        }

        const farCascadeActive = envNearSun.visible && envSettings.shadows.cascadeCount > 1;
        envFarSun.visible = farCascadeActive;
        envNearSun.castShadow = allowDirShadows;
        envFarSun.castShadow = allowDirShadows && farCascadeActive;

        if (farCascadeActive && allowDirShadows) {
          envNearSun.intensity = totalSunIntensity * 0.78;
          envFarSun.intensity = totalSunIntensity * 0.22;
        } else {
          envNearSun.intensity = totalSunIntensity;
          envFarSun.intensity = 0;
        }
        envFarSun.color.copy(envNearSun.color);

        const nearCamDist = activeCam.position.distanceTo(_focusPos);
        const targetShadowRes = scaleShadowResolutionByDistance(
          envSettings.shadows.resolution,
          nearCamDist,
          envSettings.shadows.maxDistance,
          envSettings.shadows.dynamicResolutionScale,
        );
        if (!isSoftwareGl && targetShadowRes !== lastShadowRes) {
          lastShadowRes = targetShadowRes;
          envNearSun.shadow.mapSize.set(targetShadowRes, targetShadowRes);
          if (envNearSun.shadow.map) {
            envNearSun.shadow.map.dispose();
            envNearSun.shadow.map = null;
          }
          const farRes = Math.max(512, Math.min(2048, Math.round(targetShadowRes * 0.5)));
          envFarSun.shadow.mapSize.set(farRes, farRes);
          if (envFarSun.shadow.map) {
            envFarSun.shadow.map.dispose();
            envFarSun.shadow.map = null;
          }
        }

        envNearSun.shadow.bias = crispMode
          ? -Math.min(0.00028, Math.max(0.00008, dirBias))
          : -Math.max(0.00014, dirBias);
        envNearSun.shadow.normalBias = crispMode
          ? Math.max(0.008, Math.min(0.024, envSettings.shadows.normalBias))
          : Math.max(0.015, envSettings.shadows.normalBias);
        envNearSun.shadow.radius = crispMode ? 0.45 + dirSoftness * 1.15 : 1.1 + dirSoftness * 2.6;

        envFarSun.shadow.bias = -Math.max(0.00028, dirBias * 1.6);
        envFarSun.shadow.normalBias = Math.max(0.02, envSettings.shadows.normalBias * 1.75);
        envFarSun.shadow.radius = crispMode ? 0.8 + dirSoftness * 1.4 : 1.5 + dirSoftness * 2.8;

        const splits = computeCascadeSplits(envSettings.shadows);
        const splitNearRadius = splits[0] ?? 18;
        const nearExtent = crispMode
          ? Math.max(12, Math.min(34, Math.max(nearCamDist * 1.15, splitNearRadius * 0.85)))
          : Math.max(18, Math.min(54, Math.max(nearCamDist * 1.45, splitNearRadius)));
        const effectiveFade = Math.min(envSettings.shadows.maxDistance, envSettings.shadows.fadeDistance);
        const farExtent = Math.max(
          nearExtent * 1.65,
          Math.min(effectiveFade * 0.85, envSettings.shadows.maxDistance * 0.72),
        );
        envNearSun.shadow.camera.left = -nearExtent;
        envNearSun.shadow.camera.right = nearExtent;
        envNearSun.shadow.camera.top = nearExtent;
        envNearSun.shadow.camera.bottom = -nearExtent;
        envNearSun.shadow.camera.near = 0.5;
        envNearSun.shadow.camera.far = 280;
        envNearSun.shadow.camera.updateProjectionMatrix();

        envFarSun.shadow.camera.left = -farExtent;
        envFarSun.shadow.camera.right = farExtent;
        envFarSun.shadow.camera.top = farExtent;
        envFarSun.shadow.camera.bottom = -farExtent;
        envFarSun.shadow.camera.near = 0.5;
        envFarSun.shadow.camera.far = 280;
        envFarSun.shadow.camera.updateProjectionMatrix();

        snapLightTarget(envNearSun, _focusPos, nearExtent, lastShadowRes, 110);
        snapLightTarget(envFarSun, _farFocusPos, farExtent, FAR_SHADOW_RES, 130);

        const syncClusteredLighting = (targetCam: THREE.Camera) => {
          targetCam.getWorldDirection(_forward);
          _right.crossVectors(_forward, _up).normalize();
          _camUp.crossVectors(_right, _forward).normalize();
          const budget = getActiveLightBudget(envSettings.qualityPreset);
          const camFov = (targetCam as THREE.PerspectiveCamera).isPerspectiveCamera
            ? (targetCam as THREE.PerspectiveCamera).fov
            : 55;
          const culledResult = gpuClusteredCuller.dispatchCulling(
            pipeline.webgpuRenderer,
            doc.entities,
            {
              position: [targetCam.position.x, targetCam.position.y, targetCam.position.z],
              forward: [_forward.x, _forward.y, _forward.z],
              right: [_right.x, _right.y, _right.z],
              up: [_camUp.x, _camUp.y, _camUp.z],
              fovDeg: camFov,
              aspect: editorCamera.aspect,
              nearClip: (targetCam as THREE.PerspectiveCamera).near ?? 0.1,
              farClip: (targetCam as THREE.PerspectiveCamera).far ?? 500,
            },
            budget,
            envSettings.shadows,
          );
          dynamicLightPool.syncFromCulled(culledResult.activeLights);
          if (!shadowsGloballyEnabled) {
            for (const child of dynamicLightPool.group.children) {
              if ((child as THREE.Light).isLight) child.castShadow = false;
            }
          }
          lastCulledLightMetrics = {
            activeLights: culledResult.activeLights.length,
            totalLights: culledResult.totalLights,
            activeClusterCount: culledResult.activeClusterCount,
          };
          return culledResult;
        };

        const syncShadowPassCache = () => {
          if (!isSoftwareGl) {
            const cullEnabled = envSettings.shadows.frustumCulling;
            const maxCullDist = Math.max(12, effectiveFade * 1.15);
            for (const node of nodeMgr.nodeMap.values()) {
              if (!node.mesh) continue;
              const distToFocus = node.group.position.distanceTo(_focusPos);
              const withinShadowRange = !cullEnabled || distToFocus <= maxCullDist;
              node.mesh.traverse((child) => {
                if ((child as THREE.Mesh).isMesh && child.userData.wantsCastShadow !== undefined) {
                  child.castShadow = Boolean(child.userData.wantsCastShadow) && withinShadowRange;
                }
              });
            }
          }
          let status: 'CACHED' | 'LIVE' | 'OFF' = shadowsGloballyEnabled ? 'LIVE' : 'OFF';
          if (shadowsGloballyEnabled && renderer.shadowMap) {
            if (envSettings.shadows.staticCacheEnabled) {
              const shadowRigKey = `${Math.round(_focusPos.x * 2)}:${Math.round(_focusPos.y * 2)}:${Math.round(_focusPos.z * 2)}:${Math.round(nearExtent)}:${targetShadowRes}:${envSettings.shadows.cascadeCount}`;
              const decision = shadowCache.shouldUpdateShadows(
                doc,
                envSettings.shadows,
                propsRef.current.playState !== 'edit',
                shadowRigKey,
              );
              renderer.shadowMap.autoUpdate = false;
              renderer.shadowMap.needsUpdate = decision.update;
              status = decision.cacheHit ? 'CACHED' : 'LIVE';
            } else {
              renderer.shadowMap.autoUpdate = true;
              status = 'LIVE';
            }
          }
          lastShadowCacheStatus = status;
        };

        syncShadowPassCache();
        const culledResult = syncClusteredLighting(activeCam);
        const shadowCacheStatus = lastShadowCacheStatus;

        const hideOverlays =
          propsRef.current.playState !== 'edit' || propsRef.current.viewMode === 'game';
        lightOverlayMgr.sync(doc.entities, propsRef.current.overlayFlags, hideOverlays);
        collaboratorOverlayMgr.sync(
          propsRef.current.remotePeers,
          propsRef.current.localClientId,
          doc.entities,
          hideOverlays,
        );
        navMeshVis.sync(doc.navMesh, Boolean(propsRef.current.overlayFlags.showNavMesh) && !hideOverlays);
        volumeOverlayMgr.sync(
          doc.entities,
          volEval.activeVolumeIds,
          Boolean(propsRef.current.overlayFlags.showVolumes) && !hideOverlays,
        );
        voxelGiOverlayMgr.sync(
          cachedVoxelGiCells,
          cachedVoxelGiGrid?.voxelSize ?? 1.5,
          Boolean(propsRef.current.overlayFlags.showVoxelGi) && !hideOverlays,
        );
        const physDbg = physicsWorld.getDebugTelemetry(doc);
        const sleepingSet = new Set<string>();
        for (const v of physDbg.velocities) {
          if (v.sleeping) sleepingSet.add(v.entityId);
        }
        colliderOverlayMgr.sync(
          doc.entities,
          Boolean(propsRef.current.overlayFlags?.showWireframeColliders) && !hideOverlays,
          sleepingSet,
        );
        contactNormalsOverlayMgr.sync(
          physDbg.contacts,
          Boolean(propsRef.current.overlayFlags?.showContactNormals) && !hideOverlays,
        );
        velocityOverlayMgr.sync(
          physDbg.velocities,
          Boolean(propsRef.current.overlayFlags?.showPhysicsVelocities) && !hideOverlays,
        );
        navMeshOverlayMgr.sync(
          doc.navMesh,
          Boolean(propsRef.current.overlayFlags?.showNavMesh) && !hideOverlays,
        );
        aiSightConeOverlayMgr.sync(
          doc.entities,
          Boolean(propsRef.current.overlayFlags?.showAiSightCones) && !hideOverlays,
        );
        jointOverlayMgr.sync(
          doc.entities,
          Boolean(propsRef.current.overlayFlags?.showWireframeColliders) && !hideOverlays,
          !hideOverlays ? propsRef.current.selectedId : null,
        );
        const selAnimEnt = propsRef.current.selectedId
          ? doc.entities.find((e) => e.id === propsRef.current.selectedId)
          : doc.entities.find((e) => e.animator?.enabled && (e.animator.keyframes?.length ?? 0) >= 2);
        onionSkinOverlayMgr.sync(
          selAnimEnt,
          propsRef.current.timelinePreviewTime ?? 0,
          Boolean(propsRef.current.showOnionSkin) &&
            propsRef.current.playState === 'edit' &&
            !hideOverlays,
        );
        motionPathMgr.sync(
          selAnimEnt,
          Boolean(showMotionPathRef.current) &&
            propsRef.current.playState === 'edit' &&
            !hideOverlays,
          propsRef.current.timelineFps ?? 30,
        );

        const dbgRay = propsRef.current.debugRay;
        let shapeCastInfo: DebugShapeCastRenderInfo | null = null;
        if (dbgRay && !hideOverlays) {
          const len = Math.hypot(dbgRay.dir[0], dbgRay.dir[1], dbgRay.dir[2]) || 1;
          const dx = dbgRay.dir[0] / len;
          const dy = dbgRay.dir[1] / len;
          const dz = dbgRay.dir[2] / len;
          const endPt: [number, number, number] = dbgRay.hitPoint
            ? dbgRay.hitPoint
            : [
                dbgRay.origin[0] + dx * dbgRay.maxDist,
                dbgRay.origin[1] + dy * dbgRay.maxDist,
                dbgRay.origin[2] + dz * dbgRay.maxDist,
              ];
          shapeCastInfo = {
            shape: dbgRay.shape ?? 'Ray',
            origin: dbgRay.origin,
            end: endPt,
            hit: Boolean(dbgRay.hitPoint),
            radius: dbgRay.radius,
            halfExtents: dbgRay.halfExtents,
            capsuleHeight: dbgRay.capsuleHeight,
          };
        }
        const hbOverlaps: HitboxOverlapEvent[] = evaluateHitboxHurtboxOverlaps(doc.entities);
        hitboxOverlayMgr.sync(
          doc.entities,
          hbOverlaps,
          shapeCastInfo,
          Boolean(propsRef.current.overlayFlags.showHitboxes) && !hideOverlays,
        );
        const netEng = propsRef.current.netEngine ?? fallbackNetEngine;
        netGhostOverlayMgr.sync(
          netEng.getLatestSnapshots(),
          doc.entities,
          Boolean(propsRef.current.overlayFlags.showNetGhosts) && propsRef.current.viewMode !== 'game',
        );

        nodeMgr.contactShadowMat.opacity =
          shadowsGloballyEnabled && envSettings.shadows.contactShadows
            ? Math.min(0.65, 0.28 + envSettings.shadows.contactShadowLength * 0.4) * envState.shadowStrength
            : 0;
        nodeMgr.contactShadowRoot.visible = shadowsGloballyEnabled && envSettings.shadows.contactShadows;

        const playerEntForBend = doc.entities.find((e) => e.active && e.tag === 'Player');
        const bendPos: [number, number, number] = playerEntForBend
          ? playerEntForBend.transform.position
          : [activeCam.position.x, activeCam.position.y, activeCam.position.z];
        for (const node of nodeMgr.nodeMap.values()) {
          if (node.waterMat) {
            node.mesh!.visible = envSettings.water.enabled;
            syncWaterUniforms(
              node.waterMat,
              envSettings,
              envState,
              clockTime,
              !isSoftwareGl ? planarWaterRefl : null,
            );
          }
          if (node.foliageRenderer) {
            node.foliageRenderer.updateWind(clockTime, envState.windVector, bendPos);
          }
        }

        const currentDebug = propsRef.current.debugMode ?? 'Lit';
        const aaMode = pp.antiAliasing ?? 'FXAA';
        const { ssaoActive } = pipeline.syncPostProcess({
          activeCam,
          isAdvancedHdr,
          pp,
          envState,
          debugMode: currentDebug,
          adaptiveExposureEv,
          sampledVoxelGi,
          sunColor: envNearSun.color,
          sunDir: _sunDir,
          camForward: _forward,
          clockTime,
        });

        const probeCount = doc.entities.filter((e) => e.active && e.lightProbe?.enabled).length;
        return {
          envState,
          lightingMode,
          isAdvancedHdr,
          effectiveEv: adaptiveExposureEv,
          shadowResolution: lastShadowRes,
          shadowCascades: envSettings.shadows.cascadeCount,
          cascadeSplits: envState.cascadeSplits,
          ssaoActive,
          ssrActive: isAdvancedHdr && pp.ssrEnabled,
          bloomActive: isAdvancedHdr && pp.bloomEnabled,
          giStrength: pp.giStrength,
          probeCount,
          renderScale: currentRenderScale,
          sharpness: pp.sharpness ?? 0.22,
          antiAliasing: aaMode,
          debugMode: currentDebug,
          activeLights: culledResult.activeLights.length,
          totalLights: culledResult.totalLights,
          activeClusters: culledResult.activeClusterCount,
          shadowCacheStatus,
        };
      };

      const syncFullGraphAndSelection = (doc: SceneDocument) => {
        const isRuntime = propsRef.current.playState !== 'edit';
        const hideEditorGizmos = isRuntime || propsRef.current.viewMode === 'game';
        gridGroup.visible = !hideEditorGizmos && propsRef.current.showGrid;
        nodeMgr.syncSceneGraph(doc, hideEditorGizmos);

        const selId = !hideEditorGizmos ? propsRef.current.selectedId : null;
        const selSet = new Set(
          !hideEditorGizmos
            ? propsRef.current.selectedIds && propsRef.current.selectedIds.length > 0
              ? propsRef.current.selectedIds
              : selId
              ? [selId]
              : []
            : [],
        );
        nodeMgr.syncSelectionBoxes(selId, selSet);
        gizmoCtrl.syncSelection(selId, selId ? nodeMgr.nodeMap.get(selId)?.group : undefined);
        const selEnt = selId ? doc.entities.find((e) => e.id === selId) : undefined;
        if (selEnt?.uiCanvas?.enabled && selEnt.uiCanvas.renderMode === 'WorldSpace' && !hideEditorGizmos) {
          const ws = selEnt.uiCanvas.worldSize ?? [4, 2.25];
          const wScale = Math.max(0.2, selEnt.uiCanvas.worldScale ?? 1);
          worldCanvasGizmo.position.set(
            selEnt.transform.position[0],
            selEnt.transform.position[1],
            selEnt.transform.position[2],
          );
          worldCanvasGizmo.rotation.set(
            selEnt.transform.rotation[0] * DEG_TO_RAD,
            selEnt.transform.rotation[1] * DEG_TO_RAD,
            selEnt.transform.rotation[2] * DEG_TO_RAD,
          );
          worldCanvasGizmo.scale.set(ws[0] * wScale, ws[1] * wScale, 1);
          worldCanvasGizmo.visible = true;
        } else {
          worldCanvasGizmo.visible = false;
        }
        debugRayLine.visible = false;
        debugRayHitMesh.visible = false;
      };

      // Subscribe to EngineEventBus Dirty Flags for fine-grained reactive ECS sync
      const unsubDirty = sharedEngineCore.eventBus.onDirty((payload) => {
        if (disposed || propsRef.current.playState !== 'edit') return;
        if (payload.flags.includes('SceneReset') || payload.entityId === '*') {
          forceFullSyncRef.current = true;
          return;
        }
        let set = dirtyQueueRef.current.get(payload.entityId);
        if (!set) {
          set = new Set();
          dirtyQueueRef.current.set(payload.entityId, set);
        }
        for (const f of payload.flags) set.add(f);
      });

      const afterDraw = (cb: () => void) => {
        const gl = pipeline.webglRenderer?.getContext() as WebGL2RenderingContext | undefined;
        if (!gl || typeof gl.fenceSync !== 'function') {
          timeoutId = window.setTimeout(cb, 32);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            timeoutId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            timeoutId = window.setTimeout(cb, 80);
          }
        };
        timeoutId = window.setTimeout(poll, 5);
      };

      const restoreDebugMaterialOverrides = () => {
        shadingDiagMgr.restore(threeScene, skyDome);
        threeScene.overrideMaterial = null;
        if (savedMaterialMap.size > 0) {
          for (const [mesh, origMat] of savedMaterialMap.entries()) {
            mesh.material = origMat;
          }
          savedMaterialMap.clear();
        }
        while (tempDebugMats.length > 0) tempDebugMats.pop()?.dispose();
        skyDome.visible = true;
      };

      const applyDebugViewOverrides = (doc: SceneDocument, mode: ViewportDebugMode) => {
        restoreDebugMaterialOverrides();
        if (propsRef.current.overlayFlags?.showOverdrawHeatmap || mode === 'OverdrawHeatmap') {
          skyDome.visible = false;
          threeScene.overrideMaterial = debugOverdrawHeatmapMat;
          return;
        }
        if (mode === 'Lit' || mode === 'HDR' || mode === 'PassPostOnly') {
          if (shadingDiagRef.current !== 'Default') {
            shadingDiagMgr.apply(threeScene, skyDome, shadingDiagRef.current, nodeMgr.nodeMap);
          }
          return;
        }
        if (mode === 'Normal') {
          skyDome.visible = false;
          threeScene.overrideMaterial = debugNormalMat;
          return;
        }
        if (mode === 'Depth') {
          skyDome.visible = false;
          threeScene.overrideMaterial = debugDepthMat;
          return;
        }
        if (mode === 'ShadowCascades') {
          skyDome.visible = false;
          debugShadowCascadesMat.uniforms.uCamPos.value.copy(getActiveCamera().position);
          threeScene.overrideMaterial = debugShadowCascadesMat;
          return;
        }
        if (mode === 'Lighting') {
          threeScene.overrideMaterial = debugLightingMat;
          return;
        }
        if (mode === 'Shadow' || mode === 'PassShadowOnly') {
          threeScene.overrideMaterial = debugShadowMat;
          return;
        }
        if (mode === 'Wireframe') {
          skyDome.visible = false;
          threeScene.overrideMaterial = debugWireframeMat;
          return;
        }
        if (mode === 'MatCap') {
          skyDome.visible = false;
          threeScene.overrideMaterial = debugMatcapMat;
          return;
        }
        if (mode === 'Zebra') {
          skyDome.visible = false;
          threeScene.overrideMaterial = debugZebraMat;
          return;
        }
        for (const ent of doc.entities) {
          const rec = nodeMgr.nodeMap.get(ent.id);
          const mr = ent.meshRenderer;
          if (!rec?.mesh || !mr) continue;
          const col = new THREE.Color(1, 1, 1);
          if (mode === 'Diffuse') col.setRGB(mr.albedoColor[0], mr.albedoColor[1], mr.albedoColor[2]);
          else if (mode === 'Roughness') col.setScalar(mr.roughness);
          else if (mode === 'Metallic') col.setScalar(mr.metallic);
          else if (mode === 'AO') col.setScalar(mr.aoMapPath ? 0.65 : 0.92);
          else if (mode === 'Emission') {
            const eStr = Math.min(1, mr.emissiveStrength * 0.45);
            col.setRGB(mr.emissiveColor[0] * eStr, mr.emissiveColor[1] * eStr, mr.emissiveColor[2] * eStr);
          }
          const dbgMat = new THREE.MeshBasicMaterial({ color: col });
          tempDebugMats.push(dbgMat);
          rec.mesh.traverse((child) => {
            const m = child as THREE.Mesh;
            if (m.isMesh && m.material) {
              savedMaterialMap.set(m, m.material);
              m.material = dbgMat;
            }
          });
        }
      };

      const renderGraph = createStandardRenderGraph({
        onShadowPass: (ctx) => {
          const doc = ctx.data.doc as SceneDocument;
          const envS = clampEnvironmentSettings(doc.environment);
          const maxCullDist = Math.max(12, Math.min(envS.shadows.maxDistance, envS.shadows.fadeDistance) * 1.15);
          if (!isSoftwareGl && ctx.shadowsEnabled && envS.shadows.frustumCulling) {
            for (const node of nodeMgr.nodeMap.values()) {
              if (!node.mesh) continue;
              const within = node.group.position.distanceTo(_focusPos) <= maxCullDist;
              node.mesh.traverse((child) => {
                if ((child as THREE.Mesh).isMesh && child.userData.wantsCastShadow !== undefined) {
                  child.castShadow = Boolean(child.userData.wantsCastShadow) && within;
                }
              });
            }
          }
          ctx.data.shadowCacheStatus = lastShadowCacheStatus;
        },
        onForwardPlusPass: (ctx) => {
          const doc = ctx.data.doc as SceneDocument;
          const cam = ctx.data.cam as THREE.Camera;
          const dbg = ctx.data.debugMode as ViewportDebugMode;
          const savedVis = ctx.data.savedVis as Map<THREE.Object3D, boolean>;
          const docEnv = clampEnvironmentSettings(doc.environment);
          const useHwOcclusion =
            !isSoftwareGl && (docEnv.postProcess.gpuOcclusionCulling ?? true) && hwOcclusionMgr.isSupported();
          if (useHwOcclusion) {
            hwOcclusionMgr.pollAvailableResults();
          }
          cam.updateMatrixWorld();
          _vpMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
          const cull = evaluateFrustumAndHiZCulling(
            doc.entities,
            _vpMat.elements,
            [cam.position.x, cam.position.y, cam.position.z],
            hiZBuffer,
          );

          const excluded = new Set<string>();
          if (propsRef.current.selectedId) excluded.add(propsRef.current.selectedId);
          for (const sid of propsRef.current.selectedIds ?? []) excluded.add(sid);
          if (gizmoCtrl.draggingEntityId) excluded.add(gizmoCtrl.draggingEntityId);

          let hwCulledCount = 0;
          const nextOcclCandidates: EntityData[] = [];
          for (const ent of doc.entities) {
            if (!ent.active || !ent.meshRenderer?.enabled) continue;
            const isHeroOrTerrain =
              excluded.has(ent.id) ||
              ent.meshRenderer.meshType === 'Terrain' ||
              ent.meshRenderer.meshType === 'WaterPlane' ||
              ent.tag === 'Player';
            if (useHwOcclusion && !isHeroOrTerrain && cull.visibleIds.has(ent.id)) {
              if (hwOcclusionMgr.isKnownOccluded(ent.id)) {
                cull.visibleIds.delete(ent.id);
                hwCulledCount++;
              } else {
                nextOcclCandidates.push(ent);
              }
            }
            if (!cull.visibleIds.has(ent.id)) excluded.add(ent.id);
          }
          hwOcclusionCandidates = nextOcclCandidates;
          pipeline.setOcclusionQueryHook(
            useHwOcclusion && nextOcclCandidates.length > 0
              ? () => hwOcclusionMgr.issueBoundingBoxQueries(hwOcclusionCandidates, _vpMat, 16)
              : null,
          );

          lastCullingStats = {
            frustumCulledCount: cull.stats.frustumCulledCount,
            occlusionCulledCount: cull.stats.occlusionCulledCount + hwCulledCount,
          };

          const allowInstancing =
            (dbg === 'Lit' || dbg === 'HDR') && !isSoftwareGl && pipeline.backend === 'WebGL2';
          autoInstancing.group.visible = allowInstancing;
          const instResult = allowInstancing
            ? autoInstancing.sync(
                doc.entities,
                excluded,
                (mt) => nodeMgr.getBasePrimitiveGeo(mt),
                (entityId) => nodeMgr.nodeMap.get(entityId)?.primaryMat ?? null,
                isSoftwareGl,
              )
            : { batchCount: 0, instancedEntityCount: 0, savedDrawCalls: 0, batchedIds: new Set<string>() };
          lastInstancingStats = {
            batchCount: instResult.batchCount,
            savedDrawCalls: instResult.savedDrawCalls,
          };

          const nextBreakdown: typeof lastDrawCallBreakdown = [];
          for (const ent of doc.entities) {
            const rec = nodeMgr.nodeMap.get(ent.id);
            if (!rec?.mesh || !ent.meshRenderer?.enabled) continue;
            const hiddenByBatch = allowInstancing && instResult.batchedIds.has(ent.id);
            const hiddenByCull = !cull.visibleIds.has(ent.id) && !excluded.has(ent.id);
            let entTris = 0;
            rec.mesh.traverse((ch) => {
              const m = ch as THREE.Mesh;
              if (m.isMesh && m.geometry) {
                const idx = m.geometry.getIndex();
                const pos = m.geometry.getAttribute('position');
                entTris += idx ? Math.round(idx.count / 3) : pos ? Math.round(pos.count / 3) : 0;
              }
            });
            if (nextBreakdown.length < 36) {
              nextBreakdown.push({
                entityId: ent.id,
                entityName: ent.name,
                triangles: entTris,
                materialLabel:
                  ent.meshRenderer.shaderGraphAssetPath
                    ? 'ShaderGraph'
                    : ent.meshRenderer.materialPresetId || ent.meshRenderer.meshType,
                instanced: hiddenByBatch,
                culled: hiddenByCull,
                castShadow: Boolean(ent.meshRenderer.castShadows),
              });
            }
            if (hiddenByBatch || hiddenByCull) {
              savedVis.set(rec.mesh, rec.mesh.visible);
              rec.mesh.visible = false;
            }
          }
          lastDrawCallBreakdown = nextBreakdown;
        },
        onClusteredLightPass: (ctx) => {
          const doc = ctx.data.doc as SceneDocument;
          const cam = ctx.data.cam as THREE.Camera;
          const envS = clampEnvironmentSettings(doc.environment);
          cam.getWorldDirection(_forward);
          _right.crossVectors(_forward, _up).normalize();
          _camUp.crossVectors(_right, _forward).normalize();
          const res = gpuClusteredCuller.dispatchCulling(
            pipeline.webgpuRenderer,
            doc.entities,
            {
              position: [cam.position.x, cam.position.y, cam.position.z],
              forward: [_forward.x, _forward.y, _forward.z],
              right: [_right.x, _right.y, _right.z],
              up: [_camUp.x, _camUp.y, _camUp.z],
              fovDeg: (cam as THREE.PerspectiveCamera).isPerspectiveCamera
                ? (cam as THREE.PerspectiveCamera).fov
                : 55,
              aspect: editorCamera.aspect,
              nearClip: (cam as THREE.PerspectiveCamera).near ?? 0.1,
              farClip: (cam as THREE.PerspectiveCamera).far ?? 500,
            },
            getActiveLightBudget(envS.qualityPreset),
            envS.shadows,
          );
          dynamicLightPool.syncFromCulled(res.activeLights);
          ctx.data.clusterCount = res.activeClusterCount;
          void lastCulledLightMetrics;
        },
        onSsaoSsrPass: (ctx) => {
          const doc = ctx.data.doc as SceneDocument;
          const cam = ctx.data.cam as THREE.Camera;
          const envS = clampEnvironmentSettings(doc.environment);
          if (!isSoftwareGl && pipeline.webglRenderer && envS.water.enabled && envS.postProcess.ssrEnabled) {
            const waterMeshes: THREE.Object3D[] = [];
            let waterY = 0;
            for (const ent of doc.entities) {
              if (!ent.active || ent.meshRenderer?.meshType !== 'WaterPlane') continue;
              const rec = nodeMgr.nodeMap.get(ent.id);
              if (rec?.mesh && rec.waterMat) {
                waterMeshes.push(rec.mesh);
                waterY = ent.transform.position[1];
              }
            }
            if (waterMeshes.length > 0) {
              planarWaterRefl.render(pipeline.webglRenderer, threeScene, cam, waterY, waterMeshes);
            }
          }
        },
        onVolumetricFogPass: (ctx) => {
          const doc = ctx.data.doc as SceneDocument;
          const envS = clampEnvironmentSettings(doc.environment);
          skyUniforms.uVolumetricFogStrength.value = ctx.volumetricFogEnabled
            ? envS.volumetricFogStrength
            : 0;
        },
        onBloomToneMapPass: (ctx) => {
          const cam = ctx.data.cam as THREE.Camera;
          const dbg = ctx.data.debugMode as ViewportDebugMode;
          if (
            propsRef.current.quadSplitView &&
            propsRef.current.playState === 'edit' &&
            propsRef.current.viewMode === 'scene'
          ) {
            pipeline.renderQuadSplit(
              cam,
              { top: quadOrthoTop, front: quadOrthoFront, right: quadOrthoRight },
              orbit.target,
              cam.position.distanceTo(orbit.target),
            );
          } else {
            pipeline.renderFrame(cam, dbg);
          }
        },
        onOutlineGizmoPass: () => {
          const selId = propsRef.current.selectedId;
          if (selId && propsRef.current.playState === 'edit' && propsRef.current.viewMode === 'scene') {
            nodeMgr.nodeMap.get(selId)?.selectionBox?.update();
          }
        },
      });

      const renderNow = () => {
        if (disposed) return;
        const tStart = performance.now();
        const cam = getActiveCamera();
        const activeDoc =
          propsRef.current.playState !== 'edit' && runtimeSceneCopy
            ? runtimeSceneCopy
            : propsRef.current.sceneDoc;
        const clockTime = propsRef.current.playState !== 'edit' ? playElapsed : editElapsed;
        skyDome.position.copy(cam.position);
        const stats = applyEnvironmentAndSun(activeDoc, cam, clockTime);
        const nowPerfMs = performance.now();
        surfaceDecalProjector.step(nowPerfMs);
        if (!isSoftwareGl && pipeline.webglRenderer) {
          const localEnvTex = reflectionProbeRig.updateProbes({
            renderer: pipeline.webglRenderer,
            threeScene,
            doc: activeDoc,
            nowMs: nowPerfMs,
            isSoftwareGl,
          });
          if (localEnvTex && activeDoc.entities.some((e) => e.active && e.reflectionProbe?.enabled && e.reflectionProbe.mode === 'LocalCubemap')) {
            threeScene.environment = localEnvTex;
          }
          secondaryCameraRig.updateAndRender({
            renderer: pipeline.webglRenderer,
            threeScene,
            doc: activeDoc,
            getEntityGroup: (id) => nodeMgr.nodeMap.get(id)?.group,
            getEntityPrimaryMat: (id) => nodeMgr.nodeMap.get(id)?.primaryMat,
            isSoftwareGl,
          });
        }

        const gpuEmitter = activeDoc.entities.find(
          (e) => e.active && e.particleEmitter?.enabled && e.particleEmitter.playing !== false,
        );
        if (gpuEmitter && pipeline.webgpuRenderer) {
          gpuParticles.points.visible = true;
          gpuParticles.stepGpu(
            pipeline.webgpuRenderer,
            gpuEmitter.transform.position,
            0.016,
            (gpuEmitter.particleEmitter?.gravityScale ?? 0.25) * -9.81,
            0.65,
          );
        } else {
          gpuParticles.points.visible = false;
        }

        if (propsRef.current.playState === 'play' && playerPhysState.flashlightOn) {
          cam.getWorldPosition(_focusPos);
          cam.getWorldDirection(_forward);
          playerFlashlight.visible = true;
          playerFlashlight.intensity = 6.5;
          playerFlashlight.position.copy(_focusPos);
          playerFlashlightTarget.position.copy(_focusPos).addScaledVector(_forward, 8);
          playerFlashlightTarget.updateMatrixWorld();
        } else {
          playerFlashlight.visible = false;
          playerFlashlight.intensity = 0;
        }

        const envCfg = clampEnvironmentSettings(activeDoc.environment);
        studioExtrasMgr.sync(activeDoc.entities, {
          dt: 0.016,
          isPlaying: propsRef.current.playState === 'play',
          showVolumes: Boolean(propsRef.current.overlayFlags.showVolumes && propsRef.current.playState === 'edit'),
          showClearanceGauge: Boolean(propsRef.current.clearanceGaugeVisible && propsRef.current.playState === 'edit'),
          cloudCoverage: envCfg.cloudCoverage,
          cloudSpeed: envCfg.cloudSpeed,
          elapsedTime: clockTime,
          windVec: envCfg.windDirection,
        });
        // Apply Quick Isolate, 32-Layer Visibility Mask & 3D Cursor in Edit Mode
        if (propsRef.current.playState === 'edit') {
          const isoId = propsRef.current.isolatedEntityId;
          const isoList = propsRef.current.isolatedIds;
          const isoSet = isoList && isoList.length > 0 ? new Set(isoList) : null;
          const layerMask = propsRef.current.layerVisibilityMask ?? -1;
          for (const ent of activeDoc.entities) {
            const node = nodeMgr.nodeMap.get(ent.id);
            if (!node) continue;
            const layerBit = 1 << ((ent.layerIndex ?? 0) & 31);
            const layerVisible = (layerMask & layerBit) !== 0;
            const isoVisible = isoSet ? isoSet.has(ent.id) : !isoId || ent.id === isoId;
            node.group.visible = ent.active && layerVisible && isoVisible;
          }
          const showCursor = propsRef.current.pivotMode === 'Cursor3D';
          cursor3DGroup.visible = showCursor;
          if (showCursor) {
            const c = propsRef.current.cursor3D ?? [0, 0, 0];
            cursor3DGroup.position.set(c[0], c[1], c[2]);
          }
        } else {
          cursor3DGroup.visible = false;
        }
        _savedVisMap.clear();
        const savedVis = _savedVisMap;
        applyDebugViewOverrides(activeDoc, stats.debugMode);
        gpuTimerProfiler.beginFrame();
        try {
          const graphSummary = renderGraph.execute({
            frameIndex: ++renderFrameIndex,
            width: Math.max(1, pipeline.domElement.width),
            height: Math.max(1, pipeline.domElement.height),
            isSoftwareGl,
            hdrEnabled: stats.isAdvancedHdr,
            shadowsEnabled: !isSoftwareGl && envCfg.shadows.enabled && envCfg.shadows.preset !== 'Off',
            ssaoEnabled: stats.ssaoActive,
            ssrEnabled: stats.ssrActive,
            volumetricFogEnabled: stats.envState.volumetricFogStrength > 0.01,
            bloomEnabled: stats.bloomActive,
            outlineEnabled: Boolean(propsRef.current.selectedId),
            data: { doc: activeDoc, cam, debugMode: stats.debugMode, savedVis },
          });
          lastRenderPassCount = graphSummary.executedOrder.length;
          lastRenderGraphPasses = graphSummary.passReports.map((pr) => ({
            id: pr.id,
            durationMs: Number(pr.durationMs.toFixed(2)),
            executed: pr.executed,
          }));
          let sMs = 0;
          let dMs = 0;
          let lMs = 0;
          let pMs = 0;
          for (const pr of graphSummary.passReports) {
            if (pr.id === 'ShadowPass') sMs += pr.durationMs;
            else if (pr.id === 'ForwardPlusPass') dMs += pr.durationMs;
            else if (pr.id === 'ClusteredLightPass') lMs += pr.durationMs;
            else if (
              pr.id === 'BloomToneMapPass' ||
              pr.id === 'VolumetricFogPass' ||
              pr.id === 'SsaoSsrPass'
            ) {
              pMs += pr.durationMs;
            }
          }
          lastPassTimings = { shadowPassMs: sMs, depthPassMs: dMs, lightPassMs: lMs, postProcessMs: pMs };
          gpuTimerProfiler.endFrame(Math.max(0.1, sMs), Math.max(0.2, dMs + lMs), Math.max(0.1, pMs));
          gpuTimerProfiler.poll();
        } finally {
          for (const [obj, vis] of savedVis.entries()) obj.visible = vis;
          restoreDebugMaterialOverrides();
        }

        const drawMs = Math.max(0.2, performance.now() - tStart);
        frameTimeSmoothMs = frameTimeSmoothMs * 0.8 + drawMs * 0.2;
        dynResFrameEmaMs = dynResFrameEmaMs * 0.85 + drawMs * 0.15;
        const nowMs = performance.now();
        if (nowMs - lastPerfPublishMs > 300) {
          lastPerfPublishMs = nowMs;
          const estFps = Math.min(240, Math.round(1000 / Math.max(4.2, frameTimeSmoothMs)));
          const triangles = renderer.info?.render?.triangles ?? 0;
          const geometries = renderer.info?.memory?.geometries ?? 0;
          const textures = renderer.info?.memory?.textures ?? 0;
          const particleCount = emitterOverlay.getActiveCount();
          const memSample = memoryLeakTracker.sample(
            renderer,
            Math.max(1, pipeline.domElement.width),
            Math.max(1, pipeline.domElement.height),
            stats.isAdvancedHdr,
          );
          const gpuStats = gpuTimerProfiler.getStats();
          const physDbg = physicsWorld.getDebugTelemetry(activeDoc);

          if (propsRef.current.playState === 'edit') {
            const hasWorldCanvas = activeDoc.entities.some(
              (e) => e.active && e.uiCanvas?.enabled && e.uiCanvas.renderMode === 'WorldSpace',
            );
            if (hasWorldCanvas) {
              cam.updateMatrixWorld();
              _vpMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
              let vpChanged = !lastPublishedVpElements;
              if (!vpChanged && lastPublishedVpElements) {
                for (let i = 0; i < 16; i++) {
                  if (Math.abs(_vpMat.elements[i] - lastPublishedVpElements[i]) > 1e-4) {
                    vpChanged = true;
                    break;
                  }
                }
              }
              if (vpChanged) {
                const nextVp = Array.from(_vpMat.elements);
                lastPublishedVpElements = nextVp;
                setViewProjMatrix(nextVp);
              }
            } else if (lastPublishedVpElements !== null) {
              lastPublishedVpElements = null;
              setViewProjMatrix(null);
            }
          }

          const nextFrameMs = Number(frameTimeSmoothMs.toFixed(1));
          setPerfHud((prev) =>
            prev.fps === estFps &&
            prev.frameMs === nextFrameMs &&
            prev.activeLights === stats.activeLights &&
            prev.totalLights === stats.totalLights &&
            prev.activeClusters === stats.activeClusters &&
            prev.shadowCache === stats.shadowCacheStatus &&
            prev.backendLabel === pipeline.backend
              ? prev
              : {
                  fps: estFps,
                  frameMs: nextFrameMs,
                  activeLights: stats.activeLights,
                  totalLights: stats.totalLights,
                  activeClusters: stats.activeClusters,
                  shadowCache: stats.shadowCacheStatus,
                  backendLabel: pipeline.backend,
                },
          );
          const resourceStats = sharedEngineCore.resources.getStats();
          const resourceMb = Number((resourceStats.totalBytes / (1024 * 1024)).toFixed(2));
          let slowestPass: { id: string; durationMs: number } | null = null;
          for (const pr of lastRenderGraphPasses) {
            if (pr.executed && (!slowestPass || pr.durationMs > slowestPass.durationMs)) {
              slowestPass = pr;
            }
          }
          const bottleneckMsg =
            slowestPass && (estFps < 55 || slowestPass.durationMs > 8.0)
              ? `GPU Bottleneck: ${slowestPass.id} (${slowestPass.durationMs.toFixed(1)}ms)`
              : undefined;
          const budgetWarn =
            (estFps < 55 ? `Low FPS (${estFps})` : undefined) ||
            bottleneckMsg ||
            (resourceStats.utilizationRatio > 0.9 ? `Resource budget near limit (${resourceMb}MB)` : undefined);
          const gpuTriangles = triangles;
          const drawCallsCount = renderer.info?.render?.calls ?? 0;
          const partialTelemetry: ViewportTelemetry = {
            fps: estFps,
            frameMs: Number(frameTimeSmoothMs.toFixed(1)),
            cpuUpdateMs: Number(lastCpuUpdateMs.toFixed(2)),
            physicsMs: Number(lastPhysicsMs.toFixed(2)),
            renderMs: Number(drawMs.toFixed(2)),
            shadowPassMs: Number(lastPassTimings.shadowPassMs.toFixed(2)),
            depthPassMs: Number(lastPassTimings.depthPassMs.toFixed(2)),
            lightPassMs: Number(lastPassTimings.lightPassMs.toFixed(2)),
            postProcessMs: Number(lastPassTimings.postProcessMs.toFixed(2)),
            scriptPassMs: Number((lastCpuUpdateMs * 0.6).toFixed(2)),
            gpuTotalMs: gpuStats.gpuTotalMs,
            gpuShadowMs: gpuStats.gpuShadowMs,
            gpuMainPassMs: gpuStats.gpuMainPassMs,
            gpuPostProcessMs: gpuStats.gpuPostProcessMs,
            gpuTimerActive: gpuStats.gpuTimerActive,
            drawCalls: drawCallsCount,
            triangles: gpuTriangles,
            vertices: gpuTriangles * 3,
            particleCount,
            vramEstimateMb: memSample.vramEstimateMb,
            textureVramMb: memSample.textureVramMb,
            geometryVramMb: memSample.geometryVramMb,
            renderTargetVramMb: memSample.renderTargetVramMb,
            jsHeapUsedMb: memSample.jsHeapUsedMb,
            jsHeapTotalMb: memSample.jsHeapTotalMb,
            allocRateMbPerMin: memSample.allocRateMbPerMin,
            geometries,
            textures,
            programs: renderer.info?.programs?.length ?? 0,
            activeLights: stats.activeLights,
            totalLights: stats.totalLights,
            activeClusters: stats.activeClusters,
            shadowCacheState: stats.shadowCacheStatus,
            physicsBackend: physicsWorld.getBackendMode(),
            physicsStats: physDbg.stats,
            lightingMode: stats.lightingMode,
            hdrActive: stats.isAdvancedHdr,
            hdrPrecision: pipeline.supportsHalfFloat && stats.isAdvancedHdr ? 'HalfFloat16' : 'Uint8',
            exposureEv: Number(stats.effectiveEv.toFixed(2)),
            shadowResolution: stats.shadowResolution,
            shadowCascades: stats.shadowCascades,
            cascadeSplits: stats.cascadeSplits,
            ssaoActive: stats.ssaoActive,
            ssrActive: stats.ssrActive,
            bloomActive: stats.bloomActive,
            giStrength: stats.giStrength,
            probeCount: stats.probeCount,
            renderScale: stats.renderScale,
            sharpness: stats.sharpness,
            antiAliasing: stats.antiAliasing,
            debugMode: stats.debugMode,
            webglBackend: pipeline.backendLabel,
            renderBackend: pipeline.backend,
            instancedBatches: lastInstancingStats.batchCount,
            savedDrawCalls: lastInstancingStats.savedDrawCalls,
            frustumCulledCount: lastCullingStats.frustumCulledCount,
            occlusionCulledCount: lastCullingStats.occlusionCulledCount,
            renderPassCount: lastRenderPassCount,
            activeCellCount: lastPartitionStats.activeCellCount,
            culledEntityCount: lastPartitionStats.culledEntityCount,
            resourceMb,
            budgetWarning: budgetWarn,
            framePasses: lastRenderGraphPasses,
            drawCallBreakdown: lastDrawCallBreakdown,
          };
          const gateEval = evaluateRuntimeBudgetGate(partialTelemetry, activeDoc);
          if (!gateEval.passed && gateEval.warningText) {
            partialTelemetry.budgetWarning = budgetWarn
              ? `${budgetWarn} · ${gateEval.warningText}`
              : gateEval.warningText;
          }
          propsRef.current.onTelemetrySample?.(partialTelemetry);
        }
      };

      function requestRender() {
        if (disposed || propsRef.current.playState === 'play') return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (disposed) return;
          renderDirty = false;
          editElapsed += 0.03;
          const activeDoc = propsRef.current.sceneDoc;
          const envSettings = clampEnvironmentSettings(activeDoc.environment);
          const envState = evaluateEnvironment(envSettings);
          weatherField.update(envSettings.weather, envSettings.weatherIntensity, envState.windVector, 0.03);
          const hasPlayingParticles = activeDoc.entities.some(
            (e) => e.active && e.particleEmitter?.enabled && e.particleEmitter.playing !== false,
          );
          if (hasPlayingParticles) {
            physicsWorld.stepParticlesOnly(activeDoc, 0.03);
          }
          const animLodCfg = {
            evaluator: animLodEvaluator,
            enabled: Boolean(propsRef.current.animLodEnabled) && !playblastActiveRef.current,
            selectedId: propsRef.current.selectedId ?? null,
          };
          const scrubTime = propsRef.current.timelinePreviewTime;
          if (scrubTime !== null && scrubTime !== undefined) {
            const scrubFps = propsRef.current.timelineFps ?? 30;
            const scrubStep = propsRef.current.steppedInterval ?? 1;
            const effectiveScrubTime = quantizeSteppedTime(scrubTime, scrubFps, scrubStep);
            const scrubSig = `${scrubFps}|${scrubStep}`;
            if (
              cachedScrubSourceDoc !== activeDoc ||
              cachedScrubTime !== effectiveScrubTime ||
              cachedScrubSig !== scrubSig ||
              !cachedScrubDoc
            ) {
              const previewDoc = cloneScene(activeDoc);
              animSystem.previewPoseAtTime(previewDoc, effectiveScrubTime);
              cachedScrubSourceDoc = activeDoc;
              cachedScrubTime = effectiveScrubTime;
              cachedScrubSig = scrubSig;
              cachedScrubDoc = previewDoc;
            }
            nodeMgr.syncLiveVisuals(
              cachedScrubDoc,
              effectiveScrubTime,
              physicsWorld.getClothMeshes(),
              animLodCfg,
            );
          } else {
            cachedScrubSourceDoc = null;
            cachedScrubDoc = null;
            nodeMgr.syncLiveVisuals(
              activeDoc,
              editElapsed,
              physicsWorld.getClothMeshes(),
              animLodCfg,
            );
          }
          emitterOverlay.syncFromPools(physicsWorld.getParticlePools(), activeDoc.entities);
          if (camTween.active && !isSoftwareGl && propsRef.current.playState === 'edit' && !rightMouseHeld) {
            const lerpAlpha = 0.22;
            orbit.target.lerp(camTween.targetOrbit, lerpAlpha);
            editorCamera.position.lerp(camTween.targetCamPos, lerpAlpha);
            orthoCamera.position.copy(editorCamera.position);
            syncOrthoFrustumFromDistance();
            if (
              orbit.target.distanceToSquared(camTween.targetOrbit) < 1e-4 &&
              editorCamera.position.distanceToSquared(camTween.targetCamPos) < 1e-4
            ) {
              orbit.target.copy(camTween.targetOrbit);
              editorCamera.position.copy(camTween.targetCamPos);
              orthoCamera.position.copy(editorCamera.position);
              syncOrthoFrustumFromDistance();
              camTween.active = false;
            }
          } else if (
            turntableRef.current &&
            propsRef.current.playState === 'edit' &&
            !rightMouseHeld
          ) {
            _ttOffset.subVectors(editorCamera.position, orbit.target);
            _ttOffset.applyAxisAngle(_ttUpAxis, 0.03 * 0.65);
            editorCamera.position.copy(orbit.target).add(_ttOffset);
            orthoCamera.position.copy(editorCamera.position);
            if (propsRef.current.projectionMode === 'ortho') {
              syncOrthoFrustumFromDistance();
            }
            editorCamera.lookAt(orbit.target);
          }
          const orbitMoved = orbit.update();
          renderNow();
          let hasAnimatedShader = false;
          if (!isSoftwareGl) {
            for (const node of nodeMgr.nodeMap.values()) {
              if (node.shaderUsesTime) {
                hasAnimatedShader = true;
                break;
              }
            }
          }
          const done = () => {
            renderBusy = false;
            if (
              !disposed &&
              (renderDirty ||
                turntableRef.current ||
                playblastActiveRef.current ||
                (!isSoftwareGl &&
                  ((orbit.enableDamping && orbitMoved) ||
                    camTween.active ||
                    hasAnimatedShader ||
                    hasPlayingParticles)))
            ) {
              requestRender();
            }
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      }

      triggerRenderExternal = requestRender;
      requestRenderRef.current = requestRender;

      let prevEntityCount = -1;
      let prevSelectionSig = '';
      let prevUiFlagsSig = '';
      let prevSceneDocRef: SceneDocument | null = null;
      let prevRenderInputsSig = '';

      syncSceneRef.current = () => {
        if (propsRef.current.playState !== 'edit') return;
        const doc = propsRef.current.sceneDoc;
        const hideEditorGizmos = propsRef.current.viewMode === 'game';
        const selSig = `${propsRef.current.selectedId ?? ''}|${(propsRef.current.selectedIds ?? []).join(',')}`;
        const uiFlagsSig = `${propsRef.current.gizmoOp}|${propsRef.current.gizmoSpace}|${propsRef.current.showGrid}|${propsRef.current.viewMode}|${JSON.stringify(propsRef.current.snapSettings ?? {})}`;
        const renderInputsSig = `${propsRef.current.debugMode ?? 'Lit'}|${propsRef.current.timelinePreviewTime ?? ''}|${propsRef.current.voxelBakeSignal ?? 0}|${JSON.stringify(propsRef.current.overlayFlags)}|${propsRef.current.debugRay ? JSON.stringify(propsRef.current.debugRay) : ''}|${propsRef.current.remotePeers?.length ?? 0}|${propsRef.current.cameraSequencerCuts?.length ?? 0}|${showMotionPathRef.current}|${shadingDiagRef.current}|${propsRef.current.timelineFps ?? 30}|${propsRef.current.steppedInterval ?? 1}|${Boolean(propsRef.current.animLodEnabled)}`;
        const docChanged = prevSceneDocRef !== doc;

        const structuralChanged =
          forceFullSyncRef.current ||
          prevEntityCount !== doc.entities.length ||
          prevSelectionSig !== selSig ||
          prevUiFlagsSig !== uiFlagsSig ||
          (docChanged && dirtyQueueRef.current.size === 0);

        if (
          !structuralChanged &&
          dirtyQueueRef.current.size === 0 &&
          !docChanged &&
          prevRenderInputsSig === renderInputsSig
        ) {
          return;
        }

        prevSceneDocRef = doc;
        prevRenderInputsSig = renderInputsSig;

        if (structuralChanged) {
          forceFullSyncRef.current = false;
          dirtyQueueRef.current.clear();
          prevEntityCount = doc.entities.length;
          prevSelectionSig = selSig;
          prevUiFlagsSig = uiFlagsSig;
          syncFullGraphAndSelection(doc);
        } else if (dirtyQueueRef.current.size > 0) {
          // Reactive dirty-flag granular sync
          gridGroup.visible = !hideEditorGizmos && propsRef.current.showGrid;
          const entityMap = new Map(doc.entities.map((e) => [e.id, e]));
          for (const [eid, flagSet] of dirtyQueueRef.current.entries()) {
            if (eid === '__env__') continue;
            const ent = entityMap.get(eid);
            if (!ent) {
              syncFullGraphAndSelection(doc);
              break;
            }
            nodeMgr.syncEntityByDirtyFlags(ent, doc, Array.from(flagSet), hideEditorGizmos);
          }
          dirtyQueueRef.current.clear();
        }
        const activeAnimEnt = propsRef.current.selectedId
          ? doc.entities.find((e) => e.id === propsRef.current.selectedId)
          : doc.entities.find((e) => e.animator?.enabled && (e.animator.keyframes?.length ?? 0) >= 2);
        motionPathMgr.sync(
          activeAnimEnt,
          Boolean(showMotionPathRef.current) && !hideEditorGizmos,
          propsRef.current.timelineFps ?? 30,
        );
        requestRender();
      };

      const advanceRuntimeSlice = (dt: number) => {
        if (!runtimeSceneCopy) return;
        const cpuStart = performance.now();
        const env = clampEnvironmentSettings(runtimeSceneCopy.environment);
        const scaledDt = dt * Math.max(0, env.timeScale);
        const prevPlayElapsed = playElapsed;
        playElapsed += scaledDt;
        sharedEngineCore.time.timeScale = env.timeScale;
        sharedEngineCore.time.advance(dt);

        const nowInputMs = performance.now();
        const inputSnap = sharedInputManager.toScriptInputSnapshot();
        const vMove = virtualMoveRef.current;
        const virtualJumpPressed = virtualJumpQueuedRef.current;
        if (virtualJumpPressed) {
          inputBuffer.queueAction('jump', nowInputMs);
          virtualJumpQueuedRef.current = false;
        }
        if (keysHeld.space || inputSnap.space) {
          inputBuffer.queueAction('jump', nowInputMs);
        }
        const playerEntForCoyote = runtimeSceneCopy.entities.find((e) => e.active && e.tag === 'Player');
        const playerGrounded = Boolean(
          playerEntForCoyote &&
            (playerEntForCoyote.transform.position[1] <= 1.2 ||
              Math.abs(playerEntForCoyote.rigidbody?.velocity?.[1] ?? 0) < 0.15),
        );
        coyoteTracker.update(playerGrounded, nowInputMs);
        const bufferedJumpActive =
          coyoteTracker.canJump(playerGrounded, nowInputMs) && inputBuffer.consumeAction('jump', nowInputMs);
        if (bufferedJumpActive) coyoteTracker.consumeJump();

        const scriptInput = {
          w: inputSnap.w || keysHeld.w || vMove[1] > 0.25,
          a: inputSnap.a || keysHeld.a || vMove[0] < -0.25,
          s: inputSnap.s || keysHeld.s || vMove[1] < -0.25,
          d: inputSnap.d || keysHeld.d || vMove[0] > 0.25,
          space: inputSnap.space || keysHeld.space || bufferedJumpActive,
          shift: inputSnap.shift || keysHeld.shift,
        };

        const physStart = performance.now();
        physicsBridge.fixedAccumulator.advance(scaledDt, FIXED_DT, (fdt) => {
          physicsWorld.step(runtimeSceneCopy!, fdt, playElapsed);
          propsRef.current.csharpRuntime.stepFixedUpdate(
            runtimeSceneCopy!,
            scriptInput,
            physicsWorld,
            fdt,
            playElapsed,
          );
          for (const evt of physicsWorld.getCollisionEvents()) {
            if (evt.isTrigger) {
              propsRef.current.onConsoleLog?.(
                'INFO',
                'PhysicsTrigger',
                `${evt.entityAName} entered trigger ${evt.entityBName}`,
              );
            }
          }
        });
        lastPhysicsMs = Math.max(0.05, performance.now() - physStart);

        animSystem.step(runtimeSceneCopy, scriptInput, scaledDt, playElapsed);
        for (const animEv of animSystem.drainTriggeredEvents()) {
          if (animEv.soundEffect === 'footstep') sharedProceduralAudio.playFootstep();
          else if (animEv.soundEffect === 'impact') sharedProceduralAudio.playImpact(0.7);
          else if (animEv.soundEffect === 'click') sharedProceduralAudio.playClick();
          else if (animEv.soundEffect === 'whoosh') sharedProceduralAudio.playThrow();
          propsRef.current.csharpRuntime.invokeEntityMethod(
            runtimeSceneCopy,
            animEv.entityId,
            'OnAnimationEvent',
            scriptInput,
            physicsWorld,
            playElapsed,
            [animEv.eventName, animEv.payload ?? ''],
          );
          if (animEv.eventName) {
            propsRef.current.csharpRuntime.invokeEntityMethod(
              runtimeSceneCopy,
              animEv.entityId,
              animEv.eventName,
              scriptInput,
              physicsWorld,
              playElapsed,
              animEv.payload ? [animEv.payload] : [],
            );
          }
          const evEnt = runtimeSceneCopy.entities.find((e) => e.id === animEv.entityId);
          if (evEnt?.particleEmitter && (animEv.payload?.toLowerCase().includes('particle') || animEv.eventName.toLowerCase().includes('vfx'))) {
            evEnt.particleEmitter.enabled = true;
            evEnt.particleEmitter.playing = true;
          }
          propsRef.current.onConsoleLog?.(
            'INFO',
            'AnimationEvent',
            `${animEv.entityName} fired "${animEv.eventName}"`,
          );
        }
        stepNavMeshAgents(runtimeSceneCopy, scaledDt);

        const playCam = getActiveCamera();
        playCam.getWorldPosition(_focusPos);
        playCam.getWorldDirection(_forward);
        const camPosArr: [number, number, number] = [_focusPos.x, _focusPos.y, _focusPos.z];
        const camDirArr: [number, number, number] = [_forward.x, _forward.y, _forward.z];
        if (playerPhysState.grabbedEntityId) {
          stepPhysicsGrabber(playerPhysState, runtimeSceneCopy, camPosArr, camDirArr, scaledDt);
        }

        let sceneStructureMutated = false;
        const entitiesToRemove = new Set<string>();
        const spawnVoronoiBreakShards = (
          target: EntityData,
          impactVel: [number, number, number],
          forceScale = 6.5,
        ) => {
          if (!runtimeSceneCopy) return;
          const shardCount = Math.max(3, Math.min(20, target.rigidbody?.fractureShardCount ?? 8));
          const seed = (target.id.charCodeAt(0) * 131 + Math.round(playElapsed * 60)) | 0;
          const shards = generateVoronoiFractureShards(
            target.transform.position,
            shardCount,
            forceScale,
            seed,
          );
          const srcMat = target.meshRenderer;
          const baseScale = Math.max(
            0.35,
            (target.transform.scale[0] + target.transform.scale[1] + target.transform.scale[2]) / 3,
          );
          for (const s of shards) {
            const shardId = `shard_${generateUuidHex()}`;
            const shardEntity: EntityData = {
              id: shardId,
              name: `${target.name}_Shard_${s.id}`,
              tag: 'FractureShard',
              active: true,
              parentId: null,
              transform: {
                position: [s.offset[0], s.offset[1], s.offset[2]],
                rotation: [((s.id * 47) % 180) - 90, (s.id * 73) % 360, ((s.id * 29) % 120) - 60],
                scale: [
                  s.scale[0] * baseScale,
                  s.scale[1] * baseScale,
                  s.scale[2] * baseScale,
                ],
              },
              meshRenderer: {
                enabled: true,
                meshType: 'Cube',
                meshAssetPath: '',
                materialAssetPath: '',
                albedoTexturePath: '',
                albedoColor: srcMat?.albedoColor
                  ? [srcMat.albedoColor[0], srcMat.albedoColor[1], srcMat.albedoColor[2], srcMat.albedoColor[3]]
                  : [0.58, 0.56, 0.54, 1],
                metallic: srcMat?.metallic ?? 0.25,
                roughness: srcMat?.roughness ?? 0.65,
                clearcoat: 0,
                normalStrength: 1,
                textureTiling: [1, 1],
                emissiveColor: [0, 0, 0],
                emissiveStrength: 0,
                castShadows: true,
                receiveShadows: true,
                doubleSided: false,
              },
              rigidbody: {
                enabled: true,
                bodyType: 'Dynamic',
                mass: 0.45,
                drag: 0.08,
                angularDrag: 0.15,
                useGravity: true,
                velocity: [
                  s.velocity[0] + impactVel[0] * 0.18,
                  s.velocity[1] + Math.max(1.2, impactVel[1] * 0.12),
                  s.velocity[2] + impactVel[2] * 0.18,
                ],
                angularVelocity: [(s.id % 2 === 0 ? 1 : -1) * 140, 110, -95],
              },
              collider: {
                enabled: true,
                shape: 'Box',
                size: [1, 1, 1],
                center: [0, 0, 0],
                radius: 0.5,
                height: 1,
                isTrigger: false,
                material: { dynamicFriction: 0.6, staticFriction: 0.65, restitution: 0.2 },
              },
            };
            runtimeSceneCopy.entities.push(shardEntity);
            fractureShardTTLs.set(shardId, 4.5);
          }
          entitiesToRemove.add(target.id);
          sceneStructureMutated = true;
        };

        // Check high-impulse physics collisions on destructible bodies & emit collision log
        const frameCollisions = physicsWorld.getCollisionEvents();
        const collisionLogBatch: CollisionLogEntry[] = [];
        const onCollisionEventsCb = propsRef.current.onCollisionEvents;
        for (const evt of frameCollisions) {
          if (onCollisionEventsCb && collisionLogBatch.length < 16) {
            const entA = runtimeSceneCopy.entities.find((e) => e.id === evt.entityAId);
            const pt: Vec3 = entA ? [...entA.transform.position] as Vec3 : [0, 0, 0];
            collisionLogBatch.push({
              id: `col_${Math.round(playElapsed * 1000)}_${evt.entityAId.slice(0, 6)}_${evt.entityBId.slice(0, 6)}_${collisionLogBatch.length}`,
              timeSec: Number(playElapsed.toFixed(3)),
              kind: evt.isTrigger ? 'Trigger' : 'Enter',
              entityA: evt.entityAName || evt.entityAId,
              entityB: evt.entityBName || evt.entityBId,
              impulse: Number(evt.relativeSpeed.toFixed(2)),
              point: pt,
            });
          }
          if (evt.isTrigger) continue;
          const pairs: Array<[string, string]> = [
            [evt.entityAId, evt.entityBId],
            [evt.entityBId, evt.entityAId],
          ];
          for (const [targetId, otherId] of pairs) {
            if (entitiesToRemove.has(targetId)) continue;
            const ent = runtimeSceneCopy.entities.find((e) => e.id === targetId && e.active);
            if (!ent) continue;
            const threshold = ent.rigidbody?.fractureImpulseThreshold ?? 12;
            const isDestructible = Boolean(ent.rigidbody?.destructible || ent.tag === 'Destructible');
            if (isDestructible && evt.relativeSpeed >= threshold) {
              const otherEnt = runtimeSceneCopy.entities.find((e) => e.id === otherId);
              const hitVel = otherEnt?.rigidbody?.velocity ?? ([0, 2, 0] as [number, number, number]);
              sharedProceduralAudio.playImpact(0.95);
              spawnVoronoiBreakShards(ent, hitVel, Math.min(14, evt.relativeSpeed * 0.55));
              gameplayState.lastNoiseEvent = { position: [...ent.transform.position], radius: 14, ageSec: 0 };
            }
          }
        }
        if (onCollisionEventsCb && collisionLogBatch.length > 0) {
          onCollisionEventsCb(collisionLogBatch);
        }

        const evalWind = evaluateEnvironment(env).windVector;
        for (let pi = activeProjectiles.length - 1; pi >= 0; pi--) {
          const proj = activeProjectiles[pi];
          proj.ageSec += scaledDt;
          const projEnt = runtimeSceneCopy.entities.find((e) => e.id === proj.entityId);
          if (!projEnt || proj.ageSec >= proj.maxAgeSec) {
            if (projEnt) {
              entitiesToRemove.add(proj.entityId);
              sceneStructureMutated = true;
            }
            activeProjectiles.splice(pi, 1);
            continue;
          }
          // Apply realistic wind drift & quadratic air drag to projectile velocity
          if (projEnt.rigidbody?.velocity) {
            const stepped = stepProjectileBallistics(
              {
                position: projEnt.transform.position,
                velocity: projEnt.rigidbody.velocity,
                ageSec: proj.ageSec,
              },
              evalWind,
              0.025,
              0, // gravity handled by physicsWorld.step
              scaledDt,
            );
            projEnt.rigidbody.velocity = stepped.velocity;
          }
          for (let ei = runtimeSceneCopy.entities.length - 1; ei >= 0; ei--) {
            const target = runtimeSceneCopy.entities[ei];
            if (
              !target.active ||
              entitiesToRemove.has(target.id) ||
              target.id === proj.entityId ||
              target.tag === 'Projectile' ||
              target.tag === 'FractureShard'
            ) {
              continue;
            }
            const dist = Math.hypot(
              target.transform.position[0] - projEnt.transform.position[0],
              target.transform.position[1] - projEnt.transform.position[1],
              target.transform.position[2] - projEnt.transform.position[2],
            );
            const hitRadius =
              Math.max(target.transform.scale[0], target.transform.scale[1], target.transform.scale[2]) * 0.6 + 0.35;
            if (dist < hitRadius && proj.impactedCount === 0) {
              proj.impactedCount += 1;
              playerPhysState.impactsTriggered += 1;
              const projVel = projEnt.rigidbody?.velocity ?? ([0, 0, 0] as [number, number, number]);
              const halfTargetH = Math.max(0.35, Math.abs(target.transform.scale[1]) * 0.5);
              const hitHeightRatio = Math.max(
                0,
                Math.min(1, (projEnt.transform.position[1] - (target.transform.position[1] - halfTargetH)) / (2 * halfTargetH)),
              );
              const hitZone: 'Head' | 'Torso' | 'Limb' =
                hitHeightRatio >= 0.72 ? 'Head' : hitHeightRatio <= 0.30 ? 'Limb' : 'Torso';
              const isFracturable = Boolean(
                target.tag === 'Explosive' ||
                  target.tag === 'Destructible' ||
                  target.rigidbody?.destructible,
              );
              if (target.tag === 'Explosive' || proj.kind === 'PlasmaOrb') {
                sharedProceduralAudio.playExplosion();
                const boomPos: [number, number, number] = [...target.transform.position];
                impactDecalPool.spawn([boomPos[0], Math.max(0.02, boomPos[1] - 0.35), boomPos[2]], [0, 1, 0], 1.6, 0x1a1512, 10.0);
                gameplayState.lastNoiseEvent = { position: boomPos, radius: 18, ageSec: 0 };
                const hitResult = evaluateCombatHitMatrix({
                  baseDamage: target.tag === 'Explosive' ? 120 : 45,
                  zone: hitZone,
                  armorRating: target.health?.armor ?? 0,
                  critChance: 0.2,
                  roll: Math.random(),
                });
                if (target.health?.enabled) {
                  applyDamageToEntity(target, hitResult.finalDamage, gameplayState, 'Plasma');
                }
                if (isFracturable || (target.health?.enabled && target.health.currentHp <= 0)) {
                  spawnVoronoiBreakShards(target, projVel, target.tag === 'Explosive' ? 11 : 7.5);
                }
                applyRadialExplosionImpulse(runtimeSceneCopy, boomPos, 8.5, 18.0);
                activePopups.push({
                  id: `pop_${Date.now()}_${Math.random()}`,
                  text:
                    target.tag === 'Explosive'
                      ? `BOOM -${hitResult.finalDamage}`
                      : `${hitResult.isCritical ? 'CRIT ' : ''}-${hitResult.finalDamage}${hitZone === 'Head' ? ' (HEAD)' : ''}`,
                  color: hitResult.isCritical || hitZone === 'Head' ? '#FBBF24' : '#F59E0B',
                  worldPos: [boomPos[0], boomPos[1] + 0.9, boomPos[2]],
                  ageSec: 0,
                  durationSec: 1.4,
                });
              } else {
                sharedProceduralAudio.playImpact(0.75);
                const vLen = Math.max(0.01, Math.hypot(projVel[0], projVel[1], projVel[2]));
                const hitNormal: [number, number, number] = [
                  -projVel[0] / vLen,
                  Math.max(0.25, -projVel[1] / vLen),
                  -projVel[2] / vLen,
                ];
                impactDecalPool.spawn(
                  [projEnt.transform.position[0], projEnt.transform.position[1], projEnt.transform.position[2]],
                  hitNormal,
                  0.45,
                  proj.kind === 'BouncyRubber' ? 0x1e3a5f : 0x26211e,
                  7.5,
                );
                const hitNode = nodeMgr.nodeMap.get(target.id);
                let hitMesh: THREE.Mesh | null = null;
                hitNode?.mesh?.traverse((ch) => {
                  if (!hitMesh && (ch as THREE.Mesh).isMesh) hitMesh = ch as THREE.Mesh;
                });
                if (hitMesh && !isSoftwareGl) {
                  surfaceDecalProjector.projectDecal({
                    targetMesh: hitMesh,
                    worldPosition: projEnt.transform.position,
                    worldNormal: hitNormal,
                    color: proj.kind === 'BouncyRubber' ? 0x38bdf8 : 0x18181b,
                    size: [0.35, 0.35, 0.3],
                  });
                }
                gameplayState.lastNoiseEvent = { position: [...target.transform.position], radius: 10, ageSec: 0 };
                const baseDmg = proj.kind === 'BouncyRubber' ? 10 : 28;
                const hitResult = evaluateCombatHitMatrix({
                  baseDamage: baseDmg,
                  zone: hitZone,
                  armorRating: target.health?.armor ?? 0,
                  critChance: 0.2,
                  roll: Math.random(),
                });
                if (target.health?.enabled) {
                  applyDamageToEntity(target, hitResult.finalDamage, gameplayState, proj.kind);
                }
                // Apply hit knockback & recoil tilt to dynamic bodies
                if (target.rigidbody?.enabled && target.rigidbody.bodyType === 'Dynamic') {
                  const invMass = 1 / Math.max(0.5, target.rigidbody.mass);
                  const curV = target.rigidbody.velocity ?? [0, 0, 0];
                  target.rigidbody.velocity = [
                    curV[0] + projVel[0] * 0.35 * invMass,
                    curV[1] + 1.8 * invMass,
                    curV[2] + projVel[2] * 0.35 * invMass,
                  ];
                  const curAng = target.rigidbody.angularVelocity ?? [0, 0, 0];
                  target.rigidbody.angularVelocity = [
                    curAng[0] + 65 * invMass,
                    curAng[1] + 25 * invMass,
                    curAng[2] - 45 * invMass,
                  ];
                }
                if (isFracturable || (target.health?.enabled && target.health.currentHp <= 0)) {
                  spawnVoronoiBreakShards(target, projVel, 7.0);
                }
                activePopups.push({
                  id: `pop_${Date.now()}_${Math.random()}`,
                  text:
                    proj.kind === 'BouncyRubber'
                      ? `BOING -${hitResult.finalDamage}`
                      : `${hitResult.isCritical ? 'CRIT ' : ''}-${hitResult.finalDamage}${hitZone === 'Head' ? ' (HEAD)' : hitZone === 'Limb' ? ' (LIMB)' : ''}`,
                  color: hitResult.isCritical || hitZone === 'Head' ? '#FBBF24' : '#38BDF8',
                  worldPos: [target.transform.position[0], target.transform.position[1] + 0.8, target.transform.position[2]],
                  ageSec: 0,
                  durationSec: 1.1,
                });
              }
              break;
            }
          }
        }

        // Tick & fade Voronoi fracture debris shards
        if (fractureShardTTLs.size > 0) {
          for (const [shardId, ttl] of fractureShardTTLs.entries()) {
            const nextTtl = ttl - scaledDt;
            const shardEnt = runtimeSceneCopy.entities.find((e) => e.id === shardId);
            if (!shardEnt || nextTtl <= 0) {
              fractureShardTTLs.delete(shardId);
              if (shardEnt) {
                entitiesToRemove.add(shardId);
                sceneStructureMutated = true;
              }
            } else {
              fractureShardTTLs.set(shardId, nextTtl);
              if (nextTtl < 0.9) {
                const shrink = Math.max(0.1, nextTtl / 0.9);
                shardEnt.transform.scale[0] *= 1 - scaledDt * 0.9;
                shardEnt.transform.scale[1] *= 1 - scaledDt * 0.9;
                shardEnt.transform.scale[2] *= 1 - scaledDt * 0.9;
                if (shrink < 0.15) shardEnt.active = false;
              }
            }
          }
        }

        if (entitiesToRemove.size > 0) {
          runtimeSceneCopy.entities = runtimeSceneCopy.entities.filter((e) => !entitiesToRemove.has(e.id));
        }

        stepHealthAndCombat(runtimeSceneCopy, scaledDt, gameplayState);
        stepAIBrains(runtimeSceneCopy, scaledDt, gameplayState, (orig, dir, maxDist) =>
          physicsWorld.raycast(runtimeSceneCopy!, orig, dir, maxDist),
        );
        const loopPlayerEnt = runtimeSceneCopy.entities.find((e) => e.active && e.tag === 'Player');
        const loopPlayerPos: [number, number, number] = loopPlayerEnt
          ? loopPlayerEnt.transform.position
          : [getActiveCamera().position.x, getActiveCamera().position.y, getActiveCamera().position.z];
        unifiedGameplayLoop.step(
          runtimeSceneCopy,
          scaledDt,
          loopPlayerPos,
          (qId, objId) => {
            propsRef.current.onConsoleLog?.('INFO', 'Quest', `Objective completed (${qId} / ${objId})`);
          },
          (_entId, itemId) => {
            propsRef.current.onConsoleLog?.('INFO', 'Loot', `Dropped ${itemId}`);
          },
        );
        for (const evEnt of runtimeSceneCopy.entities) {
          if (evEnt.active && evEnt.animator?.enabled && evEnt.animator.events?.length) {
            const normT = ((evEnt.animator.normalizedTime ?? playElapsed) % 1 + 1) % 1;
            const markers = animEventDispatcher.collectTriggeredEvents(
              evEnt.id,
              normT,
              evEnt.animator.events,
            );
            for (const mk of markers) {
              if (mk.soundEffect === 'footstep' || mk.eventName === 'Footstep') sharedProceduralAudio.playFootstep();
              else if (mk.soundEffect && mk.soundEffect !== 'none') sharedProceduralAudio.playClick();
              else if ((mk.eventName === 'VFX' || mk.payload === 'vfx') && evEnt.particleEmitter) {
                vfxCurveEngine.spawnBurst(evEnt.transform.position, evEnt.particleEmitter, 8);
              }
            }
          }
          if (evEnt.active && evEnt.particleEmitter?.enabled && evEnt.particleEmitter.playing !== false) {
            vfxCurveEngine.step(scaledDt, evEnt.particleEmitter);
          }
        }
        const cutsceneSample = cutsceneDirector.step(
          propsRef.current.cameraSequencerCuts,
          runtimeSceneCopy,
          scaledDt,
        );
        if (cutsceneSample.active && cutsceneSample.cameraEntityId) {
          const cutCamEnt = runtimeSceneCopy.entities.find((e) => e.id === cutsceneSample.cameraEntityId);
          if (cutCamEnt) {
            runtimeCamera.position.set(...cutCamEnt.transform.position);
            runtimeCamera.fov = cutsceneSample.fov;
            runtimeCamera.updateProjectionMatrix();
          }
        }
        let vsBreakpointHit: { entityName: string; nodeId: string } | null = null;
        for (const ent of runtimeSceneCopy.entities) {
          if (!ent.active || !ent.visualScript?.enabled || !ent.visualScript.nodesJson) continue;
          const sig = `${ent.visualScript.nodesJson}|${ent.visualScript.edgesJson ?? '[]'}`;
          let cached = vsParsedCache.get(ent.id);
          if (!cached || cached.sig !== sig) {
            try {
              const parsedNodes = JSON.parse(ent.visualScript.nodesJson);
              const parsedEdges = ent.visualScript.edgesJson ? JSON.parse(ent.visualScript.edgesJson) : [];
              if (Array.isArray(parsedNodes) && Array.isArray(parsedEdges)) {
                cached = {
                  sig,
                  doc: {
                    version: 1,
                    name: ent.visualScript.graphName || `${ent.name}Script`,
                    variables: ent.visualScript.variables,
                    nodes: parsedNodes,
                    edges: parsedEdges,
                  },
                };
                vsParsedCache.set(ent.id, cached);
              }
            } catch {
              // ignore malformed graph
            }
          }
          if (cached) {
            const vsDebugTrace: VisualScriptDebugTrace = {
              activeNodeIds: [],
              activeEdgeIds: [],
              wireValues: {},
              portValues: {},
            };
            const activeNodes = stepVisualScriptGraph(
              cached.doc,
              ent,
              runtimeSceneCopy.entities,
              scaledDt,
              playElapsed,
              scriptInput,
              vsExecState,
              vsDebugTrace,
            );
            ent.visualScript.lastActiveNodeIds = activeNodes;
            ent.visualScript.lastActiveEdgeIds = vsDebugTrace.activeEdgeIds;
            ent.visualScript.lastWireValues = vsDebugTrace.wireValues;
            const bps = ent.visualScript.breakpointNodeIds;
            if (bps && bps.length > 0 && !vsBreakpointHit) {
              const hitId = activeNodes.find((nid) => bps.includes(nid));
              if (hitId) {
                vsBreakpointHit = { entityName: ent.name, nodeId: hitId };
              }
            }
          }
        }
        if (vsBreakpointHit && propsRef.current.playState === 'play') {
          propsRef.current.onConsoleLog?.(
            'WARN',
            'VisualScript',
            `Paused at Breakpoint on ${vsBreakpointHit.entityName} (Node ${vsBreakpointHit.nodeId})`,
          );
          propsRef.current.onPauseRuntime?.();
        }

        if (gameplayState.popups.length > 0) {
          for (const gp of gameplayState.popups) {
            activePopups.push({
              id: `gp_${Date.now()}_${Math.random()}`,
              text: gp.text,
              color: gp.color,
              worldPos: gp.worldPos,
              ageSec: 0,
              durationSec: 1.35,
            });
          }
          gameplayState.popups.length = 0;
        }

        if (runtimeSceneCopy.worldPartition?.enabled) {
          const part = evaluateWorldPartition(runtimeSceneCopy, camPosArr, loadedPartitionKeys);
          loadedPartitionKeys = part.activeCellKeys;
          lastPartitionStats = {
            activeCellCount: part.activeCellCount,
            culledEntityCount: part.culledEntityIds.size,
          };
          for (const ent of runtimeSceneCopy.entities) {
            const node = nodeMgr.nodeMap.get(ent.id);
            if (node) node.group.visible = ent.active && !part.culledEntityIds.has(ent.id);
          }
        } else {
          lastPartitionStats = { activeCellCount: 0, culledEntityCount: 0 };
        }

        activePopups = activePopups
          .map((p) => ({ ...p, ageSec: p.ageSec + scaledDt }))
          .filter((p) => p.ageSec < p.durationSec);

        if (sceneStructureMutated) syncFullGraphAndSelection(runtimeSceneCopy);

        physicsBridge.stepSoftBodiesAndVehicles(
          runtimeSceneCopy,
          scriptInput,
          scaledDt,
          (id) => nodeMgr.nodeMap.get(id),
        );
        vehicleSkidOverlay.step(runtimeSceneCopy, physicsWorld, scaledDt);
        impactDecalPool.step(scaledDt);
        const fluidParticles = physicsBridge.stepFluids(
          runtimeSceneCopy,
          scaledDt,
          pipeline.webgpuRenderer,
        );
        fluidOverlayMgr.sync(
          physicsBridge.gpuFluidCompute.points.visible ? [] : fluidParticles,
        );

        if (propsRef.current.cameraSequencerCuts && propsRef.current.cameraSequencerCuts.length > 0) {
          const rawCuts = [...propsRef.current.cameraSequencerCuts].sort((a, b) => a.timeSec - b.timeSec);
          const mappedCuts = rawCuts.map((c, idx) => {
            const camEnt = runtimeSceneCopy!.entities.find((e) => e.id === c.cameraEntityId);
            const nextStart = rawCuts[idx + 1]?.timeSec ?? c.timeSec + 2.5;
            const pos = camEnt?.transform.position ?? ([0, 3.2, 8.5] as [number, number, number]);
            const yawRad = ((camEnt?.transform.rotation[1] ?? 0) * Math.PI) / 180;
            return {
              id: `cut_${idx}`,
              cameraEntityId: c.cameraEntityId,
              startSec: c.timeSec,
              durationSec: Math.max(0.25, nextStart - c.timeSec),
              fov: c.fov ?? camEnt?.camera?.fov ?? 55,
              position: pos,
              lookAt: [
                pos[0] - Math.sin(yawRad) * 6,
                pos[1] - 0.6,
                pos[2] - Math.cos(yawRad) * 6,
              ] as [number, number, number],
            };
          });
          const seqPose = evaluateCameraSequencer(mappedCuts, playElapsed);
          if (seqPose.activeCutId) {
            runtimeCamera.position.set(...seqPose.position);
            runtimeCamera.lookAt(...seqPose.lookAt);
            if (Math.abs(runtimeCamera.fov - seqPose.fov) > 0.05) {
              runtimeCamera.fov = seqPose.fov;
              runtimeCamera.updateProjectionMatrix();
            }
          }
        }

        for (const seqEnt of runtimeSceneCopy.entities) {
          const tracks = seqEnt.animator?.sequencerTracks;
          if (!seqEnt.active || !seqEnt.animator?.enabled || !tracks || tracks.length === 0) continue;
          const seqEval = evaluateSequencerTimeline(tracks, playElapsed, prevPlayElapsed);
          if (seqEval.cameraPose) {
            runtimeCamera.position.set(...seqEval.cameraPose.position);
            runtimeCamera.lookAt(...seqEval.cameraPose.lookAt);
            if (Math.abs(runtimeCamera.fov - seqEval.cameraPose.fov) > 0.05) {
              runtimeCamera.fov = seqEval.cameraPose.fov;
              runtimeCamera.updateProjectionMatrix();
            }
          }
          for (const audioItem of seqEval.triggeredAudio) {
            sharedProceduralAudio.playClick();
            propsRef.current.onConsoleLog?.('INFO', 'Sequencer', `${seqEnt.name} triggered Audio "${audioItem.label}"`);
          }
          for (const ptItem of seqEval.triggeredParticles) {
            const targetPsEnt = ptItem.targetEntityId
              ? runtimeSceneCopy.entities.find((e) => e.id === ptItem.targetEntityId)
              : seqEnt;
            if (targetPsEnt?.particleEmitter) {
              targetPsEnt.particleEmitter.enabled = true;
              targetPsEnt.particleEmitter.playing = true;
            }
          }
          for (const evItem of seqEval.triggeredEvents) {
            propsRef.current.onConsoleLog?.('INFO', 'Sequencer', `${seqEnt.name} signal "${evItem.label}"`);
          }
        }

        replaySampleTick++;
        if (replaySampleTick % 4 === 0) replayBuffer.record(runtimeSceneCopy, playElapsed);

        for (const ent of runtimeSceneCopy.entities) {
          const ui = ent.uiElement;
          if (!ent.active || !ui?.enabled || !ui.activeAnimationPlaying || !ui.activeAnimationName) continue;
          const clip = ui.animations?.find((c) => c.name === ui.activeAnimationName);
          if (!clip) {
            ui.activeAnimationPlaying = false;
            continue;
          }
          const nextElapsed = (ui.activeAnimationElapsed ?? 0) + scaledDt;
          ui.activeAnimationElapsed = nextElapsed;
          if (!clip.loop && nextElapsed >= Math.max(0.05, clip.durationSec)) {
            ui.activeAnimationElapsed = clip.durationSec;
            ui.activeAnimationPlaying = false;
          }
        }

        propsRef.current.csharpRuntime.stepUpdate(
          runtimeSceneCopy,
          scriptInput,
          physicsWorld,
          scaledDt,
          playElapsed,
        );

        const netEng = propsRef.current.netEngine ?? fallbackNetEngine;
        for (const rpc of propsRef.current.csharpRuntime.drainNetRpcs()) {
          netEng.dispatchRpc(rpc.senderEntityId, rpc.kind, rpc.methodName, rpc.payload, runtimeSceneCopy);
          if (propsRef.current.netClient?.getStatus() === 'connected') {
            propsRef.current.netClient.sendRpc(rpc.kind, 1, rpc.methodName, []);
          }
        }
        netEng.step(runtimeSceneCopy, scaledDt);
        const liveNetClient = propsRef.current.netClient;
        const combinedSnaps = [...netEng.getLatestSnapshots()];
        if (liveNetClient && liveNetClient.getStatus() === 'connected') {
          const nowMsNet = performance.now();
          if (nowMsNet - lastNetSendMs > 65) {
            lastNetSendMs = nowMsNet;
            const cPos = getActiveCamera().position;
            liveNetClient.sendObserverPosition([cPos.x, cPos.y, cPos.z]);
          }
          const interpBuf = liveNetClient.getInterpolationBuffer();
          const nowMsSample = Date.now();
          for (const peer of liveNetClient.getTelemetry().peers) {
            if (peer.netId === liveNetClient.getAssignedNetId()) continue;
            const rf = interpBuf.sampleEntity(peer.netId, nowMsSample);
            if (!rf) continue;
            combinedSnaps.push({
              entityId: `__remote_${rf.netId}`,
              entityName: peer.displayName || `Peer#${rf.netId}`,
              netId: rf.netId,
              ownerPeerId: peer.peerId || `peer-${rf.netId}`,
              predictedPos: rf.pos,
              serverPos: rf.pos,
              predictedRot: rf.rot,
              serverRot: rf.rot,
              reconcileError: 0,
              isRelevant: true,
              distanceToObserver: 0,
              effectiveHz: 20,
              bytesPerSec: 120,
              priorityScore: 1,
              lastSeqAcked: 0,
            });
          }
        }
        propsRef.current.onNetSnapshotsSample?.(combinedSnaps);

        for (const oneShot of propsRef.current.csharpRuntime.drainAudioOneShots()) {
          audioRuntime.playOneShot(oneShot.volume, oneShot.pitch ?? 1.0);
        }
        for (const sceneTarget of propsRef.current.csharpRuntime.drainSceneLoadRequests()) {
          if (propsRef.current.onSceneLoadRequest) {
            propsRef.current.onSceneLoadRequest(sceneTarget);
          } else {
            propsRef.current.onConsoleLog?.('INFO', 'C# Script', `SceneManager.LoadScene("${sceneTarget}") requested.`);
          }
        }
        for (const log of propsRef.current.csharpRuntime.drainLogs()) {
          propsRef.current.onConsoleLog?.(log.level, 'C# Script', log.message, log.file, log.line);
        }

        runtimeSceneCopy.environment = advanceEnvironment(env, scaledDt);
        const evalEnv = evaluateEnvironment(runtimeSceneCopy.environment);
        weatherField.update(
          runtimeSceneCopy.environment.weather,
          runtimeSceneCopy.environment.weatherIntensity,
          evalEnv.windVector,
          scaledDt,
        );

        const activeCam = getActiveCamera();
        activeCam.getWorldPosition(_focusPos);
        activeCam.getWorldDirection(_forward);
        _camUp.copy(activeCam.up).applyQuaternion(activeCam.quaternion).normalize();
        const safeDt = Math.max(0.004, scaledDt);
        const listenerVel: [number, number, number] = hasPrevListenerPos
          ? [
              (_focusPos.x - _prevListenerPos.x) / safeDt,
              (_focusPos.y - _prevListenerPos.y) / safeDt,
              (_focusPos.z - _prevListenerPos.z) / safeDt,
            ]
          : [0, 0, 0];
        _prevListenerPos.copy(_focusPos);
        hasPrevListenerPos = true;

        audioRuntime.updateListener(
          [_focusPos.x, _focusPos.y, _focusPos.z],
          [_forward.x, _forward.y, _forward.z],
          [_camUp.x, _camUp.y, _camUp.z],
        );
        let combatIntensity = 0;
        for (const ent of runtimeSceneCopy.entities) {
          if (!ent.active || !ent.aiBrain?.enabled) continue;
          if (ent.aiBrain.alertState === 'Combat') {
            const dAi = Math.hypot(
              ent.transform.position[0] - _focusPos.x,
              ent.transform.position[2] - _focusPos.z,
            );
            const prox = Math.max(0.25, Math.min(1, 1 - (dAi - 4) / 26));
            combatIntensity = Math.max(combatIntensity, prox);
          } else if (ent.aiBrain.alertState === 'Suspicious') {
            combatIntensity = Math.max(combatIntensity, 0.42);
          }
        }
        const playerEntAudio = runtimeSceneCopy.entities.find((e) => e.active && e.tag === 'Player');
        if (playerEntAudio?.health && playerEntAudio.health.maxHp > 0) {
          const missingHp = 1 - playerEntAudio.health.currentHp / playerEntAudio.health.maxHp;
          if (missingHp > 0.25) combatIntensity = Math.max(combatIntensity, missingHp * 0.85);
        }
        audioRuntime.updateAdaptiveMusic(combatIntensity);
        audioRuntime.update(runtimeSceneCopy, listenerVel, (orig, dir, maxDist) => {
          const hit = physicsWorld.raycast(runtimeSceneCopy!, orig, dir, maxDist);
          return hit.hit ? { distance: hit.distance, entityId: hit.entityId ?? undefined } : null;
        });
        nodeMgr.syncLiveVisuals(runtimeSceneCopy, playElapsed, physicsWorld.getClothMeshes());
        emitterOverlay.syncFromPools(physicsWorld.getParticlePools(), runtimeSceneCopy.entities);

        // Live projectile trajectory preview arc when aiming with RMB in Play Mode
        const showAimArc =
          propsRef.current.playState === 'play' &&
          rightMouseHeld &&
          !playerPhysState.grabbedEntityId;
        if (showAimArc) {
          const spec = getAmmoPresetSpec(playerPhysState.activeAmmo);
          trajectoryArcOverlay.sync(
            true,
            [
              _focusPos.x + _forward.x * 1.15,
              _focusPos.y + _forward.y * 1.15,
              _focusPos.z + _forward.z * 1.15,
            ],
            [
              _forward.x * spec.speed,
              _forward.y * spec.speed + (playerPhysState.activeAmmo === 'PlasmaOrb' ? 0 : 1.4),
              _forward.z * spec.speed,
            ],
            evalEnv.windVector,
            playerPhysState.activeAmmo === 'PlasmaOrb' ? 0 : -9.81,
            0.025,
          );
        } else {
          trajectoryArcOverlay.sync(false, [0, 0, 0], [0, 0, 0], [0, 0, 0]);
        }

        lastCpuUpdateMs = Math.max(0.1, performance.now() - cpuStart);

        const nowMs = performance.now();
        if (nowMs - lastHudPublishMs > 140) {
          lastHudPublishMs = nowMs;
          const hover = playerPhysState.grabbedEntityId
            ? { entityId: playerPhysState.grabbedEntityId, entityName: null }
            : findGrabbableTarget(runtimeSceneCopy, physicsWorld, camPosArr, camDirArr, 12);
          playerPhysState.hoverTargetId = hover.entityId;
          playerPhysState.hoverTargetName = hover.entityName ?? null;
          const grabbedEnt = playerPhysState.grabbedEntityId
            ? runtimeSceneCopy.entities.find((e) => e.id === playerPhysState.grabbedEntityId)
            : null;
          const playerEnt =
            runtimeSceneCopy.entities.find((e) => e.active && e.tag === 'Player') ??
            runtimeSceneCopy.entities.find((e) => e.active && e.health?.enabled);
          const nearInteract = findNearestInteractable(runtimeSceneCopy, camPosArr);
          const invCount = playerEnt?.inventory?.items.reduce((sum, it) => sum + it.qty, 0) ?? 0;

          activeCam.updateMatrixWorld();
          _vpMat.multiplyMatrices(activeCam.projectionMatrix, activeCam.matrixWorldInverse);
          setViewProjMatrix(Array.from(_vpMat.elements));
          setFloatingPopups([...activePopups]);
          setPlayHudSnapshot({
            active: true,
            grabbedEntityName: grabbedEnt?.name ?? null,
            hoverTargetName: hover.entityName,
            interactPrompt: nearInteract
              ? `[E] ${nearInteract.entity.interactable?.promptText || 'Interact'} (${nearInteract.entity.name})`
              : null,
            playerHp: playerEnt?.health?.currentHp,
            playerMaxHp: playerEnt?.health?.maxHp,
            playerScore: gameplayState.playerScore,
            inventoryCount: invCount,
            activeDialogue: gameplayState.activeDialogue
              ? `${gameplayState.activeDialogue.speaker}: ${gameplayState.activeDialogue.text}`
              : null,
            activeAmmo: playerPhysState.activeAmmo,
            flashlightOn: playerPhysState.flashlightOn,
            shotsFired: playerPhysState.shotsFired,
            impactsTriggered: playerPhysState.impactsTriggered,
            holdDistance: playerPhysState.holdDistance,
          });
          setRuntimeHudTime({
            hours: runtimeSceneCopy.environment.timeOfDayHours,
            phase: evalEnv.phaseName,
          });
          let nextUiSig = '';
          for (const e of runtimeSceneCopy.entities) {
            if (!e.uiCanvas?.enabled && !e.uiElement?.enabled) continue;
            nextUiSig += `${e.id}:${e.active ? 1 : 0}:${e.transform.position[0].toFixed(2)},${e.transform.position[1].toFixed(2)},${e.transform.position[2].toFixed(2)}`;
            if (e.uiElement) {
              nextUiSig += `|${e.uiElement.text}|${e.uiElement.progress?.toFixed(3)}|${e.uiElement.sliderValue?.toFixed(3)}|${e.uiElement.checked ? 1 : 0}|${e.uiElement.activeAnimationElapsed?.toFixed(2)}|${e.uiElement.activeAnimationPlaying ? 1 : 0}`;
            }
            if (e.uiCanvas) {
              nextUiSig += `|${e.uiCanvas.renderMode}`;
            }
            nextUiSig += ';';
          }
          if (nextUiSig !== lastHudUiSig) {
            lastHudUiSig = nextUiSig;
            setRuntimeHudEntities(
              runtimeSceneCopy.entities
                .filter((e) => e.uiCanvas?.enabled || e.uiElement?.enabled)
                .map((e) => ({
                  ...e,
                  transform: {
                    position: [...e.transform.position] as [number, number, number],
                    rotation: [...e.transform.rotation] as [number, number, number],
                    scale: [...e.transform.scale] as [number, number, number],
                  },
                  uiCanvas: e.uiCanvas ? { ...e.uiCanvas } : undefined,
                  uiElement: e.uiElement
                    ? {
                        ...e.uiElement,
                        offset: [...e.uiElement.offset] as [number, number],
                        size: [...e.uiElement.size] as [number, number],
                        color: [...e.uiElement.color] as [number, number, number, number],
                        bgColor: [...e.uiElement.bgColor] as [number, number, number, number],
                      }
                    : undefined,
                })),
            );
          }
          propsRef.current.onRuntimeEnvSample?.(
            runtimeSceneCopy.environment.timeOfDayHours,
            evalEnv.phaseName,
          );
        }
      };

      const playTick = () => {
        if (disposed || propsRef.current.playState !== 'play' || !runtimeSceneCopy) return;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTickMs) / 1000));
        lastTickMs = now;
        advanceRuntimeSlice(dt);
        renderNow();
        if (isSoftwareGl) afterDraw(playTick);
        else rafId = requestAnimationFrame(playTick);
      };

      handleRuntimeUiButtonRef.current = (entityId: string, methodName: string) => {
        if (!runtimeSceneCopy) return;
        const targetEnt = runtimeSceneCopy.entities.find((e) => e.id === entityId);
        if (targetEnt?.uiElement?.animations) {
          const clickClip = targetEnt.uiElement.animations.find((c) => c.trigger === 'OnClick');
          if (clickClip) {
            targetEnt.uiElement.activeAnimationName = clickClip.name;
            targetEnt.uiElement.activeAnimationElapsed = 0;
            targetEnt.uiElement.activeAnimationPlaying = true;
          }
        }
        const emptyInput = sharedInputManager.toScriptInputSnapshot();
        const scriptInput = {
          w: emptyInput.w || keysHeld.w,
          a: emptyInput.a || keysHeld.a,
          s: emptyInput.s || keysHeld.s,
          d: emptyInput.d || keysHeld.d,
          space: emptyInput.space || keysHeld.space,
          shift: emptyInput.shift || keysHeld.shift,
        };
        if (methodName) {
          const invokedDirect = propsRef.current.csharpRuntime.invokeEntityMethod(
            runtimeSceneCopy,
            entityId,
            methodName,
            scriptInput,
            physicsWorld,
            playElapsed,
          );
          if (!invokedDirect) {
            propsRef.current.csharpRuntime.invokeUiCallback(
              runtimeSceneCopy,
              methodName,
              scriptInput,
              physicsWorld,
              playElapsed,
            );
          }
        }
        lastHudPublishMs = 0;
      };

      handleRuntimeUiValueRef.current = (
        entityId: string,
        methodName: string | undefined,
        value: number | boolean | string,
      ) => {
        if (!runtimeSceneCopy) return;
        const targetEnt = runtimeSceneCopy.entities.find((e) => e.id === entityId);
        if (targetEnt?.uiElement) {
          if (typeof value === 'number') {
            targetEnt.uiElement.sliderValue = value;
            const min = targetEnt.uiElement.sliderMin ?? 0;
            const max = Math.max(min + 1e-4, targetEnt.uiElement.sliderMax ?? 1);
            targetEnt.uiElement.progress = Math.max(0, Math.min(1, (value - min) / (max - min)));
          } else if (typeof value === 'boolean') {
            targetEnt.uiElement.checked = value;
          } else if (typeof value === 'string') {
            targetEnt.uiElement.text = value;
          }
        }
        if (methodName) {
          const emptyInput = sharedInputManager.toScriptInputSnapshot();
          const scriptInput = {
            w: emptyInput.w || keysHeld.w,
            a: emptyInput.a || keysHeld.a,
            s: emptyInput.s || keysHeld.s,
            d: emptyInput.d || keysHeld.d,
            space: emptyInput.space || keysHeld.space,
            shift: emptyInput.shift || keysHeld.shift,
          };
          const invokedDirect = propsRef.current.csharpRuntime.invokeEntityMethod(
            runtimeSceneCopy,
            entityId,
            methodName,
            scriptInput,
            physicsWorld,
            playElapsed,
            [value],
          );
          if (!invokedDirect) {
            propsRef.current.csharpRuntime.invokeUiCallback(
              runtimeSceneCopy,
              methodName,
              scriptInput,
              physicsWorld,
              playElapsed,
              value,
            );
          }
        }
        lastHudPublishMs = 0;
      };

      startPlayRef.current = () => {
        cancelPendingRender();
        renderBusy = false;
        renderDirty = false;
        physicsBridge.reset();
        unifiedGameplayLoop.reset();
        vfxCurveEngine.clear();
        animEventDispatcher.reset();
        cutsceneDirector.stop();
        inputBuffer.clear();
        surfaceDecalProjector.clear();
        replayBuffer.clear();
        replaySampleTick = 0;
        playerPhysState = createInitialPlayerPhysicsState();
        gameplayState = createGameplayRuntimeState();
        vsExecState = createVisualScriptExecState();
        vsParsedCache.clear();
        loadedPartitionKeys = new Set<string>();
        lastPartitionStats = { activeCellCount: 0, culledEntityCount: 0 };
        activeProjectiles = [];
        activePopups = [];
        sharedEngineCore.time.reset();
        propsRef.current.csharpRuntime.resetInstances();
        runtimeSceneCopy = cloneScene(propsRef.current.sceneDoc);
        runtimeSceneCopy.environment = clampEnvironmentSettings(runtimeSceneCopy.environment);
        setRuntimeTimeScale(runtimeSceneCopy.environment.timeScale);
        setSavedSlotIndices(
          listRuntimeSlots(runtimeSceneCopy.sceneName).flatMap((s) => (s ? [s.slotIndex] : [])),
        );
        sharedEngineCore.eventBus.emit('scene', 'play:start', { sceneName: runtimeSceneCopy.sceneName });
        playElapsed = 0;
        hasPrevListenerPos = false;
        lastTickMs = performance.now();
        lastHudPublishMs = 0;
        orbit.enabled = false;
        audioRuntime.start(runtimeSceneCopy);
        audioRuntime.startAdaptiveMusic();
        for (const [eid, vEntry] of nodeMgr.videoPool.entries()) {
          const ent = runtimeSceneCopy.entities.find((e) => e.id === eid);
          if (!ent?.videoPlayer || ent.videoPlayer.playOnAwake) {
            vEntry.video.currentTime = 0;
            vEntry.video.play().catch(() => {});
          }
        }
        syncFullGraphAndSelection(runtimeSceneCopy);
        const initEval = evaluateEnvironment(runtimeSceneCopy.environment);
        setRuntimeHudTime({ hours: runtimeSceneCopy.environment.timeOfDayHours, phase: initEval.phaseName });
        setPlayHudSnapshot({
          active: true,
          grabbedEntityName: null,
          hoverTargetName: null,
          interactPrompt: null,
          activeAmmo: playerPhysState.activeAmmo,
          flashlightOn: false,
          shotsFired: 0,
          impactsTriggered: 0,
          holdDistance: playerPhysState.holdDistance,
        });
        setFloatingPopups([]);
        propsRef.current.onRuntimeEnvSample?.(
          runtimeSceneCopy.environment.timeOfDayHours,
          initEval.phaseName,
        );
        playTick();
      };

      pausePlayRef.current = () => {
        cancelPendingRender();
        renderBusy = false;
        renderDirty = false;
        audioRuntime.setPaused(true);
        for (const vEntry of nodeMgr.videoPool.values()) vEntry.video.pause();
        requestRender();
      };

      resumePlayRef.current = () => {
        if (!runtimeSceneCopy) return;
        cancelPendingRender();
        renderBusy = false;
        renderDirty = false;
        lastTickMs = performance.now();
        audioRuntime.setPaused(false);
        for (const vEntry of nodeMgr.videoPool.values()) vEntry.video.play().catch(() => {});
        playTick();
      };

      stepOnceRef.current = () => {
        if (!runtimeSceneCopy) return;
        lastHudPublishMs = 0;
        advanceRuntimeSlice(FIXED_DT);
        requestRender();
      };

      rewindOnceRef.current = () => {
        if (!runtimeSceneCopy) return;
        const snap = replayBuffer.rewindStep(runtimeSceneCopy, 1);
        if (!snap) return;
        playElapsed = snap.timeSec;
        nodeMgr.syncLiveVisuals(runtimeSceneCopy, playElapsed, physicsWorld.getClothMeshes());
        requestRender();
      };

      quickSaveSlotRef.current = (slotIndex: number) => {
        if (!runtimeSceneCopy) return;
        saveRuntimeSlot(runtimeSceneCopy.sceneName, runtimeSceneCopy, slotIndex, {
          label: `QuickSave ${slotIndex}`,
          score: gameplayState.playerScore,
        });
        setSavedSlotIndices(
          listRuntimeSlots(runtimeSceneCopy.sceneName).flatMap((s) => (s ? [s.slotIndex] : [])),
        );
        activePopups.push({
          id: `qs_${Date.now()}`,
          text: `SAVED SLOT ${slotIndex}`,
          color: '#34D399',
          worldPos: [
            getActiveCamera().position.x,
            getActiveCamera().position.y - 0.5,
            getActiveCamera().position.z,
          ],
          ageSec: 0,
          durationSec: 1.1,
        });
        propsRef.current.onConsoleLog?.('INFO', 'SaveSystem', `Saved runtime state to Slot ${slotIndex}`);
      };

      quickLoadSlotRef.current = (slotIndex: number) => {
        if (!runtimeSceneCopy) return;
        const loaded = loadRuntimeSlot(runtimeSceneCopy.sceneName, slotIndex);
        if (!loaded.ok || !loaded.slot) {
          propsRef.current.onConsoleLog?.('WARN', 'SaveSystem', loaded.error || `Slot ${slotIndex} is empty.`);
          return;
        }
        const loadedScene = loaded.slot.scene;
        runtimeSceneCopy = loadedScene;
        gameplayState.playerScore = loaded.slot.score;
        physicsBridge.reset();
        propsRef.current.csharpRuntime.resetInstances();
        setRuntimeTimeScale(loadedScene.environment?.timeScale ?? 1.0);
        syncFullGraphAndSelection(loadedScene);
        nodeMgr.syncLiveVisuals(loadedScene, playElapsed, physicsWorld.getClothMeshes());
        requestRender();
        propsRef.current.onConsoleLog?.('INFO', 'SaveSystem', `Loaded runtime snapshot from Slot ${slotIndex}`);
      };

      setRuntimeTimeScaleRef.current = (scale: number) => {
        const clamped = Math.max(0.05, Math.min(2.0, scale));
        setRuntimeTimeScale(clamped);
        if (runtimeSceneCopy?.environment) {
          runtimeSceneCopy.environment.timeScale = clamped;
        }
      };

      stopPlayRef.current = () => {
        cancelPendingRender();
        renderBusy = false;
        renderDirty = false;
        audioRuntime.stop();
        for (const vEntry of nodeMgr.videoPool.values()) {
          vEntry.video.pause();
          vEntry.video.currentTime = 0;
        }
        physicsBridge.reset();
        if (runtimeSceneCopy) {
          propsRef.current.csharpRuntime.notifyDestroy(runtimeSceneCopy);
        }
        propsRef.current.csharpRuntime.resetInstances();
        sharedEngineCore.eventBus.emit('scene', 'play:stop', {
          sceneName: runtimeSceneCopy?.sceneName ?? propsRef.current.sceneDoc.sceneName,
        });
        runtimeSceneCopy = null;
        playerPhysState = createInitialPlayerPhysicsState();
        gameplayState = createGameplayRuntimeState();
        vsExecState = createVisualScriptExecState();
        vsParsedCache.clear();
        loadedPartitionKeys = new Set<string>();
        lastPartitionStats = { activeCellCount: 0, culledEntityCount: 0 };
        activeProjectiles = [];
        activePopups = [];
        fractureShardTTLs.clear();
        vehicleSkidOverlay.clear();
        impactDecalPool.clear();
        surfaceDecalProjector.clear();
        unifiedGameplayLoop.reset();
        vfxCurveEngine.clear();
        animEventDispatcher.reset();
        cutsceneDirector.stop();
        inputBuffer.clear();
        trajectoryArcOverlay.sync(false, [0, 0, 0], [0, 0, 0], [0, 0, 0]);
        playerFlashlight.visible = false;
        fluidOverlayMgr.sync([]);
        (propsRef.current.netEngine ?? fallbackNetEngine).reset();
        emitterOverlay.syncFromPools(physicsWorld.getParticlePools());
        setRuntimeHudTime(null);
        setRuntimeHudEntities(null);
        setPlayHudSnapshot(null);
        setFloatingPopups([]);
        orbit.enabled = propsRef.current.viewMode === 'scene';
        syncFullGraphAndSelection(propsRef.current.sceneDoc);
        requestRender();
      };

      let flyVelocity: [number, number, number] = [0, 0, 0];
      let flyLoopRaf = 0;
      stopOnContextLost = () => {
        if (flyLoopRaf) {
          cancelAnimationFrame(flyLoopRaf);
          flyLoopRaf = 0;
        }
        audioRuntime.setPaused(true);
      };
      let flyLastMs = performance.now();
      let flyYaw = 0;
      let flyPitch = 0;
      let targetFlyYaw = 0;
      let targetFlyPitch = 0;
      const _lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
      let lastLookClient = { x: 0, y: 0, valid: false };

      const syncFlyAnglesFromCamera = () => {
        const cam = getEditorCamera();
        _lookEuler.setFromQuaternion(cam.quaternion, 'YXZ');
        flyYaw = _lookEuler.y;
        flyPitch = _lookEuler.x;
        targetFlyYaw = flyYaw;
        targetFlyPitch = flyPitch;
      };

      function syncOrthoFrustumFromDistance() {
        const dist = Math.max(1.5, editorCamera.position.distanceTo(orbit.target));
        const aspect = Math.max(0.2, editorCamera.aspect);
        const halfH = Math.max(1.2, dist * Math.tan((editorCamera.fov * 0.5) * DEG_TO_RAD));
        orthoCamera.left = -halfH * aspect;
        orthoCamera.right = halfH * aspect;
        orthoCamera.top = halfH;
        orthoCamera.bottom = -halfH;
        orthoCamera.updateProjectionMatrix();
      }

      syncCameraModeRef.current = () => {
        const activeEdCam = getEditorCamera();
        if (propsRef.current.projectionMode === 'ortho') {
          orthoCamera.position.copy(editorCamera.position);
          orthoCamera.quaternion.copy(editorCamera.quaternion);
          syncOrthoFrustumFromDistance();
        } else {
          editorCamera.position.copy(orthoCamera.position);
          editorCamera.lookAt(orbit.target);
        }
        if (orbit.object !== activeEdCam) {
          (orbit as unknown as { object: THREE.Camera }).object = activeEdCam;
          gizmoCtrl.setCamera(activeEdCam);
        }
        orbit.update();
        syncFlyAnglesFromCamera();
        gizmoCtrl.updateOrbitEnabled();
        requestRender();
      };

      focusSelectedRef.current = () => {
        const selId = propsRef.current.selectedId;
        if (!selId) return;
        const node = nodeMgr.nodeMap.get(selId);
        if (!node) return;
        node.group.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(node.mesh ?? node.group);
        const sphere = new THREE.Sphere();
        if (!box.isEmpty()) {
          box.getCenter(_worldBoxCenter);
          box.getBoundingSphere(sphere);
        } else {
          node.group.getWorldPosition(_worldBoxCenter);
          sphere.radius = 1.0;
        }
        const dist = computeFocusFramingDistance(sphere.radius, editorCamera.fov);
        _forward.subVectors(editorCamera.position, orbit.target);
        if (_forward.lengthSq() < 0.0001) _forward.set(0.6, 0.45, 0.7);
        _forward.normalize();
        if (isSoftwareGl) {
          orbit.target.copy(_worldBoxCenter);
          editorCamera.position.copy(_worldBoxCenter).addScaledVector(_forward, dist);
          orthoCamera.position.copy(editorCamera.position);
          syncOrthoFrustumFromDistance();
          orbit.update();
        } else {
          camTween.targetOrbit.copy(_worldBoxCenter);
          camTween.targetCamPos.copy(_worldBoxCenter).addScaledVector(_forward, dist);
          camTween.active = true;
        }
        requestRender();
      };

      applyCameraCommandRef.current = (cmd) => {
        if (cmd.type === 'frameAll') {
          const allBox = new THREE.Box3();
          for (const node of nodeMgr.nodeMap.values()) {
            if (node.mesh) {
              node.group.updateWorldMatrix(true, true);
              allBox.expandByObject(node.mesh);
            }
          }
          const sphere = new THREE.Sphere();
          if (!allBox.isEmpty()) {
            allBox.getCenter(_worldBoxCenter);
            allBox.getBoundingSphere(sphere);
          } else {
            _worldBoxCenter.set(0, 0.8, 0);
            sphere.radius = 6;
          }
          const dist = computeFocusFramingDistance(sphere.radius, editorCamera.fov);
          const pose = computeCardinalCameraPose(
            'reset',
            [_worldBoxCenter.x, _worldBoxCenter.y, _worldBoxCenter.z],
            dist,
          );
          if (isSoftwareGl) {
            orbit.target.set(...pose.target);
            editorCamera.position.set(
              pose.target[0] + dist * 0.58,
              pose.target[1] + dist * 0.42,
              pose.target[2] + dist * 0.72,
            );
            orthoCamera.position.copy(editorCamera.position);
            syncOrthoFrustumFromDistance();
            orbit.update();
          } else {
            camTween.targetOrbit.set(...pose.target);
            camTween.targetCamPos.set(
              pose.target[0] + dist * 0.58,
              pose.target[1] + dist * 0.42,
              pose.target[2] + dist * 0.72,
            );
            camTween.active = true;
          }
        } else {
          const dist = Math.max(4, editorCamera.position.distanceTo(orbit.target));
          const pose = computeCardinalCameraPose(
            cmd.view ?? 'reset',
            [orbit.target.x, orbit.target.y, orbit.target.z],
            dist,
          );
          if (isSoftwareGl) {
            orbit.target.set(...pose.target);
            editorCamera.position.set(...pose.position);
            orthoCamera.position.copy(editorCamera.position);
            syncOrthoFrustumFromDistance();
            orbit.update();
          } else {
            camTween.targetOrbit.set(...pose.target);
            camTween.targetCamPos.set(...pose.position);
            camTween.active = true;
          }
        }
        requestRender();
      };

      let downPos = { x: 0, y: 0 };
      let pointerDownInside = false;

      const onContextMenu = (e: Event) => e.preventDefault();
      pipeline.domElement.addEventListener('contextmenu', onContextMenu);

      const onPointerDown = (e: PointerEvent) => {
        camTween.active = false;
        audioRuntime.unlock();
        if (e.target !== pipeline.domElement) return;
        if (gizmoCtrl.isDragging || gizmoCtrl.transformControls.axis !== null) return;
        downPos = { x: e.clientX, y: e.clientY };
        pointerDownInside = true;
        lastLookClient = { x: e.clientX, y: e.clientY, valid: true };

        if (e.button === 2) {
          rightMouseHeld = true;
          if (propsRef.current.playState === 'edit') {
            syncFlyAnglesFromCamera();
            gizmoCtrl.updateOrbitEnabled();
            propsRef.current.onRightMouseChange?.(true);
            startFlyLoopIfNeeded();
          }
          return;
        }

        if (e.button === 0 && propsRef.current.playState === 'play' && runtimeSceneCopy) {
          const playCam = getActiveCamera();
          playCam.getWorldPosition(_focusPos);
          playCam.getWorldDirection(_forward);
          const camPosArr: [number, number, number] = [_focusPos.x, _focusPos.y, _focusPos.z];
          const camDirArr: [number, number, number] = [_forward.x, _forward.y, _forward.z];
          if (playerPhysState.grabbedEntityId) {
            throwGrabbedEntity(playerPhysState, runtimeSceneCopy, camDirArr, 24);
            sharedProceduralAudio.playThrow();
          } else {
            spawnPhysicsProjectile(
              runtimeSceneCopy,
              playerPhysState,
              activeProjectiles,
              camPosArr,
              camDirArr,
              generateUuidHex,
            );
            sharedProceduralAudio.playShoot(playerPhysState.activeAmmo);
            syncFullGraphAndSelection(runtimeSceneCopy);
          }
          setPlayHudSnapshot({
            active: true,
            grabbedEntityName: null,
            hoverTargetName: playerPhysState.hoverTargetName,
            activeAmmo: playerPhysState.activeAmmo,
            flashlightOn: playerPhysState.flashlightOn,
            shotsFired: playerPhysState.shotsFired,
            impactsTriggered: playerPhysState.impactsTriggered,
            holdDistance: playerPhysState.holdDistance,
          });
          return;
        }

        if (e.button === 0 && propsRef.current.navMode === 'fly' && !propsRef.current.terrainBrush?.enabled) {
          flyLookActive = true;
          syncFlyAnglesFromCamera();
          return;
        }

        if (
          e.button === 0 &&
          !e.altKey &&
          propsRef.current.terrainBrush?.enabled &&
          propsRef.current.playState === 'edit' &&
          propsRef.current.viewMode === 'scene'
        ) {
          if (terrainCtrl.raycastAndSculpt(e.clientX, e.clientY, true)) {
            terrainCtrl.isSculpting = true;
            gizmoCtrl.updateOrbitEnabled();
          }
        } else if (
          e.button === 0 &&
          !e.altKey &&
          propsRef.current.sculptModeActive &&
          propsRef.current.selectedId &&
          propsRef.current.playState === 'edit' &&
          propsRef.current.viewMode === 'scene'
        ) {
          const selNode = nodeMgr.nodeMap.get(propsRef.current.selectedId);
          const findFirstMesh = (root?: THREE.Object3D | null): THREE.Mesh | null => {
            let found: THREE.Mesh | null = null;
            root?.traverse((ch) => {
              if (!found && (ch as THREE.Mesh).isMesh) found = ch as THREE.Mesh;
            });
            return found;
          };
          const targetMesh = findFirstMesh(selNode?.mesh);
          if (targetMesh) {
            const rect = pipeline.domElement.getBoundingClientRect();
            pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointerNdc, getEditorCamera());
            const hits = raycaster.intersectObject(targetMesh, false);
            if (hits.length > 0 && hits[0].face) {
              meshSculptCtrl.beginStroke(targetMesh);
              const worldN = hits[0].face.normal
                .clone()
                .transformDirection(targetMesh.matrixWorld);
              meshSculptCtrl.applyPointerStroke({
                targetMesh,
                worldHitPoint: hits[0].point,
                worldHitNormal: worldN,
                brush: propsRef.current.sculptBrushKind ?? 'Inflate',
                symmetry: propsRef.current.sculptSymmetry ?? 'None',
                radius: propsRef.current.sculptRadius ?? 1.2,
                strength: propsRef.current.sculptStrength ?? 0.25,
              });
              gizmoCtrl.updateOrbitEnabled();
              requestRender();
            }
          }
        }
      };

      const applyFlyCameraOrientation = (yaw: number, pitch: number) => {
        _lookEuler.set(pitch, yaw, 0, 'YXZ');
        const cam = getEditorCamera();
        cam.quaternion.setFromEuler(_lookEuler);
        cam.getWorldDirection(_forward);
        const lookDist = Math.max(2, cam.position.distanceTo(orbit.target));
        orbit.target.copy(cam.position).addScaledVector(_forward, lookDist);
        orthoCamera.position.copy(editorCamera.position);
        orthoCamera.quaternion.copy(editorCamera.quaternion);
      };

      const onPointerMove = (e: PointerEvent) => {
        if (
          (rightMouseHeld || (propsRef.current.navMode === 'fly' && flyLookActive)) &&
          propsRef.current.playState === 'edit' &&
          propsRef.current.viewMode === 'scene'
        ) {
          const dx = lastLookClient.valid ? e.clientX - lastLookClient.x : 0;
          const dy = lastLookClient.valid ? e.clientY - lastLookClient.y : 0;
          lastLookClient = { x: e.clientX, y: e.clientY, valid: true };
          const nextAngles = applyMouseLookDelta(
            targetFlyYaw,
            targetFlyPitch,
            dx,
            dy,
            propsRef.current.navSettings,
          );
          targetFlyYaw = nextAngles.yaw;
          targetFlyPitch = nextAngles.pitch;

          if (isSoftwareGl || (propsRef.current.navSettings?.smoothing ?? 0.4) < 0.05) {
            flyYaw = targetFlyYaw;
            flyPitch = targetFlyPitch;
            applyFlyCameraOrientation(flyYaw, flyPitch);
            requestRender();
          } else {
            startFlyLoopIfNeeded();
          }
          return;
        }

        if (terrainCtrl.isSculpting) {
          terrainCtrl.raycastAndSculpt(e.clientX, e.clientY, true);
        } else if (propsRef.current.terrainBrush?.enabled && e.target === pipeline.domElement) {
          terrainCtrl.raycastAndSculpt(e.clientX, e.clientY, false);
        } else if (terrainCtrl.hideRing()) {
          requestRender();
        }

        if (
          propsRef.current.sculptModeActive &&
          propsRef.current.selectedId &&
          propsRef.current.playState === 'edit' &&
          propsRef.current.viewMode === 'scene' &&
          !propsRef.current.terrainBrush?.enabled
        ) {
          const selNode = nodeMgr.nodeMap.get(propsRef.current.selectedId);
          const findFirstMesh = (root?: THREE.Object3D | null): THREE.Mesh | null => {
            let found: THREE.Mesh | null = null;
            root?.traverse((ch) => {
              if (!found && (ch as THREE.Mesh).isMesh) found = ch as THREE.Mesh;
            });
            return found;
          };
          const resolvedMesh = findFirstMesh(selNode?.mesh);
          if (resolvedMesh && e.target === pipeline.domElement) {
            const rect = pipeline.domElement.getBoundingClientRect();
            if (rect.width > 1 && rect.height > 1) {
              pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
              pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
              raycaster.setFromCamera(pointerNdc, getEditorCamera());
              const hits = raycaster.intersectObject(resolvedMesh, false);
              if (hits.length > 0 && hits[0].face) {
                const worldN = hits[0].face.normal.clone().transformDirection(resolvedMesh.matrixWorld);
                meshSculptCtrl.updateCursor(
                  [hits[0].point.x, hits[0].point.y, hits[0].point.z],
                  [worldN.x, worldN.y, worldN.z],
                  propsRef.current.sculptRadius ?? 1.2,
                  true,
                );
                if (meshSculptCtrl.isActiveStroke()) {
                  meshSculptCtrl.applyPointerStroke({
                    targetMesh: resolvedMesh,
                    worldHitPoint: hits[0].point,
                    worldHitNormal: worldN,
                    brush: propsRef.current.sculptBrushKind ?? 'Inflate',
                    symmetry: propsRef.current.sculptSymmetry ?? 'None',
                    radius: propsRef.current.sculptRadius ?? 1.2,
                    strength: propsRef.current.sculptStrength ?? 0.25,
                  });
                }
                requestRender();
              } else {
                meshSculptCtrl.updateCursor(null, null, 1, false);
              }
            }
          }
        } else {
          meshSculptCtrl.updateCursor(null, null, 1, false);
        }

        if (
          propsRef.current.onCursorWorldMove &&
          e.target === pipeline.domElement &&
          propsRef.current.playState === 'edit' &&
          propsRef.current.viewMode === 'scene'
        ) {
          const rect = pipeline.domElement.getBoundingClientRect();
          if (rect.width > 1 && rect.height > 1) {
            pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointerNdc, getEditorCamera());
            const hits = raycaster.intersectObjects(nodeMgr.pickables, false);
            if (hits.length > 0) {
              const p = hits[0].point;
              propsRef.current.onCursorWorldMove([
                Number(p.x.toFixed(2)),
                Number(p.y.toFixed(2)),
                Number(p.z.toFixed(2)),
              ]);
            }
          }
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        if (e.button === 2) {
          rightMouseHeld = false;
          propsRef.current.onRightMouseChange?.(false);
          gizmoCtrl.updateOrbitEnabled();
        }
        if (e.button === 0 && flyLookActive) flyLookActive = false;

        if (terrainCtrl.isSculpting) {
          terrainCtrl.finishStroke();
          gizmoCtrl.updateOrbitEnabled();
          pointerDownInside = false;
          return;
        }

        if (meshSculptCtrl.isActiveStroke()) {
          meshSculptCtrl.endStroke();
          if (propsRef.current.selectedId && propsRef.current.onMeshSculptCommit) {
            const selNode = nodeMgr.nodeMap.get(propsRef.current.selectedId);
            const findFirstMesh = (root?: THREE.Object3D | null): THREE.Mesh | null => {
              let found: THREE.Mesh | null = null;
              root?.traverse((ch) => {
                if (!found && (ch as THREE.Mesh).isMesh) found = ch as THREE.Mesh;
              });
              return found;
            };
            const sculptedMesh = findFirstMesh(selNode?.mesh);
            const posAttr = sculptedMesh?.geometry?.getAttribute('position');
            if (posAttr) {
              propsRef.current.onMeshSculptCommit(
                propsRef.current.selectedId,
                Array.from(posAttr.array as Float32Array),
              );
            }
          }
          gizmoCtrl.updateOrbitEnabled();
          pointerDownInside = false;
          return;
        }

        const wasInside = pointerDownInside;
        pointerDownInside = false;
        if (!wasInside || propsRef.current.playState !== 'edit' || propsRef.current.viewMode === 'game') {
          return;
        }
        if (gizmoCtrl.isDragging || gizmoCtrl.transformControls.axis !== null) return;
        if (e.button !== 0 || e.altKey) return;
        const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
        if (dist > 4) return;

        const rect = pipeline.domElement.getBoundingClientRect();
        if (rect.width <= 1 || rect.height <= 1) return;
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

        raycaster.setFromCamera(pointerNdc, getEditorCamera());
        const hits = raycaster.intersectObjects(nodeMgr.pickables, false);

        if (propsRef.current.splineEditModeActive && propsRef.current.selectedId && propsRef.current.onSplinePointAdd) {
          let worldPt: [number, number, number] | null = null;
          if (hits.length > 0) {
            worldPt = [
              Number(hits[0].point.x.toFixed(2)),
              Number(hits[0].point.y.toFixed(2)),
              Number(hits[0].point.z.toFixed(2)),
            ];
          } else {
            const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
            const tmpHit = new THREE.Vector3();
            if (raycaster.ray.intersectPlane(groundPlane, tmpHit)) {
              worldPt = [Number(tmpHit.x.toFixed(2)), 0.05, Number(tmpHit.z.toFixed(2))];
            }
          }
          if (worldPt) {
            propsRef.current.onSplinePointAdd(propsRef.current.selectedId, worldPt);
            return;
          }
        }

        if (propsRef.current.greyboxFaceEditActive && propsRef.current.onGreyboxExtrude && hits.length > 0) {
          let obj: THREE.Object3D | null = hits[0].object;
          let hitEntityId: string | null = null;
          while (obj) {
            if (obj.userData?.entityId) {
              hitEntityId = String(obj.userData.entityId);
              break;
            }
            obj = obj.parent;
          }
          if (hitEntityId) {
            propsRef.current.onGreyboxExtrude(hitEntityId, e.shiftKey ? -0.5 : 0.5);
            return;
          }
        }

        if (propsRef.current.measureMode) {
          let pickedPt: THREE.Vector3 | null = null;
          if (hits.length > 0) {
            pickedPt = hits[0].point.clone();
          } else {
            const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
            const tmpHit = new THREE.Vector3();
            if (raycaster.ray.intersectPlane(groundPlane, tmpHit)) {
              pickedPt = tmpHit;
            }
          }
          if (pickedPt) {
            if (!measurePtA || (measurePtA && measurePtB)) {
              measurePtA = pickedPt;
              measurePtB = null;
              measureStartMarker.position.copy(measurePtA);
              measureStartMarker.visible = true;
              measureEndMarker.visible = false;
              measureLine.visible = false;
              setMeasureReadout(null);
            } else {
              measurePtB = pickedPt;
              measureEndMarker.position.copy(measurePtB);
              measureEndMarker.visible = true;
              const attr = measureLineGeo.getAttribute('position') as THREE.BufferAttribute;
              attr.setXYZ(0, measurePtA.x, measurePtA.y, measurePtA.z);
              attr.setXYZ(1, measurePtB.x, measurePtB.y, measurePtB.z);
              attr.needsUpdate = true;
              measureLine.visible = true;
              const dist = measurePtA.distanceTo(measurePtB);
              const dy = measurePtB.y - measurePtA.y;
              const horiz = Math.max(1e-5, Math.hypot(measurePtB.x - measurePtA.x, measurePtB.z - measurePtA.z));
              const slopeDeg = (Math.atan2(Math.abs(dy), horiz) * 180) / Math.PI;
              setMeasureReadout({
                dist: Number(dist.toFixed(2)),
                dy: Number(dy.toFixed(2)),
                slopeDeg: Number(slopeDeg.toFixed(1)),
              });
            }
            requestRender();
          }
          return;
        }

        const additive = e.ctrlKey || e.metaKey || e.shiftKey;
        const lockMask = propsRef.current.layerLockMask ?? 0;
        const unlockedHit = hits.find((h) => {
          const eid = h.object.userData.entityId as string | undefined;
          if (!eid) return false;
          const ent = propsRef.current.sceneDoc.entities.find((item) => item.id === eid);
          if (!ent) return false;
          if (ent.lockedInViewport) return false;
          const layerBit = 1 << ((ent.layerIndex ?? 0) & 31);
          return (lockMask & layerBit) === 0;
        });
        if (unlockedHit) {
          const hitEntityId = unlockedHit.object.userData.entityId as string | undefined;
          propsRef.current.onSelectEntity(hitEntityId ?? null, additive);
        } else if (!additive) {
          propsRef.current.onSelectEntity(null, false);
        }
      };

      viewportDropRef.current = (clientX, clientY, payload) => {
        const rect = pipeline.domElement.getBoundingClientRect();
        if (rect.width <= 1 || rect.height <= 1) return;
        pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, getEditorCamera());
        const hits = raycaster.intersectObjects(nodeMgr.pickables, false);
        let worldPosition: [number, number, number] = [0, 0.5, 0];
        let targetEntityId: string | null = null;
        if (hits.length > 0) {
          const p = hits[0].point;
          worldPosition = [Number(p.x.toFixed(2)), Number(p.y.toFixed(2)), Number(p.z.toFixed(2))];
          targetEntityId = (hits[0].object.userData.entityId as string | undefined) ?? null;
        } else {
          const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
          const intersection = new THREE.Vector3();
          if (raycaster.ray.intersectPlane(plane, intersection)) {
            worldPosition = [
              Number(intersection.x.toFixed(2)),
              0,
              Number(intersection.z.toFixed(2)),
            ];
          }
        }
        propsRef.current.onViewportAssetDrop?.({
          ...payload,
          worldPosition,
          targetEntityId,
        });
      };

      pipeline.domElement.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);

      const anyFlyKeyHeld = () =>
        keysHeld.w || keysHeld.a || keysHeld.s || keysHeld.d || keysHeld.q || keysHeld.e;

      const applyOneFlyStep = (dt: number) => {
        const cam = getEditorCamera();
        cam.getWorldDirection(_forward);
        _right.crossVectors(_forward, _up).normalize();
        flyVelocity = stepFlyVelocity(
          flyVelocity,
          [_forward.x, _forward.y, _forward.z],
          [_right.x, _right.y, _right.z],
          {
            forward: keysHeld.w,
            backward: keysHeld.s,
            left: keysHeld.a,
            right: keysHeld.d,
            up: keysHeld.e,
            down: keysHeld.q,
            sprint: keysHeld.shift,
            slow: keysHeld.ctrl,
          },
          propsRef.current.navSettings,
          dt,
        );
        const speedMag = Math.hypot(flyVelocity[0], flyVelocity[1], flyVelocity[2]);
        if (speedMag > 0.0001) {
          cam.position.x += flyVelocity[0] * dt;
          cam.position.y += flyVelocity[1] * dt;
          cam.position.z += flyVelocity[2] * dt;
          orbit.target.x += flyVelocity[0] * dt;
          orbit.target.y += flyVelocity[1] * dt;
          orbit.target.z += flyVelocity[2] * dt;
          editorCamera.position.copy(cam.position);
          orthoCamera.position.copy(cam.position);
          requestRender();
        }
        return speedMag;
      };

      const flyLoopTick = () => {
        flyLoopRaf = 0;
        if (disposed || propsRef.current.playState !== 'edit' || propsRef.current.viewMode !== 'scene') {
          flyVelocity = [0, 0, 0];
          flyYaw = targetFlyYaw;
          flyPitch = targetFlyPitch;
          return;
        }
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.002, (now - flyLastMs) / 1000));
        flyLastMs = now;

        const angStep = stepSmoothAngles(
          flyYaw,
          flyPitch,
          targetFlyYaw,
          targetFlyPitch,
          propsRef.current.navSettings?.smoothing ?? 0.4,
          dt,
        );
        if (!angStep.settled || angStep.yaw !== flyYaw || angStep.pitch !== flyPitch) {
          flyYaw = angStep.yaw;
          flyPitch = angStep.pitch;
          applyFlyCameraOrientation(flyYaw, flyPitch);
          requestRender();
        }

        const speedMag = applyOneFlyStep(dt);
        const inFly = rightMouseHeld || propsRef.current.navMode === 'fly';
        if (!isSoftwareGl && ((inFly && anyFlyKeyHeld()) || speedMag > 0.01 || !angStep.settled)) {
          flyLoopRaf = requestAnimationFrame(flyLoopTick);
        }
      };

      function startFlyLoopIfNeeded() {
        if (isSoftwareGl) {
          if (anyFlyKeyHeld()) applyOneFlyStep(0.035);
          return;
        }
        const needsAngle =
          Math.abs(targetFlyYaw - flyYaw) > 0.0001 || Math.abs(targetFlyPitch - flyPitch) > 0.0001;
        if (!flyLoopRaf && (((rightMouseHeld || propsRef.current.navMode === 'fly') && anyFlyKeyHeld()) || needsAngle)) {
          flyLastMs = performance.now();
          flyLoopRaf = requestAnimationFrame(flyLoopTick);
        }
      }

      const clearKeys = () => {
        sharedInputManager.clearAll();
        keysHeld.w = false;
        keysHeld.a = false;
        keysHeld.s = false;
        keysHeld.d = false;
        keysHeld.q = false;
        keysHeld.e = false;
        keysHeld.v = false;
        keysHeld.space = false;
        keysHeld.shift = false;
        keysHeld.ctrl = false;
        flyVelocity = [0, 0, 0];
        flyLookActive = false;
        if (flyLoopRaf) {
          cancelAnimationFrame(flyLoopRaf);
          flyLoopRaf = 0;
        }
        if (rightMouseHeld) {
          rightMouseHeld = false;
          propsRef.current.onRightMouseChange?.(false);
          gizmoCtrl.updateOrbitEnabled();
        }
      };

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          clearKeys();
          return;
        }
        if (shouldIgnoreEditorKeyTarget(e.target as HTMLElement | null)) return;
        sharedInputManager.handleKeyDown(e.code, e.repeat);
        if (e.code === 'KeyW') keysHeld.w = true;
        if (e.code === 'KeyA') keysHeld.a = true;
        if (e.code === 'KeyS') keysHeld.s = true;
        if (e.code === 'KeyD') keysHeld.d = true;
        if (e.code === 'KeyQ') keysHeld.q = true;
        if (e.code === 'KeyE') keysHeld.e = true;
        if (e.code === 'KeyV') keysHeld.v = true;
        if (e.code === 'Space') keysHeld.space = true;
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keysHeld.shift = true;
        if (e.code === 'ControlLeft' || e.code === 'ControlRight') keysHeld.ctrl = true;

        // Drop selected entity to surface (End key) in Edit Mode
        if (
          e.code === 'End' &&
          propsRef.current.playState === 'edit' &&
          propsRef.current.selectedId &&
          !e.repeat
        ) {
          const sel = propsRef.current.sceneDoc.entities.find((it) => it.id === propsRef.current.selectedId);
          if (sel) {
            const dropped = dropEntityToSurface(sel, propsRef.current.sceneDoc);
            propsRef.current.onTransformCommit(
              sel.id,
              dropped.transform.position,
              dropped.transform.rotation,
              dropped.transform.scale,
            );
            return;
          }
        }

        // Camera Bookmark Slots (Ctrl+1..9 save, Alt+1..9 recall)
        if (
          propsRef.current.playState === 'edit' &&
          e.code.startsWith('Digit') &&
          (e.ctrlKey || e.metaKey || e.altKey) &&
          !e.repeat
        ) {
          const slot = Number(e.code.replace('Digit', ''));
          if (slot >= 1 && slot <= 9) {
            e.preventDefault();
            applyBookmarkRefLocal(slot, e.ctrlKey || e.metaKey ? 'save' : 'recall');
            return;
          }
        }

        if (propsRef.current.playState === 'play' && runtimeSceneCopy && !e.repeat) {
          const inputBindings = sharedInputManager.getConfig().bindings;
          if (e.code === inputBindings.interact.primaryCode || e.code === inputBindings.interact.secondaryCode) {
            const playCam = getActiveCamera();
            playCam.getWorldPosition(_focusPos);
            playCam.getWorldDirection(_forward);
            const camPos: [number, number, number] = [_focusPos.x, _focusPos.y, _focusPos.z];
            const nearInteract = findNearestInteractable(runtimeSceneCopy, camPos);
            if (nearInteract && !playerPhysState.grabbedEntityId) {
              const playerActor =
                runtimeSceneCopy.entities.find((ent) => ent.active && ent.tag === 'Player') ??
                runtimeSceneCopy.entities.find((ent) => ent.active && ent.health?.enabled) ??
                null;
              const outcome = triggerInteractable(
                runtimeSceneCopy,
                nearInteract.entity.id,
                playerActor,
                gameplayState,
                propsRef.current.onSceneLoadRequest,
              );
              if (outcome.ok) {
                sharedProceduralAudio.playClick();
                propsRef.current.onConsoleLog?.('INFO', 'Interactable', outcome.message);
                syncFullGraphAndSelection(runtimeSceneCopy);
                return;
              }
            }
            const res = tryToggleGrabEntity(
              playerPhysState,
              runtimeSceneCopy,
              physicsWorld,
              camPos,
              [_forward.x, _forward.y, _forward.z],
            );
            sharedProceduralAudio.playGrab();
            setPlayHudSnapshot((prev) =>
              prev ? { ...prev, grabbedEntityName: res.grabbed ? res.entityName : null } : null,
            );
            return;
          }
          if (e.code === inputBindings.flashlight.primaryCode || e.code === inputBindings.flashlight.secondaryCode) {
            toggleFlashlightRef.current?.();
            return;
          }
          if (e.code === 'Digit1') {
            selectAmmoRef.current?.('HeavyIron');
            return;
          }
          if (e.code === 'Digit2') {
            selectAmmoRef.current?.('BouncyRubber');
            return;
          }
          if (e.code === 'Digit3') {
            selectAmmoRef.current?.('PlasmaOrb');
            return;
          }
        }

        if (
          propsRef.current.playState === 'edit' &&
          propsRef.current.viewMode === 'scene' &&
          (rightMouseHeld || propsRef.current.navMode === 'fly' || keysHeld.shift) &&
          anyFlyKeyHeld()
        ) {
          startFlyLoopIfNeeded();
        }
      };

      const onWheel = (e: WheelEvent) => {
        if (propsRef.current.playState === 'play' && playerPhysState.grabbedEntityId) {
          e.preventDefault();
          playerPhysState.holdDistance = clampHoldDistance(
            playerPhysState.holdDistance + (e.deltaY > 0 ? -0.45 : 0.45),
          );
        }
      };
      pipeline.domElement.addEventListener('wheel', onWheel, { passive: false });

      const onKeyUp = (e: KeyboardEvent) => {
        sharedInputManager.handleKeyUp(e.code);
        if (e.code === 'KeyW') keysHeld.w = false;
        if (e.code === 'KeyA') keysHeld.a = false;
        if (e.code === 'KeyS') keysHeld.s = false;
        if (e.code === 'KeyD') keysHeld.d = false;
        if (e.code === 'KeyQ') keysHeld.q = false;
        if (e.code === 'KeyE') keysHeld.e = false;
        if (e.code === 'KeyV') keysHeld.v = false;
        if (e.code === 'Space') keysHeld.space = false;
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keysHeld.shift = false;
        if (e.code === 'ControlLeft' || e.code === 'ControlRight') keysHeld.ctrl = false;
      };

      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', clearKeys);

      captureScreenshotRef.current = () => {
        if (disposed) return;
        renderNow();
        try {
          const dataUrl = pipeline.domElement.toDataURL('image/png');
          const a = document.createElement('a');
          a.href = dataUrl;
          a.download = `ORVEX_${Date.now()}.png`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          propsRef.current.onConsoleLog?.('INFO', 'Viewport', 'Captured high-resolution PNG screenshot.');
        } catch {
          propsRef.current.onConsoleLog?.('WARN', 'Viewport', 'PNG screenshot capture failed in current context.');
        }
      };

      const stopAndDownloadPlayblast = () => {
        if (playblastAutoStopTimer !== null) {
          window.clearTimeout(playblastAutoStopTimer);
          playblastAutoStopTimer = null;
        }
        playblastActiveRef.current = false;
        if (!disposed) setPlayblastActive(false);
        void playblastRecorder.stop().then((blob) => {
          if (blob && blob.size > 0) {
            downloadBlob(blob, `ORVEX_Playblast_${Date.now()}.webm`);
            propsRef.current.onConsoleLog?.(
              'INFO',
              'Playblast',
              `Saved WebM playblast (${(blob.size / (1024 * 1024)).toFixed(2)} MB).`,
            );
          } else {
            propsRef.current.onConsoleLog?.('WARN', 'Playblast', 'Playblast stopped with no recorded frames.');
          }
        });
      };

      togglePlayblastRef.current = () => {
        if (disposed) return;
        if (playblastRecorder.isRecording) {
          stopAndDownloadPlayblast();
          return;
        }
        const fps = Math.max(12, Math.min(60, propsRef.current.timelineFps ?? 30));
        const started = playblastRecorder.start(pipeline.domElement, fps);
        if (!started.ok) {
          propsRef.current.onConsoleLog?.('WARN', 'Playblast', started.error);
          return;
        }
        playblastActiveRef.current = true;
        setPlayblastActive(true);
        const spanSec = Math.max(
          1,
          Math.min(60, (propsRef.current.loopOut ?? 5) - (propsRef.current.loopIn ?? 0)),
        );
        playblastAutoStopTimer = window.setTimeout(() => {
          if (!disposed && playblastRecorder.isRecording) {
            stopAndDownloadPlayblast();
          }
        }, Math.round(spanSec * 1000));
        propsRef.current.onConsoleLog?.(
          'INFO',
          'Playblast',
          `Recording ${spanSec.toFixed(1)}s WebM @ ${fps} fps (${started.mime}).`,
        );
        requestRender();
      };

      exportGlbRef.current = (scope: 'selected' | 'scene') => {
        if (disposed) return;
        const activeDoc = propsRef.current.sceneDoc;
        const selId = propsRef.current.selectedId;
        const targets =
          scope === 'selected' && selId
            ? activeDoc.entities.filter((e) => e.id === selId)
            : activeDoc.entities.filter((e) => e.active);
        if (targets.length === 0) {
          propsRef.current.onConsoleLog?.('WARN', 'Export', 'No active 3D entity selected for GLB export.');
          return;
        }
        const prevDiag = shadingDiagRef.current;
        if (prevDiag !== 'Default') shadingDiagMgr.restore(threeScene, skyDome);
        setExportingGlb(true);
        const baseName =
          scope === 'selected' && targets[0]
            ? targets[0].name.replace(/[^\w-]/g, '_') || 'Entity'
            : activeDoc.sceneName.replace(/[^\w-]/g, '_') || 'ORVEX_Scene';
        void exportEntitiesToGlb({
          entities: targets,
          nodeMap: nodeMgr.nodeMap,
          filename: `${baseName}.glb`,
          fps: propsRef.current.timelineFps ?? 30,
        })
          .then((res) => {
            propsRef.current.onConsoleLog?.(
              'INFO',
              'Export',
              `Exported ${baseName}.glb (${(res.byteLength / 1024).toFixed(1)} KB, ${res.nodeCount} node(s), ${res.clipCount} clip(s)).`,
            );
          })
          .catch((err) => {
            propsRef.current.onConsoleLog?.(
              'ERROR',
              'Export',
              err instanceof Error ? err.message : 'GLB export failed.',
            );
          })
          .finally(() => {
            if (!disposed) {
              if (prevDiag !== 'Default') {
                shadingDiagMgr.apply(threeScene, skyDome, prevDiag, nodeMgr.nodeMap);
                requestRender();
              }
              setExportingGlb(false);
            }
          });
      };

      propsRef.current.onRegisterStudioBridge?.({
        requestGpuSnapshot: () => readGpuMemorySnapshot(renderer, animLodEvaluator.stats),
        purgeGpuCache: () => {
          const activeIds = new Set(propsRef.current.sceneDoc.entities.map((e) => e.id));
          const freedDiag = shadingDiagMgr.purgeUnusedCache();
          const freedLod = animLodEvaluator.prune(activeIds);
          if (typeof renderer.renderLists?.dispose === 'function') {
            renderer.renderLists.dispose();
          }
          requestRender();
          return freedDiag + freedLod;
        },
        captureEntityBones: (entityId: string) => nodeMgr.captureBoneRotations(entityId),
      });

      let lastWidth = width;
      let lastHeight = height;
      const resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(1, Math.floor(entry.contentRect.width));
          const h = Math.max(1, Math.floor(entry.contentRect.height));
          if (w === lastWidth && h === lastHeight) continue;
          lastWidth = w;
          lastHeight = h;
          editorCamera.aspect = w / h;
          editorCamera.updateProjectionMatrix();
          syncOrthoFrustumFromDistance();
          pipeline.setSize(w, h);
          renderNow();
        }
      });
      resizeObserver.observe(container);

      hotReloadAssetRef.current = (assetPath: string, timestamp: number) => {
        if (disposed) return;
        const activeDoc =
          propsRef.current.playState !== 'edit' && runtimeSceneCopy
            ? runtimeSceneCopy
            : propsRef.current.sceneDoc;
        const hideOverlays =
          propsRef.current.playState !== 'edit' || propsRef.current.viewMode === 'game';
        nodeMgr.invalidateAndHotReloadAsset(assetPath, timestamp, activeDoc, hideOverlays);
        const curHdri = activeDoc.environment?.environmentHdriPath?.trim() || '';
        if (curHdri && assetPath.toLowerCase().endsWith(curHdri.replace(/^Assets\//i, '').toLowerCase())) {
          hdriCacheBustToken = timestamp;
          activeHdriPathLoaded = '';
          loadingHdriPath = '';
        }
        renderNow();
      };

      syncFullGraphAndSelection(propsRef.current.sceneDoc);
      pipeline.compileScene(editorCamera);
      orbit.update();
      renderNow();

      cleanupMain = () => {
        unsubDirty();
        cancelPendingRender();
        cancelAnimationFrame(flyLoopRaf);
        audioRuntime.stop();
        resizeObserver.disconnect();
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', clearKeys);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        pipeline.domElement.removeEventListener('contextmenu', onContextMenu);
        pipeline.domElement.removeEventListener('pointerdown', onPointerDown);
        pipeline.domElement.removeEventListener('wheel', onWheel);

        nodeMgr.dispose();
        physicsBridge.dispose();
        gizmoCtrl.dispose();
        terrainCtrl.dispose();
        gpuClusteredCuller.dispose();
        gpuParticles.dispose();
        dynamicLightPool.dispose();
        lightOverlayMgr.dispose();
        collaboratorOverlayMgr.dispose();
        volumeOverlayMgr.dispose();
        voxelGiOverlayMgr.dispose();
        hitboxOverlayMgr.dispose();
        netGhostOverlayMgr.dispose();
        fluidOverlayMgr.dispose();
        colliderOverlayMgr.dispose();
        contactNormalsOverlayMgr.dispose();
        velocityOverlayMgr.dispose();
        navMeshOverlayMgr.dispose();
        aiSightConeOverlayMgr.dispose();
        jointOverlayMgr.dispose();
        vehicleSkidOverlay.dispose();
        trajectoryArcOverlay.dispose();
        impactDecalPool.dispose();
        surfaceDecalProjector.clear();
        secondaryCameraRig.dispose();
        reflectionProbeRig.dispose();
        meshSculptCtrl.dispose();
        vfxCurveEngine.clear();
        if (playblastAutoStopTimer !== null) {
          window.clearTimeout(playblastAutoStopTimer);
          playblastAutoStopTimer = null;
        }
        togglePlayblastRef.current = null;
        exportGlbRef.current = null;
        requestRenderRef.current = null;
        propsRef.current.onRegisterStudioBridge?.(null);
        onionSkinOverlayMgr.dispose();
        motionPathMgr.dispose();
        shadingDiagMgr.dispose();
        playblastRecorder.cleanup();
        animLodEvaluator.clear();
        studioExtrasMgr.dispose();
        gpuTimerProfiler.dispose();
        hwOcclusionMgr.dispose();
        debugOverdrawHeatmapMat.dispose();
        autoInstancing.dispose();
        planarWaterRefl.dispose();
        orbit.dispose();
        debugNormalMat.dispose();
        debugLightingMat.dispose();
        debugShadowMat.dispose();
        debugWireframeMat.dispose();
        debugDepthMat.dispose();
        debugMatcapMat.dispose();
        debugMatcapTex.dispose();
        debugZebraMat.dispose();
        cursor3DGroup.children.forEach((child) => {
          const ln = child as THREE.Line;
          ln.geometry.dispose();
          (ln.material as THREE.Material).dispose();
        });
        debugShadowCascadesMat.dispose();
        weatherField.dispose();
        emitterOverlay.dispose();
        navMeshVis.dispose();
        procTextures.dispose();
        debugRayGeo.dispose();
        debugRayMat.dispose();
        debugRayHitMesh.geometry.dispose();
        (debugRayHitMesh.material as THREE.Material).dispose();
        measureLineGeo.dispose();
        measureLineMat.dispose();
        measureMarkerGeo.dispose();
        measureMarkerMat.dispose();
        worldCanvasPlaneGeo.dispose();
        worldCanvasEdgesGeo.dispose();
        worldCanvasGizmoMat.dispose();
        skyGeo.dispose();
        skyShaderMat.dispose();
        skyGpuMat.dispose();
        iblGeo.dispose();
        iblMatGl.dispose();
        iblBasicMat.dispose();
        currentEnvTarget.dispose();
        pipeline.dispose();
        if (pipeline.domElement.parentNode === container) {
          container.removeChild(pipeline.domElement);
        }
      };
    };

    void bootstrap();

    return () => {
      disposed = true;
      cleanupMain?.();
    };
  }, [contextRetryToken]);

  useEffect(() => {
    syncSceneRef.current?.();
  }, [
    sceneDoc,
    selectedId,
    selectedIds,
    gizmoOp,
    gizmoSpace,
    showGrid,
    viewMode,
    effectiveOverlays,
    timelinePreviewTime,
    debugMode,
    snapSettings,
    remotePeers,
    localClientId,
    debugRay,
    netEngine,
    voxelBakeSignal,
    cameraSequencerCuts,
    isolatedEntityId,
    isolatedIds,
    layerVisibilityMask,
    layerLockMask,
    pivotMode,
    cursor3D,
    showMotionPath,
    shadingDiag,
    timelineFps,
    steppedInterval,
    animLodEnabled,
  ]);

  useEffect(() => {
    if (turntableEnabled || playblastActive) {
      requestRenderRef.current?.();
    }
  }, [turntableEnabled, playblastActive]);

  useEffect(() => {
    if (typeof simTimeScale === 'number') {
      setRuntimeTimeScaleRef.current?.(simTimeScale);
    }
  }, [simTimeScale]);

  useEffect(() => {
    if (!measureMode) {
      clearMeasureRef.current?.();
    }
  }, [measureMode]);

  useEffect(() => {
    syncCameraModeRef.current?.();
  }, [navMode, projectionMode, playState, viewMode]);

  useEffect(() => {
    if (cameraCommand && playState === 'edit') {
      applyCameraCommandRef.current?.(cameraCommand);
    }
  }, [cameraCommand, playState]);

  useEffect(() => {
    const prev = prevPlayStateRef.current;
    prevPlayStateRef.current = playState;
    if (prev === 'edit' && playState === 'play') {
      startPlayRef.current?.();
    } else if (prev === 'play' && playState === 'paused') {
      pausePlayRef.current?.();
    } else if (prev === 'paused' && playState === 'play') {
      resumePlayRef.current?.();
    } else if (prev !== 'edit' && playState === 'edit') {
      stopPlayRef.current?.();
    }
  }, [playState]);

  useEffect(() => {
    if (stepSignal > 0 && playState === 'paused') {
      stepOnceRef.current?.();
    }
  }, [stepSignal, playState]);

  useEffect(() => {
    if (rewindSignal > 0 && playState === 'paused') {
      rewindOnceRef.current?.();
    }
  }, [rewindSignal, playState]);

  useEffect(() => {
    if (focusSignal > 0 && playState === 'edit') {
      focusSelectedRef.current?.();
    }
  }, [focusSignal, playState]);

  useEffect(() => {
    if (screenshotSignal > 0) {
      captureScreenshotRef.current?.();
    }
  }, [screenshotSignal]);

  useEffect(() => {
    if (hotReloadSignal?.path) {
      hotReloadAssetRef.current?.(hotReloadSignal.path, hotReloadSignal.timestamp);
    }
  }, [hotReloadSignal]);

  const selectedEntity: EntityData | undefined = sceneDoc.entities.find(
    (e) => e.id === selectedId,
  );
  const envEval = evaluateEnvironment(clampEnvironmentSettings(sceneDoc.environment));
  const hasActiveUi = sceneDoc.entities.some(
    (e) => e.active && (e.uiCanvas?.enabled || e.uiElement?.enabled),
  );
  const showHudOverlay =
    viewMode === 'game' ||
    playState !== 'edit' ||
    (showUiOverlay !== false && hasActiveUi);

  const insetTop = hudInsets?.top ?? 10;
  const insetLeft = hudInsets?.left ?? 10;
  const insetRight = hudInsets?.right ?? 10;
  const insetBottom = hudInsets?.bottom ?? 10;

  return (
    <div
      className="relative flex-1 w-full h-full min-w-0 min-h-0 bg-zinc-950 overflow-hidden"
      onDragOver={(e) => {
        if (
          e.dataTransfer.types.includes('application/x-orvex-asset') ||
          e.dataTransfer.types.includes('text/plain')
        ) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (!dragHoverActive) setDragHoverActive(true);
        }
      }}
      onDragLeave={() => {
        if (dragHoverActive) setDragHoverActive(false);
      }}
      onDrop={(e) => {
        setDragHoverActive(false);
        const parsed = parseViewportDragPayload(e.dataTransfer);
        if (!parsed) return;
        e.preventDefault();
        viewportDropRef.current?.(e.clientX, e.clientY, parsed);
      }}
    >
      {/* Accessibility Colorblind SVG Matrix Definitions */}
      {colorblindMode !== 'None' && (
        <svg className="pointer-events-none absolute w-0 h-0" aria-hidden="true">
          <defs>
            <filter id="orvex-colorblind-filter">
              <feColorMatrix
                type="matrix"
                values={
                  colorblindMode === 'Protanopia'
                    ? '0.567 0.433 0 0 0  0.558 0.442 0 0 0  0 0.242 0.758 0 0  0 0 0 1 0'
                    : colorblindMode === 'Deuteranopia'
                      ? '0.625 0.375 0 0 0  0.7 0.3 0 0 0  0 0.3 0.7 0 0  0 0 0 1 0'
                      : '0.95 0.05 0 0 0  0 0.433 0.567 0 0  0 0.475 0.525 0 0  0 0 0 1 0'
                }
              />
            </filter>
          </defs>
        </svg>
      )}

      <div
        ref={mountRef}
        data-testid="viewport-canvas-mount"
        style={{
          filter:
            colorblindMode !== 'None'
              ? 'url(#orvex-colorblind-filter)'
              : photoModeOpen && photoMode.filterPreset === 'Noir'
                ? 'grayscale(1) contrast(1.18)'
                : photoModeOpen && photoMode.filterPreset === 'WarmCinema'
                  ? 'sepia(0.25) saturate(1.18)'
                  : undefined,
        }}
        className="w-full h-full"
      />

      {/* Safe-Frame Composition Guides */}
      {safeFrameGuide !== 'None' && (
        <svg
          data-testid="safe-frame-overlay"
          viewBox="0 0 1000 562"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full z-10"
        >
          {computeSafeFrameGuideLines(safeFrameGuide, 1000, 562).map((ln, idx) => (
            <line
              key={idx}
              x1={ln.x1}
              y1={ln.y1}
              x2={ln.x2}
              y2={ln.y2}
              stroke="rgba(255,255,255,0.35)"
              strokeWidth={1}
              strokeDasharray="4 4"
            />
          ))}
        </svg>
      )}

      {viewMode === 'scene' && <ViewportGateMask preset={gateMask} guide={gateGuide} />}

      {dragHoverActive && (
        <div className="pointer-events-none absolute inset-2 border border-dashed border-blue-500/70 bg-blue-500/5 z-20 flex items-center justify-center rounded-lg">
          <span className="px-3 py-1.5 unity-glass-bar rounded-md text-xs font-medium text-zinc-100">
            Drop asset into 3D scene
          </span>
        </div>
      )}

      {webglError && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-zinc-950 text-xs text-zinc-100 p-6">
          <div className="text-amber-300 font-semibold">{webglError}</div>
          <button
            type="button"
            onClick={() => {
              setWebglError(null);
              setContextRetryToken((t) => t + 1);
            }}
            className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs"
          >
            Reload Viewport Context
          </button>
        </div>
      )}

      <HUDCanvasOverlay
        entities={playState !== 'edit' && runtimeHudEntities ? runtimeHudEntities : sceneDoc.entities}
        visible={showHudOverlay || uiEditorActive}
        interactive={playState === 'play'}
        editMode={playState === 'edit'}
        uiEditorActive={playState === 'edit' && uiEditorActive}
        selectedId={selectedId}
        viewProjMatrix={viewProjMatrix}
        floatingPopups={floatingPopups}
        playHud={playState === 'play' ? playHudSnapshot : null}
        safeInsets={{
          top: insetTop + (playState === 'edit' && viewMode === 'scene' ? 72 : 38),
          left: insetLeft,
          right: insetRight,
          bottom: insetBottom + 28,
        }}
        devicePreviewPreset={devicePreviewPreset}
        safeAreaPreview={safeAreaPreview}
        showTouchControls={showTouchControls && playState === 'play'}
        onVirtualMove={(axis) => {
          virtualMoveRef.current = axis;
        }}
        onVirtualJump={() => {
          virtualJumpQueuedRef.current = true;
        }}
        onSelectAmmo={(kind) => selectAmmoRef.current?.(kind)}
        onToggleFlashlight={() => toggleFlashlightRef.current?.()}
        onSelectEntity={(id) => onSelectEntity(id, false)}
        onUpdateUiElementOffset={onUpdateUiElementOffset}
        onUpdateUiElementRect={onUpdateUiElementRect}
        onCreateUiWidget={onCreateUiWidget}
        onToggleUiEditor={onToggleUiEditor}
        onButtonClick={(entityId, methodName) => {
          if (playState === 'play') handleRuntimeUiButtonRef.current?.(entityId, methodName);
          onHudButtonClick?.(entityId, methodName);
        }}
        onUiValueChanged={(entityId, methodName, value) => {
          if (playState === 'play') handleRuntimeUiValueRef.current?.(entityId, methodName, value);
        }}
      />

      {/* Unified Non-Overlapping Top Scene Status & Overlay Bar */}
      <div
        style={{ top: `${insetTop}px`, left: `${insetLeft}px`, right: `${insetRight}px` }}
        className="pointer-events-none absolute flex flex-wrap items-start justify-between gap-2 z-10"
      >
        <div className="pointer-events-none flex items-center gap-2 px-2.5 py-1 unity-glass-bar rounded-md text-[11px] font-mono tabular-nums text-zinc-300 shadow-lg shrink-0">
          <span className="font-semibold text-zinc-100">
            {playState === 'edit'
              ? viewMode === 'game'
                ? 'GAME PREVIEW'
                : 'SCENE VIEW'
              : playState === 'paused'
              ? 'PAUSED'
              : 'PLAY MODE'}
          </span>
          <span className="text-zinc-600">·</span>
          <span>
            {playState !== 'edit' && runtimeHudTime
              ? `${formatTimeOfDay(runtimeHudTime.hours)} · ${runtimeHudTime.phase}`
              : `${formatTimeOfDay(sceneDoc.environment?.timeOfDayHours ?? 10.5)} · ${envEval.phaseName}`}
          </span>
          {playState === 'edit' && selectedEntity && viewMode === 'scene' && (
            <>
              <span className="text-zinc-600">·</span>
              <span style={{ color: 'var(--orvex-accent, #3b82f6)' }} className="font-semibold max-w-[140px] truncate">
                {selectedEntity.name}
              </span>
            </>
          )}
        </div>

        <div
          data-ui-capture="true"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5 ml-auto"
        >
          {playState === 'edit' && viewMode === 'scene' && (
            <div className="flex flex-wrap items-center gap-0.5 unity-glass-bar p-0.5 rounded-md text-[10px] font-medium shadow-lg">
              {(
                [
                  { key: 'showLightRanges', label: 'Ranges', testId: 'toggle-light-ranges' },
                  { key: 'showShadowFrustums', label: 'Frustum', testId: 'toggle-shadow-frustums' },
                  { key: 'showProbeGrid', label: 'Probes', testId: 'toggle-probe-grid' },
                  { key: 'showVolumes', label: 'Volumes', testId: 'toggle-pp-volumes' },
                  { key: 'showVoxelGi', label: 'VoxelGI', testId: 'toggle-voxel-gi' },
                  { key: 'showHitboxes', label: 'Hitboxes', testId: 'toggle-hitboxes' },
                  { key: 'showNetGhosts', label: 'NetGhosts', testId: 'toggle-net-ghosts' },
                  { key: 'showAudioZones', label: 'Audio', testId: 'toggle-audio-zones' },
                  { key: 'showNavMesh', label: 'NavMesh', testId: 'toggle-navmesh-overlay' },
                  { key: 'showWireframeColliders', label: 'Colliders', testId: 'toggle-wireframe-colliders' },
                  { key: 'showContactNormals', label: 'Contacts', testId: 'toggle-contact-normals' },
                  { key: 'showPhysicsVelocities', label: 'Vel', testId: 'toggle-physics-velocities' },
                  { key: 'showAiSightCones', label: 'AI Cones', testId: 'toggle-ai-sight-cones' },
                  { key: 'showOverdrawHeatmap', label: 'Overdraw', testId: 'toggle-overdraw-heatmap' },
                ] as const
              ).map((btn) => {
                const active = Boolean(effectiveOverlays[btn.key]);
                return (
                  <button
                    key={btn.key}
                    type="button"
                    data-testid={btn.testId}
                    onClick={() => toggleOverlay(btn.key)}
                    className={`px-1.5 py-0.5 rounded transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-zinc-700/80 text-white'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
              {xrSupported && (
                <button
                  type="button"
                  data-testid="toggle-webxr-btn"
                  onClick={() => xrToggleRef.current?.()}
                  className={`px-1.5 py-0.5 rounded transition-colors whitespace-nowrap shrink-0 ${
                    xrActive ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                  title="Enter / Exit WebXR Immersive VR Session"
                >
                  {xrActive ? 'Exit VR' : 'WebXR'}
                </button>
              )}
            </div>
          )}

          {playState === 'edit' && viewMode === 'scene' && (
            <div className="relative shrink-0">
              <button
                type="button"
                data-testid="viewport-studio-menu-btn"
                onClick={() => setStudioMenuOpen((o) => !o)}
                className={`flex items-center gap-1.5 px-2 py-1 rounded-md unity-glass-bar text-[10px] font-medium shadow-lg whitespace-nowrap shrink-0 transition-colors ${
                  studioMenuOpen ||
                  showMotionPath ||
                  shadingDiag !== 'Default' ||
                  turntableEnabled ||
                  gateMask !== 'Off' ||
                  gateGuide !== 'None' ||
                  playblastActive
                    ? 'text-white border-blue-500/50'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <span>Studio 3D</span>
                {playblastActive && <span className="font-mono text-red-400">REC</span>}
              </button>
              {studioMenuOpen && (
                <div
                  data-testid="viewport-studio-menu"
                  className="absolute right-0 top-full mt-1.5 w-60 rounded-md bg-[#18181b] border border-white/[0.12] shadow-2xl p-2.5 flex flex-col gap-2 text-[11px] text-zinc-200 z-40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Shading</span>
                    <select
                      data-testid="viewport-shading-diag-select"
                      value={shadingDiag}
                      onChange={(e) => setShadingDiag(e.target.value as ShadingDiagnosticMode)}
                      className="bg-[#09090b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-[11px] text-zinc-100"
                    >
                      {SHADING_DIAGNOSTIC_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Gate Mask</span>
                    <select
                      data-testid="viewport-gate-mask-select"
                      value={gateMask}
                      onChange={(e) => setGateMask(e.target.value as GateMaskPreset)}
                      className="bg-[#09090b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-[11px] text-zinc-100"
                    >
                      {GATE_MASK_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Guide</span>
                    <select
                      data-testid="viewport-gate-guide-select"
                      value={gateGuide}
                      onChange={(e) => setGateGuide(e.target.value as GateGuidePreset)}
                      className="bg-[#09090b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-[11px] text-zinc-100"
                    >
                      {GATE_GUIDE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/[0.08]">
                    <button
                      type="button"
                      data-testid="toggle-motion-path-btn"
                      onClick={() => setShowMotionPath((v) => !v)}
                      className={`px-2 py-1 rounded-sm border text-[10px] font-medium whitespace-nowrap ${
                        showMotionPath
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'bg-[#27272a] border-white/[0.08] text-zinc-300 hover:text-white'
                      }`}
                    >
                      Motion Path
                    </button>
                    <button
                      type="button"
                      data-testid="toggle-turntable-btn"
                      onClick={() => setTurntableEnabled((v) => !v)}
                      className={`px-2 py-1 rounded-sm border text-[10px] font-medium whitespace-nowrap ${
                        turntableEnabled
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'bg-[#27272a] border-white/[0.08] text-zinc-300 hover:text-white'
                      }`}
                    >
                      Turntable 360°
                    </button>
                  </div>

                  <div className="flex flex-col gap-1.5 pt-1 border-t border-white/[0.08]">
                    <button
                      type="button"
                      data-testid="viewport-playblast-btn"
                      onClick={() => togglePlayblastRef.current?.()}
                      className={`w-full px-2 py-1 rounded-sm border text-[10px] font-medium whitespace-nowrap ${
                        playblastActive
                          ? 'bg-red-700 border-red-500 text-white'
                          : 'bg-[#27272a] border-white/[0.08] text-zinc-200 hover:bg-[#3f3f46]'
                      }`}
                    >
                      {playblastActive
                        ? 'Stop & Save Playblast (.webm)'
                        : `Playblast WebM (${Math.max(1, loopOut - loopIn).toFixed(1)}s)`}
                    </button>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        data-testid="export-glb-selected-btn"
                        disabled={exportingGlb || !selectedId}
                        onClick={() => exportGlbRef.current?.('selected')}
                        className="px-2 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-zinc-200 disabled:opacity-40 whitespace-nowrap"
                      >
                        {exportingGlb ? 'Exporting...' : 'GLB Selected'}
                      </button>
                      <button
                        type="button"
                        data-testid="export-glb-scene-btn"
                        disabled={exportingGlb}
                        onClick={() => exportGlbRef.current?.('scene')}
                        className="px-2 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-zinc-200 disabled:opacity-40 whitespace-nowrap"
                      >
                        {exportingGlb ? 'Exporting...' : 'GLB Scene'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {playState === 'edit' && viewMode === 'scene' && measureMode && (
            <div
              data-testid="measure-readout-bar"
              className="flex items-center gap-2 px-2 py-1 rounded-md bg-zinc-900/95 border border-amber-500/40 text-[10px] font-mono tabular-nums text-amber-200 shadow-lg shrink-0"
            >
              <span>
                {measureReadout
                  ? `Dist: ${measureReadout.dist.toFixed(2)}m · ΔY: ${measureReadout.dy >= 0 ? '+' : ''}${measureReadout.dy.toFixed(2)}m · Slope: ${measureReadout.slopeDeg.toFixed(1)}°`
                  : 'Measure: Click 2 points in 3D Scene'}
              </span>
              {measureReadout && (
                <button
                  type="button"
                  onClick={() => clearMeasureRef.current?.()}
                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                >
                  Clear
                </button>
              )}
            </div>
          )}

          {playState !== 'edit' && (
            <div
              data-testid="play-runtime-controls"
              className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-zinc-900/95 border border-white/10 text-[10px] font-mono tabular-nums shadow-lg shrink-0"
            >
              <span className="text-zinc-400">Speed</span>
              {([0.1, 0.25, 0.5, 1.0, 1.5] as const).map((ts) => (
                <button
                  key={ts}
                  type="button"
                  onClick={() => setRuntimeTimeScaleRef.current?.(ts)}
                  className={`px-1.5 py-0.5 rounded transition-colors ${
                    Math.abs(runtimeTimeScale - ts) < 0.04
                      ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50'
                      : 'text-zinc-400 hover:text-white bg-zinc-800'
                  }`}
                  title={`Set runtime TimeScale to ${ts}x`}
                >
                  {ts}x
                </button>
              ))}
              <span className="text-zinc-700">|</span>
              <span className="text-zinc-400">Slots</span>
              {([1, 2, 3] as const).map((slotIdx) => {
                const hasData = savedSlotIndices.includes(slotIdx);
                return (
                  <div key={slotIdx} className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => quickSaveSlotRef.current?.(slotIdx)}
                      className="px-1 py-0.5 rounded bg-zinc-800 hover:bg-emerald-600/30 text-emerald-300"
                      title={`Quick Save to Slot ${slotIdx}`}
                    >
                      S{slotIdx}
                    </button>
                    <button
                      type="button"
                      disabled={!hasData}
                      onClick={() => quickLoadSlotRef.current?.(slotIdx)}
                      className="px-1 py-0.5 rounded bg-zinc-800 hover:bg-sky-600/30 disabled:opacity-35 text-sky-300"
                      title={hasData ? `Quick Load Slot ${slotIdx}` : `Slot ${slotIdx} empty`}
                    >
                      L{slotIdx}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div
            data-testid="viewport-perf-hud"
            className="pointer-events-none flex items-center gap-1.5 px-2 h-[22px] studio-viewport-pill rounded-[3px] text-[10px] font-mono tabular-nums text-zinc-400 shrink-0"
          >
            <span className="text-zinc-200 font-medium">{perfHud.backendLabel}</span>
            <span className="text-zinc-600">·</span>
            <span className="text-zinc-100 font-semibold">{perfHud.fps} FPS</span>
            <span className="text-zinc-600">·</span>
            <span>{perfHud.frameMs}ms</span>
            <span className="text-zinc-600">·</span>
            <span>
              Lights {perfHud.activeLights}/{perfHud.totalLights}
            </span>
            <span className="text-zinc-600">·</span>
            <span className={perfHud.shadowCache === 'LIVE' ? 'text-[#22a559]' : 'text-zinc-500'}>
              {perfHud.shadowCache}
            </span>
          </div>
        </div>
      </div>

      <div
        style={{ bottom: `${insetBottom}px`, left: `${insetLeft}px` }}
        className="pointer-events-none absolute px-2 h-[22px] flex items-center studio-viewport-pill rounded-[3px] text-[10px] text-zinc-400 z-10"
      >
        {playState === 'play'
          ? 'Play Mode · WASD + Shift Move · Space Jump · Real-Time C# + Rapier3D'
          : viewMode === 'game'
          ? 'Game Camera Preview · Switch to Scene View to orbit/edit'
          : terrainBrush?.enabled
          ? `Terrain Brush (${terrainBrush.mode}) · LMB Drag · Fly: RMB+WASD · Ctrl+Z Undo`
          : navMode === 'fly'
          ? `Fly (${projectionMode.toUpperCase()}) · LMB Look · WASD/QE · Shift Sprint · F Focus`
          : `Orbit (${projectionMode.toUpperCase()}) · LMB Orbit · RMB+WASD Fly · Ctrl+Space Drawer · F Focus`}
      </div>

      {playState === 'edit' && viewMode === 'scene' && quadSplitView && (
        <div
          data-testid="quad-split-overlay"
          className="pointer-events-none absolute inset-0 z-10 grid grid-cols-2 grid-rows-2"
        >
          <div className="border-r border-b border-white/15 p-2 flex items-start">
            <span className="px-1.5 py-0.5 rounded bg-black/55 text-[10px] font-mono text-sky-300 border border-white/10">
              Perspective
            </span>
          </div>
          <div className="border-b border-white/15 p-2 flex items-start">
            <span className="px-1.5 py-0.5 rounded bg-black/55 text-[10px] font-mono text-emerald-300 border border-white/10">
              Top (Ortho)
            </span>
          </div>
          <div className="border-r border-white/15 p-2 flex items-start">
            <span className="px-1.5 py-0.5 rounded bg-black/55 text-[10px] font-mono text-amber-300 border border-white/10">
              Front (Ortho)
            </span>
          </div>
          <div className="p-2 flex items-start">
            <span className="px-1.5 py-0.5 rounded bg-black/55 text-[10px] font-mono text-violet-300 border border-white/10">
              Right (Ortho)
            </span>
          </div>
        </div>
      )}

      {showTelemetryHeatmap && (
        <div
          data-testid="telemetry-heatmap-indicator"
          style={{ bottom: `${insetBottom + 28}px`, left: `${insetLeft}px` }}
          className="pointer-events-none absolute z-10 px-2.5 py-1 rounded-md bg-zinc-950/90 border border-amber-500/40 text-[10px] font-mono tabular-nums text-amber-300"
        >
          Telemetry Heatmap Overlay Active · Deaths / Stuck / FPS Bins
        </div>
      )}

      {photoModeOpen && (
        <div
          data-testid="photo-mode-studio-overlay"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{ bottom: `${insetBottom + 30}px` }}
          className="pointer-events-auto absolute left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-3 py-2 rounded-lg bg-zinc-950/95 border border-white/15 shadow-2xl text-[11px]"
        >
          <span className="font-semibold text-zinc-100 whitespace-nowrap">Photo Mode</span>
          <label className="flex items-center gap-1.5 text-zinc-300 whitespace-nowrap">
            <span>f/{photoMode.apertureFStop.toFixed(1)}</span>
            <input
              type="range"
              min={1.4}
              max={16}
              step={0.2}
              value={photoMode.apertureFStop}
              onChange={(e) => setPhotoMode((p) => ({ ...p, apertureFStop: Number(e.target.value) }))}
              className="w-20"
            />
          </label>
          <span className="font-mono tabular-nums text-zinc-400 whitespace-nowrap">
            Bokeh {computePhotoModeBokehRadiusPx(photoMode.apertureFStop, photoMode.focusDistanceM, 14)}px
          </span>
          <select
            value={photoMode.filterPreset}
            onChange={(e) =>
              setPhotoMode((p) => ({ ...p, filterPreset: e.target.value as PhotoModeSettings['filterPreset'] }))
            }
            className="px-2 py-0.5 rounded bg-zinc-900 border border-white/10 text-[11px]"
          >
            <option value="None">Natural</option>
            <option value="Noir">Noir</option>
            <option value="WarmCinema">Warm Cinema</option>
          </select>
          <button
            type="button"
            onClick={() => captureScreenshotRef.current?.()}
            className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium whitespace-nowrap"
          >
            Capture PNG
          </button>
          <button
            type="button"
            onClick={() => onClosePhotoMode?.()}
            className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 whitespace-nowrap"
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
};
