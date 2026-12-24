import { applyHydraulicErosion } from '../systems/packs/advancedSystems';
import { FoliageKind, TerrainFoliageInstance } from '../core/types';

export type TerrainBrushMode =
  | 'Raise'
  | 'Lower'
  | 'Smooth'
  | 'Flatten'
  | 'Noise'
  | 'Erosion'
  | 'PaintSplat'
  | 'PaintHole'
  | 'FillHole'
  | 'ScatterFoliage'
  | 'BiomeScatter'
  | 'SplineRoad'
  | 'EraseFoliage';

export type TerrainSplatLayer = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
// 0=Grass, 1=Rock, 2=Sand, 3=Snow, 4=Mud, 5=Moss, 6=Gravel, 7=Cliff

export const TERRAIN_SPLAT_LAYER_NAMES: readonly string[] = [
  'Grass',
  'Rock',
  'Sand',
  'Snow',
  'Mud',
  'Moss',
  'Gravel',
  'Cliff',
];

export interface TerrainBrushSettings {
  enabled: boolean;
  mode: TerrainBrushMode;
  radius: number; // world-space half radius or normalized radius [0.04..0.45]
  strength: number; // [0.05..2.0]
  flattenHeight: number;
  splatLayer: TerrainSplatLayer;
  foliageKind: FoliageKind;
  foliageDensity: number;
}

export const TERRAIN_SEG_X = 48;
export const TERRAIN_SEG_Z = 32;
export const TERRAIN_GRID_W = TERRAIN_SEG_X + 1; // 49
export const TERRAIN_GRID_D = TERRAIN_SEG_Z + 1; // 33

export function createDefaultTerrainBrushSettings(): TerrainBrushSettings {
  return {
    enabled: false,
    mode: 'Raise',
    radius: 0.16,
    strength: 0.45,
    flattenHeight: 0.8,
    splatLayer: 0,
    foliageKind: 'PineTree',
    foliageDensity: 3,
  };
}

export function sampleProceduralTerrainHeight(nx: number, nz: number): number {
  const distSq = nx * nx + nz * nz;
  if (distSq > 1.25) return -0.35;
  const radialBowl = Math.min(1.0, distSq * 1.45);
  const ridge =
    Math.sin(nx * 4.2 + 0.5) * Math.cos(nz * 2.8) * 0.85 +
    Math.cos((nx - nz) * 3.0) * 0.55;
  const edgeFade = Math.max(0, 1 - distSq * 0.78);
  return Math.max(-0.15, (ridge * 0.75 + 0.95) * radialBowl * edgeFade);
}

export function createInitialTerrainHeightmap(
  segX = TERRAIN_SEG_X,
  segZ = TERRAIN_SEG_Z,
): number[] {
  const w = segX + 1;
  const d = segZ + 1;
  const heights = new Array<number>(w * d);
  for (let iz = 0; iz < d; iz++) {
    const nz = (iz / segZ - 0.5) * 2;
    for (let ix = 0; ix < w; ix++) {
      const nx = (ix / segX - 0.5) * 2;
      heights[iz * w + ix] = Number(sampleProceduralTerrainHeight(nx, nz).toFixed(4));
    }
  }
  return heights;
}

/**
 * Applies one sculpting stroke onto a copy of `heights`.
 * normU, normV are normalized [0, 1] plane UV coordinates.
 */
export function applyTerrainBrush(
  heights: readonly number[],
  segX: number,
  segZ: number,
  normU: number,
  normV: number,
  mode: TerrainBrushMode,
  radiusUv: number,
  strength: number,
  flattenHeight = 0.8,
): number[] {
  const w = segX + 1;
  const d = segZ + 1;
  if (heights.length !== w * d) return [...heights];

  const out = [...heights];
  const r = Math.max(0.03, Math.min(0.6, radiusUv));
  const str = Math.max(0.02, Math.min(3.0, strength));
  const uCenter = Math.max(0, Math.min(1, normU));
  const vCenter = Math.max(0, Math.min(1, normV));

  if (mode === 'Erosion') {
    const eroded = applyHydraulicErosion(
      heights as number[],
      w,
      d,
      Math.max(30, Math.round(str * 90)),
      Math.min(0.32, 0.12 * str + 0.05),
    );
    for (let iz = 0; iz < d; iz++) {
      const dv = iz / segZ - vCenter;
      for (let ix = 0; ix < w; ix++) {
        const du = ix / segX - uCenter;
        const dist = Math.hypot(du, dv);
        if (dist > r) continue;
        const t = 1 - dist / r;
        const falloff = t * t * (3 - 2 * t);
        const idx = iz * w + ix;
        out[idx] = Number((heights[idx] + (eroded[idx] - heights[idx]) * falloff).toFixed(4));
      }
    }
    return out;
  }

  for (let iz = 0; iz < d; iz++) {
    const v = iz / segZ;
    const dv = v - vCenter;
    for (let ix = 0; ix < w; ix++) {
      const u = ix / segX;
      const du = u - uCenter;
      const dist = Math.hypot(du, dv);
      if (dist > r) continue;

      const t = 1 - dist / r;
      const falloff = t * t * (3 - 2 * t); // smoothstep falloff
      const idx = iz * w + ix;
      const cur = heights[idx];

      if (mode === 'Raise') {
        out[idx] = Number((cur + falloff * str * 0.45).toFixed(4));
      } else if (mode === 'Lower') {
        out[idx] = Number((cur - falloff * str * 0.45).toFixed(4));
      } else if (mode === 'Flatten') {
        const blend = Math.min(1, falloff * str * 0.7);
        out[idx] = Number((cur + (flattenHeight - cur) * blend).toFixed(4));
      } else if (mode === 'Smooth') {
        let sum = cur;
        let cnt = 1;
        if (ix > 0) { sum += heights[idx - 1]; cnt++; }
        if (ix < w - 1) { sum += heights[idx + 1]; cnt++; }
        if (iz > 0) { sum += heights[idx - w]; cnt++; }
        if (iz < d - 1) { sum += heights[idx + w]; cnt++; }
        const avg = sum / cnt;
        const blend = Math.min(1, falloff * str * 0.85);
        out[idx] = Number((cur + (avg - cur) * blend).toFixed(4));
      } else if (mode === 'Noise') {
        const hash = Math.sin(ix * 12.9898 + iz * 78.233) * 43758.5453;
        const nVal = ((hash - Math.floor(hash)) * 2 - 1) * 0.35;
        out[idx] = Number((cur + falloff * str * nVal).toFixed(4));
      }
    }
  }
  return out;
}

export function sampleHeightmapBilinear(
  heights: readonly number[],
  segX: number,
  segZ: number,
  normU: number,
  normV: number,
): number {
  const w = segX + 1;
  const d = segZ + 1;
  if (heights.length !== w * d) return 0;

  const u = Math.max(0, Math.min(1, normU)) * segX;
  const v = Math.max(0, Math.min(1, normV)) * segZ;
  const x0 = Math.floor(u);
  const z0 = Math.floor(v);
  const x1 = Math.min(segX, x0 + 1);
  const z1 = Math.min(segZ, z0 + 1);
  const fx = u - x0;
  const fz = v - z0;

  const h00 = heights[z0 * w + x0];
  const h10 = heights[z0 * w + x1];
  const h01 = heights[z1 * w + x0];
  const h11 = heights[z1 * w + x1];

  const top = h00 + (h10 - h00) * fx;
  const bot = h01 + (h11 - h01) * fx;
  return top + (bot - top) * fz;
}

/**
 * Generates initial 4-layer primary splat weights [grass, rock, sand, snow] per terrain vertex
 * based on height and local slope. Length = (segX + 1) * (segZ + 1) * 4.
 */
export function createInitialTerrainSplatmap(
  heights: readonly number[],
  segX = TERRAIN_SEG_X,
  segZ = TERRAIN_SEG_Z,
): number[] {
  const w = segX + 1;
  const d = segZ + 1;
  const out = new Array<number>(w * d * 4);
  for (let iz = 0; iz < d; iz++) {
    for (let ix = 0; ix < w; ix++) {
      const idx = iz * w + ix;
      const h = heights[idx] ?? 0;
      const hL = heights[iz * w + Math.max(0, ix - 1)] ?? h;
      const hR = heights[iz * w + Math.min(segX, ix + 1)] ?? h;
      const hD = heights[Math.max(0, iz - 1) * w + ix] ?? h;
      const hU = heights[Math.min(segZ, iz + 1) * w + ix] ?? h;
      const slope = Math.hypot((hR - hL) * segX * 0.5, (hU - hD) * segZ * 0.5);

      const sand = h < 0.14 ? Math.min(1, Math.max(0, (0.18 - h) / 0.25)) : 0;
      const snow = h > 1.35 ? Math.min(1, (h - 1.35) / 0.55) : 0;
      const rock = Math.min(1, Math.max(0, (slope - 2.2) / 3.2 + (h > 1.05 ? 0.28 : 0)));
      const grass = Math.max(0.05, 1.0 - Math.min(1, sand + rock + snow));

      const sum = grass + rock + sand + snow;
      const base = idx * 4;
      out[base] = Number((grass / sum).toFixed(4));
      out[base + 1] = Number((rock / sum).toFixed(4));
      out[base + 2] = Number((sand / sum).toFixed(4));
      out[base + 3] = Number((snow / sum).toFixed(4));
    }
  }
  return out;
}

/**
 * Generates complementary layers 4..7 [Mud, Moss, Gravel, Cliff] initialized to 0 so existing 4-layer splat maps remain valid.
 */
export function createInitialTerrainExtraSplatmap(
  segX = TERRAIN_SEG_X,
  segZ = TERRAIN_SEG_Z,
): number[] {
  return new Array<number>((segX + 1) * (segZ + 1) * 4).fill(0);
}

/**
 * Paints normalized 8-layer PBR splat weights ([0..3] Grass/Rock/Sand/Snow + [4..7] Mud/Moss/Gravel/Cliff)
 * across both weight buffers while keeping total layer sum = 1.0 per vertex.
 */
export function applyTerrainSplatBrush8(
  weightsPrimary: readonly number[] | undefined,
  weightsExtra: readonly number[] | undefined,
  heights: readonly number[],
  segX: number,
  segZ: number,
  normU: number,
  normV: number,
  layer: TerrainSplatLayer,
  radiusUv: number,
  strength: number,
): { primary: number[]; extra: number[] } {
  const w = segX + 1;
  const d = segZ + 1;
  const vCount = w * d;
  const primary =
    weightsPrimary && weightsPrimary.length === vCount * 4
      ? [...weightsPrimary]
      : createInitialTerrainSplatmap(heights, segX, segZ);
  const extra =
    weightsExtra && weightsExtra.length === vCount * 4
      ? [...weightsExtra]
      : createInitialTerrainExtraSplatmap(segX, segZ);

  const r = Math.max(0.03, Math.min(0.6, radiusUv));
  const str = Math.max(0.05, Math.min(2.5, strength));
  const uCenter = Math.max(0, Math.min(1, normU));
  const vCenter = Math.max(0, Math.min(1, normV));

  for (let iz = 0; iz < d; iz++) {
    const v = iz / segZ;
    const dv = v - vCenter;
    for (let ix = 0; ix < w; ix++) {
      const u = ix / segX;
      const du = u - uCenter;
      const dist = Math.hypot(du, dv);
      if (dist > r) continue;

      const t = 1 - dist / r;
      const falloff = t * t * (3 - 2 * t);
      const blend = Math.min(0.95, falloff * str * 0.45);
      const b = (iz * w + ix) * 4;

      let sum = 0;
      const target = [0, 0, 0, 0, 0, 0, 0, 0];
      target[layer] = 1;
      for (let k = 0; k < 4; k++) {
        primary[b + k] = primary[b + k] + (target[k] - primary[b + k]) * blend;
        extra[b + k] = extra[b + k] + (target[k + 4] - extra[b + k]) * blend;
        sum += primary[b + k] + extra[b + k];
      }
      const norm = sum > 1e-5 ? sum : 1;
      for (let k = 0; k < 4; k++) {
        primary[b + k] = Number((primary[b + k] / norm).toFixed(4));
        extra[b + k] = Number((extra[b + k] / norm).toFixed(4));
      }
    }
  }
  return { primary, extra };
}

/**
 * Legacy 4-layer splat paint entry point (delegates to 8-layer helper).
 */
export function applyTerrainSplatBrush(
  weights: readonly number[] | undefined,
  heights: readonly number[],
  segX: number,
  segZ: number,
  normU: number,
  normV: number,
  layer: TerrainSplatLayer,
  radiusUv: number,
  strength: number,
): number[] {
  return applyTerrainSplatBrush8(
    weights,
    undefined,
    heights,
    segX,
    segZ,
    normU,
    normV,
    layer,
    radiusUv,
    strength,
  ).primary;
}

export function createInitialTerrainHoles(segX = TERRAIN_SEG_X, segZ = TERRAIN_SEG_Z): number[] {
  return new Array<number>(segX * segZ).fill(0);
}

/**
 * Carves or fills cave/tunnel cutout holes in the terrain cell bitmap (`1 = hole, 0 = solid`).
 */
export function applyTerrainHoleBrush(
  holes: readonly number[] | undefined,
  segX: number,
  segZ: number,
  normU: number,
  normV: number,
  mode: 'PaintHole' | 'FillHole',
  radiusUv: number,
): number[] {
  const cellCount = segX * segZ;
  const out = holes && holes.length === cellCount ? [...holes] : new Array<number>(cellCount).fill(0);
  const r = Math.max(0.02, Math.min(0.6, radiusUv));
  const uCenter = Math.max(0, Math.min(1, normU));
  const vCenter = Math.max(0, Math.min(1, normV));
  const targetVal = mode === 'PaintHole' ? 1 : 0;

  for (let cz = 0; cz < segZ; cz++) {
    const v = (cz + 0.5) / segZ;
    const dv = v - vCenter;
    for (let cx = 0; cx < segX; cx++) {
      const u = (cx + 0.5) / segX;
      const du = u - uCenter;
      if (Math.hypot(du, dv) <= r) {
        out[cz * segX + cx] = targetVal;
      }
    }
  }
  return out;
}

export function isTerrainHoleAt(
  holes: readonly number[] | undefined,
  segX: number,
  segZ: number,
  normU: number,
  normV: number,
): boolean {
  if (!holes || holes.length !== segX * segZ) return false;
  if (normU < 0 || normU > 1 || normV < 0 || normV > 1) return false;
  const cx = Math.min(segX - 1, Math.max(0, Math.floor(normU * segX)));
  const cz = Math.min(segZ - 1, Math.max(0, Math.floor(normV * segZ)));
  return holes[cz * segX + cx] > 0.5;
}

/**
 * Scatters or erases foliage instances in local normalized terrain space [-0.5..0.5],
 * storing local X, localY (from heightmap), and local Z so instances move/scale with terrain.
 */
export function applyFoliageBrush(
  existing: readonly TerrainFoliageInstance[] | undefined,
  heights: readonly number[],
  segX: number,
  segZ: number,
  normU: number,
  normV: number,
  radiusUv: number,
  mode: 'ScatterFoliage' | 'EraseFoliage',
  kind: FoliageKind,
  density: number,
): TerrainFoliageInstance[] {
  const list = existing ? [...existing] : [];
  const uCenter = Math.max(0, Math.min(1, normU));
  const vCenter = Math.max(0, Math.min(1, normV));
  const r = Math.max(0.03, Math.min(0.5, radiusUv));

  if (mode === 'EraseFoliage') {
    const lxC = uCenter - 0.5;
    const lzC = vCenter - 0.5;
    return list.filter((inst) => Math.hypot(inst.position[0] - lxC, inst.position[2] - lzC) > r);
  }

  const count = Math.max(1, Math.min(14, Math.round(density)));
  const maxInstances = 600;
  for (let i = 0; i < count && list.length < maxInstances; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.sqrt(Math.random()) * r * 0.92;
    const u = Math.max(0.02, Math.min(0.98, uCenter + Math.cos(angle) * dist));
    const v = Math.max(0.02, Math.min(0.98, vCenter + Math.sin(angle) * dist));
    const lx = u - 0.5;
    const lz = v - 0.5;

    // Prevent heavy overlap inside the same brush footprint
    const minSpacing = kind === 'PineTree' ? 0.038 : kind === 'Boulder' ? 0.03 : 0.015;
    const tooClose = list.some(
      (p) => Math.hypot(p.position[0] - lx, p.position[2] - lz) < minSpacing,
    );
    if (tooClose) continue;

    const ly = sampleHeightmapBilinear(heights, segX, segZ, u, v);
    const scaleBase = kind === 'PineTree' ? 0.85 : kind === 'Boulder' ? 0.75 : 0.7;
    const shade = 0.86 + Math.random() * 0.28;
    list.push({
      id: `fol-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      position: [Number(lx.toFixed(4)), Number(ly.toFixed(4)), Number(lz.toFixed(4))],
      rotationYDeg: Math.round(Math.random() * 360),
      scale: Number((scaleBase + Math.random() * 0.45).toFixed(3)),
      tint:
        kind === 'Boulder'
          ? [Number((0.46 * shade).toFixed(3)), Number((0.47 * shade).toFixed(3)), Number((0.49 * shade).toFixed(3))]
          : [Number((0.26 * shade).toFixed(3)), Number((0.52 * shade).toFixed(3)), Number((0.22 * shade).toFixed(3))],
    });
  }
  return list;
}

/**
 * Biome-aware auto-scatter brush: selects PineTree / Boulder / GrassTuft
 * per candidate sample according to elevation and local terrain slope.
 */
export function applyBiomeScatterBrush(
  existing: readonly TerrainFoliageInstance[] | undefined,
  heights: readonly number[],
  segX: number,
  segZ: number,
  normU: number,
  normV: number,
  radiusUv: number,
  density: number,
): TerrainFoliageInstance[] {
  const list = existing ? [...existing] : [];
  const uCenter = Math.max(0, Math.min(1, normU));
  const vCenter = Math.max(0, Math.min(1, normV));
  const r = Math.max(0.04, Math.min(0.5, radiusUv));
  const count = Math.max(2, Math.min(18, Math.round(density * 1.5)));
  const w = segX + 1;

  for (let i = 0; i < count && list.length < 650; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.sqrt(Math.random()) * r * 0.94;
    const u = Math.max(0.02, Math.min(0.98, uCenter + Math.cos(angle) * dist));
    const v = Math.max(0.02, Math.min(0.98, vCenter + Math.sin(angle) * dist));
    const ly = sampleHeightmapBilinear(heights, segX, segZ, u, v);
    const ix = Math.min(segX - 1, Math.max(1, Math.round(u * segX)));
    const iz = Math.min(segZ - 1, Math.max(1, Math.round(v * segZ)));
    const hL = heights[iz * w + (ix - 1)] ?? ly;
    const hR = heights[iz * w + (ix + 1)] ?? ly;
    const hD = heights[(iz - 1) * w + ix] ?? ly;
    const hU = heights[(iz + 1) * w + ix] ?? ly;
    const slope = Math.hypot((hR - hL) * segX * 0.5, (hU - hD) * segZ * 0.5);

    const kind: FoliageKind =
      slope > 2.2 || ly > 1.25 ? 'Boulder' : ly > 0.35 ? 'PineTree' : 'GrassTuft';
    const minSpacing = kind === 'PineTree' ? 0.034 : kind === 'Boulder' ? 0.028 : 0.015;
    const lx = u - 0.5;
    const lz = v - 0.5;
    if (list.some((p) => Math.hypot(p.position[0] - lx, p.position[2] - lz) < minSpacing)) continue;

    const shade = 0.85 + Math.random() * 0.28;
    const scaleBase = kind === 'PineTree' ? 0.88 : kind === 'Boulder' ? 0.72 : 0.7;
    list.push({
      id: `biome-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      position: [Number(lx.toFixed(4)), Number(ly.toFixed(4)), Number(lz.toFixed(4))],
      rotationYDeg: Math.round(Math.random() * 360),
      scale: Number((scaleBase + Math.random() * 0.4).toFixed(3)),
      tint:
        kind === 'Boulder'
          ? [Number((0.46 * shade).toFixed(3)), Number((0.47 * shade).toFixed(3)), Number((0.49 * shade).toFixed(3))]
          : [Number((0.24 * shade).toFixed(3)), Number((0.52 * shade).toFixed(3)), Number((0.21 * shade).toFixed(3))],
    });
  }
  return list;
}

/**
 * Stamps a graded road/path segment between uvA and uvB, leveling terrain height
 * smoothly across the corridor while painting Gravel splat weight onto extra splat layer 6.
 */
export function applySplineRoadStamp(
  heights: readonly number[],
  weightsPrimary: readonly number[] | undefined,
  weightsExtra: readonly number[] | undefined,
  segX: number,
  segZ: number,
  uvA: readonly [number, number],
  uvB: readonly [number, number],
  radiusUv: number,
  strength: number,
  roadLayer: TerrainSplatLayer = 6,
): { heights: number[]; primary: number[]; extra: number[] } {
  const w = segX + 1;
  const d = segZ + 1;
  const vCount = w * d;
  const outH = heights.length === vCount ? [...heights] : createInitialTerrainHeightmap(segX, segZ);
  const primary =
    weightsPrimary && weightsPrimary.length === vCount * 4
      ? [...weightsPrimary]
      : createInitialTerrainSplatmap(outH, segX, segZ);
  const extra =
    weightsExtra && weightsExtra.length === vCount * 4
      ? [...weightsExtra]
      : createInitialTerrainExtraSplatmap(segX, segZ);

  const halfWidth = Math.max(0.025, Math.min(0.22, radiusUv * 0.45));
  const str = Math.max(0.1, Math.min(1.0, strength));
  const ax = Math.max(0, Math.min(1, uvA[0]));
  const ay = Math.max(0, Math.min(1, uvA[1]));
  const bx = Math.max(0, Math.min(1, uvB[0]));
  const by = Math.max(0, Math.min(1, uvB[1]));
  const segDx = bx - ax;
  const segDy = by - ay;
  const segLenSq = segDx * segDx + segDy * segDy;
  const hA = sampleHeightmapBilinear(outH, segX, segZ, ax, ay);
  const hB = sampleHeightmapBilinear(outH, segX, segZ, bx, by);

  for (let iz = 0; iz < d; iz++) {
    const v = iz / segZ;
    for (let ix = 0; ix < w; ix++) {
      const u = ix / segX;
      const t =
        segLenSq > 1e-6
          ? Math.max(0, Math.min(1, ((u - ax) * segDx + (v - ay) * segDy) / segLenSq))
          : 0;
      const projX = ax + segDx * t;
      const projY = ay + segDy * t;
      const dist = Math.hypot(u - projX, v - projY);
      if (dist > halfWidth) continue;

      const falloff = Math.pow(1 - dist / halfWidth, 1.5);
      const idx = iz * w + ix;
      const targetH = hA + (hB - hA) * t;
      outH[idx] = Number((outH[idx] + (targetH - outH[idx]) * Math.min(1, falloff * str * 0.85)).toFixed(4));

      const b = idx * 4;
      const paintBlend = Math.min(0.95, falloff * (0.45 + str * 0.45));
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const tgtP = roadLayer === k ? 1 : 0;
        const tgtE = roadLayer === k + 4 ? 1 : 0;
        primary[b + k] = primary[b + k] + (tgtP - primary[b + k]) * paintBlend;
        extra[b + k] = extra[b + k] + (tgtE - extra[b + k]) * paintBlend;
        sum += primary[b + k] + extra[b + k];
      }
      const norm = sum > 1e-5 ? sum : 1;
      for (let k = 0; k < 4; k++) {
        primary[b + k] = Number((primary[b + k] / norm).toFixed(4));
        extra[b + k] = Number((extra[b + k] / norm).toFixed(4));
      }
    }
  }
  return { heights: outH, primary, extra };
}

