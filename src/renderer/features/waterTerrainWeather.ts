import * as THREE from 'three';
import { sampleTerrainLocalHeight, ClothSimMesh, ParticlePoolState } from '../../engine/physics/physicsWorld';
import { TERRAIN_SEG_X, TERRAIN_SEG_Z } from '../../engine/world/terrainBrush';
import {
  EnvironmentSettings,
  EnvironmentState,
  NavMeshBakeData,
  TerrainFoliageInstance,
  WeatherType,
} from '../../engine/core/types';

import type { MaterialPatternKind } from '../../engine/graphics/materialPresets';

export interface PatternTextureMaps {
  albedoDetailMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export interface ProceduralTextureBundle {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
  rainStreakTex: THREE.CanvasTexture;
  snowFlakeTex: THREE.CanvasTexture;
  getPatternTextures: (pattern?: MaterialPatternKind | null) => PatternTextureMaps;
  dispose: () => void;
}

function buildPatternCanvasMaps(pattern: MaterialPatternKind): PatternTextureMaps {
  const size = 128;
  const albCanvas = document.createElement('canvas');
  albCanvas.width = size;
  albCanvas.height = size;
  const aCtx = albCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const gx = (x / size) * Math.PI * 2;
      const gy = (y / size) * Math.PI * 2;

      let albMul = 242;
      let rVal = 205;
      let bVal = 140;

      if (pattern === 'brushed') {
        const streak =
          Math.sin(gy * 18.0 + Math.sin(gx * 2.0) * 0.4) * 18 +
          Math.cos(gy * 37.0) * 10 +
          Math.sin(gx * 3.0) * 4;
        albMul = 236 + streak * 0.45;
        rVal = 195 + streak * 0.9;
        bVal = 135 + streak * 1.1;
      } else if (pattern === 'marble') {
        const warp = Math.sin(gx * 2.0 + Math.cos(gy * 2.0)) * 1.4;
        const vein = Math.pow(Math.abs(Math.sin(gx * 1.5 + gy * 1.5 + warp)), 0.25);
        const subtle = Math.sin(gx * 6.0 - gy * 5.0) * 8;
        albMul = 212 + vein * 38 + subtle * 0.3;
        rVal = 220 - vein * 28;
        bVal = 138 + vein * 22;
      } else if (pattern === 'wood') {
        const ring = Math.sin((gx * 3.0 + Math.sin(gy * 2.0) * 0.85) * 4.5);
        const pore = Math.sin(gy * 28.0 + gx * 3.0) * 7;
        albMul = 224 + ring * 22 + pore * 0.4;
        rVal = 215 - ring * 22;
        bVal = 136 + ring * 24 + pore;
      } else if (pattern === 'carbon') {
        const cellX = ((x >> 3) + (y >> 3)) & 1;
        const micro = Math.sin(gx * 16.0) * Math.cos(gy * 16.0) * 12;
        const shade = cellX ? 236 : 204;
        albMul = shade + micro * 0.4;
        rVal = cellX ? 185 : 225;
        bVal = cellX ? 165 : 112;
      } else if (pattern === 'concrete') {
        const mottling =
          Math.sin(gx * 2.0 + gy * 1.0) * 16 +
          Math.cos(gx * 5.0 - gy * 4.0) * 13 +
          Math.sin(gx * 13.0 + gy * 11.0) * 9;
        const pit = ((x * 73 + y * 139) % 97) < 2 ? -24 : 0;
        albMul = 228 + mottling * 0.65 + pit * 0.5;
        rVal = 225 + mottling * 0.55;
        bVal = 138 + mottling * 1.2 + pit;
      } else if (pattern === 'terrazzo') {
        const chipHash = (Math.floor(x / 10) * 31 + Math.floor(y / 10) * 57) % 19;
        const inChip = (x % 10 >= 2 && x % 10 <= 7 && y % 10 >= 2 && y % 10 <= 7) && chipHash < 7;
        const speck = Math.sin(gx * 9.0 + gy * 7.0) * 8;
        albMul = inChip ? (chipHash % 2 === 0 ? 198 : 246) : 234 + speck * 0.35;
        rVal = inChip ? 178 : 222;
        bVal = inChip ? 156 : 134 + speck;
      } else {
        const seamX = Math.abs((x % 32) - 16) < 1 ? -14 : 0;
        const seamY = Math.abs((y % 32) - 16) < 1 ? -14 : 0;
        const grain =
          Math.sin(gx * 3.0 + Math.cos(gy * 2.0)) * 16 +
          Math.cos(gx * 7.0 - gy * 5.0) * 10 +
          Math.sin((gx + gy) * 11.0) * 6;
        albMul = 242 + grain * 0.28;
        rVal = 205 + grain * 0.75;
        bVal = 142 + grain + seamX + seamY;
      }

      const aClamp = Math.max(150, Math.min(255, Math.round(albMul)));
      const rClamp = Math.max(115, Math.min(255, Math.round(rVal)));
      const bClamp = Math.max(40, Math.min(255, Math.round(bVal)));

      aImg.data[idx] = aClamp;
      aImg.data[idx + 1] = aClamp;
      aImg.data[idx + 2] = aClamp;
      aImg.data[idx + 3] = 255;

      rImg.data[idx] = rClamp;
      rImg.data[idx + 1] = rClamp;
      rImg.data[idx + 2] = rClamp;
      rImg.data[idx + 3] = 255;

      bImg.data[idx] = bClamp;
      bImg.data[idx + 1] = bClamp;
      bImg.data[idx + 2] = bClamp;
      bImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const albedoDetailMap = new THREE.CanvasTexture(albCanvas);
  albedoDetailMap.wrapS = THREE.RepeatWrapping;
  albedoDetailMap.wrapT = THREE.RepeatWrapping;
  albedoDetailMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.colorSpace = THREE.NoColorSpace;

  return { albedoDetailMap, roughnessMap, bumpMap };
}

export function createProceduralSurfaceTextures(): ProceduralTextureBundle {
  const defaultMaps = buildPatternCanvasMaps('grain');
  defaultMaps.roughnessMap.repeat.set(3, 3);
  defaultMaps.bumpMap.repeat.set(3, 3);
  const patternCache = new Map<MaterialPatternKind, PatternTextureMaps>([['grain', defaultMaps]]);

  const getPatternTextures = (pattern?: MaterialPatternKind | null): PatternTextureMaps => {
    const key: MaterialPatternKind = pattern ?? 'grain';
    const existing = patternCache.get(key);
    if (existing) return existing;
    const created = buildPatternCanvasMaps(key);
    patternCache.set(key, created);
    return created;
  };

  // Soft radial contact shadow decal texture
  const shSize = 64;
  const shCanvas = document.createElement('canvas');
  shCanvas.width = shSize;
  shCanvas.height = shSize;
  const sCtx = shCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(4, 6, 10, 0.72)');
  grad.addColorStop(0.5, 'rgba(4, 6, 10, 0.34)');
  grad.addColorStop(1, 'rgba(4, 6, 10, 0.0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, shSize, shSize);
  const contactShadowTex = new THREE.CanvasTexture(shCanvas);

  // Soft vertical rain streak sprite (16x64)
  const rainCanvas = document.createElement('canvas');
  rainCanvas.width = 16;
  rainCanvas.height = 64;
  const rnCtx = rainCanvas.getContext('2d')!;
  const rnGrad = rnCtx.createLinearGradient(8, 0, 8, 64);
  rnGrad.addColorStop(0.0, 'rgba(200, 228, 255, 0.0)');
  rnGrad.addColorStop(0.35, 'rgba(215, 238, 255, 0.65)');
  rnGrad.addColorStop(0.8, 'rgba(235, 246, 255, 0.92)');
  rnGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  rnCtx.fillStyle = rnGrad;
  rnCtx.beginPath();
  rnCtx.ellipse(8, 32, 2.2, 28, 0, 0, Math.PI * 2);
  rnCtx.fill();
  const rainStreakTex = new THREE.CanvasTexture(rainCanvas);

  // Soft radial snowflake bokeh sprite (32x32)
  const snowCanvas = document.createElement('canvas');
  snowCanvas.width = 32;
  snowCanvas.height = 32;
  const snCtx = snowCanvas.getContext('2d')!;
  const snGrad = snCtx.createRadialGradient(16, 16, 1, 16, 16, 14);
  snGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
  snGrad.addColorStop(0.45, 'rgba(232, 242, 255, 0.58)');
  snGrad.addColorStop(1, 'rgba(220, 235, 255, 0.0)');
  snCtx.fillStyle = snGrad;
  snCtx.fillRect(0, 0, 32, 32);
  const snowFlakeTex = new THREE.CanvasTexture(snowCanvas);

  return {
    roughnessMap: defaultMaps.roughnessMap,
    bumpMap: defaultMaps.bumpMap,
    contactShadowTex,
    rainStreakTex,
    snowFlakeTex,
    getPatternTextures,
    dispose: () => {
      for (const maps of patternCache.values()) {
        maps.albedoDetailMap.dispose();
        maps.roughnessMap.dispose();
        maps.bumpMap.dispose();
      }
      patternCache.clear();
      contactShadowTex.dispose();
      rainStreakTex.dispose();
      snowFlakeTex.dispose();
    },
  };
}

export function updateTerrainGeometryHeights(
  geo: THREE.BufferGeometry,
  heightmapData?: readonly number[],
  splatmapWeights?: readonly number[],
  splatmapWeightsExtra?: readonly number[],
  terrainHoles?: readonly number[],
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  let colAttr = geo.attributes.color as THREE.BufferAttribute | undefined;
  if (!colAttr || colAttr.count !== pos.count) {
    colAttr = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
    geo.setAttribute('color', colAttr);
  }
  const hasHm =
    Array.isArray(heightmapData) &&
    heightmapData.length === (TERRAIN_SEG_X + 1) * (TERRAIN_SEG_Z + 1);
  const hasSplat =
    Array.isArray(splatmapWeights) && splatmapWeights.length === pos.count * 4;
  const hasSplatExtra =
    Array.isArray(splatmapWeightsExtra) && splatmapWeightsExtra.length === pos.count * 4;

  // 8-layer PBR splat tint palette:
  // 0=Grass, 1=Rock, 2=Sand, 3=Snow, 4=Mud, 5=Moss, 6=Gravel, 7=Cliff
  const palette: readonly [number, number, number][] = [
    [0.22, 0.48, 0.21], // Grass
    [0.38, 0.4, 0.43],  // Rock
    [0.76, 0.68, 0.49], // Sand
    [0.92, 0.95, 0.99], // Snow
    [0.32, 0.23, 0.16], // Mud
    [0.18, 0.41, 0.24], // Moss
    [0.51, 0.5, 0.47],  // Gravel
    [0.29, 0.31, 0.35], // Cliff
  ];

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i); // [-0.5, 0.5]
    const lz = pos.getZ(i); // [-0.5, 0.5]
    const localY = hasHm
      ? heightmapData![i]
      : sampleTerrainLocalHeight(lx * 2.0, lz * 2.0);
    pos.setY(i, localY);

    let r = 0.62;
    let g = 0.56;
    let b = 0.42;

    if (hasSplat) {
      const s = i * 4;
      const w0 = splatmapWeights![s];
      const w1 = splatmapWeights![s + 1];
      const w2 = splatmapWeights![s + 2];
      const w3 = splatmapWeights![s + 3];
      const w4 = hasSplatExtra ? splatmapWeightsExtra![s] : 0;
      const w5 = hasSplatExtra ? splatmapWeightsExtra![s + 1] : 0;
      const w6 = hasSplatExtra ? splatmapWeightsExtra![s + 2] : 0;
      const w7 = hasSplatExtra ? splatmapWeightsExtra![s + 3] : 0;
      const weights = [w0, w1, w2, w3, w4, w5, w6, w7];
      r = 0;
      g = 0;
      b = 0;
      let wSum = 0;
      for (let k = 0; k < 8; k++) {
        const wk = Math.max(0, weights[k]);
        r += palette[k][0] * wk;
        g += palette[k][1] * wk;
        b += palette[k][2] * wk;
        wSum += wk;
      }
      if (wSum > 1e-4) {
        r /= wSum;
        g /= wSum;
        b /= wSum;
      } else {
        r = palette[0][0];
        g = palette[0][1];
        b = palette[0][2];
      }
    } else if (localY < 0.05) {
      r = palette[2][0] * 0.85;
      g = palette[2][1] * 0.85;
      b = palette[2][2] * 0.85;
    } else if (localY < 1.0) {
      const t = Math.min(1, localY / 1.0);
      r = palette[0][0] + t * 0.08;
      g = palette[0][1] + t * 0.04;
      b = palette[0][2];
    } else {
      const t = Math.min(1, (localY - 1.0) / 1.3);
      r = palette[1][0] + t * 0.25;
      g = palette[1][1] + t * 0.26;
      b = palette[1][2] + t * 0.28;
    }

    // Subtle procedural slope rock/cliff detail blend + micro-elevation variation
    if (hasHm) {
      const wVerts = TERRAIN_SEG_X + 1;
      const gx = i % wVerts;
      const gz = Math.floor(i / wVerts);
      const hL = gx > 0 ? heightmapData![i - 1] : localY;
      const hR = gx < TERRAIN_SEG_X ? heightmapData![i + 1] : localY;
      const hD = gz > 0 ? heightmapData![i - wVerts] : localY;
      const hU = gz < TERRAIN_SEG_Z ? heightmapData![i + wVerts] : localY;
      const slope = Math.min(1, Math.hypot(hR - hL, hU - hD) * 4.2);
      if (slope > 0.18) {
        const rockMix = Math.min(0.65, (slope - 0.18) * 0.85);
        r = r * (1 - rockMix) + palette[7][0] * rockMix;
        g = g * (1 - rockMix) + palette[7][1] * rockMix;
        b = b * (1 - rockMix) + palette[7][2] * rockMix;
      }
    }
    colAttr.setXYZ(i, r, g, b);
  }

  // Rebuild index buffer filtering out cave hole cells so visual geometry, raycasting, and shadows
  // pass cleanly through painted terrain holes while preserving vertex indices.
  const hasHoles =
    Array.isArray(terrainHoles) && terrainHoles.length === TERRAIN_SEG_X * TERRAIN_SEG_Z;
  const wVerts = TERRAIN_SEG_X + 1;
  const indices: number[] = [];
  for (let iz = 0; iz < TERRAIN_SEG_Z; iz++) {
    for (let ix = 0; ix < TERRAIN_SEG_X; ix++) {
      if (hasHoles && terrainHoles![iz * TERRAIN_SEG_X + ix] > 0.5) {
        continue;
      }
      const a = iz * wVerts + ix;
      const b = a + 1;
      const c = a + wVerts;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  geo.setIndex(indices);

  pos.needsUpdate = true;
  colAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

export function buildTerrainGeometry(
  heightmapData?: readonly number[],
  splatmapWeights?: readonly number[],
  splatmapWeightsExtra?: readonly number[],
  terrainHoles?: readonly number[],
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1, 1, TERRAIN_SEG_X, TERRAIN_SEG_Z);
  geo.rotateX(-Math.PI / 2);
  updateTerrainGeometryHeights(
    geo,
    heightmapData,
    splatmapWeights,
    splatmapWeightsExtra,
    terrainHoles,
  );
  return geo;
}

export const WATER_VERTEX_SHADER = `
uniform float uTime;
uniform float uWaveAmp;
uniform float uWaveFreq;
uniform float uWaveSpeed;
uniform mat4 uPlanarTexMatrix;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vCrest;
varying vec4 vReflCoord;

vec3 evalGerstnerWave(vec2 p, float t, vec2 dir, float k, float spd, float amp, float steep) {
  float phase = dot(dir, p) * k + t * spd;
  float c = cos(phase);
  float s = sin(phase);
  float q = steep * amp;
  return vec3(q * dir.x * c, amp * s, q * dir.y * c);
}

vec3 evalGerstnerSum(vec2 p, float t) {
  float f = max(0.05, uWaveFreq);
  float steep = 0.28;
  vec3 sum = vec3(0.0);
  sum += evalGerstnerWave(p, t, vec2(0.86, 0.51), 0.72 * f, 1.45, uWaveAmp * 0.46, steep);
  sum += evalGerstnerWave(p, t, vec2(-0.44, 0.90), 0.96 * f, 1.15, uWaveAmp * 0.28, steep);
  sum += evalGerstnerWave(p, t, vec2(0.71, 0.70), 1.55 * f, -2.10, uWaveAmp * 0.16, steep);
  sum += evalGerstnerWave(p, t, vec2(-0.92, -0.39), 2.35 * f, 2.65, uWaveAmp * 0.10, steep);
  return sum;
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float t = uTime * uWaveSpeed;
  vec3 disp = evalGerstnerSum(wp.xz, t);
  wp.xyz += disp;

  float eps = 0.12;
  float hL = evalGerstnerSum(wp.xz - vec2(eps, 0.0), t).y;
  float hR = evalGerstnerSum(wp.xz + vec2(eps, 0.0), t).y;
  float hD = evalGerstnerSum(wp.xz - vec2(0.0, eps), t).y;
  float hU = evalGerstnerSum(wp.xz + vec2(0.0, eps), t).y;
  vWaveNormal = normalize(vec3(hL - hR, 2.0 * eps, hD - hU));
  vCrest = clamp((disp.y / max(0.01, uWaveAmp)) * 0.5 + 0.5, 0.0, 1.0);
  vWorldPos = wp.xyz;
  vReflCoord = uPlanarTexMatrix * wp;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WATER_FRAGMENT_SHADER = `
uniform vec3 uShallowColor;
uniform vec3 uDeepColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uWaterClarity;
uniform float uFoamStrength;
uniform float uTime;
uniform sampler2D uPlanarReflMap;
uniform float uHasPlanarRefl;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vCrest;
varying vec4 vReflCoord;

float causticHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float evalCaustics(vec2 uv, float t) {
  vec2 p = uv * 1.15;
  vec2 n = floor(p);
  vec2 f = fract(p);
  float md = 1.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      float h = causticHash(n + g);
      vec2 o = 0.5 + 0.42 * sin(t * 1.4 + 6.2831 * vec2(h, fract(h * 17.3)));
      md = min(md, length(g + o - f));
    }
  }
  return pow(clamp(md * 1.25, 0.0, 1.0), 3.2);
}

void main() {
  // Multi-frequency wind-driven capillary micro-ripple normal perturbation
  float capA = sin(vWorldPos.x * 4.8 + uTime * 2.1) * cos(vWorldPos.z * 5.2 - uTime * 1.7);
  float capB = sin(vWorldPos.x * 11.4 - vWorldPos.z * 9.6 + uTime * 3.4);
  vec3 N = normalize(vWaveNormal + vec3(capA * 0.055 + capB * 0.025, 0.0, capB * 0.048 - capA * 0.025));
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);

  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  fresnel = clamp(0.06 + 0.94 * fresnel, 0.0, 1.0);

  vec3 reflDir = reflect(-V, N);
  vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(pow(max(reflDir.y, 0.0), 0.55), 0.0, 1.0));
  if (uHasPlanarRefl > 0.5 && vReflCoord.w > 0.01) {
    vec2 projUv = (vReflCoord.xy / vReflCoord.w) + N.xz * 0.045;
    if (projUv.x > 0.01 && projUv.x < 0.99 && projUv.y > 0.01 && projUv.y < 0.99) {
      vec3 planarCol = texture2D(uPlanarReflMap, projUv).rgb;
      skyRefl = mix(skyRefl, planarCol, 0.72);
    }
  }

  float distOrigin = length(vWorldPos.xz);
  float depthMix = clamp(smoothstep(5.0, 18.0, distOrigin), 0.0, 1.0);

  // Refracted shallow bed tint + animated underwater Voronoi caustics
  vec2 refractedUv = vWorldPos.xz + N.xz * (0.45 * clamp(uWaterClarity, 0.2, 1.5));
  float caustics = evalCaustics(refractedUv, uTime) * (1.0 - depthMix * 0.78) * clamp(uWaterClarity, 0.2, 1.2);
  vec3 baseWater = mix(uShallowColor, uDeepColor, depthMix);
  baseWater += uSunColor * (caustics * 0.36);

  // Subsurface turquoise scatter toward sun
  float sss = pow(max(dot(V, -L + N * 0.45), 0.0), 3.0) * 0.35;
  baseWater += uShallowColor * uSunColor * sss;

  vec3 col = mix(baseWater, skyRefl, fresnel * 0.85);

  // Balanced GGX-like sun shimmer without blinding specular blowout
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 140.0) * 0.95 + pow(max(dot(N, H), 0.0), 26.0) * 0.14;
  col += uSunColor * spec;

  // Crest + animated directional shoreline & depth foam
  float nearDeckX = step(-6.8, vWorldPos.x) * step(vWorldPos.x, 6.8);
  float nearDeckZ = step(-5.8, vWorldPos.z) * step(vWorldPos.z, 5.8);
  float edgeX = smoothstep(5.0, 6.8, abs(vWorldPos.x)) * nearDeckZ;
  float edgeZ = smoothstep(4.0, 5.8, abs(vWorldPos.z)) * nearDeckX;
  float shoreRipple = sin(vWorldPos.x * 2.4 + vWorldPos.z * 2.1 - uTime * 3.2) * 0.5 + 0.5;
  float secondaryFoam = cos(vWorldPos.x * 6.5 - vWorldPos.z * 5.8 + uTime * 2.4) * 0.5 + 0.5;
  float shoreFoam = max(edgeX, edgeZ) * smoothstep(0.28, 0.92, shoreRipple * 0.72 + secondaryFoam * 0.28);
  float crestFoam = smoothstep(0.72, 0.96, vCrest) * (0.55 + 0.45 * secondaryFoam);
  float totalFoam = clamp((crestFoam * 0.58 + shoreFoam * 0.9) * uFoamStrength, 0.0, 1.0);
  col = mix(col, mix(vec3(0.88, 0.94, 0.98), uSunColor, 0.18), totalFoam);

  // Exponential distance fog + smooth horizon sky blend
  float distCam = length(cameraPosition - vWorldPos);
  float fogAmt = 1.0 - exp(-pow(distCam * uFogDensity, 2.0));
  float horizonFade = smoothstep(42.0, 118.0, distOrigin);
  col = mix(col, uSkyHorizon, horizonFade * 0.72);
  col = mix(col, uFogColor, clamp(fogAmt, 0.0, 1.0));

  float alpha = mix(0.86, 0.99, clamp(fresnel * 0.6 + totalFoam + horizonFade, 0.0, 1.0) * (1.15 - uWaterClarity * 0.35));
  gl_FragColor = vec4(col, clamp(alpha, 0.74, 0.99));
}
`;

export class PlanarWaterReflectionPass {
  public readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly virtualCam = new THREE.PerspectiveCamera();
  private readonly texMatrix = new THREE.Matrix4();
  private readonly biasMatrix = new THREE.Matrix4().set(
    0.5, 0, 0, 0.5,
    0, 0.5, 0, 0.5,
    0, 0, 0.5, 0.5,
    0, 0, 0, 1,
  );
  private readonly worldPos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();

  constructor(width = 512, height = 512) {
    this.renderTarget = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
    });
  }

  public getTextureMatrix(): THREE.Matrix4 {
    return this.texMatrix;
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    mainCamera: THREE.Camera,
    waterLevelY: number,
    waterObjects: readonly THREE.Object3D[],
  ): void {
    if (waterObjects.length === 0) return;

    mainCamera.getWorldPosition(this.worldPos);
    mainCamera.getWorldDirection(this.targetPos);
    this.targetPos.add(this.worldPos);

    this.virtualCam.copy(mainCamera as THREE.PerspectiveCamera);
    this.virtualCam.position.set(
      this.worldPos.x,
      2 * waterLevelY - this.worldPos.y,
      this.worldPos.z,
    );
    this.virtualCam.up.set(0, -1, 0);
    this.virtualCam.lookAt(
      this.targetPos.x,
      2 * waterLevelY - this.targetPos.y,
      this.targetPos.z,
    );
    if ((mainCamera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pCam = mainCamera as THREE.PerspectiveCamera;
      this.virtualCam.fov = pCam.fov;
      this.virtualCam.aspect = pCam.aspect;
      this.virtualCam.near = pCam.near;
      this.virtualCam.far = pCam.far;
    }
    this.virtualCam.updateProjectionMatrix();
    this.virtualCam.updateMatrixWorld();

    this.texMatrix
      .copy(this.biasMatrix)
      .multiply(this.virtualCam.projectionMatrix)
      .multiply(this.virtualCam.matrixWorldInverse);

    const prevStates = waterObjects.map((o) => o.visible);
    for (const o of waterObjects) o.visible = false;
    const prevTarget = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.renderTarget);
      renderer.clear();
      renderer.render(scene, this.virtualCam);
    } finally {
      renderer.setRenderTarget(prevTarget);
      waterObjects.forEach((o, i) => {
        o.visible = prevStates[i];
      });
    }
  }

  public dispose(): void {
    this.renderTarget.dispose();
  }
}

export function createWaterShaderMaterial(env: EnvironmentSettings): THREE.ShaderMaterial {
  const identityMat = new THREE.Matrix4();
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWaveAmp: { value: env.water.waveAmplitude },
      uWaveFreq: { value: env.water.waveFrequency },
      uWaveSpeed: { value: env.water.waveSpeed },
      uShallowColor: { value: new THREE.Color(...env.water.shallowColor) },
      uDeepColor: { value: new THREE.Color(...env.water.deepColor) },
      uSkyZenith: { value: new THREE.Color(0.15, 0.38, 0.78) },
      uSkyHorizon: { value: new THREE.Color(0.58, 0.74, 0.9) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.4) },
      uSunColor: { value: new THREE.Color(1, 0.96, 0.9) },
      uFogColor: { value: new THREE.Color(0.58, 0.74, 0.9) },
      uFogDensity: { value: env.fogDensity },
      uWaterClarity: { value: env.water.waterClarity },
      uFoamStrength: { value: env.water.foamStrength },
      uPlanarReflMap: { value: null },
      uHasPlanarRefl: { value: 0.0 },
      uPlanarTexMatrix: { value: identityMat },
    },
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
  });
}

export function syncWaterUniforms(
  mat: THREE.ShaderMaterial,
  env: EnvironmentSettings,
  state: EnvironmentState,
  elapsed: number,
  planarPass?: PlanarWaterReflectionPass | null,
): void {
  mat.uniforms.uTime.value = elapsed;
  mat.uniforms.uWaveAmp.value = env.water.waveAmplitude;
  mat.uniforms.uWaveFreq.value = env.water.waveFrequency;
  mat.uniforms.uWaveSpeed.value = env.water.waveSpeed;
  mat.uniforms.uShallowColor.value.setRGB(...env.water.shallowColor);
  mat.uniforms.uDeepColor.value.setRGB(...env.water.deepColor);
  mat.uniforms.uSkyZenith.value.setRGB(...state.skyZenithColor);
  mat.uniforms.uSkyHorizon.value.setRGB(...state.skyHorizonColor);
  mat.uniforms.uSunDir.value.set(...state.sunDirection);
  mat.uniforms.uSunColor.value.setRGB(...state.sunColor);
  mat.uniforms.uFogColor.value.setRGB(...state.fogColor);
  mat.uniforms.uFogDensity.value = state.fogEnabled ? state.fogDensity : 0;
  mat.uniforms.uWaterClarity.value = env.water.waterClarity;
  mat.uniforms.uFoamStrength.value = env.water.foamStrength;
  if (planarPass && env.postProcess.ssrEnabled) {
    mat.uniforms.uPlanarReflMap.value = planarPass.renderTarget.texture;
    mat.uniforms.uHasPlanarRefl.value = 1.0;
    (mat.uniforms.uPlanarTexMatrix.value as THREE.Matrix4).copy(planarPass.getTextureMatrix());
  } else {
    mat.uniforms.uHasPlanarRefl.value = 0.0;
  }
}

export function buildHeroExplorerGroup(
  baseMat: THREE.MeshPhysicalMaterial,
  castShadow: boolean,
  receiveShadow: boolean,
  entityId: string,
): THREE.Group {
  const root = new THREE.Group();
  const suitSlate = new THREE.MeshPhysicalMaterial({
    color: 0x3b4658,
    metalness: 0.45,
    roughness: 0.36,
  });
  const bootMat = new THREE.MeshPhysicalMaterial({
    color: 0x262d38,
    metalness: 0.35,
    roughness: 0.5,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.7,
    roughness: 0.14,
    metalness: 0.25,
    clearcoat: 0.9,
  });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.52, 8, 16), baseMat);
  torso.position.y = 0.06;
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.36), suitSlate);
  chestPlate.position.set(0, 0.18, 0.04);
  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.22), suitSlate);
  backpack.position.set(0, 0.14, -0.24);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), baseMat);
  head.position.set(0, 0.64, 0);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.11, 0.16), visorMat);
  visor.position.set(0, 0.66, 0.15);

  const armGeo = new THREE.CapsuleGeometry(0.08, 0.34, 6, 10);
  const leftArm = new THREE.Mesh(armGeo, suitSlate);
  leftArm.position.set(-0.36, 0.1, 0);
  leftArm.name = 'LeftArm';
  const rightArm = new THREE.Mesh(armGeo, suitSlate);
  rightArm.position.set(0.36, 0.1, 0);
  rightArm.name = 'RightArm';

  // Bottom reaches -0.62 - (0.38/2 + 0.095) = -0.905 so feet plant flush on deck at entity y=0.9
  const legGeo = new THREE.CapsuleGeometry(0.095, 0.38, 6, 10);
  const leftLeg = new THREE.Mesh(legGeo, bootMat);
  leftLeg.position.set(-0.14, -0.62, 0);
  leftLeg.name = 'LeftLeg';
  const rightLeg = new THREE.Mesh(legGeo, bootMat);
  rightLeg.position.set(0.14, -0.62, 0);
  rightLeg.name = 'RightLeg';

  for (const part of [torso, chestPlate, backpack, head, visor, leftArm, rightArm, leftLeg, rightLeg]) {
    part.castShadow = castShadow;
    part.receiveShadow = receiveShadow;
    part.userData.entityId = entityId;
    root.add(part);
  }
  return root;
}

export function buildSentinelBeaconGroup(
  baseMat: THREE.MeshPhysicalMaterial,
  castShadow: boolean,
  receiveShadow: boolean,
  entityId: string,
): THREE.Group {
  const root = new THREE.Group();
  const frameMat = new THREE.MeshPhysicalMaterial({
    color: 0x2c3442,
    metalness: 0.78,
    roughness: 0.28,
  });

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.75, 0.18, 8), frameMat);
  plinth.position.y = -0.42;

  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.72, 12), baseMat);
  core.position.y = 0.02;

  const ringLower = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 8, 20), frameMat);
  ringLower.rotation.x = Math.PI / 2;
  ringLower.position.y = -0.18;

  const ringUpper = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 8, 20), frameMat);
  ringUpper.rotation.x = Math.PI / 2;
  ringUpper.position.y = 0.24;

  const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), baseMat);
  crown.position.y = 0.54;

  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.78, 8), frameMat);
    strut.position.set(Math.cos(angle) * 0.44, 0.0, Math.sin(angle) * 0.44);
    strut.castShadow = castShadow;
    strut.receiveShadow = receiveShadow;
    strut.userData.entityId = entityId;
    root.add(strut);
  }

  for (const part of [plinth, core, ringLower, ringUpper, crown]) {
    part.castShadow = castShadow;
    part.receiveShadow = receiveShadow;
    part.userData.entityId = entityId;
    root.add(part);
  }
  return root;
}

export function buildClothBannerAssembly(
  clothMat: THREE.MeshPhysicalMaterial,
  width: number,
  height: number,
  spacing: number,
  poleDropHeight: number,
  castShadow: boolean,
  receiveShadow: boolean,
  entityId: string,
): { group: THREE.Group; clothGeo: THREE.BufferGeometry } {
  const group = new THREE.Group();
  const clothGeo = new THREE.BufferGeometry();
  updateClothBannerGeometry(clothGeo, undefined, width, height, spacing, 0);

  const clothMesh = new THREE.Mesh(clothGeo, clothMat);
  clothMesh.castShadow = castShadow;
  clothMesh.receiveShadow = receiveShadow;
  clothMesh.userData.entityId = entityId;
  group.add(clothMesh);

  const poleMat = new THREE.MeshPhysicalMaterial({
    color: 0x353f4e,
    metalness: 0.72,
    roughness: 0.32,
  });
  const halfSpanX = (width - 1) * spacing * 0.5;
  const mastSpan = Math.max(1.2, poleDropHeight + 0.18);
  const mastX = -halfSpanX - 0.08;

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.055, mastSpan, 10), poleMat);
  mast.position.set(mastX, 0.14 - mastSpan * 0.5, 0);

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.14, 12), poleMat);
  plinth.position.set(mastX, -poleDropHeight + 0.07, 0);

  const crossbarLen = (width - 1) * spacing + 0.22;
  const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, crossbarLen, 8), poleMat);
  crossbar.rotation.z = Math.PI / 2;
  crossbar.position.set(-0.02, 0.03, 0);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 8), poleMat);
  finial.position.set(mastX, 0.18, 0);

  for (const part of [mast, plinth, crossbar, finial]) {
    part.castShadow = castShadow;
    part.receiveShadow = receiveShadow;
    part.userData.entityId = entityId;
    group.add(part);
  }
  return { group, clothGeo };
}

export function updateClothBannerGeometry(
  geo: THREE.BufferGeometry,
  sim: ClothSimMesh | undefined,
  width = 9,
  height = 7,
  spacing = 0.24,
  elapsed = 0,
): void {
  const count = width * height;
  let posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count !== count) {
    const positions = new Float32Array(count * 3);
    const indices: number[] = [];
    for (let y = 0; y < height - 1; y++) {
      for (let x = 0; x < width - 1; x++) {
        const i0 = y * width + x;
        const i1 = i0 + 1;
        const i2 = i0 + width;
        const i3 = i2 + 1;
        indices.push(i0, i2, i1, i1, i2, i3);
      }
    }
    posAttr = new THREE.BufferAttribute(positions, 3);
    geo.setAttribute('position', posAttr);
    geo.setIndex(indices);
  }

  if (sim && sim.particles.length === count) {
    for (let i = 0; i < count; i++) {
      const p = sim.particles[i].position;
      posAttr.setXYZ(i, p[0], p[1], p[2]);
    }
  } else {
    // Edit-mode gentle breeze preview
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const hang = y / Math.max(1, height - 1);
        const wave = Math.sin(elapsed * 2.8 + x * 0.55 + y * 0.4) * 0.14 * hang;
        posAttr.setXYZ(idx, (x - (width - 1) * 0.5) * spacing, -y * spacing, wave);
      }
    }
  }
  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
}

export class WeatherParticleField {
  public readonly points: THREE.Points;
  private readonly count: number;
  private readonly positions: Float32Array;
  private readonly velocities: Float32Array;
  private readonly mat: THREE.PointsMaterial;
  private readonly geo: THREE.BufferGeometry;
  private readonly rainTex?: THREE.CanvasTexture;
  private readonly snowTex?: THREE.CanvasTexture;

  constructor(count = 750, rainTex?: THREE.CanvasTexture, snowTex?: THREE.CanvasTexture) {
    this.count = count;
    this.rainTex = rainTex;
    this.snowTex = snowTex;
    this.positions = new Float32Array(count * 3);
    this.velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.positions[i * 3] = (Math.random() - 0.5) * 34;
      this.positions[i * 3 + 1] = Math.random() * 14;
      this.positions[i * 3 + 2] = (Math.random() - 0.5) * 34;
      this.velocities[i * 3] = 0;
      this.velocities[i * 3 + 1] = -9 - Math.random() * 5;
      this.velocities[i * 3 + 2] = 0;
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.mat = new THREE.PointsMaterial({
      color: 0xd0e4ff,
      map: rainTex ?? null,
      size: 0.34,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  public update(weather: WeatherType, intensity: number, wind: [number, number, number], dt: number): void {
    const active = weather !== 'Clear' && intensity > 0.02;
    this.points.visible = active;
    if (!active) return;

    const isSnow = weather === 'Snow';
    const nextMap = isSnow ? (this.snowTex ?? null) : (this.rainTex ?? null);
    if (this.mat.map !== nextMap) {
      this.mat.map = nextMap;
      this.mat.needsUpdate = true;
    }
    this.mat.color.setHex(isSnow ? 0xf2f7ff : 0xb8d8f8);
    this.mat.size = isSnow ? 0.24 : 0.44;
    this.mat.opacity = Math.min(0.86, 0.3 + intensity * 0.55);

    const fallSpeed = isSnow ? 2.1 : weather === 'Storm' ? 14.5 : 10.5;
    const stepDt = Math.min(0.05, Math.max(0.001, dt));
    const activeCount = Math.max(60, Math.floor(this.count * Math.min(1, intensity * 1.1)));
    this.geo.setDrawRange(0, activeCount);

    for (let i = 0; i < activeCount; i++) {
      const ix = i * 3;
      this.positions[ix] += wind[0] * (isSnow ? 0.35 : 0.55) * stepDt;
      this.positions[ix + 1] -= fallSpeed * (0.8 + (i % 5) * 0.07) * stepDt;
      this.positions[ix + 2] += wind[2] * (isSnow ? 0.35 : 0.55) * stepDt;

      if (this.positions[ix + 1] < -0.5) {
        this.positions[ix] = (Math.random() - 0.5) * 34;
        this.positions[ix + 1] = 12 + Math.random() * 4;
        this.positions[ix + 2] = (Math.random() - 0.5) * 34;
      }
      if (this.positions[ix] > 17) this.positions[ix] -= 34;
      else if (this.positions[ix] < -17) this.positions[ix] += 34;
      if (this.positions[ix + 2] > 17) this.positions[ix + 2] -= 34;
      else if (this.positions[ix + 2] < -17) this.positions[ix + 2] += 34;
    }

    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

export function buildFoliageCluster(): {
  mesh: THREE.InstancedMesh;
  dispose: () => void;
} {
  const count = 48;
  const geo = new THREE.ConeGeometry(0.11, 0.52, 5);
  geo.translate(0, 0.24, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x45733b,
    roughness: 0.85,
    metalness: 0.02,
  });
  const inst = new THREE.InstancedMesh(geo, mat, count);
  inst.castShadow = true;
  inst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const nx = Math.sin(i * 1.73) * 0.72;
    const nz = Math.cos(i * 2.17) * 0.72;
    const wy = sampleTerrainLocalHeight(nx, nz);
    const s = 0.85 + ((i * 37) % 30) / 100;
    dummy.position.set(nx * 0.5, wy - 0.04, nz * 0.5);
    dummy.rotation.set(((i % 7) - 3) * 0.06, i * 1.1, ((i % 5) - 2) * 0.06);
    dummy.scale.set(s, s * (0.9 + (i % 4) * 0.14), s);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);

    const shade = 0.85 + ((i * 19) % 28) / 100;
    tint.setRGB(0.24 * shade, 0.45 * shade, 0.2 * shade);
    inst.setColorAt(i, tint);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

  return {
    mesh: inst,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

export class EmitterParticlesOverlay {
  public readonly points: THREE.Group;
  private readonly addPoints: THREE.Points;
  private readonly normalPoints: THREE.Points;
  private readonly addGeo: THREE.BufferGeometry;
  private readonly normalGeo: THREE.BufferGeometry;
  private readonly addMat: THREE.PointsMaterial;
  private readonly normalMat: THREE.PointsMaterial;
  private readonly addPositions: Float32Array;
  private readonly addColors: Float32Array;
  private readonly normalPositions: Float32Array;
  private readonly normalColors: Float32Array;
  private readonly trailPositions: Float32Array;
  private readonly trailColors: Float32Array;
  private readonly trailGeo: THREE.BufferGeometry;
  private readonly trailMat: THREE.LineBasicMaterial;
  private readonly trailLines: THREE.LineSegments;
  private readonly maxCount: number;
  private lastCount = 0;

  constructor(maxCount = 800) {
    this.maxCount = maxCount;
    this.points = new THREE.Group();
    this.points.name = '__EmitterParticles';

    this.addPositions = new Float32Array(maxCount * 3);
    this.addColors = new Float32Array(maxCount * 3);
    this.addGeo = new THREE.BufferGeometry();
    this.addGeo.setAttribute('position', new THREE.BufferAttribute(this.addPositions, 3));
    this.addGeo.setAttribute('color', new THREE.BufferAttribute(this.addColors, 3));
    this.addMat = new THREE.PointsMaterial({
      size: 0.18,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.addPoints = new THREE.Points(this.addGeo, this.addMat);
    this.addPoints.frustumCulled = false;

    this.normalPositions = new Float32Array(maxCount * 3);
    this.normalColors = new Float32Array(maxCount * 3);
    this.normalGeo = new THREE.BufferGeometry();
    this.normalGeo.setAttribute('position', new THREE.BufferAttribute(this.normalPositions, 3));
    this.normalGeo.setAttribute('color', new THREE.BufferAttribute(this.normalColors, 3));
    this.normalMat = new THREE.PointsMaterial({
      size: 0.2,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    this.normalPoints = new THREE.Points(this.normalGeo, this.normalMat);
    this.normalPoints.frustumCulled = false;

    this.points.add(this.addPoints);
    this.points.add(this.normalPoints);

    const maxTrailVerts = maxCount * 16;
    this.trailPositions = new Float32Array(maxTrailVerts * 3);
    this.trailColors = new Float32Array(maxTrailVerts * 3);
    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    this.trailGeo.setAttribute('color', new THREE.BufferAttribute(this.trailColors, 3));
    this.trailMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.trailLines = new THREE.LineSegments(this.trailGeo, this.trailMat);
    this.trailLines.frustumCulled = false;
    this.trailLines.visible = false;
    this.points.add(this.trailLines);
  }

  public getActiveCount(): number {
    return this.lastCount;
  }

  public syncFromPools(
    pools: Map<string, ParticlePoolState>,
    entities?: { id: string; particleEmitter?: { blendMode?: 'Additive' | 'Normal'; startSize?: number } }[],
  ): void {
    const entityMap = new Map(entities?.map((e) => [e.id, e]) ?? []);
    let addCursor = 0;
    let normalCursor = 0;
    let trailVertCursor = 0;
    const maxTrailVerts = Math.floor(this.trailPositions.length / 3);
    let avgAddSize = 0;
    let avgNormalSize = 0;

    for (const [eid, pool] of pools.entries()) {
      const blendMode = entityMap.get(eid)?.particleEmitter?.blendMode ?? 'Additive';
      const isNormal = blendMode === 'Normal';

      for (const p of pool.particles) {
        const alpha = Math.max(0.05, Math.min(1, p.color ? p.color[3] : 1));
        const r = (p.color ? p.color[0] : 1) * alpha;
        const g = (p.color ? p.color[1] : 0.65) * alpha;
        const b = (p.color ? p.color[2] : 0.22) * alpha;

        if (p.trail && p.trail.length >= 2) {
          for (let t = 0; t < p.trail.length - 1; t++) {
            if (trailVertCursor + 2 > maxTrailVerts) break;
            const a = p.trail[t];
            const bPt = p.trail[t + 1];
            const fadeA = (t + 1) / p.trail.length;
            const fadeB = (t + 2) / p.trail.length;
            const pIdx = trailVertCursor * 3;
            this.trailPositions[pIdx] = a[0];
            this.trailPositions[pIdx + 1] = a[1];
            this.trailPositions[pIdx + 2] = a[2];
            this.trailPositions[pIdx + 3] = bPt[0];
            this.trailPositions[pIdx + 4] = bPt[1];
            this.trailPositions[pIdx + 5] = bPt[2];

            this.trailColors[pIdx] = r * fadeA;
            this.trailColors[pIdx + 1] = g * fadeA;
            this.trailColors[pIdx + 2] = b * fadeA;
            this.trailColors[pIdx + 3] = r * fadeB;
            this.trailColors[pIdx + 4] = g * fadeB;
            this.trailColors[pIdx + 5] = b * fadeB;
            trailVertCursor += 2;
          }
        }

        if (isNormal) {
          if (normalCursor >= this.maxCount) continue;
          const idx = normalCursor * 3;
          this.normalPositions[idx] = p.position[0];
          this.normalPositions[idx + 1] = p.position[1];
          this.normalPositions[idx + 2] = p.position[2];
          this.normalColors[idx] = r;
          this.normalColors[idx + 1] = g;
          this.normalColors[idx + 2] = b;
          avgNormalSize += p.size;
          normalCursor += 1;
        } else {
          if (addCursor >= this.maxCount) continue;
          const idx = addCursor * 3;
          this.addPositions[idx] = p.position[0];
          this.addPositions[idx + 1] = p.position[1];
          this.addPositions[idx + 2] = p.position[2];
          this.addColors[idx] = r;
          this.addColors[idx + 1] = g;
          this.addColors[idx + 2] = b;
          avgAddSize += p.size;
          addCursor += 1;
        }
      }
    }

    this.lastCount = addCursor + normalCursor;
    this.addGeo.setDrawRange(0, addCursor);
    this.addPoints.visible = addCursor > 0;
    if (addCursor > 0) {
      this.addMat.size = Math.max(0.04, (avgAddSize / addCursor) * 1.45);
      (this.addGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.addGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }

    this.normalGeo.setDrawRange(0, normalCursor);
    this.normalPoints.visible = normalCursor > 0;
    if (normalCursor > 0) {
      this.normalMat.size = Math.max(0.04, (avgNormalSize / normalCursor) * 1.45);
      (this.normalGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.normalGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }

    this.trailGeo.setDrawRange(0, trailVertCursor);
    this.trailLines.visible = trailVertCursor > 0;
    if (trailVertCursor > 0) {
      (this.trailGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.trailGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  public dispose(): void {
    this.addGeo.dispose();
    this.addMat.dispose();
    this.normalGeo.dispose();
    this.normalMat.dispose();
    this.trailGeo.dispose();
    this.trailMat.dispose();
    this.points.clear();
  }
}

function patchFoliageWindMaterial(
  mat: THREE.MeshStandardMaterial,
  swayScale: number,
  windUniforms: {
    uTime: { value: number };
    uWindVec: { value: THREE.Vector2 };
    uPlayerPos: { value: THREE.Vector3 };
  },
): void {
  mat.customProgramCacheKey = () => `orvex_foliage_wind_bend_${swayScale}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWindVec = windUniforms.uWindVec;
    shader.uniforms.uPlayerPos = windUniforms.uPlayerPos;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform float uTime;\nuniform vec2 uWindVec;\nuniform vec3 uPlayerPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float swayHeight = max(0.0, transformed.y);
        vec4 instWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        instWorld = instanceMatrix * instWorld;
        #endif
        instWorld = modelMatrix * instWorld;
        float phase = uTime * 2.4 + instWorld.x * 0.9 + instWorld.z * 0.7;
        transformed.x += sin(phase) * swayHeight * ${swayScale.toFixed(3)} * (0.25 + uWindVec.x * 0.12);
        transformed.z += cos(phase * 0.87) * swayHeight * ${swayScale.toFixed(3)} * (0.25 + uWindVec.y * 0.12);
        vec2 away = instWorld.xz - uPlayerPos.xz;
        float pDist = length(away);
        if (pDist < 2.2 && pDist > 0.001) {
          float bend = (1.0 - pDist / 2.2) * 0.55 * swayHeight;
          vec2 bDir = normalize(away);
          transformed.x += bDir.x * bend;
          transformed.z += bDir.y * bend;
        }`,
      );
  };
}

export class TerrainFoliageRenderer {
  public readonly group: THREE.Group;
  private readonly treeMesh: THREE.InstancedMesh;
  private readonly grassMesh: THREE.InstancedMesh;
  private readonly boulderMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly windUniforms = {
    uTime: { value: 0 },
    uWindVec: { value: new THREE.Vector2(1.0, 0.35) },
    uPlayerPos: { value: new THREE.Vector3(9999, 9999, 9999) },
  };
  private lastHash = '';

  constructor(maxPerKind = 600) {
    this.group = new THREE.Group();
    this.group.name = '__TerrainFoliage';

    const treeGeo = new THREE.ConeGeometry(0.32, 1.45, 6);
    treeGeo.translate(0, 0.72, 0);
    const treeMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 });
    patchFoliageWindMaterial(treeMat, 0.06, this.windUniforms);
    this.treeMesh = new THREE.InstancedMesh(treeGeo, treeMat, maxPerKind);
    this.treeMesh.castShadow = true;
    this.treeMesh.receiveShadow = true;
    this.treeMesh.frustumCulled = false;

    const grassGeo = new THREE.ConeGeometry(0.11, 0.42, 4);
    grassGeo.translate(0, 0.21, 0);
    const grassMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.0 });
    patchFoliageWindMaterial(grassMat, 0.14, this.windUniforms);
    this.grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, maxPerKind);
    this.grassMesh.castShadow = false;
    this.grassMesh.receiveShadow = true;
    this.grassMesh.frustumCulled = false;

    const rockGeo = new THREE.DodecahedronGeometry(0.28, 0);
    rockGeo.translate(0, 0.14, 0);
    const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.06 });
    this.boulderMesh = new THREE.InstancedMesh(rockGeo, rockMat, maxPerKind);
    this.boulderMesh.castShadow = true;
    this.boulderMesh.receiveShadow = true;
    this.boulderMesh.frustumCulled = false;

    this.treeMesh.count = 0;
    this.grassMesh.count = 0;
    this.boulderMesh.count = 0;
    this.group.add(this.treeMesh, this.grassMesh, this.boulderMesh);
  }

  public updateWind(
    elapsed: number,
    windVector?: readonly [number, number, number],
    playerPos?: readonly [number, number, number],
  ): void {
    this.windUniforms.uTime.value = elapsed;
    if (windVector) {
      this.windUniforms.uWindVec.value.set(windVector[0], windVector[2]);
    }
    if (playerPos) {
      this.windUniforms.uPlayerPos.value.set(playerPos[0], playerPos[1], playerPos[2]);
    }
  }

  public sync(
    instances?: readonly TerrainFoliageInstance[],
    terrainTransform?: { position: [number, number, number]; scale: [number, number, number] },
  ): void {
    const list = instances ?? [];
    const sx = Math.max(0.01, terrainTransform?.scale[0] ?? 1);
    const sy = Math.max(0.01, terrainTransform?.scale[1] ?? 1);
    const sz = Math.max(0.01, terrainTransform?.scale[2] ?? 1);
    const px = terrainTransform?.position[0] ?? 0;
    const py = terrainTransform?.position[1] ?? 0;
    const pz = terrainTransform?.position[2] ?? 0;
    const hash =
      list.length === 0
        ? 'empty'
        : `${list.length}:${list[list.length - 1]?.id ?? ''}:${px.toFixed(2)},${py.toFixed(2)},${pz.toFixed(2)}:${sx.toFixed(2)},${sy.toFixed(2)},${sz.toFixed(2)}`;
    if (hash === this.lastHash) return;
    this.lastHash = hash;

    let tIdx = 0;
    let gIdx = 0;
    let bIdx = 0;

    for (const inst of list) {
      this.dummy.position.set(
        px + inst.position[0] * sx,
        py + inst.position[1] * sy,
        pz + inst.position[2] * sz,
      );
      this.dummy.rotation.set(0, (inst.rotationYDeg * Math.PI) / 180, 0);
      this.dummy.scale.set(inst.scale, inst.scale, inst.scale);
      this.dummy.updateMatrix();
      this.tmpColor.setRGB(inst.tint[0], inst.tint[1], inst.tint[2]);

      if (inst.kind === 'PineTree' && tIdx < this.treeMesh.instanceMatrix.count) {
        this.treeMesh.setMatrixAt(tIdx, this.dummy.matrix);
        this.treeMesh.setColorAt(tIdx, this.tmpColor);
        tIdx++;
      } else if (inst.kind === 'GrassTuft' && gIdx < this.grassMesh.instanceMatrix.count) {
        this.grassMesh.setMatrixAt(gIdx, this.dummy.matrix);
        this.grassMesh.setColorAt(gIdx, this.tmpColor);
        gIdx++;
      } else if (inst.kind === 'Boulder' && bIdx < this.boulderMesh.instanceMatrix.count) {
        this.boulderMesh.setMatrixAt(bIdx, this.dummy.matrix);
        this.boulderMesh.setColorAt(bIdx, this.tmpColor);
        bIdx++;
      }
    }

    this.treeMesh.count = tIdx;
    this.grassMesh.count = gIdx;
    this.boulderMesh.count = bIdx;
    this.treeMesh.instanceMatrix.needsUpdate = true;
    this.grassMesh.instanceMatrix.needsUpdate = true;
    this.boulderMesh.instanceMatrix.needsUpdate = true;
    if (this.treeMesh.instanceColor) this.treeMesh.instanceColor.needsUpdate = true;
    if (this.grassMesh.instanceColor) this.grassMesh.instanceColor.needsUpdate = true;
    if (this.boulderMesh.instanceColor) this.boulderMesh.instanceColor.needsUpdate = true;
  }

  public dispose(): void {
    this.treeMesh.geometry.dispose();
    (this.treeMesh.material as THREE.Material).dispose();
    this.grassMesh.geometry.dispose();
    (this.grassMesh.material as THREE.Material).dispose();
    this.boulderMesh.geometry.dispose();
    (this.boulderMesh.material as THREE.Material).dispose();
    this.group.clear();
  }
}

export class NavMeshOverlayVisualizer {
  public readonly points: THREE.Points;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.PointsMaterial;
  private lastBakedAt = '';

  constructor() {
    this.geo = new THREE.BufferGeometry();
    this.mat = new THREE.PointsMaterial({
      color: 0x38bdf8,
      size: 0.28,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.raycast = () => {};
    this.points.visible = false;
  }

  public sync(navMesh: NavMeshBakeData | undefined, visible: boolean): void {
    if (!visible || !navMesh || navMesh.walkableCount === 0) {
      this.points.visible = false;
      return;
    }
    this.points.visible = true;
    if (this.lastBakedAt === navMesh.bakedAt) return;
    this.lastBakedAt = navMesh.bakedAt;

    const coords: number[] = [];
    for (let z = 0; z < navMesh.gridDepth; z++) {
      for (let x = 0; x < navMesh.gridWidth; x++) {
        const idx = z * navMesh.gridWidth + x;
        if (navMesh.walkable[idx] === 1) {
          coords.push(
            navMesh.originX + (x + 0.5) * navMesh.cellSize,
            navMesh.heights[idx] + 0.08,
            navMesh.originZ + (z + 0.5) * navMesh.cellSize,
          );
        }
      }
    }
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
    this.geo.computeBoundingSphere();
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

