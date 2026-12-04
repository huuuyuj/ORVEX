import * as THREE from 'three';
import { SphParticle } from '../engine/fluidSolver';
import { CulledLightEntry } from '../engine/lightCulling';
import { NetEntitySnapshot } from '../engine/netcode';
import { HitboxOverlapEvent, ShapeCastKind } from '../engine/physicsWorld';
import { CollaboratorPeer, EntityData, ToneMappingMode, Vec3 } from '../engine/types';
import { VoxelGiCell } from '../engine/voxelGi';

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
    uMotionBlur: { value: 0.0 },
    uTime: { value: 0.0 },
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
    uniform float uMotionBlur;
    uniform float uTime;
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

    void main() {
      vec2 centered = vUv - vec2(0.5);
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 c = tex.rgb;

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

      if (uSsrIntensity > 0.005 && uDebugMode == 0) {
        float groundMask = smoothstep(0.54, 0.14, vUv.y);
        float roughnessFade = smoothstep(0.05, 0.95, uSsrRoughnessCutoff);
        float ssrWeight = groundMask * roughnessFade * clamp(uSsrIntensity, 0.0, 1.0) * 0.32;
        if (ssrWeight > 0.002) {
          vec2 reflUv = vec2(vUv.x, clamp(0.96 - vUv.y * 0.82, 0.04, 0.96));
          vec3 reflSample = texture2D(tDiffuse, reflUv).rgb;
          float reflLum = dot(reflSample, vec3(0.2126, 0.7152, 0.0722));
          c = mix(c, max(c, reflSample * (0.78 + 0.25 * smoothstep(0.5, 2.0, reflLum))), ssrWeight);
        }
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

      if (uSsgiIntensity > 0.005 && uDebugMode == 0) {
        vec2 ssOff = uTexelSize * 12.0;
        vec3 s0 = texture2D(tDiffuse, clamp(vUv + vec2(ssOff.x, 0.0), vec2(0.0), vec2(1.0))).rgb;
        vec3 s1 = texture2D(tDiffuse, clamp(vUv - vec2(ssOff.x, 0.0), vec2(0.0), vec2(1.0))).rgb;
        vec3 s2 = texture2D(tDiffuse, clamp(vUv + vec2(0.0, ssOff.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 s3 = texture2D(tDiffuse, clamp(vUv - vec2(0.0, ssOff.y), vec2(0.0), vec2(1.0))).rgb;
        vec3 bounceColor = (s0 + s1 + s2 + s3) * 0.25;
        c += bounceColor * (uSsgiIntensity * 0.075);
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
      if (!ent) continue;
      const slot = this.getSlot(idx++);
      const sx = Math.max(0.4, ent.transform.scale[0] * 1.08);
      const sy = Math.max(0.4, ent.transform.scale[1] * 1.08);
      const sz = Math.max(0.4, ent.transform.scale[2] * 1.08);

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

