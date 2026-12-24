import * as THREE from 'three';
import { sampleEntityKeyframes } from '../../engine/animation/animation';
import { stepProjectileBallistics } from '../../engine/systems/packs/engineSystems80';
import { SphParticle } from '../../engine/physics/fluidSolver';
import { CulledLightEntry } from '../../engine/graphics/lightCulling';
import { NetEntitySnapshot } from '../../engine/network/netcode';
import { HitboxOverlapEvent, PhysicsWorld, ShapeCastKind, terrainHeightAt } from '../../engine/physics/physicsWorld';
import {
  CollaboratorPeer,
  EntityData,
  NavMeshBakeData,
  NavMeshOffMeshLink,
  NavMeshPolygonRegion,
  ToneMappingMode,
  Vec3,
} from '../../engine/core/types';
import { VoxelGiCell } from '../../engine/graphics/voxelGi';

const DEG_TO_RAD = Math.PI / 180;

export interface OverlayVisibilityFlags {
  showLightRanges: boolean;
  showShadowFrustums: boolean;
  showProbeGrid: boolean;
  showNavMesh?: boolean;
  showAudioZones?: boolean;
  showVolumes?: boolean;
  showVoxelGi?: boolean;
  showHitboxes?: boolean;
  showNetGhosts?: boolean;
  showWireframeColliders?: boolean;
  showContactNormals?: boolean;
  showPhysicsVelocities?: boolean;
  showAiSightCones?: boolean;
  showOverdrawHeatmap?: boolean;
}

export interface LightProbeGiContribution {
  skyTint: Vec3;
  groundTint: Vec3;
  weight: number;
}

export function resolveThreeToneMapping(mode: ToneMappingMode): THREE.ToneMapping {
  if (mode === 'AgX') return THREE.AgXToneMapping;
  if (mode === 'Neutral') return THREE.NeutralToneMapping;
  return THREE.ACESFilmicToneMapping;
}

export function evaluateLightProbeGiContribution(
  entities: EntityData[],
  focusPos: THREE.Vector3,
): LightProbeGiContribution {
  let sumWeight = 0;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let gr = 0;
  let gg = 0;
  let gb = 0;

  for (const ent of entities) {
    if (!ent.active || !ent.lightProbe || !ent.lightProbe.enabled) continue;
    const lp = ent.lightProbe;
    const dx = ent.transform.position[0] - focusPos.x;
    const dy = ent.transform.position[1] - focusPos.y;
    const dz = ent.transform.position[2] - focusPos.z;
    const dist = Math.hypot(dx, dy, dz);
    const range = Math.max(1, lp.range);
    if (dist > range) continue;

    const falloff = 1.0 - dist / range;
    const w = falloff * falloff * Math.max(0, lp.intensity);
    if (w <= 0.001) continue;

    sumWeight += w;
    sr += lp.skyTint[0] * w;
    sg += lp.skyTint[1] * w;
    sb += lp.skyTint[2] * w;
    gr += lp.groundTint[0] * w;
    gg += lp.groundTint[1] * w;
    gb += lp.groundTint[2] * w;
  }

  if (sumWeight <= 0.001) {
    return { skyTint: [0, 0, 0], groundTint: [0, 0, 0], weight: 0 };
  }

  return {
    skyTint: [sr / sumWeight, sg / sumWeight, sb / sumWeight],
    groundTint: [gr / sumWeight, gg / sumWeight, gb / sumWeight],
    weight: Math.min(1.5, sumWeight),
  };
}

export const LightingPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uHasDepth: { value: 0.0 },
    uCamNear: { value: 0.1 },
    uCamFar: { value: 500.0 },
    uProjMat: { value: new THREE.Matrix4() },
    uInvProj: { value: new THREE.Matrix4() },
    uSunDirView: { value: new THREE.Vector3(0.4, 0.8, 0.4) },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uSharpness: { value: 0.22 },
    uExposureGain: { value: 1.0 },
    uDebugMode: { value: 0 },
    uSaturation: { value: 1.04 },
    uContrast: { value: 1.02 },
    uGamma: { value: 1.0 },
    uApplyGamma: { value: 0.0 },
    uTemperature: { value: 0.0 },
    uGiTint: { value: new THREE.Color(0.2, 0.22, 0.26) },
    uGiStrength: { value: 0.15 },
    uLightShaftsIntensity: { value: 0.2 },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.72) },
    uSunScreenVisible: { value: 1.0 },
    uSunColor: { value: new THREE.Color(1.0, 0.94, 0.84) },
    uVignette: { value: 0.0 },
    uChromaticAberration: { value: 0.0 },
    uFilmGrain: { value: 0.0 },
    uSsgiIntensity: { value: 0.24 },
    uVoxelGi: { value: 0.0 },
    uDofAmount: { value: 0.0 },
    uDofBokehStrength: { value: 0.35 },
    uSsrIntensity: { value: 0.0 },
    uSsrRoughnessCutoff: { value: 0.45 },
    uFogAnisotropy: { value: 0.55 },
    uVolumetricFogEnabled: { value: 0.0 },
    uVolumetricFogSteps: { value: 12 },
    uVolumetricFogStrength: { value: 0.18 },
    uVolumetricFogDensity: { value: 0.006 },
    uFogColor: { value: new THREE.Color(0.56, 0.74, 0.91) },
    uContactShadowsEnabled: { value: 0.0 },
    uContactShadowLength: { value: 0.35 },
    uMotionBlur: { value: 0.0 },
    uTime: { value: 0.0 },
    uLutPreset: { value: 0 },
    uLutIntensity: { value: 1.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float uHasDepth;
    uniform float uCamNear;
    uniform float uCamFar;
    uniform mat4 uProjMat;
    uniform mat4 uInvProj;
    uniform vec3 uSunDirView;
    uniform vec2 uTexelSize;
    uniform float uSharpness;
    uniform float uExposureGain;
    uniform int uDebugMode;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uGamma;
    uniform float uApplyGamma;
    uniform float uTemperature;
    uniform vec3 uGiTint;
    uniform float uGiStrength;
    uniform float uLightShaftsIntensity;
    uniform vec2 uSunScreenPos;
    uniform float uSunScreenVisible;
    uniform vec3 uSunColor;
    uniform float uVignette;
    uniform float uChromaticAberration;
    uniform float uFilmGrain;
    uniform float uSsgiIntensity;
    uniform float uVoxelGi;
    uniform float uDofAmount;
    uniform float uDofBokehStrength;
    uniform float uSsrIntensity;
    uniform float uSsrRoughnessCutoff;
    uniform float uFogAnisotropy;
    uniform float uVolumetricFogEnabled;
    uniform int uVolumetricFogSteps;
    uniform float uVolumetricFogStrength;
    uniform float uVolumetricFogDensity;
    uniform vec3 uFogColor;
    uniform float uContactShadowsEnabled;
    uniform float uContactShadowLength;
    uniform float uMotionBlur;
    uniform float uTime;
    uniform int uLutPreset;
    uniform float uLutIntensity;
    varying vec2 vUv;

    vec3 hdrHeatmap(float lum) {
      float t = clamp(log2(max(lum, 0.001) + 1.0) * 0.42, 0.0, 1.0);
      vec3 c0 = vec3(0.04, 0.12, 0.48);
      vec3 c1 = vec3(0.08, 0.65, 0.78);
      vec3 c2 = vec3(0.22, 0.82, 0.32);
      vec3 c3 = vec3(0.95, 0.78, 0.12);
      vec3 c4 = vec3(1.0, 0.24, 0.12);
      if (t < 0.25) return mix(c0, c1, t / 0.25);
      if (t < 0.5) return mix(c1, c2, (t - 0.25) / 0.25);
      if (t < 0.75) return mix(c2, c3, (t - 0.5) / 0.25);
      return mix(c3, c4, (t - 0.75) / 0.25);
    }

    vec3 reconstructViewPos(vec2 uv, float rawDepth) {
      vec4 ndc = vec4(uv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
      vec4 vp = uInvProj * ndc;
      return vp.xyz / max(1e-5, abs(vp.w)) * sign(vp.w);
    }

    vec2 projectViewToUv(vec3 viewPos) {
      vec4 clip = uProjMat * vec4(viewPos, 1.0);
      vec2 ndc = clip.xy / max(1e-5, abs(clip.w));
      return ndc * 0.5 + 0.5;
    }

    void main() {
      vec2 centered = vUv - vec2(0.5);
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 c = tex.rgb;
      float rawDepth = uHasDepth > 0.5 ? texture2D(tDepth, vUv).r : 1.0;
      bool hasSurface = uHasDepth > 0.5 && rawDepth < 0.9994;
      vec3 viewPos = hasSurface ? reconstructViewPos(vUv, rawDepth) : vec3(0.0, 0.0, -uCamFar);
      float linearDist = hasSurface ? length(viewPos) : uCamFar;

      if (uChromaticAberration > 0.001) {
        vec2 caOffset = centered * (uChromaticAberration * 0.0055);
        c.r = texture2D(tDiffuse, clamp(vUv + caOffset, vec2(0.0), vec2(1.0))).r;
        c.b = texture2D(tDiffuse, clamp(vUv - caOffset, vec2(0.0), vec2(1.0))).b;
      }

      // RCAS-inspired contrast-adaptive sharpening in linear space
      if (uSharpness > 0.005 && uDebugMode == 0) {
        vec3 n = texture2D(tDiffuse, clamp(vUv + vec2(0.0, uTexelSize.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 s = texture2D(tDiffuse, clamp(vUv - vec2(0.0, uTexelSize.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 e = texture2D(tDiffuse, clamp(vUv + vec2(uTexelSize.x, 0.0), vec2(0.0), vec2(1.0))).rgb;
        vec3 w = texture2D(tDiffuse, clamp(vUv - vec2(uTexelSize.x, 0.0), vec2(0.0), vec2(1.0))).rgb;
        vec3 minNbr = min(c, min(min(n, s), min(e, w)));
        vec3 maxNbr = max(c, max(max(n, s), max(e, w)));
        float localContrast = clamp(length(maxNbr - minNbr), 0.0, 1.0);
        float weight = clamp(uSharpness * 0.52 * (1.0 - localContrast * 0.45), 0.0, 0.42);
        vec3 highPass = c * 4.0 - (n + s + e + w);
        c = clamp(c + highPass * (weight * 0.24), minNbr * 0.94, maxNbr * 1.06 + vec3(0.01));
      }

      if (uDebugMode == 1) {
        float lum = dot(c * uExposureGain, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor = vec4(hdrHeatmap(lum), tex.a);
        return;
      }
      if (uDebugMode == 2) {
        // Albedo / Base Color isolation approximation
        vec3 normBase = clamp(c / max(0.05, dot(c, vec3(0.3333)) + 0.35), 0.0, 1.0);
        gl_FragColor = vec4(normBase, tex.a);
        return;
      }
      if (uDebugMode == 3) {
        // Bloom Mip threshold mask
        float bLum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        vec3 bloomOnly = max(vec3(0.0), c * smoothstep(0.85, 1.6, bLum));
        gl_FragColor = vec4(bloomOnly, tex.a);
        return;
      }
      if (uDebugMode == 4) {
        // SSR / Specular reflection candidate mask
        float fres = hasSurface ? pow(1.0 - max(0.0, abs(normalize(viewPos).z)), 2.2) : 0.0;
        gl_FragColor = vec4(vec3(fres * 0.4, fres * 0.85, 0.95 * (hasSurface ? 1.0 : 0.1)), tex.a);
        return;
      }
      if (uDebugMode == 5) {
        // Froxel Fog depth density buffer
        float fogVal = hasSurface ? clamp(1.0 - exp(-linearDist * max(0.005, uVolumetricFogDensity * 1.8)), 0.0, 1.0) : 1.0;
        gl_FragColor = vec4(uFogColor * fogVal, tex.a);
        return;
      }
      if (uDebugMode == 6) {
        // Edge / Stencil Outline Sobel highlight
        float dL = texture2D(tDepth, clamp(vUv - vec2(uTexelSize.x, 0.0), vec2(0.0), vec2(1.0))).r;
        float dR = texture2D(tDepth, clamp(vUv + vec2(uTexelSize.x, 0.0), vec2(0.0), vec2(1.0))).r;
        float dU = texture2D(tDepth, clamp(vUv + vec2(0.0, uTexelSize.y), vec2(0.0), vec2(1.0))).r;
        float dD = texture2D(tDepth, clamp(vUv - vec2(0.0, uTexelSize.y), vec2(0.0), vec2(1.0))).r;
        float edge = clamp((abs(dL - dR) + abs(dU - dD)) * 240.0, 0.0, 1.0);
        gl_FragColor = vec4(mix(vec3(0.04, 0.06, 0.09), vec3(0.15, 0.92, 0.78), edge), tex.a);
        return;
      }

      // Screen-Space Contact Shadows raymarch toward sun direction
      if (uContactShadowsEnabled > 0.5 && hasSurface && uDebugMode == 0 && linearDist < 75.0) {
        vec3 sunDirV = normalize(uSunDirView);
        vec3 stepVec = sunDirV * (uContactShadowLength / 8.0);
        vec3 rayP = viewPos + sunDirV * 0.03;
        float occlusion = 0.0;
        for (int i = 0; i < 8; i++) {
          rayP += stepVec;
          vec2 rUv = projectViewToUv(rayP);
          if (rUv.x <= 0.01 || rUv.x >= 0.99 || rUv.y <= 0.01 || rUv.y >= 0.99) break;
          float sampleRaw = texture2D(tDepth, rUv).r;
          if (sampleRaw < 0.9994) {
            vec3 sampleView = reconstructViewPos(rUv, sampleRaw);
            float thickness = rayP.z - sampleView.z;
            if (thickness < -0.015 && thickness > -0.65) {
              occlusion = max(occlusion, 1.0 - float(i) / 8.0);
            }
          }
        }
        c *= 1.0 - clamp(occlusion * 0.48, 0.0, 0.52);
      }

      // Depth-reconstructed Screen-Space Reflections (SSR)
      if (uSsrIntensity > 0.005 && uDebugMode == 0) {
        float roughnessFade = smoothstep(0.05, 0.95, uSsrRoughnessCutoff);
        float ssrAmt = roughnessFade * clamp(uSsrIntensity, 0.0, 1.0);
        if (hasSurface && ssrAmt > 0.005) {
          float dR = texture2D(tDepth, clamp(vUv + vec2(uTexelSize.x, 0.0), vec2(0.0), vec2(1.0))).r;
          float dU = texture2D(tDepth, clamp(vUv + vec2(0.0, uTexelSize.y), vec2(0.0), vec2(1.0))).r;
          vec3 pR = reconstructViewPos(vUv + vec2(uTexelSize.x, 0.0), dR);
          vec3 pU = reconstructViewPos(vUv + vec2(0.0, uTexelSize.y), dU);
          vec3 vNormal = normalize(cross(pR - viewPos, pU - viewPos));
          vec3 vDir = normalize(viewPos);
          vec3 reflDir = reflect(vDir, vNormal);
          float fresnel = pow(1.0 - max(0.0, dot(-vDir, vNormal)), 3.0);
          float hitFound = 0.0;
          vec2 hitUv = vUv;
          vec3 marchP = viewPos + vNormal * 0.04;
          float stepLen = clamp(linearDist * 0.08, 0.15, 1.25);
          for (int i = 0; i < 10; i++) {
            marchP += reflDir * stepLen;
            vec2 mUv = projectViewToUv(marchP);
            if (mUv.x <= 0.02 || mUv.x >= 0.98 || mUv.y <= 0.02 || mUv.y >= 0.98) break;
            float sRaw = texture2D(tDepth, mUv).r;
            if (sRaw < 0.9994) {
              vec3 sView = reconstructViewPos(mUv, sRaw);
              float dz = sView.z - marchP.z;
              if (dz > 0.0 && dz < stepLen * 1.8) {
                hitFound = 1.0;
                hitUv = mUv;
                break;
              }
            }
          }
          if (hitFound > 0.5) {
            vec3 reflCol = texture2D(tDiffuse, hitUv).rgb;
            c = mix(c, max(c, reflCol), clamp(ssrAmt * (0.28 + 0.55 * fresnel), 0.0, 0.65));
          }
        } else if (!hasSurface) {
          float groundMask = smoothstep(0.54, 0.14, vUv.y);
          float ssrWeight = groundMask * ssrAmt * 0.25;
          if (ssrWeight > 0.002) {
            vec2 reflUv = vec2(vUv.x, clamp(0.96 - vUv.y * 0.82, 0.04, 0.96));
            vec3 reflSample = texture2D(tDiffuse, reflUv).rgb;
            c = mix(c, max(c, reflSample * 0.85), ssrWeight);
          }
        }
      }

      if (uLightShaftsIntensity > 0.01 && uSunScreenVisible > 0.01) {
        vec2 delta = (vUv - uSunScreenPos) * 0.028;
        vec2 coord = vUv;
        float shaft = 0.0;
        float decay = 1.0;
        for (int i = 0; i < 6; i++) {
          coord -= delta;
          vec3 s = texture2D(tDiffuse, clamp(coord, vec2(0.0), vec2(1.0))).rgb;
          float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
          shaft += smoothstep(0.95, 1.85, lum) * decay;
          decay *= 0.80;
        }
        float sunDist = length(vUv - uSunScreenPos);
        float aniso = mix(1.4, 3.2, clamp(uFogAnisotropy, 0.0, 0.95));
        float radialMask = exp(-sunDist * aniso);
        c += uSunColor * shaft * (uLightShaftsIntensity * (0.03 + 0.025 * uFogAnisotropy) * uSunScreenVisible * radialMask);
      }

      if (uDofAmount > 0.005 && uDebugMode == 0) {
        float coc = smoothstep(0.16, 0.72, length(centered)) * uDofAmount;
        float radialBlur = coc * (2.6 + uDofBokehStrength * 3.8);
        vec2 off = uTexelSize * radialBlur;
        vec3 b0 = texture2D(tDiffuse, clamp(vUv + vec2(off.x, off.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 b1 = texture2D(tDiffuse, clamp(vUv + vec2(-off.x, off.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 b2 = texture2D(tDiffuse, clamp(vUv + vec2(off.x, -off.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 b3 = texture2D(tDiffuse, clamp(vUv + vec2(-off.x, -off.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 b4 = texture2D(tDiffuse, clamp(vUv + vec2(off.x * 1.4, 0.0), vec2(0.0), vec2(1.0))).rgb;
        vec3 b5 = texture2D(tDiffuse, clamp(vUv - vec2(off.x * 1.4, 0.0), vec2(0.0), vec2(1.0))).rgb;
        vec3 bokehCol = (b0 + b1 + b2 + b3 + b4 + b5) / 6.0;
        float bokehSparkle = max(b0.r + b0.g + b0.b, b4.r + b4.g + b4.b) * 0.08 * uDofBokehStrength;
        c = mix(c, bokehCol + vec3(bokehSparkle * 0.25), clamp(coc * 0.85, 0.0, 0.8));
      }

      if (uMotionBlur > 0.005 && uDebugMode == 0) {
        vec2 mbDir = centered * (uMotionBlur * 0.012);
        vec3 mb0 = texture2D(tDiffuse, clamp(vUv - mbDir, vec2(0.0), vec2(1.0))).rgb;
        vec3 mb1 = texture2D(tDiffuse, clamp(vUv - mbDir * 2.0, vec2(0.0), vec2(1.0))).rgb;
        c = mix(c, (c + mb0 + mb1) / 3.0, clamp(uMotionBlur * 0.45, 0.0, 0.55));
      }

      // Depth-weighted Screen-Space Global Illumination (SSGI) indirect bounce
      if (uSsgiIntensity > 0.005 && uDebugMode == 0) {
        vec2 ssOff = uTexelSize * 12.0;
        vec2 uv0 = clamp(vUv + vec2(ssOff.x, 0.0), vec2(0.0), vec2(1.0));
        vec2 uv1 = clamp(vUv - vec2(ssOff.x, 0.0), vec2(0.0), vec2(1.0));
        vec2 uv2 = clamp(vUv + vec2(0.0, ssOff.y), vec2(0.0), vec2(1.0));
        vec2 uv3 = clamp(vUv - vec2(0.0, ssOff.y), vec2(0.0), vec2(1.0));
        float w0 = uHasDepth > 0.5 ? exp(-abs(texture2D(tDepth, uv0).r - rawDepth) * 45.0) : 1.0;
        float w1 = uHasDepth > 0.5 ? exp(-abs(texture2D(tDepth, uv1).r - rawDepth) * 45.0) : 1.0;
        float w2 = uHasDepth > 0.5 ? exp(-abs(texture2D(tDepth, uv2).r - rawDepth) * 45.0) : 1.0;
        float w3 = uHasDepth > 0.5 ? exp(-abs(texture2D(tDepth, uv3).r - rawDepth) * 45.0) : 1.0;
        float wSum = max(0.001, w0 + w1 + w2 + w3);
        vec3 bounceColor = (
          texture2D(tDiffuse, uv0).rgb * w0 +
          texture2D(tDiffuse, uv1).rgb * w1 +
          texture2D(tDiffuse, uv2).rgb * w2 +
          texture2D(tDiffuse, uv3).rgb * w3
        ) / wSum;
        c += bounceColor * (uSsgiIntensity * 0.085);
      }

      if (uVoxelGi > 0.5 && uDebugMode == 0) {
        vec2 vOff = uTexelSize * 28.0;
        vec3 v0 = texture2D(tDiffuse, clamp(vUv + vec2(vOff.x, vOff.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 v1 = texture2D(tDiffuse, clamp(vUv + vec2(-vOff.x, vOff.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 v2 = texture2D(tDiffuse, clamp(vUv + vec2(vOff.x, -vOff.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 v3 = texture2D(tDiffuse, clamp(vUv + vec2(-vOff.x, -vOff.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 voxelBounce = (v0 + v1 + v2 + v3) * 0.25;
        c += voxelBounce * (0.08 + uGiStrength * 0.06) * (0.55 + 0.45 * uGiTint);
      }

      // Depth-aware Volumetric Fog raymarch integral with Mie Henyey-Greenstein anisotropy
      if (uVolumetricFogEnabled > 0.5 && uVolumetricFogStrength > 0.005 && uDebugMode == 0) {
        float maxFogDist = min(linearDist, 140.0);
        int steps = clamp(uVolumetricFogSteps, 4, 24);
        float ds = maxFogDist / float(steps);
        float g = clamp(uFogAnisotropy, -0.3, 0.88);
        vec3 viewDir = normalize(viewPos);
        float cosTheta = dot(-viewDir, normalize(uSunDirView));
        float hg = (1.0 - g * g) / max(0.05, 4.0 * 3.141592 * pow(1.0 + g * g - 2.0 * g * cosTheta, 1.5));
        float scatterAccum = 0.0;
        float transmittance = 1.0;
        for (int i = 0; i < 24; i++) {
          if (i >= steps) break;
          float d = (float(i) + 0.5) * ds;
          float hAtten = exp(-max(0.0, d * 0.015));
          float sigma = max(0.0005, uVolumetricFogDensity) * hAtten * uVolumetricFogStrength;
          float stepTrans = exp(-sigma * ds);
          scatterAccum += transmittance * (1.0 - stepTrans);
          transmittance *= stepTrans;
        }
        vec3 inScatter = mix(uFogColor, uSunColor * (0.65 + 1.8 * hg), clamp(uSunScreenVisible, 0.0, 1.0));
        c = c * mix(1.0, transmittance, 0.72) + inScatter * clamp(scatterAccum * 0.58, 0.0, 0.55);
      }

      c *= max(0.2, uExposureGain);

      // Linear HDR grading preserves >1.0 specular & bloom values for OutputPass AgX/ACES
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(luma), c, uSaturation);
      vec3 midPivot = vec3(0.18);
      c = max(vec3(0.0), (c - midPivot) * uContrast + midPivot);
      c.r *= 1.0 + uTemperature * 0.08;
      c.b *= 1.0 - uTemperature * 0.08;
      c += uGiTint * (uGiStrength * 0.024);

      if (uVignette > 0.001) {
        float distSq = dot(centered, centered);
        float vig = clamp(1.0 - distSq * (uVignette * 1.35), 0.25, 1.0);
        c *= vig;
      }

      if (uFilmGrain > 0.001) {
        float n = fract(sin(dot(vUv * 512.0 + vec2(uTime * 37.0, uTime * 19.0), vec2(12.9898, 78.233))) * 43758.5453);
        c += (n - 0.5) * (uFilmGrain * 0.045);
      }

      c = max(c, vec3(0.0));
      if (uLutPreset > 0 && uLutIntensity > 0.005) {
        vec3 graded = c;
        float gLum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        if (uLutPreset == 1) {
          float sw = clamp(1.0 - gLum * 1.4, 0.0, 1.0);
          float hw = clamp(gLum * 1.35 - 0.35, 0.0, 1.0);
          graded = vec3(c.r * (1.0 + hw * 0.28) - sw * 0.08, c.g * (1.0 + hw * 0.06) + sw * 0.04, c.b * (1.0 - hw * 0.14) + sw * 0.16);
        } else if (uLutPreset == 2) {
          float bw = clamp((gLum - 0.5) * 1.28 + 0.5, 0.0, 1.0);
          graded = vec3(bw, bw, bw * 1.02);
        } else if (uLutPreset == 3) {
          graded = vec3(c.r * 1.12 + 0.02, c.g * 1.02 + 0.01, c.b * 0.86);
        } else if (uLutPreset == 4) {
          graded = vec3(c.r * 0.88, c.g * 1.04 + 0.02, c.b * 1.16 + 0.04);
        } else if (uLutPreset == 5) {
          graded = vec3(c.r * 1.18 + 0.03, c.g * 0.96 + gLum * 0.06, c.b * 0.74);
        }
        c = mix(c, max(vec3(0.0), graded), clamp(uLutIntensity, 0.0, 1.0));
      }
      if (abs(uGamma - 1.0) > 0.01) {
        c = pow(c, vec3(1.0 / max(0.35, uGamma)));
      }
      if (uApplyGamma > 0.5) {
        c = pow(c, vec3(1.0 / 2.2));
      }
      gl_FragColor = vec4(c, tex.a);
    }
  `,
};

/**
 * Temporal Anti-Aliasing (TAA) resolve shader:
 * Reprojects current pixel depth using uInvCurrViewProj -> uPrevViewProj and clips previous
 * frame history to the local 3x3 neighborhood luminance/color AABB to prevent ghosting.
 */
export const TAAPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    tHistory: { value: null },
    tDepth: { value: null },
    uHasDepth: { value: 0.0 },
    uInvCurrViewProj: { value: new THREE.Matrix4() },
    uPrevViewProj: { value: new THREE.Matrix4() },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uTaaBlend: { value: 0.88 },
    uFirstFrame: { value: 1.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tHistory;
    uniform sampler2D tDepth;
    uniform float uHasDepth;
    uniform mat4 uInvCurrViewProj;
    uniform mat4 uPrevViewProj;
    uniform vec2 uTexelSize;
    uniform float uTaaBlend;
    uniform float uFirstFrame;
    varying vec2 vUv;

    void main() {
      vec4 curr = texture2D(tDiffuse, vUv);
      if (uFirstFrame > 0.5 || uTaaBlend <= 0.01) {
        gl_FragColor = curr;
        return;
      }

      float rawDepth = uHasDepth > 0.5 ? texture2D(tDepth, vUv).r : 0.5;
      vec4 ndc = vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
      vec4 worldPos = uInvCurrViewProj * ndc;
      worldPos /= max(1e-5, abs(worldPos.w)) * sign(worldPos.w);
      vec4 prevClip = uPrevViewProj * worldPos;
      vec2 prevUv = (prevClip.xy / max(1e-5, abs(prevClip.w))) * 0.5 + 0.5;

      if (prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0) {
        gl_FragColor = curr;
        return;
      }

      vec3 minCol = curr.rgb;
      vec3 maxCol = curr.rgb;
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec2 sUv = clamp(vUv + vec2(float(x), float(y)) * uTexelSize, vec2(0.0), vec2(1.0));
          vec3 sCol = texture2D(tDiffuse, sUv).rgb;
          minCol = min(minCol, sCol);
          maxCol = max(maxCol, sCol);
        }
      }

      vec3 hist = clamp(texture2D(tHistory, prevUv).rgb, minCol, maxCol);
      float velPx = length((vUv - prevUv) / max(vec2(1e-5), uTexelSize));
      float motionReject = clamp(1.0 - velPx * 0.015, 0.35, 1.0);
      float alpha = clamp(uTaaBlend * motionReject, 0.0, 0.94);
      gl_FragColor = vec4(mix(curr.rgb, hist, alpha), curr.a);
    }
  `,
};

/**
 * Fixed-capacity pool of PointLights & SpotLights driven by Clustered Forward+ culling results
 * to avoid per-frame Three.js GLSL shader recompilations when light counts change.
 */
export class DynamicLightPool {
  public readonly group: THREE.Group;
  private readonly pointLights: THREE.PointLight[] = [];
  private readonly spotLights: THREE.SpotLight[] = [];
  private readonly maxPoint: number;
  private readonly maxSpot: number;
  private readonly allowLocalShadows: boolean;

  constructor(isSoftwareGl: boolean) {
    this.group = new THREE.Group();
    this.group.name = '__DynamicLightPool';
    this.allowLocalShadows = !isSoftwareGl;
    this.maxPoint = isSoftwareGl ? 4 : 16;
    this.maxSpot = isSoftwareGl ? 2 : 8;

    for (let i = 0; i < this.maxPoint; i++) {
      const pl = new THREE.PointLight(0xffffff, 0, 10, 1.5);
      pl.visible = false;
      pl.castShadow = false;
      this.group.add(pl);
      this.pointLights.push(pl);
    }

    for (let i = 0; i < this.maxSpot; i++) {
      const sl = new THREE.SpotLight(0xffffff, 0, 16, Math.PI / 5, 0.4, 1.5);
      sl.visible = false;
      sl.castShadow = false;
      this.group.add(sl);
      this.group.add(sl.target);
      this.spotLights.push(sl);
    }
  }

  public syncFromCulled(activeLights: CulledLightEntry[]): void {
    let pIdx = 0;
    let sIdx = 0;
    let localShadowsUsed = 0;

    for (const entry of activeLights) {
      if (entry.kind === 'point' && pIdx < this.maxPoint) {
        const pl = this.pointLights[pIdx++];
        pl.visible = true;
        pl.position.set(entry.position[0], entry.position[1], entry.position[2]);
        pl.color.setRGB(entry.color[0], entry.color[1], entry.color[2], THREE.SRGBColorSpace);
        pl.intensity = entry.intensity;
        pl.distance = entry.range;
        const wantsPointShadow = this.allowLocalShadows && entry.castShadows && localShadowsUsed < 3;
        if (wantsPointShadow) {
          localShadowsUsed += 1;
          pl.castShadow = true;
          pl.shadow.camera.near = 0.25;
          pl.shadow.camera.far = Math.max(2, entry.range);
          pl.shadow.camera.updateProjectionMatrix();
          pl.shadow.bias = -Math.max(0.0005, entry.shadowBias);
          pl.shadow.normalBias = 0.025;
          pl.shadow.radius = 1.5 + entry.shadowSoftness * 2.5;
          const pRes = Math.max(256, Math.min(512, entry.shadowResolution || 512));
          if (pl.shadow.mapSize.x !== pRes) {
            pl.shadow.mapSize.set(pRes, pRes);
            if (pl.shadow.map) {
              pl.shadow.map.dispose();
              pl.shadow.map = null;
            }
          }
        } else {
          pl.castShadow = false;
        }
      } else if (entry.kind === 'spot' && sIdx < this.maxSpot) {
        const sl = this.spotLights[sIdx++];
        sl.visible = true;
        sl.position.set(entry.position[0], entry.position[1], entry.position[2]);
        sl.target.position.set(
          entry.position[0] + entry.direction[0] * 4,
          entry.position[1] + entry.direction[1] * 4,
          entry.position[2] + entry.direction[2] * 4,
        );
        sl.target.updateMatrixWorld();
        sl.color.setRGB(entry.color[0], entry.color[1], entry.color[2], THREE.SRGBColorSpace);
        sl.intensity = entry.intensity;
        sl.distance = entry.range;
        const outerRad = Math.max(0.05, Math.min(Math.PI * 0.48, entry.outerConeDeg * DEG_TO_RAD));
        sl.angle = outerRad;
        sl.penumbra = Math.max(
          0.02,
          Math.min(1, 1 - entry.innerConeDeg / Math.max(1, entry.outerConeDeg)),
        );

        const wantsShadow = this.allowLocalShadows && entry.castShadows && localShadowsUsed < 3;
        if (wantsShadow) {
          localShadowsUsed += 1;
          sl.castShadow = true;
          sl.shadow.camera.near = Math.max(0.25, entry.range * 0.015);
          sl.shadow.camera.far = Math.max(2, entry.range);
          sl.shadow.camera.updateProjectionMatrix();
          sl.shadow.bias = -Math.max(0.00025, entry.shadowBias);
          sl.shadow.normalBias = Math.max(0.015, entry.shadowBias * 30);
          sl.shadow.radius = 1.2 + entry.shadowSoftness * 2.5;
          const targetRes = Math.max(256, Math.min(1024, entry.shadowResolution || 512));
          if (sl.shadow.mapSize.x !== targetRes) {
            sl.shadow.mapSize.set(targetRes, targetRes);
            if (sl.shadow.map) {
              sl.shadow.map.dispose();
              sl.shadow.map = null;
            }
          }
        } else {
          sl.castShadow = false;
        }
      }
    }

    for (let i = pIdx; i < this.maxPoint; i++) {
      this.pointLights[i].visible = false;
      this.pointLights[i].intensity = 0;
      this.pointLights[i].castShadow = false;
    }
    for (let i = sIdx; i < this.maxSpot; i++) {
      this.spotLights[i].visible = false;
      this.spotLights[i].intensity = 0;
      this.spotLights[i].castShadow = false;
    }
  }

  public dispose(): void {
    for (const pl of this.pointLights) {
      if (pl.shadow.map) pl.shadow.map.dispose();
      pl.dispose();
    }
    for (const sl of this.spotLights) {
      if (sl.shadow.map) sl.shadow.map.dispose();
      sl.dispose();
    }
    this.group.clear();
  }
}

/**
 * Renders non-intrusive Scene View visualization overlays:
 * - Light Range wireframe spheres & SpotLight cones
 * - Sun CSM Near/Far orthographic shadow frustum helpers
 * - LightProbe GI spheres & sky/ground bounce rings
 */
export class LightOverlayManager {
  public readonly group: THREE.Group;
  private readonly rangePool: THREE.LineSegments[] = [];
  private readonly conePool: THREE.LineSegments[] = [];
  private readonly probePool: THREE.Mesh[] = [];
  private readonly sphereEdgesGeo: THREE.EdgesGeometry;
  private readonly coneEdgesGeo: THREE.EdgesGeometry;
  private readonly probeGeo: THREE.SphereGeometry;
  private readonly nearHelper: THREE.CameraHelper;
  private readonly farHelper: THREE.CameraHelper;

  constructor(nearSun: THREE.DirectionalLight, farSun: THREE.DirectionalLight) {
    this.group = new THREE.Group();
    this.group.name = '__LightGizmoOverlays';

    const unitSphere = new THREE.SphereGeometry(1, 16, 10);
    this.sphereEdgesGeo = new THREE.EdgesGeometry(unitSphere);
    unitSphere.dispose();

    const unitCone = new THREE.ConeGeometry(1, 1, 16, 1, true);
    unitCone.translate(0, -0.5, 0);
    unitCone.rotateX(Math.PI / 2); // Orient tip at origin pointing along -Z
    this.coneEdgesGeo = new THREE.EdgesGeometry(unitCone);
    unitCone.dispose();

    this.probeGeo = new THREE.SphereGeometry(0.32, 14, 10);

    this.nearHelper = new THREE.CameraHelper(nearSun.shadow.camera);
    this.nearHelper.raycast = () => {};
    this.nearHelper.visible = false;
    this.group.add(this.nearHelper);

    this.farHelper = new THREE.CameraHelper(farSun.shadow.camera);
    this.farHelper.raycast = () => {};
    this.farHelper.visible = false;
    this.group.add(this.farHelper);
  }

  private getRangeLine(idx: number): THREE.LineSegments {
    while (this.rangePool.length <= idx) {
      const mat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      });
      const line = new THREE.LineSegments(this.sphereEdgesGeo, mat);
      line.raycast = () => {};
      this.group.add(line);
      this.rangePool.push(line);
    }
    return this.rangePool[idx];
  }

  private getConeLine(idx: number): THREE.LineSegments {
    while (this.conePool.length <= idx) {
      const mat = new THREE.LineBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      });
      const line = new THREE.LineSegments(this.coneEdgesGeo, mat);
      line.raycast = () => {};
      this.group.add(line);
      this.conePool.push(line);
    }
    return this.conePool[idx];
  }

  private getProbeMesh(idx: number): THREE.Mesh {
    while (this.probePool.length <= idx) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x60a5fa,
        wireframe: true,
        transparent: true,
        opacity: 0.72,
      });
      const mesh = new THREE.Mesh(this.probeGeo, mat);
      mesh.raycast = () => {};
      this.group.add(mesh);
      this.probePool.push(mesh);
    }
    return this.probePool[idx];
  }

  public sync(
    entities: EntityData[],
    flags: OverlayVisibilityFlags,
    hideAll: boolean,
  ): void {
    this.group.visible = !hideAll;
    if (hideAll) return;

    this.nearHelper.visible = flags.showShadowFrustums;
    this.farHelper.visible = flags.showShadowFrustums;
    if (flags.showShadowFrustums) {
      this.nearHelper.update();
      this.farHelper.update();
    }

    let rangeIdx = 0;
    let coneIdx = 0;
    let probeIdx = 0;

    for (const ent of entities) {
      if (!ent.active) continue;

      if (flags.showLightRanges && ent.pointLight?.enabled) {
        const line = this.getRangeLine(rangeIdx++);
        line.visible = true;
        line.position.set(
          ent.transform.position[0],
          ent.transform.position[1],
          ent.transform.position[2],
        );
        const r = Math.max(0.5, ent.pointLight.range);
        line.scale.set(r, r, r);
        (line.material as THREE.LineBasicMaterial).color.setRGB(
          ent.pointLight.color[0],
          ent.pointLight.color[1],
          ent.pointLight.color[2],
          THREE.SRGBColorSpace,
        );
      }

      if (flags.showLightRanges && ent.spotLight?.enabled) {
        const cone = this.getConeLine(coneIdx++);
        cone.visible = true;
        cone.position.set(
          ent.transform.position[0],
          ent.transform.position[1],
          ent.transform.position[2],
        );
        cone.rotation.set(
          ent.transform.rotation[0] * DEG_TO_RAD,
          ent.transform.rotation[1] * DEG_TO_RAD,
          ent.transform.rotation[2] * DEG_TO_RAD,
          'XYZ',
        );
        const r = Math.max(0.5, ent.spotLight.range);
        const radiusAtEnd = Math.tan(Math.min(82, ent.spotLight.outerConeDeg) * DEG_TO_RAD) * r;
        cone.scale.set(radiusAtEnd, radiusAtEnd, r);
        (cone.material as THREE.LineBasicMaterial).color.setRGB(
          ent.spotLight.color[0],
          ent.spotLight.color[1],
          ent.spotLight.color[2],
          THREE.SRGBColorSpace,
        );
      }

      if (flags.showProbeGrid && ent.lightProbe?.enabled) {
        const mesh = this.getProbeMesh(probeIdx++);
        mesh.visible = true;
        mesh.position.set(
          ent.transform.position[0],
          ent.transform.position[1],
          ent.transform.position[2],
        );
        (mesh.material as THREE.MeshBasicMaterial).color.setRGB(
          ent.lightProbe.skyTint[0],
          ent.lightProbe.skyTint[1],
          ent.lightProbe.skyTint[2],
          THREE.SRGBColorSpace,
        );
        if (flags.showLightRanges) {
          const pRange = this.getRangeLine(rangeIdx++);
          pRange.visible = true;
          pRange.position.copy(mesh.position);
          const pr = Math.max(1, ent.lightProbe.range);
          pRange.scale.set(pr, pr, pr);
          (pRange.material as THREE.LineBasicMaterial).color.setRGB(
            ent.lightProbe.skyTint[0],
            ent.lightProbe.skyTint[1],
            ent.lightProbe.skyTint[2],
            THREE.SRGBColorSpace,
          );
        }
      }
      if (flags.showAudioZones && ent.audioReverbZone?.enabled) {
        const inner = this.getRangeLine(rangeIdx++);
        inner.visible = true;
        inner.position.set(
          ent.transform.position[0],
          ent.transform.position[1],
          ent.transform.position[2],
        );
        const minR = Math.max(0.25, ent.audioReverbZone.minDistance);
        inner.scale.set(minR, minR, minR);
        (inner.material as THREE.LineBasicMaterial).color.setHex(0xa78bfa);

        const outer = this.getRangeLine(rangeIdx++);
        outer.visible = true;
        outer.position.copy(inner.position);
        const maxR = Math.max(minR + 0.5, ent.audioReverbZone.maxDistance);
        outer.scale.set(maxR, maxR, maxR);
        (outer.material as THREE.LineBasicMaterial).color.setHex(0x6366f1);
      }

      if (flags.showAudioZones && ent.audioSource?.enabled && ent.audioSource.spatial3D) {
        const srcRing = this.getRangeLine(rangeIdx++);
        srcRing.visible = true;
        srcRing.position.set(
          ent.transform.position[0],
          ent.transform.position[1],
          ent.transform.position[2],
        );
        const maxD = Math.max(1, ent.audioSource.maxDistance ?? 28);
        srcRing.scale.set(maxD, maxD, maxD);
        (srcRing.material as THREE.LineBasicMaterial).color.setHex(0x34d399);
      }
    }

    for (let i = rangeIdx; i < this.rangePool.length; i++) this.rangePool[i].visible = false;
    for (let i = coneIdx; i < this.conePool.length; i++) this.conePool[i].visible = false;
    for (let i = probeIdx; i < this.probePool.length; i++) this.probePool[i].visible = false;
  }

  public dispose(): void {
    for (const l of this.rangePool) (l.material as THREE.Material).dispose();
    for (const c of this.conePool) (c.material as THREE.Material).dispose();
    for (const p of this.probePool) (p.material as THREE.Material).dispose();
    this.sphereEdgesGeo.dispose();
    this.coneEdgesGeo.dispose();
    this.probeGeo.dispose();
    this.nearHelper.dispose();
    this.farHelper.dispose();
    this.group.clear();
  }
}

export class CollaboratorOverlayManager {
  public readonly group: THREE.Group;
  private readonly ringGeo: THREE.RingGeometry;
  private readonly pinGeo: THREE.ConeGeometry;
  private readonly cursorPool: { root: THREE.Group; ring: THREE.Mesh; pin: THREE.Mesh }[] = [];

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__CollaboratorCursors';
    this.ringGeo = new THREE.RingGeometry(0.28, 0.36, 24);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.pinGeo = new THREE.ConeGeometry(0.11, 0.36, 10);
    this.pinGeo.rotateX(Math.PI);
    this.pinGeo.translate(0, 0.34, 0);
  }

  private getSlot(idx: number) {
    while (this.cursorPool.length <= idx) {
      const root = new THREE.Group();
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        depthTest: false,
      });
      const pinMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.92,
      });
      const ring = new THREE.Mesh(this.ringGeo, ringMat);
      const pin = new THREE.Mesh(this.pinGeo, pinMat);
      ring.raycast = () => {};
      pin.raycast = () => {};
      root.add(ring);
      root.add(pin);
      root.visible = false;
      this.group.add(root);
      this.cursorPool.push({ root, ring, pin });
    }
    return this.cursorPool[idx];
  }

  public sync(
    peers: CollaboratorPeer[] | undefined,
    localClientId: string | undefined,
    entities: EntityData[],
    hideAll: boolean,
  ): void {
    this.group.visible = !hideAll;
    if (hideAll || !peers || peers.length === 0) {
      for (const slot of this.cursorPool) slot.root.visible = false;
      return;
    }

    let idx = 0;
    for (const peer of peers) {
      if (localClientId && peer.clientId === localClientId) continue;
      let targetPos: Vec3 | null = peer.cursorWorldPos ?? null;
      if (!targetPos && peer.selectedEntityId) {
        const ent = entities.find((e) => e.id === peer.selectedEntityId);
        if (ent) targetPos = ent.transform.position;
      }
      if (!targetPos) continue;

      const slot = this.getSlot(idx++);
      slot.root.visible = true;
      slot.root.position.set(targetPos[0], targetPos[1] + 0.04, targetPos[2]);
      (slot.ring.material as THREE.MeshBasicMaterial).color.set(peer.color || '#38BDF8');
      (slot.pin.material as THREE.MeshBasicMaterial).color.set(peer.color || '#38BDF8');
    }

    for (let i = idx; i < this.cursorPool.length; i++) {
      this.cursorPool[i].root.visible = false;
    }
  }

  public dispose(): void {
    for (const slot of this.cursorPool) {
      (slot.ring.material as THREE.Material).dispose();
      (slot.pin.material as THREE.Material).dispose();
    }
    this.ringGeo.dispose();
    this.pinGeo.dispose();
    this.group.clear();
  }
}

export class PostProcessVolumeOverlayManager {
  public readonly group: THREE.Group;
  private readonly boxEdgesGeo: THREE.EdgesGeometry;
  private readonly sphereEdgesGeo: THREE.EdgesGeometry;
  private readonly boxPool: THREE.LineSegments[] = [];
  private readonly spherePool: THREE.LineSegments[] = [];

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__PostProcessVolumeOverlays';
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.boxEdgesGeo = new THREE.EdgesGeometry(box);
    box.dispose();
    const sph = new THREE.SphereGeometry(1, 18, 12);
    this.sphereEdgesGeo = new THREE.EdgesGeometry(sph);
    sph.dispose();
  }

  private getBox(idx: number): THREE.LineSegments {
    while (this.boxPool.length <= idx) {
      const mat = new THREE.LineBasicMaterial({
        color: 0xa855f7,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const seg = new THREE.LineSegments(this.boxEdgesGeo, mat);
      seg.raycast = () => {};
      this.group.add(seg);
      this.boxPool.push(seg);
    }
    return this.boxPool[idx];
  }

  private getSphere(idx: number): THREE.LineSegments {
    while (this.spherePool.length <= idx) {
      const mat = new THREE.LineBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      const seg = new THREE.LineSegments(this.sphereEdgesGeo, mat);
      seg.raycast = () => {};
      this.group.add(seg);
      this.spherePool.push(seg);
    }
    return this.spherePool[idx];
  }

  public sync(entities: EntityData[], activeVolumeIds: string[], visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    const activeSet = new Set(activeVolumeIds);
    let bIdx = 0;
    let sIdx = 0;

    for (const ent of entities) {
      const v = ent.postProcessVolume;
      if (!ent.active || !v || !v.enabled || v.isGlobal) continue;
      const isLit = activeSet.has(ent.id);
      const sx = Math.max(0.25, Math.abs(v.size[0] * ent.transform.scale[0]));
      const sy = Math.max(0.25, Math.abs(v.size[1] * ent.transform.scale[1]));
      const sz = Math.max(0.25, Math.abs(v.size[2] * ent.transform.scale[2]));
      const blendPad = Math.max(0, v.blendDistance * 2);

      if (v.shape === 'Sphere') {
        const radius = Math.max(sx, sy, sz) * 0.5;
        const inner = this.getSphere(sIdx++);
        inner.visible = true;
        inner.position.set(ent.transform.position[0], ent.transform.position[1], ent.transform.position[2]);
        inner.scale.set(radius, radius, radius);
        (inner.material as THREE.LineBasicMaterial).color.setHex(isLit ? 0xf0abfc : 0xa855f7);
        (inner.material as THREE.LineBasicMaterial).opacity = isLit ? 0.92 : 0.65;

        if (v.blendDistance > 0.05) {
          const outer = this.getSphere(sIdx++);
          outer.visible = true;
          outer.position.copy(inner.position);
          const outerR = radius + v.blendDistance;
          outer.scale.set(outerR, outerR, outerR);
          (outer.material as THREE.LineBasicMaterial).color.setHex(0x818cf8);
          (outer.material as THREE.LineBasicMaterial).opacity = 0.34;
        }
      } else {
        const inner = this.getBox(bIdx++);
        inner.visible = true;
        inner.position.set(ent.transform.position[0], ent.transform.position[1], ent.transform.position[2]);
        inner.scale.set(sx, sy, sz);
        (inner.material as THREE.LineBasicMaterial).color.setHex(isLit ? 0xf0abfc : 0xa855f7);
        (inner.material as THREE.LineBasicMaterial).opacity = isLit ? 0.92 : 0.65;

        if (v.blendDistance > 0.05) {
          const outer = this.getBox(bIdx++);
          outer.visible = true;
          outer.position.copy(inner.position);
          outer.scale.set(sx + blendPad, sy + blendPad, sz + blendPad);
          (outer.material as THREE.LineBasicMaterial).color.setHex(0x818cf8);
          (outer.material as THREE.LineBasicMaterial).opacity = 0.32;
        }
      }
    }

    for (let i = bIdx; i < this.boxPool.length; i++) this.boxPool[i].visible = false;
    for (let i = sIdx; i < this.spherePool.length; i++) this.spherePool[i].visible = false;
  }

  public dispose(): void {
    for (const b of this.boxPool) (b.material as THREE.Material).dispose();
    for (const s of this.spherePool) (s.material as THREE.Material).dispose();
    this.boxEdgesGeo.dispose();
    this.sphereEdgesGeo.dispose();
    this.group.clear();
  }
}

export class VoxelGiOverlayManager {
  public readonly group: THREE.Group;
  private readonly instanced: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly colorHelper = new THREE.Color();
  private readonly maxInstances = 480;

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__VoxelGiOverlays';
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      wireframe: false,
      depthWrite: false,
    });
    this.instanced = new THREE.InstancedMesh(geo, mat, this.maxInstances);
    this.instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.instanced.raycast = () => {};
    this.instanced.count = 0;
    this.group.add(this.instanced);
  }

  public sync(cells: VoxelGiCell[], voxelSize: number, visible: boolean): void {
    this.group.visible = visible;
    if (!visible || cells.length === 0) {
      this.instanced.count = 0;
      return;
    }
    const count = Math.min(this.maxInstances, cells.length);
    const s = Math.max(0.25, voxelSize * 0.44);
    for (let i = 0; i < count; i++) {
      const cell = cells[i];
      this.dummy.position.set(cell.position[0], cell.position[1], cell.position[2]);
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      this.instanced.setMatrixAt(i, this.dummy.matrix);
      this.colorHelper.setRGB(
        Math.min(1, cell.color[0]),
        Math.min(1, cell.color[1]),
        Math.min(1, cell.color[2]),
      );
      this.instanced.setColorAt(i, this.colorHelper);
    }
    this.instanced.count = count;
    this.instanced.instanceMatrix.needsUpdate = true;
    if (this.instanced.instanceColor) this.instanced.instanceColor.needsUpdate = true;
  }

  public dispose(): void {
    this.instanced.geometry.dispose();
    (this.instanced.material as THREE.Material).dispose();
    this.group.clear();
  }
}

export interface DebugShapeCastRenderInfo {
  shape: ShapeCastKind;
  origin: Vec3;
  end: Vec3;
  hit: boolean;
  radius?: number;
  halfExtents?: Vec3;
  capsuleHeight?: number;
}

export class HitboxOverlayManager {
  public readonly group: THREE.Group;
  private readonly boxGeo: THREE.EdgesGeometry;
  private readonly sphereGeo: THREE.EdgesGeometry;
  private readonly wireframePool: THREE.LineSegments[] = [];
  private readonly shapeCastGroup: THREE.Group;
  private readonly shapeLine: THREE.Line;
  private readonly shapeStartWire: THREE.LineSegments;
  private readonly shapeEndWire: THREE.LineSegments;

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__HitboxOverlays';
    const b = new THREE.BoxGeometry(1, 1, 1);
    this.boxGeo = new THREE.EdgesGeometry(b);
    b.dispose();
    const s = new THREE.SphereGeometry(1, 14, 10);
    this.sphereGeo = new THREE.EdgesGeometry(s);
    s.dispose();

    this.shapeCastGroup = new THREE.Group();
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 1),
    ]);
    this.shapeLine = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 }),
    );
    this.shapeStartWire = new THREE.LineSegments(
      this.sphereGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 }),
    );
    this.shapeEndWire = new THREE.LineSegments(
      this.sphereGeo,
      new THREE.LineBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.95 }),
    );
    this.shapeLine.raycast = () => {};
    this.shapeStartWire.raycast = () => {};
    this.shapeEndWire.raycast = () => {};
    this.shapeCastGroup.add(this.shapeLine, this.shapeStartWire, this.shapeEndWire);
    this.shapeCastGroup.visible = false;
    this.group.add(this.shapeCastGroup);
  }

  private getSlot(idx: number, isSphere: boolean): THREE.LineSegments {
    while (this.wireframePool.length <= idx) {
      const seg = new THREE.LineSegments(
        isSphere ? this.sphereGeo : this.boxGeo,
        new THREE.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.85 }),
      );
      seg.raycast = () => {};
      this.group.add(seg);
      this.wireframePool.push(seg);
    }
    const seg = this.wireframePool[idx];
    const want = isSphere ? this.sphereGeo : this.boxGeo;
    if (seg.geometry !== want) seg.geometry = want;
    return seg;
  }

  public sync(
    entities: EntityData[],
    overlaps: HitboxOverlapEvent[],
    shapeCast: DebugShapeCastRenderInfo | null,
    visible: boolean,
  ): void {
    this.group.visible = visible || Boolean(shapeCast);
    let idx = 0;

    if (visible) {
      const collidingIds = new Set<string>();
      for (const o of overlaps) {
        collidingIds.add(o.attackerId);
        collidingIds.add(o.defenderId);
      }

      for (const ent of entities) {
        const hb = ent.hitbox;
        if (!ent.active || !hb || !hb.enabled) continue;
        const isSphere = hb.shape === 'Sphere';
        const seg = this.getSlot(idx++, isSphere);
        seg.visible = true;
        seg.position.set(
          ent.transform.position[0] + hb.offset[0],
          ent.transform.position[1] + hb.offset[1],
          ent.transform.position[2] + hb.offset[2],
        );
        if (isSphere) {
          const r = Math.max(0.1, hb.radius);
          seg.scale.set(r, r, r);
        } else {
          seg.scale.set(
            Math.max(0.1, hb.size?.[0] ?? 1.0),
            Math.max(0.1, hb.size?.[1] ?? 1.0),
            Math.max(0.1, hb.size?.[2] ?? 1.0),
          );
        }
        const hex = collidingIds.has(ent.id)
          ? 0xfacc15
          : hb.role === 'Hitbox'
          ? 0xf43f5e
          : 0x10b981;
        (seg.material as THREE.LineBasicMaterial).color.setHex(hex);
      }
    }

    for (let i = idx; i < this.wireframePool.length; i++) {
      this.wireframePool[i].visible = false;
    }

    if (shapeCast) {
      this.shapeCastGroup.visible = true;
      const posAttr = this.shapeLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.setXYZ(0, shapeCast.origin[0], shapeCast.origin[1], shapeCast.origin[2]);
      posAttr.setXYZ(1, shapeCast.end[0], shapeCast.end[1], shapeCast.end[2]);
      posAttr.needsUpdate = true;
      (this.shapeLine.material as THREE.LineBasicMaterial).color.setHex(
        shapeCast.hit ? 0xf97316 : 0x38bdf8,
      );

      const useBox = shapeCast.shape === 'Box';
      const targetGeo = useBox ? this.boxGeo : this.sphereGeo;
      if (this.shapeStartWire.geometry !== targetGeo) this.shapeStartWire.geometry = targetGeo;
      if (this.shapeEndWire.geometry !== targetGeo) this.shapeEndWire.geometry = targetGeo;

      if (shapeCast.shape === 'Ray') {
        this.shapeStartWire.visible = false;
        this.shapeEndWire.visible = true;
        this.shapeEndWire.position.set(shapeCast.end[0], shapeCast.end[1], shapeCast.end[2]);
        this.shapeEndWire.scale.set(0.12, 0.12, 0.12);
      } else if (useBox) {
        const he = shapeCast.halfExtents ?? [0.5, 0.5, 0.5];
        this.shapeStartWire.visible = true;
        this.shapeEndWire.visible = true;
        this.shapeStartWire.position.set(shapeCast.origin[0], shapeCast.origin[1], shapeCast.origin[2]);
        this.shapeStartWire.scale.set(he[0] * 2, he[1] * 2, he[2] * 2);
        this.shapeEndWire.position.set(shapeCast.end[0], shapeCast.end[1], shapeCast.end[2]);
        this.shapeEndWire.scale.set(he[0] * 2, he[1] * 2, he[2] * 2);
      } else {
        const r = Math.max(0.1, shapeCast.radius ?? 0.5);
        const hScale =
          shapeCast.shape === 'Capsule'
            ? Math.max(r, (shapeCast.capsuleHeight ?? 1.8) * 0.5)
            : r;
        this.shapeStartWire.visible = true;
        this.shapeEndWire.visible = true;
        this.shapeStartWire.position.set(shapeCast.origin[0], shapeCast.origin[1], shapeCast.origin[2]);
        this.shapeStartWire.scale.set(r, hScale, r);
        this.shapeEndWire.position.set(shapeCast.end[0], shapeCast.end[1], shapeCast.end[2]);
        this.shapeEndWire.scale.set(r, hScale, r);
      }
      (this.shapeEndWire.material as THREE.LineBasicMaterial).color.setHex(
        shapeCast.hit ? 0xfacc15 : 0x38bdf8,
      );
    } else {
      this.shapeCastGroup.visible = false;
    }
  }

  public dispose(): void {
    for (const s of this.wireframePool) (s.material as THREE.Material).dispose();
    this.boxGeo.dispose();
    this.sphereGeo.dispose();
    this.shapeLine.geometry.dispose();
    (this.shapeLine.material as THREE.Material).dispose();
    (this.shapeStartWire.material as THREE.Material).dispose();
    (this.shapeEndWire.material as THREE.Material).dispose();
    this.group.clear();
  }
}

export class NetcodeGhostOverlayManager {
  public readonly group: THREE.Group;
  private readonly boxGeo: THREE.EdgesGeometry;
  private readonly slots: Array<{
    predicted: THREE.LineSegments;
    server: THREE.LineSegments;
    tether: THREE.Line;
  }> = [];

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__NetcodeGhostOverlays';
    const b = new THREE.BoxGeometry(1, 1, 1);
    this.boxGeo = new THREE.EdgesGeometry(b);
    b.dispose();
  }

  private getSlot(idx: number) {
    while (this.slots.length <= idx) {
      const predicted = new THREE.LineSegments(
        this.boxGeo,
        new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85 }),
      );
      const server = new THREE.LineSegments(
        this.boxGeo,
        new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.9 }),
      );
      const tetherGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const tether = new THREE.Line(
        tetherGeo,
        new THREE.LineBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.72 }),
      );
      predicted.raycast = () => {};
      server.raycast = () => {};
      tether.raycast = () => {};
      this.group.add(predicted, server, tether);
      this.slots.push({ predicted, server, tether });
    }
    return this.slots[idx];
  }

  public sync(snapshots: NetEntitySnapshot[], entities: EntityData[], visible: boolean): void {
    this.group.visible = visible;
    if (!visible || snapshots.length === 0) {
      for (const s of this.slots) {
        s.predicted.visible = false;
        s.server.visible = false;
        s.tether.visible = false;
      }
      return;
    }

    let idx = 0;
    for (const snap of snapshots) {
      const ent = entities.find((e) => e.id === snap.entityId && e.active);
      const isRemotePeer = snap.entityId.startsWith('__remote_');
      if (!ent && !isRemotePeer) continue;
      const slot = this.getSlot(idx++);
      const sx = ent ? Math.max(0.4, ent.transform.scale[0] * 1.08) : 0.9;
      const sy = ent ? Math.max(0.4, ent.transform.scale[1] * 1.08) : 1.8;
      const sz = ent ? Math.max(0.4, ent.transform.scale[2] * 1.08) : 0.9;

      slot.predicted.visible = true;
      slot.predicted.position.set(snap.predictedPos[0], snap.predictedPos[1], snap.predictedPos[2]);
      slot.predicted.scale.set(sx, sy, sz);

      slot.server.visible = true;
      slot.server.position.set(snap.serverPos[0], snap.serverPos[1], snap.serverPos[2]);
      slot.server.scale.set(sx * 0.96, sy * 0.96, sz * 0.96);

      slot.tether.visible = snap.reconcileError > 0.01;
      if (slot.tether.visible) {
        const attr = slot.tether.geometry.getAttribute('position') as THREE.BufferAttribute;
        attr.setXYZ(0, snap.predictedPos[0], snap.predictedPos[1], snap.predictedPos[2]);
        attr.setXYZ(1, snap.serverPos[0], snap.serverPos[1], snap.serverPos[2]);
        attr.needsUpdate = true;
      }
    }

    for (let i = idx; i < this.slots.length; i++) {
      this.slots[i].predicted.visible = false;
      this.slots[i].server.visible = false;
      this.slots[i].tether.visible = false;
    }
  }

  public dispose(): void {
    for (const s of this.slots) {
      (s.predicted.material as THREE.Material).dispose();
      (s.server.material as THREE.Material).dispose();
      s.tether.geometry.dispose();
      (s.tether.material as THREE.Material).dispose();
    }
    this.boxGeo.dispose();
    this.group.clear();
  }
}

export class Fluid3DOverlayManager {
  public readonly group: THREE.Group;
  private readonly instanced: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly colorHelper = new THREE.Color();
  private readonly maxDroplets = 400;

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__Fluid3DDroplets';
    const geo = new THREE.SphereGeometry(1, 10, 8);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.14,
      metalness: 0.08,
      transparent: true,
      opacity: 0.86,
    });
    this.instanced = new THREE.InstancedMesh(geo, mat, this.maxDroplets);
    this.instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.instanced.raycast = () => {};
    this.instanced.count = 0;
    this.group.add(this.instanced);
  }

  public sync(particles: SphParticle[]): void {
    const count = Math.min(this.maxDroplets, particles.length);
    for (let i = 0; i < count; i++) {
      const p = particles[i];
      this.dummy.position.set(p.x, p.y, p.z);
      const r = Math.max(0.05, p.radius);
      this.dummy.scale.set(r, r, r);
      this.dummy.updateMatrix();
      this.instanced.setMatrixAt(i, this.dummy.matrix);
      this.colorHelper.setRGB(p.color[0], p.color[1], p.color[2]);
      this.instanced.setColorAt(i, this.colorHelper);
    }
    this.instanced.count = count;
    if (count > 0) {
      this.instanced.instanceMatrix.needsUpdate = true;
      if (this.instanced.instanceColor) this.instanced.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.instanced.geometry.dispose();
    (this.instanced.material as THREE.Material).dispose();
    this.group.clear();
  }
}

/**
 * Visualizes wireframe colliders (Box, Sphere, Capsule) color-coded by body state:
 * Active Dynamic (Emerald), Sleeping (Slate), Kinematic (Sky), Trigger/Sensor (Amber), Static (Indigo/Slate).
 */
export class WireframeColliderOverlayManager {
  public readonly group: THREE.Group;
  private readonly boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly sphereGeo = new THREE.SphereGeometry(1, 12, 8);
  private readonly cylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
  private readonly activeMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    wireframe: true,
    transparent: true,
    opacity: 0.85,
  });
  private readonly sleepingMat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    wireframe: true,
    transparent: true,
    opacity: 0.6,
  });
  private readonly kinematicMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    wireframe: true,
    transparent: true,
    opacity: 0.82,
  });
  private readonly sensorMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    wireframe: true,
    transparent: true,
    opacity: 0.78,
  });
  private readonly staticMat = new THREE.MeshBasicMaterial({
    color: 0x64748b,
    wireframe: true,
    transparent: true,
    opacity: 0.55,
  });
  private pool: THREE.Mesh[] = [];

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__WireframeColliders';
  }

  public sync(entities: EntityData[], visible: boolean, sleepingEntityIds?: Set<string>): void {
    this.group.visible = visible;
    if (!visible) return;

    let idx = 0;
    for (const ent of entities) {
      if (!ent.active) continue;
      const col = ent.collider;
      const rb = ent.rigidbody;
      const cc = ent.characterController;
      const veh = ent.vehicle;

      if (!col?.enabled && !rb?.enabled && !cc?.enabled && !veh?.enabled) continue;
      if (ent.meshRenderer?.meshType === 'WaterPlane') continue;

      let geo: THREE.BufferGeometry = this.boxGeo;
      const shape = col?.shape ?? 'Box';
      if (shape === 'Sphere') geo = this.sphereGeo;
      else if (shape === 'Capsule') geo = this.cylinderGeo;

      let mesh = this.pool[idx];
      if (!mesh) {
        mesh = new THREE.Mesh(geo, this.activeMat);
        mesh.raycast = () => {};
        this.pool.push(mesh);
        this.group.add(mesh);
      }
      mesh.geometry = geo;

      const isTrigger = Boolean(col?.isTrigger || rb?.isTrigger);
      if (isTrigger) mesh.material = this.sensorMat;
      else if (rb?.enabled && rb.bodyType === 'Kinematic') mesh.material = this.kinematicMat;
      else if (rb?.enabled && rb.bodyType === 'Dynamic') {
        mesh.material = sleepingEntityIds?.has(ent.id) ? this.sleepingMat : this.activeMat;
      } else {
        mesh.material = this.staticMat;
      }
      mesh.visible = true;

      const scl = ent.transform.scale;
      const cOff = col?.center ?? [0, 0, 0];
      mesh.position.set(
        ent.transform.position[0] + cOff[0] * scl[0],
        ent.transform.position[1] + cOff[1] * scl[1],
        ent.transform.position[2] + cOff[2] * scl[2],
      );
      mesh.rotation.set(
        ent.transform.rotation[0] * DEG_TO_RAD,
        ent.transform.rotation[1] * DEG_TO_RAD,
        ent.transform.rotation[2] * DEG_TO_RAD,
        'XYZ',
      );
      if (shape === 'Sphere') {
        const r = Math.max(0.05, (col?.radius ?? 0.5) * Math.max(scl[0], scl[1], scl[2]));
        mesh.scale.set(r, r, r);
      } else if (shape === 'Capsule') {
        const r = Math.max(0.05, (col?.radius ?? 0.4) * Math.max(scl[0], scl[2]));
        const h = Math.max(r * 2, (col?.height ?? 1.8) * scl[1]);
        mesh.scale.set(r, h, r);
      } else {
        mesh.scale.set(
          Math.max(0.05, (col?.size?.[0] ?? 1) * scl[0]),
          Math.max(0.05, (col?.size?.[1] ?? 1) * scl[1]),
          Math.max(0.05, (col?.size?.[2] ?? 1) * scl[2]),
        );
      }
      idx++;
    }

    for (let i = idx; i < this.pool.length; i++) {
      this.pool[i].visible = false;
    }
  }

  public dispose(): void {
    this.boxGeo.dispose();
    this.sphereGeo.dispose();
    this.cylinderGeo.dispose();
    this.activeMat.dispose();
    this.sleepingMat.dispose();
    this.kinematicMat.dispose();
    this.sensorMat.dispose();
    this.staticMat.dispose();
    this.group.clear();
    this.pool = [];
  }
}

/**
 * Visualizes physics contact points, contact crosshairs, and impulse-scaled normal vectors.
 */
export class ContactNormalsOverlayManager {
  public readonly group: THREE.Group;
  private readonly linesGeo = new THREE.BufferGeometry();
  private readonly linesMat = new THREE.LineBasicMaterial({
    color: 0xf43f5e,
    transparent: true,
    opacity: 0.95,
  });
  private readonly lineMesh: THREE.LineSegments;
  private readonly maxContacts = 256;
  // 1 normal line + 2 crosshair segments per contact = 3 segments = 6 vertices
  private readonly posArray = new Float32Array(this.maxContacts * 6 * 3);

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__ContactNormals';
    this.linesGeo.setAttribute('position', new THREE.BufferAttribute(this.posArray, 3));
    this.lineMesh = new THREE.LineSegments(this.linesGeo, this.linesMat);
    this.lineMesh.raycast = () => {};
    this.group.add(this.lineMesh);
  }

  public sync(
    contacts: Array<{ point: Vec3; normal: Vec3; impulse?: number; depth?: number }>,
    visible: boolean,
  ): void {
    this.group.visible = visible;
    if (!visible || contacts.length === 0) {
      this.lineMesh.visible = false;
      return;
    }
    this.lineMesh.visible = true;
    const count = Math.min(this.maxContacts, contacts.length);
    let ptr = 0;
    for (let i = 0; i < count; i++) {
      const c = contacts[i];
      const px = c.point[0];
      const py = c.point[1];
      const pz = c.point[2];
      const nx = c.normal[0];
      const ny = c.normal[1];
      const nz = c.normal[2];
      const len = 0.6 + Math.min(0.8, (c.impulse ?? 0) * 0.08);
      const r = 0.08;

      // Normal vector
      this.posArray[ptr++] = px;
      this.posArray[ptr++] = py;
      this.posArray[ptr++] = pz;
      this.posArray[ptr++] = px + nx * len;
      this.posArray[ptr++] = py + ny * len;
      this.posArray[ptr++] = pz + nz * len;

      // Crosshair X
      this.posArray[ptr++] = px - r;
      this.posArray[ptr++] = py;
      this.posArray[ptr++] = pz;
      this.posArray[ptr++] = px + r;
      this.posArray[ptr++] = py;
      this.posArray[ptr++] = pz;

      // Crosshair Z
      this.posArray[ptr++] = px;
      this.posArray[ptr++] = py;
      this.posArray[ptr++] = pz - r;
      this.posArray[ptr++] = px;
      this.posArray[ptr++] = py;
      this.posArray[ptr++] = pz + r;
    }

    const posAttr = this.linesGeo.attributes.position as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
    this.linesGeo.setDrawRange(0, count * 6);
  }

  public dispose(): void {
    this.linesGeo.dispose();
    this.linesMat.dispose();
    this.group.clear();
  }
}

/**
 * Visualizes linear velocity vectors on dynamic physics bodies.
 */
export class PhysicsVelocityOverlayManager {
  public readonly group: THREE.Group;
  private readonly linesGeo = new THREE.BufferGeometry();
  private readonly linesMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.92,
  });
  private readonly lineMesh: THREE.LineSegments;
  private readonly maxBodies = 256;
  private readonly posArray = new Float32Array(this.maxBodies * 2 * 3);

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__PhysicsVelocities';
    this.linesGeo.setAttribute('position', new THREE.BufferAttribute(this.posArray, 3));
    this.lineMesh = new THREE.LineSegments(this.linesGeo, this.linesMat);
    this.lineMesh.raycast = () => {};
    this.group.add(this.lineMesh);
  }

  public sync(
    velocities: Array<{ position: Vec3; velocity: Vec3; sleeping?: boolean }>,
    visible: boolean,
  ): void {
    this.group.visible = visible;
    if (!visible || velocities.length === 0) {
      this.lineMesh.visible = false;
      return;
    }
    let ptr = 0;
    let drawn = 0;
    for (let i = 0; i < velocities.length && drawn < this.maxBodies; i++) {
      const v = velocities[i];
      const spd = Math.hypot(v.velocity[0], v.velocity[1], v.velocity[2]);
      if (spd < 0.03) continue;
      const scale = Math.min(4.0, Math.max(0.25, spd * 0.28)) / spd;
      this.posArray[ptr++] = v.position[0];
      this.posArray[ptr++] = v.position[1];
      this.posArray[ptr++] = v.position[2];
      this.posArray[ptr++] = v.position[0] + v.velocity[0] * scale;
      this.posArray[ptr++] = v.position[1] + v.velocity[1] * scale;
      this.posArray[ptr++] = v.position[2] + v.velocity[2] * scale;
      drawn++;
    }
    this.lineMesh.visible = drawn > 0;
    if (drawn > 0) {
      const posAttr = this.linesGeo.attributes.position as THREE.BufferAttribute;
      posAttr.needsUpdate = true;
      this.linesGeo.setDrawRange(0, drawn * 2);
    }
  }

  public dispose(): void {
    this.linesGeo.dispose();
    this.linesMat.dispose();
    this.group.clear();
  }
}

/**
 * Visualizes baked NavMesh polygon regions and 3D Off-Mesh Link parabolic jump/ladder arcs.
 */
export class NavMeshOverlayManager {
  public readonly group: THREE.Group;
  private readonly polyMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private readonly edgeMat = new THREE.LineBasicMaterial({
    color: 0x06b6d4,
    transparent: true,
    opacity: 0.85,
  });
  private readonly linkMat = new THREE.LineBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.95,
  });
  private polyMeshes: THREE.Mesh[] = [];
  private edgeLines: THREE.LineSegments[] = [];
  private linkLines: THREE.Line[] = [];

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__NavMeshAndLinks';
  }

  public sync(navMesh: NavMeshBakeData | undefined, visible: boolean): void {
    this.group.visible = visible;
    if (!visible || !navMesh) {
      for (const m of this.polyMeshes) m.visible = false;
      for (const e of this.edgeLines) e.visible = false;
      for (const l of this.linkLines) l.visible = false;
      return;
    }

    const polygons = navMesh.polygons ?? [];
    let pIdx = 0;
    for (const poly of polygons) {
      let mesh = this.polyMeshes[pIdx];
      let edge = this.edgeLines[pIdx];

      const w = Math.max(0.1, poly.maxX - poly.minX);
      const d = Math.max(0.1, poly.maxZ - poly.minZ);
      const y = poly.avgY + 0.05;

      if (!mesh) {
        const geo = new THREE.PlaneGeometry(1, 1);
        geo.rotateX(-Math.PI / 2);
        mesh = new THREE.Mesh(geo, this.polyMat);
        this.polyMeshes.push(mesh);
        this.group.add(mesh);

        const edgesGeo = new THREE.EdgesGeometry(geo);
        edge = new THREE.LineSegments(edgesGeo, this.edgeMat);
        this.edgeLines.push(edge);
        this.group.add(edge);
      }

      mesh.visible = true;
      mesh.position.set(poly.cx, y, poly.cz);
      mesh.scale.set(w, 1, d);

      edge = this.edgeLines[pIdx];
      if (edge) {
        edge.visible = true;
        edge.position.copy(mesh.position);
        edge.scale.copy(mesh.scale);
      }
      pIdx++;
    }

    for (let i = pIdx; i < this.polyMeshes.length; i++) {
      this.polyMeshes[i].visible = false;
      if (this.edgeLines[i]) this.edgeLines[i].visible = false;
    }

    // Off-Mesh Links: parabolic arcs
    const links = navMesh.offMeshLinks ?? [];
    let lIdx = 0;
    for (const link of links) {
      let line = this.linkLines[lIdx];
      const sx = link.start[0];
      const sy = link.start[1];
      const sz = link.start[2];
      const ex = link.end[0];
      const ey = link.end[1];
      const ez = link.end[2];

      const arcPoints: THREE.Vector3[] = [];
      const segments = 12;
      const peakY = Math.max(sy, ey) + 1.2;

      for (let s = 0; s <= segments; s++) {
        const t = s / segments;
        const x = sx + (ex - sx) * t;
        const z = sz + (ez - sz) * t;
        const linearY = sy + (ey - sy) * t;
        const arcY = linearY + Math.sin(t * Math.PI) * (peakY - linearY);
        arcPoints.push(new THREE.Vector3(x, arcY, z));
      }

      if (!line) {
        const geo = new THREE.BufferGeometry().setFromPoints(arcPoints);
        line = new THREE.Line(geo, this.linkMat);
        this.linkLines.push(line);
        this.group.add(line);
      } else {
        line.geometry.dispose();
        line.geometry = new THREE.BufferGeometry().setFromPoints(arcPoints);
        line.visible = true;
      }
      lIdx++;
    }

    for (let i = lIdx; i < this.linkLines.length; i++) {
      this.linkLines[i].visible = false;
    }
  }

  public dispose(): void {
    for (const m of this.polyMeshes) {
      m.geometry.dispose();
    }
    for (const e of this.edgeLines) {
      e.geometry.dispose();
    }
    for (const l of this.linkLines) {
      l.geometry.dispose();
    }
    this.polyMat.dispose();
    this.edgeMat.dispose();
    this.linkMat.dispose();
    this.group.clear();
  }
}

/**
 * Visualizes 3D perception cones (view range & FOV angle) for AI / Enemy / NPC entities.
 */
export class AISightConeOverlayManager {
  public readonly group: THREE.Group;
  private readonly coneGeo: THREE.ConeGeometry;
  private readonly patrolMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    wireframe: true,
    transparent: true,
    opacity: 0.55,
  });
  private readonly suspiciousMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    wireframe: true,
    transparent: true,
    opacity: 0.72,
  });
  private readonly combatMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    wireframe: true,
    transparent: true,
    opacity: 0.85,
  });
  private readonly fleeMat = new THREE.MeshBasicMaterial({
    color: 0xa855f7,
    wireframe: true,
    transparent: true,
    opacity: 0.75,
  });
  private readonly pool: THREE.Mesh[] = [];

  constructor() {
    this.group = new THREE.Group();
    this.group.name = '__AISightCones';
    // Cone pointing along +Z, origin at apex
    this.coneGeo = new THREE.ConeGeometry(0.5, 1, 16, 1, true);
    this.coneGeo.rotateX(-Math.PI / 2);
    this.coneGeo.translate(0, 0, 0.5);
  }

  public sync(entities: EntityData[], visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;

    let idx = 0;
    for (const ent of entities) {
      if (!ent.active) continue;
      const isAI =
        ent.tag === 'Enemy' ||
        ent.tag === 'AI' ||
        ent.tag === 'NPC' ||
        Boolean(ent.aiBrain?.enabled) ||
        Boolean(ent.behaviorTree) ||
        /^AI|^Enemy|^NPC/i.test(ent.name);

      if (!isAI) continue;

      const alert = ent.aiBrain?.alertState ?? 'Patrol';
      const targetMat =
        alert === 'Combat'
          ? this.combatMat
          : alert === 'Suspicious'
          ? this.suspiciousMat
          : alert === 'Flee'
          ? this.fleeMat
          : this.patrolMat;

      let mesh = this.pool[idx];
      if (!mesh) {
        mesh = new THREE.Mesh(this.coneGeo, targetMat);
        this.pool.push(mesh);
        this.group.add(mesh);
      } else if (mesh.material !== targetMat) {
        mesh.material = targetMat;
      }
      mesh.visible = true;

      const fovDeg = Math.max(15, Math.min(165, ent.aiBrain?.sightFovDeg ?? 65));
      const fovAngleRad = fovDeg * DEG_TO_RAD;
      const sightRadius = Math.max(2, ent.aiBrain?.sightRange ?? 8.0);
      const coneBaseRadius = Math.tan(fovAngleRad / 2) * sightRadius;

      mesh.position.set(ent.transform.position[0], ent.transform.position[1] + 0.8, ent.transform.position[2]);
      mesh.rotation.set(
        ent.transform.rotation[0] * DEG_TO_RAD,
        ent.transform.rotation[1] * DEG_TO_RAD,
        ent.transform.rotation[2] * DEG_TO_RAD,
        'XYZ',
      );
      mesh.scale.set(coneBaseRadius * 2, coneBaseRadius * 2, sightRadius);
      idx++;
    }

    for (let i = idx; i < this.pool.length; i++) {
      this.pool[i].visible = false;
    }
  }

  public dispose(): void {
    this.coneGeo.dispose();
    this.patrolMat.dispose();
    this.suspiciousMat.dispose();
    this.combatMat.dispose();
    this.fleeMat.dispose();
    this.group.clear();
    this.pool.length = 0;
  }
}

/**
 * Visualizes Joint anchors, tethers to connected entities, Hinge rotation axes, and angle limit arcs.
 */
export class JointConstraintOverlayManager {
  public readonly group = new THREE.Group();
  private readonly anchorGeo = new THREE.SphereGeometry(0.11, 10, 8);
  private readonly anchorMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  private readonly anchorPool: THREE.Mesh[] = [];

  private readonly maxTethers = 128;
  private readonly tetherPositions = new Float32Array(128 * 2 * 3);
  private readonly tetherGeo = new THREE.BufferGeometry();
  private readonly tetherMat = new THREE.LineBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.9,
  });
  private readonly tetherLines: THREE.LineSegments;

  private readonly maxAxes = 128;
  private readonly axisPositions = new Float32Array(128 * 2 * 3);
  private readonly axisGeo = new THREE.BufferGeometry();
  private readonly axisMat = new THREE.LineBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.95,
  });
  private readonly axisLines: THREE.LineSegments;

  private readonly arcMat = new THREE.LineBasicMaterial({
    color: 0xa855f7,
    transparent: true,
    opacity: 0.85,
  });
  private readonly arcPool: Array<{ line: THREE.Line; positions: Float32Array }> = [];
  private readonly tmpDirA = new THREE.Vector3();
  private readonly tmpDirB = new THREE.Vector3();
  private readonly tmpAxis = new THREE.Vector3();

  constructor() {
    this.group.name = '__JointConstraintGizmos';
    this.tetherGeo.setAttribute('position', new THREE.BufferAttribute(this.tetherPositions, 3));
    this.tetherLines = new THREE.LineSegments(this.tetherGeo, this.tetherMat);
    this.tetherLines.frustumCulled = false;
    this.group.add(this.tetherLines);

    this.axisGeo.setAttribute('position', new THREE.BufferAttribute(this.axisPositions, 3));
    this.axisLines = new THREE.LineSegments(this.axisGeo, this.axisMat);
    this.axisLines.frustumCulled = false;
    this.group.add(this.axisLines);
  }

  public sync(entities: EntityData[], showAll: boolean, selectedId: string | null): void {
    const byId = new Map<string, EntityData>();
    for (const e of entities) byId.set(e.id, e);

    let anchorCount = 0;
    let tetherCount = 0;
    let axisCount = 0;
    let arcCount = 0;

    for (const ent of entities) {
      if (!ent.active || !ent.joint?.enabled) continue;
      if (!showAll && ent.id !== selectedId && ent.joint.connectedEntityId !== selectedId) continue;

      const j = ent.joint;
      const anchor = j.anchor ?? [0, 0, 0];
      const target = j.connectedEntityId ? byId.get(j.connectedEntityId) : undefined;
      const anchorX = (target ? target.transform.position[0] : ent.transform.position[0]) + anchor[0];
      const anchorY = (target ? target.transform.position[1] : ent.transform.position[1]) + anchor[1];
      const anchorZ = (target ? target.transform.position[2] : ent.transform.position[2]) + anchor[2];

      let sphere = this.anchorPool[anchorCount];
      if (!sphere) {
        sphere = new THREE.Mesh(this.anchorGeo, this.anchorMat);
        this.anchorPool.push(sphere);
        this.group.add(sphere);
      }
      sphere.visible = true;
      sphere.position.set(anchorX, anchorY, anchorZ);
      anchorCount++;

      if (tetherCount < this.maxTethers) {
        const ptr = tetherCount * 6;
        this.tetherPositions[ptr] = ent.transform.position[0];
        this.tetherPositions[ptr + 1] = ent.transform.position[1];
        this.tetherPositions[ptr + 2] = ent.transform.position[2];
        this.tetherPositions[ptr + 3] = anchorX;
        this.tetherPositions[ptr + 4] = anchorY;
        this.tetherPositions[ptr + 5] = anchorZ;
        tetherCount++;
      }

      if (j.jointType === 'Hinge' && axisCount < this.maxAxes) {
        const ax = j.axis ?? [0, 1, 0];
        this.tmpAxis.set(ax[0], ax[1], ax[2]);
        if (this.tmpAxis.lengthSq() < 1e-4) this.tmpAxis.set(0, 1, 0);
        this.tmpAxis.normalize();

        const ptr = axisCount * 6;
        this.axisPositions[ptr] = anchorX - this.tmpAxis.x * 0.75;
        this.axisPositions[ptr + 1] = anchorY - this.tmpAxis.y * 0.75;
        this.axisPositions[ptr + 2] = anchorZ - this.tmpAxis.z * 0.75;
        this.axisPositions[ptr + 3] = anchorX + this.tmpAxis.x * 0.75;
        this.axisPositions[ptr + 4] = anchorY + this.tmpAxis.y * 0.75;
        this.axisPositions[ptr + 5] = anchorZ + this.tmpAxis.z * 0.75;
        axisCount++;

        const minDeg = j.minAngleDeg ?? -90;
        const maxDeg = j.maxAngleDeg ?? 90;
        if (maxDeg > minDeg) {
          let arcObj = this.arcPool[arcCount];
          const segs = 16;
          if (!arcObj) {
            const positions = new Float32Array((segs + 3) * 3);
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            const line = new THREE.Line(geo, this.arcMat);
            line.frustumCulled = false;
            arcObj = { line, positions };
            this.arcPool.push(arcObj);
            this.group.add(line);
          }
          arcObj.line.visible = true;
          // Construct tangent basis orthogonal to hinge axis
          if (Math.abs(this.tmpAxis.y) < 0.9) this.tmpDirA.set(0, 1, 0);
          else this.tmpDirA.set(1, 0, 0);
          this.tmpDirB.crossVectors(this.tmpAxis, this.tmpDirA).normalize();
          this.tmpDirA.crossVectors(this.tmpDirB, this.tmpAxis).normalize();

          const r = 0.68;
          const pos = arcObj.positions;
          pos[0] = anchorX;
          pos[1] = anchorY;
          pos[2] = anchorZ;
          for (let s = 0; s <= segs; s++) {
            const ang = (minDeg + ((maxDeg - minDeg) * s) / segs) * DEG_TO_RAD;
            const c = Math.cos(ang) * r;
            const sn = Math.sin(ang) * r;
            const pIdx = (s + 1) * 3;
            pos[pIdx] = anchorX + this.tmpDirA.x * c + this.tmpDirB.x * sn;
            pos[pIdx + 1] = anchorY + this.tmpDirA.y * c + this.tmpDirB.y * sn;
            pos[pIdx + 2] = anchorZ + this.tmpDirA.z * c + this.tmpDirB.z * sn;
          }
          const endIdx = (segs + 2) * 3;
          pos[endIdx] = anchorX;
          pos[endIdx + 1] = anchorY;
          pos[endIdx + 2] = anchorZ;
          (arcObj.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
          arcCount++;
        }
      }
    }

    this.group.visible = anchorCount > 0;
    for (let i = anchorCount; i < this.anchorPool.length; i++) this.anchorPool[i].visible = false;
    for (let i = arcCount; i < this.arcPool.length; i++) this.arcPool[i].line.visible = false;
    this.tetherLines.visible = tetherCount > 0;
    if (tetherCount > 0) {
      (this.tetherGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.tetherGeo.setDrawRange(0, tetherCount * 2);
    }
    this.axisLines.visible = axisCount > 0;
    if (axisCount > 0) {
      (this.axisGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.axisGeo.setDrawRange(0, axisCount * 2);
    }
  }

  public dispose(): void {
    this.anchorGeo.dispose();
    this.anchorMat.dispose();
    this.tetherGeo.dispose();
    this.tetherMat.dispose();
    this.axisGeo.dispose();
    this.axisMat.dispose();
    this.arcMat.dispose();
    for (const a of this.arcPool) a.line.geometry.dispose();
    this.group.clear();
  }
}

/**
 * Emits instanced tire skidmarks & dust puffs during braking or hard drifting in Play Mode.
 */
export class VehicleSkidmarkOverlay {
  public readonly group = new THREE.Group();
  private readonly maxMarks = 220;
  private readonly markGeo = new THREE.PlaneGeometry(0.24, 0.52);
  private readonly markMat = new THREE.MeshBasicMaterial({
    color: 0x111318,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  private readonly markMesh: THREE.InstancedMesh;
  private markCursor = 0;
  private markCount = 0;

  private readonly maxDust = 80;
  private readonly dustGeo = new THREE.SphereGeometry(0.16, 6, 5);
  private readonly dustMat = new THREE.MeshBasicMaterial({
    color: 0xd6d3cd,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  private readonly dustMesh: THREE.InstancedMesh;
  private readonly dustAge = new Float32Array(80);
  private readonly dustPos = new Float32Array(80 * 3);
  private readonly dustVel = new Float32Array(80 * 3);
  private dustCursor = 0;
  private emitTimer = 0;
  private readonly dummy = new THREE.Object3D();

  constructor() {
    this.group.name = '__VehicleSkidAndDust';
    this.markGeo.rotateX(-Math.PI / 2);
    this.markMesh = new THREE.InstancedMesh(this.markGeo, this.markMat, this.maxMarks);
    this.markMesh.count = 0;
    this.markMesh.frustumCulled = false;
    this.group.add(this.markMesh);

    this.dustMesh = new THREE.InstancedMesh(this.dustGeo, this.dustMat, this.maxDust);
    this.dustMesh.count = 0;
    this.dustMesh.frustumCulled = false;
    this.group.add(this.dustMesh);
    for (let i = 0; i < this.maxDust; i++) this.dustAge[i] = 99;
  }

  public clear(): void {
    this.markCursor = 0;
    this.markCount = 0;
    this.markMesh.count = 0;
    this.dustCursor = 0;
    this.dustMesh.count = 0;
    for (let i = 0; i < this.maxDust; i++) this.dustAge[i] = 99;
  }

  public step(scene: { entities: EntityData[] }, _physics: PhysicsWorld, dt: number): void {
    this.emitTimer += dt;
    const shouldEmit = this.emitTimer >= 0.035;
    if (shouldEmit) this.emitTimer = 0;

    if (shouldEmit) {
      for (const ent of scene.entities) {
        if (!ent.active || !ent.vehicle?.enabled) continue;
        const v = ent.vehicle;
        const speedKmh = Math.abs(v.currentSpeedKmh ?? 0);
        const drifting =
          (Boolean(v.brakeActive) && speedKmh > 6) ||
          (Math.abs(v.steerInput ?? 0) > 0.35 && speedKmh > 14);
        if (!drifting || (v.groundedWheelCount ?? 1) <= 0) continue;

        const yawRad = ent.transform.rotation[1] * DEG_TO_RAD;
        const fwdX = Math.sin(yawRad);
        const fwdZ = Math.cos(yawRad);
        const rightX = Math.cos(yawRad);
        const rightZ = -Math.sin(yawRad);
        const halfTrack = Math.max(0.45, 0.45 * ent.transform.scale[0]);
        const rearZ = -Math.max(0.75, 0.72 * ent.transform.scale[2]);

        for (const side of [-1, 1]) {
          const wx = ent.transform.position[0] + rightX * halfTrack * side + fwdX * rearZ;
          const wz = ent.transform.position[2] + rightZ * halfTrack * side + fwdZ * rearZ;
          const groundY = terrainHeightAt(wx, wz, scene as never) + 0.035;

          this.dummy.position.set(wx, groundY, wz);
          this.dummy.rotation.set(0, yawRad, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          this.markMesh.setMatrixAt(this.markCursor, this.dummy.matrix);
          this.markCursor = (this.markCursor + 1) % this.maxMarks;
          this.markCount = Math.min(this.maxMarks, this.markCount + 1);

          const di = this.dustCursor;
          this.dustAge[di] = 0;
          this.dustPos[di * 3] = wx;
          this.dustPos[di * 3 + 1] = groundY + 0.12;
          this.dustPos[di * 3 + 2] = wz;
          this.dustVel[di * 3] = -fwdX * 0.9 + (Math.random() - 0.5) * 0.7;
          this.dustVel[di * 3 + 1] = 0.85 + Math.random() * 0.6;
          this.dustVel[di * 3 + 2] = -fwdZ * 0.9 + (Math.random() - 0.5) * 0.7;
          this.dustCursor = (this.dustCursor + 1) % this.maxDust;
        }
      }
      if (this.markCount > 0) {
        this.markMesh.count = this.markCount;
        this.markMesh.instanceMatrix.needsUpdate = true;
      }
    }

    let liveDust = 0;
    for (let i = 0; i < this.maxDust; i++) {
      if (this.dustAge[i] >= 0.75) continue;
      this.dustAge[i] += dt;
      if (this.dustAge[i] >= 0.75) continue;
      const p3 = i * 3;
      this.dustPos[p3] += this.dustVel[p3] * dt;
      this.dustPos[p3 + 1] += this.dustVel[p3 + 1] * dt;
      this.dustPos[p3 + 2] += this.dustVel[p3 + 2] * dt;
      const t = this.dustAge[i] / 0.75;
      const s = 0.7 + t * 2.1;
      this.dummy.position.set(this.dustPos[p3], this.dustPos[p3 + 1], this.dustPos[p3 + 2]);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(s, s * 0.8, s);
      this.dummy.updateMatrix();
      this.dustMesh.setMatrixAt(liveDust++, this.dummy.matrix);
    }
    this.dustMesh.count = liveDust;
    if (liveDust > 0) {
      this.dustMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.markGeo.dispose();
    this.markMat.dispose();
    this.dustGeo.dispose();
    this.dustMat.dispose();
    this.group.clear();
  }
}

/**
 * Zero-GC ballistic aim trajectory preview curve factoring wind & gravity.
 */
export class TrajectoryArcOverlay {
  public readonly group = new THREE.Group();
  private readonly steps = 30;
  private readonly positions = new Float32Array(30 * 3);
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat = new THREE.LineDashedMaterial({
    color: 0x38bdf8,
    dashSize: 0.35,
    gapSize: 0.2,
    transparent: true,
    opacity: 0.85,
  });
  private readonly line: THREE.Line;

  constructor() {
    this.group.name = '__BallisticsTrajectoryArc';
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.line = new THREE.Line(this.geo, this.mat);
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.group.add(this.line);
  }

  public sync(
    visible: boolean,
    origin: Vec3,
    velocity: Vec3,
    wind: Vec3,
    gravity = -9.81,
    dragCoeff = 0.025,
  ): void {
    this.line.visible = visible;
    if (!visible) return;

    let state = {
      position: [origin[0], origin[1], origin[2]] as Vec3,
      velocity: [velocity[0], velocity[1], velocity[2]] as Vec3,
      ageSec: 0,
    };
    this.positions[0] = state.position[0];
    this.positions[1] = state.position[1];
    this.positions[2] = state.position[2];

    for (let i = 1; i < this.steps; i++) {
      state = stepProjectileBallistics(state, wind, dragCoeff, gravity, 0.055);
      const p3 = i * 3;
      this.positions[p3] = state.position[0];
      this.positions[p3 + 1] = state.position[1];
      this.positions[p3 + 2] = state.position[2];
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.line.computeLineDistances();
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.group.clear();
  }
}

/**
 * Zero-GC pooled impact decals (up to 32 active) aligned to surface hit normals with radial scorch texture & TTL fade.
 */
export class ImpactDecalPool {
  public readonly group = new THREE.Group();
  private readonly maxDecals = 32;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly decalTex: THREE.CanvasTexture;
  private readonly slots: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshStandardMaterial;
    ageSec: number;
    ttlSec: number;
    active: boolean;
  }> = [];
  private cursor = 0;
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly tmpNormal = new THREE.Vector3();

  constructor() {
    this.group.name = '__ImpactDecalPool';
    this.quadGeo = new THREE.PlaneGeometry(1, 1);
    this.quadGeo.rotateX(-Math.PI / 2);

    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
      grad.addColorStop(0, 'rgba(18, 16, 14, 0.96)');
      grad.addColorStop(0.38, 'rgba(42, 34, 28, 0.82)');
      grad.addColorStop(0.72, 'rgba(28, 28, 32, 0.35)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
    }
    this.decalTex = new THREE.CanvasTexture(canvas);
    this.decalTex.colorSpace = THREE.SRGBColorSpace;

    for (let i = 0; i < this.maxDecals; i++) {
      const mat = new THREE.MeshStandardMaterial({
        map: this.decalTex,
        transparent: true,
        opacity: 0.9,
        roughness: 0.9,
        metalness: 0.05,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const mesh = new THREE.Mesh(this.quadGeo, mat);
      mesh.visible = false;
      mesh.raycast = () => {};
      this.group.add(mesh);
      this.slots.push({ mesh, mat, ageSec: 0, ttlSec: 8, active: false });
    }
  }

  public spawn(
    position: Vec3,
    normal: Vec3,
    radius = 0.65,
    tintHex = 0x2a2420,
    ttlSec = 8.0,
  ): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxDecals;

    this.tmpNormal.set(normal[0], normal[1], normal[2]);
    if (this.tmpNormal.lengthSq() < 1e-4) this.tmpNormal.set(0, 1, 0);
    else this.tmpNormal.normalize();

    slot.mesh.position.set(
      position[0] + this.tmpNormal.x * 0.025,
      position[1] + this.tmpNormal.y * 0.025,
      position[2] + this.tmpNormal.z * 0.025,
    );
    slot.mesh.quaternion.setFromUnitVectors(this.upAxis, this.tmpNormal);
    slot.mesh.rotateY(Math.random() * Math.PI * 2);
    const s = Math.max(0.25, radius * 2);
    slot.mesh.scale.set(s, 1, s);
    slot.mat.color.setHex(tintHex);
    slot.mat.opacity = 0.92;
    slot.ageSec = 0;
    slot.ttlSec = Math.max(1.5, ttlSec);
    slot.active = true;
    slot.mesh.visible = true;
  }

  public step(dt: number): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot.active) continue;
      slot.ageSec += dt;
      if (slot.ageSec >= slot.ttlSec) {
        slot.active = false;
        slot.mesh.visible = false;
      } else {
        const remain = slot.ttlSec - slot.ageSec;
        slot.mat.opacity = remain < 2.0 ? Math.max(0.02, (remain / 2.0) * 0.92) : 0.92;
      }
    }
  }

  public clear(): void {
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].active = false;
      this.slots[i].mesh.visible = false;
    }
  }

  public dispose(): void {
    for (const slot of this.slots) slot.mat.dispose();
    this.quadGeo.dispose();
    this.decalTex.dispose();
    this.group.clear();
  }
}

/**
 * Zero-GC Timeline Onion-Skinning & Motion Trajectory overlay for Edit-mode keyframe scrubbing.
 */
export class OnionSkinOverlayManager {
  public readonly group = new THREE.Group();
  private readonly ghostOffsets = [-0.5, -0.25, 0.25, 0.5];
  private readonly ghostGeo: THREE.BoxGeometry;
  private readonly ghostMeshes: THREE.Mesh[] = [];
  private readonly ghostMats: THREE.MeshBasicMaterial[] = [];
  private readonly trailSteps = 44;
  private readonly trailPositions: Float32Array;
  private readonly trailGeo: THREE.BufferGeometry;
  private readonly trailMat: THREE.LineBasicMaterial;
  private readonly trailLine: THREE.Line;

  constructor() {
    this.group.name = '__OnionSkinOverlay';
    this.ghostGeo = new THREE.BoxGeometry(1, 1, 1);

    for (let i = 0; i < this.ghostOffsets.length; i++) {
      const isPast = this.ghostOffsets[i] < 0;
      const mat = new THREE.MeshBasicMaterial({
        color: isPast ? 0x38bdf8 : 0xf59e0b,
        wireframe: true,
        transparent: true,
        opacity: Math.abs(this.ghostOffsets[i]) < 0.35 ? 0.45 : 0.24,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.ghostGeo, mat);
      mesh.visible = false;
      mesh.raycast = () => {};
      this.group.add(mesh);
      this.ghostMats.push(mat);
      this.ghostMeshes.push(mesh);
    }

    this.trailPositions = new Float32Array(this.trailSteps * 3);
    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    this.trailMat = new THREE.LineBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.trailLine = new THREE.Line(this.trailGeo, this.trailMat);
    this.trailLine.frustumCulled = false;
    this.trailLine.visible = false;
    this.trailLine.raycast = () => {};
    this.group.add(this.trailLine);
  }

  public sync(
    entity: EntityData | undefined | null,
    scrubTimeSec: number,
    visible: boolean,
  ): void {
    const keyframes = entity?.animator?.keyframes;
    if (!visible || !entity || !entity.animator?.enabled || !keyframes || keyframes.length < 2) {
      this.group.visible = false;
      this.trailLine.visible = false;
      for (let i = 0; i < this.ghostMeshes.length; i++) this.ghostMeshes[i].visible = false;
      return;
    }

    this.group.visible = true;
    const curveMode = entity.animator.curveMode ?? 'Smooth';
    const maxTime = Math.max(0.25, keyframes[keyframes.length - 1]?.time ?? 5.0);

    // Update ghost pose boxes
    for (let i = 0; i < this.ghostOffsets.length; i++) {
      const sampleTime = scrubTimeSec + this.ghostOffsets[i];
      const mesh = this.ghostMeshes[i];
      if (sampleTime < 0 || sampleTime > maxTime) {
        mesh.visible = false;
        continue;
      }
      const sample = sampleEntityKeyframes(keyframes, sampleTime, curveMode, false);
      if (!sample) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(sample.position[0], sample.position[1], sample.position[2]);
      mesh.rotation.set(
        sample.rotation[0] * DEG_TO_RAD,
        sample.rotation[1] * DEG_TO_RAD,
        sample.rotation[2] * DEG_TO_RAD,
      );
      mesh.scale.set(
        Math.max(0.25, Math.abs(sample.scale[0])),
        Math.max(0.25, Math.abs(sample.scale[1])),
        Math.max(0.25, Math.abs(sample.scale[2])),
      );
    }

    // Update motion path trajectory line
    this.trailLine.visible = true;
    for (let s = 0; s < this.trailSteps; s++) {
      const t = (s / (this.trailSteps - 1)) * maxTime;
      const sample = sampleEntityKeyframes(keyframes, t, curveMode, false);
      const p3 = s * 3;
      if (sample) {
        this.trailPositions[p3] = sample.position[0];
        this.trailPositions[p3 + 1] = sample.position[1];
        this.trailPositions[p3 + 2] = sample.position[2];
      }
    }
    (this.trailGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    for (const mat of this.ghostMats) mat.dispose();
    this.ghostGeo.dispose();
    this.trailGeo.dispose();
    this.trailMat.dispose();
    this.group.clear();
  }
}




