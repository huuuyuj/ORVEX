export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];
export type Bool3 = [boolean, boolean, boolean];

export type PrimitiveMeshType =
  | 'Cube'
  | 'Sphere'
  | 'Plane'
  | 'Cylinder'
  | 'Capsule'
  | 'Terrain'
  | 'WaterPlane'
  | 'ClothBanner'
  | 'ImportedMesh';

export type BodyType = 'Static' | 'Dynamic' | 'Kinematic';
export type ColliderShape = 'Box' | 'Sphere' | 'Capsule' | 'Mesh';
export type JointType = 'Distance' | 'Spring' | 'Hinge' | 'Fixed' | 'BallSocket';
export type SkyMode = 'DynamicDayNight' | 'StudioOvercast' | 'NightClear';
export type WeatherType = 'Clear' | 'Rain' | 'Snow' | 'Storm';
export type EnvironmentPhase = 'Nighttime' | 'Sunrise' | 'Daytime' | 'Sunset';
export type QualityPreset = 'Low' | 'Medium' | 'High' | 'Ultra' | 'Custom';
export type ShadowQualityPreset = 'Off' | 'Low' | 'Medium' | 'High' | 'Ultra' | 'Custom';
export type ToneMappingMode = 'ACES' | 'AgX' | 'Neutral';
export type LightingMode = 'Standard' | 'AdvancedHDR';
export type AntiAliasingMode = 'Off' | 'FXAA' | 'SMAA' | 'TAA';
export type ViewportDebugMode =
  | 'Lit'
  | 'HDR'
  | 'Lighting'
  | 'Shadow'
  | 'Diffuse'
  | 'Normal'
  | 'Roughness'
  | 'Metallic'
  | 'AO'
  | 'Emission'
  | 'Wireframe'
  | 'OverdrawHeatmap'
  | 'Depth'
  | 'ShadowCascades'
  | 'PassShadowOnly'
  | 'PassPostOnly'
  | 'AlbedoBuffer'
  | 'BloomMip'
  | 'SSRBuffer'
  | 'FroxelFogBuffer'
  | 'StencilMask'
  | 'MatCap'
  | 'Zebra';
import type { CameraNavigationSettings } from '../scene/cameraNav';
import type { ShaderGraphDocument } from '../graphics/shaderGraph';
export type { ShaderGraphDocument };

export type WorkspaceLayoutPreset =
  | 'Default'
  | 'LevelDesign'
  | 'Lighting'
  | 'SceneEditing'
  | 'Animation'
  | 'Scripting'
  | 'VFX'
  | 'Profiling';
export type SystemWorkspaceMode =
  | 'Scene'
  | 'Assets'
  | 'PhysicsAudio'
  | 'CSharp'
  | 'BuildIO';
export type ProjectRenderMode = '3DCore' | '3DHDR';
export type ProjectTemplate =
  | '3DCore'
  | '3DHDR'
  | 'Empty3D'
  | 'RealisticLighting'
  | 'CSharpStarter'
  | 'ActionHUDStarter';
export type AnimationCurveMode = 'Linear' | 'Smooth' | 'Bezier' | 'Step';
export type BlendTreeMode = 'Single' | 'Blend1D' | 'Blend2D';

export interface ProjectHubEntry {
  id: string;
  name: string;
  projectPath: string;
  orvexprojFile: string;
  template: ProjectTemplate;
  renderMode?: ProjectRenderMode;
  targetFramework: string;
  engineVersion: string;
  pinned: boolean;
  lastOpenedAt: string;
  createdAt: string;
  existsOnDisk?: boolean;
  isActive?: boolean;
  sceneCount?: number;
  scriptCount?: number;
  assetCount?: number;
  hasDotNet10?: boolean;
  issueSummary?: string | null;
}

export interface AssetEntry {
  uuid: string;
  name: string;
  path: string;
  assetPath: string;
  url: string;
  category: string;
  extension: string;
  ext: string;
  sizeBytes: number;
  size: number;
  addressableAddress?: string;
  addressableLabels?: string[];
  bundleName?: string;
  compression?: string;
  lodCount?: number;
  formatInfo?: Record<string, string | number>;
}

export interface AssetBundleEntryMeta {
  address: string;
  assetPath: string;
  uuid: string;
  category: string;
  sha256: string;
  byteOffset: number;
  byteLength: number;
  labels: string[];
  dependencies: string[];
}

export interface AssetBundleManifest {
  version: number;
  bundleName: string;
  createdAt: string;
  totalBytes: number;
  compression: 'None' | 'Zlib' | 'LZ4';
  entries: AssetBundleEntryMeta[];
}

export interface AddressablesCatalog {
  version: number;
  generatedAt: string;
  bundles: Record<string, AssetBundleManifest>;
  addressMap: Record<
    string,
    {
      address: string;
      assetPath: string;
      uuid: string;
      bundleName: string;
      category: string;
      labels: string[];
      dependencies: string[];
    }
  >;
}

export interface WorkspaceSettings {
  layoutPreset: WorkspaceLayoutPreset;
  systemMode?: SystemWorkspaceMode;
  accentColor: string;
  fontScale: 'sm' | 'md' | 'lg';
  reducedMotion?: boolean;
  showHierarchy?: boolean;
  showInspector?: boolean;
  showBottomDock?: boolean;
  focusViewport?: boolean;
  showLightRanges: boolean;
  showShadowFrustums: boolean;
  showProbeGrid: boolean;
  showNavMesh?: boolean;
  showAudioZones?: boolean;
  showVolumes?: boolean;
  showVoxelGi?: boolean;
  showHitboxes?: boolean;
  showNetGhosts?: boolean;
  showUiOverlay?: boolean;
  showWireframeColliders?: boolean;
  showContactNormals?: boolean;
  showPhysicsVelocities?: boolean;
  showAiSightCones?: boolean;
  showOverdrawHeatmap?: boolean;
  language?: 'en' | 'vi';
  snapEnabled?: boolean;
  translationSnap?: number;
  rotationSnapDeg?: number;
  scaleSnap?: number;
  autoSaveIntervalSec?: number;
  leftWidth: number;
  rightWidth: number;
  bottomHeight: number;
  cameraNav?: CameraNavigationSettings;
  pivotMode?: 'Pivot' | 'Center';
  quadSplitView?: boolean;
  cameraBookmarks?: Record<number, { name: string; position: Vec3; target: Vec3; fov: number }>;
  rulerActive?: boolean;
  clearanceGaugeVisible?: boolean;
  inspectorLockedEntityId?: string | null;
  keymapProfile?: 'ORVEX' | 'Unity' | 'Unreal' | 'Blender';
  layerVisibilityMask?: number;
  layerLockMask?: number;
  enabledExtensions?: string[];
  isolatedEntityId?: string | null;
  safeFrameGuide?: 'None' | 'RuleOfThirds' | 'GoldenRatio' | 'Scope239' | 'ActionTitleSafe';
  colorblindMode?: 'None' | 'Protanopia' | 'Deuteranopia' | 'Tritanopia';
  eyedropperActive?: boolean;
  sculptModeActive?: boolean;
  sculptBrushKind?: 'Clay' | 'Smooth' | 'Flatten' | 'Inflate';
  sculptSymmetry?: 'None' | 'X' | 'Y' | 'Z';
  showTelemetryHeatmap?: boolean;
  swapSidePanels?: boolean;
  dockDetachedPanels?: boolean;
  devicePreviewPreset?: 'Desktop' | 'Phone19x9' | 'Tablet4x3';
  safeAreaPreview?: boolean;
  showTouchControls?: boolean;
  prefabStageAssetPath?: string | null;
  greyboxFaceEditActive?: boolean;
  splineEditModeActive?: boolean;
}

export interface PhysicsDebugTelemetry {
  activeBodies: number;
  sleepingBodies: number;
  staticColliders: number;
  contactPairs: number;
  islandCount: number;
  stepTimeMs: number;
}

export interface ViewportTelemetry {
  fps: number;
  frameMs: number;
  cpuUpdateMs?: number;
  physicsMs?: number;
  renderMs?: number;
  shadowPassMs?: number;
  depthPassMs?: number;
  lightPassMs?: number;
  postProcessMs?: number;
  scriptPassMs?: number;
  gpuTotalMs?: number;
  gpuShadowMs?: number;
  gpuMainPassMs?: number;
  gpuPostProcessMs?: number;
  gpuTimerActive?: boolean;
  drawCalls: number;
  triangles: number;
  vertices?: number;
  particleCount?: number;
  vramEstimateMb?: number;
  textureVramMb?: number;
  geometryVramMb?: number;
  renderTargetVramMb?: number;
  jsHeapUsedMb?: number;
  jsHeapTotalMb?: number;
  allocRateMbPerMin?: number;
  geometries: number;
  textures: number;
  programs: number;
  activeLights: number;
  totalLights: number;
  activeClusters: number;
  shadowCacheState: string;
  physicsBackend?: 'Rapier3D' | 'DeterministicFallback';
  physicsStats?: PhysicsDebugTelemetry;
  lightingMode?: LightingMode;
  hdrActive?: boolean;
  hdrPrecision?: 'HalfFloat16' | 'Uint8';
  exposureEv?: number;
  shadowResolution?: number;
  shadowCascades?: number;
  cascadeSplits?: [number, number, number, number];
  ssaoActive?: boolean;
  ssrActive?: boolean;
  ssgiActive?: boolean;
  taaActive?: boolean;
  volumetricFogActive?: boolean;
  contactShadowsActive?: boolean;
  gpuOcclusionActive?: boolean;
  dynamicResActive?: boolean;
  bloomActive?: boolean;
  giStrength?: number;
  probeCount?: number;
  renderScale?: number;
  sharpness?: number;
  antiAliasing?: AntiAliasingMode;
  debugMode?: ViewportDebugMode;
  webglBackend?: string;
  renderBackend?: 'WebGPU' | 'WebGL2' | 'CPU';
  instancedBatches?: number;
  savedDrawCalls?: number;
  frustumCulledCount?: number;
  occlusionCulledCount?: number;
  renderPassCount?: number;
  activeCellCount?: number;
  culledEntityCount?: number;
  resourceMb?: number;
  budgetWarning?: string | null;
  framePasses?: Array<{ id: string; durationMs: number; executed: boolean }>;
  drawCallBreakdown?: Array<{
    entityId: string;
    entityName: string;
    triangles: number;
    materialLabel: string;
    instanced: boolean;
    culled: boolean;
    castShadow: boolean;
  }>;
}

export interface TransformComponent {
  position: Vec3;
  rotation: Vec3; // Euler degrees XYZ
  scale: Vec3;
}

export type FoliageKind = 'PineTree' | 'GrassTuft' | 'Boulder';

export interface TerrainFoliageInstance {
  id: string;
  kind: FoliageKind;
  position: Vec3;
  rotationYDeg: number;
  scale: number;
  tint: Vec3;
}

export interface MeshRendererComponent {
  enabled: boolean;
  meshType: PrimitiveMeshType;
  meshAssetPath: string;
  meshAssetGuid?: string;
  materialAssetPath: string;
  materialAssetGuid?: string;
  materialPresetId?: string;
  albedoTexturePath: string;
  albedoTextureGuid?: string;
  normalMapPath?: string;
  normalMapGuid?: string;
  roughnessMapPath?: string;
  roughnessMapGuid?: string;
  metallicMapPath?: string;
  metallicMapGuid?: string;
  aoMapPath?: string;
  aoMapGuid?: string;
  emissiveMapPath?: string;
  emissiveMapGuid?: string;
  videoTexturePath?: string;
  shaderGraphAssetPath?: string;
  shaderGraphAssetGuid?: string;
  skeletonBoneCount?: number;
  albedoColor: Vec4;
  metallic: number;
  roughness: number;
  clearcoat: number;
  normalStrength: number;
  textureTiling: Vec2;
  emissiveColor: Vec3;
  emissiveStrength: number;
  castShadows: boolean;
  receiveShadows: boolean;
  doubleSided: boolean;
  heightmapData?: number[];
  heightmapWidth?: number;
  heightmapDepth?: number;
  /** Flattened RGBA weights [grass, rock, sand, snow] per terrain vertex (length = vertexCount * 4) */
  splatmapWeights?: number[];
  /** Extended RGBA weights [mud, moss, gravel, cliff] per terrain vertex (layers 4..7 for 8-layer PBR splatmap) */
  splatmapWeightsExtra?: number[];
  /** Per-cell terrain hole cutout mask (length = segX * segZ; 1 = cave hole, 0 = solid) */
  terrainHoles?: number[];
  foliageInstances?: TerrainFoliageInstance[];
  shaderGraphName?: string;
  shaderGraph?: ShaderGraphDocument;
  lightmapDataUrl?: string;
  lightmapIntensity?: number;
  heightBlendLayerColor?: Vec3;
  heightBlendContrast?: number;
  detailNormalScale?: number;
  stencilOutlineEnabled?: boolean;
  stencilOutlineColor?: Vec3;
  xrayOccludedEnabled?: boolean;
  // Next-Gen 03 & 13 & 20 & 25: SSS, Vertex Paint, Meshlet Culling, Real-Time Slice
  subsurfaceStrength?: number;
  subsurfaceColor?: Vec3;
  subsurfaceThickness?: number;
  dualSpecularLobe?: number;
  vertexColorMask?: number[];
  meshletClusterCount?: number;
  sliceable?: boolean;
  // Next-Wave 04, 05, 15: Hair/Fur Marschner, Iridescence/Micro-Flake, Smart Material Masks
  hairShaderEnabled?: boolean;
  iridescence?: number;
  iridescenceIOR?: number;
  microFlakeScale?: number;
  smartMossWeight?: number;
  smartRustWeight?: number;
  lightmapPath?: string;
  sculptedVertices?: number[];
  isRenderTargetScreen?: boolean;
  renderTargetSourceEntityId?: string | null;
}

export interface CameraComponent {
  enabled: boolean;
  primary: boolean;
  fov: number;
  nearClip: number;
  farClip: number;
  clearColor: Vec4;
  followTargetId?: string | null;
  followOffset?: Vec3;
  followDamping?: number;
  lookAtTarget?: boolean;
  renderTargetEntityId?: string | null;
  renderTargetResolution?: number;
}

export interface DirectionalLightComponent {
  enabled: boolean;
  color: Vec3;
  intensity: number;
  castShadows: boolean;
  useKelvin?: boolean;
  kelvin?: number;
  shadowSoftness?: number;
  shadowBias?: number;
}

export type LightCookiePattern = 'None' | 'WindowGrate' | 'FoliageCanopy' | 'TacticalFlashlight' | 'Grid';
export type LightIesProfile = 'None' | 'StreetLamp' | 'DownlightWide' | 'SpotNarrow' | 'MuseumWash';

export interface PointLightComponent {
  enabled: boolean;
  color: Vec3;
  intensity: number;
  range: number;
  castShadows?: boolean;
  useKelvin?: boolean;
  kelvin?: number;
  shadowSoftness?: number;
  shadowBias?: number;
  staticShadow?: boolean;
  cookiePattern?: LightCookiePattern;
  iesProfile?: LightIesProfile;
}

export interface SpotLightComponent {
  enabled: boolean;
  color: Vec3;
  intensity: number;
  range: number;
  innerConeDeg: number;
  outerConeDeg: number;
  castShadows: boolean;
  useKelvin?: boolean;
  kelvin?: number;
  shadowSoftness?: number;
  shadowBias?: number;
  staticShadow?: boolean;
  cookiePattern?: LightCookiePattern;
  iesProfile?: LightIesProfile;
}

export interface LightProbeComponent {
  enabled: boolean;
  intensity: number;
  range: number;
  skyTint: Vec3;
  groundTint: Vec3;
  probeResolution?: number;
}

export interface PhysicalMaterial {
  dynamicFriction: number;
  staticFriction: number;
  restitution: number;
}

export interface RigidbodyComponent {
  enabled: boolean;
  bodyType: BodyType;
  mass: number;
  drag: number;
  angularDrag?: number;
  useGravity: boolean;
  useBuoyancy?: boolean;
  buoyancyDensity?: number;
  applyWind?: boolean;
  ccdEnabled?: boolean;
  freezeRotation?: Bool3;
  velocity?: Vec3;
  angularVelocity?: Vec3;
  previousPosition?: Vec3;
  previousRotation?: Vec3;
  isTrigger?: boolean;
  destructible?: boolean;
  fractureShardCount?: number;
  fractureImpulseThreshold?: number;
}

export interface ColliderComponent {
  enabled: boolean;
  shape: ColliderShape;
  size: Vec3;
  center: Vec3;
  radius: number;
  height: number;
  isTrigger: boolean;
  layer?: number;
  collisionMask?: number;
  material?: PhysicalMaterial;
}

export interface JointComponent {
  enabled: boolean;
  jointType: JointType;
  connectedEntityId: string | null;
  restLength: number;
  stiffness: number;
  damping: number;
  anchor?: Vec3;
  axis?: Vec3;
  breakForce?: number;
  minAngleDeg?: number;
  maxAngleDeg?: number;
  motorTargetVelocity?: number;
  motorMaxForce?: number;
}

export interface ClothComponent {
  enabled: boolean;
  gridWidth: number;
  gridHeight: number;
  spacing: number;
  stiffness: number;
  damping: number;
  windScale: number;
}

export interface SoftBodyComponent {
  enabled: boolean;
  stiffness: number;
  damping: number;
  pressure: number;
  volumeConservation: number;
  vertexResolution: number;
}

export interface VehicleComponent {
  enabled: boolean;
  engineForce: number;
  brakeForce: number;
  maxSteerDeg: number;
  suspensionStiffness: number;
  suspensionDamping: number;
  suspensionRestLength: number;
  wheelRadius: number;
  gearRatio: number;
  currentSpeedKmh?: number;
  throttleInput?: number;
  steerInput?: number;
  brakeActive?: boolean;
  wheelCompressions?: [number, number, number, number];
  groundedWheelCount?: number;
}

export interface DecalComponent {
  enabled: boolean;
  albedoTexturePath: string;
  tint: Vec4;
  projectionDepth: number;
  opacity: number;
  fadeDistance: number;
}

export interface LODLevel {
  maxDistance: number;
  screenHeightRatio: number;
  triangleRatio: number;
  triangleCount?: number;
  vertexCount?: number;
}

export interface LODGroupComponent {
  enabled: boolean;
  fadeMode: 'None' | 'CrossFade';
  levels: LODLevel[];
  activeLevel?: number;
  autoGenerated?: boolean;
  sourceTriangleCount?: number;
}

export interface PostProcessVolumeComponent {
  enabled: boolean;
  isGlobal: boolean;
  shape: 'Box' | 'Sphere';
  size: Vec3;
  blendDistance: number;
  priority: number;
  weight: number;
  toneMappingMode?: ToneMappingMode;
  bloomIntensity?: number;
  ssrIntensity?: number;
  ssaoIntensity?: number;
  ssgiIntensity?: number;
  vignetteIntensity?: number;
  chromaticAberration?: number;
  filmGrainIntensity?: number;
  dofEnabled?: boolean;
  dofFocusDistance?: number;
  dofAperture?: number;
  colorSaturation?: number;
  colorContrast?: number;
  colorTemperature?: number;
  exposureCompensation?: number;
}

export interface FluidEmitterComponent {
  enabled: boolean;
  maxParticles: number;
  emissionRate: number;
  particleRadius: number;
  restDensity: number;
  viscosity: number;
  surfaceTension: number;
  fluidColor: Vec4;
  gravityScale: number;
}

export interface HitboxComponent {
  enabled: boolean;
  role: 'Hitbox' | 'Hurtbox';
  shape: 'Box' | 'Sphere' | 'Capsule';
  offset: Vec3;
  size: Vec3;
  radius: number;
  damage: number;
  armorRating: number;
  teamId: number;
  activeFramesOnly: boolean;
  active: boolean;
}

export interface NetReplicationComponent {
  enabled: boolean;
  netId: number;
  ownerPeerId: string;
  priority: number;
  updateRateHz: number;
  relevancyRadius: number;
  interpolate: boolean;
  clientPredicted: boolean;
  syncTransform: boolean;
  syncPhysics: boolean;
}

export type ParticleEmitterShape = 'Cone' | 'Sphere' | 'Box' | 'Mesh';
export type ParticleBlendMode = 'Additive' | 'Normal';

export interface ParticleColorStop {
  t: number; // 0..1
  color: Vec4;
}

export interface ParticleSizeStop {
  t: number; // 0..1
  size: number;
}

export interface ParticleEmitterComponent {
  enabled: boolean;
  maxParticles: number;
  emissionRate: number;
  burstCount?: number;
  lifetime: number;
  startSpeed: number;
  startSize: number;
  endSize?: number;
  gravityScale: number;
  spreadDeg?: number;
  shape?: ParticleEmitterShape;
  blendMode?: ParticleBlendMode;
  loop?: boolean;
  playing?: boolean;
  startColor: Vec4;
  endColor?: Vec4;
  colorOverLifetime?: ParticleColorStop[];
  sizeOverLifetime?: ParticleSizeStop[];
  turbulenceStrength?: number;
  turbulenceFrequency?: number;
  collisionEnabled?: boolean;
  collisionBounce?: number;
  collisionDampen?: number;
  subEmitterOnDeathEntityId?: string | null;
  subEmitterBurstCount?: number;
  trailEnabled?: boolean;
  trailLength?: number;
  trailWidth?: number;
  surfaceEmitMode?: 'Volume' | 'MeshSurface' | 'Spline';
}

export interface EntityKeyframe {
  time: number;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  curveMode?: AnimationCurveMode;
  lightIntensity?: number;
  materialColor?: Vec3;
  emissiveStrength?: number;
  tangents?: Partial<
    Record<
      'posX' | 'posY' | 'posZ' | 'rotX' | 'rotY' | 'rotZ' | 'scaleX' | 'scaleY' | 'scaleZ',
      {
        in: { dt: number; dv: number };
        out: { dt: number; dv: number };
        mode?: 'Auto' | 'Flat' | 'Linear' | 'Free' | 'Step';
      }
    >
  >;
}

export interface AnimatorStateNode {
  id?: string;
  name: string;
  clipName: string;
  speed: number;
  loop: boolean;
  x?: number;
  y?: number;
  isDefault?: boolean;
}

export interface AnimatorTransition {
  id?: string;
  fromState: string;
  toState: string;
  conditionParam: string;
  operator: '>' | '<' | '==' | '!=' | 'trigger';
  threshold: number;
  duration: number;
  hasExitTime?: boolean;
  exitTime?: number;
}

export interface AnimatorParameterDef {
  name: string;
  type: 'float' | 'int' | 'bool' | 'trigger';
  defaultValue: number | boolean;
}

export interface AnimationEventMarker {
  id: string;
  time: number;
  eventName: string;
  payload?: string;
  soundEffect?: 'footstep' | 'impact' | 'whoosh' | 'click' | 'none';
}

export type AnimationLayerBlendMode = 'Override' | 'Additive';

export interface AnimationLayerDef {
  id: string;
  name: string;
  enabled: boolean;
  weight: number;
  blendMode: AnimationLayerBlendMode;
  avatarMaskBones: string[];
  clipName: string;
  speed: number;
}

export interface BlendTree1DEntry {
  clipName: string;
  threshold: number;
}

export interface BlendTree2DEntry {
  clipName: string;
  position: [number, number];
}

export interface SkeletonBoneDef {
  name: string;
  parentIndex: number;
  bindPosition?: Vec3;
}

export interface RagdollBoneDef {
  id: string;
  boneName: string;
  parentBoneName: string | null;
  shape: 'Capsule' | 'Box' | 'Sphere';
  radius: number;
  length: number;
  mass: number;
  offset: Vec3;
  jointType: 'BallSocket' | 'Hinge';
  minAngleDeg: number;
  maxAngleDeg: number;
}

export interface RagdollConfig {
  enabled: boolean;
  activeRagdoll: boolean;
  knockedOut?: boolean;
  stiffness: number;
  damping: number;
  knockoutImpulseThreshold: number;
  bones: RagdollBoneDef[];
}

export type SequencerTrackType = 'CameraDolly' | 'Audio' | 'Particle' | 'Event';

export interface SequencerTrackItem {
  id: string;
  type: SequencerTrackType;
  timeSec: number;
  durationSec?: number;
  label: string;
  targetEntityId?: string | null;
  curveMode?: AnimationCurveMode;
  payload?: string;
  position?: Vec3;
  lookAt?: Vec3;
  fov?: number;
  clipPath?: string;
  volume?: number;
}

export interface AnimatorComponent {
  enabled: boolean;
  playing: boolean;
  controllerName: string;
  currentState: string;
  previousState?: string;
  crossFadeElapsed?: number;
  speed: number;
  blendWeight: number;
  rootMotion: boolean;
  normalizedTime: number;
  curveMode?: AnimationCurveMode;
  blendTreeMode?: BlendTreeMode;
  blendParamX?: number;
  blendParamY?: number;
  additiveLayerClip?: string;
  additiveWeight?: number;
  ikEnabled?: boolean;
  ikTargetEntityId?: string | null;
  ikWeight?: number;
  footIkEnabled?: boolean;
  handIkEnabled?: boolean;
  handIkTargetEntityId?: string | null;
  handIkWeight?: number;
  springMotionEnabled?: boolean;
  springStiffness?: number;
  springDamping?: number;
  showSkeleton?: boolean;
  clipNames?: string[];
  activeSkeletalClip?: string;
  crossFadeDuration?: number;
  skeletonBones?: SkeletonBoneDef[];
  morphTargetNames?: string[];
  morphTargetWeights?: Record<string, number>;
  motionMatchingEnabled?: boolean;
  motionMatchingTrajectoryWeight?: number;
  motionMatchingPoseWeight?: number;
  motionMatchingInertializeSec?: number;
  motionMatchingActivePoseClip?: string;
  motionMatchingActiveCost?: number;
  retargetingEnabled?: boolean;
  retargetSourceSkeletonScale?: number;
  retargetBoneMap?: Record<string, string>;
  ikChains?: AnimatorIkChainDef[];
  layers?: AnimationLayerDef[];
  blendTree1D?: BlendTree1DEntry[];
  blendTree2D?: BlendTree2DEntry[];
  ragdoll?: RagdollConfig;
  sequencerTracks?: SequencerTrackItem[];
  nlaTracks?: NlaClipTrackDef[];
  states?: AnimatorStateNode[];
  transitions?: AnimatorTransition[];
  parameters?: Record<string, number | boolean>;
  parameterDefs?: AnimatorParameterDef[];
  events?: AnimationEventMarker[];
  keyframes?: EntityKeyframe[];
  fCurves?: FCurveTrackDef[];
  lookAtTargetId?: string | null;
  lookAtWeight?: number;
  lookAtMaxAngleDeg?: number;
  boneMasks?: AvatarBoneMaskDef[];
  fps?: number;
  loopIn?: number;
  loopOut?: number;
  steppedInterval?: 1 | 2 | 3;
  bonePoseOverrides?: Record<string, Vec3>;
}

export type FCurveTangentMode = 'Auto' | 'Clamped' | 'Free';

export interface FCurvePointDef {
  time: number;
  value: number;
  inTangent: number;
  outTangent: number;
  mode: FCurveTangentMode;
}

export interface FCurveTrackDef {
  id: string;
  property: string;
  points: FCurvePointDef[];
}

export interface AvatarBoneMaskDef {
  id: string;
  name: string;
  weight: number;
  bones: string[];
}

export interface NlaClipTrackDef {
  id: string;
  name: string;
  clipName: string;
  startTime: number;
  duration: number;
  weight: number;
}

export interface AnimatorIkChainDef {
  id: string;
  name: string;
  solver: 'TwoBone' | 'FABRIK';
  boneNames: string[];
  targetEntityId?: string | null;
  targetPosition?: Vec3;
  poleVector?: Vec3;
  weight: number;
  maxIterations?: number;
  enabled: boolean;
}

export interface CharacterControllerComponent {
  enabled: boolean;
  moveSpeed: number;
  sprintMultiplier: number;
  jumpForce: number;
  slopeLimitDeg: number;
  stepOffset: number;
  radius: number;
  height: number;
  grounded: boolean;
  moveVelocity?: Vec3;
  skinWidth?: number;
  movingPlatformLock?: boolean;
  currentPlatformId?: string | null;
}

export type ReverbPreset = 'SmallRoom' | 'Hallway' | 'Cave' | 'Cathedral' | 'Outdoor';
export type AudioMixerGroup = 'Master' | 'BGM' | 'SFX' | 'UI' | 'Music' | 'Voice' | 'Ambient';

export interface AudioSourceComponent {
  enabled: boolean;
  clipPath: string;
  clipGuid?: string;
  volume: number;
  pitch: number;
  loop: boolean;
  playOnAwake: boolean;
  spatial3D?: boolean;
  minDistance?: number;
  maxDistance?: number;
  mixerGroup?: AudioMixerGroup;
  occlusionEnabled?: boolean;
}

export interface AudioReverbZoneComponent {
  enabled: boolean;
  preset: ReverbPreset;
  minDistance: number;
  maxDistance: number;
  wetLevel: number;
  decaySeconds: number;
}

export interface VideoPlayerComponent {
  enabled: boolean;
  videoPath: string;
  playOnAwake: boolean;
  loop: boolean;
  volume: number;
  playbackSpeed: number;
  muted: boolean;
}

export interface ScriptComponent {
  enabled: boolean;
  className: string;
  scriptAssetPath?: string;
  scriptAssetGuid?: string;
  speed: number;
  amplitude: number;
  phaseOffset: number;
  serializedValues?: Record<string, number | string | boolean>;
}

export interface PrefabOverrideEntry {
  /** Relative source entity ID inside the prefab (or root if omitted) */
  targetSourceEntityId: string;
  /** RFC 6901 JSON Pointer e.g. '/transform/position' or '/meshRenderer/roughness' */
  path: string;
  value: unknown;
}

export interface PrefabRefComponent {
  prefabAssetPath: string;
  prefabGuid?: string;
  prefabName: string;
  sourceEntityId: string;
  variantOfGuid?: string;
  nestedChain?: string[];
  overrides?: PrefabOverrideEntry[];
}

export type UICanvasRenderMode = 'ScreenSpaceOverlay' | 'WorldSpace';
export type UICanvasScaleMode = 'ConstantPixelSize' | 'ScaleWithScreenSize';

export type UICanvasBillboardMode = 'Fixed3D' | 'FaceCamera' | 'YAxisOnly';

export interface UICanvasComponent {
  enabled: boolean;
  renderMode: UICanvasRenderMode;
  scaleMode?: UICanvasScaleMode;
  referenceResolution: Vec2;
  sortOrder: number;
  worldScale?: number;
  worldSize?: Vec2;
  billboardMode?: UICanvasBillboardMode;
  maxInteractDistance?: number;
}

export type UIElementKind =
  | 'Panel'
  | 'Text'
  | 'Image'
  | 'Button'
  | 'ProgressBar'
  | 'RadialProgress'
  | 'DialogueBox'
  | 'FlexContainer'
  | 'GridContainer'
  | 'NinePatch'
  | 'Slider'
  | 'Checkbox'
  | 'TextInput'
  | 'RichText';

export type UIAnchorPreset =
  | 'TopLeft'
  | 'TopCenter'
  | 'TopRight'
  | 'CenterLeft'
  | 'Center'
  | 'CenterRight'
  | 'BottomLeft'
  | 'BottomCenter'
  | 'BottomRight'
  | 'Stretch';

export interface UIStyleBox {
  borderWidth?: number;
  shadowBlur?: number;
  hoverTint?: Vec4;
  pressedTint?: Vec4;
  focusRingColor?: Vec4;
}

export interface UIFocusNavigation {
  up?: string;
  down?: string;
  left?: string;
  right?: string;
}

export type UILayoutAlignment = 'Start' | 'Center' | 'End' | 'SpaceBetween';
export type UIAnimationTrigger = 'OnMount' | 'OnHover' | 'OnClick' | 'OnShow' | 'OnHide' | 'Manual';
export type UIEasingKind = 'Linear' | 'EaseIn' | 'EaseOut' | 'EaseInOut' | 'Spring' | 'Bounce';
export type UIAnimatedProperty =
  | 'offsetX'
  | 'offsetY'
  | 'width'
  | 'height'
  | 'opacity'
  | 'scaleX'
  | 'scaleY'
  | 'rotationDeg'
  | 'progress';

export interface UIAnimationKeyframe {
  timeSec: number;
  value: number;
  easing?: UIEasingKind;
}

export interface UIAnimationTrack {
  property: UIAnimatedProperty;
  keyframes: UIAnimationKeyframe[];
}

export interface UIAnimationClip {
  id: string;
  name: string;
  trigger: UIAnimationTrigger;
  durationSec: number;
  loop?: boolean;
  pingPong?: boolean;
  tracks: UIAnimationTrack[];
}

export interface UIElementComponent {
  enabled: boolean;
  kind: UIElementKind;
  anchor: UIAnchorPreset;
  offset: Vec2;
  size: Vec2;
  text: string;
  fontSize: number;
  color: Vec4;
  bgColor: Vec4;
  borderColor?: Vec4;
  borderRadius?: number;
  opacity?: number;
  zIndex?: number;
  rotationDeg?: number;
  scale?: Vec2;
  progress: number; // 0..1 for ProgressBar / RadialProgress
  speakerName?: string;
  typewriterSpeed?: number; // chars per second for DialogueBox
  imageAssetPath?: string;
  onClickScriptMethod?: string;
  onValueChangedScriptMethod?: string;
  interactive: boolean;
  worldOffsetY?: number;
  // AAA Control UI Node extensions
  layoutDirection?: 'Row' | 'Column';
  layoutAlignment?: UILayoutAlignment;
  childForceExpand?: boolean;
  layoutGap?: number;
  layoutPadding?: Vec4; // [top, right, bottom, left]
  gridColumns?: number;
  ninePatchMargins?: Vec4; // [top, right, bottom, left] px
  styleBox?: UIStyleBox;
  sliderMin?: number;
  sliderMax?: number;
  sliderStep?: number;
  sliderValue?: number;
  checked?: boolean;
  placeholder?: string;
  richTextMarkup?: boolean;
  localizationKey?: string;
  focusable?: boolean;
  focusNav?: UIFocusNavigation;
  animations?: UIAnimationClip[];
  activeAnimationName?: string | null;
  activeAnimationElapsed?: number;
  activeAnimationPlaying?: boolean;
}

export interface NavMeshAgentComponent {
  enabled: boolean;
  speed: number;
  angularSpeed: number;
  stoppingDistance: number;
  autoBraking: boolean;
  destination: Vec3 | null;
  currentPath?: Vec3[];
  remainingDistance?: number;
  avoidanceEnabled?: boolean;
  avoidanceRadius?: number;
  maxAvoidanceForce?: number;
}

export interface NavObstacleComponent {
  enabled: boolean;
  shape: 'Box' | 'Cylinder';
  size: Vec3;
  radius: number;
  carveOnlyWhenStationary?: boolean;
}

export type DeathActionMode = 'Deactivate' | 'Destroy' | 'Respawn';

export interface HealthComponent {
  enabled: boolean;
  maxHp: number;
  currentHp: number;
  armor: number;
  shield: number;
  maxShield?: number;
  regenPerSec: number;
  teamId: number;
  invulnerable: boolean;
  onDeathAction: DeathActionMode;
  respawnDelaySec: number;
}

export type InventoryItemKind = 'Consumable' | 'Key' | 'Weapon' | 'Material' | 'Quest';

export interface InventoryItem {
  id: string;
  name: string;
  qty: number;
  stackMax: number;
  kind: InventoryItemKind;
  healAmount?: number;
}

export interface InventoryComponent {
  enabled: boolean;
  capacity: number;
  currency: number;
  items: InventoryItem[];
  gridCols?: number;
  gridRows?: number;
  maxWeight?: number;
  equipmentSlots?: Record<string, string | null>;
}

export type InteractableKind =
  | 'Pickup'
  | 'Heal'
  | 'Dialogue'
  | 'Door'
  | 'TriggerScene'
  | 'Checkpoint';

export interface InteractableComponent {
  enabled: boolean;
  kind: InteractableKind;
  promptText: string;
  range: number;
  cooldownSec: number;
  oneShot: boolean;
  triggered?: boolean;
  grantItemId?: string;
  grantItemName?: string;
  grantQty?: number;
  healAmount?: number;
  currencyReward?: number;
  dialogueSpeaker?: string;
  dialogueText?: string;
  targetScene?: string;
}

export type AIBehaviorMode = 'Patrol' | 'Guard' | 'ChaseAndAttack' | 'Flee';
export type AIAlertState = 'Idle' | 'Patrol' | 'Suspicious' | 'Combat' | 'Flee';
export type BehaviorNodeStatus = 'Running' | 'Success' | 'Failure';

export interface BehaviorTreeNodeConfig {
  id: string;
  kind: 'Sequence' | 'Selector' | 'Inverter' | 'Repeater' | 'Condition' | 'Action';
  label: string;
  key?: string;
  repeatCount?: number;
  children?: BehaviorTreeNodeConfig[];
}

export interface AIBrainComponent {
  enabled: boolean;
  behaviorMode: AIBehaviorMode;
  targetTag: string;
  sightRange: number;
  sightFovDeg: number;
  hearingRadius: number;
  patrolWaypoints: Vec3[];
  attackRange: number;
  attackDamage: number;
  attackCooldownSec: number;
  alertState?: AIAlertState;
  activeWaypointIdx?: number;
  lastKnownTargetPos?: Vec3 | null;
  attackTimerSec?: number;
  behaviorTree?: BehaviorTreeNodeConfig;
  blackboard?: Record<string, number | boolean | string>;
  lastBtTrace?: Record<string, BehaviorNodeStatus>;
  rvoEnabled?: boolean;
  rvoRadius?: number;
  patrolWaitSec?: number;
  suspicionLevel?: number;
  memoryDecayRate?: number;
  lastHeardPos?: Vec3 | null;
}

export interface VisualScriptComponent {
  enabled: boolean;
  graphName: string;
  presetId?: string;
  nodesJson?: string;
  edgesJson?: string;
  variables?: Record<string, number | boolean | string>;
  breakpointNodeIds?: string[];
  lastActiveNodeIds?: string[];
  lastActiveEdgeIds?: string[];
  lastWireValues?: Record<string, string>;
}

export interface WorldPartitionSettings {
  enabled: boolean;
  cellSize: number;
  loadRadius: number;
  unloadRadius: number;
  asyncStreaming?: boolean;
  maxLoadsPerFrame?: number;
  maxUnloadsPerFrame?: number;
}

export interface ShadowSettings {
  enabled: boolean;
  preset: ShadowQualityPreset;
  cascadeCount: number;
  resolution: number;
  maxDistance: number;
  fadeDistance: number;
  cascadeSplitLambda: number;
  softnessPCSS: number;
  crispMode?: boolean;
  bias: number;
  normalBias: number;
  contactShadows: boolean;
  contactShadowLength: number;
  frustumCulling: boolean;
  staticCacheEnabled: boolean;
  staticCacheIntervalFrames: number;
  dynamicResolutionScale: boolean;
  // Next-Gen 01 & 21: Hybrid BVH Ray Shadow & Virtual Shadow Map Page Cache
  hybridRayShadowEnabled?: boolean;
  vsmPageCacheEnabled?: boolean;
  vsmPageSizePx?: number;
}

export interface PostProcessSettings {
  lightingMode?: LightingMode;
  hdrEnabled: boolean;
  toneMappingMode: ToneMappingMode;
  autoExposure?: boolean;
  exposureCompensation?: number;
  minExposure?: number;
  maxExposure?: number;
  adaptationSpeed?: number;
  sharpness?: number;
  renderScale?: number;
  antiAliasing?: AntiAliasingMode;
  bloomEnabled: boolean;
  bloomIntensity: number;
  bloomThreshold: number;
  bloomRadius: number;
  bloomScatter: number;
  ssaoEnabled: boolean;
  ssaoIntensity: number;
  ssaoRadius: number;
  ssaoHalfRes: boolean;
  ssrEnabled: boolean;
  ssrIntensity: number;
  ssrRoughnessCutoff?: number;
  giStrength: number;
  volumetricHalfRes: boolean;
  lightShaftsIntensity: number;
  colorSaturation: number;
  colorContrast: number;
  colorGamma: number;
  colorTemperature: number;
  vignetteEnabled?: boolean;
  vignetteIntensity?: number;
  chromaticAberrationEnabled?: boolean;
  chromaticAberration?: number;
  filmGrainEnabled?: boolean;
  filmGrainIntensity?: number;
  dofEnabled?: boolean;
  dofFocusDistance?: number;
  dofAperture?: number;
  dofBokehStrength?: number;
  ssgiEnabled?: boolean;
  ssgiIntensity?: number;
  voxelGiEnabled?: boolean;
  voxelGiResolution?: number;
  voxelGiBounds?: number;
  motionBlurEnabled?: boolean;
  motionBlurStrength?: number;
  taaEnabled?: boolean;
  taaBlendFactor?: number;
  taaJitterScale?: number;
  volumetricFogEnabled?: boolean;
  volumetricFogSteps?: number;
  contactShadowsEnabled?: boolean;
  contactShadowLength?: number;
  gpuOcclusionCulling?: boolean;
  dynamicResolutionEnabled?: boolean;
  dynamicResolutionMin?: number;
  targetFrameMs?: number;
  lutPreset?: 'None' | 'CinematicTealOrange' | 'NoirMonochrome' | 'WarmKodak' | 'SciFiCool' | 'CyberAmber';
  lutIntensity?: number;
  lutCustomCube?: string;
  showHistogram?: boolean;
  stencilOutlineEnabled?: boolean;
  xrayOccludedEnabled?: boolean;
  heightBlendEnabled?: boolean;
  cloudShadowsEnabled?: boolean;
  drsTargetFps?: number;
  // Next-Gen 02, 04, 22: FSR Upscale, Weather Wetness, Anamorphic Flare & Per-Object Motion Blur
  fsrScaleRatio?: number;
  weatherWetnessStrength?: number;
  anamorphicFlareEnabled?: boolean;
  anamorphicFlareIntensity?: number;
  perObjectMotionBlur?: boolean;
  // Next-Wave 02, 03, 06, 09: SDF GI, SSGI Temporal, Caustics & Spectral Halation
  sdfGiEnabled?: boolean;
  ssgiTemporalBlend?: number;
  waterCausticsEnabled?: boolean;
  halationIntensity?: number;
  dispersionStrength?: number;
}

export interface WaterSettings {
  enabled: boolean;
  waterLevel: number;
  waveAmplitude: number;
  waveFrequency: number;
  waveSpeed: number;
  waterClarity: number;
  foamStrength: number;
  shallowColor: Vec3;
  deepColor: Vec3;
}

export interface EnvironmentSettings {
  renderMode?: ProjectRenderMode;
  qualityPreset: QualityPreset;
  mode: SkyMode;
  autoAdvanceTime: boolean;
  timeOfDayHours: number; // [0, 24)
  dayLengthSeconds: number;
  timeScale: number;
  sunAzimuthDeg: number;
  skyboxRotationDeg: number;
  skyboxIntensity: number;
  environmentHdriPath?: string;
  useCustomAmbientColors: boolean;
  ambientSkyColor: Vec3;
  ambientEquatorColor: Vec3;
  ambientGroundColor: Vec3;
  fogEnabled: boolean;
  fogDensity: number;
  fogHeightFalloff: number;
  volumetricFogStrength: number;
  fogAnisotropy?: number;
  ambientIntensity: number;
  sunIntensityMultiplier: number;
  exposure: number;
  cloudCoverage: number;
  cloudDensity: number;
  cloudSpeed: number;
  cloudAltitude: number;
  cloudTint: Vec3;
  cirrusCoverage?: number;
  weather: WeatherType;
  weatherIntensity: number;
  windDirection: Vec3;
  windSpeed: number;
  shadows: ShadowSettings;
  postProcess: PostProcessSettings;
  water: WaterSettings;
}

export interface EnvironmentState {
  sunDirection: Vec3;
  lightTravelDir: Vec3;
  sunColor: Vec3;
  sunIntensity: number;
  shadowStrength: number;
  skyZenithColor: Vec3;
  skyHorizonColor: Vec3;
  groundBounceColor: Vec3;
  ambientIntensity: number;
  fogEnabled: boolean;
  fogColor: Vec3;
  fogDensity: number;
  fogHeightFalloff: number;
  volumetricFogStrength: number;
  fogAnisotropy: number;
  starVisibility: number; // Locked strictly to 0.0 (no stars in night sky)
  cloudCoverage: number;
  cloudDensity: number;
  cloudSpeed: number;
  cloudAltitude: number;
  cloudTint: Vec3;
  cirrusCoverage: number;
  weather: WeatherType;
  weatherIntensity: number;
  windVector: Vec3;
  exposure: number;
  phaseName: EnvironmentPhase;
  cascadeSplits: [number, number, number, number];
}

export type ReflectionProbeMode = 'LocalCubemap' | 'PlanarMirror';

export interface ReflectionProbeComponent {
  enabled: boolean;
  mode: ReflectionProbeMode;
  boxSize: Vec3;
  resolution: number;
  intensity: number;
  blendDistance: number;
  updateEveryFrame: boolean;
}

export interface FogVolumeComponent {
  enabled: boolean;
  shape: 'Box' | 'Sphere';
  size: Vec3;
  density: number;
  scatterColor: Vec3;
  lightAbsorption: number;
  anisotropy: number;
}

export type SplineKind = 'Road' | 'Fence' | 'River' | 'Pipe';

export interface SplineControlPoint {
  position: Vec3;
  handleIn: Vec3;
  handleOut: Vec3;
}

export interface SplineComponent {
  enabled: boolean;
  kind: SplineKind;
  closed: boolean;
  width: number;
  segmentsPerSpan: number;
  snapToTerrain: boolean;
  controlPoints: SplineControlPoint[];
}

export interface GreyboxComponent {
  enabled: boolean;
  faceExtrudeDepth: number;
  insetAmount: number;
  bevelAmount: number;
  booleanOp: 'Union' | 'Subtract' | 'Intersect';
  targetBooleanEntityId?: string | null;
}

export interface RopeVerletComponent {
  enabled: boolean;
  endEntityId: string | null;
  endOffset: Vec3;
  segmentCount: number;
  slack: number;
  gravityScale: number;
  windSensitivity: number;
  thickness: number;
  color: Vec3;
}

export interface AudioMixerBusState {
  gainDb: number;
  muted: boolean;
  solo: boolean;
  duckAmount: number;
}

export interface StudioAudioMixerConfig {
  activeSnapshot: 'Default' | 'Interior' | 'Combat' | 'Pause';
  sidechainDuckingEnabled: boolean;
  duckThresholdDb: number;
  buses: Record<'Master' | 'SFX' | 'Music' | 'Voice', AudioMixerBusState>;
}

export interface QuestObjectiveConfig {
  id: string;
  title: string;
  targetEntityId?: string | null;
  markerPos?: Vec3;
  completed: boolean;
  requiredCount: number;
  currentCount: number;
}

export interface QuestNodeConfig {
  id: string;
  title: string;
  kind: 'Main' | 'Side';
  status: 'Locked' | 'Active' | 'Completed';
  nextQuestIds: string[];
  objectives: QuestObjectiveConfig[];
}

export interface EventChannelConfig {
  id: string;
  name: string;
  sourceEntityId: string;
  triggerEvent: 'OnInteract' | 'OnTriggerEnter' | 'OnDeath' | 'OnTimer';
  targetEntityId: string;
  targetAction: 'ToggleActive' | 'OpenDoor' | 'PlayAudio' | 'SpawnBurst' | 'CompleteObjective';
}

export interface HlodClusterConfig {
  id: string;
  name: string;
  entityIds: string[];
  maxDistance: number;
  mergedTriangles: number;
  savedDrawCalls: number;
}

export type ComponentKey =
  | 'meshRenderer'
  | 'camera'
  | 'directionalLight'
  | 'pointLight'
  | 'spotLight'
  | 'lightProbe'
  | 'reflectionProbe'
  | 'fogVolume'
  | 'spline'
  | 'greybox'
  | 'ropeVerlet'
  | 'rigidbody'
  | 'collider'
  | 'joint'
  | 'cloth'
  | 'softBody'
  | 'vehicle'
  | 'decal'
  | 'lodGroup'
  | 'postProcessVolume'
  | 'fluidEmitter'
  | 'hitbox'
  | 'netReplication'
  | 'particleEmitter'
  | 'animator'
  | 'characterController'
  | 'audioSource'
  | 'audioReverbZone'
  | 'videoPlayer'
  | 'script'
  | 'uiCanvas'
  | 'uiElement'
  | 'navMeshAgent'
  | 'navObstacle'
  | 'health'
  | 'inventory'
  | 'interactable'
  | 'aiBrain'
  | 'visualScript'
  | 'combatActor'
  | 'dialogueGraph'
  | 'windZone'
  | 'smartObject';

export interface CombatActorComponent {
  enabled: boolean;
  comboChain: Array<{
    id: string;
    name: string;
    startupMs: number;
    activeMs: number;
    recoveryMs: number;
    cancelWindowStartMs: number;
    damage: number;
    hitStopMs: number;
    cameraTrauma: number;
  }>;
  inputBufferWindowMs: number;
  factionId: string;
  activeStatuses?: Array<{
    id: 'Burn' | 'Freeze' | 'Stun' | 'Poison';
    stacks: number;
    remainingSec: number;
    dps: number;
  }>;
}

export interface DialogueNodeDef {
  id: string;
  speaker: string;
  text: string;
  localizationKey?: string;
  cameraTargetEntityId?: string | null;
  x: number;
  y: number;
  choices: Array<{
    id: string;
    label: string;
    nextNodeId: string | null;
    requiredQuestId?: string;
    requiredItemId?: string;
  }>;
}

export interface DialogueGraphComponent {
  enabled: boolean;
  startNodeId: string;
  nodes: DialogueNodeDef[];
}

export interface WindZoneComponent {
  enabled: boolean;
  mode: 'Directional' | 'Spherical';
  strength: number;
  turbulence: number;
  radius: number;
  direction: Vec3;
}

export interface SmartObjectComponent {
  enabled: boolean;
  interactionType: 'Bench' | 'Forge' | 'HealStation' | 'PatrolPost' | 'Campfire';
  maxSlots: number;
  occupiedByEntityIds: string[];
  utilityGain: number;
  durationSec: number;
}

export interface NpcScheduleEntry {
  startHour: number;
  endHour: number;
  activity: 'Patrol' | 'Work' | 'Rest' | 'ShopOpen';
  targetPos: Vec3;
}

export interface SceneCheckpointMeta {
  id: string;
  name: string;
  createdAt: string;
  entityCount: number;
  checksum: string;
  snapshotJson: string;
}

export interface AdaptiveMusicStemState {
  bpm: number;
  beatsPerBar: number;
  activeMood: 'Exploration' | 'Tension' | 'Combat' | 'Victory';
  stemVolumes: Record<'Exploration' | 'Tension' | 'Combat' | 'Victory', number>;
}

export interface EntityData {
  id: string;
  name: string;
  tag: string;
  active: boolean;
  parentId: string | null;
  layer?: string;
  layerIndex?: number;
  folderColor?: string;
  lockedInViewport?: boolean;
  streamingGroup?: string;
  alwaysLoaded?: boolean;
  stressLinks?: string[];
  transform: TransformComponent;
  prefabRef?: PrefabRefComponent;
  meshRenderer?: MeshRendererComponent;
  camera?: CameraComponent;
  directionalLight?: DirectionalLightComponent;
  pointLight?: PointLightComponent;
  spotLight?: SpotLightComponent;
  lightProbe?: LightProbeComponent;
  reflectionProbe?: ReflectionProbeComponent;
  fogVolume?: FogVolumeComponent;
  spline?: SplineComponent;
  greybox?: GreyboxComponent;
  ropeVerlet?: RopeVerletComponent;
  rigidbody?: RigidbodyComponent;
  collider?: ColliderComponent;
  joint?: JointComponent;
  cloth?: ClothComponent;
  softBody?: SoftBodyComponent;
  vehicle?: VehicleComponent;
  decal?: DecalComponent;
  lodGroup?: LODGroupComponent;
  postProcessVolume?: PostProcessVolumeComponent;
  fluidEmitter?: FluidEmitterComponent;
  hitbox?: HitboxComponent;
  netReplication?: NetReplicationComponent;
  particleEmitter?: ParticleEmitterComponent;
  animator?: AnimatorComponent;
  characterController?: CharacterControllerComponent;
  audioSource?: AudioSourceComponent;
  audioReverbZone?: AudioReverbZoneComponent;
  videoPlayer?: VideoPlayerComponent;
  script?: ScriptComponent;
  uiCanvas?: UICanvasComponent;
  uiElement?: UIElementComponent;
  navMeshAgent?: NavMeshAgentComponent;
  navObstacle?: NavObstacleComponent;
  health?: HealthComponent;
  inventory?: InventoryComponent;
  interactable?: InteractableComponent;
  aiBrain?: AIBrainComponent;
  visualScript?: VisualScriptComponent;
  vehicleController?: any;
  behaviorTree?: any;
  combatActor?: CombatActorComponent;
  dialogueGraph?: DialogueGraphComponent;
  windZone?: WindZoneComponent;
  smartObject?: SmartObjectComponent;
  npcSchedule?: NpcScheduleEntry[];
  utilityNeeds?: Record<string, number>;
}

export interface CollaboratorPeer {
  clientId: string;
  displayName: string;
  color: string;
  sceneName: string;
  selectedEntityId: string | null;
  cursorWorldPos?: Vec3 | null;
  lastSeenAt: number;
}

export interface PrefabNestedRef {
  localEntityId: string;
  prefabGuid?: string;
  prefabAssetPath: string;
  parentLocalEntityId?: string;
  nestedOverrides?: PrefabOverrideEntry[];
}

export interface PrefabDocument {
  version: number;
  guid?: string;
  name: string;
  rootEntityId: string;
  basePrefabGuid?: string;
  basePrefabPath?: string;
  nestedPrefabs?: PrefabNestedRef[];
  variantOverrides?: PrefabOverrideEntry[];
  entities: EntityData[];
  createdAt: string;
}

export interface NavMeshOffMeshLink {
  id: string;
  start: Vec3;
  end: Vec3;
  kind: 'Jump' | 'Ladder' | 'Portal';
  bidirectional?: boolean;
  costMultiplier?: number;
}

export interface NavMeshPolygonRegion {
  id: number;
  cx: number;
  cz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  avgY: number;
}

export interface NavMeshBakeData {
  version: number;
  cellSize: number;
  gridWidth: number;
  gridDepth: number;
  originX: number;
  originZ: number;
  walkable: number[]; // 1 = walkable, 0 = blocked
  heights: number[];
  walkableCount: number;
  bakedAt: string;
  offMeshLinks?: NavMeshOffMeshLink[];
  polygons?: NavMeshPolygonRegion[];
}

export interface SceneCameraCut {
  timeSec: number;
  cameraEntityId: string;
  fov?: number;
  blendSec?: number;
}

export interface SceneDocument {
  version: number;
  sceneName: string;
  environment?: EnvironmentSettings;
  navMesh?: NavMeshBakeData;
  worldPartition?: WorldPartitionSettings;
  cameraSequencerCuts?: SceneCameraCut[];
  collisionLayerMatrix?: boolean[];
  physicsCombineMode?: 'Average' | 'Min' | 'Max';
  audioMixer?: StudioAudioMixerConfig;
  questGraph?: QuestNodeConfig[];
  eventChannels?: EventChannelConfig[];
  hlodClusters?: HlodClusterConfig[];
  factionMatrix?: Record<string, Record<string, 'Friendly' | 'Neutral' | 'Hostile'>>;
  checkpoints?: SceneCheckpointMeta[];
  musicStems?: AdaptiveMusicStemState;
  wfcLastSeed?: number;
  additiveScenes?: string[];
  budgetThresholds?: {
    maxDrawCalls?: number;
    maxTriangles?: number;
    maxVramMb?: number;
    maxScriptMs?: number;
  };
  entities: EntityData[];
}

export interface ProjectConfig {
  name: string;
  engineVersion: string;
  targetFramework?: string;
  template?: ProjectTemplate;
  renderMode?: ProjectRenderMode;
  assetDirectory: string;
  scenesDirectory: string;
  startScene: string;
}

export interface ScriptAssetFile {
  filename: string;
  className: string;
  assetPath: string;
  content: string;
}

export type GizmoOperation = 'select' | 'translate' | 'rotate' | 'scale';
export type GizmoSpace = 'world' | 'local';
export type PlayState = 'edit' | 'play' | 'paused';
export type ViewMode = 'scene' | 'game';

export interface ConsoleLogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  category: string;
  message: string;
  file?: string;
  line?: number;
  column?: number;
}
