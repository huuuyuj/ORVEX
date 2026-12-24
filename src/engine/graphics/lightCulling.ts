import { resolveLightColor } from './environment';
import { EntityData, SceneDocument, ShadowSettings, Vec3 } from '../core/types';

export interface FrustumCameraParams {
  position: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  fovDeg: number;
  aspect: number;
  nearClip: number;
  farClip: number;
}

export interface CulledLightEntry {
  entityId: string;
  kind: 'point' | 'spot';
  position: Vec3;
  direction: Vec3;
  color: Vec3;
  intensity: number;
  range: number;
  innerConeDeg: number;
  outerConeDeg: number;
  castShadows: boolean;
  staticShadow: boolean;
  shadowSoftness: number;
  shadowBias: number;
  distanceToCamera: number;
  score: number;
  shadowResolution: number;
  clusterMaskCount: number;
}

export const LIGHT_CLUSTER_X = 16;
export const LIGHT_CLUSTER_Y = 9;
export const LIGHT_CLUSTER_Z = 24;

export interface ClusteredCullingResult {
  totalLights: number;
  frustumVisibleCount: number;
  activeLights: CulledLightEntry[];
  culledOutCount: number;
  activeClusterCount: number;
  clusterGridDims: [number, number, number];
}

export type ClusterCullOutput = ClusteredCullingResult;

const DEG_TO_RAD = Math.PI / 180;

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function eulerForwardDir(rotationDeg: Vec3): Vec3 {
  const rx = rotationDeg[0] * DEG_TO_RAD;
  const ry = rotationDeg[1] * DEG_TO_RAD;
  // Local -Z rotated by Y then X (standard camera/spotlight forward)
  const cosX = Math.cos(rx);
  const sinX = Math.sin(rx);
  const cosY = Math.cos(ry);
  const sinY = Math.sin(ry);
  const dx = -sinY * cosX;
  const dy = sinX;
  const dz = -cosY * cosX;
  const len = Math.hypot(dx, dy, dz) || 1;
  return [dx / len, dy / len, dz / len];
}

/**
 * Scales a base shadow map resolution down cleanly based on camera distance and fade settings.
 */
export function scaleShadowResolutionByDistance(
  baseResolution: number,
  distance: number,
  maxDistance: number,
  dynamicScaleEnabled: boolean,
): number {
  const clampedBase = Math.max(256, Math.min(4096, Math.round(baseResolution)));
  if (!dynamicScaleEnabled) return clampedBase;
  const ratio = distance / Math.max(1, maxDistance);
  if (ratio <= 0.35) return clampedBase;
  if (ratio <= 0.68) return Math.max(256, Math.floor(clampedBase * 0.5));
  return Math.max(256, Math.floor(clampedBase * 0.25));
}

/**
 * Performs 3D Frustum + Cluster Grid (16x9x24) Forward+ light culling and ranks lights
 * into the active GPU light budget so scenes with dozens/hundreds of dynamic lights remain fast.
 */
export function cullLightsClustered(
  entities: EntityData[],
  camera: FrustumCameraParams,
  maxActiveLights: number,
  shadowSettings: ShadowSettings,
  clusterDims: [number, number, number] = [16, 9, 24],
): ClusteredCullingResult {
  const [cx, cy, cz] = clusterDims;
  const halfTanY = Math.tan(Math.max(10, Math.min(150, camera.fovDeg)) * 0.5 * DEG_TO_RAD);
  const halfTanX = halfTanY * Math.max(0.25, camera.aspect);
  const near = Math.max(0.05, camera.nearClip);
  const far = Math.max(near + 1, camera.farClip);
  const logNearFar = Math.log(far / near);

  const candidates: CulledLightEntry[] = [];
  const activeClusterSet = new Set<number>();
  let totalLights = 0;

  for (const entity of entities) {
    if (!entity.active) continue;
    const isPoint = Boolean(entity.pointLight && entity.pointLight.enabled);
    const isSpot = Boolean(entity.spotLight && entity.spotLight.enabled);
    if (!isPoint && !isSpot) continue;

    totalLights += 1;
    const pos = entity.transform.position;
    const rel = sub3(pos, camera.position);
    const viewX = dot3(rel, camera.right);
    const viewY = dot3(rel, camera.up);
    const viewZ = dot3(rel, camera.forward); // positive in front of camera

    const range = isSpot ? Math.max(0.5, entity.spotLight!.range) : Math.max(0.5, entity.pointLight!.range);
    const intensity = isSpot ? entity.spotLight!.intensity : entity.pointLight!.intensity;
    if (intensity <= 0.001) continue;

    // Frustum sphere culling against near/far & side planes (optional toggleable frustum culling)
    if (shadowSettings.frustumCulling) {
      if (viewZ + range < near || viewZ - range > far) continue;
      const clampedZ = Math.max(near, viewZ);
      const frustumHalfW = clampedZ * halfTanX + range * Math.hypot(1, halfTanX);
      const frustumHalfH = clampedZ * halfTanY + range * Math.hypot(1, halfTanY);
      if (Math.abs(viewX) > frustumHalfW || Math.abs(viewY) > frustumHalfH) continue;
    }

    // Compute overlapping 3D cluster range (X, Y, Z)
    const minZ = Math.max(near, viewZ - range);
    const maxZ = Math.min(far, viewZ + range);
    let clusterTouchCount = 1;
    if (maxZ > minZ) {
      const zSliceMin = Math.max(0, Math.min(cz - 1, Math.floor((Math.log(minZ / near) / logNearFar) * cz)));
      const zSliceMax = Math.max(0, Math.min(cz - 1, Math.floor((Math.log(maxZ / near) / logNearFar) * cz)));
      const refZ = Math.max(near, Math.abs(viewZ));
      const minNdcX = (viewX - range) / (refZ * halfTanX);
      const maxNdcX = (viewX + range) / (refZ * halfTanX);
      const minNdcY = (viewY - range) / (refZ * halfTanY);
      const maxNdcY = (viewY + range) / (refZ * halfTanY);

      const x0 = Math.max(0, Math.min(cx - 1, Math.floor((minNdcX * 0.5 + 0.5) * cx)));
      const x1 = Math.max(0, Math.min(cx - 1, Math.floor((maxNdcX * 0.5 + 0.5) * cx)));
      const y0 = Math.max(0, Math.min(cy - 1, Math.floor((minNdcY * 0.5 + 0.5) * cy)));
      const y1 = Math.max(0, Math.min(cy - 1, Math.floor((maxNdcY * 0.5 + 0.5) * cy)));

      const spanX = Math.max(1, x1 - x0 + 1);
      const spanY = Math.max(1, y1 - y0 + 1);
      const spanZ = Math.max(1, zSliceMax - zSliceMin + 1);
      clusterTouchCount = spanX * spanY * spanZ;

      // Mark representative clusters in active set (bounded iteration)
      const stepX = Math.max(1, Math.floor(spanX / 4));
      const stepY = Math.max(1, Math.floor(spanY / 3));
      for (let kz = zSliceMin; kz <= zSliceMax; kz += 2) {
        for (let ky = y0; ky <= y1; ky += stepY) {
          for (let kx = x0; kx <= x1; kx += stepX) {
            activeClusterSet.add((kz * cy + ky) * cx + kx);
          }
        }
      }
    }

    const dist = Math.hypot(rel[0], rel[1], rel[2]);
    const effectiveDist = Math.max(0.75, dist - range * 0.35);
    const solidAngleScore = (intensity * range) / (effectiveDist * effectiveDist);

    if (isSpot) {
      const sl = entity.spotLight!;
      const canShadow =
        sl.castShadows && dist <= Math.max(10, shadowSettings.fadeDistance);
      candidates.push({
        entityId: entity.id,
        kind: 'spot',
        position: [...pos] as Vec3,
        direction: eulerForwardDir(entity.transform.rotation),
        color: resolveLightColor(sl.color, sl.useKelvin, sl.kelvin),
        intensity: sl.intensity,
        range,
        innerConeDeg: sl.innerConeDeg,
        outerConeDeg: sl.outerConeDeg,
        castShadows: canShadow,
        staticShadow: Boolean(sl.staticShadow),
        shadowSoftness: sl.shadowSoftness ?? shadowSettings.softnessPCSS,
        shadowBias: sl.shadowBias ?? shadowSettings.bias,
        distanceToCamera: dist,
        score: solidAngleScore * 1.15,
        shadowResolution: canShadow
          ? scaleShadowResolutionByDistance(
              Math.min(1024, shadowSettings.resolution),
              dist,
              shadowSettings.maxDistance,
              shadowSettings.dynamicResolutionScale,
            )
          : 0,
        clusterMaskCount: clusterTouchCount,
      });
    } else {
      const pl = entity.pointLight!;
      const canShadow =
        Boolean(pl.castShadows) && dist <= Math.max(10, shadowSettings.fadeDistance * 0.75);
      candidates.push({
        entityId: entity.id,
        kind: 'point',
        position: [...pos] as Vec3,
        direction: [0, -1, 0],
        color: resolveLightColor(pl.color, pl.useKelvin, pl.kelvin),
        intensity: pl.intensity,
        range,
        innerConeDeg: 0,
        outerConeDeg: 180,
        castShadows: canShadow,
        staticShadow: Boolean(pl.staticShadow),
        shadowSoftness: pl.shadowSoftness ?? shadowSettings.softnessPCSS,
        shadowBias: pl.shadowBias ?? shadowSettings.bias,
        distanceToCamera: dist,
        score: solidAngleScore,
        shadowResolution: canShadow
          ? scaleShadowResolutionByDistance(
              Math.min(1024, shadowSettings.resolution),
              dist,
              shadowSettings.maxDistance,
              shadowSettings.dynamicResolutionScale,
            )
          : 0,
        clusterMaskCount: clusterTouchCount,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const budget = Math.max(1, maxActiveLights);
  const activeLights = candidates.slice(0, budget);

  return {
    totalLights,
    frustumVisibleCount: candidates.length,
    activeLights,
    culledOutCount: Math.max(0, totalLights - activeLights.length),
    activeClusterCount: activeClusterSet.size,
    clusterGridDims: clusterDims,
  };
}

/**
 * Computes a deterministic hash of shadow-casting geometry & lights so static scenes
 * skip redundant shadow map renders when static shadow caching is enabled.
 */
export function computeSceneShadowDirtyHash(doc: SceneDocument, shadowRigKey = ''): string {
  const parts: string[] = [];
  if (shadowRigKey) {
    parts.push(`rig:${shadowRigKey}`);
  }
  if (doc.environment) {
    const e = doc.environment;
    parts.push(
      `env:${e.mode}:${e.timeOfDayHours.toFixed(3)}:${e.sunAzimuthDeg.toFixed(1)}:${e.skyboxRotationDeg.toFixed(1)}:${e.shadows.cascadeCount}:${e.shadows.resolution}:${e.shadows.maxDistance.toFixed(1)}:${e.shadows.bias.toFixed(5)}:${e.shadows.normalBias.toFixed(3)}`,
    );
  }
  for (const ent of doc.entities) {
    if (!ent.active) continue;
    const casts =
      (ent.meshRenderer?.enabled && ent.meshRenderer.castShadows) ||
      (ent.directionalLight?.enabled && ent.directionalLight.castShadows) ||
      (ent.spotLight?.enabled && ent.spotLight.castShadows) ||
      (ent.pointLight?.enabled && ent.pointLight.castShadows);
    if (!casts) continue;
    const t = ent.transform;
    parts.push(
      `${ent.id}:${t.position[0].toFixed(2)},${t.position[1].toFixed(2)},${t.position[2].toFixed(2)}:${t.rotation[0].toFixed(1)},${t.rotation[1].toFixed(1)},${t.rotation[2].toFixed(1)}:${t.scale[0].toFixed(2)},${t.scale[1].toFixed(2)},${t.scale[2].toFixed(2)}`,
    );
  }
  return parts.join('|');
}

export class ShadowCacheController {
  private lastHash = '';
  private framesSinceUpdate = 0;

  public reset(): void {
    this.lastHash = '';
    this.framesSinceUpdate = 0;
  }

  public shouldUpdateShadows(
    doc: SceneDocument,
    shadowSettings: ShadowSettings,
    isPlaying: boolean,
    shadowRigKey = '',
  ): { update: boolean; cacheHit: boolean } {
    if (!shadowSettings.staticCacheEnabled) {
      this.framesSinceUpdate = 0;
      return { update: true, cacheHit: false };
    }
    const nextHash = computeSceneShadowDirtyHash(doc, shadowRigKey);
    if (nextHash !== this.lastHash) {
      this.lastHash = nextHash;
      this.framesSinceUpdate = 0;
      return { update: true, cacheHit: false };
    }
    this.framesSinceUpdate += 1;
    const interval = isPlaying
      ? Math.max(1, Math.min(4, shadowSettings.staticCacheIntervalFrames))
      : Math.max(1, shadowSettings.staticCacheIntervalFrames);
    if (this.framesSinceUpdate >= interval) {
      this.framesSinceUpdate = 0;
      return { update: true, cacheHit: false };
    }
    return { update: false, cacheHit: true };
  }
}
