import { createDefaultEnvironmentSettings, evaluateEnvironment, resolveLightColor } from './environment';
import { SceneDocument, Vec3 } from '../core/types';

export interface VoxelGiCellDebug {
  position: Vec3;
  color: Vec3;
  energy: number;
}
export type VoxelGiCell = VoxelGiCellDebug;

export interface VoxelGiGrid {
  resolution: number;
  boundsSize: number;
  origin: Vec3; // min corner
  voxelSize: number;
  occupancy: Uint8Array;
  irradianceR: Float32Array;
  irradianceG: Float32Array;
  irradianceB: Float32Array;
  albedoR: Float32Array;
  albedoG: Float32Array;
  albedoB: Float32Array;
  activeVoxels: number;
  averageIrradiance: Vec3;
  bakedAtMs: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function idx3(x: number, y: number, z: number, res: number): number {
  return (y * res + z) * res + x;
}

/**
 * Voxelizes scene geometry + emissive materials + directional/point/spot/probe lighting
 * into a 3D irradiance lattice with multi-bounce neighbor propagation.
 */
export function bakeVoxelGiGrid(
  scene: SceneDocument,
  resolutionOverride?: number,
  boundsSizeOverride?: number,
): VoxelGiGrid {
  const env = scene.environment ?? createDefaultEnvironmentSettings();
  const envState = evaluateEnvironment(env);
  const resolution = Math.max(
    6,
    Math.min(20, Math.round(resolutionOverride ?? env.postProcess.voxelGiResolution ?? 12)),
  );
  const boundsSize = Math.max(
    10,
    Math.min(64, boundsSizeOverride ?? env.postProcess.voxelGiBounds ?? 28),
  );

  const half = boundsSize * 0.5;
  const origin: Vec3 = [-half, -2, -half];
  const voxelSize = boundsSize / resolution;
  const total = resolution * resolution * resolution;

  const occupancy = new Uint8Array(total);
  const albedoR = new Float32Array(total);
  const albedoG = new Float32Array(total);
  const albedoB = new Float32Array(total);
  let irrR = new Float32Array(total);
  let irrG = new Float32Array(total);
  let irrB = new Float32Array(total);

  // 1) Voxelize active MeshRenderer AABBs & emissive surfaces
  for (const entity of scene.entities) {
    if (!entity.active || !entity.meshRenderer || !entity.meshRenderer.enabled) continue;
    const mr = entity.meshRenderer;
    if (mr.meshType === 'WaterPlane') continue;

    const pos = entity.transform.position;
    const scl = entity.transform.scale;
    const isTerrain = mr.meshType === 'Terrain';
    const isPlane = mr.meshType === 'Plane';
    const hx = isTerrain ? 12 : isPlane ? Math.abs(scl[0]) * 0.5 : Math.abs(scl[0]) * 0.55;
    const hy = isTerrain ? 0.6 : isPlane ? 0.15 : Math.abs(scl[1]) * 0.55;
    const hz = isTerrain ? 12 : isPlane ? Math.abs(scl[2]) * 0.5 : Math.abs(scl[2]) * 0.55;

    const minIx = clamp(Math.floor((pos[0] - hx - origin[0]) / voxelSize), 0, resolution - 1);
    const maxIx = clamp(Math.floor((pos[0] + hx - origin[0]) / voxelSize), 0, resolution - 1);
    const minIy = clamp(Math.floor((pos[1] - hy - origin[1]) / voxelSize), 0, resolution - 1);
    const maxIy = clamp(Math.floor((pos[1] + hy - origin[1]) / voxelSize), 0, resolution - 1);
    const minIz = clamp(Math.floor((pos[2] - hz - origin[2]) / voxelSize), 0, resolution - 1);
    const maxIz = clamp(Math.floor((pos[2] + hz - origin[2]) / voxelSize), 0, resolution - 1);

    const ar = mr.albedoColor[0];
    const ag = mr.albedoColor[1];
    const ab = mr.albedoColor[2];
    const emStr = Math.max(0, mr.emissiveStrength ?? 0);
    const er = (mr.emissiveColor?.[0] ?? 0) * emStr * 0.85;
    const eg = (mr.emissiveColor?.[1] ?? 0) * emStr * 0.85;
    const eb = (mr.emissiveColor?.[2] ?? 0) * emStr * 0.85;

    for (let y = minIy; y <= maxIy; y++) {
      for (let z = minIz; z <= maxIz; z++) {
        for (let x = minIx; x <= maxIx; x++) {
          const i = idx3(x, y, z, resolution);
          occupancy[i] = 1;
          albedoR[i] = Math.max(albedoR[i], ar);
          albedoG[i] = Math.max(albedoG[i], ag);
          albedoB[i] = Math.max(albedoB[i], ab);
          irrR[i] += er;
          irrG[i] += eg;
          irrB[i] += eb;
        }
      }
    }
  }

  // 2) Gather active lights & probes
  const pointLights = scene.entities.filter((e) => e.active && e.pointLight?.enabled);
  const spotLights = scene.entities.filter((e) => e.active && e.spotLight?.enabled);
  const probes = scene.entities.filter((e) => e.active && e.lightProbe?.enabled);
  const sunNdotL = clamp(envState.sunDirection[1] * 0.75 + 0.35, 0.08, 1.0);
  const skyR = envState.skyHorizonColor[0] * 0.25 + envState.groundBounceColor[0] * 0.22;
  const skyG = envState.skyHorizonColor[1] * 0.25 + envState.groundBounceColor[1] * 0.22;
  const skyB = envState.skyHorizonColor[2] * 0.25 + envState.groundBounceColor[2] * 0.22;

  // 3) Direct irradiance injection into occupied + empty cells
  for (let y = 0; y < resolution; y++) {
    const wy = origin[1] + (y + 0.5) * voxelSize;
    for (let z = 0; z < resolution; z++) {
      const wz = origin[2] + (z + 0.5) * voxelSize;
      for (let x = 0; x < resolution; x++) {
        const wx = origin[0] + (x + 0.5) * voxelSize;
        const i = idx3(x, y, z, resolution);

        // Sky + sun bounce term
        const reflR = occupancy[i] ? albedoR[i] : 0.42;
        const reflG = occupancy[i] ? albedoG[i] : 0.44;
        const reflB = occupancy[i] ? albedoB[i] : 0.48;

        const sunScale = envState.sunIntensity * sunNdotL * 0.28;
        irrR[i] += (envState.sunColor[0] * sunScale + skyR) * reflR;
        irrG[i] += (envState.sunColor[1] * sunScale + skyG) * reflG;
        irrB[i] += (envState.sunColor[2] * sunScale + skyB) * reflB;

        for (const plEnt of pointLights) {
          const pl = plEnt.pointLight!;
          const dx = wx - plEnt.transform.position[0];
          const dy = wy - plEnt.transform.position[1];
          const dz = wz - plEnt.transform.position[2];
          const dist = Math.hypot(dx, dy, dz);
          if (dist < pl.range) {
            const atten = Math.pow(1 - dist / pl.range, 2) * (pl.intensity / (1 + dist * 0.45));
            const col = resolveLightColor(pl.color, pl.useKelvin, pl.kelvin);
            irrR[i] += col[0] * atten * reflR * 0.65;
            irrG[i] += col[1] * atten * reflG * 0.65;
            irrB[i] += col[2] * atten * reflB * 0.65;
          }
        }

        for (const slEnt of spotLights) {
          const sl = slEnt.spotLight!;
          const dx = wx - slEnt.transform.position[0];
          const dy = wy - slEnt.transform.position[1];
          const dz = wz - slEnt.transform.position[2];
          const dist = Math.hypot(dx, dy, dz);
          if (dist < sl.range) {
            const atten = Math.pow(1 - dist / sl.range, 2) * (sl.intensity / (1 + dist * 0.5)) * 0.5;
            const col = resolveLightColor(sl.color, sl.useKelvin, sl.kelvin);
            irrR[i] += col[0] * atten * reflR;
            irrG[i] += col[1] * atten * reflG;
            irrB[i] += col[2] * atten * reflB;
          }
        }

        for (const prEnt of probes) {
          const pr = prEnt.lightProbe!;
          const dist = Math.hypot(
            wx - prEnt.transform.position[0],
            wy - prEnt.transform.position[1],
            wz - prEnt.transform.position[2],
          );
          if (dist < pr.range) {
            const w = (1 - dist / pr.range) * pr.intensity * 0.3;
            irrR[i] += (pr.skyTint[0] * 0.6 + pr.groundTint[0] * 0.4) * w;
            irrG[i] += (pr.skyTint[1] * 0.6 + pr.groundTint[1] * 0.4) * w;
            irrB[i] += (pr.skyTint[2] * 0.6 + pr.groundTint[2] * 0.4) * w;
          }
        }
      }
    }
  }

  // 4) Two-bounce 3D 6-neighbor irradiance diffusion
  const dirs: ReadonlyArray<[number, number, number]> = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];

  for (let pass = 0; pass < 2; pass++) {
    const nextR = new Float32Array(total);
    const nextG = new Float32Array(total);
    const nextB = new Float32Array(total);

    for (let y = 0; y < resolution; y++) {
      for (let z = 0; z < resolution; z++) {
        for (let x = 0; x < resolution; x++) {
          const i = idx3(x, y, z, resolution);
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let weightSum = 0;

          for (const [ox, oy, oz] of dirs) {
            const nx = x + ox;
            const ny = y + oy;
            const nz = z + oz;
            if (nx < 0 || nx >= resolution || ny < 0 || ny >= resolution || nz < 0 || nz >= resolution) {
              continue;
            }
            const ni = idx3(nx, ny, nz, resolution);
            const bounceWeight = occupancy[ni] ? 1.25 : 0.72;
            sumR += irrR[ni] * bounceWeight;
            sumG += irrG[ni] * bounceWeight;
            sumB += irrB[ni] * bounceWeight;
            weightSum += bounceWeight;
          }

          const avgR = weightSum > 0 ? sumR / weightSum : 0;
          const avgG = weightSum > 0 ? sumG / weightSum : 0;
          const avgB = weightSum > 0 ? sumB / weightSum : 0;

          nextR[i] = Math.min(4.0, irrR[i] * 0.64 + avgR * 0.46);
          nextG[i] = Math.min(4.0, irrG[i] * 0.64 + avgG * 0.46);
          nextB[i] = Math.min(4.0, irrB[i] * 0.64 + avgB * 0.46);
        }
      }
    }

    irrR = nextR;
    irrG = nextG;
    irrB = nextB;
  }

  let activeVoxels = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  for (let i = 0; i < total; i++) {
    if (occupancy[i]) activeVoxels++;
    sumR += irrR[i];
    sumG += irrG[i];
    sumB += irrB[i];
  }

  return {
    resolution,
    boundsSize,
    origin,
    voxelSize,
    occupancy,
    irradianceR: irrR,
    irradianceG: irrG,
    irradianceB: irrB,
    albedoR,
    albedoG,
    albedoB,
    activeVoxels,
    averageIrradiance: [sumR / total, sumG / total, sumB / total],
    bakedAtMs: Date.now(),
  };
}

/**
 * Trilinear interpolation lookup into baked VoxelGiGrid at any world position.
 */
export function sampleVoxelGiAt(grid: VoxelGiGrid, worldPos: Vec3): Vec3 {
  const r = grid.resolution;
  const fx = clamp((worldPos[0] - grid.origin[0]) / grid.voxelSize - 0.5, 0, r - 1.001);
  const fy = clamp((worldPos[1] - grid.origin[1]) / grid.voxelSize - 0.5, 0, r - 1.001);
  const fz = clamp((worldPos[2] - grid.origin[2]) / grid.voxelSize - 0.5, 0, r - 1.001);

  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const z0 = Math.floor(fz);
  const x1 = Math.min(r - 1, x0 + 1);
  const y1 = Math.min(r - 1, y0 + 1);
  const z1 = Math.min(r - 1, z0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const tz = fz - z0;

  const sampleChannel = (arr: Float32Array): number => {
    const c000 = arr[idx3(x0, y0, z0, r)];
    const c100 = arr[idx3(x1, y0, z0, r)];
    const c010 = arr[idx3(x0, y1, z0, r)];
    const c110 = arr[idx3(x1, y1, z0, r)];
    const c001 = arr[idx3(x0, y0, z1, r)];
    const c101 = arr[idx3(x1, y0, z1, r)];
    const c011 = arr[idx3(x0, y1, z1, r)];
    const c111 = arr[idx3(x1, y1, z1, r)];

    const c00 = c000 + (c100 - c000) * tx;
    const c10 = c010 + (c110 - c010) * tx;
    const c01 = c001 + (c101 - c001) * tx;
    const c11 = c011 + (c111 - c011) * tx;

    const c0 = c00 + (c10 - c00) * ty;
    const c1 = c01 + (c11 - c01) * ty;
    return c0 + (c1 - c0) * tz;
  };

  return [
    sampleChannel(grid.irradianceR),
    sampleChannel(grid.irradianceG),
    sampleChannel(grid.irradianceB),
  ];
}

/**
 * Extracts non-zero irradiance voxel descriptors for instanced 3D debug visualization.
 */
export function extractVoxelGiCells(
  grid: VoxelGiGrid,
  minEnergy = 0.06,
  maxCells = 900,
): VoxelGiCellDebug[] {
  const cells: VoxelGiCellDebug[] = [];
  const r = grid.resolution;
  for (let y = 0; y < r; y++) {
    const wy = grid.origin[1] + (y + 0.5) * grid.voxelSize;
    for (let z = 0; z < r; z++) {
      const wz = grid.origin[2] + (z + 0.5) * grid.voxelSize;
      for (let x = 0; x < r; x++) {
        const i = idx3(x, y, z, r);
        const cr = grid.irradianceR[i];
        const cg = grid.irradianceG[i];
        const cb = grid.irradianceB[i];
        const energy = cr * 0.299 + cg * 0.587 + cb * 0.114;
        if (!grid.occupancy[i] && energy < minEnergy * 1.8) continue;
        if (energy < minEnergy) continue;
        cells.push({
          position: [grid.origin[0] + (x + 0.5) * grid.voxelSize, wy, wz],
          color: [Math.min(1, cr), Math.min(1, cg), Math.min(1, cb)],
          energy,
        });
      }
    }
  }
  if (cells.length <= maxCells) return cells;
  cells.sort((a, b) => b.energy - a.energy);
  return cells.slice(0, maxCells);
}
