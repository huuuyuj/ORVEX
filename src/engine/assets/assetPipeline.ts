import { AssetEntry, SceneDocument, ScriptAssetFile } from '../core/types';

export interface AssetDependencyEdge {
  fromEntityId: string;
  fromEntityName: string;
  referenceKind:
    | 'Mesh'
    | 'Material'
    | 'Shader'
    | 'Texture'
    | 'HDRI'
    | 'Audio'
    | 'Video'
    | 'Script'
    | 'Prefab'
    | 'Decal';
  targetPath: string;
  resolvedUuid: string | null;
  status: 'Resolved' | 'Missing';
}

export interface AssetToAssetDependency {
  fromAssetPath: string;
  toAssetPath: string;
  kind: 'MaterialTexture' | 'MaterialShader' | 'ObjMtl' | 'PrefabRef' | 'ShaderTexture';
  status: 'Resolved' | 'Missing';
}

export interface AssetPipelineNode {
  uuid: string;
  name: string;
  path: string;
  category: string;
  extension: string;
  sizeBytes: number;
  referenceCount: number;
  referencedBy: string[];
  dependencies: string[];
}

export interface AssetDependencyGraph {
  nodes: AssetPipelineNode[];
  edges: AssetDependencyEdge[];
  assetDependencies: AssetToAssetDependency[];
  cycles: string[][];
  missingCount: number;
  unusedCount: number;
  categoryCounts: Record<string, number>;
}

export function normalizeAssetPathKey(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^Assets\//i, '')
    .toLowerCase();
}

export function resolveAssetByGuidOrPath(
  assets: AssetEntry[],
  guidOrPath: string,
): AssetEntry | undefined {
  const query = guidOrPath.trim();
  if (!query) return undefined;
  const byGuid = assets.find((a) => a.uuid === query);
  if (byGuid) return byGuid;
  const key = normalizeAssetPathKey(query);
  return assets.find(
    (a) =>
      normalizeAssetPathKey(a.path || a.assetPath) === key ||
      a.name.toLowerCase() === key,
  );
}

/**
 * Global GUID-indexed Asset Database.
 * Maintains bidirectional GUID <-> Path lookups so renaming or moving assets preserves
 * scene references automatically.
 */
export class AssetDatabase {
  private byGuid = new Map<string, AssetEntry>();
  private byNormalizedPath = new Map<string, AssetEntry>();

  constructor(assets: AssetEntry[] = []) {
    this.rebuild(assets);
  }

  public rebuild(assets: AssetEntry[]): void {
    this.byGuid.clear();
    this.byNormalizedPath.clear();
    for (const asset of assets) {
      if (asset.uuid) {
        this.byGuid.set(asset.uuid, asset);
      }
      const key = normalizeAssetPathKey(asset.path || asset.assetPath || asset.name);
      if (key) {
        this.byNormalizedPath.set(key, asset);
      }
    }
  }

  public getByGuid(guid: string | undefined | null): AssetEntry | undefined {
    if (!guid) return undefined;
    return this.byGuid.get(guid);
  }

  public getByPath(rawPath: string | undefined | null): AssetEntry | undefined {
    if (!rawPath) return undefined;
    return this.byNormalizedPath.get(normalizeAssetPathKey(rawPath));
  }

  public resolve(guidOrPath: string | undefined | null, fallbackPath?: string): AssetEntry | undefined {
    if (guidOrPath) {
      const byId = this.byGuid.get(guidOrPath.trim());
      if (byId) return byId;
      const byP = this.getByPath(guidOrPath);
      if (byP) return byP;
    }
    if (fallbackPath) {
      return this.getByPath(fallbackPath);
    }
    return undefined;
  }

  public listAll(): AssetEntry[] {
    return Array.from(this.byGuid.values());
  }

  /**
   * Relinks all asset references in a SceneDocument:
   * - Populates missing `*Guid` fields from matching paths
   * - Updates stale `*Path` fields if an asset with matching `Guid` was renamed/moved!
   */
  public relinkSceneReferences(scene: SceneDocument): { scene: SceneDocument; relinkedCount: number } {
    let relinkedCount = 0;
    const next = structuredClone(scene);

    const syncPair = (
      currentPath: string | undefined,
      currentGuid: string | undefined,
    ): { path: string; guid?: string } => {
      if (currentGuid) {
        const match = this.byGuid.get(currentGuid);
        if (match && match.path !== currentPath) {
          relinkedCount += 1;
          return { path: match.path, guid: match.uuid };
        }
        if (match) return { path: currentPath || match.path, guid: match.uuid };
      }
      if (currentPath) {
        const match = this.getByPath(currentPath);
        if (match) {
          if (currentGuid !== match.uuid) relinkedCount += 1;
          return { path: match.path, guid: match.uuid };
        }
      }
      return { path: currentPath ?? '', guid: currentGuid };
    };

    for (const ent of next.entities) {
      if (ent.meshRenderer) {
        const mr = ent.meshRenderer;
        if (mr.meshAssetPath || mr.meshAssetGuid) {
          const r = syncPair(mr.meshAssetPath, mr.meshAssetGuid);
          mr.meshAssetPath = r.path;
          mr.meshAssetGuid = r.guid;
        }
        if (mr.materialAssetPath || mr.materialAssetGuid) {
          const r = syncPair(mr.materialAssetPath, mr.materialAssetGuid);
          mr.materialAssetPath = r.path;
          mr.materialAssetGuid = r.guid;
        }
        if (mr.albedoTexturePath || mr.albedoTextureGuid) {
          const r = syncPair(mr.albedoTexturePath, mr.albedoTextureGuid);
          mr.albedoTexturePath = r.path;
          mr.albedoTextureGuid = r.guid;
        }
        if (mr.normalMapPath || mr.normalMapGuid) {
          const r = syncPair(mr.normalMapPath, mr.normalMapGuid);
          mr.normalMapPath = r.path;
          mr.normalMapGuid = r.guid;
        }
        if (mr.roughnessMapPath || mr.roughnessMapGuid) {
          const r = syncPair(mr.roughnessMapPath, mr.roughnessMapGuid);
          mr.roughnessMapPath = r.path;
          mr.roughnessMapGuid = r.guid;
        }
        if (mr.metallicMapPath || mr.metallicMapGuid) {
          const r = syncPair(mr.metallicMapPath, mr.metallicMapGuid);
          mr.metallicMapPath = r.path;
          mr.metallicMapGuid = r.guid;
        }
        if (mr.aoMapPath || mr.aoMapGuid) {
          const r = syncPair(mr.aoMapPath, mr.aoMapGuid);
          mr.aoMapPath = r.path;
          mr.aoMapGuid = r.guid;
        }
        if (mr.emissiveMapPath || mr.emissiveMapGuid) {
          const r = syncPair(mr.emissiveMapPath, mr.emissiveMapGuid);
          mr.emissiveMapPath = r.path;
          mr.emissiveMapGuid = r.guid;
        }
        if (mr.shaderGraphAssetPath || mr.shaderGraphAssetGuid) {
          const r = syncPair(mr.shaderGraphAssetPath, mr.shaderGraphAssetGuid);
          mr.shaderGraphAssetPath = r.path;
          mr.shaderGraphAssetGuid = r.guid;
        }
      }
      if (ent.audioSource && (ent.audioSource.clipPath || ent.audioSource.clipGuid)) {
        const r = syncPair(ent.audioSource.clipPath, ent.audioSource.clipGuid);
        ent.audioSource.clipPath = r.path;
        ent.audioSource.clipGuid = r.guid;
      }
      if (ent.script && (ent.script.scriptAssetPath || ent.script.scriptAssetGuid)) {
        const r = syncPair(ent.script.scriptAssetPath, ent.script.scriptAssetGuid);
        ent.script.scriptAssetPath = r.path;
        ent.script.scriptAssetGuid = r.guid;
      }
      if (ent.prefabRef && (ent.prefabRef.prefabAssetPath || ent.prefabRef.prefabGuid)) {
        const r = syncPair(ent.prefabRef.prefabAssetPath, ent.prefabRef.prefabGuid);
        ent.prefabRef.prefabAssetPath = r.path;
        ent.prefabRef.prefabGuid = r.guid;
      }
    }

    return { scene: next, relinkedCount };
  }
}

export function buildAssetDependencyGraph(
  scene: SceneDocument,
  assets: AssetEntry[],
  scripts: ScriptAssetFile[] = [],
): AssetDependencyGraph {
  const nodesMap = new Map<string, AssetPipelineNode>();
  const byGuidMap = new Map<string, AssetPipelineNode>();
  const categoryCounts: Record<string, number> = {};

  for (const a of assets) {
    const key = normalizeAssetPathKey(a.path || a.assetPath || a.name);
    categoryCounts[a.category] = (categoryCounts[a.category] ?? 0) + 1;
    const node: AssetPipelineNode = {
      uuid: a.uuid,
      name: a.name,
      path: a.path || a.assetPath,
      category: a.category,
      extension: a.extension || a.ext,
      sizeBytes: a.sizeBytes ?? a.size ?? 0,
      referenceCount: 0,
      referencedBy: [],
      dependencies: [],
    };
    nodesMap.set(key, node);
    if (a.uuid) byGuidMap.set(a.uuid, node);
  }

  for (const sc of scripts) {
    const key = normalizeAssetPathKey(sc.assetPath || sc.filename);
    if (!nodesMap.has(key)) {
      categoryCounts.Script = (categoryCounts.Script ?? 0) + 1;
      nodesMap.set(key, {
        uuid: `script:${sc.filename}`,
        name: sc.filename,
        path: sc.assetPath || `Assets/Scripts/${sc.filename}`,
        category: 'Script',
        extension: '.cs',
        sizeBytes: sc.content.length,
        referenceCount: 0,
        referencedBy: [],
        dependencies: [],
      });
    }
  }

  const edges: AssetDependencyEdge[] = [];

  const recordRef = (
    entityId: string,
    entityName: string,
    kind: AssetDependencyEdge['referenceKind'],
    rawPath?: string,
    rawGuid?: string,
  ) => {
    const cleaned = (rawPath ?? '').trim();
    const cleanedGuid = (rawGuid ?? '').trim();
    if (!cleaned && !cleanedGuid) return;
    if (cleaned && /^(procedural:|builtin:|data:|blob:)/i.test(cleaned)) return;

    let node = cleanedGuid ? byGuidMap.get(cleanedGuid) : undefined;
    if (!node && cleaned) {
      const key = normalizeAssetPathKey(cleaned);
      node = nodesMap.get(key);
    }
    if (!node && kind === 'Script' && cleaned) {
      const scMatch = scripts.find(
        (s) =>
          s.className === cleaned ||
          s.filename.toLowerCase() === cleaned.toLowerCase(),
      );
      if (scMatch) {
        node = nodesMap.get(normalizeAssetPathKey(scMatch.assetPath || scMatch.filename));
      }
    }

    if (node) {
      node.referenceCount += 1;
      if (!node.referencedBy.includes(entityName)) {
        node.referencedBy.push(entityName);
      }
      edges.push({
        fromEntityId: entityId,
        fromEntityName: entityName,
        referenceKind: kind,
        targetPath: cleaned || node.path,
        resolvedUuid: node.uuid,
        status: 'Resolved',
      });
    } else {
      edges.push({
        fromEntityId: entityId,
        fromEntityName: entityName,
        referenceKind: kind,
        targetPath: cleaned || cleanedGuid,
        resolvedUuid: null,
        status: 'Missing',
      });
    }
  };

  if (scene.environment?.environmentHdriPath) {
    recordRef(
      'environment',
      'Environment',
      'HDRI',
      scene.environment.environmentHdriPath,
    );
  }

  for (const ent of scene.entities) {
    if (ent.meshRenderer?.enabled) {
      const mr = ent.meshRenderer;
      if (mr.meshType === 'ImportedMesh' || mr.meshAssetPath || mr.meshAssetGuid) {
        recordRef(ent.id, ent.name, 'Mesh', mr.meshAssetPath, mr.meshAssetGuid);
      }
      recordRef(ent.id, ent.name, 'Material', mr.materialAssetPath, mr.materialAssetGuid);
      recordRef(ent.id, ent.name, 'Shader', mr.shaderGraphAssetPath, mr.shaderGraphAssetGuid);
      recordRef(ent.id, ent.name, 'Texture', mr.albedoTexturePath, mr.albedoTextureGuid);
      recordRef(ent.id, ent.name, 'Texture', mr.normalMapPath, mr.normalMapGuid);
      recordRef(ent.id, ent.name, 'Texture', mr.roughnessMapPath, mr.roughnessMapGuid);
      recordRef(ent.id, ent.name, 'Texture', mr.metallicMapPath, mr.metallicMapGuid);
      recordRef(ent.id, ent.name, 'Texture', mr.aoMapPath, mr.aoMapGuid);
      recordRef(ent.id, ent.name, 'Texture', mr.emissiveMapPath, mr.emissiveMapGuid);
      recordRef(ent.id, ent.name, 'Video', mr.videoTexturePath);
    }
    if (ent.audioSource?.enabled && (ent.audioSource.clipPath || ent.audioSource.clipGuid)) {
      recordRef(ent.id, ent.name, 'Audio', ent.audioSource.clipPath, ent.audioSource.clipGuid);
    }
    if (ent.videoPlayer?.enabled && ent.videoPlayer.videoPath) {
      recordRef(ent.id, ent.name, 'Video', ent.videoPlayer.videoPath);
    }
    if (ent.decal?.enabled && ent.decal.albedoTexturePath) {
      recordRef(ent.id, ent.name, 'Decal', ent.decal.albedoTexturePath);
    }
    if (ent.prefabRef && (ent.prefabRef.prefabAssetPath || ent.prefabRef.prefabGuid)) {
      recordRef(ent.id, ent.name, 'Prefab', ent.prefabRef.prefabAssetPath, ent.prefabRef.prefabGuid);
    }
    if (ent.script?.enabled) {
      const target = ent.script.scriptAssetPath || ent.script.className;
      const builtIns = new Set(['SpinCube', 'OrbitLight', 'BouncePhysics', 'PlayerMover']);
      if (target && !builtIns.has(target)) {
        recordRef(ent.id, ent.name, 'Script', target, ent.script.scriptAssetGuid);
      }
    }
  }

  const assetDependencies: AssetToAssetDependency[] = [];
  for (const a of assets) {
    const srcPath = a.path || a.assetPath;
    const srcNode = nodesMap.get(normalizeAssetPathKey(srcPath));
    if (!srcNode) continue;
    const mtllib = typeof a.formatInfo?.mtllib === 'string' ? a.formatInfo.mtllib : '';
    if (mtllib) {
      const parentFolder = srcPath.includes('/') ? srcPath.slice(0, srcPath.lastIndexOf('/') + 1) : 'Assets/Models/';
      const mtlTarget = `${parentFolder}${mtllib}`;
      const targetNode = nodesMap.get(normalizeAssetPathKey(mtlTarget));
      assetDependencies.push({
        fromAssetPath: srcPath,
        toAssetPath: targetNode?.path ?? mtlTarget,
        kind: 'ObjMtl',
        status: targetNode ? 'Resolved' : 'Missing',
      });
      if (targetNode) {
        srcNode.dependencies.push(targetNode.path);
        targetNode.referenceCount += 1;
        if (!targetNode.referencedBy.includes(srcNode.name)) {
          targetNode.referencedBy.push(srcNode.name);
        }
      }
    }
  }

  // Detect any cycles in Asset-to-Asset graph via DFS
  const cycles: string[][] = [];
  const visitState = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const dfsCycle = (p: string) => {
    const k = normalizeAssetPathKey(p);
    visitState.set(k, 1);
    stack.push(p);
    const node = nodesMap.get(k);
    if (node) {
      for (const dep of node.dependencies) {
        const dk = normalizeAssetPathKey(dep);
        const st = visitState.get(dk) ?? 0;
        if (st === 1) {
          const idx = stack.findIndex((s) => normalizeAssetPathKey(s) === dk);
          if (idx >= 0) cycles.push([...stack.slice(idx), dep]);
        } else if (st === 0) {
          dfsCycle(dep);
        }
      }
    }
    stack.pop();
    visitState.set(k, 2);
  };
  for (const n of nodesMap.values()) {
    if ((visitState.get(normalizeAssetPathKey(n.path)) ?? 0) === 0) {
      dfsCycle(n.path);
    }
  }

  const nodes = Array.from(nodesMap.values()).sort((a, b) =>
    a.path.localeCompare(b.path),
  );
  const missingCount =
    edges.filter((e) => e.status === 'Missing').length +
    assetDependencies.filter((d) => d.status === 'Missing').length;
  const unusedCount = nodes.filter((n) => n.referenceCount === 0).length;

  return {
    nodes,
    edges,
    assetDependencies,
    cycles,
    missingCount,
    unusedCount,
    categoryCounts,
  };
}

export interface AssetImportMeta {
  assetPath: string;
  guid?: string;
  category?: string;
  filterMode: 'Point' | 'Bilinear' | 'Trilinear';
  srgb: boolean;
  compression: 'None' | 'DXT' | 'ASTC' | 'KTX2_Basis';
  generateMipmaps: boolean;
  maxTextureSize: 512 | 1024 | 2048 | 4096;
  generateColliders: boolean;
  scaleFactor: number;
  optimizeMesh: boolean;
  generateLods: boolean;
  lod1Ratio: number;
  lod2Ratio: number;
  addressableAddress?: string;
  addressableLabels?: string[];
  bundleName?: string;
}

const ASSET_META_STORAGE_KEY = 'orvex.assetImportMeta.v1';

export function getDefaultAssetImportMeta(assetPath: string, category?: string): AssetImportMeta {
  const isModel = category === 'Model3D' || /\.(glb|gltf|fbx|obj|dae|stl|ply)$/i.test(assetPath);
  const isNormal = /normal|_nrm|_n\./i.test(assetPath);
  const isAudio = category === 'Audio' || /\.(wav|mp3|ogg|flac)$/i.test(assetPath);
  const baseAddr = assetPath.replace(/^Assets\//i, '').replace(/\.[^.]+$/, '');
  return {
    assetPath,
    category,
    filterMode: 'Bilinear',
    srgb: !isNormal && !isModel && !isAudio,
    compression: isModel || isAudio ? 'None' : 'KTX2_Basis',
    generateMipmaps: !isModel && !isAudio,
    maxTextureSize: 2048,
    generateColliders: isModel,
    scaleFactor: 1.0,
    optimizeMesh: isModel,
    generateLods: isModel,
    lod1Ratio: 0.5,
    lod2Ratio: 0.25,
    addressableAddress: baseAddr,
    addressableLabels: category ? [category.toLowerCase()] : ['default'],
    bundleName: 'core-assets.orvexbundle',
  };
}

export function loadAllAssetImportMeta(): Record<string, AssetImportMeta> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ASSET_META_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, AssetImportMeta>) : {};
  } catch {
    return {};
  }
}

export function getAssetImportMeta(assetPath: string, category?: string): AssetImportMeta {
  const all = loadAllAssetImportMeta();
  const key = normalizeAssetPathKey(assetPath);
  return { ...getDefaultAssetImportMeta(assetPath, category), ...(all[key] ?? {}) };
}

export function saveAssetImportMeta(meta: AssetImportMeta): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const all = loadAllAssetImportMeta();
    all[normalizeAssetPathKey(meta.assetPath)] = meta;
    localStorage.setItem(ASSET_META_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchAssetImportMetaFromServer(
  assetPath: string,
  category?: string,
): Promise<AssetImportMeta> {
  const local = getAssetImportMeta(assetPath, category);
  try {
    const res = await fetch(`/api/assets/meta?path=${encodeURIComponent(assetPath)}`);
    if (!res.ok) return local;
    const data = (await res.json()) as { meta?: Partial<AssetImportMeta> };
    if (data.meta) {
      const merged: AssetImportMeta = { ...local, ...data.meta, assetPath };
      saveAssetImportMeta(merged);
      return merged;
    }
  } catch {
    // fallback to local
  }
  return local;
}

export async function saveAssetImportMetaToServer(
  meta: AssetImportMeta,
  reprocess = true,
): Promise<{ ok: boolean; meta: AssetImportMeta; message?: string }> {
  saveAssetImportMeta(meta);
  try {
    const res = await fetch('/api/assets/meta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetPath: meta.assetPath, meta, reprocess }),
    });
    if (!res.ok) return { ok: false, meta, message: `HTTP ${res.status}` };
    const data = (await res.json()) as { ok?: boolean; meta?: AssetImportMeta; message?: string };
    const merged = { ...meta, ...(data.meta ?? {}) };
    saveAssetImportMeta(merged);
    return { ok: Boolean(data.ok), meta: merged, message: data.message };
  } catch {
    return { ok: false, meta, message: 'Server unreachable; saved locally' };
  }
}

const ASSET_REF_PATH_KEYS = new Set([
  'meshAssetPath',
  'materialAssetPath',
  'albedoTexturePath',
  'normalMapPath',
  'roughnessMapPath',
  'metallicMapPath',
  'aoMapPath',
  'emissiveMapPath',
  'shaderGraphAssetPath',
  'videoTexturePath',
  'clipPath',
  'scriptAssetPath',
  'prefabAssetPath',
  'basePrefabPath',
  'videoPath',
  'environmentHdriPath',
  'splatTexturePath',
  'diffuseTexturePath',
  'assetPath',
]);

const ASSET_REF_UUID_PAIR: Record<string, string> = {
  meshAssetPath: 'meshAssetGuid',
  materialAssetPath: 'materialAssetGuid',
  albedoTexturePath: 'albedoTextureGuid',
  normalMapPath: 'normalMapGuid',
  roughnessMapPath: 'roughnessMapGuid',
  metallicMapPath: 'metallicMapGuid',
  aoMapPath: 'aoMapGuid',
  emissiveMapPath: 'emissiveMapGuid',
  shaderGraphAssetPath: 'shaderGraphAssetGuid',
  clipPath: 'clipGuid',
  scriptAssetPath: 'scriptAssetGuid',
  prefabAssetPath: 'prefabGuid',
  basePrefabPath: 'basePrefabGuid',
};

/**
 * Recursively updates all asset path references (and matching GUID pairs) inside a
 * SceneDocument or PrefabDocument when an asset is renamed or moved.
 */
export function refactorAssetReferencesInDocument<T>(
  document: T,
  oldAssetPath: string,
  newAssetPath: string,
  assetUuid?: string,
): { updatedDoc: T; updatedReferenceCount: number } {
  const oldKey = normalizeAssetPathKey(oldAssetPath);
  const formattedNew = newAssetPath.startsWith('Assets/')
    ? newAssetPath
    : `Assets/${newAssetPath.replace(/^\/+/, '').replace(/^Assets\//i, '')}`;
  let updatedReferenceCount = 0;

  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      return node.map(visit);
    }
    if (node && typeof node === 'object') {
      const rec = node as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rec)) {
        if (typeof v === 'string' && ASSET_REF_PATH_KEYS.has(k)) {
          const guidKey = ASSET_REF_UUID_PAIR[k];
          const matchesUuid = Boolean(assetUuid && guidKey && rec[guidKey] === assetUuid);
          const matchesPath = v.trim().length > 0 && normalizeAssetPathKey(v) === oldKey;
          if ((matchesPath || matchesUuid) && v !== formattedNew) {
            out[k] = formattedNew;
            updatedReferenceCount += 1;
            continue;
          }
        }
        out[k] = visit(v);
      }
      return out;
    }
    return node;
  };

  const updatedDoc = visit(structuredClone(document)) as T;
  return { updatedDoc, updatedReferenceCount };
}

export interface OrvexMaterialAsset {
  version: 1;
  name: string;
  albedoColor: [number, number, number, number];
  metallic: number;
  roughness: number;
  emissiveColor: [number, number, number];
  emissiveStrength: number;
  normalStrength: number;
  albedoTexturePath?: string;
  albedoTextureGuid?: string;
  normalMapPath?: string;
  normalMapGuid?: string;
  roughnessMapPath?: string;
  roughnessMapGuid?: string;
  metallicMapPath?: string;
  metallicMapGuid?: string;
  aoMapPath?: string;
  aoMapGuid?: string;
  emissiveMapPath?: string;
  emissiveMapGuid?: string;
  sourceAssetPath?: string;
  generatedAt: string;
}

export type PbrTextureChannel =
  | 'albedo'
  | 'normal'
  | 'roughness'
  | 'metallic'
  | 'ao'
  | 'emissive'
  | null;

const PBR_SUFFIX_REGEX =
  /[_.-](albedo|basecolor|base_color|diffuse|diff|col|color|normal|norm|nrm|bump|roughness|rough|rgh|metallic|metal|metalness|met|ao|occlusion|ambient_occlusion|emissive|emit|glow)$/i;

export function detectPbrTextureChannel(assetPath: string): PbrTextureChannel {
  const base = assetPath.split('/').pop()?.replace(/\.[^.]+$/, '') ?? '';
  const lower = base.toLowerCase();
  if (/(?:^|[_.-])(normal|norm|nrm|bump)$/.test(lower)) return 'normal';
  if (/(?:^|[_.-])(roughness|rough|rgh)$/.test(lower)) return 'roughness';
  if (/(?:^|[_.-])(metallic|metal|metalness|met)$/.test(lower)) return 'metallic';
  if (/(?:^|[_.-])(ao|occlusion|ambient_occlusion)$/.test(lower)) return 'ao';
  if (/(?:^|[_.-])(emissive|emit|glow)$/.test(lower)) return 'emissive';
  if (/(?:^|[_.-])(albedo|basecolor|base_color|diffuse|diff|col|color)$/.test(lower)) return 'albedo';
  return null;
}

export function extractPbrMaterialStem(assetPath: string): string {
  const filename = assetPath.split('/').pop()?.replace(/\.[^.]+$/, '') ?? 'Material';
  const stripped = filename.replace(PBR_SUFFIX_REGEX, '').trim();
  return stripped || filename || 'Material';
}

/**
 * Automatically pairs PBR textures sharing a material stem (e.g. Crate_albedo, Crate_normal,
 * Crate_roughness, Crate_metallic, Crate_ao, Crate_emissive) into a ready-to-save .orvexmat payload.
 */
export function generatePbrMaterialFromAssetSet(
  primaryAssetPath: string,
  allAssets: AssetEntry[],
): {
  material: OrvexMaterialAsset;
  materialAssetPath: string;
  matchedChannels: PbrTextureChannel[];
} {
  const stem = extractPbrMaterialStem(primaryAssetPath);
  const stemLower = stem.toLowerCase();
  const isTextureFile = /\.(png|jpg|jpeg|webp|tga|ktx2)$/i.test(primaryAssetPath);

  const matchedChannels: PbrTextureChannel[] = [];
  const mat: OrvexMaterialAsset = {
    version: 1,
    name: `${stem}_Mat`,
    albedoColor: [1, 1, 1, 1],
    metallic: 0.08,
    roughness: 0.65,
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
    normalStrength: 1.0,
    sourceAssetPath: primaryAssetPath,
    generatedAt: new Date().toISOString(),
  };

  for (const asset of allAssets) {
    const p = asset.path || asset.assetPath;
    if (!/\.(png|jpg|jpeg|webp|tga|ktx2)$/i.test(p)) continue;
    const candidateStem = extractPbrMaterialStem(p).toLowerCase();
    if (candidateStem !== stemLower && !candidateStem.startsWith(`${stemLower}_`)) continue;

    const channel = detectPbrTextureChannel(p) ?? (normalizeAssetPathKey(p) === normalizeAssetPathKey(primaryAssetPath) && isTextureFile ? 'albedo' : null);
    if (!channel) continue;

    if (channel === 'albedo' && !mat.albedoTexturePath) {
      mat.albedoTexturePath = p;
      mat.albedoTextureGuid = asset.uuid || undefined;
      matchedChannels.push('albedo');
    } else if (channel === 'normal' && !mat.normalMapPath) {
      mat.normalMapPath = p;
      mat.normalMapGuid = asset.uuid || undefined;
      matchedChannels.push('normal');
    } else if (channel === 'roughness' && !mat.roughnessMapPath) {
      mat.roughnessMapPath = p;
      mat.roughnessMapGuid = asset.uuid || undefined;
      mat.roughness = 1.0;
      matchedChannels.push('roughness');
    } else if (channel === 'metallic' && !mat.metallicMapPath) {
      mat.metallicMapPath = p;
      mat.metallicMapGuid = asset.uuid || undefined;
      mat.metallic = 1.0;
      matchedChannels.push('metallic');
    } else if (channel === 'ao' && !mat.aoMapPath) {
      mat.aoMapPath = p;
      mat.aoMapGuid = asset.uuid || undefined;
      matchedChannels.push('ao');
    } else if (channel === 'emissive' && !mat.emissiveMapPath) {
      mat.emissiveMapPath = p;
      mat.emissiveMapGuid = asset.uuid || undefined;
      mat.emissiveColor = [1, 1, 1];
      mat.emissiveStrength = 1.2;
      matchedChannels.push('emissive');
    }
  }

  // If primary was a single generic texture with no explicit suffix, bind it as albedo
  if (isTextureFile && matchedChannels.length === 0) {
    const selfEntry = resolveAssetByGuidOrPath(allAssets, primaryAssetPath);
    mat.albedoTexturePath = selfEntry?.path ?? primaryAssetPath;
    mat.albedoTextureGuid = selfEntry?.uuid || undefined;
    matchedChannels.push('albedo');
  }

  return {
    material: mat,
    materialAssetPath: `Assets/Materials/${stem}.orvexmat`,
    matchedChannels,
  };
}

export function parseOrvexMaterialJson(text: string): Partial<OrvexMaterialAsset> | null {
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as Partial<OrvexMaterialAsset>;
  } catch {
    return null;
  }
}
