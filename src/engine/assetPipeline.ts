import { AssetEntry, SceneDocument, ScriptAssetFile } from './types';

export interface AssetDependencyEdge {
  fromEntityId: string;
  fromEntityName: string;
  referenceKind:
    | 'Mesh'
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

export interface AssetPipelineNode {
  uuid: string;
  name: string;
  path: string;
  category: string;
  extension: string;
  sizeBytes: number;
  referenceCount: number;
  referencedBy: string[];
}

export interface AssetDependencyGraph {
  nodes: AssetPipelineNode[];
  edges: AssetDependencyEdge[];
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

export function buildAssetDependencyGraph(
  scene: SceneDocument,
  assets: AssetEntry[],
  scripts: ScriptAssetFile[] = [],
): AssetDependencyGraph {
  const nodesMap = new Map<string, AssetPipelineNode>();
  const categoryCounts: Record<string, number> = {};

  for (const a of assets) {
    const key = normalizeAssetPathKey(a.path || a.assetPath || a.name);
    categoryCounts[a.category] = (categoryCounts[a.category] ?? 0) + 1;
    nodesMap.set(key, {
      uuid: a.uuid,
      name: a.name,
      path: a.path || a.assetPath,
      category: a.category,
      extension: a.extension || a.ext,
      sizeBytes: a.sizeBytes ?? a.size ?? 0,
      referenceCount: 0,
      referencedBy: [],
    });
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
      });
    }
  }

  const edges: AssetDependencyEdge[] = [];

  const recordRef = (
    entityId: string,
    entityName: string,
    kind: AssetDependencyEdge['referenceKind'],
    rawPath?: string,
  ) => {
    const cleaned = (rawPath ?? '').trim();
    if (!cleaned) return;
    // Ignore generated/runtime URLs or procedural placeholders
    if (/^(procedural:|builtin:|data:|blob:)/i.test(cleaned)) return;

    const key = normalizeAssetPathKey(cleaned);
    let node = nodesMap.get(key);
    if (!node && kind === 'Script') {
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
        targetPath: cleaned,
        resolvedUuid: node.uuid,
        status: 'Resolved',
      });
    } else {
      edges.push({
        fromEntityId: entityId,
        fromEntityName: entityName,
        referenceKind: kind,
        targetPath: cleaned,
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
      if (mr.meshType === 'ImportedMesh') {
        recordRef(ent.id, ent.name, 'Mesh', mr.meshAssetPath);
      }
      recordRef(ent.id, ent.name, 'Texture', mr.albedoTexturePath);
      recordRef(ent.id, ent.name, 'Texture', mr.normalMapPath);
      recordRef(ent.id, ent.name, 'Texture', mr.roughnessMapPath);
      recordRef(ent.id, ent.name, 'Texture', mr.metallicMapPath);
      recordRef(ent.id, ent.name, 'Texture', mr.aoMapPath);
      recordRef(ent.id, ent.name, 'Texture', mr.emissiveMapPath);
      recordRef(ent.id, ent.name, 'Video', mr.videoTexturePath);
    }
    if (ent.audioSource?.enabled && ent.audioSource.clipPath) {
      recordRef(ent.id, ent.name, 'Audio', ent.audioSource.clipPath);
    }
    if (ent.videoPlayer?.enabled && ent.videoPlayer.videoPath) {
      recordRef(ent.id, ent.name, 'Video', ent.videoPlayer.videoPath);
    }
    if (ent.decal?.enabled && ent.decal.albedoTexturePath) {
      recordRef(ent.id, ent.name, 'Decal', ent.decal.albedoTexturePath);
    }
    if (ent.prefabRef?.prefabAssetPath) {
      recordRef(ent.id, ent.name, 'Prefab', ent.prefabRef.prefabAssetPath);
    }
    if (ent.script?.enabled) {
      const target = ent.script.scriptAssetPath || ent.script.className;
      const builtIns = new Set(['SpinCube', 'OrbitLight', 'BouncePhysics', 'PlayerMover']);
      if (target && !builtIns.has(target)) {
        recordRef(ent.id, ent.name, 'Script', target);
      }
    }
  }

  const nodes = Array.from(nodesMap.values()).sort((a, b) =>
    a.path.localeCompare(b.path),
  );
  const missingCount = edges.filter((e) => e.status === 'Missing').length;
  const unusedCount = nodes.filter((n) => n.referenceCount === 0).length;

  return {
    nodes,
    edges,
    missingCount,
    unusedCount,
    categoryCounts,
  };
}
