import * as THREE from 'three';
import type { EntityData, Vec2, Vec3 } from '../../engine/core/types';

// ============================================================================
// 01. Virtual Texture Streaming (UDIM / Sparse Tile Atlas Cache)
// ============================================================================

export interface VirtualTileKey {
  assetId: string;
  mip: number;
  tileX: number;
  tileY: number;
}

export interface VirtualTileEntry {
  key: string;
  assetId: string;
  mip: number;
  tileX: number;
  tileY: number;
  lastUsedFrame: number;
  byteSize: number;
  texelSeed: number;
}

export class VirtualTextureTileCache {
  private readonly tiles = new Map<string, VirtualTileEntry>();
  private readonly maxBudgetBytes: number;
  private currentBytes = 0;
  private frameCounter = 0;
  private cacheHits = 0;
  private cacheMisses = 0;

  constructor(maxBudgetMb = 64) {
    this.maxBudgetBytes = Math.max(4, maxBudgetMb) * 1024 * 1024;
  }

  static encodeKey(k: VirtualTileKey): string {
    return `${k.assetId}:m${k.mip}:${k.tileX},${k.tileY}`;
  }

  beginFrame(): void {
    this.frameCounter += 1;
  }

  computeRequiredMip(
    worldDistance: number,
    objectScale: number,
    screenHeightPx = 1080,
    fovDeg = 60,
    tileGridSize = 8,
  ): number {
    const halfFovRad = (fovDeg * Math.PI) / 360;
    const projectedPixels =
      (Math.max(0.1, objectScale) / Math.max(0.25, worldDistance * Math.tan(halfFovRad) * 2)) *
      screenHeightPx;
    const texelsNeeded = projectedPixels * 1.25;
    const baseTexels = tileGridSize * 256;
    const ratio = Math.max(1, baseTexels / Math.max(32, texelsNeeded));
    return Math.max(0, Math.min(5, Math.floor(Math.log2(ratio))));
  }

  requestTile(req: VirtualTileKey, tileByteSize = 65536): VirtualTileEntry {
    const key = VirtualTextureTileCache.encodeKey(req);
    const existing = this.tiles.get(key);
    if (existing) {
      existing.lastUsedFrame = this.frameCounter;
      this.cacheHits += 1;
      return existing;
    }

    this.cacheMisses += 1;
    while (this.currentBytes + tileByteSize > this.maxBudgetBytes && this.tiles.size > 0) {
      let oldestKey: string | null = null;
      let oldestFrame = Infinity;
      for (const [k, v] of this.tiles.entries()) {
        if (v.lastUsedFrame < oldestFrame) {
          oldestFrame = v.lastUsedFrame;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const evicted = this.tiles.get(oldestKey)!;
      this.tiles.delete(oldestKey);
      this.currentBytes -= evicted.byteSize;
    }

    const entry: VirtualTileEntry = {
      key,
      assetId: req.assetId,
      mip: req.mip,
      tileX: req.tileX,
      tileY: req.tileY,
      lastUsedFrame: this.frameCounter,
      byteSize: tileByteSize,
      texelSeed: ((req.tileX * 73856093) ^ (req.tileY * 19349663) ^ (req.mip * 83492791)) >>> 0,
    };
    this.tiles.set(key, entry);
    this.currentBytes += tileByteSize;
    return entry;
  }

  getStats(): {
    residentTiles: number;
    usedMb: number;
    budgetMb: number;
    hitRatePct: number;
  } {
    const total = this.cacheHits + this.cacheMisses;
    return {
      residentTiles: this.tiles.size,
      usedMb: Number((this.currentBytes / (1024 * 1024)).toFixed(2)),
      budgetMb: Number((this.maxBudgetBytes / (1024 * 1024)).toFixed(2)),
      hitRatePct: total > 0 ? Number(((this.cacheHits / total) * 100).toFixed(1)) : 100,
    };
  }
}

// ============================================================================
// 02. Signed Distance Field (SDF) Global Illumination & Mesh Distance Fields
// ============================================================================

export interface EntitySdfProxy {
  entityId: string;
  center: Vec3;
  halfExtents: Vec3;
  albedo: Vec3;
  emissive: Vec3;
}

export interface SdfSceneGrid {
  proxies: EntitySdfProxy[];
  boundsMin: Vec3;
  boundsMax: Vec3;
}

export function buildSdfSceneGrid(entities: EntityData[]): SdfSceneGrid {
  const proxies: EntitySdfProxy[] = [];
  const boundsMin: Vec3 = [Infinity, Infinity, Infinity];
  const boundsMax: Vec3 = [-Infinity, -Infinity, -Infinity];

  for (const ent of entities) {
    if (!ent.active || !ent.meshRenderer?.enabled) continue;
    const [px, py, pz] = ent.transform.position;
    const [sx, sy, sz] = ent.transform.scale;
    const hx = Math.max(0.25, Math.abs(sx) * 0.5);
    const hy = Math.max(0.25, Math.abs(sy) * 0.5);
    const hz = Math.max(0.25, Math.abs(sz) * 0.5);
    boundsMin[0] = Math.min(boundsMin[0], px - hx);
    boundsMin[1] = Math.min(boundsMin[1], py - hy);
    boundsMin[2] = Math.min(boundsMin[2], pz - hz);
    boundsMax[0] = Math.max(boundsMax[0], px + hx);
    boundsMax[1] = Math.max(boundsMax[1], py + hy);
    boundsMax[2] = Math.max(boundsMax[2], pz + hz);

    const a = ent.meshRenderer.albedoColor;
    const e = ent.meshRenderer.emissiveColor;
    const es = ent.meshRenderer.emissiveStrength ?? 0;
    proxies.push({
      entityId: ent.id,
      center: [px, py, pz],
      halfExtents: [hx, hy, hz],
      albedo: [a[0], a[1], a[2]],
      emissive: [e[0] * es, e[1] * es, e[2] * es],
    });
  }

  if (proxies.length === 0) {
    return { proxies, boundsMin: [-10, -10, -10], boundsMax: [10, 10, 10] };
  }
  return { proxies, boundsMin, boundsMax };
}

export function sampleBoxSignedDistance(point: Vec3, center: Vec3, halfExtents: Vec3): number {
  const qx = Math.abs(point[0] - center[0]) - halfExtents[0];
  const qy = Math.abs(point[1] - center[1]) - halfExtents[1];
  const qz = Math.abs(point[2] - center[2]) - halfExtents[2];
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
  const inDist = Math.min(Math.max(qx, qy, qz), 0);
  return outDist + inDist;
}

export function evaluateSdfGlobalIllumination(
  grid: SdfSceneGrid,
  worldPos: Vec3,
  worldNormal: Vec3,
  sunDir: Vec3,
  maxDistance = 12,
): { bounceIrradiance: Vec3; softShadowFactor: number; ambientOcclusion: number } {
  let bounceR = 0;
  let bounceG = 0;
  let bounceB = 0;
  let occ = 0;

  for (const proxy of grid.proxies) {
    const dx = proxy.center[0] - worldPos[0];
    const dy = proxy.center[1] - worldPos[1];
    const dz = proxy.center[2] - worldPos[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.05 || dist > maxDistance) continue;

    const sdf = Math.max(0.05, sampleBoxSignedDistance(worldPos, proxy.center, proxy.halfExtents));
    const ndl = Math.max(0, (dx * worldNormal[0] + dy * worldNormal[1] + dz * worldNormal[2]) / dist);
    const falloff = 1 / (1 + sdf * sdf * 0.65);

    occ += Math.max(0, 1 - sdf / 2.5) * 0.25;
    bounceR += (proxy.albedo[0] * 0.28 + proxy.emissive[0]) * ndl * falloff;
    bounceG += (proxy.albedo[1] * 0.28 + proxy.emissive[1]) * ndl * falloff;
    bounceB += (proxy.albedo[2] * 0.28 + proxy.emissive[2]) * ndl * falloff;
  }

  // Cone-march soft shadow along sunDir
  let shadow = 1.0;
  const sunLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
  const dir: Vec3 = [sunDir[0] / sunLen, sunDir[1] / sunLen, sunDir[2] / sunLen];
  let t = 0.25;
  for (let step = 0; step < 8 && t < maxDistance; step++) {
    const p: Vec3 = [worldPos[0] + dir[0] * t, worldPos[1] + dir[1] * t, worldPos[2] + dir[2] * t];
    let minD = Infinity;
    for (const proxy of grid.proxies) {
      const d = sampleBoxSignedDistance(p, proxy.center, proxy.halfExtents);
      if (d < minD) minD = d;
    }
    if (minD <= 0.01) {
      shadow = 0;
      break;
    }
    shadow = Math.min(shadow, (8 * minD) / t);
    t += Math.max(0.2, minD);
  }

  return {
    bounceIrradiance: [
      Number(Math.min(2, bounceR).toFixed(4)),
      Number(Math.min(2, bounceG).toFixed(4)),
      Number(Math.min(2, bounceB).toFixed(4)),
    ],
    softShadowFactor: Number(Math.max(0, Math.min(1, shadow)).toFixed(4)),
    ambientOcclusion: Number(Math.max(0.1, 1 - Math.min(0.9, occ)).toFixed(4)),
  };
}

// ============================================================================
// 03. Screen-Space Global Illumination (SSGI) & Multi-Bounce Temporal Cache
// ============================================================================

export interface SsgiSamplePoint {
  color: Vec3;
  depth: number;
  normal: Vec3;
}

export function evaluateSsgiBounceWithTemporalCache(
  centerNormal: Vec3,
  centerDepth: number,
  neighbors: SsgiSamplePoint[],
  prevIrradiance: Vec3,
  temporalBlend = 0.85,
): Vec3 {
  let accR = 0;
  let accG = 0;
  let accB = 0;
  let weightSum = 0;

  for (const n of neighbors) {
    const depthDelta = Math.abs(n.depth - centerDepth);
    if (depthDelta > 1.5) continue;
    const normalDot = Math.max(
      0,
      centerNormal[0] * n.normal[0] + centerNormal[1] * n.normal[1] + centerNormal[2] * n.normal[2],
    );
    const w = (1 - depthDelta / 1.5) * (0.35 + 0.65 * (1 - normalDot));
    accR += n.color[0] * w;
    accG += n.color[1] * w;
    accB += n.color[2] * w;
    weightSum += w;
  }

  const curr: Vec3 =
    weightSum > 1e-5
      ? [accR / weightSum, accG / weightSum, accB / weightSum]
      : [0, 0, 0];

  const alpha = Math.max(0.05, Math.min(0.95, 1 - temporalBlend));
  return [
    Number((prevIrradiance[0] * (1 - alpha) + curr[0] * alpha).toFixed(4)),
    Number((prevIrradiance[1] * (1 - alpha) + curr[1] * alpha).toFixed(4)),
    Number((prevIrradiance[2] * (1 - alpha) + curr[2] * alpha).toFixed(4)),
  ];
}

// ============================================================================
// 04. Hair / Fur Strand Anisotropic Shader (Marschner & Kajiya-Kay)
// ============================================================================

export function evaluateMarschnerHairSpecular(params: {
  tangent: Vec3;
  viewDir: Vec3;
  lightDir: Vec3;
  baseColor: Vec3;
  primaryShift?: number;
  secondaryShift?: number;
  roughness?: number;
}): { primaryLobe: Vec3; secondaryLobe: Vec3; combined: Vec3 } {
  const {
    tangent,
    viewDir,
    lightDir,
    baseColor,
    primaryShift = -0.06,
    secondaryShift = 0.1,
    roughness = 0.28,
  } = params;

  const hX = viewDir[0] + lightDir[0];
  const hY = viewDir[1] + lightDir[1];
  const hZ = viewDir[2] + lightDir[2];
  const hLen = Math.hypot(hX, hY, hZ) || 1;
  const h: Vec3 = [hX / hLen, hY / hLen, hZ / hLen];

  const tDotH = tangent[0] * h[0] + tangent[1] * h[1] + tangent[2] * h[2];
  const shift1 = Math.max(-1, Math.min(1, tDotH + primaryShift));
  const shift2 = Math.max(-1, Math.min(1, tDotH + secondaryShift));

  const sin1 = Math.sqrt(Math.max(0, 1 - shift1 * shift1));
  const sin2 = Math.sqrt(Math.max(0, 1 - shift2 * shift2));

  const exp1 = Math.max(8, 64 * (1 - roughness));
  const exp2 = Math.max(4, 28 * (1 - roughness));
  const spec1 = Math.pow(sin1, exp1) * 0.65;
  const spec2 = Math.pow(sin2, exp2) * 0.45;

  const primaryLobe: Vec3 = [spec1, spec1 * 0.98, spec1 * 0.94];
  const secondaryLobe: Vec3 = [
    baseColor[0] * spec2,
    baseColor[1] * spec2,
    baseColor[2] * spec2,
  ];
  return {
    primaryLobe,
    secondaryLobe,
    combined: [
      Number((primaryLobe[0] + secondaryLobe[0]).toFixed(4)),
      Number((primaryLobe[1] + secondaryLobe[1]).toFixed(4)),
      Number((primaryLobe[2] + secondaryLobe[2]).toFixed(4)),
    ],
  };
}

export function applyHairFurMaterialUpgrade(
  material: THREE.MeshPhysicalMaterial,
  rootColorHex = '#2c1e16',
  tipColorHex = '#8d6245',
): void {
  material.sheen = 0.85;
  material.sheenRoughness = 0.32;
  material.sheenColor = new THREE.Color(tipColorHex);
  material.anisotropy = 0.9;
  material.roughness = 0.34;
  material.metalness = 0.05;
  material.color = new THREE.Color(rootColorHex);
  material.needsUpdate = true;
}

// ============================================================================
// 05. Iridescence, Thin-Film Interference & Clearcoat Micro-Flake PBR
// ============================================================================

export function createMicroFlakeNormalTexture(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967295;
  };
  for (let i = 0; i < size * size; i++) {
    const nx = (nextRand() - 0.5) * 0.35;
    const ny = (nextRand() - 0.5) * 0.35;
    const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));
    const idx = i * 4;
    data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
    data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    data[idx + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function applyIridescenceAndFlakePbr(
  material: THREE.MeshPhysicalMaterial,
  options: {
    iridescence?: number;
    iridescenceIOR?: number;
    thicknessMinNm?: number;
    thicknessMaxNm?: number;
    clearcoat?: number;
    flakeScale?: number;
  } = {},
): void {
  material.iridescence = options.iridescence ?? 0.92;
  material.iridescenceIOR = options.iridescenceIOR ?? 1.38;
  material.iridescenceThicknessMinimum = options.thicknessMinNm ?? 140;
  material.iridescenceThicknessMaximum = options.thicknessMaxNm ?? 580;
  material.clearcoat = options.clearcoat ?? 1.0;
  material.clearcoatRoughness = 0.08;
  if (options.flakeScale && options.flakeScale > 0) {
    const flakeTex = createMicroFlakeNormalTexture(128);
    flakeTex.repeat.set(options.flakeScale, options.flakeScale);
    material.clearcoatNormalMap = flakeTex;
    material.clearcoatNormalScale = new THREE.Vector2(0.45, 0.45);
  }
  material.needsUpdate = true;
}

// ============================================================================
// 06. Caustics Projection & Underwater Light Absorption Volumes
// ============================================================================

export function evaluateWaterCausticsAndAbsorption(params: {
  worldPos: Vec3;
  waterLevelY: number;
  timeSec: number;
  absorptionCoeff?: Vec3;
  causticsStrength?: number;
}): { submergedDepth: number; transmittance: Vec3; causticIntensity: number } {
  const {
    worldPos,
    waterLevelY,
    timeSec,
    absorptionCoeff = [0.42, 0.14, 0.08],
    causticsStrength = 0.85,
  } = params;

  const depth = Math.max(0, waterLevelY - worldPos[1]);
  if (depth <= 0) {
    return { submergedDepth: 0, transmittance: [1, 1, 1], causticIntensity: 0 };
  }

  // Beer-Lambert absorption exp(-sigma * depth)
  const transmittance: Vec3 = [
    Number(Math.exp(-absorptionCoeff[0] * depth).toFixed(4)),
    Number(Math.exp(-absorptionCoeff[1] * depth).toFixed(4)),
    Number(Math.exp(-absorptionCoeff[2] * depth).toFixed(4)),
  ];

  // Dual-wave interfering caustic field
  const u = worldPos[0] * 1.15 + timeSec * 0.65;
  const v = worldPos[2] * 1.15 - timeSec * 0.52;
  const w1 = Math.sin(u * 2.1 + Math.cos(v * 1.7 + timeSec));
  const w2 = Math.cos(v * 2.4 - Math.sin(u * 1.9 - timeSec * 1.2));
  const ridge = Math.pow(Math.max(0, 1 - Math.abs(w1 + w2) * 0.65), 3);
  const depthFade = Math.exp(-depth * 0.12);
  const causticIntensity = Number((ridge * causticsStrength * depthFade).toFixed(4));

  return { submergedDepth: Number(depth.toFixed(3)), transmittance, causticIntensity };
}

export function createCausticsDataTexture(size = 128, timeSec = 0): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 4;
      const v = (y / size) * Math.PI * 4;
      const a = Math.sin(u + Math.cos(v + timeSec)) * Math.cos(v - Math.sin(u - timeSec));
      const c = Math.pow(Math.max(0, 1 - Math.abs(a) * 1.2), 3);
      const val = Math.min(255, Math.round(c * 255));
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(val * 0.72);
      data[idx + 1] = Math.round(val * 0.94);
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// 07. Temporal Super-Resolution (TSR) Velocity Reprojection & Disocclusion
// ============================================================================

export class TsrMotionVectorTracker {
  private prevPositions = new Map<string, Vec3>();

  computeEntityVelocityAndReproject(
    entityId: string,
    currWorldPos: Vec3,
    currColor: Vec3,
    historyColor: Vec3,
    disocclusionDepthDelta = 0,
  ): {
    velocity: Vec3;
    disoccluded: boolean;
    resolvedColor: Vec3;
    historyWeight: number;
  } {
    const prev = this.prevPositions.get(entityId) ?? currWorldPos;
    const velocity: Vec3 = [
      currWorldPos[0] - prev[0],
      currWorldPos[1] - prev[1],
      currWorldPos[2] - prev[2],
    ];
    this.prevPositions.set(entityId, [currWorldPos[0], currWorldPos[1], currWorldPos[2]]);

    const speed = Math.hypot(velocity[0], velocity[1], velocity[2]);
    const disoccluded = disocclusionDepthDelta > 0.4 || speed > 2.2;
    const historyWeight = disoccluded ? 0.12 : Math.max(0.35, 0.9 - speed * 0.25);

    const resolvedColor: Vec3 = [
      Number((currColor[0] * (1 - historyWeight) + historyColor[0] * historyWeight).toFixed(4)),
      Number((currColor[1] * (1 - historyWeight) + historyColor[1] * historyWeight).toFixed(4)),
      Number((currColor[2] * (1 - historyWeight) + historyColor[2] * historyWeight).toFixed(4)),
    ];

    return { velocity, disoccluded, resolvedColor, historyWeight: Number(historyWeight.toFixed(3)) };
  }

  reset(): void {
    this.prevPositions.clear();
  }
}

// ============================================================================
// 08. GPU-Driven Indirect Draw & Compute Frustum/Occlusion Compaction
// ============================================================================

export interface IndirectDrawCommand {
  indexCount: number;
  instanceCount: number;
  firstIndex: number;
  baseVertex: number;
  firstInstance: number;
}

export const WEBGPU_INDIRECT_CULL_WGSL = /* wgsl */ `
struct InstanceData {
  centerRadius: vec4<f32>,
  drawGroupId: u32,
  pad0: u32,
  pad1: u32,
  pad2: u32,
};
struct IndirectArgs {
  indexCount: u32,
  instanceCount: atomic<u32>,
  firstIndex: u32,
  baseVertex: i32,
  firstInstance: u32,
};
@group(0) @binding(0) var<storage, read> instances: array<InstanceData>;
@group(0) @binding(1) var<uniform> frustumPlanes: array<vec4<f32>, 6>;
@group(0) @binding(2) var<storage, read_write> drawCmds: array<IndirectArgs>;
@group(0) @binding(3) var<storage, read_write> visibleIndices: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= arrayLength(&instances)) { return; }
  let inst = instances[idx];
  var visible = true;
  for (var i = 0u; i < 6u; i = i + 1u) {
    let p = frustumPlanes[i];
    if (dot(p.xyz, inst.centerRadius.xyz) + p.w < -inst.centerRadius.w) {
      visible = false;
    }
  }
  if (visible) {
    let slot = atomicAdd(&drawCmds[inst.drawGroupId].instanceCount, 1u);
    visibleIndices[slot] = idx;
  }
}
`;

export function compactIndirectDrawCommands(
  instances: Array<{ id: string; position: Vec3; radius: number; groupId: number; indexCount: number }>,
  cameraPos: Vec3,
  maxRenderDist = 240,
): {
  commands: IndirectDrawCommand[];
  visibleIds: string[];
  culledCount: number;
} {
  const groupCounts = new Map<number, { indexCount: number; count: number }>();
  const visibleIds: string[] = [];
  let culledCount = 0;

  for (const inst of instances) {
    const dist = Math.hypot(
      inst.position[0] - cameraPos[0],
      inst.position[1] - cameraPos[1],
      inst.position[2] - cameraPos[2],
    );
    if (dist - inst.radius > maxRenderDist) {
      culledCount += 1;
      continue;
    }
    visibleIds.push(inst.id);
    const prev = groupCounts.get(inst.groupId) ?? { indexCount: inst.indexCount, count: 0 };
    prev.count += 1;
    groupCounts.set(inst.groupId, prev);
  }

  let runningInstanceOffset = 0;
  const commands: IndirectDrawCommand[] = [];
  for (const [, g] of [...groupCounts.entries()].sort((a, b) => a[0] - b[0])) {
    commands.push({
      indexCount: g.indexCount,
      instanceCount: g.count,
      firstIndex: 0,
      baseVertex: 0,
      firstInstance: runningInstanceOffset,
    });
    runningInstanceOffset += g.count;
  }

  return { commands, visibleIds, culledCount };
}

// ============================================================================
// 09. Spectral Bloom, Chromatic Dispersion & Film Halation
// ============================================================================

export function evaluateSpectralHalationAndDispersion(params: {
  hdrColor: Vec3;
  uv: Vec2;
  halationStrength?: number;
  dispersionStrength?: number;
}): { outputColor: Vec3; halationGlow: Vec3; edgeShiftPx: number } {
  const { hdrColor, uv, halationStrength = 0.35, dispersionStrength = 0.012 } = params;
  const lum = 0.2126 * hdrColor[0] + 0.7152 * hdrColor[1] + 0.0722 * hdrColor[2];
  const excess = Math.max(0, lum - 0.85);
  // Film halation scatters predominantly in deep red-orange channel
  const halationGlow: Vec3 = [
    Number((excess * halationStrength * 1.15).toFixed(4)),
    Number((excess * halationStrength * 0.32).toFixed(4)),
    Number((excess * halationStrength * 0.08).toFixed(4)),
  ];

  const radial = Math.hypot(uv[0] - 0.5, uv[1] - 0.5);
  const edgeShiftPx = Number((radial * dispersionStrength * 1000).toFixed(3));

  const outputColor: Vec3 = [
    Number((hdrColor[0] + halationGlow[0]).toFixed(4)),
    Number((hdrColor[1] + halationGlow[1]).toFixed(4)),
    Number((hdrColor[2] + halationGlow[2] + radial * dispersionStrength * 0.5).toFixed(4)),
  ];

  return { outputColor, halationGlow, edgeShiftPx };
}

// ============================================================================
// 10. Runtime Texture Channel Packer & Mesh Map Baker (Curvature / Cavity / Thickness)
// ============================================================================

export interface BakedMeshGeometryMaps {
  vertexCount: number;
  curvature: Float32Array;
  cavityAo: Float32Array;
  thickness: Float32Array;
  bentNormals: Float32Array;
  previewDataUrl?: string;
}

export function bakeMeshGeometryMaps(
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
  indices?: ArrayLike<number> | null,
): BakedMeshGeometryMaps {
  const vertexCount = Math.floor(positions.length / 3);
  const curvature = new Float32Array(vertexCount);
  const cavityAo = new Float32Array(vertexCount);
  const thickness = new Float32Array(vertexCount);
  const bentNormals = new Float32Array(vertexCount * 3);

  const adjSumX = new Float32Array(vertexCount);
  const adjSumY = new Float32Array(vertexCount);
  const adjSumZ = new Float32Array(vertexCount);
  const adjCount = new Uint16Array(vertexCount);

  const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(vertexCount / 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = indices ? indices[t * 3] : t * 3;
    const i1 = indices ? indices[t * 3 + 1] : t * 3 + 1;
    const i2 = indices ? indices[t * 3 + 2] : t * 3 + 2;
    const pairs: Array<[number, number]> = [
      [i0, i1],
      [i1, i2],
      [i2, i0],
      [i1, i0],
      [i2, i1],
      [i0, i2],
    ];
    for (const [a, b] of pairs) {
      if (a < vertexCount && b < vertexCount) {
        adjSumX[a] += positions[b * 3];
        adjSumY[a] += positions[b * 3 + 1];
        adjSumZ[a] += positions[b * 3 + 2];
        adjCount[a] += 1;
      }
    }
  }

  // Compute centroid for thickness heuristic
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < vertexCount; i++) {
    cx += positions[i * 3];
    cy += positions[i * 3 + 1];
    cz += positions[i * 3 + 2];
  }
  if (vertexCount > 0) {
    cx /= vertexCount;
    cy /= vertexCount;
    cz /= vertexCount;
  }

  for (let i = 0; i < vertexCount; i++) {
    const px = positions[i * 3];
    const py = positions[i * 3 + 1];
    const pz = positions[i * 3 + 2];
    const nx = normals[i * 3] ?? 0;
    const ny = normals[i * 3 + 1] ?? 1;
    const nz = normals[i * 3 + 2] ?? 0;

    if (adjCount[i] > 0) {
      const lx = adjSumX[i] / adjCount[i] - px;
      const ly = adjSumY[i] / adjCount[i] - py;
      const lz = adjSumZ[i] / adjCount[i] - pz;
      const lapDot = -(lx * nx + ly * ny + lz * nz);
      const curv = Math.max(0, Math.min(1, 0.5 + lapDot * 2.5));
      curvature[i] = curv;
      cavityAo[i] = Math.max(0.15, Math.min(1, 1 - Math.max(0, -lapDot) * 3.0));
      const bx = nx - lx * 0.25;
      const by = ny - ly * 0.25;
      const bz = nz - lz * 0.25;
      const blen = Math.hypot(bx, by, bz) || 1;
      bentNormals[i * 3] = bx / blen;
      bentNormals[i * 3 + 1] = by / blen;
      bentNormals[i * 3 + 2] = bz / blen;
    } else {
      curvature[i] = 0.5;
      cavityAo[i] = 1.0;
      bentNormals[i * 3] = nx;
      bentNormals[i * 3 + 1] = ny;
      bentNormals[i * 3 + 2] = nz;
    }

    const distToCenter = Math.hypot(px - cx, py - cy, pz - cz);
    thickness[i] = Math.max(0.05, Math.min(1, distToCenter * 0.85));
  }

  return {
    vertexCount,
    curvature,
    cavityAo,
    thickness,
    bentNormals,
  };
}
