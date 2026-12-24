import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import {
  CanonicalHumanoidBone,
  DEFAULT_HUMANOID_BONE_ALIASES,
  computeBlendTree1DWeights,
  computeBlendTree2DWeights,
  computeRetargetScaleRatio,
  extractGltfRigMetadata,
  isBoneInAvatarMask,
  resolveBoneByAlias,
  solveFootIKForCharacter,
  solveHandIK,
  solveTwoBoneIK,
} from '../../engine/animation/animation';
import type { AnimLodEvaluator } from '../../engine/animation/animationStudioWave1';
import { solveFabrikIk } from '../../engine/systems/packs/engineSystems80';
import { computeAutoLodIndex } from '../../engine/systems/packs/advancedSystems';
import { DirtyComponentFlag } from '../../engine/core/coreEngine';
import { clampEnvironmentSettings, resolveLightColor } from '../../engine/graphics/environment';
import { decodePngDataUrlToTexture } from '../../engine/graphics/lightmapBaker';
import { findMaterialPreset } from '../../engine/graphics/materialPresets';
import { buildBasePrimitiveGeometry, generateAutoLodChain } from '../../engine/graphics/meshLod';
import { compileShaderGraph, createTslMaterialFromShaderGraph, verifyCompiledShaderOnWebGl } from '../../engine/graphics/shaderGraph';
import { sharedAddressables } from '../../engine/assets/assetBundles';
import { normalizeAssetPathKey, parseOrvexMaterialJson } from '../../engine/assets/assetPipeline';
import { parseKtx2Mip0 } from '../../engine/assets/assetOptimizer';
import { applyHairFurMaterialUpgrade, applyIridescenceAndFlakePbr } from '../../renderer/upgrades/nextWaveGraphics';
import { EntityData, PrimitiveMeshType, SceneDocument, Vec3 } from '../../engine/core/types';
import {
  TerrainFoliageRenderer,
  buildClothBannerAssembly,
  buildHeroExplorerGroup,
  buildSentinelBeaconGroup,
  buildTerrainGeometry,
  createProceduralSurfaceTextures,
  createWaterShaderMaterial,
  updateClothBannerGeometry,
  updateTerrainGeometryHeights,
} from '../../renderer/features/waterTerrainWeather';
import {
  buildLiveShaderGraphMaterial,
  buildRuntimeLodGroup,
  ensureGeometryUv2,
  injectWeatherSurfaceShader,
  type WeatherSurfaceUniforms,
} from '../../renderer/upgrades/productionRenderUpgrades';
import { buildThreeSplineRibbonGeometry } from './ViewportInteractiveTools';
import { RenderBackendKind } from '../../renderer/backends/webgpuAdapter';

const DEG_TO_RAD = Math.PI / 180;
const _ikVecA = new THREE.Vector3();
const _ikVecB = new THREE.Vector3();
const _ikDirCur = new THREE.Vector3();
const _ikDirGoal = new THREE.Vector3();
const _ikDeltaQ = new THREE.Quaternion();
const _ikParentWorldQ = new THREE.Quaternion();
const _ikWorldQ = new THREE.Quaternion();
const _ikTargetQ = new THREE.Quaternion();
const _layerBaseQuat = new THREE.Quaternion();
const _layerDeltaQuat = new THREE.Quaternion();
const _handShoulderPos = new THREE.Vector3();
const _handElbowPos = new THREE.Vector3();
const _handWristPos = new THREE.Vector3();
const _layerBaseQuatsMap = new Map<string, THREE.Quaternion>();
const _layerSavedWeightsMap = new Map<string, number>();
const _layerQuatPool: THREE.Quaternion[] = [];

export function resolveProjectAssetUrl(rawPath?: string): string {
  if (!rawPath) return '';
  if (/^(https?:|data:|blob:|\/)/i.test(rawPath)) return rawPath;
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const rel = normalized.startsWith('Assets/') ? normalized.slice(7) : normalized;
  return '/project-assets/' + rel.split('/').map(encodeURIComponent).join('/');
}

export interface EntityNodes {
  group: THREE.Group;
  mesh?: THREE.Object3D;
  meshType?: PrimitiveMeshType;
  meshAssetPath?: string;
  primaryMat?: THREE.MeshPhysicalMaterial;
  waterMat?: THREE.ShaderMaterial;
  clothGeo?: THREE.BufferGeometry;
  softBodyGeo?: THREE.BufferGeometry;
  softBodyBasePositions?: Float32Array;
  lodGroupObj?: THREE.LOD;
  lodSig?: string;
  lodDisposables?: THREE.BufferGeometry[];
  vehicleWheelGroup?: THREE.Group;
  vehicleWheelPivots?: THREE.Group[];
  vehicleWheelSpinners?: THREE.Mesh[];
  terrainGeo?: THREE.BufferGeometry;
  terrainHmRef?: readonly number[];
  terrainSplatRef?: readonly number[];
  terrainExtraSplatRef?: readonly number[];
  terrainHolesRef?: readonly number[];
  foliageRenderer?: TerrainFoliageRenderer;
  contactShadow?: THREE.Mesh;
  helper?: THREE.Mesh;
  helperKind?: 'dir' | 'point' | 'spot' | 'probe' | 'cam' | 'audio' | 'particle' | null;
  selectionBox?: THREE.BoxHelper;
  mixer?: THREE.AnimationMixer;
  clips?: THREE.AnimationClip[];
  blendActions?: Map<string, THREE.AnimationAction>;
  morphMeshes?: THREE.Mesh[];
  activeClipName?: string;
  activeAction?: THREE.AnimationAction;
  skeletonHelper?: THREE.SkeletonHelper;
  skeletonBones?: THREE.Bone[];
  boneRestPositions?: Map<string, THREE.Vector3>;
  boneRestQuats?: Map<string, THREE.Quaternion>;
  lastMixerTime?: number;
  rootMotionBoneName?: string;
  appliedMaps?: Record<string, string>;
  patternSig?: string;
  appliedTiling?: [number, number];
  shaderSig?: string;
  shaderGraphRef?: unknown;
  hasCustomShaderGraph?: boolean;
  shaderUsesTime?: boolean;
  shaderTimeUniform?: { value: number };
  splineSig?: string;
  splineGeo?: THREE.BufferGeometry;
}

export interface SceneNodeManagerDeps {
  threeScene: THREE.Scene;
  backend: RenderBackendKind;
  isSoftwareGl: boolean;
  procTextures: ReturnType<typeof createProceduralSurfaceTextures>;
  weatherUniforms?: WeatherSurfaceUniforms;
  onConsoleLog?: (
    level: 'INFO' | 'WARN' | 'ERROR',
    category: string,
    message: string,
    file?: string,
    line?: number,
  ) => void;
  onRequestRender: () => void;
  getLatestScene: () => SceneDocument;
  getEditElapsed: () => number;
  getActiveCamera: () => THREE.Camera;
  getWebGlContext?: () => WebGLRenderingContext | WebGL2RenderingContext | null;
  isDraggingEntity: (id: string) => boolean;
  detachGizmoIfMatches: (group: THREE.Group) => void;
}

export class SceneNodeManager {
  readonly entityRoot = new THREE.Group();
  readonly contactShadowRoot = new THREE.Group();
  readonly nodeMap = new Map<string, EntityNodes>();
  readonly pickables: THREE.Object3D[] = [];
  readonly textureCache = new Map<string, THREE.Texture>();
  readonly videoPool = new Map<
    string,
    { video: HTMLVideoElement; texture: THREE.VideoTexture; url: string }
  >();
  private readonly cacheBustTokens = new Map<string, number>();

  private disposed = false;
  private readonly deps: SceneNodeManagerDeps;

  private readonly gltfLoader = new GLTFLoader();
  private readonly fbxLoader = new FBXLoader();
  private readonly mtlLoader = new MTLLoader();
  private readonly colladaLoader = new ColladaLoader();
  private readonly stlLoader = new STLLoader();
  private readonly plyLoader = new PLYLoader();
  private readonly rgbeLoader = new RGBELoader();
  private readonly exrLoader = new EXRLoader();
  private readonly tgaLoader = new TGALoader();
  private readonly imgTexLoader = new THREE.TextureLoader();

  readonly geoCube = new THREE.BoxGeometry(1, 1, 1);
  readonly geoSphere = new THREE.SphereGeometry(0.5, 24, 16);
  readonly geoPlane = new THREE.PlaneGeometry(1, 1);
  readonly geoWaterPlane = new THREE.PlaneGeometry(1, 1, 72, 72);
  readonly geoCylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
  readonly geoCapsule = new THREE.CapsuleGeometry(0.4, 0.9, 8, 16);
  readonly geoWheel = new THREE.CylinderGeometry(0.24, 0.24, 0.16, 16);
  readonly wheelSharedMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.72,
    metalness: 0.28,
  });
  readonly geoContactShadow = new THREE.PlaneGeometry(1.5, 1.5);
  readonly geoLightProxy = new THREE.SphereGeometry(0.2, 12, 10);
  readonly geoCamProxy = new THREE.BoxGeometry(0.45, 0.3, 0.6);
  readonly contactShadowMat: THREE.MeshBasicMaterial;

  constructor(deps: SceneNodeManagerDeps) {
    this.deps = deps;
    this.geoPlane.rotateX(-Math.PI / 2);
    this.geoWaterPlane.rotateX(-Math.PI / 2);
    this.geoWheel.rotateZ(Math.PI / 2);
    this.geoContactShadow.rotateX(-Math.PI / 2);

    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: deps.procTextures.contactShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      opacity: 0.78,
    });

    deps.threeScene.add(this.entityRoot);
    deps.threeScene.add(this.contactShadowRoot);
  }

  getBasePrimitiveGeo(meshType: PrimitiveMeshType): THREE.BufferGeometry | null {
    switch (meshType) {
      case 'Cube':
        return this.geoCube;
      case 'Sphere':
        return this.geoSphere;
      case 'Plane':
        return this.geoPlane;
      case 'Cylinder':
        return this.geoCylinder;
      case 'Capsule':
        return this.geoCapsule;
      default:
        return null;
    }
  }

  private resolveVersionedUrl(rawPath?: string): string {
    const base = resolveProjectAssetUrl(rawPath);
    if (!base || !rawPath) return base;
    const token = this.cacheBustTokens.get(normalizeAssetPathKey(rawPath));
    if (!token) return base;
    return `${base}${base.includes('?') ? '&' : '?'}v=${token}`;
  }

  public invalidateAndHotReloadAsset(
    rawPath: string,
    timestamp: number,
    doc: SceneDocument,
    hideEditorGizmos: boolean,
  ): void {
    const key = normalizeAssetPathKey(rawPath);
    if (!key) return;
    this.cacheBustTokens.set(key, timestamp);
    sharedAddressables.notifyHotReload(rawPath, timestamp);

    const baseUrl = resolveProjectAssetUrl(rawPath);
    for (const [cacheKey, tex] of Array.from(this.textureCache.entries())) {
      if (cacheKey.startsWith(`${baseUrl}|`) || cacheKey.includes(encodeURIComponent(rawPath.split('/').pop() || ''))) {
        tex.dispose();
        this.textureCache.delete(cacheKey);
      }
    }

    for (const [entityId, vEntry] of Array.from(this.videoPool.entries())) {
      if (vEntry.url === baseUrl || vEntry.url.startsWith(`${baseUrl}?`)) {
        vEntry.video.pause();
        vEntry.video.removeAttribute('src');
        vEntry.video.load();
        vEntry.texture.dispose();
        this.videoPool.delete(entityId);
        const rec = this.nodeMap.get(entityId);
        if (rec?.appliedMaps) delete rec.appliedMaps.video;
      }
    }

    for (const ent of doc.entities) {
      const rec = this.nodeMap.get(ent.id);
      if (!rec) continue;
      const mr = ent.meshRenderer;
      if (!mr) continue;

      const meshMatches =
        mr.meshAssetPath &&
        (normalizeAssetPathKey(mr.meshAssetPath) === key ||
          (key.endsWith('.mtl') && normalizeAssetPathKey(mr.meshAssetPath).replace(/\.obj$/i, '.mtl') === key));
      if (meshMatches) {
        rec.meshAssetPath = undefined;
      }
      if (rec.appliedMaps) {
        if (mr.materialAssetPath && normalizeAssetPathKey(mr.materialAssetPath) === key) delete rec.appliedMaps.materialAsset;
        if (mr.albedoTexturePath && normalizeAssetPathKey(mr.albedoTexturePath) === key) delete rec.appliedMaps.albedo;
        if (mr.normalMapPath && normalizeAssetPathKey(mr.normalMapPath) === key) delete rec.appliedMaps.normal;
        if (mr.roughnessMapPath && normalizeAssetPathKey(mr.roughnessMapPath) === key) delete rec.appliedMaps.roughness;
        if (mr.metallicMapPath && normalizeAssetPathKey(mr.metallicMapPath) === key) delete rec.appliedMaps.metallic;
        if (mr.aoMapPath && normalizeAssetPathKey(mr.aoMapPath) === key) delete rec.appliedMaps.ao;
        if (mr.emissiveMapPath && normalizeAssetPathKey(mr.emissiveMapPath) === key) delete rec.appliedMaps.emissive;
      }
    }

    this.syncSceneGraph(doc, hideEditorGizmos);
    this.deps.onRequestRender();
  }

  loadAssetTexture(
    rawPath: string | undefined,
    isColor: boolean,
    onLoaded: (tex: THREE.Texture | null) => void,
  ): void {
    if (!rawPath) {
      onLoaded(null);
      return;
    }
    const url = this.resolveVersionedUrl(rawPath);
    const cacheKey = `${url}|${isColor ? 'srgb' : 'lin'}`;
    const existing = this.textureCache.get(cacheKey);
    if (existing) {
      onLoaded(existing);
      return;
    }
    const lower = url.split('?')[0].toLowerCase();
    const finish = (tex: THREE.Texture) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.needsUpdate = true;
      this.textureCache.set(cacheKey, tex);
      if (!this.disposed) onLoaded(tex);
    };
    const fail = () => {
      this.deps.onConsoleLog?.('WARN', 'Assets', `Failed to load texture: ${rawPath}`);
      onLoaded(null);
    };
    if (lower.endsWith('.hdr')) this.rgbeLoader.load(url, finish, undefined, fail);
    else if (lower.endsWith('.exr')) this.exrLoader.load(url, finish, undefined, fail);
    else if (lower.endsWith('.tga')) this.tgaLoader.load(url, finish, undefined, fail);
    else if (lower.endsWith('.ktx2')) {
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('HTTP error'))))
        .then((buf) => {
          const parsed = parseKtx2Mip0(new Uint8Array(buf));
          if (!parsed) {
            fail();
            return;
          }
          const bytes = parsed.mip0;
          const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
          const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
          if (isPng || isJpg) {
            const copy = new Uint8Array(bytes.byteLength);
            copy.set(bytes);
            const blob = new Blob([copy.buffer], { type: isPng ? 'image/png' : 'image/jpeg' });
            const blobUrl = URL.createObjectURL(blob);
            this.imgTexLoader.load(
              blobUrl,
              (tex) => {
                URL.revokeObjectURL(blobUrl);
                finish(tex);
              },
              undefined,
              () => {
                URL.revokeObjectURL(blobUrl);
                fail();
              },
            );
            return;
          }
          const expectedRgba = parsed.width * parsed.height * 4;
          if (bytes.byteLength >= expectedRgba) {
            const rgba = new Uint8Array(bytes.subarray(0, expectedRgba));
            const dataTex = new THREE.DataTexture(rgba, parsed.width, parsed.height, THREE.RGBAFormat);
            dataTex.flipY = true;
            finish(dataTex);
            return;
          }
          fail();
        })
        .catch(fail);
    } else this.imgTexLoader.load(url, finish, undefined, fail);
  }

  private getOrCreateVideoTexture(entityId: string, rawPath: string): THREE.VideoTexture | null {
    const url = this.resolveVersionedUrl(rawPath);
    if (!url) return null;
    const existing = this.videoPool.get(entityId);
    if (existing && existing.url === url) return existing.texture;
    if (existing) {
      existing.video.pause();
      existing.video.removeAttribute('src');
      existing.video.load();
      existing.texture.dispose();
      this.videoPool.delete(entityId);
    }
    const video = document.createElement('video');
    video.src = url;
    video.crossOrigin = 'anonymous';
    video.playsInline = true;
    video.loop = true;
    video.muted = true;
    video.preload = 'metadata';
    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.videoPool.set(entityId, { video, texture, url });
    return texture;
  }

  private async loadImportedModel(
    rawPath: string,
  ): Promise<{ root: THREE.Object3D; clips: THREE.AnimationClip[] }> {
    const url = this.resolveVersionedUrl(rawPath);
    const lower = url.split('?')[0].toLowerCase();
    if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
      const gltf = await this.gltfLoader.loadAsync(url);
      return { root: gltf.scene, clips: gltf.animations ?? [] };
    }
    if (lower.endsWith('.fbx')) {
      const fbx = await this.fbxLoader.loadAsync(url);
      return { root: fbx, clips: (fbx as unknown as { animations?: THREE.AnimationClip[] }).animations ?? [] };
    }
    if (lower.endsWith('.obj')) {
      const objRes = await fetch(url);
      if (!objRes.ok) throw new Error(`HTTP ${objRes.status} loading ${url}`);
      const objText = await objRes.text();
      const perLoadObj = new OBJLoader();
      const mtlMatch = objText.match(/^\s*mtllib\s+([^\r\n]+)/im);
      if (mtlMatch?.[1]) {
        const mtlName = mtlMatch[1].trim().split('/').pop() || '';
        if (mtlName) {
          const baseDir = url.slice(0, url.lastIndexOf('/') + 1);
          const mtlUrl = baseDir + encodeURIComponent(mtlName);
          try {
            const mats = await this.mtlLoader.loadAsync(mtlUrl);
            mats.preload();
            perLoadObj.setMaterials(mats);
          } catch {
            // Companion MTL declared in header was missing
          }
        }
      }
      const obj = perLoadObj.parse(objText);
      return { root: obj, clips: [] };
    }
    if (lower.endsWith('.dae')) {
      const dae = await this.colladaLoader.loadAsync(url);
      if (!dae?.scene) throw new Error('Collada scene missing');
      return { root: dae.scene, clips: (dae.scene as unknown as { animations?: THREE.AnimationClip[] }).animations ?? [] };
    }
    if (lower.endsWith('.stl')) {
      const geo = await this.stlLoader.loadAsync(url);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ color: 0xc8d0dc, roughness: 0.45, metalness: 0.15 }),
      );
      return { root: mesh, clips: [] };
    }
    if (lower.endsWith('.ply')) {
      const geo = await this.plyLoader.loadAsync(url);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          color: 0xc8d0dc,
          roughness: 0.45,
          metalness: 0.15,
          vertexColors: Boolean(geo.attributes.color),
        }),
      );
      return { root: mesh, clips: [] };
    }
    throw new Error(`Unsupported 3D model format: ${rawPath}`);
  }

  disposeEntityNode(node: EntityNodes, entityId?: string): void {
    if (node.mixer) {
      node.mixer.stopAllAction();
      node.mixer = undefined;
    }
    if (node.skeletonHelper) {
      this.deps.threeScene.remove(node.skeletonHelper);
      node.skeletonHelper.dispose();
      node.skeletonHelper = undefined;
    }
    if (entityId && this.videoPool.has(entityId)) {
      const v = this.videoPool.get(entityId)!;
      v.video.pause();
      v.video.removeAttribute('src');
      v.video.load();
      v.texture.dispose();
      this.videoPool.delete(entityId);
    }
    if (node.mesh) {
      node.group.remove(node.mesh);
      node.mesh.traverse((child) => {
        const m = child as THREE.Mesh;
        if (m.material) {
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material.dispose();
        }
      });
    }
    if (node.clothGeo) node.clothGeo.dispose();
    if (node.softBodyGeo) node.softBodyGeo.dispose();
    if (node.splineGeo) {
      node.splineGeo.dispose();
      node.splineGeo = undefined;
    }
    if (node.lodDisposables) {
      node.lodDisposables.forEach((g) => g.dispose());
      node.lodDisposables = undefined;
    }
    if (node.vehicleWheelGroup) {
      node.group.remove(node.vehicleWheelGroup);
      node.vehicleWheelGroup = undefined;
    }
    if (node.terrainGeo) node.terrainGeo.dispose();
    if (node.foliageRenderer) {
      this.deps.threeScene.remove(node.foliageRenderer.group);
      node.foliageRenderer.dispose();
      node.foliageRenderer = undefined;
    }
    if (node.contactShadow) {
      node.contactShadow.removeFromParent();
      node.contactShadow = undefined;
    }
    if (node.helper) {
      node.group.remove(node.helper);
      (node.helper.material as THREE.Material).dispose();
    }
    if (node.selectionBox) {
      this.deps.threeScene.remove(node.selectionBox);
      node.selectionBox.dispose();
    }
    node.group.removeFromParent();
  }

  private rebuildPickables(): void {
    this.pickables.length = 0;
    for (const node of this.nodeMap.values()) {
      if (node.mesh) {
        node.mesh.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) this.pickables.push(child);
        });
      }
      if (node.helper) {
        this.pickables.push(node.helper);
      }
    }
  }

  /**
   * Granular dirty-flag ECS sync: updates only the targeted entity & requested subsystems.
   */
  syncEntityByDirtyFlags(
    entity: EntityData,
    doc: SceneDocument,
    flags: DirtyComponentFlag[],
    hideEditorGizmos: boolean,
  ): void {
    const record = this.nodeMap.get(entity.id);
    if (!record) {
      this.syncSceneGraph(doc, hideEditorGizmos);
      return;
    }

    const flagSet = new Set(flags);
    const has = (f: DirtyComponentFlag) => flagSet.has(f);

    if (has('TransformDirty') || has('HierarchyDirty')) {
      record.group.visible = entity.active;
      if (!this.deps.isDraggingEntity(entity.id)) {
        record.group.position.set(...entity.transform.position);
        record.group.rotation.set(
          entity.transform.rotation[0] * DEG_TO_RAD,
          entity.transform.rotation[1] * DEG_TO_RAD,
          entity.transform.rotation[2] * DEG_TO_RAD,
          'XYZ',
        );
        record.group.scale.set(
          Math.max(0.01, entity.transform.scale[0]),
          Math.max(0.01, entity.transform.scale[1]),
          Math.max(0.01, entity.transform.scale[2]),
        );
      }
      if (record.contactShadow) {
        const altitude = entity.transform.position[1];
        record.contactShadow.visible = entity.active && altitude >= -0.5 && altitude <= 2.4;
        const sx = Math.max(0.4, Math.min(3.5, Math.abs(entity.transform.scale[0])));
        const sz = Math.max(0.4, Math.min(3.5, Math.abs(entity.transform.scale[2])));
        record.contactShadow.position.set(entity.transform.position[0], 0.012, entity.transform.position[2]);
        record.contactShadow.scale.set(sx, 1, sz);
      }
      if (record.selectionBox) {
        record.group.updateWorldMatrix(true, true);
        record.selectionBox.update();
      }
    }

    if (has('HierarchyDirty')) {
      const targetParent =
        entity.parentId && this.nodeMap.has(entity.parentId)
          ? this.nodeMap.get(entity.parentId)!.group
          : this.entityRoot;
      if (record.group.parent !== targetParent) {
        targetParent.add(record.group);
      }
    }

    if (has('TerrainDirty') || has('MeshDirty') || has('MaterialDirty') || has('LightDirty') || has('PhysicsDirty') || has('AnimatorDirty')) {
      const envSettings = clampEnvironmentSettings(doc.environment);
      this.syncEntityComponents(entity, record, envSettings, hideEditorGizmos);
      this.rebuildPickables();
    }
  }

  private syncEntityComponents(
    entity: EntityData,
    record: EntityNodes,
    envSettings: ReturnType<typeof clampEnvironmentSettings>,
    hideEditorGizmos: boolean,
  ): void {
    const g = record.group;
    g.visible = entity.active;

    if (!this.deps.isDraggingEntity(entity.id)) {
      g.position.set(...entity.transform.position);
      g.rotation.set(
        entity.transform.rotation[0] * DEG_TO_RAD,
        entity.transform.rotation[1] * DEG_TO_RAD,
        entity.transform.rotation[2] * DEG_TO_RAD,
        'XYZ',
      );
      g.scale.set(
        Math.max(0.01, entity.transform.scale[0]),
        Math.max(0.01, entity.transform.scale[1]),
        Math.max(0.01, entity.transform.scale[2]),
      );
    }

    if (entity.meshRenderer && entity.meshRenderer.enabled) {
      const mr = entity.meshRenderer;
      const desiredAssetPath = mr.meshType === 'ImportedMesh' ? mr.meshAssetPath || '' : '';
      const desiredLodSig =
        entity.lodGroup?.enabled &&
        entity.lodGroup.levels.length >= 2 &&
        (mr.meshType === 'Cube' ||
          mr.meshType === 'Sphere' ||
          mr.meshType === 'Cylinder' ||
          mr.meshType === 'Capsule')
          ? JSON.stringify(entity.lodGroup.levels)
          : '';
      const desiredSplineSig =
        entity.spline?.enabled && entity.spline.controlPoints.length >= 2
          ? JSON.stringify(entity.spline)
          : '';
      const wantsSoftBodyClone = Boolean(entity.softBody?.enabled);
      const needsRebuild =
        !record.mesh ||
        record.meshType !== mr.meshType ||
        (mr.meshType === 'ImportedMesh' && record.meshAssetPath !== desiredAssetPath) ||
        (record.lodSig ?? '') !== desiredLodSig ||
        (record.splineSig ?? '') !== desiredSplineSig ||
        (wantsSoftBodyClone && !record.softBodyGeo);

      if (needsRebuild) {
        if (record.mixer) {
          record.mixer.stopAllAction();
          record.mixer = undefined;
          record.clips = undefined;
          record.blendActions = undefined;
          record.activeAction = undefined;
          record.activeClipName = undefined;
        }
        record.skeletonBones = undefined;
        record.boneRestPositions = undefined;
        record.boneRestQuats = undefined;
        record.lastMixerTime = undefined;
        record.rootMotionBoneName = undefined;
        if (record.skeletonHelper) {
          this.deps.threeScene.remove(record.skeletonHelper);
          record.skeletonHelper.dispose();
          record.skeletonHelper = undefined;
        }
        if (record.mesh) {
          g.remove(record.mesh);
          record.mesh.traverse((child) => {
            const m = child as THREE.Mesh;
            if (m.material) {
              if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
              else m.material.dispose();
            }
          });
        }
        if (record.clothGeo) {
          record.clothGeo.dispose();
          record.clothGeo = undefined;
        }
        if (record.softBodyGeo) {
          record.softBodyGeo.dispose();
          record.softBodyGeo = undefined;
          record.softBodyBasePositions = undefined;
        }
        if (record.lodDisposables) {
          record.lodDisposables.forEach((dg) => dg.dispose());
          record.lodDisposables = undefined;
        }
        record.lodGroupObj = undefined;
        record.lodSig = desiredLodSig;
        if (record.splineGeo) {
          record.splineGeo.dispose();
          record.splineGeo = undefined;
        }
        record.splineSig = desiredSplineSig;
        if (record.terrainGeo) {
          record.terrainGeo.dispose();
          record.terrainGeo = undefined;
          record.terrainHmRef = undefined;
          record.terrainSplatRef = undefined;
          record.terrainExtraSplatRef = undefined;
          record.terrainHolesRef = undefined;
        }
        if (record.foliageRenderer) {
          this.deps.threeScene.remove(record.foliageRenderer.group);
          record.foliageRenderer.dispose();
          record.foliageRenderer = undefined;
        }
        record.waterMat = undefined;
        record.primaryMat = undefined;
        record.meshAssetPath = desiredAssetPath;
        record.appliedMaps = {};

        if (mr.meshType === 'WaterPlane') {
          if (this.deps.backend === 'WebGPU') {
            const wMat = new THREE.MeshPhysicalMaterial({
              color: 0x1e5b78,
              roughness: 0.14,
              metalness: 0.12,
              clearcoat: 0.8,
              transparent: true,
              opacity: 0.84,
            });
            const wMesh = new THREE.Mesh(this.geoWaterPlane, wMat);
            wMesh.userData.entityId = entity.id;
            record.primaryMat = wMat;
            record.mesh = wMesh;
          } else {
            const wMat = createWaterShaderMaterial(envSettings);
            const wMesh = new THREE.Mesh(this.geoWaterPlane, wMat);
            wMesh.userData.entityId = entity.id;
            wMesh.receiveShadow = false;
            wMesh.castShadow = false;
            record.waterMat = wMat;
            record.mesh = wMesh;
          }
        } else if (mr.meshType === 'ImportedMesh') {
          const placeholderGroup = new THREE.Group();
          placeholderGroup.userData.entityId = entity.id;
          const fallbackMat = new THREE.MeshPhysicalMaterial({
            color: 0x8f9ab0,
            roughness: 0.45,
            metalness: 0.1,
          });
          const proxyMesh = new THREE.Mesh(this.geoCube, fallbackMat);
          proxyMesh.userData.entityId = entity.id;
          placeholderGroup.add(proxyMesh);
          record.primaryMat = fallbackMat;
          record.mesh = placeholderGroup;

          if (desiredAssetPath) {
            const expectedPath = desiredAssetPath;
            const entityIdCopy = entity.id;
            this.loadImportedModel(expectedPath)
              .then(({ root, clips }) => {
                if (this.disposed) return;
                const rec = this.nodeMap.get(entityIdCopy);
                if (!rec || rec.meshAssetPath !== expectedPath) return;

                root.updateMatrixWorld(true);
                const box = new THREE.Box3().setFromObject(root);
                const size = new THREE.Vector3();
                const center = new THREE.Vector3();
                box.getSize(size);
                box.getCenter(center);
                const maxDim = Math.max(size.x, size.y, size.z);
                if (maxDim > 8.0 || (maxDim > 0.0001 && maxDim < 0.2)) {
                  const normScale = 2.0 / maxDim;
                  root.scale.multiplyScalar(normScale);
                  center.multiplyScalar(normScale);
                }
                root.position.sub(
                  new THREE.Vector3(
                    center.x,
                    box.min.y * (maxDim > 8.0 || (maxDim > 0.0001 && maxDim < 0.2) ? 2.0 / maxDim : 1),
                    center.z,
                  ),
                );

                placeholderGroup.clear();
                placeholderGroup.add(root);
                const morphMeshes: THREE.Mesh[] = [];
                const skeletonBones: THREE.Bone[] = [];
                const boneRestPositions = new Map<string, THREE.Vector3>();
                const boneRestQuats = new Map<string, THREE.Quaternion>();
                root.traverse((child) => {
                  child.userData.entityId = entityIdCopy;
                  if ((child as THREE.Bone).isBone) {
                    const b = child as THREE.Bone;
                    skeletonBones.push(b);
                    boneRestPositions.set(b.name, b.position.clone());
                    boneRestQuats.set(b.name, b.quaternion.clone());
                  }
                  if ((child as THREE.Mesh).isMesh) {
                    const cm = child as THREE.Mesh;
                    cm.castShadow = !this.deps.isSoftwareGl && mr.castShadows;
                    cm.receiveShadow = !this.deps.isSoftwareGl && mr.receiveShadows;
                    if (cm.morphTargetDictionary && cm.morphTargetInfluences) {
                      morphMeshes.push(cm);
                    }
                  }
                });
                rec.morphMeshes = morphMeshes;
                rec.skeletonBones = skeletonBones;
                rec.boneRestPositions = boneRestPositions;
                rec.boneRestQuats = boneRestQuats;
                rec.rootMotionBoneName = resolveBoneByAlias(
                  skeletonBones,
                  'Hips',
                  entity.animator?.retargetBoneMap,
                )?.name;
                const rigMeta = extractGltfRigMetadata(root, clips);
                root.userData.rigMeta = rigMeta;
                if (clips.length > 0) {
                  const mixer = new THREE.AnimationMixer(root);
                  rec.mixer = mixer;
                  rec.clips = clips;
                  const actionMap = new Map<string, THREE.AnimationAction>();
                  for (const clip of clips) {
                    const act = mixer.clipAction(clip);
                    act.play();
                    act.setEffectiveWeight(0);
                    actionMap.set(clip.name, act);
                  }
                  rec.blendActions = actionMap;
                  const desiredName =
                    entity.animator?.activeSkeletalClip ??
                    entity.animator?.clipNames?.[0] ??
                    entity.animator?.currentState;
                  const chosen = clips.find((c) => c.name === desiredName) ?? clips[0];
                  const action = actionMap.get(chosen.name) ?? mixer.clipAction(chosen);
                  action.setEffectiveWeight(1);
                  rec.activeAction = action;
                  rec.activeClipName = chosen.name;
                }
                if (rigMeta.bones.length > 0 || clips.length > 0 || rigMeta.morphTargetNames.length > 0) {
                  this.deps.onConsoleLog?.(
                    'INFO',
                    'Assets',
                    `Rig loaded (${expectedPath}): ${rigMeta.bones.length} bones, ${clips.length} clips, ${rigMeta.morphTargetNames.length} morph targets`,
                  );
                }
                const skelHelper = new THREE.SkeletonHelper(root);
                skelHelper.visible = Boolean(entity.animator?.showSkeleton) && !hideEditorGizmos;
                this.deps.threeScene.add(skelHelper);
                rec.skeletonHelper = skelHelper;

                this.syncSceneGraph(this.deps.getLatestScene(), hideEditorGizmos);
                this.deps.onRequestRender();
              })
              .catch((err) => {
                this.deps.onConsoleLog?.(
                  'WARN',
                  'Assets',
                  `Model load failed (${expectedPath}): ${(err as Error).message}`,
                );
              });
          }
        } else {
          const mat = new THREE.MeshPhysicalMaterial({
            roughnessMap: this.deps.procTextures.roughnessMap,
            bumpMap: this.deps.procTextures.bumpMap,
            bumpScale: mr.meshType === 'Terrain' ? 0.04 : 0.012,
            vertexColors: mr.meshType === 'Terrain',
            shadowSide: THREE.FrontSide,
          });
          if (this.deps.weatherUniforms && !this.deps.isSoftwareGl) {
            injectWeatherSurfaceShader(mat, this.deps.weatherUniforms);
          }
          record.primaryMat = mat;

          if (desiredSplineSig && entity.spline) {
            const sGeo = buildThreeSplineRibbonGeometry(entity.spline);
            ensureGeometryUv2(sGeo);
            record.splineGeo = sGeo;
            const sMesh = new THREE.Mesh(sGeo, mat);
            sMesh.userData.entityId = entity.id;
            record.mesh = sMesh;
          } else if (mr.meshType === 'Capsule' && entity.tag === 'Player') {
            record.mesh = buildHeroExplorerGroup(
              mat,
              !this.deps.isSoftwareGl && mr.castShadows,
              !this.deps.isSoftwareGl && mr.receiveShadows,
              entity.id,
            );
          } else if (mr.meshType === 'Cylinder' && entity.name.includes('Beacon')) {
            record.mesh = buildSentinelBeaconGroup(
              mat,
              !this.deps.isSoftwareGl && mr.castShadows,
              !this.deps.isSoftwareGl && mr.receiveShadows,
              entity.id,
            );
          } else if (mr.meshType === 'ClothBanner') {
            const poleDrop = Math.max(
              1.1,
              entity.transform.position[1] / Math.max(0.2, entity.transform.scale[1]),
            );
            const builtCloth = buildClothBannerAssembly(
              mat,
              entity.cloth?.gridWidth ?? 9,
              entity.cloth?.gridHeight ?? 7,
              entity.cloth?.spacing ?? 0.24,
              poleDrop,
              !this.deps.isSoftwareGl && mr.castShadows,
              !this.deps.isSoftwareGl && mr.receiveShadows,
              entity.id,
            );
            record.clothGeo = builtCloth.clothGeo;
            record.mesh = builtCloth.group;
          } else if (mr.meshType === 'Terrain') {
            const tGeo = buildTerrainGeometry(
              mr.heightmapData,
              mr.splatmapWeights,
              mr.splatmapWeightsExtra,
              mr.terrainHoles,
            );
            ensureGeometryUv2(tGeo);
            record.terrainGeo = tGeo;
            record.terrainHmRef = mr.heightmapData;
            record.terrainSplatRef = mr.splatmapWeights;
            record.terrainExtraSplatRef = mr.splatmapWeightsExtra;
            record.terrainHolesRef = mr.terrainHoles;
            const mesh = new THREE.Mesh(tGeo, mat);
            mesh.userData.entityId = entity.id;
            record.mesh = mesh;
          } else if (desiredLodSig && entity.lodGroup) {
            const baseGeo = buildBasePrimitiveGeometry(mr.meshType);
            const { lod, disposables } = buildRuntimeLodGroup({
              baseGeometry: baseGeo,
              material: mat,
              lodConfig: entity.lodGroup,
              castShadows: !this.deps.isSoftwareGl && mr.castShadows,
              receiveShadows: !this.deps.isSoftwareGl && mr.receiveShadows,
            });
            baseGeo.dispose();
            lod.userData.entityId = entity.id;
            lod.traverse((child) => {
              child.userData.entityId = entity.id;
            });
            record.lodGroupObj = lod;
            record.lodDisposables = disposables;
            record.mesh = lod;
          } else {
            const geo =
              mr.meshType === 'Sphere'
                ? this.geoSphere
                : mr.meshType === 'Plane'
                ? this.geoPlane
                : mr.meshType === 'Cylinder'
                ? this.geoCylinder
                : mr.meshType === 'Capsule'
                ? this.geoCapsule
                : this.geoCube;
            ensureGeometryUv2(geo);
            const finalGeo = wantsSoftBodyClone ? geo.clone() : geo;
            if (wantsSoftBodyClone) {
              record.softBodyGeo = finalGeo;
              const posAttr = finalGeo.getAttribute('position') as THREE.BufferAttribute;
              record.softBodyBasePositions = new Float32Array(posAttr.array as Float32Array);
            }
            const mesh = new THREE.Mesh(finalGeo, mat);
            mesh.userData.entityId = entity.id;
            record.mesh = mesh;
          }
        }
        record.meshType = mr.meshType;
        g.add(record.mesh);
      }

      if (
        mr.meshType === 'Terrain' &&
        record.terrainGeo &&
        (record.terrainHmRef !== mr.heightmapData ||
          record.terrainSplatRef !== mr.splatmapWeights ||
          record.terrainExtraSplatRef !== mr.splatmapWeightsExtra ||
          record.terrainHolesRef !== mr.terrainHoles)
      ) {
        updateTerrainGeometryHeights(
          record.terrainGeo,
          mr.heightmapData,
          mr.splatmapWeights,
          mr.splatmapWeightsExtra,
          mr.terrainHoles,
        );
        record.terrainHmRef = mr.heightmapData;
        record.terrainSplatRef = mr.splatmapWeights;
        record.terrainExtraSplatRef = mr.splatmapWeightsExtra;
        record.terrainHolesRef = mr.terrainHoles;
      }

      if (mr.meshType === 'Terrain') {
        if (!record.foliageRenderer) {
          record.foliageRenderer = new TerrainFoliageRenderer(600);
          this.deps.threeScene.add(record.foliageRenderer.group);
        }
        record.foliageRenderer.group.visible = entity.active;
        record.foliageRenderer.sync(mr.foliageInstances, entity.transform);
      } else if (record.foliageRenderer) {
        this.deps.threeScene.remove(record.foliageRenderer.group);
        record.foliageRenderer.dispose();
        record.foliageRenderer = undefined;
      }

      if (record.skeletonHelper) {
        record.skeletonHelper.visible = Boolean(entity.animator?.showSkeleton) && !hideEditorGizmos;
      }

      if (record.primaryMat) {
        let mat = record.primaryMat;
        const graphRefChanged = mr.shaderGraph !== record.shaderGraphRef;
        if (graphRefChanged || (!mr.shaderGraph && (record.shaderSig ?? '') !== '')) {
          record.shaderGraphRef = mr.shaderGraph;
          const compiled = mr.shaderGraph ? compileShaderGraph(mr.shaderGraph) : null;
          const desiredShaderSig = compiled?.semanticHash ?? '';

          if (desiredShaderSig !== (record.shaderSig ?? '')) {
            record.shaderSig = desiredShaderSig;
            record.shaderUsesTime = false;
            record.hasCustomShaderGraph = false;
            const prevMat = mat;
            const tslCandidate =
              this.deps.backend === 'WebGPU' &&
              mr.shaderGraph &&
              compiled?.valid &&
              compiled.domain === 'Surface'
                ? createTslMaterialFromShaderGraph(mr.shaderGraph)
                : null;

            let rebuilt: THREE.MeshPhysicalMaterial;
            if (tslCandidate) {
              tslCandidate.roughnessMap = prevMat.roughnessMap ?? this.deps.procTextures.roughnessMap;
              tslCandidate.bumpMap = prevMat.bumpMap ?? this.deps.procTextures.bumpMap;
              tslCandidate.bumpScale = prevMat.bumpScale;
              tslCandidate.map = prevMat.map;
              tslCandidate.normalMap = prevMat.normalMap;
              tslCandidate.metalnessMap = prevMat.metalnessMap;
              tslCandidate.aoMap = prevMat.aoMap;
              tslCandidate.emissiveMap = prevMat.emissiveMap;
              tslCandidate.lightMap = prevMat.lightMap;
              tslCandidate.lightMapIntensity = prevMat.lightMapIntensity;
              tslCandidate.vertexColors = mr.meshType === 'Terrain';
              tslCandidate.shadowSide = THREE.FrontSide;
              record.shaderUsesTime = Boolean(compiled?.usesTime || compiled?.usesVertexDisplacement);
              record.hasCustomShaderGraph = true;
              rebuilt = tslCandidate as unknown as THREE.MeshPhysicalMaterial;
            } else {
              rebuilt = new THREE.MeshPhysicalMaterial({
                roughnessMap: prevMat.roughnessMap ?? this.deps.procTextures.roughnessMap,
                bumpMap: prevMat.bumpMap ?? this.deps.procTextures.bumpMap,
                bumpScale: prevMat.bumpScale,
                map: prevMat.map,
                normalMap: prevMat.normalMap,
                metalnessMap: prevMat.metalnessMap,
                aoMap: prevMat.aoMap,
                emissiveMap: prevMat.emissiveMap,
                lightMap: prevMat.lightMap,
                lightMapIntensity: prevMat.lightMapIntensity,
                vertexColors: mr.meshType === 'Terrain',
                shadowSide: THREE.FrontSide,
              });
            }

            const glCtx = this.deps.getWebGlContext?.() ?? null;
            const glDiags =
              !tslCandidate && this.deps.backend === 'WebGL2' && compiled && compiled.valid && compiled.surfaceBodyGlsl
                ? verifyCompiledShaderOnWebGl(compiled, glCtx)
                : [];
            const hasShaderGlError = glDiags.some((d) => d.severity === 'error');
            if (hasShaderGlError) {
              this.deps.onConsoleLog?.(
                'ERROR',
                'ShaderGraph',
                `${entity.name}: ${glDiags[0]?.message ?? 'GLSL compile error'} — using PBR fallback preview.`,
              );
            } else if (!compiled?.valid && compiled?.errors?.length) {
              this.deps.onConsoleLog?.(
                'WARN',
                'ShaderGraph',
                `${entity.name}: ${compiled.errors[0]} — using PBR fallback preview.`,
              );
            }

            if (!tslCandidate && this.deps.backend === 'WebGL2' && compiled && compiled.valid && compiled.surfaceBodyGlsl && !hasShaderGlError) {
              if (!record.shaderTimeUniform) {
                record.shaderTimeUniform = { value: this.deps.getEditElapsed() };
              }
              record.shaderUsesTime = compiled.usesTime || compiled.usesVertexDisplacement;
              record.hasCustomShaderGraph = true;
              const timeUniform = record.shaderTimeUniform;
              const bodyGlsl = compiled.surfaceBodyGlsl;
              const vertDispGlsl = compiled.vertexDisplacementGlsl;
              const hasVertDisp = compiled.usesVertexDisplacement;
              const hasAlphaClip = compiled.hasAlphaClip;
              const hasNormalOverride = compiled.hasNormalOverride;
              const alphaClip = compiled.alphaClipThreshold ?? 0.25;
              rebuilt.customProgramCacheKey = () => desiredShaderSig;
              rebuilt.onBeforeCompile = (shader) => {
                shader.uniforms.uTime = timeUniform;
                shader.vertexShader = shader.vertexShader
                  .replace(
                    '#include <common>',
                    `#include <common>\nuniform float uTime;\nvarying vec2 vOrvexUv;\nvarying vec3 vOrvexNormalW;\nvarying vec3 vOrvexViewDirW;\nvarying vec3 vOrvexWorldPosW;\n${vertDispGlsl}`,
                  )
                  .replace(
                    '#include <begin_vertex>',
                    hasVertDisp
                      ? `#include <begin_vertex>\ntransformed += orvexVertexOffset(position, normal);`
                      : '#include <begin_vertex>',
                  )
                  .replace(
                    '#include <worldpos_vertex>',
                    `#include <worldpos_vertex>\n#ifdef USE_UV\n  vOrvexUv = uv;\n#else\n  vOrvexUv = position.xy * 0.5 + 0.5;\n#endif\nvOrvexNormalW = normalize(mat3(modelMatrix) * normalize(objectNormal / max(vec3(1e-4), vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)))));\nvec4 orvexWp = modelMatrix * vec4(transformed, 1.0);\nvOrvexWorldPosW = orvexWp.xyz;\nvOrvexViewDirW = normalize(cameraPosition - orvexWp.xyz);`,
                  );
                const alphaSnippet = hasAlphaClip ? `if (orvexAlpha < ${alphaClip.toFixed(3)}) discard;\n` : '';
                const normSnippet = hasNormalOverride
                  ? `#include <normal_fragment_maps>\nvec3 orvexNW = orvexNormalW();\nnormal = normalize((viewMatrix * vec4(orvexNW, 0.0)).xyz);`
                  : '#include <normal_fragment_maps>';
                shader.fragmentShader = shader.fragmentShader
                  .replace(
                    '#include <uv_pars_fragment>',
                    `#include <uv_pars_fragment>\nuniform float uTime;\nvarying vec2 vOrvexUv;\nvarying vec3 vOrvexNormalW;\nvarying vec3 vOrvexViewDirW;\nvarying vec3 vOrvexWorldPosW;\n#define vUv vOrvexUv\n#define vNormalW vOrvexNormalW\n#define vViewDirW vOrvexViewDirW\n#define vWorldPosW vOrvexWorldPosW\n${bodyGlsl}\n#undef vUv\n#undef vNormalW\n#undef vViewDirW\n#undef vWorldPosW`,
                  )
                  .replace(
                    '#include <color_fragment>',
                    `#include <color_fragment>\nvec3 orvexAlb;\nfloat orvexMet;\nfloat orvexRgh;\nvec3 orvexEm;\nfloat orvexAlpha;\norvexSurface(orvexAlb, orvexMet, orvexRgh, orvexEm, orvexAlpha);\n${alphaSnippet}diffuseColor.rgb = mix(orvexAlb / 12.92, pow((orvexAlb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), max(orvexAlb, vec3(0.0))));`,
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
            } else if (compiled?.pbrPreview && (!compiled.valid || hasShaderGlError)) {
              rebuilt.color.setRGB(
                compiled.pbrPreview.albedoColor[0],
                compiled.pbrPreview.albedoColor[1],
                compiled.pbrPreview.albedoColor[2],
                THREE.SRGBColorSpace,
              );
              rebuilt.roughness = Math.max(0.08, compiled.pbrPreview.roughness);
              rebuilt.metalness = compiled.pbrPreview.metallic;
            }

            if (!tslCandidate && mr.shaderGraph && compiled?.valid && !compiled.surfaceBodyGlsl) {
              const liveSg = buildLiveShaderGraphMaterial({
                graph: mr.shaderGraph,
                backend: this.deps.backend,
                fallbackColor: mr.albedoColor,
              });
              record.shaderTimeUniform = liveSg.timeUniform;
              record.shaderUsesTime = liveSg.usesTime;
              if (liveSg.material instanceof THREE.MeshPhysicalMaterial) {
                rebuilt = liveSg.material;
                record.hasCustomShaderGraph = true;
              }
            }

            if (this.deps.weatherUniforms && !this.deps.isSoftwareGl && !tslCandidate) {
              injectWeatherSurfaceShader(rebuilt, this.deps.weatherUniforms);
            }

            record.primaryMat = rebuilt;
            mat = rebuilt;
            if (record.mesh) {
              record.mesh.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) {
                  (child as THREE.Mesh).material = rebuilt;
                }
              });
            }
            prevMat.dispose();
          }
        }

        if (!record.hasCustomShaderGraph) {
          mat.color.setRGB(mr.albedoColor[0], mr.albedoColor[1], mr.albedoColor[2], THREE.SRGBColorSpace);
          mat.metalness = this.deps.isSoftwareGl ? Math.min(mr.metallic, 0.35) : mr.metallic;
          mat.roughness = Math.max(0.08, mr.roughness);
          mat.emissive.setRGB(
            mr.emissiveColor[0],
            mr.emissiveColor[1],
            mr.emissiveColor[2],
            THREE.SRGBColorSpace,
          );
          mat.emissiveIntensity = mr.emissiveStrength;
        }
        mat.clearcoat = mr.clearcoat ?? 0;
        mat.clearcoatRoughness = Math.max(0.18, 0.28 - (mr.clearcoat ?? 0) * 0.08);
        if (!this.deps.isSoftwareGl) {
          if (mr.hairShaderEnabled) {
            applyHairFurMaterialUpgrade(mat);
          } else if ((mr.iridescence ?? 0) > 0 || (mr.microFlakeScale ?? 0) > 0) {
            applyIridescenceAndFlakePbr(mat, {
              iridescence: mr.iridescence ?? 0.9,
              iridescenceIOR: mr.iridescenceIOR ?? 1.38,
              clearcoat: mr.clearcoat ?? 1.0,
              flakeScale: mr.microFlakeScale ?? 0,
            });
          } else {
            mat.iridescence = 0;
          }
        }
        mat.specularIntensity = 0.54;
        mat.envMapIntensity =
          0.4 + (envSettings.postProcess.ssrEnabled ? envSettings.postProcess.ssrIntensity * 0.55 : 0);
        mat.side =
          mr.doubleSided || mr.meshType === 'Plane' || mr.meshType === 'ClothBanner'
            ? THREE.DoubleSide
            : THREE.FrontSide;
        mat.shadowSide = THREE.FrontSide;

        const normStrength = mr.normalStrength ?? 1.0;
        mat.bumpScale = (mr.meshType === 'Terrain' ? 0.04 : 0.018) * normStrength;
        if (mat.normalScale) mat.normalScale.set(normStrength, normStrength);

        if (!record.appliedMaps) record.appliedMaps = {};
        const preset = findMaterialPreset(mr.materialPresetId);
        const patternKey = preset?.pattern ?? '';
        const patternMaps = patternKey ? this.deps.procTextures.getPatternTextures(patternKey) : null;
        const activeVideoPath =
          (entity.videoPlayer?.enabled && entity.videoPlayer.videoPath) ||
          mr.videoTexturePath ||
          '';

        if (patternKey !== (record.patternSig ?? '')) {
          record.patternSig = patternKey;
          if (!activeVideoPath && !mr.albedoTexturePath) {
            mat.map = patternMaps ? patternMaps.albedoDetailMap : null;
            mat.needsUpdate = true;
          }
          if (!mr.roughnessMapPath) {
            mat.roughnessMap = patternMaps ? patternMaps.roughnessMap : this.deps.procTextures.roughnessMap;
            mat.needsUpdate = true;
          }
          mat.bumpMap = patternMaps ? patternMaps.bumpMap : this.deps.procTextures.bumpMap;
          mat.needsUpdate = true;
        }

        if (
          mr.materialAssetPath &&
          mr.materialAssetPath.toLowerCase().endsWith('.orvexmat') &&
          record.appliedMaps.materialAsset !== mr.materialAssetPath
        ) {
          record.appliedMaps.materialAsset = mr.materialAssetPath;
          const matUrl = this.resolveVersionedUrl(mr.materialAssetPath);
          fetch(matUrl)
            .then((r) => (r.ok ? r.text() : null))
            .then((txt) => {
              if (!txt || this.disposed) return;
              const desc = parseOrvexMaterialJson(txt);
              if (!desc) return;
              if (Array.isArray(desc.albedoColor)) {
                mat.color.setRGB(desc.albedoColor[0], desc.albedoColor[1], desc.albedoColor[2], THREE.SRGBColorSpace);
              }
              if (typeof desc.metallic === 'number') {
                mat.metalness = this.deps.isSoftwareGl ? Math.min(desc.metallic, 0.35) : desc.metallic;
              }
              if (typeof desc.roughness === 'number') {
                mat.roughness = Math.max(0.08, desc.roughness);
              }
              if (!mr.albedoTexturePath && desc.albedoTexturePath) {
                this.loadAssetTexture(desc.albedoTexturePath, true, (tex) => {
                  if (tex) {
                    mat.map = tex;
                    mat.needsUpdate = true;
                    this.deps.onRequestRender();
                  }
                });
              }
              if (!mr.normalMapPath && desc.normalMapPath) {
                this.loadAssetTexture(desc.normalMapPath, false, (tex) => {
                  if (tex) {
                    mat.normalMap = tex;
                    mat.needsUpdate = true;
                    this.deps.onRequestRender();
                  }
                });
              }
              if (!mr.roughnessMapPath && desc.roughnessMapPath) {
                this.loadAssetTexture(desc.roughnessMapPath, false, (tex) => {
                  if (tex) {
                    mat.roughnessMap = tex;
                    mat.needsUpdate = true;
                    this.deps.onRequestRender();
                  }
                });
              }
              if (!mr.metallicMapPath && desc.metallicMapPath) {
                this.loadAssetTexture(desc.metallicMapPath, false, (tex) => {
                  if (tex) {
                    mat.metalnessMap = tex;
                    mat.needsUpdate = true;
                    this.deps.onRequestRender();
                  }
                });
              }
              if (!mr.aoMapPath && desc.aoMapPath) {
                this.loadAssetTexture(desc.aoMapPath, false, (tex) => {
                  if (tex) {
                    mat.aoMap = tex;
                    mat.needsUpdate = true;
                    this.deps.onRequestRender();
                  }
                });
              }
              if (!mr.emissiveMapPath && desc.emissiveMapPath) {
                this.loadAssetTexture(desc.emissiveMapPath, true, (tex) => {
                  if (tex) {
                    mat.emissiveMap = tex;
                    mat.needsUpdate = true;
                    this.deps.onRequestRender();
                  }
                });
              }
              this.deps.onRequestRender();
            })
            .catch(() => {});
        }

        if (activeVideoPath) {
          if (record.appliedMaps.video !== activeVideoPath) {
            record.appliedMaps.video = activeVideoPath;
            const vTex = this.getOrCreateVideoTexture(entity.id, activeVideoPath);
            if (vTex) {
              mat.map = vTex;
              mat.needsUpdate = true;
            }
          }
        } else if ((mr.albedoTexturePath || '') !== (record.appliedMaps.albedo || '')) {
          record.appliedMaps.albedo = mr.albedoTexturePath || '';
          if (!mr.albedoTexturePath) {
            mat.map = patternMaps ? patternMaps.albedoDetailMap : null;
            mat.needsUpdate = true;
          } else {
            this.loadAssetTexture(mr.albedoTexturePath, true, (tex) => {
              mat.map = tex ?? (patternMaps ? patternMaps.albedoDetailMap : null);
              mat.needsUpdate = true;
              this.deps.onRequestRender();
            });
          }
        }

        if ((mr.normalMapPath || '') !== (record.appliedMaps.normal || '')) {
          record.appliedMaps.normal = mr.normalMapPath || '';
          this.loadAssetTexture(mr.normalMapPath, false, (tex) => {
            mat.normalMap = tex;
            mat.needsUpdate = true;
            this.deps.onRequestRender();
          });
        }
        if ((mr.roughnessMapPath || '') !== (record.appliedMaps.roughness || '')) {
          record.appliedMaps.roughness = mr.roughnessMapPath || '';
          this.loadAssetTexture(mr.roughnessMapPath, false, (tex) => {
            mat.roughnessMap =
              tex ?? (patternMaps ? patternMaps.roughnessMap : this.deps.procTextures.roughnessMap);
            mat.needsUpdate = true;
            this.deps.onRequestRender();
          });
        }
        if ((mr.metallicMapPath || '') !== (record.appliedMaps.metallic || '')) {
          record.appliedMaps.metallic = mr.metallicMapPath || '';
          this.loadAssetTexture(mr.metallicMapPath, false, (tex) => {
            mat.metalnessMap = tex;
            mat.needsUpdate = true;
            this.deps.onRequestRender();
          });
        }
        if ((mr.aoMapPath || '') !== (record.appliedMaps.ao || '')) {
          record.appliedMaps.ao = mr.aoMapPath || '';
          this.loadAssetTexture(mr.aoMapPath, false, (tex) => {
            mat.aoMap = tex;
            mat.needsUpdate = true;
            this.deps.onRequestRender();
          });
        }
        if ((mr.emissiveMapPath || '') !== (record.appliedMaps.emissive || '')) {
          record.appliedMaps.emissive = mr.emissiveMapPath || '';
          this.loadAssetTexture(mr.emissiveMapPath, true, (tex) => {
            mat.emissiveMap = tex;
            mat.needsUpdate = true;
            this.deps.onRequestRender();
          });
        }

        const lightmapSource = mr.lightmapDataUrl || mr.lightmapPath || '';
        if (lightmapSource !== (record.appliedMaps.lightmap || '')) {
          record.appliedMaps.lightmap = lightmapSource;
          if (!lightmapSource) {
            mat.lightMap = null;
            mat.needsUpdate = true;
          } else if (mr.lightmapDataUrl) {
            const lmTex = decodePngDataUrlToTexture(mr.lightmapDataUrl);
            if (lmTex) {
              lmTex.channel = 0;
              mat.lightMap = lmTex;
              mat.lightMapIntensity = mr.lightmapIntensity ?? 1.0;
              mat.needsUpdate = true;
            }
          } else if (mr.lightmapPath) {
            this.loadAssetTexture(mr.lightmapPath, true, (lmTex) => {
              if (lmTex) {
                lmTex.channel = 1;
                mat.lightMap = lmTex;
                mat.lightMapIntensity = mr.lightmapIntensity ?? 1.0;
                mat.needsUpdate = true;
                this.deps.onRequestRender();
              }
            });
          }
        } else if (mat.lightMap) {
          mat.lightMapIntensity = mr.lightmapIntensity ?? 1.0;
        }

        const tilingX = mr.textureTiling?.[0] ?? 1;
        const tilingY = mr.textureTiling?.[1] ?? 1;
        for (const tex of [
          mat.map,
          mat.roughnessMap,
          mat.bumpMap,
          mat.normalMap,
          mat.metalnessMap,
          mat.aoMap,
          mat.emissiveMap,
        ]) {
          if (tex) {
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(tilingX, tilingY);
          }
        }

        record.mesh?.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const wantsCast = !this.deps.isSoftwareGl && mr.castShadows;
            child.userData.wantsCastShadow = wantsCast;
            child.castShadow = wantsCast;
            child.receiveShadow = !this.deps.isSoftwareGl && mr.receiveShadows;
            this.pickables.push(child);
          }
        });
      } else if (record.mesh) {
        record.mesh.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) this.pickables.push(child);
        });
      }

      const wantsContact =
        entity.active &&
        mr.castShadows &&
        mr.meshType !== 'Plane' &&
        mr.meshType !== 'Terrain' &&
        mr.meshType !== 'WaterPlane' &&
        mr.meshType !== 'ClothBanner' &&
        !entity.rigidbody?.useBuoyancy &&
        entity.transform.scale[0] < 6;
      if (wantsContact && !record.contactShadow) {
        const decal = new THREE.Mesh(this.geoContactShadow, this.contactShadowMat);
        decal.renderOrder = 3;
        this.contactShadowRoot.add(decal);
        record.contactShadow = decal;
      } else if (!wantsContact && record.contactShadow) {
        record.contactShadow.removeFromParent();
        record.contactShadow = undefined;
      }
      if (record.contactShadow) {
        const altitude = entity.transform.position[1];
        record.contactShadow.visible = altitude >= -0.5 && altitude <= 2.4;
        const sx = Math.max(0.4, Math.min(3.5, Math.abs(entity.transform.scale[0])));
        const sz = Math.max(0.4, Math.min(3.5, Math.abs(entity.transform.scale[2])));
        record.contactShadow.position.set(entity.transform.position[0], 0.012, entity.transform.position[2]);
        record.contactShadow.scale.set(sx, 1, sz);
      }
    } else if (entity.decal?.enabled) {
      if (!record.mesh || record.meshType !== 'Plane') {
        if (record.mesh) g.remove(record.mesh);
        const decalMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(entity.decal.tint[0], entity.decal.tint[1], entity.decal.tint[2]),
          alphaMap: this.deps.procTextures.contactShadowTex,
          roughnessMap: this.deps.procTextures.roughnessMap,
          transparent: true,
          opacity: entity.decal.opacity,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const decalMesh = new THREE.Mesh(this.geoPlane, decalMat);
        decalMesh.userData.entityId = entity.id;
        record.primaryMat = decalMat as unknown as THREE.MeshPhysicalMaterial;
        record.mesh = decalMesh;
        record.meshType = 'Plane';
        g.add(decalMesh);
      } else if (record.primaryMat) {
        record.primaryMat.color.setRGB(
          entity.decal.tint[0],
          entity.decal.tint[1],
          entity.decal.tint[2],
          THREE.SRGBColorSpace,
        );
        record.primaryMat.opacity = entity.decal.opacity;
      }
      if (record.mesh) {
        record.mesh.scale.set(1, 1, 1);
        this.pickables.push(record.mesh);
      }
    } else if (record.mesh) {
      g.remove(record.mesh);
      record.mesh.traverse((child) => {
        const m = child as THREE.Mesh;
        if (m.material) (m.material as THREE.Material).dispose();
      });
      record.mesh = undefined;
      record.meshType = undefined;
      record.primaryMat = undefined;
      record.waterMat = undefined;
    }

    let desiredHelper: EntityNodes['helperKind'] = null;
    if (!hideEditorGizmos) {
      if (entity.spotLight?.enabled) desiredHelper = 'spot';
      else if (entity.pointLight?.enabled) desiredHelper = 'point';
      else if (entity.lightProbe?.enabled) desiredHelper = 'probe';
      else if (entity.directionalLight?.enabled) desiredHelper = 'dir';
      else if (entity.camera?.enabled) desiredHelper = 'cam';
      else if (!entity.meshRenderer && (entity.audioReverbZone?.enabled || entity.audioSource?.enabled)) desiredHelper = 'audio';
      else if (!entity.meshRenderer && entity.particleEmitter?.enabled) desiredHelper = 'particle';
    }

    if (desiredHelper !== record.helperKind) {
      if (record.helper) {
        g.remove(record.helper);
        (record.helper.material as THREE.Material).dispose();
        record.helper = undefined;
      }
      record.helperKind = desiredHelper;
      if (desiredHelper === 'point' || desiredHelper === 'dir' || desiredHelper === 'spot') {
        record.helper = new THREE.Mesh(
          this.geoLightProxy,
          new THREE.MeshBasicMaterial({ color: 0xfbbf24, wireframe: desiredHelper === 'dir' }),
        );
        record.helper.userData.entityId = entity.id;
        g.add(record.helper);
      } else if (desiredHelper === 'probe') {
        record.helper = new THREE.Mesh(
          this.geoLightProxy,
          new THREE.MeshBasicMaterial({ color: 0x60a5fa, wireframe: true }),
        );
        record.helper.userData.entityId = entity.id;
        g.add(record.helper);
      } else if (desiredHelper === 'cam') {
        record.helper = new THREE.Mesh(
          this.geoCamProxy,
          new THREE.MeshBasicMaterial({ color: 0x60a5fa, wireframe: true }),
        );
        record.helper.userData.entityId = entity.id;
        g.add(record.helper);
      } else if (desiredHelper === 'audio') {
        record.helper = new THREE.Mesh(
          this.geoLightProxy,
          new THREE.MeshBasicMaterial({ color: 0xa78bfa, wireframe: true }),
        );
        record.helper.userData.entityId = entity.id;
        g.add(record.helper);
      } else if (desiredHelper === 'particle') {
        record.helper = new THREE.Mesh(
          this.geoLightProxy,
          new THREE.MeshBasicMaterial({ color: 0xf06a35, wireframe: true }),
        );
        record.helper.userData.entityId = entity.id;
        g.add(record.helper);
      }
    }

    if (record.helper) {
      if (record.helperKind === 'point' && entity.pointLight) {
        const c = resolveLightColor(entity.pointLight.color, entity.pointLight.useKelvin, entity.pointLight.kelvin);
        (record.helper.material as THREE.MeshBasicMaterial).color.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
      } else if (record.helperKind === 'spot' && entity.spotLight) {
        const c = resolveLightColor(entity.spotLight.color, entity.spotLight.useKelvin, entity.spotLight.kelvin);
        (record.helper.material as THREE.MeshBasicMaterial).color.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
      } else if (record.helperKind === 'probe' && entity.lightProbe) {
        (record.helper.material as THREE.MeshBasicMaterial).color.setRGB(
          entity.lightProbe.skyTint[0],
          entity.lightProbe.skyTint[1],
          entity.lightProbe.skyTint[2],
          THREE.SRGBColorSpace,
        );
      }
      this.pickables.push(record.helper);
    }

    if (entity.vehicle?.enabled) {
      if (!record.vehicleWheelGroup) {
        const wg = new THREE.Group();
        wg.name = '__VehicleWheels';
        const offsets: Array<[number, number, number]> = [
          [-0.58, -0.35, -0.58],
          [0.58, -0.35, -0.58],
          [-0.58, -0.35, 0.58],
          [0.58, -0.35, 0.58],
        ];
        const pivots: THREE.Group[] = [];
        const spinners: THREE.Mesh[] = [];
        for (const [wx, wy, wz] of offsets) {
          const pivot = new THREE.Group();
          pivot.position.set(wx, wy, wz);
          const wheelMesh = new THREE.Mesh(this.geoWheel, this.wheelSharedMat);
          wheelMesh.castShadow = !this.deps.isSoftwareGl;
          wheelMesh.userData.entityId = entity.id;
          pivot.add(wheelMesh);
          wg.add(pivot);
          pivots.push(pivot);
          spinners.push(wheelMesh);
        }
        g.add(wg);
        record.vehicleWheelGroup = wg;
        record.vehicleWheelPivots = pivots;
        record.vehicleWheelSpinners = spinners;
      }
    } else if (record.vehicleWheelGroup) {
      g.remove(record.vehicleWheelGroup);
      record.vehicleWheelGroup = undefined;
      record.vehicleWheelPivots = undefined;
      record.vehicleWheelSpinners = undefined;
    }
  }

  syncSceneGraph(doc: SceneDocument, hideEditorGizmos: boolean): void {
    const incomingIds = new Set(doc.entities.map((e) => e.id));
    const envSettings = clampEnvironmentSettings(doc.environment);

    for (const [id, node] of this.nodeMap.entries()) {
      if (!incomingIds.has(id)) {
        this.deps.detachGizmoIfMatches(node.group);
        this.disposeEntityNode(node, id);
        this.nodeMap.delete(id);
      }
    }

    this.pickables.length = 0;

    for (const entity of doc.entities) {
      let record = this.nodeMap.get(entity.id);
      if (!record) {
        const group = new THREE.Group();
        group.name = entity.id;
        record = { group, helperKind: null };
        this.nodeMap.set(entity.id, record);
      }
      this.syncEntityComponents(entity, record, envSettings, hideEditorGizmos);
    }

    for (const entity of doc.entities) {
      const node = this.nodeMap.get(entity.id);
      if (!node) continue;
      const targetParent =
        entity.parentId && this.nodeMap.has(entity.parentId)
          ? this.nodeMap.get(entity.parentId)!.group
          : this.entityRoot;
      if (node.group.parent !== targetParent) {
        targetParent.add(node.group);
      }
    }
  }

  syncSelectionBoxes(selId: string | null, selSet: Set<string>): void {
    for (const [id, node] of this.nodeMap.entries()) {
      if (!selSet.has(id) && node.selectionBox) {
        this.deps.threeScene.remove(node.selectionBox);
        node.selectionBox.dispose();
        node.selectionBox = undefined;
      }
    }

    for (const id of selSet) {
      const sNode = this.nodeMap.get(id);
      if (!sNode) continue;
      sNode.group.updateWorldMatrix(true, true);
      if (sNode.mesh) {
        const edgeColor = id === selId ? 0xf06a35 : 0x38bdf8;
        if (!sNode.selectionBox) {
          sNode.selectionBox = new THREE.BoxHelper(sNode.mesh, edgeColor);
          this.deps.threeScene.add(sNode.selectionBox);
        } else {
          (sNode.selectionBox.material as THREE.LineBasicMaterial).color.setHex(edgeColor);
          sNode.selectionBox.update();
        }
      } else if (sNode.selectionBox) {
        this.deps.threeScene.remove(sNode.selectionBox);
        sNode.selectionBox.dispose();
        sNode.selectionBox = undefined;
      }
    }
  }

  captureBoneRotations(entityId: string): Record<string, Vec3> | undefined {
    const node = this.nodeMap.get(entityId);
    if (!node?.skeletonBones || node.skeletonBones.length === 0) return undefined;
    const radToDeg = 180 / Math.PI;
    const out: Record<string, Vec3> = {};
    for (const bone of node.skeletonBones) {
      if (!bone.name) continue;
      out[bone.name] = [
        Number((bone.rotation.x * radToDeg).toFixed(2)),
        Number((bone.rotation.y * radToDeg).toFixed(2)),
        Number((bone.rotation.z * radToDeg).toFixed(2)),
      ];
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }

  syncLiveVisuals(
    doc: SceneDocument,
    clockTime: number,
    clothMap: Map<string, { particles: Array<{ position: [number, number, number] }> }>,
    animLod?: { evaluator: AnimLodEvaluator; enabled: boolean; selectedId: string | null },
  ): void {
    const activeCamForLod = this.deps.getActiveCamera();
    if (animLod) {
      animLod.evaluator.beginFrame(activeCamForLod);
    }
    for (const entity of doc.entities) {
      const node = this.nodeMap.get(entity.id);
      if (!node) continue;
      if (!this.deps.isDraggingEntity(entity.id)) {
        node.group.position.set(...entity.transform.position);
        node.group.rotation.set(
          entity.transform.rotation[0] * DEG_TO_RAD,
          entity.transform.rotation[1] * DEG_TO_RAD,
          entity.transform.rotation[2] * DEG_TO_RAD,
          'XYZ',
        );
        node.group.scale.set(
          Math.max(0.01, entity.transform.scale[0]),
          Math.max(0.01, entity.transform.scale[1]),
          Math.max(0.01, entity.transform.scale[2]),
        );
      }

      if (entity.lodGroup?.enabled && node.mesh) {
        const distToCam = activeCamForLod.position.distanceTo(node.group.position);
        const lodIdx = computeAutoLodIndex(entity.lodGroup, distToCam);
        if (node.lodGroupObj) {
          node.lodGroupObj.update(activeCamForLod);
          node.mesh.visible = true;
        } else {
          node.mesh.visible = lodIdx < entity.lodGroup.levels.length;
        }
        // Dithered / smooth alpha CrossFade at LOD transition boundaries
        if (entity.lodGroup.fadeMode === 'CrossFade' && node.primaryMat && !entity.decal?.enabled) {
          const maxDist = entity.lodGroup.levels[entity.lodGroup.levels.length - 1]?.maxDistance ?? 60;
          const fadeStart = Math.max(4, maxDist * 0.85);
          if (distToCam > fadeStart && distToCam < maxDist + 2) {
            const alpha = Math.max(0.15, Math.min(1, 1 - (distToCam - fadeStart) / Math.max(1, maxDist + 2 - fadeStart)));
            node.primaryMat.transparent = true;
            node.primaryMat.opacity = alpha;
          } else if (distToCam >= maxDist + 2) {
            node.mesh.visible = false;
          } else if (node.primaryMat.transparent && node.primaryMat.opacity !== 1) {
            node.primaryMat.opacity = 1;
            node.primaryMat.transparent = false;
          }
        }
      }

      if (
        node.mixer &&
        entity.animator?.enabled &&
        (!animLod ||
          animLod.evaluator.shouldUpdate(
            entity.id,
            node.group,
            activeCamForLod,
            clockTime,
            animLod.enabled,
            entity.id === animLod.selectedId,
          ))
      ) {
        const anim = entity.animator;
        if (node.blendActions && node.blendActions.size > 1 && anim.blendTreeMode === 'Blend1D' && anim.blendTree1D?.length) {
          const weights = computeBlendTree1DWeights(anim.blendTree1D, anim.blendParamX ?? 0);
          const weightMap = new Map(weights.map((w) => [w.clipName, w.weight]));
          for (const [clipName, act] of node.blendActions.entries()) {
            act.setEffectiveWeight(weightMap.get(clipName) ?? 0);
          }
        } else if (node.blendActions && node.blendActions.size > 1 && anim.blendTreeMode === 'Blend2D' && anim.blendTree2D?.length) {
          const weights = computeBlendTree2DWeights(anim.blendTree2D, anim.blendParamX ?? 0, anim.blendParamY ?? 0);
          const weightMap = new Map(weights.map((w) => [w.clipName, w.weight]));
          for (const [clipName, act] of node.blendActions.entries()) {
            act.setEffectiveWeight(weightMap.get(clipName) ?? 0);
          }
        } else if (anim.nlaTracks && anim.nlaTracks.length > 0 && node.blendActions && node.clips) {
          const activeStripWeights = new Map<string, number>();
          for (const strip of anim.nlaTracks) {
            if (strip.weight <= 0.001) continue;
            if (clockTime >= strip.startTime && clockTime <= strip.startTime + strip.duration) {
              const phase = (clockTime - strip.startTime) / Math.max(0.001, strip.duration);
              const env = Math.sin(phase * Math.PI);
              const w = strip.weight * env;
              const targetClip =
                node.clips.find((c) => c.name === strip.clipName) ??
                node.clips.find((c) => c.name.toLowerCase().includes((strip.clipName || strip.name).toLowerCase()));
              if (targetClip) {
                activeStripWeights.set(
                  targetClip.name,
                  Math.max(activeStripWeights.get(targetClip.name) ?? 0, w),
                );
              }
            }
          }
          if (activeStripWeights.size > 0) {
            for (const [clipName, act] of node.blendActions.entries()) {
              const w = activeStripWeights.get(clipName) ?? 0;
              if (w > 0) act.play();
              act.setEffectiveWeight(w);
            }
          }
        } else {
          const desiredClip =
            (anim.motionMatchingEnabled ? anim.motionMatchingActivePoseClip : undefined) ??
            anim.activeSkeletalClip ??
            anim.clipNames?.[0] ??
            anim.currentState;
          if (desiredClip && node.clips && node.activeClipName !== desiredClip) {
            const clip =
              node.clips.find((c) => c.name === desiredClip) ??
              node.clips.find((c) => c.name.toLowerCase().includes(desiredClip.toLowerCase()));
            if (clip) {
              const nextAction = node.blendActions?.get(clip.name) ?? node.mixer.clipAction(clip);
              nextAction.reset().play();
              nextAction.setEffectiveWeight(1);
              if (node.activeAction && node.activeAction !== nextAction) {
                const blendSec = anim.motionMatchingEnabled
                  ? (anim.motionMatchingInertializeSec ?? 0.22)
                  : (anim.crossFadeDuration ?? 0.25);
                node.activeAction.crossFadeTo(nextAction, blendSec, true);
              }
              node.activeAction = nextAction;
              node.activeClipName = clip.name;
            }
          }
        }
        const targetMixerTime = clockTime * Math.max(0, anim.speed || 1);
        const prevMixerTime = node.lastMixerTime;
        if (prevMixerTime !== undefined && targetMixerTime >= prevMixerTime && targetMixerTime - prevMixerTime <= 0.15) {
          node.mixer.update(targetMixerTime - prevMixerTime);
        } else {
          node.mixer.setTime(targetMixerTime);
        }
        node.lastMixerTime = targetMixerTime;

        // Apply Layered Animation (Override / Additive relative to rest pose) with Avatar Mask onto skeletal bones
        if (
          anim.layers &&
          anim.layers.length > 0 &&
          node.skeletonBones &&
          node.skeletonBones.length > 0 &&
          node.blendActions &&
          node.clips
        ) {
          const activeLayers = anim.layers.filter((ly) => ly.enabled && ly.weight > 1e-3 && ly.clipName);
          if (activeLayers.length > 0) {
            const rigBoneDefs =
              (node.mesh?.userData?.rigMeta?.bones as Array<{ name: string; parentIndex: number }> | undefined) ??
              node.skeletonBones.map((b) => ({
                name: b.name,
                parentIndex:
                  b.parent && (b.parent as THREE.Bone).isBone
                    ? node.skeletonBones!.indexOf(b.parent as THREE.Bone)
                    : -1,
              }));

            _layerBaseQuatsMap.clear();
            let qPoolIdx = 0;
            for (const b of node.skeletonBones) {
              let pooledQ = _layerQuatPool[qPoolIdx];
              if (!pooledQ) {
                pooledQ = new THREE.Quaternion();
                _layerQuatPool.push(pooledQ);
              }
              qPoolIdx++;
              pooledQ.copy(b.quaternion);
              _layerBaseQuatsMap.set(b.name, pooledQ);
            }
            _layerSavedWeightsMap.clear();
            for (const [cName, act] of node.blendActions.entries()) {
              _layerSavedWeightsMap.set(cName, act.getEffectiveWeight());
            }

            for (const layer of activeLayers) {
              const layerClip =
                node.clips.find((c) => c.name === layer.clipName) ??
                node.clips.find((c) => c.name.toLowerCase().includes(layer.clipName.toLowerCase()));
              if (!layerClip) continue;
              const layerAct = node.blendActions.get(layerClip.name);
              if (!layerAct) continue;

              for (const [, act] of node.blendActions.entries()) {
                act.setEffectiveWeight(0);
              }
              layerAct.setEffectiveWeight(1);
              node.mixer.setTime(clockTime * Math.max(0.05, layer.speed || 1));

              const lw = Math.max(0, Math.min(1, layer.weight));
              for (const b of node.skeletonBones) {
                if (!isBoneInAvatarMask(b.name, layer.avatarMaskBones, rigBoneDefs)) continue;
                const baseQ = _layerBaseQuatsMap.get(b.name);
                if (!baseQ) continue;
                if (layer.blendMode === 'Additive') {
                  // True additive delta: qDelta = qRest^-1 * qLayer, result = qBase * slerp(identity, qDelta, lw)
                  const restQ = node.boneRestQuats?.get(b.name);
                  if (restQ) {
                    _ikDeltaQ.copy(restQ).invert().multiply(b.quaternion);
                  } else {
                    _ikDeltaQ.copy(b.quaternion);
                  }
                  _layerDeltaQuat.identity().slerp(_ikDeltaQ, lw);
                  baseQ.multiply(_layerDeltaQuat).normalize();
                } else {
                  baseQ.slerp(b.quaternion, lw);
                }
              }
            }

            for (const [cName, act] of node.blendActions.entries()) {
              act.setEffectiveWeight(_layerSavedWeightsMap.get(cName) ?? 0);
            }
            node.mixer.setTime(targetMixerTime);
            for (const b of node.skeletonBones) {
              const finalQ = _layerBaseQuatsMap.get(b.name);
              if (finalQ) b.quaternion.copy(finalQ);
            }
          }
        }
      }

      if (entity.animator?.enabled && node.skeletonBones && node.skeletonBones.length > 0 && node.mesh) {
        const anim = entity.animator;
        const bones = node.skeletonBones;
        const customMap = anim.retargetBoneMap;
        const hipsBone = resolveBoneByAlias(bones, 'Hips', customMap);

        // Zero local XZ drift on Hips during skeletal Root Motion so visual mesh stays anchored to entity transform
        if (anim.rootMotion && hipsBone && node.boneRestPositions?.has(hipsBone.name)) {
          const rest = node.boneRestPositions.get(hipsBone.name)!;
          hipsBone.position.x = rest.x;
          hipsBone.position.z = rest.z;
        }

        // Proportional humanoid retargeting pelvis height alignment
        if (anim.retargetingEnabled && hipsBone && node.boneRestPositions?.has(hipsBone.name)) {
          const rest = node.boneRestPositions.get(hipsBone.name)!;
          const ratio = computeRetargetScaleRatio(anim.retargetSourceSkeletonScale ?? 1, bones);
          hipsBone.position.y = rest.y * ratio;
        }

        // Re-anchor bones to rest pose when no mixer is active so procedural IK never accumulates across frames
        if (!node.mixer && node.boneRestQuats) {
          for (const b of bones) {
            const rq = node.boneRestQuats.get(b.name);
            if (rq) b.quaternion.copy(rq);
            const rp = node.boneRestPositions?.get(b.name);
            if (rp && b !== hipsBone) b.position.copy(rp);
          }
        }

        // Procedural stack order: Base/Layers -> Pose Overrides -> FootIK -> HandIK -> Custom IK Chains -> LookAtIK
        if (anim.bonePoseOverrides) {
          for (const b of bones) {
            const overrideRot = anim.bonePoseOverrides[b.name];
            if (overrideRot) {
              b.rotation.set(
                overrideRot[0] * DEG_TO_RAD,
                overrideRot[1] * DEG_TO_RAD,
                overrideRot[2] * DEG_TO_RAD,
                'XYZ',
              );
            }
          }
        }

        // Snapshot hips base Y right before FootIK (if mixer didn't reset it this frame)
        const baseHipsY =
          hipsBone && !anim.retargetingEnabled && node.boneRestPositions?.has(hipsBone.name)
            ? node.mixer
              ? hipsBone.position.y
              : node.boneRestPositions.get(hipsBone.name)!.y
            : hipsBone?.position.y ?? 0;

        // Foot IK onto humanoid skeleton legs + hips
        if (anim.footIkEnabled) {
          const swingSpeed = anim.currentState === 'Run' ? 12 : anim.currentState === 'Walk' ? 7 : 2;
          const swing = Math.sin(clockTime * swingSpeed) * 0.25;
          const footIk = solveFootIKForCharacter(entity.transform.position, entity.transform.rotation[1], doc, 0.92, 0.16, swing);
          if (hipsBone && Math.abs(footIk.pelvisOffsetY) > 0.002) {
            hipsBone.position.y = baseHipsY + footIk.pelvisOffsetY * 0.45;
          }
          const lThigh = resolveBoneByAlias(bones, 'LeftUpperLeg', customMap);
          const lShin = resolveBoneByAlias(bones, 'LeftLowerLeg', customMap);
          const rThigh = resolveBoneByAlias(bones, 'RightUpperLeg', customMap);
          const rShin = resolveBoneByAlias(bones, 'RightLowerLeg', customMap);
          const lLift = Math.max(-0.4, Math.min(0.55, footIk.leftFootWorld[1] - entity.transform.position[1]));
          const rLift = Math.max(-0.4, Math.min(0.55, footIk.rightFootWorld[1] - entity.transform.position[1]));
          if (lThigh) lThigh.rotation.x -= lLift * 0.65;
          if (lShin) lShin.rotation.x += Math.max(0, lLift) * 1.1;
          if (rThigh) rThigh.rotation.x -= rLift * 0.65;
          if (rShin) rShin.rotation.x += Math.max(0, rLift) * 1.1;
        }

        // Two-Bone Hand/Arm IK onto actual skeleton bones (weighted by handIkWeight)
        if (anim.handIkEnabled && anim.handIkTargetEntityId) {
          const handWeight = Math.max(0, Math.min(1, anim.handIkWeight ?? 1.0));
          const handTarget = doc.entities.find((e) => e.id === anim.handIkTargetEntityId && e.active);
          const upperArm = resolveBoneByAlias(bones, 'RightUpperArm', customMap);
          const lowerArm = resolveBoneByAlias(bones, 'RightLowerArm', customMap);
          const handBone = resolveBoneByAlias(bones, 'RightHand', customMap);
          if (handWeight > 1e-3 && handTarget && upperArm && lowerArm && handBone) {
            node.group.updateWorldMatrix(true, true);
            upperArm.getWorldPosition(_handShoulderPos);
            lowerArm.getWorldPosition(_handElbowPos);
            handBone.getWorldPosition(_handWristPos);
            const handSolved = solveHandIK(
              [_handShoulderPos.x, _handShoulderPos.y, _handShoulderPos.z],
              [_handElbowPos.x, _handElbowPos.y, _handElbowPos.z],
              [_handWristPos.x, _handWristPos.y, _handWristPos.z],
              handTarget.transform.position,
              [0, 0, -1],
            );
            const toMid = _ikVecA.set(
              handSolved.midPos[0] - _handShoulderPos.x,
              handSolved.midPos[1] - _handShoulderPos.y,
              handSolved.midPos[2] - _handShoulderPos.z,
            ).normalize();
            const pitch = Math.max(-1.3, Math.min(1.3, -Math.asin(Math.max(-0.99, Math.min(0.99, toMid.y)))));
            const elbowRad = (180 - handSolved.elbowAngleDeg) * DEG_TO_RAD;
            const targetUpperX = pitch * 0.8;
            const targetLowerX = -Math.max(0.05, Math.min(2.2, elbowRad));
            upperArm.rotation.x += (targetUpperX - upperArm.rotation.x) * handWeight;
            lowerArm.rotation.x += (targetLowerX - lowerArm.rotation.x) * handWeight;
          }
        }

        // Multi-Bone FABRIK & Two-Bone Custom IK Chains
        if (anim.ikChains && anim.ikChains.length > 0) {
          for (const chain of anim.ikChains) {
            if (!chain.targetEntityId || chain.weight <= 1e-3 || chain.boneNames.length < 2) continue;
            const targetEnt = doc.entities.find((e) => e.id === chain.targetEntityId && e.active);
            if (!targetEnt) continue;
            const chainBones: THREE.Bone[] = [];
            for (const bName of chain.boneNames) {
              const trimmed = bName.trim();
              const found =
                (trimmed in DEFAULT_HUMANOID_BONE_ALIASES
                  ? resolveBoneByAlias(bones, trimmed as CanonicalHumanoidBone, customMap)
                  : null) ??
                bones.find((b) => b.name.toLowerCase() === trimmed.toLowerCase());
              if (found) chainBones.push(found);
            }
            if (chainBones.length < 2) continue;

            node.group.updateWorldMatrix(true, true);
            const jointWorldPositions: Vec3[] = chainBones.map((b) => {
              b.getWorldPosition(_ikVecA);
              return [_ikVecA.x, _ikVecA.y, _ikVecA.z];
            });

            let solvedJoints: Vec3[];
            if (chain.solver === 'TwoBone' && jointWorldPositions.length >= 3) {
              const twoRes = solveTwoBoneIK(
                jointWorldPositions[0],
                jointWorldPositions[1],
                jointWorldPositions[2],
                targetEnt.transform.position,
                chain.poleVector ?? [0, 0, -1],
              );
              solvedJoints = [jointWorldPositions[0], twoRes.midPos, twoRes.endPos];
            } else {
              const fabRes = solveFabrikIk(
                jointWorldPositions,
                targetEnt.transform.position,
                chain.maxIterations ?? 12,
                0.01,
              );
              solvedJoints = fabRes.joints;
            }

            const w = Math.max(0, Math.min(1, chain.weight));
            for (let i = 0; i < Math.min(chainBones.length - 1, solvedJoints.length - 1); i++) {
              const bone = chainBones[i];
              const nextBone = chainBones[i + 1];
              bone.updateWorldMatrix(true, false);
              nextBone.updateWorldMatrix(true, false);
              bone.getWorldPosition(_ikVecA);
              nextBone.getWorldPosition(_ikVecB);
              _ikDirCur.subVectors(_ikVecB, _ikVecA);
              if (_ikDirCur.lengthSq() < 1e-6) continue;
              _ikDirCur.normalize();

              _ikDirGoal.set(
                solvedJoints[i + 1][0] - _ikVecA.x,
                solvedJoints[i + 1][1] - _ikVecA.y,
                solvedJoints[i + 1][2] - _ikVecA.z,
              );
              if (_ikDirGoal.lengthSq() < 1e-6) continue;
              _ikDirGoal.normalize();

              _ikDeltaQ.setFromUnitVectors(_ikDirCur, _ikDirGoal);
              bone.getWorldQuaternion(_ikWorldQ);
              _ikTargetQ.multiplyQuaternions(_ikDeltaQ, _ikWorldQ);
              if (bone.parent) {
                bone.parent.getWorldQuaternion(_ikParentWorldQ).invert();
                _ikTargetQ.premultiply(_ikParentWorldQ);
              }
              bone.quaternion.slerp(_ikTargetQ, w);
              bone.updateWorldMatrix(false, true);
            }
          }
        }

        // Stabilized Procedural Head LookAt IK onto actual skeleton bone (anti-gimbal-flip, non-accumulating)
        if (anim.ikEnabled && anim.ikTargetEntityId) {
          const targetEnt = doc.entities.find((e) => e.id === anim.ikTargetEntityId && e.active);
          const headBone = resolveBoneByAlias(bones, 'Head', customMap) ?? resolveBoneByAlias(bones, 'Neck', customMap);
          if (targetEnt && headBone) {
            node.group.updateWorldMatrix(true, true);
            const headWorld = _ikVecA;
            headBone.getWorldPosition(headWorld);
            const dx = targetEnt.transform.position[0] - headWorld.x;
            const dy = targetEnt.transform.position[1] + 0.5 - headWorld.y;
            const dz = targetEnt.transform.position[2] - headWorld.z;
            const worldYaw = Math.atan2(dx, dz);
            const rawLocalYaw = worldYaw - entity.transform.rotation[1] * DEG_TO_RAD;
            // Wrap angle cleanly to [-PI, PI] and attenuate behind-shoulder targets to avoid 180-deg flip spikes
            const wrappedYaw = Math.atan2(Math.sin(rawLocalYaw), Math.cos(rawLocalYaw));
            const behindFactor = Math.abs(wrappedYaw) > 2.0 ? Math.max(0, 1 - (Math.abs(wrappedYaw) - 2.0) / 1.14) : 1;
            const clampedYaw = Math.max(-1.05, Math.min(1.05, wrappedYaw)) * behindFactor;
            const pitch = Math.max(-0.62, Math.min(0.62, -Math.atan2(dy, Math.max(0.15, Math.hypot(dx, dz))))) * behindFactor;
            const w = Math.max(0, Math.min(1, anim.ikWeight ?? 0.75));
            const baseHeadQ = _layerBaseQuat.copy(headBone.quaternion);
            const lookEuler = new THREE.Euler(pitch, clampedYaw, 0, 'YXZ');
            _layerDeltaQuat.setFromEuler(lookEuler);
            _ikTargetQ.copy(baseHeadQ).multiply(_layerDeltaQuat);
            headBone.quaternion.copy(baseHeadQ).slerp(_ikTargetQ, w);
          }
        }
      }

      if (node.morphMeshes && node.morphMeshes.length > 0 && entity.animator?.morphTargetWeights) {
        for (const mm of node.morphMeshes) {
          if (!mm.morphTargetDictionary || !mm.morphTargetInfluences) continue;
          const morphWeightsMap: Record<string, number> = entity.animator.morphTargetWeights;
          for (const shapeName of Object.keys(morphWeightsMap)) {
            const w = morphWeightsMap[shapeName] ?? 0;
            const idx = mm.morphTargetDictionary[shapeName];
            if (idx !== undefined && idx < mm.morphTargetInfluences.length) {
              mm.morphTargetInfluences[idx] = Math.max(0, Math.min(1, w));
            }
          }
        }
      }

      const vEntry = this.videoPool.get(entity.id);
      if (vEntry && entity.videoPlayer) {
        vEntry.video.loop = entity.videoPlayer.loop;
        vEntry.video.muted = entity.videoPlayer.muted;
        vEntry.video.volume = Math.max(0, Math.min(1, entity.videoPlayer.volume));
        vEntry.video.playbackRate = Math.max(0.1, Math.min(4, entity.videoPlayer.playbackSpeed));
      }

      if (entity.animator?.enabled && entity.tag === 'Player' && node.mesh && !(node.skeletonBones && node.skeletonBones.length > 0)) {
        const swingSpeed =
          entity.animator.currentState === 'Run' ? 12 : entity.animator.currentState === 'Walk' ? 7 : 2;
        const swingAmp =
          entity.animator.currentState === 'Run' ? 0.65 : entity.animator.currentState === 'Walk' ? 0.42 : 0.05;
        const swing = Math.sin(clockTime * swingSpeed) * swingAmp;
        const lArm = node.mesh.getObjectByName('LeftArm');
        const rArm = node.mesh.getObjectByName('RightArm');
        const lLeg = node.mesh.getObjectByName('LeftLeg');
        const rLeg = node.mesh.getObjectByName('RightLeg');
        const footIk = entity.animator.footIkEnabled
          ? solveFootIKForCharacter(entity.transform.position, entity.transform.rotation[1], doc, 0.92, 0.16, swing * 0.25)
          : null;
        if (lArm) lArm.rotation.x = swing;
        if (rArm) rArm.rotation.x = -swing;
        if (lLeg) lLeg.rotation.x = -swing + (footIk ? (footIk.leftFootWorld[1] - entity.transform.position[1]) * 0.35 : 0);
        if (rLeg) rLeg.rotation.x = swing + (footIk ? (footIk.rightFootWorld[1] - entity.transform.position[1]) * 0.35 : 0);
        if (footIk && Math.abs(footIk.pelvisOffsetY) > 0.002) {
          node.mesh.position.y = footIk.pelvisOffsetY * 0.5;
        }
      }

      if (node.clothGeo && entity.cloth?.enabled) {
        updateClothBannerGeometry(
          node.clothGeo,
          clothMap.get(entity.id) as unknown as Parameters<typeof updateClothBannerGeometry>[1],
          entity.cloth.gridWidth,
          entity.cloth.gridHeight,
          entity.cloth.spacing,
          clockTime,
        );
      }

      if (node.shaderTimeUniform) {
        node.shaderTimeUniform.value = clockTime;
      }

      if (node.contactShadow) {
        const altitude = entity.transform.position[1];
        node.contactShadow.visible = entity.active && altitude >= -0.5 && altitude <= 2.4;
        node.contactShadow.position.set(entity.transform.position[0], 0.012, entity.transform.position[2]);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const [id, node] of this.nodeMap.entries()) {
      this.disposeEntityNode(node, id);
    }
    this.nodeMap.clear();
    for (const tex of this.textureCache.values()) tex.dispose();
    this.textureCache.clear();
    for (const vEntry of this.videoPool.values()) {
      vEntry.video.pause();
      vEntry.video.removeAttribute('src');
      vEntry.video.load();
      vEntry.texture.dispose();
    }
    this.videoPool.clear();
    this.contactShadowMat.dispose();
    this.geoCube.dispose();
    this.geoSphere.dispose();
    this.geoPlane.dispose();
    this.geoWaterPlane.dispose();
    this.geoCylinder.dispose();
    this.geoCapsule.dispose();
    this.geoWheel.dispose();
    this.wheelSharedMat.dispose();
    this.geoContactShadow.dispose();
    this.geoLightProxy.dispose();
    this.geoCamProxy.dispose();
  }
}
