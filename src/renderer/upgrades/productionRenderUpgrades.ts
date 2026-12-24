import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { compileShaderGraph, createTslMaterialFromShaderGraph } from '../../engine/graphics/shaderGraph';
import type {
  EntityData,
  LODGroupComponent,
  ParticleEmitterComponent,
  PostProcessVolumeComponent,
  SceneDocument,
  ShaderGraphDocument,
  Vec3,
  WeatherType,
} from '../../engine/core/types';
import type { RenderBackendKind } from '../backends/webgpuAdapter';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

// ============================================================================
// #11 Live ShaderGraph Material (TSL NodeMaterial on WebGPU + GLSL onBeforeCompile)
// ============================================================================

function hashShaderSource(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function buildLiveShaderGraphMaterial(params: {
  graph: ShaderGraphDocument;
  backend: RenderBackendKind;
  fallbackColor?: [number, number, number, number];
}): {
  material: THREE.Material;
  timeUniform: { value: number };
  usesTime: boolean;
} {
  const timeUniform = { value: 0 };
  const compiled = compileShaderGraph(params.graph);

  if (params.backend === 'WebGPU') {
    const nodeMat = createTslMaterialFromShaderGraph(params.graph);
    if (nodeMat) {
      return { material: nodeMat, timeUniform, usesTime: compiled.usesTime || compiled.usesVertexDisplacement };
    }
  }

  const pbr = compiled.pbrPreview;
  const col = pbr?.albedoColor ?? params.fallbackColor ?? [0.8, 0.84, 0.9, 1];
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(col[0], col[1], col[2]),
    metalness: pbr?.metallic ?? 0.3,
    roughness: Math.max(0.08, pbr?.roughness ?? 0.4),
    clearcoat: pbr?.clearcoat ?? 0,
    emissive: new THREE.Color(
      pbr?.emissiveColor?.[0] ?? 0,
      pbr?.emissiveColor?.[1] ?? 0,
      pbr?.emissiveColor?.[2] ?? 0,
    ),
    emissiveIntensity: pbr?.emissiveStrength ?? 0,
  });

  const usesIridescence = params.graph.nodes.some((n) => n.kind === 'Iridescence');
  if (usesIridescence) {
    mat.iridescence = 0.85;
    mat.iridescenceIOR = 1.35;
  }

  if (compiled.valid && compiled.surfaceBodyGlsl) {
    const bodyGlsl = compiled.surfaceBodyGlsl;
    const vertDispGlsl = compiled.vertexDisplacementGlsl;
    const hasVertDisp = compiled.usesVertexDisplacement;
    const hasAlphaClip = compiled.hasAlphaClip;
    const hasNormalOverride = compiled.hasNormalOverride;
    const alphaClip = compiled.alphaClipThreshold ?? 0.25;
    const cacheHash = compiled.semanticHash || hashShaderSource(`${hasVertDisp}|${vertDispGlsl}|${bodyGlsl}`);

    mat.customProgramCacheKey = () => `orvex_sg_${cacheHash}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = timeUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uTime;
varying vec2 vOrvexUv;
varying vec3 vOrvexNormalW;
varying vec3 vOrvexViewDirW;
varying vec3 vOrvexWorldPosW;
${vertDispGlsl}`,
        )
        .replace(
          '#include <begin_vertex>',
          hasVertDisp
            ? `#include <begin_vertex>\ntransformed += orvexVertexOffset(position, normal);`
            : '#include <begin_vertex>',
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
#ifdef USE_UV
  vOrvexUv = uv;
#else
  vOrvexUv = position.xy * 0.5 + 0.5;
#endif
vOrvexNormalW = normalize(mat3(modelMatrix) * normalize(objectNormal / max(vec3(1e-4), vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)))));
vec4 orvexWp = modelMatrix * vec4(transformed, 1.0);
vOrvexWorldPosW = orvexWp.xyz;
vOrvexViewDirW = normalize(cameraPosition - orvexWp.xyz);`,
        );

      const alphaSnippet = hasAlphaClip ? `if (orvexAlpha < ${alphaClip.toFixed(3)}) discard;\n` : '';
      const normSnippet = hasNormalOverride
        ? `#include <normal_fragment_maps>\nvec3 orvexNW = orvexNormalW();\nnormal = normalize((viewMatrix * vec4(orvexNW, 0.0)).xyz);`
        : '#include <normal_fragment_maps>';

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <uv_pars_fragment>',
          `#include <uv_pars_fragment>
uniform float uTime;
varying vec2 vOrvexUv;
varying vec3 vOrvexNormalW;
varying vec3 vOrvexViewDirW;
varying vec3 vOrvexWorldPosW;
#define vUv vOrvexUv
#define vNormalW vOrvexNormalW
#define vViewDirW vOrvexViewDirW
#define vWorldPosW vOrvexWorldPosW
${bodyGlsl}
#undef vUv
#undef vNormalW
#undef vViewDirW
#undef vWorldPosW`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
vec3 orvexAlb;
float orvexMet;
float orvexRgh;
vec3 orvexEm;
float orvexAlpha;
orvexSurface(orvexAlb, orvexMet, orvexRgh, orvexEm, orvexAlpha);
${alphaSnippet}diffuseColor.rgb = mix(orvexAlb / 12.92, pow((orvexAlb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), max(orvexAlb, vec3(0.0))));`,
        )
        .replace('#include <normal_fragment_maps>', normSnippet)
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>\nroughnessFactor = clamp(orvexRgh, 0.08, 1.0);`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>\nmetalnessFactor = clamp(orvexMet, 0.0, 1.0);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix(orvexEm / 12.92, pow((orvexEm + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), max(orvexEm, vec3(0.0))));`,
        );
    };
    mat.needsUpdate = true;
  }

  return {
    material: mat,
    timeUniform,
    usesTime: compiled.usesTime || compiled.usesVertexDisplacement,
  };
}

// ============================================================================
// #12 Secondary Render-to-Texture Camera Rig
// ============================================================================

export class SecondaryCameraRig {
  private targets = new Map<
    string,
    { rt: THREE.WebGLRenderTarget; cam: THREE.PerspectiveCamera; resolution: number }
  >();
  private tempPos = new THREE.Vector3();
  private tempQuat = new THREE.Quaternion();

  updateAndRender(params: {
    renderer: THREE.WebGLRenderer | null;
    threeScene: THREE.Scene;
    doc: SceneDocument;
    getEntityGroup: (id: string) => THREE.Group | undefined;
    getEntityPrimaryMat: (id: string) => THREE.MeshPhysicalMaterial | undefined;
    isSoftwareGl: boolean;
  }): number {
    if (!params.renderer || params.isSoftwareGl) return 0;

    let renderedCount = 0;
    const activeCamIds = new Set<string>();

    for (const ent of params.doc.entities) {
      if (!ent.active || !ent.camera?.enabled || ent.camera.primary) continue;
      const targetId = ent.camera.renderTargetEntityId;
      if (!targetId) continue;

      const camGroup = params.getEntityGroup(ent.id);
      const targetMat = params.getEntityPrimaryMat(targetId);
      if (!camGroup || !targetMat) continue;

      activeCamIds.add(ent.id);
      const res = Math.max(128, Math.min(1024, ent.camera.renderTargetResolution ?? 256));
      let entry = this.targets.get(ent.id);
      if (!entry || entry.resolution !== res) {
        entry?.rt.dispose();
        const rt = new THREE.WebGLRenderTarget(res, res, {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          depthBuffer: true,
        });
        const cam = new THREE.PerspectiveCamera(
          ent.camera.fov || 60,
          1,
          Math.max(0.05, ent.camera.nearClip || 0.1),
          Math.max(10, ent.camera.farClip || 120),
        );
        entry = { rt, cam, resolution: res };
        this.targets.set(ent.id, entry);
      }

      entry.cam.fov = ent.camera.fov || 60;
      entry.cam.updateProjectionMatrix();
      camGroup.getWorldPosition(this.tempPos);
      camGroup.getWorldQuaternion(this.tempQuat);
      entry.cam.position.copy(this.tempPos);
      entry.cam.quaternion.copy(this.tempQuat);

      const prevTarget = params.renderer.getRenderTarget();
      const prevXr = params.renderer.xr.enabled;
      params.renderer.xr.enabled = false;
      params.renderer.setRenderTarget(entry.rt);
      params.renderer.clear();
      params.renderer.render(params.threeScene, entry.cam);
      params.renderer.setRenderTarget(prevTarget);
      params.renderer.xr.enabled = prevXr;

      if (targetMat.map !== entry.rt.texture) {
        targetMat.map = entry.rt.texture;
        targetMat.emissiveMap = entry.rt.texture;
        if (targetMat.emissiveIntensity < 0.35) targetMat.emissiveIntensity = 0.5;
        targetMat.needsUpdate = true;
      }
      renderedCount += 1;
    }

    for (const [id, entry] of Array.from(this.targets.entries())) {
      if (!activeCamIds.has(id)) {
        entry.rt.dispose();
        this.targets.delete(id);
      }
    }
    return renderedCount;
  }

  dispose(): void {
    for (const entry of this.targets.values()) {
      entry.rt.dispose();
    }
    this.targets.clear();
  }
}

// ============================================================================
// #13 Lightmap UV2 Preparation
// ============================================================================

export function ensureGeometryUv2(geometry: THREE.BufferGeometry): boolean {
  if (geometry.getAttribute('uv2')) return false;
  const uv1 = geometry.getAttribute('uv');
  if (!uv1) return false;
  geometry.setAttribute('uv2', uv1.clone());
  return true;
}

// ============================================================================
// #14 Runtime THREE.LOD Builder
// ============================================================================

export function buildRuntimeLodGroup(params: {
  baseGeometry: THREE.BufferGeometry;
  material: THREE.Material;
  lodConfig: LODGroupComponent;
  castShadows: boolean;
  receiveShadows: boolean;
}): { lod: THREE.LOD; disposables: THREE.BufferGeometry[] } {
  const lod = new THREE.LOD();
  const disposables: THREE.BufferGeometry[] = [];
  const levels = params.lodConfig.levels.length > 0
    ? [...params.lodConfig.levels].sort((a, b) => a.maxDistance - b.maxDistance)
    : [
        { maxDistance: 0, screenHeightRatio: 1, triangleRatio: 1 },
        { maxDistance: 24, screenHeightRatio: 0.45, triangleRatio: 0.5 },
        { maxDistance: 56, screenHeightRatio: 0.2, triangleRatio: 0.25 },
      ];

  levels.forEach((lvl, idx) => {
    const dist = idx === 0 ? 0 : Math.max(4, lvl.maxDistance);
    let geo = params.baseGeometry;
    if (idx > 0) {
      // Decimate index buffer stride cleanly for lower LOD tiers without external dependency
      const cloned = params.baseGeometry.clone();
      const index = cloned.getIndex();
      if (index && index.count >= 18) {
        const stride = idx === 1 ? 2 : 3;
        const arr = index.array;
        const nextIndices: number[] = [];
        for (let t = 0; t + 2 < arr.length; t += 3 * stride) {
          nextIndices.push(arr[t], arr[t + 1], arr[t + 2]);
        }
        if (nextIndices.length >= 3) {
          cloned.setIndex(nextIndices);
        }
      }
      disposables.push(cloned);
      geo = cloned;
    }
    const mesh = new THREE.Mesh(geo, params.material);
    mesh.castShadow = params.castShadows && idx < 2;
    mesh.receiveShadow = params.receiveShadows;
    lod.addLevel(mesh, dist);
  });

  return { lod, disposables };
}

// ============================================================================
// #15 GPU Instanced Foliage Wind & Player-Proximity Bend Shader
// ============================================================================

export interface FoliageWindUniforms {
  uTime: { value: number };
  uWindStrength: { value: number };
  uPlayerPos: { value: THREE.Vector3 };
}

export function injectFoliageWindAndBendShader(
  material: THREE.MeshStandardMaterial,
  uniforms: FoliageWindUniforms,
): void {
  material.customProgramCacheKey = () => 'orvex_foliage_wind_bend_v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOrvexFoliageTime = uniforms.uTime;
    shader.uniforms.uOrvexFoliageWind = uniforms.uWindStrength;
    shader.uniforms.uOrvexFoliagePlayer = uniforms.uPlayerPos;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uOrvexFoliageTime;
uniform float uOrvexFoliageWind;
uniform vec3 uOrvexFoliagePlayer;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float heightWeight = clamp(position.y * 0.55, 0.0, 1.5);
vec4 instWorldPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
instWorldPos = instanceMatrix * instWorldPos;
#endif
instWorldPos = modelMatrix * instWorldPos;
float sway = sin(uOrvexFoliageTime * 2.3 + instWorldPos.x * 0.7 + instWorldPos.z * 0.5) * 0.14 * uOrvexFoliageWind;
transformed.x += sway * heightWeight;
transformed.z += cos(uOrvexFoliageTime * 1.9 + instWorldPos.z * 0.6) * 0.08 * uOrvexFoliageWind * heightWeight;
vec2 toLeaf = instWorldPos.xz - uOrvexFoliagePlayer.xz;
float playerDist = length(toLeaf);
if (playerDist < 2.2 && playerDist > 0.001) {
  float push = (1.0 - playerDist / 2.2) * 0.65 * heightWeight;
  vec2 pushDir = normalize(toLeaf);
  transformed.x += pushDir.x * push;
  transformed.z += pushDir.y * push;
}`,
      );
  };
  material.needsUpdate = true;
}

// ============================================================================
// #16 True Surface DecalGeometry Projector
// ============================================================================

export class SurfaceDecalProjector {
  readonly group = new THREE.Group();
  private decals: Array<{ mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; expiresAt: number }> = [];
  private readonly maxDecals: number;

  constructor(maxDecals = 48) {
    this.maxDecals = Math.max(8, maxDecals);
    this.group.name = 'OrvexSurfaceDecals';
  }

  projectDecal(params: {
    targetMesh: THREE.Mesh;
    worldPosition: Vec3;
    worldNormal: Vec3;
    size?: Vec3;
    color?: number;
    opacity?: number;
    ttlSec?: number;
  }): THREE.Mesh | null {
    try {
      const pos = new THREE.Vector3(params.worldPosition[0], params.worldPosition[1], params.worldPosition[2]);
      const normal = new THREE.Vector3(params.worldNormal[0], params.worldNormal[1], params.worldNormal[2]).normalize();
      const dummy = new THREE.Object3D();
      dummy.position.copy(pos);
      dummy.lookAt(pos.clone().add(normal));
      dummy.rotateZ(Math.random() * Math.PI * 2);

      const sizeArr = params.size ?? [0.32, 0.32, 0.22];
      const decalSize = new THREE.Vector3(sizeArr[0], sizeArr[1], sizeArr[2]);
      const geo = new DecalGeometry(params.targetMesh, pos, dummy.rotation, decalSize);
      const mat = new THREE.MeshStandardMaterial({
        color: params.color ?? 0x111827,
        roughness: 0.85,
        metalness: 0.05,
        transparent: true,
        opacity: params.opacity ?? 0.88,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
      });
      const mesh = new THREE.Mesh(geo, mat);
      this.group.add(mesh);

      const ttl = params.ttlSec ?? 25;
      this.decals.push({
        mesh,
        geo,
        mat,
        expiresAt: performance.now() + ttl * 1000,
      });

      while (this.decals.length > this.maxDecals) {
        const oldest = this.decals.shift();
        if (oldest) {
          this.group.remove(oldest.mesh);
          oldest.geo.dispose();
          oldest.mat.dispose();
        }
      }
      return mesh;
    } catch {
      return null;
    }
  }

  step(nowMs: number): void {
    for (let i = this.decals.length - 1; i >= 0; i--) {
      if (this.decals[i].expiresAt <= nowMs) {
        const [removed] = this.decals.splice(i, 1);
        this.group.remove(removed.mesh);
        removed.geo.dispose();
        removed.mat.dispose();
      }
    }
  }

  clear(): void {
    for (const d of this.decals) {
      this.group.remove(d.mesh);
      d.geo.dispose();
      d.mat.dispose();
    }
    this.decals = [];
  }
}

// ============================================================================
// #17 Curve-Driven Particle VFX Engine (Size/Color Curves + Bounce + Sub-Emitter)
// ============================================================================

export interface VfxParticleInstance {
  active: boolean;
  seed: number;
  pos: Vec3;
  vel: Vec3;
  age: number;
  lifetime: number;
  startSize: number;
  currentSize: number;
  color: [number, number, number, number];
}

export function sampleSizeCurve(
  emitter: ParticleEmitterComponent,
  t01: number,
): number {
  const t = clamp01(t01);
  const stops = emitter.sizeOverLifetime;
  if (!stops || stops.length === 0) {
    const start = emitter.startSize;
    const end = emitter.endSize ?? start * 0.25;
    return start + (end - start) * t;
  }
  const sorted = [...stops].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return sorted[0].size;
  if (t >= sorted[sorted.length - 1].t) return sorted[sorted.length - 1].size;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.t && t <= b.t) {
      const u = (t - a.t) / Math.max(1e-4, b.t - a.t);
      return a.size + (b.size - a.size) * u;
    }
  }
  return emitter.startSize;
}

export function sampleColorCurve(
  emitter: ParticleEmitterComponent,
  t01: number,
): [number, number, number, number] {
  const t = clamp01(t01);
  const stops = emitter.colorOverLifetime;
  if (!stops || stops.length === 0) {
    const a = emitter.startColor;
    const b = emitter.endColor ?? [a[0], a[1], a[2], 0];
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
      a[3] + (b[3] - a[3]) * t,
    ];
  }
  const sorted = [...stops].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return [...sorted[0].color];
  if (t >= sorted[sorted.length - 1].t) return [...sorted[sorted.length - 1].color];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.t && t <= b.t) {
      const u = (t - a.t) / Math.max(1e-4, b.t - a.t);
      return [
        a.color[0] + (b.color[0] - a.color[0]) * u,
        a.color[1] + (b.color[1] - a.color[1]) * u,
        a.color[2] + (b.color[2] - a.color[2]) * u,
        a.color[3] + (b.color[3] - a.color[3]) * u,
      ];
    }
  }
  return [...emitter.startColor];
}

export class VfxCurveParticleEngine {
  private particles: VfxParticleInstance[] = [];
  private nextSeed = 1;

  spawnBurst(origin: Vec3, emitter: ParticleEmitterComponent, count: number): void {
    const maxCap = Math.max(16, Math.min(400, emitter.maxParticles || 120));
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= maxCap) break;
      const yaw = Math.random() * Math.PI * 2;
      const spread = ((emitter.spreadDeg ?? 35) * Math.PI) / 180;
      const pitch = Math.random() * spread;
      const spd = Math.max(0.2, emitter.startSpeed || 3) * (0.7 + Math.random() * 0.6);
      this.particles.push({
        active: true,
        seed: (this.nextSeed++ * 2.399963) % (Math.PI * 2),
        pos: [origin[0], origin[1], origin[2]],
        vel: [
          Math.sin(pitch) * Math.cos(yaw) * spd,
          Math.cos(pitch) * spd,
          Math.sin(pitch) * Math.sin(yaw) * spd,
        ],
        age: 0,
        lifetime: Math.max(0.15, emitter.lifetime || 1.2),
        startSize: emitter.startSize || 0.2,
        currentSize: emitter.startSize || 0.2,
        color: [...emitter.startColor],
      });
    }
  }

  step(
    dt: number,
    emitter: ParticleEmitterComponent,
    onParticleDeath?: (pos: Vec3) => void,
  ): VfxParticleInstance[] {
    const safeDt = Math.max(0.001, Math.min(0.1, dt));
    const grav = -9.81 * (emitter.gravityScale ?? 0.5);
    const turb = emitter.turbulenceStrength ?? 0;

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += safeDt;
      if (p.age >= p.lifetime) {
        onParticleDeath?.([...p.pos] as Vec3);
        this.particles.splice(i, 1);
        continue;
      }
      const t = p.age / p.lifetime;
      p.vel[1] += grav * safeDt;
      if (turb > 0) {
        p.vel[0] += Math.sin(p.age * 9.0 + p.seed) * turb * safeDt;
        p.vel[2] += Math.cos(p.age * 8.0 + p.seed * 1.37) * turb * safeDt;
      }
      p.pos[0] += p.vel[0] * safeDt;
      p.pos[1] += p.vel[1] * safeDt;
      p.pos[2] += p.vel[2] * safeDt;

      if (emitter.collisionEnabled && p.pos[1] < 0.05) {
        p.pos[1] = 0.05;
        p.vel[1] = Math.abs(p.vel[1]) * (emitter.collisionBounce ?? 0.45);
        p.vel[0] *= 1 - (emitter.collisionDampen ?? 0.25);
        p.vel[2] *= 1 - (emitter.collisionDampen ?? 0.25);
      }

      p.currentSize = sampleSizeCurve(emitter, t);
      p.color = sampleColorCurve(emitter, t);
    }
    return this.particles;
  }

  getActiveCount(): number {
    return this.particles.length;
  }

  clear(): void {
    this.particles = [];
  }
}

// ============================================================================
// #18 Smooth Post-Process Volume Spatial Blending
// ============================================================================

export interface BlendedPostProcessOverride {
  weight: number;
  exposureCompensation: number;
  bloomIntensity: number;
  colorSaturation: number;
  colorTemperature: number;
  vignetteIntensity: number;
  activeVolumeName: string | null;
}

export function blendPostProcessVolumesAtPoint(
  cameraPos: Vec3,
  entities: EntityData[],
  base: {
    exposure: number;
    bloomIntensity: number;
    saturation: number;
    temperature: number;
    vignette: number;
  },
): BlendedPostProcessOverride {
  const volumes: Array<{ name: string; vol: PostProcessVolumeComponent; alpha: number }> = [];

  for (const ent of entities) {
    if (!ent.active || !ent.postProcessVolume?.enabled) continue;
    const v = ent.postProcessVolume;
    let alpha = clamp01(v.weight);
    if (!v.isGlobal) {
      const p = ent.transform.position;
      const halfX = Math.max(0.5, (v.size[0] || 6) * 0.5);
      const halfY = Math.max(0.5, (v.size[1] || 4) * 0.5);
      const halfZ = Math.max(0.5, (v.size[2] || 6) * 0.5);
      const blend = Math.max(0.25, v.blendDistance || 1.5);

      if (v.shape === 'Sphere') {
        const radius = Math.max(halfX, halfY, halfZ);
        const dist = Math.hypot(cameraPos[0] - p[0], cameraPos[1] - p[1], cameraPos[2] - p[2]);
        if (dist > radius + blend) alpha = 0;
        else if (dist > radius) alpha *= clamp01(1 - (dist - radius) / blend);
      } else {
        const ox = Math.max(0, Math.abs(cameraPos[0] - p[0]) - halfX);
        const oy = Math.max(0, Math.abs(cameraPos[1] - p[1]) - halfY);
        const oz = Math.max(0, Math.abs(cameraPos[2] - p[2]) - halfZ);
        const outDist = Math.hypot(ox, oy, oz);
        if (outDist > blend) alpha = 0;
        else if (outDist > 0) alpha *= clamp01(1 - outDist / blend);
      }
    }
    if (alpha > 0.005) {
      volumes.push({ name: ent.name, vol: v, alpha });
    }
  }

  volumes.sort((a, b) => a.vol.priority - b.vol.priority);

  let exposureCompensation = 0;
  let bloomIntensity = base.bloomIntensity;
  let colorSaturation = base.saturation;
  let colorTemperature = base.temperature;
  let vignetteIntensity = base.vignette;
  let topWeight = 0;
  let activeVolumeName: string | null = null;

  for (const item of volumes) {
    const a = item.alpha;
    topWeight = Math.max(topWeight, a);
    activeVolumeName = item.name;
    if (item.vol.exposureCompensation !== undefined) {
      exposureCompensation = exposureCompensation * (1 - a) + item.vol.exposureCompensation * a;
    }
    if (item.vol.bloomIntensity !== undefined) {
      bloomIntensity = bloomIntensity * (1 - a) + item.vol.bloomIntensity * a;
    }
    if (item.vol.colorSaturation !== undefined) {
      colorSaturation = colorSaturation * (1 - a) + item.vol.colorSaturation * a;
    }
    if (item.vol.colorTemperature !== undefined) {
      colorTemperature = colorTemperature * (1 - a) + item.vol.colorTemperature * a;
    }
    if (item.vol.vignetteIntensity !== undefined) {
      vignetteIntensity = vignetteIntensity * (1 - a) + item.vol.vignetteIntensity * a;
    }
  }

  return {
    weight: Number(topWeight.toFixed(3)),
    exposureCompensation: Number(exposureCompensation.toFixed(3)),
    bloomIntensity: Number(bloomIntensity.toFixed(3)),
    colorSaturation: Number(colorSaturation.toFixed(3)),
    colorTemperature: Number(colorTemperature.toFixed(3)),
    vignetteIntensity: Number(vignetteIntensity.toFixed(3)),
    activeVolumeName,
  };
}

// ============================================================================
// #19 Local Reflection Probe Capture Rig (THREE.CubeCamera)
// ============================================================================

export class ReflectionProbeCaptureRig {
  private probes = new Map<
    string,
    { rt: THREE.WebGLCubeRenderTarget; cam: THREE.CubeCamera; res: number; lastCapturedMs: number }
  >();

  updateProbes(params: {
    renderer: THREE.WebGLRenderer | null;
    threeScene: THREE.Scene;
    doc: SceneDocument;
    nowMs: number;
    isSoftwareGl: boolean;
  }): THREE.Texture | null {
    if (!params.renderer || params.isSoftwareGl) return null;

    let bestEnvMap: THREE.Texture | null = null;
    const activeIds = new Set<string>();

    for (const ent of params.doc.entities) {
      if (!ent.active || !ent.reflectionProbe?.enabled) continue;
      if (ent.reflectionProbe.mode !== 'LocalCubemap') continue;
      activeIds.add(ent.id);

      const res = Math.max(64, Math.min(256, ent.reflectionProbe.resolution || 128));
      let probe = this.probes.get(ent.id);
      if (!probe || probe.res !== res) {
        probe?.rt.dispose();
        const rt = new THREE.WebGLCubeRenderTarget(res, {
          generateMipmaps: true,
          minFilter: THREE.LinearMipmapLinearFilter,
        });
        const cam = new THREE.CubeCamera(0.25, 160, rt);
        probe = { rt, cam, res, lastCapturedMs: -1e9 };
        this.probes.set(ent.id, probe);
      }

      const intervalMs = ent.reflectionProbe.updateEveryFrame ? 120 : 2500;
      if (params.nowMs - probe.lastCapturedMs >= intervalMs) {
        probe.lastCapturedMs = params.nowMs;
        probe.cam.position.set(
          ent.transform.position[0],
          ent.transform.position[1],
          ent.transform.position[2],
        );
        probe.cam.update(params.renderer, params.threeScene);
      }

      if (!bestEnvMap) bestEnvMap = probe.rt.texture;
    }

    for (const [id, entry] of Array.from(this.probes.entries())) {
      if (!activeIds.has(id)) {
        entry.rt.dispose();
        this.probes.delete(id);
      }
    }
    return bestEnvMap;
  }

  dispose(): void {
    for (const p of this.probes.values()) {
      p.rt.dispose();
    }
    this.probes.clear();
  }
}

// ============================================================================
// #20 Dynamic Weather Surface Shader (Snow Accumulation & Rain Wetness/Puddles)
// ============================================================================

export interface WeatherSurfaceUniforms {
  uSnowAmount: { value: number };
  uRainWetness: { value: number };
  uWeatherTime: { value: number };
}

export function createWeatherSurfaceUniforms(): WeatherSurfaceUniforms {
  return {
    uSnowAmount: { value: 0 },
    uRainWetness: { value: 0 },
    uWeatherTime: { value: 0 },
  };
}

export function syncWeatherSurfaceUniforms(
  uniforms: WeatherSurfaceUniforms,
  weather: WeatherType,
  intensity: number,
  timeSec: number,
): void {
  const clamped = clamp01(intensity);
  uniforms.uSnowAmount.value = weather === 'Snow' ? clamped : 0;
  uniforms.uRainWetness.value = weather === 'Rain' || weather === 'Storm' ? clamped : 0;
  uniforms.uWeatherTime.value = timeSec;
}

export function injectWeatherSurfaceShader(
  material: THREE.MeshPhysicalMaterial,
  uniforms: WeatherSurfaceUniforms,
): void {
  if (material.userData.__orvexWeatherHooked) return;
  material.userData.__orvexWeatherHooked = true;
  const prevCacheKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () =>
    `${prevCacheKey ? prevCacheKey() : 'std'}_orvex_weather_v1`;

  const prevOnBefore = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (typeof prevOnBefore === 'function') {
      prevOnBefore(shader, renderer);
    }
    shader.uniforms.uOrvexSnowAmount = uniforms.uSnowAmount;
    shader.uniforms.uOrvexRainWetness = uniforms.uRainWetness;
    shader.uniforms.uOrvexWeatherTime = uniforms.uWeatherTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vOrvexWeatherNormalW;
varying vec3 vOrvexWeatherPosW;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vOrvexWeatherNormalW = normalize(mat3(modelMatrix) * normalize(objectNormal / max(vec3(1e-4), vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)))));
vOrvexWeatherPosW = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uOrvexSnowAmount;
uniform float uOrvexRainWetness;
uniform float uOrvexWeatherTime;
varying vec3 vOrvexWeatherNormalW;
varying vec3 vOrvexWeatherPosW;
float orvexWeatherHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float orvexWeatherNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(orvexWeatherHash(i), orvexWeatherHash(i + vec2(1.0, 0.0)), f.x),
    mix(orvexWeatherHash(i + vec2(0.0, 1.0)), orvexWeatherHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float upMask = clamp((vOrvexWeatherNormalW.y - 0.35) / 0.55, 0.0, 1.0);
float wN = orvexWeatherNoise(vOrvexWeatherPosW.xz * 0.45) * 0.65 + orvexWeatherNoise(vOrvexWeatherPosW.xz * 1.35 + vec2(7.3, 2.1)) * 0.35;
float snowBlend = clamp(upMask * uOrvexSnowAmount * (0.7 + 0.3 * wN) * 0.92, 0.0, 0.92);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.96, 0.99), snowBlend);
float rainPuddle = clamp(upMask * uOrvexRainWetness * smoothstep(0.32, 0.68, wN), 0.0, 1.0);
diffuseColor.rgb *= (1.0 - rainPuddle * 0.24);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float wUp = clamp((vOrvexWeatherNormalW.y - 0.35) / 0.55, 0.0, 1.0);
float wRoughN = orvexWeatherNoise(vOrvexWeatherPosW.xz * 0.45) * 0.65 + orvexWeatherNoise(vOrvexWeatherPosW.xz * 1.35 + vec2(7.3, 2.1)) * 0.35;
float wPuddle = smoothstep(0.32, 0.68, wRoughN);
roughnessFactor = mix(roughnessFactor, 0.06, clamp(wUp * uOrvexRainWetness * (0.35 + 0.65 * wPuddle), 0.0, 0.88));
roughnessFactor = mix(roughnessFactor, 0.82, clamp(wUp * uOrvexSnowAmount * 0.7, 0.0, 0.7));`,
      );
  };
  material.needsUpdate = true;
}
