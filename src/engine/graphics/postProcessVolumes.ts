import {
  EntityData,
  PostProcessSettings,
  PostProcessVolumeComponent,
  Vec3,
} from '../core/types';

export interface EvaluatedPostProcessResult {
  blended: PostProcessSettings;
  activeVolumeIds: string[];
  activeWeights: Record<string, number>;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Computes signed distance outside a spatial Box or Sphere volume.
 * Returns 0 when inside the volume core.
 */
export function computeVolumeSignedDistance(
  vol: PostProcessVolumeComponent,
  entityPos: Vec3,
  entityScale: Vec3,
  cameraPos: Vec3,
): number {
  if (vol.isGlobal) return 0;
  const dx = Math.abs(cameraPos[0] - entityPos[0]);
  const dy = Math.abs(cameraPos[1] - entityPos[1]);
  const dz = Math.abs(cameraPos[2] - entityPos[2]);

  if (vol.shape === 'Sphere') {
    const rx = Math.max(0.25, vol.size[0] * 0.5 * Math.abs(entityScale[0]));
    const ry = Math.max(0.25, vol.size[1] * 0.5 * Math.abs(entityScale[1]));
    const rz = Math.max(0.25, vol.size[2] * 0.5 * Math.abs(entityScale[2]));
    const radius = Math.max(rx, ry, rz);
    const dist = Math.hypot(dx, dy, dz);
    return Math.max(0, dist - radius);
  }

  const hx = Math.max(0.25, vol.size[0] * 0.5 * Math.abs(entityScale[0]));
  const hy = Math.max(0.25, vol.size[1] * 0.5 * Math.abs(entityScale[1]));
  const hz = Math.max(0.25, vol.size[2] * 0.5 * Math.abs(entityScale[2]));

  const qx = Math.max(0, dx - hx);
  const qy = Math.max(0, dy - hy);
  const qz = Math.max(0, dz - hz);
  return Math.hypot(qx, qy, qz);
}

/**
 * Evaluates spatial & global PostProcessVolume components sorted by priority ascending,
 * smoothly blending enabled overrides according to distance falloff and volume weight.
 */
export function evaluatePostProcessVolumes(
  base: PostProcessSettings,
  entities: EntityData[],
  cameraPos: Vec3,
): EvaluatedPostProcessResult {
  const candidates: Array<{
    entity: EntityData;
    vol: PostProcessVolumeComponent;
    influence: number;
  }> = [];

  for (const entity of entities) {
    if (!entity.active || !entity.postProcessVolume || !entity.postProcessVolume.enabled) {
      continue;
    }
    const vol = entity.postProcessVolume;
    const baseWeight = clamp(vol.weight ?? 1, 0, 1);
    if (baseWeight <= 1e-4) continue;

    if (vol.isGlobal) {
      candidates.push({ entity, vol, influence: baseWeight });
      continue;
    }

    const outDist = computeVolumeSignedDistance(
      vol,
      entity.transform.position,
      entity.transform.scale,
      cameraPos,
    );
    const blendDist = Math.max(0.01, vol.blendDistance ?? 2.0);
    if (outDist >= blendDist) continue;

    const falloff = 1.0 - clamp(outDist / blendDist, 0, 1);
    const smoothFalloff = falloff * falloff * (3 - 2 * falloff);
    const influence = baseWeight * smoothFalloff;
    if (influence > 1e-4) {
      candidates.push({ entity, vol, influence });
    }
  }

  if (candidates.length === 0) {
    return { blended: base, activeVolumeIds: [], activeWeights: {} };
  }

  candidates.sort((a, b) => (a.vol.priority ?? 0) - (b.vol.priority ?? 0));

  const out: PostProcessSettings = { ...base };
  const activeVolumeIds: string[] = [];
  const activeWeights: Record<string, number> = {};

  for (const { entity, vol, influence } of candidates) {
    activeVolumeIds.push(entity.id);
    activeWeights[entity.id] = Number(influence.toFixed(3));

    if (vol.toneMappingMode && influence >= 0.45) {
      out.toneMappingMode = vol.toneMappingMode;
    }
    if (typeof vol.bloomIntensity === 'number') {
      out.bloomIntensity = lerp(out.bloomIntensity, vol.bloomIntensity, influence);
      if (out.bloomIntensity > 0.01) out.bloomEnabled = true;
    }
    if (typeof vol.ssrIntensity === 'number') {
      out.ssrIntensity = lerp(out.ssrIntensity, vol.ssrIntensity, influence);
      if (out.ssrIntensity > 0.01) out.ssrEnabled = true;
    }
    if (typeof vol.ssaoIntensity === 'number') {
      out.ssaoIntensity = lerp(out.ssaoIntensity, vol.ssaoIntensity, influence);
      if (out.ssaoIntensity > 0.01) out.ssaoEnabled = true;
    }
    if (typeof vol.ssgiIntensity === 'number') {
      out.ssgiIntensity = lerp(out.ssgiIntensity ?? 0, vol.ssgiIntensity, influence);
      if ((out.ssgiIntensity ?? 0) > 0.01) out.ssgiEnabled = true;
    }
    if (typeof vol.vignetteIntensity === 'number') {
      out.vignetteIntensity = lerp(out.vignetteIntensity ?? 0, vol.vignetteIntensity, influence);
      if ((out.vignetteIntensity ?? 0) > 0.01) out.vignetteEnabled = true;
    }
    if (typeof vol.chromaticAberration === 'number') {
      out.chromaticAberration = lerp(
        out.chromaticAberration ?? 0,
        vol.chromaticAberration,
        influence,
      );
      if ((out.chromaticAberration ?? 0) > 0.005) out.chromaticAberrationEnabled = true;
    }
    if (typeof vol.filmGrainIntensity === 'number') {
      out.filmGrainIntensity = lerp(
        out.filmGrainIntensity ?? 0,
        vol.filmGrainIntensity,
        influence,
      );
      if ((out.filmGrainIntensity ?? 0) > 0.005) out.filmGrainEnabled = true;
    }
    if (typeof vol.dofEnabled === 'boolean' && influence >= 0.35) {
      out.dofEnabled = vol.dofEnabled;
    }
    if (typeof vol.dofFocusDistance === 'number') {
      out.dofFocusDistance = lerp(out.dofFocusDistance ?? 8.5, vol.dofFocusDistance, influence);
    }
    if (typeof vol.dofAperture === 'number') {
      out.dofAperture = lerp(out.dofAperture ?? 0.35, vol.dofAperture, influence);
    }
    if (typeof vol.colorSaturation === 'number') {
      out.colorSaturation = lerp(out.colorSaturation, vol.colorSaturation, influence);
    }
    if (typeof vol.colorContrast === 'number') {
      out.colorContrast = lerp(out.colorContrast, vol.colorContrast, influence);
    }
    if (typeof vol.colorTemperature === 'number') {
      out.colorTemperature = lerp(out.colorTemperature, vol.colorTemperature, influence);
    }
    if (typeof vol.exposureCompensation === 'number') {
      out.exposureCompensation = lerp(
        out.exposureCompensation ?? 0,
        vol.exposureCompensation,
        influence,
      );
    }
  }

  return { blended: out, activeVolumeIds, activeWeights };
}
