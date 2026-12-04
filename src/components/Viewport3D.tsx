import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { AnimationSystem, evaluateCameraSequencer } from '../engine/animation';
import {
  ReplayRingBuffer,
  SoftBodyState,
  computeAutoLodIndex,
  stepSoftBodyVolume,
  stepVehicleSuspension,
} from '../engine/advancedSystems';
import { OrvexAudioRuntime } from '../engine/audio';
import { CSharpRuntime } from '../engine/csharpRuntime';
import {
  advanceEnvironment,
  clampEnvironmentSettings,
  computeCascadeSplits,
  evaluateEnvironment,
  formatTimeOfDay,
  getActiveLightBudget,
  resolveLightColor,
} from '../engine/environment';
import {
  ShadowCacheController,
  cullLightsClustered,
  scaleShadowResolutionByDistance,
} from '../engine/lightCulling';
import { compileShaderGraph } from '../engine/shaderGraph';
import { SphFluidSolver } from '../engine/fluidSolver';
import { buildBasePrimitiveGeometry, generateAutoLodChain } from '../engine/meshLod';
import { NetEntitySnapshot, ReplicationGraphEngine } from '../engine/netcode';
import {
  HitboxOverlapEvent,
  PhysicsWorld,
  ShapeCastKind,
  evaluateHitboxHurtboxOverlaps,
  initRapierPhysics,
} from '../engine/physicsWorld';
import { evaluatePostProcessVolumes } from '../engine/postProcessVolumes';
import { FixedTimeAccumulator, cloneScene, generateUuidHex } from '../engine/sceneOps';
import { computeSurfaceMagnetPose } from '../engine/csgBuilder';
import {
  ActiveProjectile,
  PhysicsGrabState,
  ProjectileAmmoKind,
  applyRadialExplosionImpulse,
  clampHoldDistance,
  createInitialPlayerPhysicsState,
  findGrabbableTarget,
  spawnPhysicsProjectile,
  stepPhysicsGrabber,
  throwGrabbedEntity,
  tryToggleGrabEntity,
} from '../engine/playerPhysicsRig';
import { sharedProceduralAudio } from '../engine/proceduralAudio';
import type { FloatingDamagePopup } from '../engine/uiLayout';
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
} from '../engine/cameraNav';
import { findMaterialPreset } from '../engine/materialPresets';
import {
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  TerrainBrushSettings,
  applyFoliageBrush,
  applyTerrainBrush,
  applyTerrainSplatBrush,
  createInitialTerrainHeightmap,
  createInitialTerrainSplatmap,
} from '../engine/terrainBrush';
import { stepNavMeshAgents } from '../engine/navMesh';
import {
  VoxelGiCell,
  VoxelGiGrid,
  bakeVoxelGiGrid,
  extractVoxelGiCells,
  sampleVoxelGiAt,
} from '../engine/voxelGi';
import {
  CollaboratorPeer,
  EntityData,
  EnvironmentPhase,
  EnvironmentState,
  GizmoOperation,
  GizmoSpace,
  PlayState,
  PrimitiveMeshType,
  SceneDocument,
  TerrainFoliageInstance,
  ViewMode,
  ViewportDebugMode,
  ViewportTelemetry,
} from '../engine/types';
import {
  CollaboratorOverlayManager,
  DebugShapeCastRenderInfo,
  DynamicLightPool,
  Fluid3DOverlayManager,
  HitboxOverlayManager,
  LightOverlayManager,
  LightingPostShader,
  NetcodeGhostOverlayManager,
  OverlayVisibilityFlags,
  PostProcessVolumeOverlayManager,
  VoxelGiOverlayManager,
  evaluateLightProbeGiContribution,
  resolveThreeToneMapping,
} from '../renderer/lightingOverlays';
import {
  EmitterParticlesOverlay,
  NavMeshOverlayVisualizer,
  TerrainFoliageRenderer,
  WeatherParticleField,
  buildClothBannerAssembly,
  buildHeroExplorerGroup,
  buildSentinelBeaconGroup,
  buildTerrainGeometry,
  createProceduralSurfaceTextures,
  createWaterShaderMaterial,
  syncWaterUniforms,
  updateClothBannerGeometry,
  updateTerrainGeometryHeights,
} from '../renderer/waterTerrainWeather';
import { HUDCanvasOverlay, PlayModeHudSnapshot } from './HUDCanvasOverlay';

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
  screenshotSignal?: number;
  onUpdateUiElementOffset?: (entityId: string, nextOffset: [number, number]) => void;
  onAudioRuntimeReady?: (audio: OrvexAudioRuntime) => void;
  onSceneLoadRequest?: (sceneTarget: string) => void;
}

function resolveProjectAssetUrl(rawPath?: string): string {
  if (!rawPath) return '';
  if (/^(https?:|data:|blob:|\/)/i.test(rawPath)) return rawPath;
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const rel = normalized.startsWith('Assets/') ? normalized.slice(7) : normalized;
  return '/project-assets/' + rel.split('/').map(encodeURIComponent).join('/');
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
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

  // Clean starless moon disk & subtle atmospheric glow when sun is below horizon
  vec3 moonDir = normalize(vec3(-sDir.x, max(0.22, -sDir.y), -sDir.z));
  float moonCos = max(dot(dir, moonDir), 0.0);
  float nightMask = 1.0 - dayMask;
  col += vec3(0.45, 0.60, 0.90) * (pow(moonCos, 16.0) * 0.1 + smoothstep(0.9988, 0.9996, moonCos) * 0.55) * nightMask;

  vec2 windVec = normalize(uWindDir + vec2(0.0001, 0.0001));
  vec2 windDrift = windVec * (uTime * 0.018 * uCloudSpeed);

  // Layer 1: High-altitude wispy Cirrus cloud stratum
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

  // Layer 2: Volumetric Cumulus layer with Beer-Lambert self-shadowing & Mie silver lining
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
  screenshotSignal = 0,
  onUpdateUiElementOffset,
  onAudioRuntimeReady,
  onSceneLoadRequest,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [dragHoverActive, setDragHoverActive] = useState(false);
  const [xrSupported, setXrSupported] = useState(false);
  const [xrActive, setXrActive] = useState(false);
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
  const [perfHud, setPerfHud] = useState<{
    fps: number;
    frameMs: number;
    activeLights: number;
    totalLights: number;
    activeClusters: number;
    shadowCache: 'CACHED' | 'LIVE' | 'OFF';
  }>({
    fps: 60,
    frameMs: 16.6,
    activeLights: 0,
    totalLights: 0,
    activeClusters: 0,
    shadowCache: 'LIVE',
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
    overlayFlags: effectiveOverlays,
    navSettings: effectiveNavSettings,
    navMode,
    projectionMode,
    terrainBrush,
    debugMode,
    snapSettings,
    onTerrainHeightmapChange,
    onTerrainSplatChange,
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
    overlayFlags: effectiveOverlays,
    navSettings: effectiveNavSettings,
    navMode,
    projectionMode,
    terrainBrush,
    debugMode,
    snapSettings,
    onTerrainHeightmapChange,
    onTerrainSplatChange,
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
  };

  const syncSceneRef = useRef<(() => void) | null>(null);
  const startPlayRef = useRef<(() => void) | null>(null);
  const pausePlayRef = useRef<(() => void) | null>(null);
  const resumePlayRef = useRef<(() => void) | null>(null);
  const stepOnceRef = useRef<(() => void) | null>(null);
  const rewindOnceRef = useRef<(() => void) | null>(null);
  const xrToggleRef = useRef<(() => void) | null>(null);
  const stopPlayRef = useRef<(() => void) | null>(null);
  const focusSelectedRef = useRef<(() => void) | null>(null);
  const applyCameraCommandRef = useRef<((cmd: { type: 'view' | 'frameAll'; view?: CardinalCameraView }) => void) | null>(null);
  const syncCameraModeRef = useRef<(() => void) | null>(null);
  const captureScreenshotRef = useRef<(() => void) | null>(null);
  const selectAmmoRef = useRef<((kind: ProjectileAmmoKind) => void) | null>(null);
  const toggleFlashlightRef = useRef<(() => void) | null>(null);
  const viewportDropRef = useRef<
    ((clientX: number, clientY: number, payload: { type: string; path: string; name: string }) => void) | null
  >(null);
  const prevPlayStateRef = useRef<PlayState>('edit');

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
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

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL2 context unavailable in this browser.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL context lost. Reload viewport to restore.');
    };
    const onContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const threeScene = new THREE.Scene();
    threeScene.background = new THREE.Color(0x14171d);
    const sceneFog = new THREE.FogExp2(0x587490, 0.011);
    threeScene.fog = sceneFog;

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    // Procedural HDR sky + sun + ground bounce scene for physically grounded PMREM IBL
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
    const iblMat = new THREE.ShaderMaterial({
      uniforms: iblUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uSkyZenith;
        uniform vec3 uSkyHorizon;
        uniform vec3 uEquatorColor;
        uniform vec3 uGroundColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunIntensity;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float y = d.y;
          vec3 horizon = mix(uSkyHorizon, uEquatorColor, 0.45);
          vec3 col = y >= 0.0
            ? mix(horizon, uSkyZenith, pow(y, 0.55))
            : mix(horizon * 0.75, uGroundColor, pow(-y, 0.55));
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          float sunLobe = pow(sunDot, 28.0) * 1.4 + smoothstep(0.992, 0.999, sunDot) * 4.5;
          col += uSunColor * sunLobe * clamp(uSunIntensity * 0.55, 0.15, 2.2);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    iblScene.add(new THREE.Mesh(iblGeo, iblMat));

    let currentEnvTarget: THREE.WebGLRenderTarget = pmrem.fromScene(iblScene, 0.03);
    threeScene.environment = currentEnvTarget.texture;
    let activeHdriPathLoaded = '';
    let loadingHdriPath = '';
    let lastPmremRegenMs = 0;
    let lastPmremSkySig = '';

    void initRapierPhysics();

    const procTextures = createProceduralSurfaceTextures();

    const glContext = renderer.getContext() as WebGL2RenderingContext;
    const supportsHalfFloat = Boolean(
      glContext &&
        (glContext.getExtension('EXT_color_buffer_half_float') ||
          glContext.getExtension('EXT_color_buffer_float')),
    );
    const webglBackendLabel = (() => {
      try {
        const dbg = glContext.getExtension('WEBGL_debug_renderer_info');
        const raw = dbg
          ? String(glContext.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
          : String(glContext.getParameter(glContext.RENDERER));
        return raw.slice(0, 48);
      } catch {
        return isSoftwareGl ? 'Software WebGL2' : 'WebGL2 Hardware';
      }
    })();

    // HDR + SSAO + Bloom + RCAS Sharpening + AA Post-Processing Pipeline (GPU hardware)
    let composer: EffectComposer | null = null;
    let renderPass: RenderPass | null = null;
    let ssaoPass: SSAOPass | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let colorGradingPass: ShaderPass | null = null;
    let smaaPass: SMAAPass | null = null;
    let outputPass: OutputPass | null = null;
    let fxaaPass: FXAAPass | null = null;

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

    if (!isSoftwareGl) {
      const hdrRenderTarget = new THREE.WebGLRenderTarget(width, height, {
        type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
      composer = new EffectComposer(renderer, hdrRenderTarget);
      renderPass = new RenderPass(threeScene, editorCamera);
      ssaoPass = new SSAOPass(threeScene, editorCamera, width, height, 24);
      ssaoPass.minDistance = 0.001;
      ssaoPass.maxDistance = 0.07;
      ssaoPass.kernelRadius = 6;
      ssaoPass.ssaoMaterial.uniforms.uAoIntensity = { value: 0.52 };
      ssaoPass.ssaoMaterial.fragmentShader = ssaoPass.ssaoMaterial.fragmentShader
        .replace('uniform float maxDistance;', 'uniform float maxDistance;\nuniform float uAoIntensity;')
        .replace(
          'occlusion = clamp( occlusion / float( KERNEL_SIZE ), 0.0, 1.0 );',
          'occlusion = clamp( ( occlusion / float( KERNEL_SIZE ) ) * uAoIntensity, 0.0, 1.0 );',
        );
      ssaoPass.ssaoMaterial.needsUpdate = true;

      bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.07, 0.36, 1.58);
      colorGradingPass = new ShaderPass(LightingPostShader);
      smaaPass = new SMAAPass();
      outputPass = new OutputPass();
      fxaaPass = new FXAAPass();
      composer.addPass(renderPass);
      composer.addPass(ssaoPass);
      composer.addPass(bloomPass);
      composer.addPass(colorGradingPass);
      composer.addPass(outputPass);
      composer.addPass(smaaPass);
      composer.addPass(fxaaPass);
    }

    // Shared debug override materials for fast zero-allocation Viewport Debug View modes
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
    const savedMaterialMap = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    const tempDebugMats: THREE.Material[] = [];
    let currentRenderScale = 1.0;
    let adaptiveExposureEv = 1.02;
    let lastShadowMapType: THREE.ShadowMapType = renderer.shadowMap.type;

    // Procedural Atmospheric Sky + Moving Volumetric Clouds (Zero Night Stars)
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
    const skyMat = new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.renderOrder = -100;
    skyDome.frustumCulled = false;
    threeScene.add(skyDome);

    // Dynamic GI Hemisphere + Dual-Cascade Shadow Sun Rigs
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

    // Secondary outer cascade sun rig for crisp mid/far daylight coverage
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

    const sphFluidSolver = new SphFluidSolver();
    const fallbackNetEngine = new ReplicationGraphEngine();
    let cachedVoxelGiGrid: VoxelGiGrid | null = null;
    let cachedVoxelGiCells: VoxelGiCell[] = [];
    let lastVoxelSig = '';
    let lastBakeSignalSeen = -1;

    const shadowCache = new ShadowCacheController();

    // Editor Grid with soft opacity & depth bias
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

    // Weather + Physics Particle Overlay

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

    // Controls: attach TransformControls BEFORE OrbitControls so gizmo axis handles intercept pointerdown first
    const transformControls = new TransformControls(editorCamera, renderer.domElement);
    const gizmoHelper = transformControls.getHelper();
    threeScene.add(gizmoHelper);

    const orbit = new OrbitControls(editorCamera, renderer.domElement);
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

    const replayBuffer = new ReplayRingBuffer(240);
    let replaySampleTick = 0;
    const softBodyStates = new Map<string, SoftBodyState>();
    const vehicleSpeeds = new Map<string, number>();

    // Interactive Play Mode Rig: Flashlight + Physics Grabber + Projectiles + Floating Popups
    const playerFlashlight = new THREE.SpotLight(0xfff1d6, 0, 32, Math.PI / 5.2, 0.45, 1.35);
    const playerFlashlightTarget = new THREE.Object3D();
    playerFlashlight.visible = false;
    threeScene.add(playerFlashlight);
    threeScene.add(playerFlashlightTarget);
    playerFlashlight.target = playerFlashlightTarget;

    let playerPhysState: PhysicsGrabState = createInitialPlayerPhysicsState();
    let activeProjectiles: ActiveProjectile[] = [];
    let activePopups: FloatingDamagePopup[] = [];
    const _vpMat = new THREE.Matrix4();

    selectAmmoRef.current = (kind: ProjectileAmmoKind) => {
      playerPhysState.activeAmmo = kind;
      sharedProceduralAudio.playClick();
      setPlayHudSnapshot((prev) =>
        prev ? { ...prev, activeAmmo: kind } : null,
      );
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
      const currentSession = renderer.xr.getSession();
      if (currentSession) {
        await currentSession.end();
        renderer.xr.enabled = false;
        setXrActive(false);
        return;
      }
      try {
        const session = await navigator.xr.requestSession('immersive-vr', {
          optionalFeatures: ['local-floor', 'bounded-floor'],
        });
        renderer.xr.enabled = true;
        await renderer.xr.setSession(session);
        setXrActive(true);
        session.addEventListener('end', () => {
          renderer.xr.enabled = false;
          if (!disposed) setXrActive(false);
        });
      } catch (err) {
        propsRef.current.onConsoleLog?.('WARN', 'WebXR', `VR session unavailable: ${(err as Error).message}`);
      }
    };

    // Shared geometries
    const geoCube = new THREE.BoxGeometry(1, 1, 1);
    const geoSphere = new THREE.SphereGeometry(0.5, 24, 16);
    const geoPlane = new THREE.PlaneGeometry(1, 1);
    geoPlane.rotateX(-Math.PI / 2);
    const geoWaterPlane = new THREE.PlaneGeometry(1, 1, 72, 72);
    geoWaterPlane.rotateX(-Math.PI / 2);
    const geoCylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
    const geoCapsule = new THREE.CapsuleGeometry(0.4, 0.9, 8, 16);
    const geoWheel = new THREE.CylinderGeometry(0.24, 0.24, 0.16, 16);
    geoWheel.rotateZ(Math.PI / 2);
    const wheelSharedMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.72,
      metalness: 0.28,
    });
    const geoContactShadow = new THREE.PlaneGeometry(1.5, 1.5);
    geoContactShadow.rotateX(-Math.PI / 2);
    const geoLightProxy = new THREE.SphereGeometry(0.2, 12, 10);
    const geoCamProxy = new THREE.BoxGeometry(0.45, 0.3, 0.6);

    const brushRingGeo = new THREE.RingGeometry(0.86, 1.0, 36);
    brushRingGeo.rotateX(-Math.PI / 2);
    const brushRingMat = new THREE.MeshBasicMaterial({
      color: 0xf06a35,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    });
    const brushRingMesh = new THREE.Mesh(brushRingGeo, brushRingMat);
    brushRingMesh.visible = false;
    brushRingMesh.renderOrder = 25;
    threeScene.add(brushRingMesh);

    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: procTextures.contactShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      opacity: 0.78,
    });

    const entityRoot = new THREE.Group();
    threeScene.add(entityRoot);
    const contactShadowRoot = new THREE.Group();
    threeScene.add(contactShadowRoot);

    interface EntityNodes {
      group: THREE.Group;
      mesh?: THREE.Object3D;
      meshType?: PrimitiveMeshType;
      meshAssetPath?: string;
      primaryMat?: THREE.MeshPhysicalMaterial;
      waterMat?: THREE.ShaderMaterial;
      clothGeo?: THREE.BufferGeometry;
      softBodyGeo?: THREE.BufferGeometry;
      softBodyBasePositions?: Float32Array;
      lodGroupObj?: THREE.LOD;
      lodSig?: string;
      lodDisposables?: THREE.BufferGeometry[];
      vehicleWheelGroup?: THREE.Group;
      vehicleWheelPivots?: THREE.Group[];
      vehicleWheelSpinners?: THREE.Mesh[];
      terrainGeo?: THREE.BufferGeometry;
      terrainHmRef?: readonly number[];
      terrainSplatRef?: readonly number[];
      foliageRenderer?: TerrainFoliageRenderer;
      contactShadow?: THREE.Mesh;
      helper?: THREE.Mesh;
      helperKind?: 'dir' | 'point' | 'spot' | 'probe' | 'cam' | 'audio' | 'particle' | null;
      selectionBox?: THREE.BoxHelper;
      mixer?: THREE.AnimationMixer;
      clips?: THREE.AnimationClip[];
      activeClipName?: string;
      activeAction?: THREE.AnimationAction;
      skeletonHelper?: THREE.SkeletonHelper;
      appliedMaps?: Record<string, string>;
      patternSig?: string;
      appliedTiling?: [number, number];
      shaderSig?: string;
      shaderUsesTime?: boolean;
      shaderTimeUniform?: { value: number };
    }

    const nodeMap = new Map<string, EntityNodes>();
    const pickables: THREE.Object3D[] = [];
    const textureCache = new Map<string, THREE.Texture>();
    const videoPool = new Map<
      string,
      { video: HTMLVideoElement; texture: THREE.VideoTexture; url: string }
    >();

    const gltfLoader = new GLTFLoader();
    const fbxLoader = new FBXLoader();
    const mtlLoader = new MTLLoader();
    const colladaLoader = new ColladaLoader();
    const stlLoader = new STLLoader();
    const plyLoader = new PLYLoader();
    const rgbeLoader = new RGBELoader();
    const exrLoader = new EXRLoader();
    const tgaLoader = new TGALoader();
    const imgTexLoader = new THREE.TextureLoader();

    const loadAssetTexture = (
      rawPath: string | undefined,
      isColor: boolean,
      onLoaded: (tex: THREE.Texture | null) => void,
    ) => {
      if (!rawPath) {
        onLoaded(null);
        return;
      }
      const url = resolveProjectAssetUrl(rawPath);
      const cacheKey = `${url}|${isColor ? 'srgb' : 'lin'}`;
      const existing = textureCache.get(cacheKey);
      if (existing) {
        onLoaded(existing);
        return;
      }
      const lower = url.toLowerCase();
      const finish = (tex: THREE.Texture) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.needsUpdate = true;
        textureCache.set(cacheKey, tex);
        if (!disposed) onLoaded(tex);
      };
      const fail = () => {
        propsRef.current.onConsoleLog?.('WARN', 'Assets', `Failed to load texture: ${rawPath}`);
        onLoaded(null);
      };
      if (lower.endsWith('.hdr')) {
        rgbeLoader.load(url, finish, undefined, fail);
      } else if (lower.endsWith('.exr')) {
        exrLoader.load(url, finish, undefined, fail);
      } else if (lower.endsWith('.tga')) {
        tgaLoader.load(url, finish, undefined, fail);
      } else {
        imgTexLoader.load(url, finish, undefined, fail);
      }
    };

    const getOrCreateVideoTexture = (entityId: string, rawPath: string): THREE.VideoTexture | null => {
      const url = resolveProjectAssetUrl(rawPath);
      if (!url) return null;
      const existing = videoPool.get(entityId);
      if (existing && existing.url === url) {
        return existing.texture;
      }
      if (existing) {
        existing.video.pause();
        existing.video.removeAttribute('src');
        existing.video.load();
        existing.texture.dispose();
        videoPool.delete(entityId);
      }
      const video = document.createElement('video');
      video.src = url;
      video.crossOrigin = 'anonymous';
      video.playsInline = true;
      video.loop = true;
      video.muted = true;
      video.preload = 'metadata';
      const texture = new THREE.VideoTexture(video);
      texture.colorSpace = THREE.SRGBColorSpace;
      videoPool.set(entityId, { video, texture, url });
      return texture;
    };

    const loadImportedModel = async (
      rawPath: string,
    ): Promise<{ root: THREE.Object3D; clips: THREE.AnimationClip[] }> => {
      const url = resolveProjectAssetUrl(rawPath);
      const lower = url.toLowerCase();
      if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
        const gltf = await gltfLoader.loadAsync(url);
        return { root: gltf.scene, clips: gltf.animations ?? [] };
      }
      if (lower.endsWith('.fbx')) {
        const fbx = await fbxLoader.loadAsync(url);
        return { root: fbx, clips: (fbx as unknown as { animations?: THREE.AnimationClip[] }).animations ?? [] };
      }
      if (lower.endsWith('.obj')) {
        const objRes = await fetch(url);
        if (!objRes.ok) throw new Error(`HTTP ${objRes.status} loading ${url}`);
        const objText = await objRes.text();
        const perLoadObj = new OBJLoader();
        const mtlMatch = objText.match(/^\s*mtllib\s+([^\r\n]+)/im);
        if (mtlMatch?.[1]) {
          const mtlName = mtlMatch[1].trim().split('/').pop() || '';
          if (mtlName) {
            const baseDir = url.slice(0, url.lastIndexOf('/') + 1);
            const mtlUrl = baseDir + encodeURIComponent(mtlName);
            try {
              const mats = await mtlLoader.loadAsync(mtlUrl);
              mats.preload();
              perLoadObj.setMaterials(mats);
            } catch {
              // Companion MTL declared in header was missing
            }
          }
        }
        const obj = perLoadObj.parse(objText);
        return { root: obj, clips: [] };
      }
      if (lower.endsWith('.dae')) {
        const dae = await colladaLoader.loadAsync(url);
        if (!dae?.scene) throw new Error('Collada scene missing');
        return { root: dae.scene, clips: (dae.scene as unknown as { animations?: THREE.AnimationClip[] }).animations ?? [] };
      }
      if (lower.endsWith('.stl')) {
        const geo = await stlLoader.loadAsync(url);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({ color: 0xc8d0dc, roughness: 0.45, metalness: 0.15 }),
        );
        return { root: mesh, clips: [] };
      }
      if (lower.endsWith('.ply')) {
        const geo = await plyLoader.loadAsync(url);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({
            color: 0xc8d0dc,
            roughness: 0.45,
            metalness: 0.15,
            vertexColors: Boolean(geo.attributes.color),
          }),
        );
        return { root: mesh, clips: [] };
      }
      throw new Error(`Unsupported 3D model format: ${rawPath}`);
    };
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const _forward = new THREE.Vector3();
    const _right = new THREE.Vector3();
    const _camUp = new THREE.Vector3();
    const _up = new THREE.Vector3(0, 1, 0);
    const _moveVec = new THREE.Vector3();
    const _sunDir = new THREE.Vector3();
    const _sunProj = new THREE.Vector3();
    const _focusPos = new THREE.Vector3();
    const _farFocusPos = new THREE.Vector3();
    const _snapRight = new THREE.Vector3();
    const _snapUp = new THREE.Vector3();
    const _worldUp = new THREE.Vector3(0, 1, 0);
    const _altUp = new THREE.Vector3(0, 0, 1);
    const _worldBoxCenter = new THREE.Vector3();

    const audioRuntime = new OrvexAudioRuntime();
    onAudioRuntimeReady?.(audioRuntime);
    const fixedAccumulator = new FixedTimeAccumulator();
    const physicsWorld = new PhysicsWorld();
    const animSystem = new AnimationSystem();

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
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const keysHeld = {
      w: false,
      a: false,
      s: false,
      d: false,
      q: false,
      e: false,
      space: false,
      shift: false,
      ctrl: false,
    };

    const disposeEntityNode = (node: EntityNodes, entityId?: string) => {
      if (node.mixer) {
        node.mixer.stopAllAction();
        node.mixer = undefined;
      }
      if (node.skeletonHelper) {
        threeScene.remove(node.skeletonHelper);
        node.skeletonHelper.dispose();
        node.skeletonHelper = undefined;
      }
      if (entityId && videoPool.has(entityId)) {
        const v = videoPool.get(entityId)!;
        v.video.pause();
        v.video.removeAttribute('src');
        v.video.load();
        v.texture.dispose();
        videoPool.delete(entityId);
      }
      if (node.mesh) {
        node.group.remove(node.mesh);
        node.mesh.traverse((child) => {
          const m = child as THREE.Mesh;
          if (m.material) {
            if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
            else m.material.dispose();
          }
        });
      }
      if (node.clothGeo) node.clothGeo.dispose();
      if (node.softBodyGeo) node.softBodyGeo.dispose();
      if (node.lodDisposables) {
        node.lodDisposables.forEach((g) => g.dispose());
        node.lodDisposables = undefined;
      }
      if (node.vehicleWheelGroup) {
        node.group.remove(node.vehicleWheelGroup);
        node.vehicleWheelGroup = undefined;
      }
      if (node.terrainGeo) node.terrainGeo.dispose();
      if (node.foliageRenderer) {
        threeScene.remove(node.foliageRenderer.group);
        node.foliageRenderer.dispose();
        node.foliageRenderer = undefined;
      }
      if (node.contactShadow) {
        node.contactShadow.removeFromParent();
        node.contactShadow = undefined;
      }
      if (node.helper) {
        node.group.remove(node.helper);
        (node.helper.material as THREE.Material).dispose();
      }
      if (node.selectionBox) {
        threeScene.remove(node.selectionBox);
        node.selectionBox.dispose();
      }
      node.group.removeFromParent();
    };

    const getEditorCamera = (): THREE.PerspectiveCamera | THREE.OrthographicCamera => {
      return propsRef.current.projectionMode === 'ortho' ? orthoCamera : editorCamera;
    };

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
          const camNode = nodeMap.get(camEntity.id);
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
      const snapped = new THREE.Vector3()
        .addScaledVector(_snapRight, sx)
        .addScaledVector(_snapUp, sy)
        .addScaledVector(_sunDir, sz);

      light.target.position.copy(snapped);
      light.target.updateMatrixWorld();
      light.position.copy(snapped).addScaledVector(_sunDir, dist);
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

      if (propsRef.current.playState === 'edit' && propsRef.current.viewMode === 'scene') {
        _focusPos.copy(orbit.target);
      } else {
        activeCam.getWorldDirection(_forward);
        _focusPos.copy(activeCam.position).addScaledVector(_forward, 6.0);
        _focusPos.y = Math.max(0, Math.min(4, _focusPos.y));
      }
      _farFocusPos.copy(_focusPos);

      // Evaluate spatial PostProcessVolumes around the active camera
      const volEval = evaluatePostProcessVolumes(envSettings.postProcess, doc.entities, [
        activeCam.position.x,
        activeCam.position.y,
        activeCam.position.z,
      ]);
      const pp = volEval.blended;

      // Voxel GI Bake / Cache when VoxelGI or VoxelGI overlay is enabled
      const wantsVoxelGi =
        (envSettings.renderMode !== '3DCore' && pp.voxelGiEnabled) ||
        Boolean(propsRef.current.overlayFlags.showVoxelGi);
      const voxelSig = `${doc.entities.length}:${pp.voxelGiResolution ?? 10}:${pp.voxelGiBounds ?? 24}:${Math.round(envState.sunIntensity * 10)}`;
      const bakeSig = propsRef.current.voxelBakeSignal ?? 0;
      if (wantsVoxelGi && (voxelSig !== lastVoxelSig || bakeSig !== lastBakeSignalSeen || !cachedVoxelGiGrid)) {
        lastVoxelSig = voxelSig;
        lastBakeSignalSeen = bakeSig;
        cachedVoxelGiGrid = bakeVoxelGiGrid(doc, pp.voxelGiResolution, pp.voxelGiBounds);
        cachedVoxelGiCells = extractVoxelGiCells(cachedVoxelGiGrid, 0.04, 480);
      }
      const sampledVoxelGi: [number, number, number] =
        pp.voxelGiEnabled && cachedVoxelGiGrid
          ? sampleVoxelGiAt(cachedVoxelGiGrid, [_focusPos.x, _focusPos.y, _focusPos.z])
          : [0, 0, 0];

      // Evaluate nearest LightProbes + Voxel GI for real-time GI hemisphere fill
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
      if (envRot) {
        envRot.set(0, envSettings.skyboxRotationDeg * DEG_TO_RAD, 0);
      }

      // Dynamic PMREM IBL regeneration (custom HDRI or procedural sky/sun dome)
      const desiredHdriPath = (envSettings.environmentHdriPath || '').trim();
      if (desiredHdriPath) {
        if (desiredHdriPath !== activeHdriPathLoaded && desiredHdriPath !== loadingHdriPath) {
          loadingHdriPath = desiredHdriPath;
          const url = resolveProjectAssetUrl(desiredHdriPath);
          const isExr = url.toLowerCase().endsWith('.exr');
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
        : pp.lightingMode ??
          (pp.hdrEnabled ? 'AdvancedHDR' : 'Standard');
      const isAdvancedHdr = !isCoreProject && lightingMode === 'AdvancedHDR' && pp.hdrEnabled;

      // Adaptive Auto-Exposure (smooth EV adaptation driven by key sun + sky luminance)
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

      // Render Scale dynamic pixel-ratio adjustment
      const targetScale = Math.max(0.5, Math.min(1.0, pp.renderScale ?? 1.0));
      if (Math.abs(targetScale - currentRenderScale) > 0.02) {
        currentRenderScale = targetScale;
        const baseDpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
        renderer.setPixelRatio(Math.max(0.5, baseDpr * currentRenderScale));
        if (composer) composer.setPixelRatio(Math.max(0.5, baseDpr * currentRenderScale));
      }

      renderer.toneMapping = isAdvancedHdr
        ? resolveThreeToneMapping(pp.toneMappingMode)
        : THREE.NoToneMapping;
      renderer.toneMappingExposure = isAdvancedHdr ? adaptiveExposureEv : envState.exposure;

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
          const dirNode = nodeMap.get(dirEntity.id);
          if (dirNode) {
            dirNode.group.updateWorldMatrix(true, false);
            _sunDir
              .set(0, 0, 1)
              .applyQuaternion(dirNode.group.getWorldQuaternion(new THREE.Quaternion()))
              .normalize();
          } else {
            _sunDir.set(0.4, 0.8, 0.4).normalize();
          }
          envNearSun.color.setRGB(
            resolvedColor[0],
            resolvedColor[1],
            resolvedColor[2],
            THREE.SRGBColorSpace,
          );
          totalSunIntensity = dl.intensity;
        }
      } else {
        const visible = envSettings.mode === 'DynamicDayNight';
        envNearSun.visible = visible;
        allowDirShadows = shadowsGloballyEnabled && visible;
        _sunDir.set(...envState.sunDirection).normalize();
        envNearSun.color.setRGB(...envState.sunColor);
      }

      // Storm lightning micro-flash envelope
      if (envSettings.weather === 'Storm' && envSettings.weatherIntensity > 0.3) {
        const flashPhase = Math.sin(clockTime * 3.7) * Math.sin(clockTime * 17.3);
        if (flashPhase > 0.93) {
          totalSunIntensity += 1.6 * envSettings.weatherIntensity;
        }
      }

      const crispMode = envSettings.shadows.crispMode !== false;
      const desiredShadowType =
        crispMode && dirSoftness < 0.38 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
      if (!isSoftwareGl && desiredShadowType !== lastShadowMapType) {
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

      // Camera-adaptive directional shadow frustum & calibrated razor-sharp daylight bias/softness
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

      // Per-mesh shadow distance culling when frustumCulling is enabled
      if (!isSoftwareGl) {
        const cullEnabled = envSettings.shadows.frustumCulling;
        const maxCullDist = Math.max(12, effectiveFade * 1.15);
        for (const node of nodeMap.values()) {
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

      // Clustered Forward+ culling for PointLights & SpotLights
      activeCam.getWorldDirection(_forward);
      _right.crossVectors(_forward, _up).normalize();
      _camUp.crossVectors(_right, _forward).normalize();
      const budget = getActiveLightBudget(envSettings.qualityPreset);
      const camFov = (activeCam as THREE.PerspectiveCamera).isPerspectiveCamera
        ? (activeCam as THREE.PerspectiveCamera).fov
        : 55;
      const culledResult = cullLightsClustered(
        doc.entities,
        {
          position: [activeCam.position.x, activeCam.position.y, activeCam.position.z],
          forward: [_forward.x, _forward.y, _forward.z],
          right: [_right.x, _right.y, _right.z],
          up: [_camUp.x, _camUp.y, _camUp.z],
          fovDeg: camFov,
          aspect: editorCamera.aspect,
          nearClip: (activeCam as THREE.PerspectiveCamera).near ?? 0.1,
          farClip: (activeCam as THREE.PerspectiveCamera).far ?? 500,
        },
        budget,
        envSettings.shadows,
      );
      dynamicLightPool.syncFromCulled(culledResult.activeLights);
      if (!shadowsGloballyEnabled) {
        for (const child of dynamicLightPool.group.children) {
          if ((child as THREE.Light).isLight) {
            child.castShadow = false;
          }
        }
      }

      // Static shadow cache control (invalidates cleanly when shadow rig focus/extent/resolution shifts)
      let shadowCacheStatus: 'CACHED' | 'LIVE' | 'OFF' = shadowsGloballyEnabled ? 'LIVE' : 'OFF';
      if (shadowsGloballyEnabled) {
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
          shadowCacheStatus = decision.cacheHit ? 'CACHED' : 'LIVE';
        } else {
          renderer.shadowMap.autoUpdate = true;
          shadowCacheStatus = 'LIVE';
        }
      }

      // Update Scene View Light/Shadow/Probe/NavMesh/Audio/Volumes/VoxelGI/Hitboxes/Netcode Gizmo Overlays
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

      contactShadowMat.opacity =
        shadowsGloballyEnabled && envSettings.shadows.contactShadows
          ? Math.min(0.65, 0.28 + envSettings.shadows.contactShadowLength * 0.4) *
            envState.shadowStrength
          : 0;
      contactShadowRoot.visible = shadowsGloballyEnabled && envSettings.shadows.contactShadows;

      // Sync water shader uniforms
      for (const node of nodeMap.values()) {
        if (node.waterMat) {
          node.mesh!.visible = envSettings.water.enabled;
          syncWaterUniforms(node.waterMat, envSettings, envState, clockTime);
        }
      }

      // Sync HDR Bloom, SSAO, AA, RCAS Sharpness, SSR, Bokeh DoF & Light Shafts on GPU EffectComposer
      const currentDebug = propsRef.current.debugMode ?? 'Lit';
      const aaMode = pp.antiAliasing ?? 'FXAA';
      if (colorGradingPass && composer) {
        if (ssaoPass) {
          ssaoPass.camera = activeCam;
          ssaoPass.enabled =
            isAdvancedHdr &&
            pp.ssaoEnabled &&
            pp.ssaoIntensity > 0.02 &&
            (currentDebug === 'Lit' || currentDebug === 'AO');
          ssaoPass.kernelRadius = Math.max(2, (pp.ssaoRadius ?? 0.62) * 10);
          ssaoPass.minDistance = 0.001;
          ssaoPass.maxDistance = Math.max(0.03, 0.095 - pp.ssaoIntensity * 0.015);
          if (ssaoPass.ssaoMaterial.uniforms.uAoIntensity) {
            ssaoPass.ssaoMaterial.uniforms.uAoIntensity.value = pp.ssaoIntensity;
          }
          ssaoPass.output = currentDebug === 'AO' ? SSAOPass.OUTPUT.SSAO : SSAOPass.OUTPUT.Default;
        }
        if (bloomPass) {
          bloomPass.enabled = isAdvancedHdr && pp.bloomEnabled && currentDebug === 'Lit';
          bloomPass.strength = pp.bloomIntensity;
          bloomPass.threshold = pp.bloomThreshold;
          bloomPass.radius = Math.min(
            1.5,
            Math.max(0.05, pp.bloomRadius * (0.65 + (pp.bloomScatter ?? 0.38) * 0.85)),
          );
        }
        if (outputPass) {
          outputPass.enabled = currentDebug !== 'HDR';
        }
        if (smaaPass) {
          smaaPass.enabled = aaMode === 'SMAA' && currentDebug !== 'Wireframe';
        }
        if (fxaaPass) {
          fxaaPass.enabled = (aaMode === 'FXAA' || aaMode === 'TAA') && currentDebug !== 'Wireframe';
          fxaaPass.setSize(
            Math.max(1, renderer.domElement.width),
            Math.max(1, renderer.domElement.height),
          );
        }

        colorGradingPass.uniforms.uTexelSize.value.set(
          1 / Math.max(1, renderer.domElement.width),
          1 / Math.max(1, renderer.domElement.height),
        );
        colorGradingPass.uniforms.uSharpness.value = isAdvancedHdr ? (pp.sharpness ?? 0.24) : Math.min(0.16, pp.sharpness ?? 0.14);
        colorGradingPass.uniforms.uExposureGain.value = isAdvancedHdr
          ? adaptiveExposureEv / Math.max(0.1, envState.exposure)
          : envState.exposure;
        colorGradingPass.uniforms.uDebugMode.value = currentDebug === 'HDR' ? 1 : 0;
        colorGradingPass.uniforms.uSaturation.value = pp.colorSaturation;
        colorGradingPass.uniforms.uContrast.value = pp.colorContrast;
        colorGradingPass.uniforms.uGamma.value = Math.max(0.4, pp.colorGamma);
        colorGradingPass.uniforms.uApplyGamma.value = outputPass?.enabled ? 0.0 : 1.0;
        colorGradingPass.uniforms.uTemperature.value = pp.colorTemperature;
        colorGradingPass.uniforms.uGiTint.value.setRGB(
          envState.skyHorizonColor[0] * 0.65 + sampledVoxelGi[0] * 0.55,
          envState.skyHorizonColor[1] * 0.65 + sampledVoxelGi[1] * 0.55,
          envState.skyHorizonColor[2] * 0.65 + sampledVoxelGi[2] * 0.55,
        );
        colorGradingPass.uniforms.uGiStrength.value =
          pp.giStrength * (pp.ssaoEnabled ? 1.0 : 0.65);
        colorGradingPass.uniforms.uLightShaftsIntensity.value = isAdvancedHdr
          ? pp.lightShaftsIntensity
          : 0.0;
        colorGradingPass.uniforms.uSunColor.value.copy(envNearSun.color);
        colorGradingPass.uniforms.uVignette.value = pp.vignetteEnabled
          ? pp.vignetteIntensity ?? 0.2
          : 0.0;
        colorGradingPass.uniforms.uChromaticAberration.value = pp.chromaticAberrationEnabled
          ? pp.chromaticAberration ?? 0.15
          : 0.0;
        colorGradingPass.uniforms.uFilmGrain.value = pp.filmGrainEnabled
          ? pp.filmGrainIntensity ?? 0.06
          : 0.0;
        colorGradingPass.uniforms.uSsgiIntensity.value =
          isAdvancedHdr && pp.ssgiEnabled ? (pp.ssgiIntensity ?? 0.24) : 0.0;
        colorGradingPass.uniforms.uVoxelGi.value =
          isAdvancedHdr && pp.voxelGiEnabled ? 1.0 : 0.0;
        colorGradingPass.uniforms.uDofAmount.value =
          isAdvancedHdr && pp.dofEnabled
            ? Math.max(0.08, Math.min(1.0, 1.4 / Math.max(0.6, pp.dofAperture ?? 2.8)))
            : 0.0;
        colorGradingPass.uniforms.uDofBokehStrength.value = pp.dofBokehStrength ?? 0.35;
        colorGradingPass.uniforms.uSsrIntensity.value =
          isAdvancedHdr && pp.ssrEnabled ? pp.ssrIntensity ?? 0.35 : 0.0;
        colorGradingPass.uniforms.uSsrRoughnessCutoff.value = pp.ssrRoughnessCutoff ?? 0.45;
        colorGradingPass.uniforms.uFogAnisotropy.value = envState.fogAnisotropy ?? 0.55;
        colorGradingPass.uniforms.uMotionBlur.value =
          isAdvancedHdr && pp.motionBlurEnabled ? (pp.motionBlurStrength ?? 0.35) : 0.0;
        colorGradingPass.uniforms.uTime.value = clockTime;

        _sunProj.copy(activeCam.position).addScaledVector(_sunDir, 100);
        const sunFacing = _sunDir.dot(_forward);
        _sunProj.project(activeCam);
        colorGradingPass.uniforms.uSunScreenPos.value.set(
          _sunProj.x * 0.5 + 0.5,
          _sunProj.y * 0.5 + 0.5,
        );
        colorGradingPass.uniforms.uSunScreenVisible.value = sunFacing > 0.05 ? Math.min(1, sunFacing * 2.2) : 0;
      }

      const probeCount = doc.entities.filter((e) => e.active && e.lightProbe?.enabled).length;
      return {
        envState,
        lightingMode,
        isAdvancedHdr,
        effectiveEv: adaptiveExposureEv,
        shadowResolution: lastShadowRes,
        shadowCascades: envSettings.shadows.cascadeCount,
        cascadeSplits: envState.cascadeSplits,
        ssaoActive: Boolean(ssaoPass?.enabled || (isAdvancedHdr && pp.ssaoEnabled)),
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

    const syncSceneGraph = (doc: SceneDocument) => {
      const isRuntime = propsRef.current.playState !== 'edit';
      const hideEditorGizmos = isRuntime || propsRef.current.viewMode === 'game';
      const incomingIds = new Set(doc.entities.map((e) => e.id));
      const envSettings = clampEnvironmentSettings(doc.environment);

      for (const [id, node] of nodeMap.entries()) {
        if (!incomingIds.has(id)) {
          if (transformControls.object === node.group) {
            transformControls.detach();
          }
          disposeEntityNode(node, id);
          nodeMap.delete(id);
        }
      }

      gridGroup.visible = !hideEditorGizmos && propsRef.current.showGrid;
      pickables.length = 0;

      for (const entity of doc.entities) {
        let record = nodeMap.get(entity.id);
        if (!record) {
          const group = new THREE.Group();
          group.name = entity.id;
          record = { group, helperKind: null };
          nodeMap.set(entity.id, record);
        }

        const g = record.group;
        g.visible = entity.active;
        if (!(isDraggingGizmo && entity.id === draggingEntityId)) {
          g.position.set(
            entity.transform.position[0],
            entity.transform.position[1],
            entity.transform.position[2],
          );
          g.rotation.set(
            entity.transform.rotation[0] * DEG_TO_RAD,
            entity.transform.rotation[1] * DEG_TO_RAD,
            entity.transform.rotation[2] * DEG_TO_RAD,
            'XYZ',
          );
          g.scale.set(
            Math.max(0.01, entity.transform.scale[0]),
            Math.max(0.01, entity.transform.scale[1]),
            Math.max(0.01, entity.transform.scale[2]),
          );
        }

        // MeshRenderer sync
        if (entity.meshRenderer && entity.meshRenderer.enabled) {
          const mr = entity.meshRenderer;
          const desiredAssetPath = mr.meshType === 'ImportedMesh' ? mr.meshAssetPath || '' : '';
    const desiredLodSig =
      entity.lodGroup?.enabled &&
      entity.lodGroup.levels.length >= 2 &&
      (mr.meshType === 'Cube' ||
        mr.meshType === 'Sphere' ||
        mr.meshType === 'Cylinder' ||
        mr.meshType === 'Capsule')
        ? JSON.stringify(entity.lodGroup.levels)
        : '';
    const wantsSoftBodyClone = Boolean(entity.softBody?.enabled);
    const needsRebuild =
      !record.mesh ||
      record.meshType !== mr.meshType ||
      (mr.meshType === 'ImportedMesh' && record.meshAssetPath !== desiredAssetPath) ||
      (record.lodSig ?? '') !== desiredLodSig ||
      (wantsSoftBodyClone && !record.softBodyGeo);

    if (needsRebuild) {
      if (record.mixer) {
        record.mixer.stopAllAction();
        record.mixer = undefined;
        record.clips = undefined;
      }
      if (record.skeletonHelper) {
        threeScene.remove(record.skeletonHelper);
        record.skeletonHelper.dispose();
        record.skeletonHelper = undefined;
      }
      if (record.mesh) {
        g.remove(record.mesh);
        record.mesh.traverse((child) => {
          const m = child as THREE.Mesh;
          if (m.material) {
            if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
            else m.material.dispose();
          }
        });
      }
      if (record.clothGeo) {
        record.clothGeo.dispose();
        record.clothGeo = undefined;
      }
      if (record.softBodyGeo) {
        record.softBodyGeo.dispose();
        record.softBodyGeo = undefined;
        record.softBodyBasePositions = undefined;
      }
      if (record.lodDisposables) {
        record.lodDisposables.forEach((dg) => dg.dispose());
        record.lodDisposables = undefined;
      }
      record.lodGroupObj = undefined;
      record.lodSig = desiredLodSig;
      if (record.terrainGeo) {
        record.terrainGeo.dispose();
        record.terrainGeo = undefined;
        record.terrainHmRef = undefined;
        record.terrainSplatRef = undefined;
      }
      if (record.foliageRenderer) {
        threeScene.remove(record.foliageRenderer.group);
        record.foliageRenderer.dispose();
        record.foliageRenderer = undefined;
      }
      record.waterMat = undefined;
      record.primaryMat = undefined;
      record.meshAssetPath = desiredAssetPath;
      record.appliedMaps = {};

      if (mr.meshType === 'WaterPlane') {
        const wMat = createWaterShaderMaterial(envSettings);
        const wMesh = new THREE.Mesh(geoWaterPlane, wMat);
        wMesh.userData.entityId = entity.id;
        wMesh.receiveShadow = false;
        wMesh.castShadow = false;
        record.waterMat = wMat;
        record.mesh = wMesh;
      } else if (mr.meshType === 'ImportedMesh') {
        const placeholderGroup = new THREE.Group();
        placeholderGroup.userData.entityId = entity.id;
        const fallbackMat = new THREE.MeshPhysicalMaterial({
          color: 0x8f9ab0,
          roughness: 0.45,
          metalness: 0.1,
        });
        const proxyMesh = new THREE.Mesh(geoCube, fallbackMat);
        proxyMesh.userData.entityId = entity.id;
        placeholderGroup.add(proxyMesh);
        record.primaryMat = fallbackMat;
        record.mesh = placeholderGroup;

        if (desiredAssetPath) {
          const expectedPath = desiredAssetPath;
          const entityIdCopy = entity.id;
          loadImportedModel(expectedPath)
            .then(({ root, clips }) => {
              if (disposed) return;
              const rec = nodeMap.get(entityIdCopy);
              if (!rec || rec.meshAssetPath !== expectedPath) return;

              // Compute bounds & normalize scale cleanly if unusually large/small
              root.updateMatrixWorld(true);
              const box = new THREE.Box3().setFromObject(root);
              const size = new THREE.Vector3();
              const center = new THREE.Vector3();
              box.getSize(size);
              box.getCenter(center);
              const maxDim = Math.max(size.x, size.y, size.z);
              if (maxDim > 8.0 || (maxDim > 0.0001 && maxDim < 0.2)) {
                const normScale = 2.0 / maxDim;
                root.scale.multiplyScalar(normScale);
                center.multiplyScalar(normScale);
              }
              root.position.sub(
                new THREE.Vector3(
                  center.x,
                  box.min.y * (maxDim > 8.0 || (maxDim > 0.0001 && maxDim < 0.2) ? 2.0 / maxDim : 1),
                  center.z,
                ),
              );

              placeholderGroup.clear();
              placeholderGroup.add(root);
              root.traverse((child) => {
                child.userData.entityId = entityIdCopy;
                if ((child as THREE.Mesh).isMesh) {
                  const cm = child as THREE.Mesh;
                  cm.castShadow = !isSoftwareGl && mr.castShadows;
                  cm.receiveShadow = !isSoftwareGl && mr.receiveShadows;
                }
              });
              if (clips.length > 0) {
                const mixer = new THREE.AnimationMixer(root);
                rec.mixer = mixer;
                rec.clips = clips;
                const desiredName =
                  entity.animator?.activeSkeletalClip ??
                  entity.animator?.clipNames?.[0] ??
                  entity.animator?.currentState;
                const chosen = clips.find((c) => c.name === desiredName) ?? clips[0];
                const action = mixer.clipAction(chosen);
                action.play();
                rec.activeAction = action;
                rec.activeClipName = chosen.name;
              }
              const skelHelper = new THREE.SkeletonHelper(root);
              skelHelper.visible = Boolean(entity.animator?.showSkeleton) && !hideEditorGizmos;
              threeScene.add(skelHelper);
              rec.skeletonHelper = skelHelper;

              syncSceneGraph(propsRef.current.sceneDoc);
              requestRender();
            })
            .catch((err) => {
              propsRef.current.onConsoleLog?.(
                'WARN',
                'Assets',
                `Model load failed (${expectedPath}): ${(err as Error).message}`,
              );
            });
        }
      } else {
        const mat = new THREE.MeshPhysicalMaterial({
          roughnessMap: procTextures.roughnessMap,
          bumpMap: procTextures.bumpMap,
          bumpScale: mr.meshType === 'Terrain' ? 0.04 : 0.012,
          vertexColors: mr.meshType === 'Terrain',
          shadowSide: THREE.FrontSide,
        });
        record.primaryMat = mat;

        if (mr.meshType === 'Capsule' && entity.tag === 'Player') {
          record.mesh = buildHeroExplorerGroup(
            mat,
            !isSoftwareGl && mr.castShadows,
            !isSoftwareGl && mr.receiveShadows,
            entity.id,
          );
        } else if (mr.meshType === 'Cylinder' && entity.name.includes('Beacon')) {
          record.mesh = buildSentinelBeaconGroup(
            mat,
            !isSoftwareGl && mr.castShadows,
            !isSoftwareGl && mr.receiveShadows,
            entity.id,
          );
        } else if (mr.meshType === 'ClothBanner') {
          const poleDrop = Math.max(
            1.1,
            entity.transform.position[1] / Math.max(0.2, entity.transform.scale[1]),
          );
          const builtCloth = buildClothBannerAssembly(
            mat,
            entity.cloth?.gridWidth ?? 9,
            entity.cloth?.gridHeight ?? 7,
            entity.cloth?.spacing ?? 0.24,
            poleDrop,
            !isSoftwareGl && mr.castShadows,
            !isSoftwareGl && mr.receiveShadows,
            entity.id,
          );
          record.clothGeo = builtCloth.clothGeo;
          record.mesh = builtCloth.group;
        } else if (mr.meshType === 'Terrain') {
          const tGeo = buildTerrainGeometry(mr.heightmapData, mr.splatmapWeights);
          record.terrainGeo = tGeo;
          record.terrainHmRef = mr.heightmapData;
          record.terrainSplatRef = mr.splatmapWeights;
          const mesh = new THREE.Mesh(tGeo, mat);
          mesh.userData.entityId = entity.id;
          record.mesh = mesh;
        } else if (desiredLodSig && entity.lodGroup) {
          const baseGeo = buildBasePrimitiveGeometry(mr.meshType);
          const { chain } = generateAutoLodChain(baseGeo, entity.lodGroup.levels);
          baseGeo.dispose();
          const lod = new THREE.LOD();
          lod.userData.entityId = entity.id;
          const disposables: THREE.BufferGeometry[] = [];
          chain.forEach((tier, tierIdx) => {
            disposables.push(tier.geometry);
            const lvlMesh = new THREE.Mesh(tier.geometry, mat);
            lvlMesh.userData.entityId = entity.id;
            const thresholdDist = tierIdx === 0 ? 0 : Math.max(4, tier.maxDistance);
            lod.addLevel(lvlMesh, thresholdDist);
          });
          record.lodGroupObj = lod;
          record.lodDisposables = disposables;
          record.mesh = lod;
        } else {
          const geo =
            mr.meshType === 'Sphere'
              ? geoSphere
              : mr.meshType === 'Plane'
              ? geoPlane
              : mr.meshType === 'Cylinder'
              ? geoCylinder
              : mr.meshType === 'Capsule'
              ? geoCapsule
              : geoCube;
          const finalGeo = wantsSoftBodyClone ? geo.clone() : geo;
          if (wantsSoftBodyClone) {
            record.softBodyGeo = finalGeo;
            const posAttr = finalGeo.getAttribute('position') as THREE.BufferAttribute;
            record.softBodyBasePositions = new Float32Array(posAttr.array as Float32Array);
          }
          const mesh = new THREE.Mesh(finalGeo, mat);
          mesh.userData.entityId = entity.id;
          record.mesh = mesh;
        }
      }
      record.meshType = mr.meshType;
      g.add(record.mesh);
    }

          if (
            mr.meshType === 'Terrain' &&
            record.terrainGeo &&
            (record.terrainHmRef !== mr.heightmapData || record.terrainSplatRef !== mr.splatmapWeights)
          ) {
            updateTerrainGeometryHeights(record.terrainGeo, mr.heightmapData, mr.splatmapWeights);
            record.terrainHmRef = mr.heightmapData;
            record.terrainSplatRef = mr.splatmapWeights;
          }

          if (mr.meshType === 'Terrain') {
            if (!record.foliageRenderer) {
              record.foliageRenderer = new TerrainFoliageRenderer(600);
              threeScene.add(record.foliageRenderer.group);
            }
            record.foliageRenderer.group.visible = entity.active;
            record.foliageRenderer.sync(mr.foliageInstances, entity.transform);
          } else if (record.foliageRenderer) {
            threeScene.remove(record.foliageRenderer.group);
            record.foliageRenderer.dispose();
            record.foliageRenderer = undefined;
          }

          // SkeletonHelper visibility toggle
          if (record.skeletonHelper) {
            record.skeletonHelper.visible = Boolean(entity.animator?.showSkeleton) && !hideEditorGizmos;
          }

          if (record.primaryMat) {
            let mat = record.primaryMat;
            const desiredShaderSig = mr.shaderGraph ? JSON.stringify(mr.shaderGraph) : '';

            if (desiredShaderSig !== (record.shaderSig ?? '')) {
              record.shaderSig = desiredShaderSig;
              record.shaderUsesTime = false;
              const compiled = mr.shaderGraph ? compileShaderGraph(mr.shaderGraph) : null;
              const prevMat = mat;
              const rebuilt = new THREE.MeshPhysicalMaterial({
                roughnessMap: prevMat.roughnessMap ?? procTextures.roughnessMap,
                bumpMap: prevMat.bumpMap ?? procTextures.bumpMap,
                bumpScale: prevMat.bumpScale,
                map: prevMat.map,
                normalMap: prevMat.normalMap,
                metalnessMap: prevMat.metalnessMap,
                aoMap: prevMat.aoMap,
                emissiveMap: prevMat.emissiveMap,
                vertexColors: mr.meshType === 'Terrain',
                shadowSide: THREE.FrontSide,
              });

              if (compiled && compiled.valid && compiled.surfaceBodyGlsl) {
                if (!record.shaderTimeUniform) {
                  record.shaderTimeUniform = { value: editElapsed };
                }
                record.shaderUsesTime = compiled.usesTime || compiled.usesVertexDisplacement;
                const timeUniform = record.shaderTimeUniform;
                const bodyGlsl = compiled.surfaceBodyGlsl;
                const vertDispGlsl = compiled.vertexDisplacementGlsl;
                const hasVertDisp = compiled.usesVertexDisplacement;
                rebuilt.customProgramCacheKey = () => desiredShaderSig;
                rebuilt.onBeforeCompile = (shader) => {
                  shader.uniforms.uTime = timeUniform;
                  shader.vertexShader = shader.vertexShader
                    .replace(
                      '#include <common>',
                      `#include <common>\nuniform float uTime;\nvarying vec2 vOrvexUv;\nvarying vec3 vOrvexNormalW;\nvarying vec3 vOrvexViewDirW;\n${vertDispGlsl}`,
                    )
                    .replace(
                      '#include <begin_vertex>',
                      hasVertDisp
                        ? `#include <begin_vertex>\ntransformed += orvexVertexOffset(position, normal);`
                        : '#include <begin_vertex>',
                    )
                    .replace(
                      '#include <worldpos_vertex>',
                      `#include <worldpos_vertex>\n#ifdef USE_UV\n  vOrvexUv = uv;\n#else\n  vOrvexUv = position.xy * 0.5 + 0.5;\n#endif\nvOrvexNormalW = normalize(mat3(modelMatrix) * normal);\nvec4 orvexWp = modelMatrix * vec4(transformed, 1.0);\nvOrvexViewDirW = normalize(cameraPosition - orvexWp.xyz);`,
                    );
                  shader.fragmentShader = shader.fragmentShader
                    .replace(
                      '#include <uv_pars_fragment>',
                      `#include <uv_pars_fragment>\nuniform float uTime;\nvarying vec2 vOrvexUv;\nvarying vec3 vOrvexNormalW;\nvarying vec3 vOrvexViewDirW;\n#define vUv vOrvexUv\n#define vNormalW vOrvexNormalW\n#define vViewDirW vOrvexViewDirW\n${bodyGlsl}\n#undef vUv\n#undef vNormalW\n#undef vViewDirW`,
                    )
                    .replace(
                      '#include <color_fragment>',
                      `#include <color_fragment>\nvec3 orvexAlb;\nfloat orvexMet;\nfloat orvexRgh;\nvec3 orvexEm;\nfloat orvexAlpha;\norvexSurface(orvexAlb, orvexMet, orvexRgh, orvexEm, orvexAlpha);\nif (orvexAlpha < 0.35) discard;\ndiffuseColor.rgb = pow(max(orvexAlb, vec3(0.0)), vec3(2.2));`,
                    )
                    .replace(
                      '#include <roughnessmap_fragment>',
                      `#include <roughnessmap_fragment>\nroughnessFactor = clamp(orvexRgh, 0.08, 1.0);`,
                    )
                    .replace(
                      '#include <metalnessmap_fragment>',
                      `#include <metalnessmap_fragment>\nmetalnessFactor = clamp(orvexMet, 0.0, 1.0);`,
                    )
                    .replace(
                      '#include <emissivemap_fragment>',
                      `#include <emissivemap_fragment>\ntotalEmissiveRadiance += pow(max(orvexEm, vec3(0.0)), vec3(2.2));`,
                    );
                };
              }

              record.primaryMat = rebuilt;
              mat = rebuilt;
              if (record.mesh) {
                record.mesh.traverse((child) => {
                  if ((child as THREE.Mesh).isMesh) {
                    (child as THREE.Mesh).material = rebuilt;
                  }
                });
              }
              prevMat.dispose();
            }

            mat.color.setRGB(
              mr.albedoColor[0],
              mr.albedoColor[1],
              mr.albedoColor[2],
              THREE.SRGBColorSpace,
            );
            mat.metalness = isSoftwareGl ? Math.min(mr.metallic, 0.35) : mr.metallic;
            mat.roughness = Math.max(0.08, mr.roughness);
            mat.clearcoat = mr.clearcoat ?? 0;
            mat.clearcoatRoughness = Math.max(0.18, 0.28 - (mr.clearcoat ?? 0) * 0.08);
            mat.specularIntensity = 0.54;
            mat.envMapIntensity =
              0.4 + (envSettings.postProcess.ssrEnabled ? envSettings.postProcess.ssrIntensity * 0.55 : 0);
            mat.emissive.setRGB(
              mr.emissiveColor[0],
              mr.emissiveColor[1],
              mr.emissiveColor[2],
              THREE.SRGBColorSpace,
            );
            mat.emissiveIntensity = mr.emissiveStrength;
            mat.side =
              mr.doubleSided || mr.meshType === 'Plane' || mr.meshType === 'ClothBanner'
                ? THREE.DoubleSide
                : THREE.FrontSide;
            mat.shadowSide = THREE.FrontSide;

            const normStrength = mr.normalStrength ?? 1.0;
            mat.bumpScale = (mr.meshType === 'Terrain' ? 0.04 : 0.018) * normStrength;
            if (mat.normalScale) {
              mat.normalScale.set(normStrength, normStrength);
            }

            // Optional Material Preset procedural textures + PBR maps + VideoTexture
            if (!record.appliedMaps) record.appliedMaps = {};
            const preset = findMaterialPreset(mr.materialPresetId);
            const patternKey = preset?.pattern ?? '';
            const patternMaps = patternKey ? procTextures.getPatternTextures(patternKey) : null;
            const activeVideoPath =
              (entity.videoPlayer?.enabled && entity.videoPlayer.videoPath) ||
              mr.videoTexturePath ||
              '';

            if (patternKey !== (record.patternSig ?? '')) {
              record.patternSig = patternKey;
              if (!activeVideoPath && !mr.albedoTexturePath) {
                mat.map = patternMaps ? patternMaps.albedoDetailMap : null;
                mat.needsUpdate = true;
              }
              if (!mr.roughnessMapPath) {
                mat.roughnessMap = patternMaps ? patternMaps.roughnessMap : procTextures.roughnessMap;
                mat.needsUpdate = true;
              }
              mat.bumpMap = patternMaps ? patternMaps.bumpMap : procTextures.bumpMap;
              mat.needsUpdate = true;
            }

            if (activeVideoPath) {
              if (record.appliedMaps.video !== activeVideoPath) {
                record.appliedMaps.video = activeVideoPath;
                const vTex = getOrCreateVideoTexture(entity.id, activeVideoPath);
                if (vTex) {
                  mat.map = vTex;
                  mat.needsUpdate = true;
                }
              }
            } else if ((mr.albedoTexturePath || '') !== (record.appliedMaps.albedo || '')) {
              record.appliedMaps.albedo = mr.albedoTexturePath || '';
              if (!mr.albedoTexturePath) {
                mat.map = patternMaps ? patternMaps.albedoDetailMap : null;
                mat.needsUpdate = true;
              } else {
                loadAssetTexture(mr.albedoTexturePath, true, (tex) => {
                  mat.map = tex ?? (patternMaps ? patternMaps.albedoDetailMap : null);
                  mat.needsUpdate = true;
                  requestRender();
                });
              }
            }
            if ((mr.normalMapPath || '') !== (record.appliedMaps.normal || '')) {
              record.appliedMaps.normal = mr.normalMapPath || '';
              loadAssetTexture(mr.normalMapPath, false, (tex) => {
                mat.normalMap = tex;
                mat.needsUpdate = true;
                requestRender();
              });
            }
            if ((mr.roughnessMapPath || '') !== (record.appliedMaps.roughness || '')) {
              record.appliedMaps.roughness = mr.roughnessMapPath || '';
              loadAssetTexture(mr.roughnessMapPath, false, (tex) => {
                mat.roughnessMap =
                  tex ?? (patternMaps ? patternMaps.roughnessMap : procTextures.roughnessMap);
                mat.needsUpdate = true;
                requestRender();
              });
            }
            if ((mr.metallicMapPath || '') !== (record.appliedMaps.metallic || '')) {
              record.appliedMaps.metallic = mr.metallicMapPath || '';
              loadAssetTexture(mr.metallicMapPath, false, (tex) => {
                mat.metalnessMap = tex;
                mat.needsUpdate = true;
                requestRender();
              });
            }
            if ((mr.aoMapPath || '') !== (record.appliedMaps.ao || '')) {
              record.appliedMaps.ao = mr.aoMapPath || '';
              loadAssetTexture(mr.aoMapPath, false, (tex) => {
                mat.aoMap = tex;
                mat.needsUpdate = true;
                requestRender();
              });
            }
            if ((mr.emissiveMapPath || '') !== (record.appliedMaps.emissive || '')) {
              record.appliedMaps.emissive = mr.emissiveMapPath || '';
              loadAssetTexture(mr.emissiveMapPath, true, (tex) => {
                mat.emissiveMap = tex;
                mat.needsUpdate = true;
                requestRender();
              });
            }

            const tilingX = mr.textureTiling?.[0] ?? 1;
            const tilingY = mr.textureTiling?.[1] ?? 1;
            for (const tex of [
              mat.map,
              mat.roughnessMap,
              mat.bumpMap,
              mat.normalMap,
              mat.metalnessMap,
              mat.aoMap,
              mat.emissiveMap,
            ]) {
              if (tex) {
                tex.wrapS = THREE.RepeatWrapping;
                tex.wrapT = THREE.RepeatWrapping;
                tex.repeat.set(tilingX, tilingY);
              }
            }

            record.mesh?.traverse((child) => {
              if ((child as THREE.Mesh).isMesh) {
                const wantsCast = !isSoftwareGl && mr.castShadows;
                child.userData.wantsCastShadow = wantsCast;
                child.castShadow = wantsCast;
                child.receiveShadow = !isSoftwareGl && mr.receiveShadows;
                pickables.push(child);
              }
            });
          } else if (record.mesh) {
            record.mesh.traverse((child) => {
              if ((child as THREE.Mesh).isMesh) {
                pickables.push(child);
              }
            });
          }

          // World-space Contact Shadow decal on floor deck (unaffected by entity pitch/roll/Y-scale)
          const wantsContact =
            entity.active &&
            mr.castShadows &&
            mr.meshType !== 'Plane' &&
            mr.meshType !== 'Terrain' &&
            mr.meshType !== 'WaterPlane' &&
            mr.meshType !== 'ClothBanner' &&
            !entity.rigidbody?.useBuoyancy &&
            entity.transform.scale[0] < 6;
          if (wantsContact && !record.contactShadow) {
            const decal = new THREE.Mesh(geoContactShadow, contactShadowMat);
            decal.renderOrder = 3;
            contactShadowRoot.add(decal);
            record.contactShadow = decal;
          } else if (!wantsContact && record.contactShadow) {
            record.contactShadow.removeFromParent();
            record.contactShadow = undefined;
          }
          if (record.contactShadow) {
            const altitude = entity.transform.position[1];
            record.contactShadow.visible = altitude >= -0.5 && altitude <= 2.4;
            const sx = Math.max(0.4, Math.min(3.5, Math.abs(entity.transform.scale[0])));
            const sz = Math.max(0.4, Math.min(3.5, Math.abs(entity.transform.scale[2])));
            record.contactShadow.position.set(
              entity.transform.position[0],
              0.012,
              entity.transform.position[2],
            );
            record.contactShadow.scale.set(sx, 1, sz);
          }
        } else if (entity.decal?.enabled) {
          if (!record.mesh || record.meshType !== 'Plane') {
            if (record.mesh) g.remove(record.mesh);
            const decalMat = new THREE.MeshStandardMaterial({
              color: new THREE.Color(
                entity.decal.tint[0],
                entity.decal.tint[1],
                entity.decal.tint[2],
              ),
              transparent: true,
              opacity: entity.decal.opacity,
              polygonOffset: true,
              polygonOffsetFactor: -4,
              depthWrite: false,
            });
            const decalMesh = new THREE.Mesh(geoPlane, decalMat);
            decalMesh.userData.entityId = entity.id;
            record.primaryMat = decalMat as unknown as THREE.MeshPhysicalMaterial;
            record.mesh = decalMesh;
            record.meshType = 'Plane';
            g.add(decalMesh);
          } else if (record.primaryMat) {
            record.primaryMat.color.setRGB(
              entity.decal.tint[0],
              entity.decal.tint[1],
              entity.decal.tint[2],
              THREE.SRGBColorSpace,
            );
            record.primaryMat.opacity = entity.decal.opacity;
          }
          if (record.mesh) pickables.push(record.mesh);
        } else if (record.mesh) {
          g.remove(record.mesh);
          record.mesh.traverse((child) => {
            const m = child as THREE.Mesh;
            if (m.material) (m.material as THREE.Material).dispose();
          });
          record.mesh = undefined;
          record.meshType = undefined;
          record.primaryMat = undefined;
          record.waterMat = undefined;
        }

        // Editor Helpers (strictly hidden in Runtime or Game View)
        let desiredHelper: 'dir' | 'point' | 'spot' | 'probe' | 'cam' | 'audio' | 'particle' | null = null;
        if (!hideEditorGizmos) {
          if (entity.spotLight?.enabled) desiredHelper = 'spot';
          else if (entity.pointLight?.enabled) desiredHelper = 'point';
          else if (entity.lightProbe?.enabled) desiredHelper = 'probe';
          else if (entity.directionalLight?.enabled) desiredHelper = 'dir';
          else if (entity.camera?.enabled) desiredHelper = 'cam';
          else if (!entity.meshRenderer && (entity.audioReverbZone?.enabled || entity.audioSource?.enabled)) desiredHelper = 'audio';
          else if (!entity.meshRenderer && entity.particleEmitter?.enabled) desiredHelper = 'particle';
        }

        if (desiredHelper !== record.helperKind) {
          if (record.helper) {
            g.remove(record.helper);
            (record.helper.material as THREE.Material).dispose();
            record.helper = undefined;
          }
          record.helperKind = desiredHelper;
          if (desiredHelper === 'point' || desiredHelper === 'dir' || desiredHelper === 'spot') {
            record.helper = new THREE.Mesh(
              geoLightProxy,
              new THREE.MeshBasicMaterial({
                color: 0xfbbf24,
                wireframe: desiredHelper === 'dir',
              }),
            );
            record.helper.userData.entityId = entity.id;
            g.add(record.helper);
          } else if (desiredHelper === 'probe') {
            record.helper = new THREE.Mesh(
              geoLightProxy,
              new THREE.MeshBasicMaterial({
                color: 0x60a5fa,
                wireframe: true,
              }),
            );
            record.helper.userData.entityId = entity.id;
            g.add(record.helper);
          } else if (desiredHelper === 'cam') {
            record.helper = new THREE.Mesh(
              geoCamProxy,
              new THREE.MeshBasicMaterial({ color: 0x60a5fa, wireframe: true }),
            );
            record.helper.userData.entityId = entity.id;
            g.add(record.helper);
          } else if (desiredHelper === 'audio') {
            record.helper = new THREE.Mesh(
              geoLightProxy,
              new THREE.MeshBasicMaterial({ color: 0xa78bfa, wireframe: true }),
            );
            record.helper.userData.entityId = entity.id;
            g.add(record.helper);
          } else if (desiredHelper === 'particle') {
            record.helper = new THREE.Mesh(
              geoLightProxy,
              new THREE.MeshBasicMaterial({ color: 0xf06a35, wireframe: true }),
            );
            record.helper.userData.entityId = entity.id;
            g.add(record.helper);
          }
        }

        if (record.helper) {
          if (record.helperKind === 'point' && entity.pointLight) {
            const c = resolveLightColor(
              entity.pointLight.color,
              entity.pointLight.useKelvin,
              entity.pointLight.kelvin,
            );
            (record.helper.material as THREE.MeshBasicMaterial).color.setRGB(
              c[0],
              c[1],
              c[2],
              THREE.SRGBColorSpace,
            );
          } else if (record.helperKind === 'spot' && entity.spotLight) {
            const c = resolveLightColor(
              entity.spotLight.color,
              entity.spotLight.useKelvin,
              entity.spotLight.kelvin,
            );
            (record.helper.material as THREE.MeshBasicMaterial).color.setRGB(
              c[0],
              c[1],
              c[2],
              THREE.SRGBColorSpace,
            );
          } else if (record.helperKind === 'probe' && entity.lightProbe) {
            (record.helper.material as THREE.MeshBasicMaterial).color.setRGB(
              entity.lightProbe.skyTint[0],
              entity.lightProbe.skyTint[1],
              entity.lightProbe.skyTint[2],
              THREE.SRGBColorSpace,
            );
          }
          pickables.push(record.helper);
        }

        // Attach or remove 4 animated Vehicle wheel sub-meshes
        if (entity.vehicle?.enabled) {
          if (!record.vehicleWheelGroup) {
            const wg = new THREE.Group();
            wg.name = '__VehicleWheels';
            const offsets: Array<[number, number, number]> = [
              [-0.58, -0.35, -0.58],
              [0.58, -0.35, -0.58],
              [-0.58, -0.35, 0.58],
              [0.58, -0.35, 0.58],
            ];
            const pivots: THREE.Group[] = [];
            const spinners: THREE.Mesh[] = [];
            for (const [wx, wy, wz] of offsets) {
              const pivot = new THREE.Group();
              pivot.position.set(wx, wy, wz);
              const wheelMesh = new THREE.Mesh(geoWheel, wheelSharedMat);
              wheelMesh.castShadow = !isSoftwareGl;
              wheelMesh.userData.entityId = entity.id;
              pivot.add(wheelMesh);
              wg.add(pivot);
              pivots.push(pivot);
              spinners.push(wheelMesh);
            }
            g.add(wg);
            record.vehicleWheelGroup = wg;
            record.vehicleWheelPivots = pivots;
            record.vehicleWheelSpinners = spinners;
          }
        } else if (record.vehicleWheelGroup) {
          g.remove(record.vehicleWheelGroup);
          record.vehicleWheelGroup = undefined;
          record.vehicleWheelPivots = undefined;
          record.vehicleWheelSpinners = undefined;
        }
      }

      // Hierarchy sync
      for (const entity of doc.entities) {
        const node = nodeMap.get(entity.id);
        if (!node) continue;
        const targetParent =
          entity.parentId && nodeMap.has(entity.parentId)
            ? nodeMap.get(entity.parentId)!.group
            : entityRoot;
        if (node.group.parent !== targetParent) {
          targetParent.add(node.group);
        }
      }

      // Selection (single + multi-select) & Gizmo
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

      for (const [id, node] of nodeMap.entries()) {
        if (!selSet.has(id) && node.selectionBox) {
          threeScene.remove(node.selectionBox);
          node.selectionBox.dispose();
          node.selectionBox = undefined;
        }
      }

      for (const id of selSet) {
        const sNode = nodeMap.get(id);
        if (!sNode) continue;
        sNode.group.updateWorldMatrix(true, true);
        if (sNode.mesh) {
          const edgeColor = id === selId ? 0xf06a35 : 0x38bdf8;
          if (!sNode.selectionBox) {
            sNode.selectionBox = new THREE.BoxHelper(sNode.mesh, edgeColor);
            threeScene.add(sNode.selectionBox);
          } else {
            (sNode.selectionBox.material as THREE.LineBasicMaterial).color.setHex(edgeColor);
            sNode.selectionBox.update();
          }
        } else if (sNode.selectionBox) {
          threeScene.remove(sNode.selectionBox);
          sNode.selectionBox.dispose();
          sNode.selectionBox = undefined;
        }
      }

      if (selId && nodeMap.has(selId)) {
        const selectedNode = nodeMap.get(selId)!;
        const op = propsRef.current.gizmoOp;
        const snap = propsRef.current.snapSettings;
        if (snap?.enabled) {
          transformControls.setTranslationSnap(Math.max(0.05, snap.translate));
          transformControls.setRotationSnap((Math.max(1, snap.rotateDeg) * Math.PI) / 180);
          transformControls.setScaleSnap(Math.max(0.05, snap.scale));
        } else {
          transformControls.setTranslationSnap(null);
          transformControls.setRotationSnap(null);
          transformControls.setScaleSnap(null);
        }

        if (op !== 'select') {
          gizmoHelper.visible = true;
          if (transformControls.getMode() !== op) {
            transformControls.setMode(op);
          }
          if (transformControls.space !== propsRef.current.gizmoSpace) {
            transformControls.setSpace(propsRef.current.gizmoSpace);
          }
          if (!isDraggingGizmo && transformControls.object !== selectedNode.group) {
            transformControls.attach(selectedNode.group);
          }
        } else if (!isDraggingGizmo) {
          gizmoHelper.visible = false;
          transformControls.detach();
        }
      } else if (!isDraggingGizmo) {
        gizmoHelper.visible = false;
        transformControls.detach();
      }

      debugRayLine.visible = false;
      debugRayHitMesh.visible = false;
    };

    const syncLiveVisuals = (doc: SceneDocument, clockTime: number) => {
      const clothMap = physicsWorld.getClothMeshes();
      const activeCamForLod = getActiveCamera();
      for (const entity of doc.entities) {
        const node = nodeMap.get(entity.id);
        if (!node) continue;
        if (!(isDraggingGizmo && entity.id === draggingEntityId)) {
          node.group.position.set(
            entity.transform.position[0],
            entity.transform.position[1],
            entity.transform.position[2],
          );
          node.group.rotation.set(
            entity.transform.rotation[0] * DEG_TO_RAD,
            entity.transform.rotation[1] * DEG_TO_RAD,
            entity.transform.rotation[2] * DEG_TO_RAD,
            'XYZ',
          );
          node.group.scale.set(
            Math.max(0.01, entity.transform.scale[0]),
            Math.max(0.01, entity.transform.scale[1]),
            Math.max(0.01, entity.transform.scale[2]),
          );
        }

        if (entity.lodGroup?.enabled && node.mesh) {
          if (node.lodGroupObj) {
            node.lodGroupObj.update(activeCamForLod);
            node.mesh.visible = true;
          } else {
            const distToCam = activeCamForLod.position.distanceTo(node.group.position);
            const lodIdx = computeAutoLodIndex(entity.lodGroup, distToCam);
            node.mesh.visible = lodIdx < entity.lodGroup.levels.length;
          }
        }

        // Skeletal AnimationMixer playback with crossFade transitions
        if (node.mixer && entity.animator?.enabled) {
          const desiredClip =
            entity.animator.activeSkeletalClip ??
            entity.animator.clipNames?.[0] ??
            entity.animator.currentState;
          if (desiredClip && node.clips && node.activeClipName !== desiredClip) {
            const clip = node.clips.find((c) => c.name === desiredClip);
            if (clip) {
              const nextAction = node.mixer.clipAction(clip);
              nextAction.reset().play();
              if (node.activeAction && node.activeAction !== nextAction) {
                node.activeAction.crossFadeTo(nextAction, 0.25, true);
              }
              node.activeAction = nextAction;
              node.activeClipName = clip.name;
            }
          }
          node.mixer.setTime(clockTime * Math.max(0, entity.animator.speed || 1));
        }

        // Sync VideoPlayer properties cleanly
        const vEntry = videoPool.get(entity.id);
        if (vEntry && entity.videoPlayer) {
          vEntry.video.loop = entity.videoPlayer.loop;
          vEntry.video.muted = entity.videoPlayer.muted;
          vEntry.video.volume = Math.max(0, Math.min(1, entity.videoPlayer.volume));
          vEntry.video.playbackRate = Math.max(0.1, Math.min(4, entity.videoPlayer.playbackSpeed));
        }

        // Limb animation for Hero Explorer rig
        if (entity.animator?.enabled && entity.tag === 'Player' && node.mesh) {
          const swingSpeed =
            entity.animator.currentState === 'Run'
              ? 12
              : entity.animator.currentState === 'Walk'
              ? 7
              : 2;
          const swingAmp =
            entity.animator.currentState === 'Run'
              ? 0.65
              : entity.animator.currentState === 'Walk'
              ? 0.42
              : 0.05;
          const swing = Math.sin(clockTime * swingSpeed) * swingAmp;
          const lArm = node.mesh.getObjectByName('LeftArm');
          const rArm = node.mesh.getObjectByName('RightArm');
          const lLeg = node.mesh.getObjectByName('LeftLeg');
          const rLeg = node.mesh.getObjectByName('RightLeg');
          if (lArm) lArm.rotation.x = swing;
          if (rArm) rArm.rotation.x = -swing;
          if (lLeg) lLeg.rotation.x = -swing;
          if (rLeg) rLeg.rotation.x = swing;
        }

        // Dynamic Cloth vertex displacement
        if (node.clothGeo && entity.cloth?.enabled) {
          updateClothBannerGeometry(
            node.clothGeo,
            clothMap.get(entity.id),
            entity.cloth.gridWidth,
            entity.cloth.gridHeight,
            entity.cloth.spacing,
            clockTime,
          );
        }

        if (node.shaderTimeUniform) {
          node.shaderTimeUniform.value = clockTime;
        }

        if (node.contactShadow) {
          const altitude = entity.transform.position[1];
          node.contactShadow.visible = entity.active && altitude >= -0.5 && altitude <= 2.4;
          node.contactShadow.position.set(
            entity.transform.position[0],
            0.012,
            entity.transform.position[2],
          );
        }
      }
      emitterOverlay.syncFromPools(physicsWorld.getParticlePools(), doc.entities);
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const restoreDebugMaterialOverrides = () => {
      threeScene.overrideMaterial = null;
      if (savedMaterialMap.size > 0) {
        for (const [mesh, origMat] of savedMaterialMap.entries()) {
          mesh.material = origMat;
        }
        savedMaterialMap.clear();
      }
      while (tempDebugMats.length > 0) {
        tempDebugMats.pop()?.dispose();
      }
      skyDome.visible = true;
    };

    const applyDebugViewOverrides = (doc: SceneDocument, mode: ViewportDebugMode) => {
      restoreDebugMaterialOverrides();
      if (mode === 'Lit' || mode === 'HDR') return;

      if (mode === 'Normal') {
        skyDome.visible = false;
        threeScene.overrideMaterial = debugNormalMat;
        return;
      }
      if (mode === 'Lighting') {
        threeScene.overrideMaterial = debugLightingMat;
        return;
      }
      if (mode === 'Shadow') {
        threeScene.overrideMaterial = debugShadowMat;
        return;
      }
      if (mode === 'Wireframe') {
        skyDome.visible = false;
        threeScene.overrideMaterial = debugWireframeMat;
        return;
      }

      // Per-mesh attribute inspection: Diffuse, Roughness, Metallic, AO, Emission
      for (const ent of doc.entities) {
        const rec = nodeMap.get(ent.id);
        const mr = ent.meshRenderer;
        if (!rec?.mesh || !mr) continue;
        let col = new THREE.Color(1, 1, 1);
        if (mode === 'Diffuse') {
          col.setRGB(mr.albedoColor[0], mr.albedoColor[1], mr.albedoColor[2]);
        } else if (mode === 'Roughness') {
          col.setScalar(mr.roughness);
        } else if (mode === 'Metallic') {
          col.setScalar(mr.metallic);
        } else if (mode === 'AO') {
          col.setScalar(mr.aoMapPath ? 0.65 : 0.92);
        } else if (mode === 'Emission') {
          const eStr = Math.min(1, mr.emissiveStrength * 0.45);
          col.setRGB(
            mr.emissiveColor[0] * eStr,
            mr.emissiveColor[1] * eStr,
            mr.emissiveColor[2] * eStr,
          );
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

      // Update Play Mode Camera Flashlight beam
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

      applyDebugViewOverrides(activeDoc, stats.debugMode);
      if (composer && renderPass) {
        renderPass.camera = cam;
        composer.render();
      } else {
        renderer.render(threeScene, cam);
      }
      restoreDebugMaterialOverrides();

      const drawMs = Math.max(0.2, performance.now() - tStart);
      frameTimeSmoothMs = frameTimeSmoothMs * 0.8 + drawMs * 0.2;
      const nowMs = performance.now();
      if (nowMs - lastPerfPublishMs > 300) {
        lastPerfPublishMs = nowMs;
        const estFps = Math.min(240, Math.round(1000 / Math.max(4.2, frameTimeSmoothMs)));
        const triangles = renderer.info.render.triangles;
        const geometries = renderer.info.memory.geometries;
        const textures = renderer.info.memory.textures;
        const particleCount = emitterOverlay.getActiveCount();
        const vramEstimateMb = Number((textures * 2.4 + geometries * 0.45 + 14).toFixed(1));
        setPerfHud({
          fps: estFps,
          frameMs: Number(frameTimeSmoothMs.toFixed(1)),
          activeLights: stats.activeLights,
          totalLights: stats.totalLights,
          activeClusters: stats.activeClusters,
          shadowCache: stats.shadowCacheStatus,
        });
        propsRef.current.onTelemetrySample?.({
          fps: estFps,
          frameMs: Number(frameTimeSmoothMs.toFixed(1)),
          cpuUpdateMs: Number(lastCpuUpdateMs.toFixed(2)),
          physicsMs: Number(lastPhysicsMs.toFixed(2)),
          renderMs: Number(drawMs.toFixed(2)),
          drawCalls: renderer.info.render.calls,
          triangles,
          vertices: triangles * 3,
          particleCount,
          vramEstimateMb,
          geometries,
          textures,
          programs: renderer.info.programs?.length ?? 0,
          activeLights: stats.activeLights,
          totalLights: stats.totalLights,
          activeClusters: stats.activeClusters,
          shadowCacheState: stats.shadowCacheStatus,
          physicsBackend: physicsWorld.getBackendMode(),
          lightingMode: stats.lightingMode,
          hdrActive: stats.isAdvancedHdr,
          hdrPrecision: supportsHalfFloat && stats.isAdvancedHdr ? 'HalfFloat16' : 'Uint8',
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
          webglBackend: webglBackendLabel,
        });
      }
    };

    function requestRender() {
      if (disposed || propsRef.current.playState === 'play') return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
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
        const scrubTime = propsRef.current.timelinePreviewTime;
        if (scrubTime !== null && scrubTime !== undefined) {
          const previewDoc = cloneScene(activeDoc);
          animSystem.previewPoseAtTime(previewDoc, scrubTime);
          syncLiveVisuals(previewDoc, scrubTime);
        } else {
          syncLiveVisuals(activeDoc, editElapsed);
        }
        const orbitMoved = orbit.update();
        renderNow();
        let hasAnimatedShader = false;
        if (!isSoftwareGl) {
          for (const node of nodeMap.values()) {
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
              (!isSoftwareGl && ((orbit.enableDamping && orbitMoved) || hasAnimatedShader || hasPlayingParticles)))
          ) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    syncSceneRef.current = () => {
      if (propsRef.current.playState === 'edit') {
        syncSceneGraph(propsRef.current.sceneDoc);
        requestRender();
      }
    };

    const advanceRuntimeSlice = (dt: number) => {
      if (!runtimeSceneCopy) return;
      const cpuStart = performance.now();
      const env = clampEnvironmentSettings(runtimeSceneCopy.environment);
      const scaledDt = dt * Math.max(0, env.timeScale);
      playElapsed += scaledDt;

      const scriptInput = {
        w: keysHeld.w,
        a: keysHeld.a,
        s: keysHeld.s,
        d: keysHeld.d,
        space: keysHeld.space,
        shift: keysHeld.shift,
      };

      const physStart = performance.now();
      fixedAccumulator.advance(scaledDt, FIXED_DT, (fdt) => {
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
        propsRef.current.onConsoleLog?.(
          'INFO',
          'AnimationEvent',
          `${animEv.entityName} fired "${animEv.eventName}"`,
        );
      }
      stepNavMeshAgents(runtimeSceneCopy, scaledDt);

      // Interactive Play Mode Physics Grabber + Projectile Collisions & Explosive Barrels
      const playCam = getActiveCamera();
      playCam.getWorldPosition(_focusPos);
      playCam.getWorldDirection(_forward);
      const camPosArr: [number, number, number] = [_focusPos.x, _focusPos.y, _focusPos.z];
      const camDirArr: [number, number, number] = [_forward.x, _forward.y, _forward.z];
      if (playerPhysState.grabbedEntityId) {
        stepPhysicsGrabber(playerPhysState, runtimeSceneCopy, camPosArr, camDirArr, scaledDt);
      }

      // Tick projectile lifetimes and detect explosive hits
      let sceneStructureMutated = false;
      for (let pi = activeProjectiles.length - 1; pi >= 0; pi--) {
        const proj = activeProjectiles[pi];
        proj.ageSec += scaledDt;
        const projEnt = runtimeSceneCopy.entities.find((e) => e.id === proj.entityId);
        if (!projEnt || proj.ageSec >= proj.maxAgeSec) {
          if (projEnt) {
            runtimeSceneCopy.entities = runtimeSceneCopy.entities.filter((e) => e.id !== proj.entityId);
            sceneStructureMutated = true;
          }
          activeProjectiles.splice(pi, 1);
          continue;
        }
        // Check proximity impact against Explosive entities or high-speed collisions
        for (let ei = runtimeSceneCopy.entities.length - 1; ei >= 0; ei--) {
          const target = runtimeSceneCopy.entities[ei];
          if (!target.active || target.id === proj.entityId || target.tag === 'Projectile') continue;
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
            if (target.tag === 'Explosive' || proj.kind === 'PlasmaOrb') {
              sharedProceduralAudio.playExplosion();
              const boomPos: [number, number, number] = [...target.transform.position];
              if (target.tag === 'Explosive') {
                runtimeSceneCopy.entities.splice(ei, 1);
                sceneStructureMutated = true;
              }
              applyRadialExplosionImpulse(runtimeSceneCopy, boomPos, 8.5, 18.0);
              activePopups.push({
                id: `pop_${Date.now()}_${Math.random()}`,
                text: target.tag === 'Explosive' ? 'BOOM -120' : '-45 PLASMA',
                color: '#F59E0B',
                worldPos: [boomPos[0], boomPos[1] + 0.9, boomPos[2]],
                ageSec: 0,
                durationSec: 1.4,
              });
            } else {
              sharedProceduralAudio.playImpact(0.75);
              activePopups.push({
                id: `pop_${Date.now()}_${Math.random()}`,
                text: proj.kind === 'BouncyRubber' ? 'BOING!' : '-28 HIT',
                color: '#38BDF8',
                worldPos: [
                  target.transform.position[0],
                  target.transform.position[1] + 0.8,
                  target.transform.position[2],
                ],
                ageSec: 0,
                durationSec: 1.1,
              });
            }
            break;
          }
        }
      }

      // Age Floating Damage Popups
      activePopups = activePopups
        .map((p) => ({
          ...p,
          ageSec: p.ageSec + scaledDt,
        }))
        .filter((p) => p.ageSec < p.durationSec);

      if (sceneStructureMutated) {
        syncSceneGraph(runtimeSceneCopy);
      }

      // SoftBody vertex deformation, 3D Fluid SPH, Vehicle wheel & chassis dynamics + Netcode replication
      for (const ent of runtimeSceneCopy.entities) {
        if (!ent.active) continue;
        if (ent.softBody?.enabled) {
          const prevSb = softBodyStates.get(ent.id) ?? {
            compressionY: 0,
            velocityY: 0,
            radialBulge: 1,
          };
          const sb = stepSoftBodyVolume(prevSb, ent.softBody, ent.transform.position[1], scaledDt);
          softBodyStates.set(ent.id, sb);
          const node = nodeMap.get(ent.id);
          if (node?.softBodyGeo && node.softBodyBasePositions) {
            const squashY = Math.max(0.45, 1 + sb.compressionY);
            const bulgeXZ = Math.max(0.75, sb.radialBulge);
            const posAttr = node.softBodyGeo.getAttribute('position') as THREE.BufferAttribute;
            const arr = posAttr.array as Float32Array;
            const base = node.softBodyBasePositions;
            const len = arr.length;
            for (let vi = 0; vi < len; vi += 3) {
              const bx = base[vi];
              const by = base[vi + 1];
              const bz = base[vi + 2];
              const bottomT = Math.max(0, Math.min(1, 0.5 - by));
              const localBulge = 1.0 + (bulgeXZ - 1.0) * (0.45 + bottomT * 0.75);
              arr[vi] = bx * localBulge;
              arr[vi + 1] = -0.5 + (by + 0.5) * squashY;
              arr[vi + 2] = bz * localBulge;
            }
            posAttr.needsUpdate = true;
          } else if (node?.mesh) {
            const squashY = Math.max(0.55, 1 + sb.compressionY);
            const bulgeXZ = Math.max(0.7, sb.radialBulge);
            node.mesh.scale.set(bulgeXZ, squashY, bulgeXZ);
          }
        }
        if (ent.vehicle?.enabled) {
          const throttle = (scriptInput.w ? 1 : 0) - (scriptInput.s ? 1 : 0);
          const steer = (scriptInput.a ? 1 : 0) - (scriptInput.d ? 1 : 0);
          const prevSpeedMs = vehicleSpeeds.get(ent.id) ?? 0;
          const vStep = stepVehicleSuspension(
            ent.vehicle,
            throttle,
            steer,
            scriptInput.space,
            prevSpeedMs,
            scaledDt,
          );
          vehicleSpeeds.set(ent.id, vStep.nextSpeedMs);
          ent.vehicle.currentSpeedKmh = vStep.telemetry.speedKmh;
          if (Math.abs(vStep.nextSpeedMs) > 0.01) {
            const nextYaw = ent.transform.rotation[1] + steer * ent.vehicle.maxSteerDeg * scaledDt * 0.85;
            const yawRad = nextYaw * DEG_TO_RAD;
            ent.transform.rotation = [ent.transform.rotation[0], nextYaw, ent.transform.rotation[2]];
            ent.transform.position = [
              ent.transform.position[0] - Math.sin(yawRad) * vStep.nextSpeedMs * scaledDt,
              ent.transform.position[1],
              ent.transform.position[2] - Math.cos(yawRad) * vStep.nextSpeedMs * scaledDt,
            ];
          }
          const vNode = nodeMap.get(ent.id);
          if (vNode?.vehicleWheelPivots && vNode.vehicleWheelSpinners) {
            const steerAngleRad = steer * ent.vehicle.maxSteerDeg * DEG_TO_RAD * 0.65;
            vNode.vehicleWheelPivots[0].rotation.y = steerAngleRad;
            vNode.vehicleWheelPivots[1].rotation.y = steerAngleRad;
            const wheelSpin = (vStep.nextSpeedMs / 0.24) * scaledDt;
            for (let wi = 0; wi < vNode.vehicleWheelSpinners.length; wi++) {
              vNode.vehicleWheelSpinners[wi].rotation.x -= wheelSpin;
              const suspLift = (0.35 - vStep.telemetry.wheelCompressions[wi] * 0.14);
              vNode.vehicleWheelPivots[wi].position.y = -suspLift;
            }
          }
          if (vNode?.mesh) {
            vNode.mesh.rotation.x = THREE.MathUtils.lerp(vNode.mesh.rotation.x, -throttle * 0.045, 0.15);
            vNode.mesh.rotation.z = THREE.MathUtils.lerp(
              vNode.mesh.rotation.z,
              steer * Math.min(1, Math.abs(vStep.nextSpeedMs) / 8) * 0.06,
              0.15,
            );
          }
        }
      }

      // 3D SPH Fluid Dynamics step
      sphFluidSolver.step(runtimeSceneCopy.entities, scaledDt);
      fluidOverlayMgr.sync(sphFluidSolver.particles);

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

      replaySampleTick++;
      if (replaySampleTick % 4 === 0) {
        replayBuffer.record(runtimeSceneCopy, playElapsed);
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
        netEng.dispatchRpc(
          rpc.senderEntityId,
          rpc.kind,
          rpc.methodName,
          rpc.payload,
          runtimeSceneCopy,
        );
      }
      netEng.step(runtimeSceneCopy, scaledDt);
      propsRef.current.onNetSnapshotsSample?.(netEng.getLatestSnapshots());

      for (const oneShot of propsRef.current.csharpRuntime.drainAudioOneShots()) {
        audioRuntime.playOneShot(oneShot.volume, oneShot.pitch ?? 1.0);
      }

      for (const sceneTarget of propsRef.current.csharpRuntime.drainSceneLoadRequests()) {
        if (propsRef.current.onSceneLoadRequest) {
          propsRef.current.onSceneLoadRequest(sceneTarget);
        } else {
          propsRef.current.onConsoleLog?.(
            'INFO',
            'C# Script',
            `SceneManager.LoadScene("${sceneTarget}") requested.`,
          );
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

      // Update WebAudio HRTF 3D Listener & Spatial Reverb Zones from active camera pose
      const activeCam = getActiveCamera();
      activeCam.getWorldPosition(_focusPos);
      activeCam.getWorldDirection(_forward);
      _camUp.copy(activeCam.up).applyQuaternion(activeCam.quaternion).normalize();
      audioRuntime.updateListener(
        [_focusPos.x, _focusPos.y, _focusPos.z],
        [_forward.x, _forward.y, _forward.z],
        [_camUp.x, _camUp.y, _camUp.z],
      );
      audioRuntime.update(runtimeSceneCopy);
      syncLiveVisuals(runtimeSceneCopy, playElapsed);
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

        activeCam.updateMatrixWorld();
        _vpMat.multiplyMatrices(activeCam.projectionMatrix, activeCam.matrixWorldInverse);
        setViewProjMatrix(Array.from(_vpMat.elements));
        setFloatingPopups([...activePopups]);
        setPlayHudSnapshot({
          active: true,
          grabbedEntityName: grabbedEnt?.name ?? null,
          hoverTargetName: hover.entityName,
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
        setRuntimeHudEntities(
          runtimeSceneCopy.entities.map((e) => ({
            ...e,
            transform: {
              position: [...e.transform.position] as [number, number, number],
              rotation: [...e.transform.rotation] as [number, number, number],
              scale: [...e.transform.scale] as [number, number, number],
            },
            uiCanvas: e.uiCanvas ? { ...e.uiCanvas } : undefined,
            uiElement: e.uiElement ? { ...e.uiElement, color: [...e.uiElement.color] as [number, number, number, number] } : undefined,
          })),
        );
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
      else frameId = requestAnimationFrame(playTick);
    };

    startPlayRef.current = () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderBusy = false;
      renderDirty = false;
      fixedAccumulator.reset();
      physicsWorld.reset();
      replayBuffer.clear();
      replaySampleTick = 0;
      softBodyStates.clear();
      vehicleSpeeds.clear();
      playerPhysState = createInitialPlayerPhysicsState();
      activeProjectiles = [];
      activePopups = [];
      propsRef.current.csharpRuntime.resetInstances();
      runtimeSceneCopy = cloneScene(propsRef.current.sceneDoc);
      runtimeSceneCopy.environment = clampEnvironmentSettings(runtimeSceneCopy.environment);
      playElapsed = 0;
      lastTickMs = performance.now();
      lastHudPublishMs = 0;
      orbit.enabled = false;
      audioRuntime.start(runtimeSceneCopy);
      for (const [eid, vEntry] of videoPool.entries()) {
        const ent = runtimeSceneCopy.entities.find((e) => e.id === eid);
        if (!ent?.videoPlayer || ent.videoPlayer.playOnAwake) {
          vEntry.video.currentTime = 0;
          vEntry.video.play().catch(() => {});
        }
      }
      syncSceneGraph(runtimeSceneCopy);
      const initEval = evaluateEnvironment(runtimeSceneCopy.environment);
      setRuntimeHudTime({
        hours: runtimeSceneCopy.environment.timeOfDayHours,
        phase: initEval.phaseName,
      });
      setPlayHudSnapshot({
        active: true,
        grabbedEntityName: null,
        hoverTargetName: null,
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
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderBusy = false;
      renderDirty = false;
      audioRuntime.setPaused(true);
      for (const vEntry of videoPool.values()) {
        vEntry.video.pause();
      }
      requestRender();
    };

    resumePlayRef.current = () => {
      if (!runtimeSceneCopy) return;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderBusy = false;
      renderDirty = false;
      lastTickMs = performance.now();
      audioRuntime.setPaused(false);
      for (const vEntry of videoPool.values()) {
        vEntry.video.play().catch(() => {});
      }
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
      syncLiveVisuals(runtimeSceneCopy, playElapsed);
      requestRender();
    };

    stopPlayRef.current = () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderBusy = false;
      renderDirty = false;
      audioRuntime.stop();
      for (const vEntry of videoPool.values()) {
        vEntry.video.pause();
        vEntry.video.currentTime = 0;
      }
      fixedAccumulator.reset();
      physicsWorld.reset();
      if (runtimeSceneCopy) {
        propsRef.current.csharpRuntime.notifyDestroy(runtimeSceneCopy);
      }
      propsRef.current.csharpRuntime.resetInstances();
      runtimeSceneCopy = null;
      playerPhysState = createInitialPlayerPhysicsState();
      activeProjectiles = [];
      activePopups = [];
      playerFlashlight.visible = false;
      sphFluidSolver.clear();
      fluidOverlayMgr.sync([]);
      (propsRef.current.netEngine ?? fallbackNetEngine).reset();
      emitterOverlay.syncFromPools(physicsWorld.getParticlePools());
      setRuntimeHudTime(null);
      setRuntimeHudEntities(null);
      setPlayHudSnapshot(null);
      setFloatingPopups([]);
      orbit.enabled = propsRef.current.viewMode === 'scene';
      syncSceneGraph(propsRef.current.sceneDoc);
      requestRender();
    };

    let isDraggingGizmo = false;
    let draggingEntityId: string | null = null;
    let rightMouseHeld = false;
    let flyLookActive = false;
    let flyVelocity: [number, number, number] = [0, 0, 0];
    let flyLoopRaf = 0;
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

    const syncOrthoFrustumFromDistance = () => {
      const dist = Math.max(1.5, editorCamera.position.distanceTo(orbit.target));
      const aspect = Math.max(0.2, editorCamera.aspect);
      const halfH = Math.max(1.2, dist * Math.tan((editorCamera.fov * 0.5) * DEG_TO_RAD));
      orthoCamera.left = -halfH * aspect;
      orthoCamera.right = halfH * aspect;
      orthoCamera.top = halfH;
      orthoCamera.bottom = -halfH;
      orthoCamera.updateProjectionMatrix();
    };

    const updateOrbitEnabled = () => {
      const isEditScene =
        propsRef.current.playState === 'edit' && propsRef.current.viewMode === 'scene';
      const inFly = propsRef.current.navMode === 'fly' || rightMouseHeld;
      const sculpting = Boolean(propsRef.current.terrainBrush?.enabled) && isSculptingTerrain;
      orbit.enabled =
        isEditScene &&
        !isDraggingGizmo &&
        transformControls.axis === null &&
        !inFly &&
        !sculpting;
    };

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
        (transformControls as unknown as { camera: THREE.Camera }).camera = activeEdCam;
      }
      orbit.update();
      syncFlyAnglesFromCamera();
      updateOrbitEnabled();
      requestRender();
    };

    focusSelectedRef.current = () => {
      const selId = propsRef.current.selectedId;
      if (!selId) return;
      const node = nodeMap.get(selId);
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
      orbit.target.copy(_worldBoxCenter);
      editorCamera.position.copy(_worldBoxCenter).addScaledVector(_forward, dist);
      orthoCamera.position.copy(editorCamera.position);
      syncOrthoFrustumFromDistance();
      orbit.update();
      requestRender();
    };

    applyCameraCommandRef.current = (cmd) => {
      if (cmd.type === 'frameAll') {
        const allBox = new THREE.Box3();
        for (const node of nodeMap.values()) {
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
        orbit.target.set(...pose.target);
        editorCamera.position.set(
          pose.target[0] + dist * 0.58,
          pose.target[1] + dist * 0.42,
          pose.target[2] + dist * 0.72,
        );
      } else {
        const dist = Math.max(4, editorCamera.position.distanceTo(orbit.target));
        const pose = computeCardinalCameraPose(
          cmd.view ?? 'reset',
          [orbit.target.x, orbit.target.y, orbit.target.z],
          dist,
        );
        orbit.target.set(...pose.target);
        editorCamera.position.set(...pose.position);
      }
      orthoCamera.position.copy(editorCamera.position);
      syncOrthoFrustumFromDistance();
      orbit.update();
      requestRender();
    };

    transformControls.addEventListener('axis-changed', updateOrbitEnabled);

    transformControls.addEventListener('dragging-changed', (event) => {
      const active = Boolean(event.value);
      if (active) {
        isDraggingGizmo = true;
        draggingEntityId = propsRef.current.selectedId;
        updateOrbitEnabled();
      } else {
        const targetId = draggingEntityId ?? propsRef.current.selectedId;
        if (targetId) {
          const node = nodeMap.get(targetId);
          if (node) {
            if (node.selectionBox) node.selectionBox.update();
            const g = node.group;
            let pos: [number, number, number] = [
              Number(g.position.x.toFixed(3)),
              Number(g.position.y.toFixed(3)),
              Number(g.position.z.toFixed(3)),
            ];
            let rot: [number, number, number] = [
              Number((g.rotation.x * RAD_TO_DEG).toFixed(2)),
              Number((g.rotation.y * RAD_TO_DEG).toFixed(2)),
              Number((g.rotation.z * RAD_TO_DEG).toFixed(2)),
            ];
            const scl: [number, number, number] = [
              Number(Math.max(0.01, g.scale.x).toFixed(3)),
              Number(Math.max(0.01, g.scale.y).toFixed(3)),
              Number(Math.max(0.01, g.scale.z).toFixed(3)),
            ];
            // Shift-Drag Surface Magnet Normal Align against scene geometry below
            if (keysHeld.shift) {
              const otherPickables = pickables.filter((p) => p.userData.entityId !== targetId);
              raycaster.set(
                new THREE.Vector3(pos[0], pos[1] + 2.5, pos[2]),
                new THREE.Vector3(0, -1, 0),
              );
              const hits = raycaster.intersectObjects(otherPickables, false);
              if (hits.length > 0 && hits[0].face) {
                const n = hits[0].face.normal.clone();
                const snapped = computeSurfaceMagnetPose(
                  [hits[0].point.x, hits[0].point.y, hits[0].point.z],
                  [n.x, n.y, n.z],
                  scl,
                );
                pos = snapped.position;
                rot = snapped.rotation;
              }
            }
            propsRef.current.onTransformCommit(targetId, pos, rot, scl);
          }
        }
        isDraggingGizmo = false;
        draggingEntityId = null;
        updateOrbitEnabled();
        requestRender();
      }
    });

    transformControls.addEventListener('objectChange', () => {
      const activeId = draggingEntityId ?? propsRef.current.selectedId;
      if (activeId) {
        const node = nodeMap.get(activeId);
        if (node?.selectionBox) node.selectionBox.update();
      }
      requestRender();
    });

    transformControls.addEventListener('change', () => {
      requestRender();
    });

    orbit.addEventListener('change', () => {
      if (propsRef.current.projectionMode === 'ortho') {
        editorCamera.position.copy(orthoCamera.position);
        syncOrthoFrustumFromDistance();
      }
      requestRender();
    });

    let downPos = { x: 0, y: 0 };
    let pointerDownInside = false;
    let isSculptingTerrain = false;
    let activeSculptTerrainId: string | null = null;
    let workingHeightmap: number[] | null = null;
    let workingSplatmap: number[] | null = null;
    let workingFoliage: TerrainFoliageInstance[] | null = null;

    const getSelectedTerrainNode = () => {
      const selId = propsRef.current.selectedId;
      if (!selId) return null;
      const ent = propsRef.current.sceneDoc.entities.find((e) => e.id === selId);
      if (!ent || ent.meshRenderer?.meshType !== 'Terrain') return null;
      const node = nodeMap.get(selId);
      if (!node || !node.mesh || !node.terrainGeo) return null;
      return { entity: ent, node };
    };

    const raycastAndSculptTerrain = (clientX: number, clientY: number, applyStroke: boolean) => {
      const brush = propsRef.current.terrainBrush;
      if (!brush?.enabled || propsRef.current.playState !== 'edit' || propsRef.current.viewMode !== 'scene') {
        brushRingMesh.visible = false;
        return false;
      }
      const selectedTerrain = getSelectedTerrainNode();
      if (!selectedTerrain) {
        brushRingMesh.visible = false;
        return false;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) return false;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, getEditorCamera());
      const hits = raycaster.intersectObject(selectedTerrain.node.mesh!, true);
      if (hits.length === 0) {
        brushRingMesh.visible = false;
        return false;
      }
      const hitPoint = hits[0].point;
      const ringRadiusWorld = Math.max(
        0.35,
        brush.radius *
          Math.max(
            selectedTerrain.entity.transform.scale[0],
            selectedTerrain.entity.transform.scale[2],
          ),
      );
      brushRingMesh.visible = true;
      brushRingMesh.position.set(hitPoint.x, hitPoint.y + 0.05, hitPoint.z);
      brushRingMesh.scale.set(ringRadiusWorld, 1, ringRadiusWorld);

      if (applyStroke && selectedTerrain.node.terrainGeo) {
        const localPt = selectedTerrain.node.group.worldToLocal(hitPoint.clone());
        const normU = localPt.x + 0.5;
        const normV = localPt.z + 0.5;
        const currentHeights =
          workingHeightmap ??
          selectedTerrain.entity.meshRenderer?.heightmapData ??
          createInitialTerrainHeightmap(TERRAIN_SEG_X, TERRAIN_SEG_Z);

        activeSculptTerrainId = selectedTerrain.entity.id;

        if (brush.mode === 'PaintSplat') {
          const baseSplat =
            workingSplatmap ??
            selectedTerrain.entity.meshRenderer?.splatmapWeights ??
            createInitialTerrainSplatmap(currentHeights, TERRAIN_SEG_X, TERRAIN_SEG_Z);
          workingSplatmap = applyTerrainSplatBrush(
            baseSplat,
            currentHeights,
            TERRAIN_SEG_X,
            TERRAIN_SEG_Z,
            normU,
            normV,
            brush.splatLayer ?? 0,
            brush.radius,
            brush.strength,
          );
          updateTerrainGeometryHeights(selectedTerrain.node.terrainGeo, currentHeights, workingSplatmap);
          selectedTerrain.node.terrainSplatRef = workingSplatmap;
          propsRef.current.onTerrainSplatChange?.(selectedTerrain.entity.id, workingSplatmap, false);
        } else if (brush.mode === 'ScatterFoliage' || brush.mode === 'EraseFoliage') {
          const baseFoliage =
            workingFoliage ?? selectedTerrain.entity.meshRenderer?.foliageInstances ?? [];
          workingFoliage = applyFoliageBrush(
            baseFoliage,
            currentHeights,
            TERRAIN_SEG_X,
            TERRAIN_SEG_Z,
            normU,
            normV,
            brush.radius,
            brush.mode,
            brush.foliageKind ?? 'PineTree',
            brush.foliageDensity ?? 3,
          );
          selectedTerrain.node.foliageRenderer?.sync(
            workingFoliage,
            selectedTerrain.entity.transform,
          );
          propsRef.current.onTerrainFoliageChange?.(selectedTerrain.entity.id, workingFoliage, false);
        } else {
          workingHeightmap = applyTerrainBrush(
            currentHeights,
            TERRAIN_SEG_X,
            TERRAIN_SEG_Z,
            normU,
            normV,
            brush.mode,
            brush.radius,
            brush.strength * 0.25,
            brush.flattenHeight,
          );
          updateTerrainGeometryHeights(
            selectedTerrain.node.terrainGeo,
            workingHeightmap,
            selectedTerrain.entity.meshRenderer?.splatmapWeights,
          );
          selectedTerrain.node.terrainHmRef = workingHeightmap;
          propsRef.current.onTerrainHeightmapChange?.(selectedTerrain.entity.id, workingHeightmap, false);
        }
      }
      requestRender();
      return true;
    };

    const onContextMenu = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('contextmenu', onContextMenu);

    const onPointerDown = (e: PointerEvent) => {
      audioRuntime.unlock();
      if (e.target !== renderer.domElement) return;
      if (isDraggingGizmo || transformControls.axis !== null) return;
      downPos = { x: e.clientX, y: e.clientY };
      pointerDownInside = true;
      lastLookClient = { x: e.clientX, y: e.clientY, valid: true };

      if (e.button === 2) {
        rightMouseHeld = true;
        syncFlyAnglesFromCamera();
        updateOrbitEnabled();
        propsRef.current.onRightMouseChange?.(true);
        startFlyLoopIfNeeded();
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
          syncSceneGraph(runtimeSceneCopy);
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
        if (raycastAndSculptTerrain(e.clientX, e.clientY, true)) {
          isSculptingTerrain = true;
          updateOrbitEnabled();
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

      if (isSculptingTerrain) {
        raycastAndSculptTerrain(e.clientX, e.clientY, true);
      } else if (propsRef.current.terrainBrush?.enabled && e.target === renderer.domElement) {
        raycastAndSculptTerrain(e.clientX, e.clientY, false);
      } else if (brushRingMesh.visible) {
        brushRingMesh.visible = false;
        requestRender();
      }

      if (
        propsRef.current.onCursorWorldMove &&
        e.target === renderer.domElement &&
        propsRef.current.playState === 'edit' &&
        propsRef.current.viewMode === 'scene'
      ) {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width > 1 && rect.height > 1) {
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, getEditorCamera());
          const hits = raycaster.intersectObjects(pickables, false);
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
        updateOrbitEnabled();
      }
      if (e.button === 0 && flyLookActive) {
        flyLookActive = false;
      }
      if (isSculptingTerrain) {
        isSculptingTerrain = false;
        if (activeSculptTerrainId) {
          if (workingHeightmap) {
            propsRef.current.onTerrainHeightmapChange?.(activeSculptTerrainId, workingHeightmap, true);
          }
          if (workingSplatmap) {
            propsRef.current.onTerrainSplatChange?.(activeSculptTerrainId, workingSplatmap, true);
          }
          if (workingFoliage) {
            propsRef.current.onTerrainFoliageChange?.(activeSculptTerrainId, workingFoliage, true);
          }
        }
        activeSculptTerrainId = null;
        workingHeightmap = null;
        workingSplatmap = null;
        workingFoliage = null;
        updateOrbitEnabled();
        pointerDownInside = false;
        return;
      }

      const wasInside = pointerDownInside;
      pointerDownInside = false;
      if (!wasInside || propsRef.current.playState !== 'edit' || propsRef.current.viewMode === 'game') {
        return;
      }
      if (isDraggingGizmo || transformControls.axis !== null) return;
      if (e.button !== 0 || e.altKey) return;
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      if (dist > 4) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, getEditorCamera());
      const hits = raycaster.intersectObjects(pickables, false);
      const additive = e.ctrlKey || e.metaKey || e.shiftKey;
      if (hits.length > 0) {
        const hitEntityId = hits[0].object.userData.entityId as string | undefined;
        propsRef.current.onSelectEntity(hitEntityId ?? null, additive);
      } else if (!additive) {
        propsRef.current.onSelectEntity(null, false);
      }
    };

    viewportDropRef.current = (clientX, clientY, payload) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) return;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, getEditorCamera());
      const hits = raycaster.intersectObjects(pickables, false);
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

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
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
        if (anyFlyKeyHeld()) {
          applyOneFlyStep(0.035);
        }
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
      keysHeld.w = false;
      keysHeld.a = false;
      keysHeld.s = false;
      keysHeld.d = false;
      keysHeld.q = false;
      keysHeld.e = false;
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
        updateOrbitEnabled();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearKeys();
        return;
      }
      if (shouldIgnoreEditorKeyTarget(e.target as HTMLElement | null)) {
        return;
      }
      if (e.code === 'KeyW') keysHeld.w = true;
      if (e.code === 'KeyA') keysHeld.a = true;
      if (e.code === 'KeyS') keysHeld.s = true;
      if (e.code === 'KeyD') keysHeld.d = true;
      if (e.code === 'KeyQ') keysHeld.q = true;
      if (e.code === 'KeyE') keysHeld.e = true;
      if (e.code === 'Space') keysHeld.space = true;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keysHeld.shift = true;
      if (e.code === 'ControlLeft' || e.code === 'ControlRight') keysHeld.ctrl = true;

      if (propsRef.current.playState === 'play' && runtimeSceneCopy && !e.repeat) {
        if (e.code === 'KeyE') {
          const playCam = getActiveCamera();
          playCam.getWorldPosition(_focusPos);
          playCam.getWorldDirection(_forward);
          const res = tryToggleGrabEntity(
            playerPhysState,
            runtimeSceneCopy,
            physicsWorld,
            [_focusPos.x, _focusPos.y, _focusPos.z],
            [_forward.x, _forward.y, _forward.z],
          );
          sharedProceduralAudio.playGrab();
          setPlayHudSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  grabbedEntityName: res.grabbed ? res.entityName : null,
                }
              : null,
          );
          return;
        }
        if (e.code === 'KeyF') {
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
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyW') keysHeld.w = false;
      if (e.code === 'KeyA') keysHeld.a = false;
      if (e.code === 'KeyS') keysHeld.s = false;
      if (e.code === 'KeyD') keysHeld.d = false;
      if (e.code === 'KeyQ') keysHeld.q = false;
      if (e.code === 'KeyE') keysHeld.e = false;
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
        const dataUrl = renderer.domElement.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `ORVEX_${Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        propsRef.current.onConsoleLog?.('INFO', 'Viewport', 'Captured high-resolution PNG screenshot.');
      } catch {
        propsRef.current.onConsoleLog?.('WARN', 'Viewport', 'PNG screenshot capture failed in current WebGL context.');
      }
    };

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
        renderer.setSize(w, h);
        if (composer) composer.setSize(w, h);
        if (bloomPass) bloomPass.resolution.set(w, h);
        renderNow();
      }
    });
    resizeObserver.observe(container);

    syncSceneGraph(propsRef.current.sceneDoc);
    if (!isSoftwareGl) {
      renderer.compile(threeScene, editorCamera);
    }
    orbit.update();
    renderNow();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      cancelAnimationFrame(flyLoopRaf);
      clearTimeout(frameId);
      audioRuntime.stop();
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      for (const [id, node] of nodeMap.entries()) {
        disposeEntityNode(node, id);
      }
      nodeMap.clear();
      for (const tex of textureCache.values()) {
        tex.dispose();
      }
      textureCache.clear();
      for (const vEntry of videoPool.values()) {
        vEntry.video.pause();
        vEntry.video.removeAttribute('src');
        vEntry.video.load();
        vEntry.texture.dispose();
      }
      videoPool.clear();
      dynamicLightPool.dispose();
      lightOverlayMgr.dispose();
      collaboratorOverlayMgr.dispose();
      volumeOverlayMgr.dispose();
      voxelGiOverlayMgr.dispose();
      hitboxOverlayMgr.dispose();
      netGhostOverlayMgr.dispose();
      fluidOverlayMgr.dispose();
      transformControls.dispose();
      orbit.dispose();
      composer?.dispose();
      debugNormalMat.dispose();
      debugLightingMat.dispose();
      debugShadowMat.dispose();
      debugWireframeMat.dispose();
      weatherField.dispose();
      emitterOverlay.dispose();
      navMeshVis.dispose();
      procTextures.dispose();
      contactShadowMat.dispose();
      debugRayGeo.dispose();
      debugRayMat.dispose();
      debugRayHitMesh.geometry.dispose();
      (debugRayHitMesh.material as THREE.Material).dispose();
      brushRingGeo.dispose();
      brushRingMat.dispose();
      skyGeo.dispose();
      skyMat.dispose();
      iblGeo.dispose();
      iblMat.dispose();
      geoCube.dispose();
      geoSphere.dispose();
      geoPlane.dispose();
      geoWaterPlane.dispose();
      geoCylinder.dispose();
      geoCapsule.dispose();
      geoWheel.dispose();
      wheelSharedMat.dispose();
      geoContactShadow.dispose();
      geoLightProxy.dispose();
      geoCamProxy.dispose();
      currentEnvTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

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
  ]);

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
        if (e.dataTransfer.types.includes('application/x-orvex-asset')) {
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
        const raw = e.dataTransfer.getData('application/x-orvex-asset');
        if (!raw) return;
        e.preventDefault();
        try {
          const parsed = JSON.parse(raw) as { type: string; path: string; name: string };
          viewportDropRef.current?.(e.clientX, e.clientY, parsed);
        } catch {
          // Ignore invalid drop payload
        }
      }}
    >
      <div
        ref={mountRef}
        data-testid="viewport-canvas-mount"
        className="w-full h-full"
      />

      {dragHoverActive && (
        <div className="pointer-events-none absolute inset-2 border border-dashed border-blue-500/70 bg-blue-500/5 z-20 flex items-center justify-center rounded-lg">
          <span className="px-3 py-1.5 unity-glass-bar rounded-md text-xs font-medium text-zinc-100">
            Drop asset into 3D scene
          </span>
        </div>
      )}

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-950 text-xs text-zinc-100 p-6">
          {webglError}
        </div>
      )}

      <HUDCanvasOverlay
        entities={playState !== 'edit' && runtimeHudEntities ? runtimeHudEntities : sceneDoc.entities}
        visible={showHudOverlay}
        interactive={playState === 'play'}
        editMode={playState === 'edit'}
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
        onSelectAmmo={(kind) => selectAmmoRef.current?.(kind)}
        onToggleFlashlight={() => toggleFlashlightRef.current?.()}
        onSelectEntity={(id) => onSelectEntity(id, false)}
        onUpdateUiElementOffset={onUpdateUiElementOffset}
        onButtonClick={onHudButtonClick}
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

          <div
            data-testid="viewport-perf-hud"
            className="pointer-events-none flex items-center gap-1.5 px-2 py-1 unity-glass-bar rounded-md text-[10px] font-mono tabular-nums text-zinc-400 shadow-lg shrink-0"
          >
            <span className="text-sky-400 font-semibold">{perfHud.fps} FPS</span>
            <span className="text-zinc-600">·</span>
            <span>{perfHud.frameMs}ms</span>
            <span className="text-zinc-600">·</span>
            <span>
              Lights {perfHud.activeLights}/{perfHud.totalLights}
            </span>
            <span className="text-zinc-600">·</span>
            <span
              className={
                perfHud.shadowCache === 'CACHED'
                  ? 'text-sky-400'
                  : perfHud.shadowCache === 'LIVE'
                  ? 'text-emerald-400'
                  : 'text-zinc-500'
              }
            >
              {perfHud.shadowCache}
            </span>
          </div>
        </div>
      </div>

      <div
        style={{ bottom: `${insetBottom}px`, left: `${insetLeft}px` }}
        className="pointer-events-none absolute px-2.5 py-1 unity-glass-bar rounded-md text-[10px] text-zinc-400 z-10 shadow-lg"
      >
        {playState === 'play'
          ? 'Play Mode · WASD + Shift Move · Space Jump · Real-Time C# + Rapier3D + CSM Shadows'
          : viewMode === 'game'
          ? 'Game Camera Preview · Switch to Scene View to orbit/edit'
          : terrainBrush?.enabled
          ? `Terrain Brush (${terrainBrush.mode}) · LMB Drag on Terrain · Fly: RMB+WASD · Undo: Ctrl+Z`
          : navMode === 'fly'
          ? `Fly Mode (${projectionMode.toUpperCase()}) · LMB Look · WASD/QE Move · Shift Sprint · F Focus`
          : `Orbit (${projectionMode.toUpperCase()}) · LMB Orbit · Ctrl+Click Multi-Select · RMB+WASD Fly · Focus: F`}
      </div>
    </div>
  );
};
