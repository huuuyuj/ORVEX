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
export type JointType = 'Distance' | 'Spring' | 'Hinge';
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
  | 'Wireframe';
import type { CameraNavigationSettings } from './cameraNav';
import type { ShaderGraphDocument } from './shaderGraph';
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
export type AnimationCurveMode = 'Linear' | 'Smooth' | 'Bezier';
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
}

export interface ViewportTelemetry {
  fps: number;
  frameMs: number;
  cpuUpdateMs?: number;
  physicsMs?: number;
  renderMs?: number;
  drawCalls: number;
  triangles: number;
  vertices?: number;
  particleCount?: number;
  vramEstimateMb?: number;
  geometries: number;
  textures: number;
  programs: number;
  activeLights: number;
  totalLights: number;
  activeClusters: number;
  shadowCacheState: string;
  physicsBackend?: 'Rapier3D' | 'DeterministicFallback';
  lightingMode?: LightingMode;
  hdrActive?: boolean;
  hdrPrecision?: 'HalfFloat16' | 'Uint8';
  exposureEv?: number;
  shadowResolution?: number;
  shadowCascades?: number;
  cascadeSplits?: [number, number, number, number];
  ssaoActive?: boolean;
  ssrActive?: boolean;
  bloomActive?: boolean;
  giStrength?: number;
  probeCount?: number;
  renderScale?: number;
  sharpness?: number;
  antiAliasing?: AntiAliasingMode;
  debugMode?: ViewportDebugMode;
  webglBackend?: string;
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
  materialAssetPath: string;
  materialPresetId?: string;
  albedoTexturePath: string;
  normalMapPath?: string;
  roughnessMapPath?: string;
  metallicMapPath?: string;
  aoMapPath?: string;
  emissiveMapPath?: string;
  videoTexturePath?: string;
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
  foliageInstances?: TerrainFoliageInstance[];
  shaderGraphName?: string;
  shaderGraph?: ShaderGraphDocument;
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

export type ParticleEmitterShape = 'Cone' | 'Sphere' | 'Box';
export type ParticleBlendMode = 'Additive' | 'Normal';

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
  springMotionEnabled?: boolean;
  springStiffness?: number;
  springDamping?: number;
  showSkeleton?: boolean;
  clipNames?: string[];
  activeSkeletalClip?: string;
  crossFadeDuration?: number;
  states?: AnimatorStateNode[];
  transitions?: AnimatorTransition[];
  parameters?: Record<string, number | boolean>;
  parameterDefs?: AnimatorParameterDef[];
  events?: AnimationEventMarker[];
  keyframes?: EntityKeyframe[];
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
}

export type ReverbPreset = 'SmallRoom' | 'Hallway' | 'Cave' | 'Cathedral' | 'Outdoor';
export type AudioMixerGroup = 'Master' | 'SFX' | 'Music' | 'Voice' | 'Ambient';

export interface AudioSourceComponent {
  enabled: boolean;
  clipPath: string;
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
  speed: number;
  amplitude: number;
  phaseOffset: number;
  serializedValues?: Record<string, number | string | boolean>;
}

export interface PrefabRefComponent {
  prefabAssetPath: string;
  prefabName: string;
  sourceEntityId: string;
}

export type UICanvasRenderMode = 'ScreenSpaceOverlay' | 'WorldSpace';
export type UICanvasScaleMode = 'ConstantPixelSize' | 'ScaleWithScreenSize';

export interface UICanvasComponent {
  enabled: boolean;
  renderMode: UICanvasRenderMode;
  scaleMode?: UICanvasScaleMode;
  referenceResolution: Vec2;
  sortOrder: number;
  worldScale?: number;
}

export type UIElementKind =
  | 'Panel'
  | 'Text'
  | 'Image'
  | 'Button'
  | 'ProgressBar'
  | 'RadialProgress'
  | 'DialogueBox';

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
  progress: number; // 0..1 for ProgressBar / RadialProgress
  speakerName?: string;
  typewriterSpeed?: number; // chars per second for DialogueBox
  imageAssetPath?: string;
  onClickScriptMethod?: string;
  interactive: boolean;
  worldOffsetY?: number;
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

export type ComponentKey =
  | 'meshRenderer'
  | 'camera'
  | 'directionalLight'
  | 'pointLight'
  | 'spotLight'
  | 'lightProbe'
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
  | 'navMeshAgent';

export interface EntityData {
  id: string;
  name: string;
  tag: string;
  active: boolean;
  parentId: string | null;
  transform: TransformComponent;
  prefabRef?: PrefabRefComponent;
  meshRenderer?: MeshRendererComponent;
  camera?: CameraComponent;
  directionalLight?: DirectionalLightComponent;
  pointLight?: PointLightComponent;
  spotLight?: SpotLightComponent;
  lightProbe?: LightProbeComponent;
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

export interface PrefabDocument {
  version: number;
  name: string;
  rootEntityId: string;
  entities: EntityData[];
  createdAt: string;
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
}

export interface SceneDocument {
  version: number;
  sceneName: string;
  environment?: EnvironmentSettings;
  navMesh?: NavMeshBakeData;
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
