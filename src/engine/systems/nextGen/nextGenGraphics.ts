import type { EntityData, EnvironmentSettings, Vec2, Vec3, Vec4 } from '../../core/types';

// ============================================================================
// 01. Hybrid Ray-Traced Contact Shadows & Reflections (WebGPU BVH / WebGL2 Fallback)
// ============================================================================

export interface BvhAabb {
  entityId: string;
  min: Vec3;
  max: Vec3;
}

export interface BvhNode {
  min: Vec3;
  max: Vec3;
  left?: BvhNode;
  right?: BvhNode;
  leafEntityIds?: string[];
}

export function buildSceneBvhTree(entities: EntityData[], maxLeafSize = 4): BvhNode | null {
  const items: BvhAabb[] = [];
  for (const ent of entities) {
    if (!ent.active || !ent.meshRenderer?.enabled) continue;
    const [px, py, pz] = ent.transform.position;
    const [sx, sy, sz] = ent.transform.scale;
    const hx = Math.max(0.25, Math.abs(sx) * 0.5);
    const hy = Math.max(0.25, Math.abs(sy) * 0.5);
    const hz = Math.max(0.25, Math.abs(sz) * 0.5);
    items.push({
      entityId: ent.id,
      min: [px - hx, py - hy, pz - hz],
      max: [px + hx, py + hy, pz + hz],
    });
  }
  if (items.length === 0) return null;

  const buildNode = (subset: BvhAabb[]): BvhNode => {
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const item of subset) {
      for (let a = 0; a < 3; a++) {
        if (item.min[a] < min[a]) min[a] = item.min[a];
        if (item.max[a] > max[a]) max[a] = item.max[a];
      }
    }
    if (subset.length <= maxLeafSize) {
      return { min, max, leafEntityIds: subset.map((s) => s.entityId) };
    }
    const extX = max[0] - min[0];
    const extY = max[1] - min[1];
    const extZ = max[2] - min[2];
    const axis = extX >= extY && extX >= extZ ? 0 : extY >= extZ ? 1 : 2;
    const sorted = subset.slice().sort((a, b) => (a.min[axis] + a.max[axis]) - (b.min[axis] + b.max[axis]));
    const mid = Math.floor(sorted.length / 2);
    return {
      min,
      max,
      left: buildNode(sorted.slice(0, mid)),
      right: buildNode(sorted.slice(mid)),
    };
  };

  return buildNode(items);
}

function rayIntersectsAabb(origin: Vec3, dir: Vec3, min: Vec3, max: Vec3, maxDist: number): number | null {
  let tmin = 0.001;
  let tmax = maxDist;
  for (let i = 0; i < 3; i++) {
    const d = Math.abs(dir[i]) < 1e-6 ? 1e-6 : dir[i];
    const invD = 1 / d;
    let t0 = (min[i] - origin[i]) * invD;
    let t1 = (max[i] - origin[i]) * invD;
    if (invD < 0) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    tmin = Math.max(tmin, t0);
    tmax = Math.min(tmax, t1);
    if (tmax < tmin) return null;
  }
  return tmin;
}

export function traceBvhShadowRay(
  bvh: BvhNode | null,
  origin: Vec3,
  dirToLight: Vec3,
  maxDist = 12,
  ignoreEntityId?: string,
): { occluded: boolean; hitEntityId: string | null; hitDistance: number | null; steps: number } {
  if (!bvh) return { occluded: false, hitEntityId: null, hitDistance: null, steps: 0 };
  const len = Math.hypot(dirToLight[0], dirToLight[1], dirToLight[2]) || 1;
  const dir: Vec3 = [dirToLight[0] / len, dirToLight[1] / len, dirToLight[2] / len];

  let bestDist = Infinity;
  let hitEntityId: string | null = null;
  let steps = 0;
  const stack: BvhNode[] = [bvh];

  while (stack.length > 0) {
    const node = stack.pop()!;
    steps += 1;
    const hitT = rayIntersectsAabb(origin, dir, node.min, node.max, maxDist);
    if (hitT === null) continue;
    if (node.leafEntityIds) {
      for (const id of node.leafEntityIds) {
        if (id === ignoreEntityId) continue;
        if (hitT < bestDist) {
          bestDist = hitT;
          hitEntityId = id;
        }
      }
    } else {
      if (node.left) stack.push(node.left);
      if (node.right) stack.push(node.right);
    }
  }

  return {
    occluded: hitEntityId !== null,
    hitEntityId,
    hitDistance: hitEntityId ? Number(bestDist.toFixed(4)) : null,
    steps,
  };
}

export function computeHybridRayShadowPlan(backend: 'WebGPU' | 'WebGL2' | 'CPU', entityCount: number) {
  const usesWebGpuBvh = backend === 'WebGPU';
  return {
    mode: usesWebGpuBvh ? ('WebGPU_BVH_Compute' as const) : ('WebGL2_ScreenSpaceRaymarch' as const),
    bvhLeafCapacity: 4,
    estimatedRaysPerPixel: usesWebGpuBvh ? 2 : 1,
    activeAabbCount: entityCount,
  };
}

// ============================================================================
// 02. Temporal Anti-Aliasing (TAA) & Spatial Upscaling (FSR-Lite)
// ============================================================================

export function computeHaltonJitterOffset(frameIndex: number, width: number, height: number, jitterScale = 1): Vec2 {
  const halton = (idx: number, base: number) => {
    let f = 1;
    let r = 0;
    let i = idx;
    while (i > 0) {
      f /= base;
      r += f * (i % base);
      i = Math.floor(i / base);
    }
    return r;
  };
  const safeIdx = (frameIndex % 16) + 1;
  const jx = ((halton(safeIdx, 2) - 0.5) * 2 * jitterScale) / Math.max(1, width);
  const jy = ((halton(safeIdx, 3) - 0.5) * 2 * jitterScale) / Math.max(1, height);
  return [Number(jx.toFixed(6)), Number(jy.toFixed(6))];
}

export function computeFsrUpscaleDimensions(
  displayWidth: number,
  displayHeight: number,
  scaleRatio = 0.75,
): { internalWidth: number; internalHeight: number; pixelSavingsPct: number; sharpenStrength: number } {
  const clamped = Math.max(0.5, Math.min(1.0, scaleRatio));
  const internalWidth = Math.max(64, Math.round(displayWidth * clamped));
  const internalHeight = Math.max(64, Math.round(displayHeight * clamped));
  const pixelSavingsPct = Number(((1 - (internalWidth * internalHeight) / Math.max(1, displayWidth * displayHeight)) * 100).toFixed(1));
  const sharpenStrength = Number((0.2 + (1 - clamped) * 1.1).toFixed(2));
  return { internalWidth, internalHeight, pixelSavingsPct, sharpenStrength };
}

export function blendTaaHistorySample(
  currentRgb: Vec3,
  historyRgb: Vec3,
  neighborMinRgb: Vec3,
  neighborMaxRgb: Vec3,
  blendAlpha = 0.12,
): Vec3 {
  const clampedHistory: Vec3 = [
    Math.max(neighborMinRgb[0], Math.min(neighborMaxRgb[0], historyRgb[0])),
    Math.max(neighborMinRgb[1], Math.min(neighborMaxRgb[1], historyRgb[1])),
    Math.max(neighborMinRgb[2], Math.min(neighborMaxRgb[2], historyRgb[2])),
  ];
  const a = Math.max(0.02, Math.min(0.95, blendAlpha));
  return [
    Number((clampedHistory[0] * (1 - a) + currentRgb[0] * a).toFixed(4)),
    Number((clampedHistory[1] * (1 - a) + currentRgb[1] * a).toFixed(4)),
    Number((clampedHistory[2] * (1 - a) + currentRgb[2] * a).toFixed(4)),
  ];
}

// ============================================================================
// 03. Subsurface Scattering (SSS) & Dual-Specular Shader
// ============================================================================

export function evaluateSubsurfaceScattering(params: {
  normal: Vec3;
  lightDir: Vec3;
  viewDir: Vec3;
  baseColor: Vec3;
  subsurfaceColor: Vec3;
  strength: number;
  thickness: number;
  dualSpecularLobe: number;
}): { scatterRgb: Vec3; dualSpecGain: number } {
  const dotNL = params.normal[0] * params.lightDir[0] + params.normal[1] * params.lightDir[1] + params.normal[2] * params.lightDir[2];
  // Wrap diffuse lighting around terminator
  const wrap = 0.45;
  const wrappedDiffuse = Math.max(0, (dotNL + wrap) / (1 + wrap));
  // Back-lighting view-dependent transmission
  const backDirX = -(params.lightDir[0] + params.normal[0] * 0.35);
  const backDirY = -(params.lightDir[1] + params.normal[1] * 0.35);
  const backDirZ = -(params.lightDir[2] + params.normal[2] * 0.35);
  const backDot = Math.max(0, backDirX * params.viewDir[0] + backDirY * params.viewDir[1] + backDirZ * params.viewDir[2]);
  const transmission = Math.pow(backDot, 3) * Math.max(0.05, 1 - params.thickness) * params.strength;

  const scatterRgb: Vec3 = [
    Number(Math.min(1.5, params.baseColor[0] * wrappedDiffuse + params.subsurfaceColor[0] * transmission).toFixed(4)),
    Number(Math.min(1.5, params.baseColor[1] * wrappedDiffuse + params.subsurfaceColor[1] * transmission).toFixed(4)),
    Number(Math.min(1.5, params.baseColor[2] * wrappedDiffuse + params.subsurfaceColor[2] * transmission).toFixed(4)),
  ];
  const dualSpecGain = Number((1 + Math.max(0, Math.min(1, params.dualSpecularLobe)) * 0.42).toFixed(3));
  return { scatterRgb, dualSpecGain };
}

// ============================================================================
// 04. 3D Decal Projector & Dynamic Weather Surface Wetness
// ============================================================================

export function projectDecalBoxOntoPoint(
  decalCenter: Vec3,
  decalHalfExtents: Vec3,
  worldPoint: Vec3,
): { inside: boolean; uv: Vec2; edgeFade: number } {
  const dx = (worldPoint[0] - decalCenter[0]) / Math.max(0.01, decalHalfExtents[0]);
  const dy = (worldPoint[1] - decalCenter[1]) / Math.max(0.01, decalHalfExtents[1]);
  const dz = (worldPoint[2] - decalCenter[2]) / Math.max(0.01, decalHalfExtents[2]);
  const inside = Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && Math.abs(dz) <= 1;
  const maxAxis = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  const edgeFade = inside ? Number(Math.max(0, 1 - Math.max(0, maxAxis - 0.7) / 0.3).toFixed(3)) : 0;
  return {
    inside,
    uv: [Number((dx * 0.5 + 0.5).toFixed(3)), Number((dz * 0.5 + 0.5).toFixed(3))],
    edgeFade,
  };
}

export function computeWeatherSurfaceWetness(
  baseAlbedo: Vec3,
  baseRoughness: number,
  surfaceNormalY: number,
  env: Pick<EnvironmentSettings, 'weather' | 'weatherIntensity'>,
  wetnessOverride = 0,
): { wetAlbedo: Vec3; wetRoughness: number; wetnessFactor: number; puddleRippleStrength: number } {
  const weatherBoost =
    env.weather === 'Rain' ? env.weatherIntensity * 0.85 : env.weather === 'Storm' ? env.weatherIntensity : 0;
  const exposureUp = Math.max(0, Math.min(1, surfaceNormalY));
  const wetness = Math.max(0, Math.min(1, Math.max(weatherBoost, wetnessOverride) * exposureUp));
  // Porous surfaces darken when wet; roughness drops sharply for specular puddles
  const darken = 1 - wetness * 0.34;
  return {
    wetAlbedo: [
      Number((baseAlbedo[0] * darken).toFixed(4)),
      Number((baseAlbedo[1] * darken).toFixed(4)),
      Number((baseAlbedo[2] * darken).toFixed(4)),
    ],
    wetRoughness: Number(Math.max(0.05, baseRoughness * (1 - wetness * 0.78)).toFixed(3)),
    wetnessFactor: Number(wetness.toFixed(3)),
    puddleRippleStrength: Number((wetness * (env.weather === 'Storm' ? 1.0 : 0.6)).toFixed(3)),
  };
}

// ============================================================================
// 21. Virtual Shadow Maps (VSM) & Page Caching
// ============================================================================

export interface VsmPageEntry {
  key: string;
  tileX: number;
  tileY: number;
  dirty: boolean;
  lastUsedFrame: number;
}

export class VirtualShadowMapPageCache {
  private pages = new Map<string, VsmPageEntry>();
  private readonly gridCount: number;
  private readonly maxCachedPages: number;
  private hits = 0;
  private misses = 0;

  constructor(gridCount = 16, maxCachedPages = 256) {
    this.gridCount = Math.max(4, gridCount);
    this.maxCachedPages = Math.max(16, maxCachedPages);
  }

  requestPagesForBounds(boundsMin: Vec2, boundsMax: Vec2, worldSpan: number, frameIdx: number): {
    touchedKeys: string[];
    reRenderedPages: number;
    cachedHits: number;
  } {
    const half = Math.max(1, worldSpan * 0.5);
    const toTile = (v: number) =>
      Math.max(0, Math.min(this.gridCount - 1, Math.floor(((v + half) / (half * 2)) * this.gridCount)));
    const minTx = toTile(boundsMin[0]);
    const maxTx = toTile(boundsMax[0]);
    const minTy = toTile(boundsMin[1]);
    const maxTy = toTile(boundsMax[1]);

    const touchedKeys: string[] = [];
    let reRenderedPages = 0;
    let cachedHits = 0;

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const key = `${tx}_${ty}`;
        touchedKeys.push(key);
        const existing = this.pages.get(key);
        if (existing && !existing.dirty) {
          existing.lastUsedFrame = frameIdx;
          cachedHits += 1;
          this.hits += 1;
        } else {
          this.pages.set(key, { key, tileX: tx, tileY: ty, dirty: false, lastUsedFrame: frameIdx });
          reRenderedPages += 1;
          this.misses += 1;
        }
      }
    }

    if (this.pages.size > this.maxCachedPages) {
      const sorted = [...this.pages.values()].sort((a, b) => a.lastUsedFrame - b.lastUsedFrame);
      const excess = this.pages.size - this.maxCachedPages;
      for (let i = 0; i < excess; i++) {
        this.pages.delete(sorted[i].key);
      }
    }

    return { touchedKeys, reRenderedPages, cachedHits };
  }

  invalidateDynamicBounds(boundsMin: Vec2, boundsMax: Vec2, worldSpan: number): number {
    const half = Math.max(1, worldSpan * 0.5);
    const toTile = (v: number) =>
      Math.max(0, Math.min(this.gridCount - 1, Math.floor(((v + half) / (half * 2)) * this.gridCount)));
    const minTx = toTile(boundsMin[0]);
    const maxTx = toTile(boundsMax[0]);
    const minTy = toTile(boundsMin[1]);
    const maxTy = toTile(boundsMax[1]);
    let invalidated = 0;
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const page = this.pages.get(`${tx}_${ty}`);
        if (page && !page.dirty) {
          page.dirty = true;
          invalidated += 1;
        }
      }
    }
    return invalidated;
  }

  getStats() {
    const total = this.hits + this.misses;
    return {
      cachedPageCount: this.pages.size,
      hits: this.hits,
      misses: this.misses,
      cacheHitRatePct: total > 0 ? Number(((this.hits / total) * 100).toFixed(1)) : 100,
    };
  }
}

// ============================================================================
// 22. Per-Object Motion Blur & Anamorphic Lens Effects
// ============================================================================

export function evaluatePerObjectMotionBlur(
  prevScreenPos: Vec2,
  currScreenPos: Vec2,
  shutterScale = 0.5,
  maxBlurRadiusPx = 24,
  viewportSize: Vec2 = [1280, 720],
): { velocityPx: Vec2; blurLengthPx: number; sampleCount: number } {
  const vx = (currScreenPos[0] - prevScreenPos[0]) * viewportSize[0] * shutterScale;
  const vy = (currScreenPos[1] - prevScreenPos[1]) * viewportSize[1] * shutterScale;
  const rawLen = Math.hypot(vx, vy);
  const clampedLen = Math.min(maxBlurRadiusPx, rawLen);
  const scale = rawLen > 1e-4 ? clampedLen / rawLen : 0;
  const sampleCount = clampedLen < 1.5 ? 1 : clampedLen < 8 ? 4 : 8;
  return {
    velocityPx: [Number((vx * scale).toFixed(2)), Number((vy * scale).toFixed(2))],
    blurLengthPx: Number(clampedLen.toFixed(2)),
    sampleCount,
  };
}

export function computeAnamorphicLensFlare(
  brightSampleRgb: Vec3,
  threshold = 1.0,
  flareIntensity = 0.65,
  tint: Vec3 = [0.42, 0.72, 1.0],
): { streakRgb: Vec3; streakWidthRatio: number } {
  const lum = 0.2126 * brightSampleRgb[0] + 0.7152 * brightSampleRgb[1] + 0.0722 * brightSampleRgb[2];
  const excess = Math.max(0, lum - threshold);
  const gain = excess * flareIntensity;
  return {
    streakRgb: [
      Number((gain * tint[0]).toFixed(4)),
      Number((gain * tint[1]).toFixed(4)),
      Number((gain * tint[2]).toFixed(4)),
    ],
    streakWidthRatio: Number(Math.min(0.45, excess * 0.14).toFixed(3)),
  };
}
