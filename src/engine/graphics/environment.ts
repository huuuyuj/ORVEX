import {
  AntiAliasingMode,
  EnvironmentPhase,
  EnvironmentSettings,
  EnvironmentState,
  LightingMode,
  PostProcessSettings,
  ProjectRenderMode,
  QualityPreset,
  ShadowQualityPreset,
  ShadowSettings,
  SkyMode,
  ToneMappingMode,
  Vec3,
  WaterSettings,
  WeatherType,
} from '../core/types';

export function resolveProjectRenderMode(raw?: string | null): ProjectRenderMode {
  if (raw === '3DCore' || raw === 'Empty3D') return '3DCore';
  if (
    raw === '3DHDR' ||
    raw === 'RealisticLighting' ||
    raw === 'CSharpStarter' ||
    raw === 'ActionHUDStarter'
  ) {
    return '3DHDR';
  }
  return '3DHDR';
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mixVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  const k = clamp(t, 0, 1);
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-6) return [0, 1, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function numOr(val: unknown, fallback: number, lo: number, hi: number): number {
  return typeof val === 'number' && Number.isFinite(val) ? clamp(val, lo, hi) : fallback;
}

function vec3Or(val: unknown, fallback: Vec3): Vec3 {
  if (
    Array.isArray(val) &&
    val.length === 3 &&
    val.every((n) => typeof n === 'number' && Number.isFinite(n))
  ) {
    return [clamp(val[0], 0, 4), clamp(val[1], 0, 4), clamp(val[2], 0, 4)];
  }
  return [...fallback] as Vec3;
}

/**
 * Converts blackbody color temperature in Kelvin [1500K .. 15000K] to normalized sRGB [0..1]^3.
 */
export function kelvinToRgb(kelvin: number): Vec3 {
  const temp = clamp(kelvin, 1500, 15000) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return [
    clamp(r / 255, 0, 1),
    clamp(g / 255, 0, 1),
    clamp(b / 255, 0, 1),
  ];
}

export function resolveLightColor(
  baseColor: Vec3,
  useKelvin?: boolean,
  kelvin?: number,
): Vec3 {
  if (useKelvin && typeof kelvin === 'number' && Number.isFinite(kelvin)) {
    return kelvinToRgb(kelvin);
  }
  return baseColor;
}

export function wrapHours(hours: number): number {
  if (!Number.isFinite(hours)) return 10.5;
  let wrapped = hours % 24;
  if (wrapped < 0) wrapped += 24;
  return wrapped;
}

export function formatTimeOfDay(hours: number): string {
  const wrapped = wrapHours(hours);
  const h = Math.floor(wrapped);
  const m = Math.floor((wrapped - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function createDefaultShadowSettings(
  renderMode: ProjectRenderMode = '3DHDR',
): ShadowSettings {
  if (renderMode === '3DCore') {
    return {
      enabled: true,
      preset: 'Medium',
      cascadeCount: 2,
      resolution: 1024,
      maxDistance: 65,
      fadeDistance: 54,
      cascadeSplitLambda: 0.72,
      softnessPCSS: 0.22,
      crispMode: true,
      bias: 0.00024,
      normalBias: 0.015,
      contactShadows: true,
      contactShadowLength: 0.3,
      frustumCulling: true,
      staticCacheEnabled: true,
      staticCacheIntervalFrames: 12,
      dynamicResolutionScale: false,
    };
  }
  return {
    enabled: true,
    preset: 'High',
    cascadeCount: 4,
    resolution: 2048,
    maxDistance: 95,
    fadeDistance: 82,
    cascadeSplitLambda: 0.78,
    softnessPCSS: 0.16,
    crispMode: true,
    bias: 0.00018,
    normalBias: 0.012,
    contactShadows: true,
    contactShadowLength: 0.34,
    frustumCulling: true,
    staticCacheEnabled: true,
    staticCacheIntervalFrames: 6,
    dynamicResolutionScale: false,
  };
}

export function applyShadowPreset(
  shadows: ShadowSettings,
  preset: ShadowQualityPreset,
  renderMode?: ProjectRenderMode,
): ShadowSettings {
  const effectivePreset: ShadowQualityPreset =
    renderMode === '3DCore' && (preset === 'High' || preset === 'Ultra' || preset === 'Custom')
      ? 'Medium'
      : preset;

  if (effectivePreset === 'Custom') {
    return { ...shadows, preset: 'Custom' };
  }
  if (effectivePreset === 'Off') {
    return {
      ...shadows,
      enabled: false,
      preset: 'Off',
      contactShadows: false,
    };
  }
  if (effectivePreset === 'Low') {
    return {
      ...shadows,
      enabled: true,
      preset: 'Low',
      cascadeCount: 1,
      resolution: 1024,
      maxDistance: 45,
      fadeDistance: 36,
      softnessPCSS: 0.12,
      crispMode: true,
      bias: 0.00024,
      normalBias: 0.014,
      contactShadows: false,
      staticCacheIntervalFrames: 20,
    };
  }
  if (effectivePreset === 'Medium') {
    return {
      ...shadows,
      enabled: true,
      preset: 'Medium',
      cascadeCount: 2,
      resolution: 1024,
      maxDistance: 65,
      fadeDistance: 54,
      softnessPCSS: 0.22,
      crispMode: true,
      bias: 0.00022,
      normalBias: 0.014,
      contactShadows: true,
      staticCacheIntervalFrames: 12,
    };
  }
  if (effectivePreset === 'Ultra') {
    return {
      ...shadows,
      enabled: true,
      preset: 'Ultra',
      cascadeCount: 4,
      resolution: 4096,
      maxDistance: 140,
      fadeDistance: 125,
      softnessPCSS: 0.14,
      crispMode: true,
      bias: 0.00014,
      normalBias: 0.009,
      contactShadows: true,
      staticCacheIntervalFrames: 4,
    };
  }
  return {
    ...shadows,
    enabled: true,
    preset: 'High',
    cascadeCount: 4,
    resolution: 2048,
    maxDistance: 95,
    fadeDistance: 82,
    softnessPCSS: 0.16,
    crispMode: true,
    bias: 0.00018,
    normalBias: 0.012,
    contactShadows: true,
    staticCacheIntervalFrames: 6,
  };
}

export function createDefaultPostProcessSettings(
  renderMode: ProjectRenderMode = '3DHDR',
): PostProcessSettings {
  if (renderMode === '3DCore') {
    return {
      lightingMode: 'Standard',
      hdrEnabled: false,
      toneMappingMode: 'Neutral',
      autoExposure: false,
      exposureCompensation: 0.0,
      minExposure: 0.65,
      maxExposure: 1.4,
      adaptationSpeed: 1.5,
      sharpness: 0.14,
      renderScale: 1.0,
      antiAliasing: 'FXAA',
      bloomEnabled: false,
      bloomIntensity: 0.0,
      bloomThreshold: 1.6,
      bloomRadius: 0.35,
      bloomScatter: 0.35,
      ssaoEnabled: false,
      ssaoIntensity: 0.0,
      ssaoRadius: 0.5,
      ssaoHalfRes: true,
      ssrEnabled: false,
      ssrIntensity: 0.0,
      ssrRoughnessCutoff: 0.55,
      giStrength: 0.28,
      volumetricHalfRes: true,
      lightShaftsIntensity: 0.0,
      colorSaturation: 1.03,
      colorContrast: 1.04,
      colorGamma: 1.0,
      colorTemperature: 0.0,
      vignetteEnabled: false,
      vignetteIntensity: 0.18,
      chromaticAberrationEnabled: false,
      chromaticAberration: 0.0,
      filmGrainEnabled: false,
      filmGrainIntensity: 0.0,
      dofEnabled: false,
      dofFocusDistance: 8.5,
      dofAperture: 0.35,
      dofBokehStrength: 0.45,
      ssgiEnabled: false,
      ssgiIntensity: 0.0,
      voxelGiEnabled: false,
      voxelGiResolution: 12,
      voxelGiBounds: 28,
      motionBlurEnabled: false,
      motionBlurStrength: 0.0,
      taaEnabled: false,
      taaBlendFactor: 0.86,
      taaJitterScale: 0.85,
      volumetricFogEnabled: false,
      volumetricFogSteps: 8,
      contactShadowsEnabled: false,
      contactShadowLength: 0.3,
      gpuOcclusionCulling: true,
      dynamicResolutionEnabled: false,
      dynamicResolutionMin: 0.65,
      targetFrameMs: 16.67,
    };
  }
  return {
    lightingMode: 'AdvancedHDR',
    hdrEnabled: true,
    toneMappingMode: 'AgX',
    autoExposure: true,
    exposureCompensation: 0.0,
    minExposure: 0.6,
    maxExposure: 1.75,
    adaptationSpeed: 2.2,
    sharpness: 0.24,
    renderScale: 1.0,
    antiAliasing: 'FXAA',
    bloomEnabled: true,
    bloomIntensity: 0.07,
    bloomThreshold: 1.58,
    bloomRadius: 0.36,
    bloomScatter: 0.38,
    ssaoEnabled: true,
    ssaoIntensity: 0.52,
    ssaoRadius: 0.62,
    ssaoHalfRes: true,
    ssrEnabled: true,
    ssrIntensity: 0.22,
    ssrRoughnessCutoff: 0.55,
    giStrength: 0.44,
    volumetricHalfRes: true,
    lightShaftsIntensity: 0.08,
    colorSaturation: 1.06,
    colorContrast: 1.08,
    colorGamma: 1.0,
    colorTemperature: 0.02,
    vignetteEnabled: false,
    vignetteIntensity: 0.18,
    chromaticAberrationEnabled: false,
    chromaticAberration: 0.08,
    filmGrainEnabled: false,
    filmGrainIntensity: 0.04,
    dofEnabled: false,
    dofFocusDistance: 8.5,
    dofAperture: 0.35,
    dofBokehStrength: 0.55,
    ssgiEnabled: true,
    ssgiIntensity: 0.24,
    voxelGiEnabled: false,
    voxelGiResolution: 12,
    voxelGiBounds: 28,
    motionBlurEnabled: false,
    motionBlurStrength: 0.18,
    taaEnabled: false,
    taaBlendFactor: 0.88,
    taaJitterScale: 0.85,
    volumetricFogEnabled: true,
    volumetricFogSteps: 14,
    contactShadowsEnabled: true,
    contactShadowLength: 0.35,
    gpuOcclusionCulling: true,
    dynamicResolutionEnabled: false,
    dynamicResolutionMin: 0.65,
    targetFrameMs: 16.67,
  };
}

export function createDefaultWaterSettings(): WaterSettings {
  return {
    enabled: true,
    waterLevel: -0.35,
    waveAmplitude: 0.14,
    waveFrequency: 0.85,
    waveSpeed: 1.15,
    waterClarity: 0.72,
    foamStrength: 0.48,
    shallowColor: [0.08, 0.42, 0.48],
    deepColor: [0.02, 0.1, 0.2],
  };
}

export function createDefaultEnvironmentSettings(
  renderMode: ProjectRenderMode = '3DHDR',
): EnvironmentSettings {
  const isCore = renderMode === '3DCore';
  return {
    renderMode,
    qualityPreset: isCore ? 'Medium' : 'High',
    mode: 'DynamicDayNight',
    autoAdvanceTime: true,
    timeOfDayHours: 10.25,
    dayLengthSeconds: 120,
    timeScale: 1.0,
    sunAzimuthDeg: 38,
    skyboxRotationDeg: 0,
    skyboxIntensity: 1.0,
    environmentHdriPath: '',
    useCustomAmbientColors: false,
    ambientSkyColor: [0.18, 0.42, 0.82],
    ambientEquatorColor: [0.58, 0.74, 0.9],
    ambientGroundColor: [0.16, 0.17, 0.19],
    fogEnabled: true,
    fogDensity: isCore ? 0.008 : 0.006,
    fogHeightFalloff: 0.1,
    volumetricFogStrength: isCore ? 0.0 : 0.18,
    fogAnisotropy: isCore ? 0.2 : 0.58,
    ambientIntensity: isCore ? 0.86 : 0.92,
    sunIntensityMultiplier: isCore ? 1.0 : 1.18,
    exposure: isCore ? 0.95 : 1.02,
    cloudCoverage: 0.3,
    cloudDensity: 0.62,
    cloudSpeed: 1.0,
    cloudAltitude: 1200,
    cloudTint: [1.0, 0.99, 0.97],
    cirrusCoverage: 0.28,
    weather: 'Clear',
    weatherIntensity: 0.0,
    windDirection: [1.0, 0.0, 0.35],
    windSpeed: 2.8,
    shadows: createDefaultShadowSettings(renderMode),
    postProcess: createDefaultPostProcessSettings(renderMode),
    water: createDefaultWaterSettings(),
  };
}

export interface QualityPresetProfile {
  lightingMode: LightingMode;
  maxActiveLights: number;
  shadowCascades: number;
  shadowResolution: number;
  shadowDistance: number;
  shadowFadeDistance: number;
  softnessPCSS: number;
  contactShadows: boolean;
  staticCacheIntervalFrames: number;
  bloomEnabled: boolean;
  bloomIntensity: number;
  ssaoIntensity: number;
  ssaoHalfRes: boolean;
  ssrIntensity: number;
  giStrength: number;
  volumetricFogStrength: number;
  volumetricHalfRes: boolean;
  lightShaftsIntensity: number;
  sharpness: number;
  renderScale: number;
  antiAliasing: AntiAliasingMode;
}

export const QUALITY_PRESET_PROFILES: Record<
  Exclude<QualityPreset, 'Custom'>,
  QualityPresetProfile
> = {
  Low: {
    lightingMode: 'Standard',
    maxActiveLights: 4,
    shadowCascades: 1,
    shadowResolution: 512,
    shadowDistance: 40,
    shadowFadeDistance: 32,
    softnessPCSS: 0.15,
    contactShadows: false,
    staticCacheIntervalFrames: 24,
    bloomEnabled: false,
    bloomIntensity: 0.0,
    ssaoIntensity: 0.0,
    ssaoHalfRes: true,
    ssrIntensity: 0.0,
    giStrength: 0.18,
    volumetricFogStrength: 0.0,
    volumetricHalfRes: true,
    lightShaftsIntensity: 0.0,
    sharpness: 0.1,
    renderScale: 0.85,
    antiAliasing: 'Off',
  },
  Medium: {
    lightingMode: 'Standard',
    maxActiveLights: 8,
    shadowCascades: 2,
    shadowResolution: 1024,
    shadowDistance: 65,
    shadowFadeDistance: 54,
    softnessPCSS: 0.22,
    contactShadows: true,
    staticCacheIntervalFrames: 12,
    bloomEnabled: false,
    bloomIntensity: 0.0,
    ssaoIntensity: 0.0,
    ssaoHalfRes: true,
    ssrIntensity: 0.0,
    giStrength: 0.28,
    volumetricFogStrength: 0.0,
    volumetricHalfRes: true,
    lightShaftsIntensity: 0.0,
    sharpness: 0.14,
    renderScale: 1.0,
    antiAliasing: 'FXAA',
  },
  High: {
    lightingMode: 'AdvancedHDR',
    maxActiveLights: 16,
    shadowCascades: 4,
    shadowResolution: 2048,
    shadowDistance: 95,
    shadowFadeDistance: 82,
    softnessPCSS: 0.16,
    contactShadows: true,
    staticCacheIntervalFrames: 6,
    bloomEnabled: true,
    bloomIntensity: 0.07,
    ssaoIntensity: 0.52,
    ssaoHalfRes: true,
    ssrIntensity: 0.22,
    giStrength: 0.44,
    volumetricFogStrength: 0.18,
    volumetricHalfRes: true,
    lightShaftsIntensity: 0.08,
    sharpness: 0.24,
    renderScale: 1.0,
    antiAliasing: 'FXAA',
  },
  Ultra: {
    lightingMode: 'AdvancedHDR',
    maxActiveLights: 32,
    shadowCascades: 4,
    shadowResolution: 4096,
    shadowDistance: 140,
    shadowFadeDistance: 125,
    softnessPCSS: 0.14,
    contactShadows: true,
    staticCacheIntervalFrames: 4,
    bloomEnabled: true,
    bloomIntensity: 0.09,
    ssaoIntensity: 0.62,
    ssaoHalfRes: false,
    ssrIntensity: 0.3,
    giStrength: 0.56,
    volumetricFogStrength: 0.24,
    volumetricHalfRes: false,
    lightShaftsIntensity: 0.12,
    sharpness: 0.28,
    renderScale: 1.0,
    antiAliasing: 'SMAA',
  },
};

export function getActiveLightBudget(preset: QualityPreset): number {
  if (preset === 'Custom') return 16;
  return QUALITY_PRESET_PROFILES[preset].maxActiveLights;
}

export function applyLightingMode(
  env: EnvironmentSettings,
  mode: LightingMode,
): EnvironmentSettings {
  const isCoreProject = env.renderMode === '3DCore';
  const effectiveMode: LightingMode = isCoreProject ? 'Standard' : mode;

  if (effectiveMode === 'Standard') {
    return clampEnvironmentSettings({
      ...env,
      qualityPreset:
        env.qualityPreset === 'Low' || env.qualityPreset === 'Medium'
          ? env.qualityPreset
          : 'Medium',
      volumetricFogStrength: isCoreProject ? 0.0 : Math.min(0.18, env.volumetricFogStrength),
      shadows: {
        ...env.shadows,
        enabled: true,
        preset: env.shadows.preset === 'Off' || env.shadows.preset === 'Low' ? env.shadows.preset : 'Medium',
        cascadeCount: Math.min(2, env.shadows.cascadeCount),
        resolution: Math.min(1024, env.shadows.resolution),
        maxDistance: Math.min(65, env.shadows.maxDistance),
        softnessPCSS: Math.min(0.45, env.shadows.softnessPCSS),
      },
      postProcess: {
        ...env.postProcess,
        lightingMode: 'Standard',
        hdrEnabled: false,
        autoExposure: false,
        toneMappingMode: 'Neutral',
        bloomEnabled: false,
        bloomIntensity: 0.0,
        ssaoEnabled: false,
        ssaoIntensity: 0.0,
        ssrEnabled: false,
        ssrIntensity: 0.0,
        ssgiEnabled: false,
        ssgiIntensity: 0.0,
        voxelGiEnabled: false,
        dofEnabled: false,
        motionBlurEnabled: false,
        giStrength: Math.min(0.32, env.postProcess.giStrength),
        lightShaftsIntensity: 0.0,
        sharpness: Math.min(0.16, env.postProcess.sharpness ?? 0.14),
        antiAliasing:
          env.postProcess.antiAliasing === 'SMAA' || env.postProcess.antiAliasing === 'TAA'
            ? 'FXAA'
            : (env.postProcess.antiAliasing ?? 'FXAA'),
      },
    });
  }

  // Advanced HDR pipeline (3D HDR mode only)
  return clampEnvironmentSettings({
    ...env,
    qualityPreset: env.qualityPreset === 'Ultra' ? 'Ultra' : 'High',
    shadows: {
      ...env.shadows,
      enabled: true,
      preset: env.shadows.preset === 'Ultra' ? 'Ultra' : 'High',
      cascadeCount: Math.max(3, env.shadows.cascadeCount),
      resolution: Math.max(2048, env.shadows.resolution),
      softnessPCSS: Math.min(0.32, env.shadows.softnessPCSS || 0.16),
      crispMode: true,
      contactShadows: true,
    },
    postProcess: {
      ...env.postProcess,
      lightingMode: 'AdvancedHDR',
      hdrEnabled: true,
      autoExposure: env.postProcess.autoExposure ?? true,
      toneMappingMode:
        env.postProcess.toneMappingMode === 'Neutral' ? 'AgX' : env.postProcess.toneMappingMode,
      bloomEnabled: true,
      bloomIntensity: Math.max(0.07, env.postProcess.bloomIntensity || 0.07),
      ssaoEnabled: true,
      ssaoIntensity: Math.max(0.45, env.postProcess.ssaoIntensity || 0.52),
      ssrEnabled: true,
      ssrIntensity: Math.max(0.2, env.postProcess.ssrIntensity || 0.22),
      giStrength: Math.max(0.44, env.postProcess.giStrength || 0.44),
      lightShaftsIntensity: Math.max(0.08, env.postProcess.lightShaftsIntensity || 0.08),
      sharpness: Math.max(0.24, env.postProcess.sharpness ?? 0.24),
      antiAliasing:
        env.postProcess.antiAliasing === 'Off'
          ? 'FXAA'
          : (env.postProcess.antiAliasing ?? 'FXAA'),
    },
  });
}

export function applyQualityPreset(
  env: EnvironmentSettings,
  preset: QualityPreset,
): EnvironmentSettings {
  const isCoreProject = env.renderMode === '3DCore';
  const effectivePreset: QualityPreset = isCoreProject
    ? preset === 'Low'
      ? 'Low'
      : 'Medium'
    : preset;

  if (effectivePreset === 'Custom') {
    return { ...env, qualityPreset: 'Custom' };
  }
  const profile = QUALITY_PRESET_PROFILES[effectivePreset];
  return clampEnvironmentSettings({
    ...env,
    qualityPreset: effectivePreset,
    volumetricFogStrength: isCoreProject ? 0.0 : profile.volumetricFogStrength,
    shadows: {
      ...env.shadows,
      enabled: true,
      preset: effectivePreset,
      cascadeCount: profile.shadowCascades,
      resolution: profile.shadowResolution,
      maxDistance: profile.shadowDistance,
      fadeDistance: profile.shadowFadeDistance,
      softnessPCSS: profile.softnessPCSS,
      crispMode: true,
      contactShadows: profile.contactShadows,
      staticCacheIntervalFrames: profile.staticCacheIntervalFrames,
    },
    postProcess: {
      ...env.postProcess,
      lightingMode: profile.lightingMode,
      hdrEnabled: profile.lightingMode === 'AdvancedHDR',
      autoExposure: profile.lightingMode === 'AdvancedHDR',
      sharpness: profile.sharpness,
      renderScale: profile.renderScale,
      antiAliasing: profile.antiAliasing,
      bloomEnabled: profile.bloomEnabled,
      bloomIntensity: profile.bloomIntensity,
      ssaoEnabled: profile.ssaoIntensity > 0,
      ssaoIntensity: profile.ssaoIntensity,
      ssaoHalfRes: profile.ssaoHalfRes,
      ssrEnabled: profile.ssrIntensity > 0,
      ssrIntensity: profile.ssrIntensity,
      giStrength: profile.giStrength,
      volumetricHalfRes: profile.volumetricHalfRes,
      lightShaftsIntensity: profile.lightShaftsIntensity,
    },
  });
}

export type CinematicProfileName =
  | 'Default'
  | 'CyberpunkNeon'
  | 'CinematicFilm'
  | 'GoldenSunset'
  | 'NoirMonochrome'
  | 'CoolSciFi';

export function applyCinematicProfile(
  env: EnvironmentSettings,
  profile: CinematicProfileName,
): EnvironmentSettings {
  const base = clampEnvironmentSettings(env);
  if (base.renderMode === '3DCore') return base;

  if (profile === 'CyberpunkNeon') {
    return clampEnvironmentSettings({
      ...base,
      qualityPreset: 'Custom',
      exposure: 1.15,
      sunIntensityMultiplier: 1.4,
      postProcess: {
        ...base.postProcess,
        hdrEnabled: true,
        lightingMode: 'AdvancedHDR',
        toneMappingMode: 'AgX',
        colorSaturation: 1.35,
        colorContrast: 1.25,
        colorTemperature: -0.35,
        bloomEnabled: true,
        bloomIntensity: 0.22,
        bloomThreshold: 1.35,
        ssaoEnabled: true,
        ssaoIntensity: 0.65,
        ssrEnabled: true,
        ssrIntensity: 0.35,
        vignetteEnabled: true,
        vignetteIntensity: 0.32,
        chromaticAberrationEnabled: true,
        chromaticAberration: 0.25,
      },
    });
  }
  if (profile === 'CinematicFilm') {
    return clampEnvironmentSettings({
      ...base,
      qualityPreset: 'Custom',
      exposure: 1.02,
      sunIntensityMultiplier: 1.12,
      postProcess: {
        ...base.postProcess,
        hdrEnabled: true,
        lightingMode: 'AdvancedHDR',
        toneMappingMode: 'ACES',
        colorSaturation: 1.04,
        colorContrast: 1.12,
        colorTemperature: 0.08,
        bloomEnabled: true,
        bloomIntensity: 0.08,
        ssaoEnabled: true,
        ssaoIntensity: 0.55,
        ssrEnabled: true,
        ssrIntensity: 0.24,
        vignetteEnabled: true,
        vignetteIntensity: 0.2,
        filmGrainEnabled: true,
        filmGrainIntensity: 0.06,
      },
    });
  }
  if (profile === 'GoldenSunset') {
    return clampEnvironmentSettings({
      ...base,
      qualityPreset: 'Custom',
      timeOfDayHours: 18.25,
      exposure: 1.08,
      sunIntensityMultiplier: 1.3,
      postProcess: {
        ...base.postProcess,
        hdrEnabled: true,
        lightingMode: 'AdvancedHDR',
        toneMappingMode: 'AgX',
        colorSaturation: 1.12,
        colorContrast: 1.08,
        colorTemperature: 0.45,
        bloomEnabled: true,
        bloomIntensity: 0.16,
        lightShaftsIntensity: 0.22,
        ssaoEnabled: true,
        ssaoIntensity: 0.5,
      },
    });
  }
  if (profile === 'NoirMonochrome') {
    return clampEnvironmentSettings({
      ...base,
      qualityPreset: 'Custom',
      exposure: 0.96,
      postProcess: {
        ...base.postProcess,
        hdrEnabled: true,
        lightingMode: 'AdvancedHDR',
        toneMappingMode: 'ACES',
        colorSaturation: 0.0,
        colorContrast: 1.38,
        vignetteEnabled: true,
        vignetteIntensity: 0.38,
        filmGrainEnabled: true,
        filmGrainIntensity: 0.12,
      },
    });
  }
  if (profile === 'CoolSciFi') {
    return clampEnvironmentSettings({
      ...base,
      qualityPreset: 'Custom',
      exposure: 1.0,
      sunIntensityMultiplier: 1.2,
      postProcess: {
        ...base.postProcess,
        hdrEnabled: true,
        lightingMode: 'AdvancedHDR',
        toneMappingMode: 'AgX',
        colorSaturation: 1.06,
        colorContrast: 1.1,
        colorTemperature: -0.28,
        ssaoEnabled: true,
        ssaoIntensity: 0.7,
        ssrEnabled: true,
        ssrIntensity: 0.4,
        bloomEnabled: true,
        bloomIntensity: 0.1,
      },
    });
  }
  return createDefaultEnvironmentSettings(base.renderMode);
}

export function clampEnvironmentSettings(
  raw?: Partial<EnvironmentSettings>,
): EnvironmentSettings {
  const renderMode: ProjectRenderMode =
    raw?.renderMode === '3DCore' ? '3DCore' : '3DHDR';
  const isCore = renderMode === '3DCore';
  const def = createDefaultEnvironmentSettings(renderMode);
  if (!raw) return def;

  let qualityPreset: QualityPreset =
    raw.qualityPreset === 'Low' ||
    raw.qualityPreset === 'Medium' ||
    raw.qualityPreset === 'High' ||
    raw.qualityPreset === 'Ultra' ||
    raw.qualityPreset === 'Custom'
      ? raw.qualityPreset
      : def.qualityPreset;
  if (isCore && qualityPreset !== 'Low' && qualityPreset !== 'Medium') {
    qualityPreset = 'Medium';
  }

  const mode: SkyMode =
    raw.mode === 'StudioOvercast' || raw.mode === 'NightClear' || raw.mode === 'DynamicDayNight'
      ? raw.mode
      : def.mode;

  const weather: WeatherType =
    raw.weather === 'Rain' || raw.weather === 'Snow' || raw.weather === 'Storm' || raw.weather === 'Clear'
      ? raw.weather
      : def.weather;

  const shRaw: Partial<ShadowSettings> = raw.shadows ?? {};
  const ppRaw: Partial<PostProcessSettings> = raw.postProcess ?? {};
  const wtRaw: Partial<WaterSettings> = raw.water ?? {};

  let shadowPreset: ShadowQualityPreset =
    shRaw.preset === 'Off' ||
    shRaw.preset === 'Low' ||
    shRaw.preset === 'Medium' ||
    shRaw.preset === 'High' ||
    shRaw.preset === 'Ultra' ||
    shRaw.preset === 'Custom'
      ? shRaw.preset
      : def.shadows.preset;
  if (isCore && shadowPreset !== 'Off' && shadowPreset !== 'Low' && shadowPreset !== 'Medium') {
    shadowPreset = 'Medium';
  }

  const toneMappingMode: ToneMappingMode = isCore
    ? 'Neutral'
    : ppRaw.toneMappingMode === 'AgX' ||
        ppRaw.toneMappingMode === 'Neutral' ||
        ppRaw.toneMappingMode === 'ACES'
      ? ppRaw.toneMappingMode
      : def.postProcess.toneMappingMode;

  const windDirRaw =
    Array.isArray(raw.windDirection) && raw.windDirection.length === 3
      ? (raw.windDirection as Vec3)
      : def.windDirection;

  const maxShadowDistLimit = isCore ? 65 : 250;
  const maxShadowDist = numOr(shRaw.maxDistance, def.shadows.maxDistance, 15, maxShadowDistLimit);
  const fadeShadowDist = numOr(
    shRaw.fadeDistance,
    Math.min(def.shadows.fadeDistance, maxShadowDist * 0.9),
    5,
    maxShadowDist,
  );

  const rawAa: AntiAliasingMode =
    ppRaw.antiAliasing === 'Off' ||
    ppRaw.antiAliasing === 'FXAA' ||
    ppRaw.antiAliasing === 'SMAA' ||
    ppRaw.antiAliasing === 'TAA'
      ? ppRaw.antiAliasing
      : (def.postProcess.antiAliasing ?? 'FXAA');

  return {
    renderMode,
    qualityPreset,
    mode,
    autoAdvanceTime:
      typeof raw.autoAdvanceTime === 'boolean' ? raw.autoAdvanceTime : def.autoAdvanceTime,
    timeOfDayHours:
      typeof raw.timeOfDayHours === 'number'
        ? wrapHours(raw.timeOfDayHours)
        : def.timeOfDayHours,
    dayLengthSeconds: numOr(raw.dayLengthSeconds, def.dayLengthSeconds, 5, 3600),
    timeScale: numOr(raw.timeScale, def.timeScale, 0, 10),
    sunAzimuthDeg: numOr(raw.sunAzimuthDeg, def.sunAzimuthDeg, -180, 180),
    skyboxRotationDeg: numOr(raw.skyboxRotationDeg, def.skyboxRotationDeg, -180, 180),
    skyboxIntensity: numOr(raw.skyboxIntensity, def.skyboxIntensity, 0.1, 3.0),
    environmentHdriPath:
      typeof raw.environmentHdriPath === 'string'
        ? raw.environmentHdriPath
        : def.environmentHdriPath ?? '',
    useCustomAmbientColors:
      typeof raw.useCustomAmbientColors === 'boolean'
        ? raw.useCustomAmbientColors
        : def.useCustomAmbientColors,
    ambientSkyColor: vec3Or(raw.ambientSkyColor, def.ambientSkyColor),
    ambientEquatorColor: vec3Or(raw.ambientEquatorColor, def.ambientEquatorColor),
    ambientGroundColor: vec3Or(raw.ambientGroundColor, def.ambientGroundColor),
    fogEnabled: typeof raw.fogEnabled === 'boolean' ? raw.fogEnabled : def.fogEnabled,
    fogDensity: numOr(raw.fogDensity, def.fogDensity, 0, 0.08),
    fogHeightFalloff: numOr(raw.fogHeightFalloff, def.fogHeightFalloff, 0.01, 1.0),
    volumetricFogStrength: isCore
      ? 0.0
      : numOr(raw.volumetricFogStrength, def.volumetricFogStrength, 0, 1.5),
    fogAnisotropy: numOr(raw.fogAnisotropy, def.fogAnisotropy ?? 0.58, 0, 0.92),
    ambientIntensity: numOr(raw.ambientIntensity, def.ambientIntensity, 0.05, 3.0),
    sunIntensityMultiplier: numOr(
      raw.sunIntensityMultiplier,
      def.sunIntensityMultiplier,
      0.05,
      3.0,
    ),
    exposure: numOr(raw.exposure, def.exposure, 0.4, 2.5),
    cloudCoverage: numOr(raw.cloudCoverage, def.cloudCoverage, 0, 1),
    cloudDensity: numOr(raw.cloudDensity, def.cloudDensity, 0, 2.0),
    cloudSpeed: numOr(raw.cloudSpeed, def.cloudSpeed, 0, 5.0),
    cloudAltitude: numOr(raw.cloudAltitude, def.cloudAltitude, 400, 4000),
    cloudTint: vec3Or(raw.cloudTint, def.cloudTint),
    cirrusCoverage: numOr(raw.cirrusCoverage, def.cirrusCoverage ?? 0.28, 0, 1),
    weather,
    weatherIntensity: numOr(raw.weatherIntensity, def.weatherIntensity, 0, 1),
    windDirection: normalizeVec3(windDirRaw),
    windSpeed: numOr(raw.windSpeed, def.windSpeed, 0, 25),
    shadows: {
      enabled: typeof shRaw.enabled === 'boolean' ? shRaw.enabled : def.shadows.enabled,
      preset: shadowPreset,
      cascadeCount: Math.round(
        numOr(shRaw.cascadeCount, def.shadows.cascadeCount, 1, isCore ? 2 : 4),
      ),
      resolution: Math.round(
        numOr(shRaw.resolution, def.shadows.resolution, 512, isCore ? 1024 : 4096),
      ),
      maxDistance: maxShadowDist,
      fadeDistance: fadeShadowDist,
      cascadeSplitLambda: numOr(
        shRaw.cascadeSplitLambda,
        def.shadows.cascadeSplitLambda,
        0.1,
        0.95,
      ),
      softnessPCSS: numOr(shRaw.softnessPCSS, def.shadows.softnessPCSS, 0, isCore ? 0.48 : 1),
      crispMode:
        typeof shRaw.crispMode === 'boolean'
          ? shRaw.crispMode
          : def.shadows.crispMode ?? true,
      bias: numOr(shRaw.bias, def.shadows.bias, 0.00005, 0.01),
      normalBias: numOr(shRaw.normalBias, def.shadows.normalBias, 0, 0.15),
      contactShadows:
        typeof shRaw.contactShadows === 'boolean'
          ? shRaw.contactShadows
          : def.shadows.contactShadows,
      contactShadowLength: numOr(
        shRaw.contactShadowLength,
        def.shadows.contactShadowLength,
        0.05,
        2.0,
      ),
      frustumCulling:
        typeof shRaw.frustumCulling === 'boolean'
          ? shRaw.frustumCulling
          : def.shadows.frustumCulling,
      staticCacheEnabled:
        typeof shRaw.staticCacheEnabled === 'boolean'
          ? shRaw.staticCacheEnabled
          : def.shadows.staticCacheEnabled,
      staticCacheIntervalFrames: Math.round(
        numOr(shRaw.staticCacheIntervalFrames, def.shadows.staticCacheIntervalFrames, 1, 60),
      ),
      dynamicResolutionScale:
        typeof shRaw.dynamicResolutionScale === 'boolean'
          ? shRaw.dynamicResolutionScale
          : def.shadows.dynamicResolutionScale,
    },
    postProcess: {
      lightingMode: isCore
        ? 'Standard'
        : ppRaw.lightingMode === 'Standard' || ppRaw.lightingMode === 'AdvancedHDR'
          ? ppRaw.lightingMode
          : ppRaw.hdrEnabled === false
            ? 'Standard'
            : (def.postProcess.lightingMode ?? 'AdvancedHDR'),
      hdrEnabled: isCore
        ? false
        : typeof ppRaw.hdrEnabled === 'boolean'
          ? ppRaw.hdrEnabled
          : def.postProcess.hdrEnabled,
      toneMappingMode,
      autoExposure: isCore
        ? false
        : typeof ppRaw.autoExposure === 'boolean'
          ? ppRaw.autoExposure
          : (def.postProcess.autoExposure ?? true),
      exposureCompensation: numOr(
        ppRaw.exposureCompensation,
        def.postProcess.exposureCompensation ?? 0.0,
        -2.0,
        2.0,
      ),
      minExposure: numOr(ppRaw.minExposure, def.postProcess.minExposure ?? 0.55, 0.2, 1.5),
      maxExposure: Math.max(
        numOr(ppRaw.minExposure, def.postProcess.minExposure ?? 0.55, 0.2, 1.5),
        numOr(ppRaw.maxExposure, def.postProcess.maxExposure ?? 1.85, 0.6, 4.0),
      ),
      adaptationSpeed: numOr(
        ppRaw.adaptationSpeed,
        def.postProcess.adaptationSpeed ?? 2.2,
        0.2,
        10.0,
      ),
      sharpness: numOr(ppRaw.sharpness, def.postProcess.sharpness ?? 0.22, 0.0, isCore ? 0.2 : 1.0),
      renderScale: numOr(ppRaw.renderScale, def.postProcess.renderScale ?? 1.0, 0.5, 1.0),
      antiAliasing: isCore
        ? rawAa === 'Off'
          ? 'Off'
          : 'FXAA'
        : rawAa,
      bloomEnabled: isCore
        ? false
        : typeof ppRaw.bloomEnabled === 'boolean'
          ? ppRaw.bloomEnabled
          : def.postProcess.bloomEnabled,
      bloomIntensity: isCore
        ? 0.0
        : numOr(ppRaw.bloomIntensity, def.postProcess.bloomIntensity, 0, 1.5),
      bloomThreshold: numOr(ppRaw.bloomThreshold, def.postProcess.bloomThreshold, 0.2, 3.0),
      bloomRadius: numOr(ppRaw.bloomRadius, def.postProcess.bloomRadius, 0.05, 1.5),
      bloomScatter: numOr(ppRaw.bloomScatter, def.postProcess.bloomScatter, 0.1, 1.0),
      ssaoEnabled: isCore
        ? false
        : typeof ppRaw.ssaoEnabled === 'boolean'
          ? ppRaw.ssaoEnabled
          : def.postProcess.ssaoEnabled,
      ssaoIntensity: isCore
        ? 0.0
        : numOr(ppRaw.ssaoIntensity, def.postProcess.ssaoIntensity, 0, 2.0),
      ssaoRadius: numOr(ppRaw.ssaoRadius, def.postProcess.ssaoRadius, 0.1, 3.0),
      ssaoHalfRes:
        typeof ppRaw.ssaoHalfRes === 'boolean'
          ? ppRaw.ssaoHalfRes
          : def.postProcess.ssaoHalfRes,
      ssrEnabled: isCore
        ? false
        : typeof ppRaw.ssrEnabled === 'boolean'
          ? ppRaw.ssrEnabled
          : def.postProcess.ssrEnabled,
      ssrIntensity: isCore
        ? 0.0
        : numOr(ppRaw.ssrIntensity, def.postProcess.ssrIntensity, 0, 1.0),
      ssrRoughnessCutoff: numOr(
        ppRaw.ssrRoughnessCutoff,
        def.postProcess.ssrRoughnessCutoff ?? 0.55,
        0.1,
        1.0,
      ),
      giStrength: isCore
        ? numOr(ppRaw.giStrength, def.postProcess.giStrength, 0, 0.35)
        : numOr(ppRaw.giStrength, def.postProcess.giStrength, 0, 1.5),
      volumetricHalfRes:
        typeof ppRaw.volumetricHalfRes === 'boolean'
          ? ppRaw.volumetricHalfRes
          : def.postProcess.volumetricHalfRes,
      lightShaftsIntensity: isCore
        ? 0.0
        : numOr(ppRaw.lightShaftsIntensity, def.postProcess.lightShaftsIntensity, 0, 1.5),
      colorSaturation: numOr(ppRaw.colorSaturation, def.postProcess.colorSaturation, 0.2, 2.0),
      colorContrast: numOr(ppRaw.colorContrast, def.postProcess.colorContrast, 0.5, 1.8),
      colorGamma: numOr(ppRaw.colorGamma, def.postProcess.colorGamma, 0.6, 1.6),
      colorTemperature: numOr(
        ppRaw.colorTemperature,
        def.postProcess.colorTemperature,
        -1.0,
        1.0,
      ),
      vignetteEnabled: isCore
        ? false
        : typeof ppRaw.vignetteEnabled === 'boolean'
          ? ppRaw.vignetteEnabled
          : def.postProcess.vignetteEnabled,
      vignetteIntensity: numOr(
        ppRaw.vignetteIntensity,
        def.postProcess.vignetteIntensity ?? 0.22,
        0,
        0.85,
      ),
      chromaticAberrationEnabled: isCore
        ? false
        : typeof ppRaw.chromaticAberrationEnabled === 'boolean'
          ? ppRaw.chromaticAberrationEnabled
          : def.postProcess.chromaticAberrationEnabled,
      chromaticAberration: numOr(
        ppRaw.chromaticAberration,
        def.postProcess.chromaticAberration ?? 0.15,
        0,
        1.0,
      ),
      filmGrainEnabled: isCore
        ? false
        : typeof ppRaw.filmGrainEnabled === 'boolean'
          ? ppRaw.filmGrainEnabled
          : def.postProcess.filmGrainEnabled,
      filmGrainIntensity: numOr(
        ppRaw.filmGrainIntensity,
        def.postProcess.filmGrainIntensity ?? 0.08,
        0,
        0.5,
      ),
      dofEnabled: isCore
        ? false
        : typeof ppRaw.dofEnabled === 'boolean'
          ? ppRaw.dofEnabled
          : def.postProcess.dofEnabled,
      dofFocusDistance: numOr(
        ppRaw.dofFocusDistance,
        def.postProcess.dofFocusDistance ?? 8.5,
        0.5,
        120,
      ),
      dofAperture: numOr(
        ppRaw.dofAperture,
        def.postProcess.dofAperture ?? 0.35,
        0,
        1.0,
      ),
      dofBokehStrength: numOr(
        ppRaw.dofBokehStrength,
        def.postProcess.dofBokehStrength ?? 0.55,
        0,
        1.5,
      ),
      ssgiEnabled: isCore
        ? false
        : typeof ppRaw.ssgiEnabled === 'boolean'
          ? ppRaw.ssgiEnabled
          : def.postProcess.ssgiEnabled,
      ssgiIntensity: isCore
        ? 0.0
        : numOr(ppRaw.ssgiIntensity, def.postProcess.ssgiIntensity ?? 0.28, 0, 1.2),
      voxelGiEnabled: isCore
        ? false
        : typeof ppRaw.voxelGiEnabled === 'boolean'
          ? ppRaw.voxelGiEnabled
          : def.postProcess.voxelGiEnabled,
      voxelGiResolution: Math.round(
        numOr(ppRaw.voxelGiResolution, def.postProcess.voxelGiResolution ?? 12, 6, 20),
      ),
      voxelGiBounds: numOr(ppRaw.voxelGiBounds, def.postProcess.voxelGiBounds ?? 28, 10, 64),
      motionBlurEnabled: isCore
        ? false
        : typeof ppRaw.motionBlurEnabled === 'boolean'
          ? ppRaw.motionBlurEnabled
          : def.postProcess.motionBlurEnabled,
      motionBlurStrength: numOr(
        ppRaw.motionBlurStrength,
        def.postProcess.motionBlurStrength ?? 0.2,
        0,
        1.0,
      ),
      taaEnabled: isCore
        ? false
        : typeof ppRaw.taaEnabled === 'boolean'
          ? ppRaw.taaEnabled
          : (rawAa === 'TAA' || Boolean(def.postProcess.taaEnabled)),
      taaBlendFactor: numOr(
        ppRaw.taaBlendFactor,
        def.postProcess.taaBlendFactor ?? 0.88,
        0.5,
        0.96,
      ),
      taaJitterScale: numOr(
        ppRaw.taaJitterScale,
        def.postProcess.taaJitterScale ?? 0.85,
        0,
        1.5,
      ),
      volumetricFogEnabled: isCore
        ? false
        : typeof ppRaw.volumetricFogEnabled === 'boolean'
          ? ppRaw.volumetricFogEnabled
          : Boolean(def.postProcess.volumetricFogEnabled ?? true),
      volumetricFogSteps: Math.round(
        numOr(ppRaw.volumetricFogSteps, def.postProcess.volumetricFogSteps ?? 14, 4, 32),
      ),
      contactShadowsEnabled:
        typeof ppRaw.contactShadowsEnabled === 'boolean'
          ? ppRaw.contactShadowsEnabled
          : Boolean(def.postProcess.contactShadowsEnabled ?? true),
      contactShadowLength: numOr(
        ppRaw.contactShadowLength,
        def.postProcess.contactShadowLength ?? 0.35,
        0.05,
        1.5,
      ),
      gpuOcclusionCulling:
        typeof ppRaw.gpuOcclusionCulling === 'boolean'
          ? ppRaw.gpuOcclusionCulling
          : Boolean(def.postProcess.gpuOcclusionCulling ?? true),
      dynamicResolutionEnabled:
        typeof ppRaw.dynamicResolutionEnabled === 'boolean'
          ? ppRaw.dynamicResolutionEnabled
          : Boolean(def.postProcess.dynamicResolutionEnabled ?? false),
      dynamicResolutionMin: numOr(
        ppRaw.dynamicResolutionMin,
        def.postProcess.dynamicResolutionMin ?? 0.65,
        0.5,
        0.95,
      ),
      targetFrameMs: numOr(
        ppRaw.targetFrameMs,
        def.postProcess.targetFrameMs ?? 16.67,
        8.0,
        33.3,
      ),
    },
    water: {
      enabled: typeof wtRaw.enabled === 'boolean' ? wtRaw.enabled : def.water.enabled,
      waterLevel: numOr(wtRaw.waterLevel, def.water.waterLevel, -20, 20),
      waveAmplitude: numOr(wtRaw.waveAmplitude, def.water.waveAmplitude, 0, 1.2),
      waveFrequency: numOr(wtRaw.waveFrequency, def.water.waveFrequency, 0.1, 4.0),
      waveSpeed: numOr(wtRaw.waveSpeed, def.water.waveSpeed, 0, 5.0),
      waterClarity: numOr(wtRaw.waterClarity, def.water.waterClarity, 0.1, 1.0),
      foamStrength: numOr(wtRaw.foamStrength, def.water.foamStrength, 0, 1.5),
      shallowColor:
        Array.isArray(wtRaw.shallowColor) && wtRaw.shallowColor.length === 3
          ? (wtRaw.shallowColor as Vec3)
          : def.water.shallowColor,
      deepColor:
        Array.isArray(wtRaw.deepColor) && wtRaw.deepColor.length === 3
          ? (wtRaw.deepColor as Vec3)
          : def.water.deepColor,
    },
  };
}

export function advanceEnvironment(
  settings: EnvironmentSettings,
  deltaSeconds: number,
): EnvironmentSettings {
  if (!settings.autoAdvanceTime || deltaSeconds <= 0) return settings;
  const dayLen = Math.max(5.0, settings.dayLengthSeconds);
  const hoursPerSec = 24.0 / dayLen;
  const nextHours = wrapHours(settings.timeOfDayHours + deltaSeconds * hoursPerSec);
  return {
    ...settings,
    timeOfDayHours: nextHours,
  };
}

export function computeCascadeSplits(
  shadows: ShadowSettings,
  nearPlane = 0.1,
): [number, number, number, number] {
  const count = clamp(Math.round(shadows.cascadeCount), 1, 4);
  const farPlane = Math.max(nearPlane + 5, shadows.maxDistance);
  const lambda = clamp(shadows.cascadeSplitLambda, 0.1, 0.95);
  const splits: [number, number, number, number] = [farPlane, farPlane, farPlane, farPlane];
  for (let i = 0; i < count; i++) {
    const p = (i + 1) / count;
    const logSplit = nearPlane * Math.pow(farPlane / nearPlane, p);
    const uniformSplit = nearPlane + (farPlane - nearPlane) * p;
    splits[i] = Number((lambda * logSplit + (1 - lambda) * uniformSplit).toFixed(3));
  }
  return splits;
}

export function evaluateGerstnerDisplacement(
  water: WaterSettings,
  worldX: number,
  worldZ: number,
  timeSeconds: number,
): Vec3 {
  if (!water.enabled || water.waveAmplitude <= 0) return [0, water.waterLevel, 0];
  const f = Math.max(0.05, water.waveFrequency);
  const t = timeSeconds * water.waveSpeed;
  const amp = water.waveAmplitude;
  const steep = 0.28;

  // 4 directional trochoidal Gerstner wave octaves matching WATER_VERTEX_SHADER
  const waves: readonly [number, number, number, number, number][] = [
    [0.86, 0.51, 0.72 * f, 1.45, amp * 0.46],
    [-0.44, 0.9, 0.96 * f, 1.15, amp * 0.28],
    [0.71, 0.7, 1.55 * f, -2.1, amp * 0.16],
    [-0.92, -0.39, 2.35 * f, 2.65, amp * 0.1],
  ];

  let dx = 0;
  let dy = 0;
  let dz = 0;
  for (const [dirX, dirZ, k, spd, wAmp] of waves) {
    const phase = (dirX * worldX + dirZ * worldZ) * k + t * spd;
    const c = Math.cos(phase);
    const s = Math.sin(phase);
    const q = steep * wAmp;
    dx += q * dirX * c;
    dz += q * dirZ * c;
    dy += wAmp * s;
  }
  return [dx, water.waterLevel + dy, dz];
}

export function evaluateWaterHeight(
  water: WaterSettings,
  worldX: number,
  worldZ: number,
  timeSeconds: number,
): number {
  return evaluateGerstnerDisplacement(water, worldX, worldZ, timeSeconds)[1];
}

export function evaluateWaterNormal(
  water: WaterSettings,
  worldX: number,
  worldZ: number,
  timeSeconds: number,
): Vec3 {
  const eps = 0.08;
  const hL = evaluateWaterHeight(water, worldX - eps, worldZ, timeSeconds);
  const hR = evaluateWaterHeight(water, worldX + eps, worldZ, timeSeconds);
  const hD = evaluateWaterHeight(water, worldX, worldZ - eps, timeSeconds);
  const hU = evaluateWaterHeight(water, worldX, worldZ + eps, timeSeconds);
  return normalizeVec3([hL - hR, 2.0 * eps, hD - hU]);
}

export function evaluateEnvironment(settings: EnvironmentSettings): EnvironmentState {
  const effectiveHours =
    settings.mode === 'StudioOvercast'
      ? 12.5
      : settings.mode === 'NightClear'
      ? 23.25
      : wrapHours(settings.timeOfDayHours);

  const theta = ((effectiveHours - 6.0) / 24.0) * (Math.PI * 2.0);
  const sinElev = Math.sin(theta);
  const cosElev = Math.cos(theta);
  const az = ((settings.sunAzimuthDeg + settings.skyboxRotationDeg) * Math.PI) / 180.0;

  const rawSunDir = normalizeVec3([
    cosElev * Math.cos(az),
    sinElev,
    cosElev * Math.sin(az),
  ]);

  const dayWeight = smoothstep(-0.14, 0.24, sinElev);
  const horizonGlow =
    smoothstep(-0.22, 0.03, sinElev) * (1.0 - smoothstep(0.03, 0.36, sinElev));

  let phaseName: EnvironmentPhase = 'Nighttime';
  if (effectiveHours >= 5.0 && effectiveHours < 8.0) phaseName = 'Sunrise';
  else if (effectiveHours >= 8.0 && effectiveHours < 17.0) phaseName = 'Daytime';
  else if (effectiveHours >= 17.0 && effectiveHours < 20.0) phaseName = 'Sunset';

  const moonDir = normalizeVec3([-rawSunDir[0], Math.max(0.28, -rawSunDir[1]), -rawSunDir[2]]);
  const clampedSunDir = normalizeVec3([rawSunDir[0], Math.max(0.18, rawSunDir[1]), rawSunDir[2]]);

  const sunFactor = smoothstep(-0.04, 0.16, sinElev);
  const moonFactor = smoothstep(0.02, -0.18, sinElev);
  const keyLightDir = sunFactor >= moonFactor ? clampedSunDir : moonDir;

  const weatherDim =
    settings.weather === 'Storm'
      ? 0.42 * settings.weatherIntensity
      : settings.weather === 'Rain'
      ? 0.26 * settings.weatherIntensity
      : settings.weather === 'Snow'
      ? 0.14 * settings.weatherIntensity
      : 0.0;

  const zenithNight: Vec3 = [0.022, 0.036, 0.085];
  const zenithDawn: Vec3 = [0.15, 0.24, 0.48];
  const zenithDay: Vec3 = [0.11, 0.34, 0.78];

  const horizonNight: Vec3 = [0.048, 0.072, 0.138];
  const horizonDawn: Vec3 = [0.92, 0.5, 0.26];
  const horizonDay: Vec3 = [0.56, 0.74, 0.91];

  let zenith = mixVec3(zenithNight, zenithDay, dayWeight);
  zenith = mixVec3(zenith, zenithDawn, horizonGlow * 0.65);

  let horizon = mixVec3(horizonNight, horizonDay, dayWeight);
  horizon = mixVec3(horizon, horizonDawn, horizonGlow * 0.82);

  if (settings.mode === 'StudioOvercast' || weatherDim > 0.01) {
    const overcastHorizon: Vec3 = [0.52, 0.56, 0.62];
    const overcastZenith: Vec3 = [0.31, 0.36, 0.43];
    const blend = settings.mode === 'StudioOvercast' ? 0.65 : clamp(weatherDim * 1.35, 0, 0.8);
    zenith = mixVec3(zenith, overcastZenith, blend);
    horizon = mixVec3(horizon, overcastHorizon, blend);
  }

  const skyScale = clamp(settings.skyboxIntensity ?? 1.0, 0.1, 3.0);
  if (settings.useCustomAmbientColors) {
    zenith = mixVec3(zenith, settings.ambientSkyColor, 0.75);
    horizon = mixVec3(horizon, settings.ambientEquatorColor, 0.75);
  }
  zenith = [zenith[0] * skyScale, zenith[1] * skyScale, zenith[2] * skyScale];
  horizon = [horizon[0] * skyScale, horizon[1] * skyScale, horizon[2] * skyScale];

  const sunNoonColor: Vec3 = [1.0, 0.975, 0.93];
  const sunWarmColor: Vec3 = [1.0, 0.6, 0.32];
  const moonColor: Vec3 = [0.46, 0.58, 0.86];

  const solarColor = mixVec3(sunNoonColor, sunWarmColor, clamp(horizonGlow * 1.15, 0, 1));
  const sunColor = mixVec3(moonColor, solarColor, sunFactor);

  const dayStrength = Math.max(0, sinElev);
  const sunStrength = 2.05 * Math.pow(dayStrength, 0.64) * sunFactor;
  const moonStrength = 0.24 * moonFactor;
  const sunIntensity =
    (sunStrength + moonStrength) *
    (settings.mode === 'StudioOvercast' ? 0.52 : 1.0) *
    (1.0 - weatherDim * 0.55) *
    settings.sunIntensityMultiplier;

  const groundNight: Vec3 = [0.025, 0.035, 0.055];
  const groundDay: Vec3 = [0.16, 0.17, 0.19];
  let groundBounceColor = settings.useCustomAmbientColors
    ? ([...settings.ambientGroundColor] as Vec3)
    : mixVec3(groundNight, groundDay, dayWeight);
  if (!settings.useCustomAmbientColors) {
    groundBounceColor = mixVec3(groundBounceColor, [0.22, 0.14, 0.1], horizonGlow * 0.42);
  }

  const ambientIntensity =
    (0.16 + 0.34 * dayWeight + 0.05 * horizonGlow + settings.postProcess.giStrength * 0.12) *
    settings.ambientIntensity;

  const shadowStrength = settings.shadows.enabled
    ? clamp(Math.max(sunFactor, moonFactor * 0.45) * (1.0 - weatherDim * 0.4), 0, 1)
    : 0;

  // Strictly zero stars in night sky per engine lighting constitution
  const starVisibility = 0.0;

  const windDirNorm = normalizeVec3(settings.windDirection);
  const gustScale = settings.weather === 'Storm' ? 2.1 : 1.0;

  return {
    sunDirection: keyLightDir,
    lightTravelDir: [-keyLightDir[0], -keyLightDir[1], -keyLightDir[2]],
    sunColor,
    sunIntensity,
    shadowStrength,
    skyZenithColor: zenith,
    skyHorizonColor: horizon,
    groundBounceColor,
    ambientIntensity,
    fogEnabled: settings.fogEnabled,
    fogColor: horizon,
    fogDensity: settings.fogDensity * (1.0 + weatherDim * 0.7),
    fogHeightFalloff: settings.fogHeightFalloff,
    volumetricFogStrength: settings.volumetricFogStrength,
    fogAnisotropy: clamp(settings.fogAnisotropy ?? 0.58, 0, 0.92),
    starVisibility,
    cloudCoverage: clamp(settings.cloudCoverage + weatherDim * 0.65, 0, 1),
    cloudDensity: settings.cloudDensity,
    cloudSpeed: settings.cloudSpeed,
    cloudAltitude: settings.cloudAltitude,
    cloudTint: settings.cloudTint,
    cirrusCoverage: clamp((settings.cirrusCoverage ?? 0.28) + weatherDim * 0.25, 0, 1),
    weather: settings.weather,
    weatherIntensity: settings.weatherIntensity,
    windVector: [
      windDirNorm[0] * settings.windSpeed * gustScale,
      windDirNorm[1] * settings.windSpeed * gustScale,
      windDirNorm[2] * settings.windSpeed * gustScale,
    ],
    exposure: clamp(settings.exposure, 0.4, 2.5),
    phaseName,
    cascadeSplits: computeCascadeSplits(settings.shadows),
  };
}
