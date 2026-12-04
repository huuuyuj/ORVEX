import { EntityData, PrefabDocument, SceneDocument, Vec3 } from './types';

function generateEntityId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function collectEntitySubtree(scene: SceneDocument, rootId: string): EntityData[] {
  const byId = new Map<string, EntityData>(scene.entities.map((e) => [e.id, e]));
  const root = byId.get(rootId);
  if (!root) return [];

  const result: EntityData[] = [];
  const queue: string[] = [rootId];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const currId = queue.shift()!;
    if (visited.has(currId)) continue;
    visited.add(currId);
    const ent = byId.get(currId);
    if (!ent) continue;
    result.push(structuredClone(ent));
    for (const child of scene.entities) {
      if (child.parentId === currId && !visited.has(child.id)) {
        queue.push(child.id);
      }
    }
  }
  return result;
}

export function createPrefabFromEntity(
  scene: SceneDocument,
  rootEntityId: string,
  prefabName?: string,
): PrefabDocument | null {
  const subtree = collectEntitySubtree(scene, rootEntityId);
  if (subtree.length === 0) return null;

  const root = subtree[0];
  root.parentId = null;
  const resolvedName = (prefabName || root.name || 'Prefab').trim();

  return {
    version: 1,
    name: resolvedName,
    rootEntityId: root.id,
    entities: subtree,
    createdAt: new Date().toISOString(),
  };
}

export function instantiatePrefabIntoScene(
  scene: SceneDocument,
  prefab: PrefabDocument,
  prefabAssetPath: string,
  worldPosition?: Vec3,
  parentId: string | null = null,
): { scene: SceneDocument; rootEntityId: string | null } {
  if (!prefab.entities || prefab.entities.length === 0) {
    return { scene, rootEntityId: null };
  }

  const nextScene = structuredClone(scene);
  const idMap = new Map<string, string>();
  for (const ent of prefab.entities) {
    idMap.set(ent.id, generateEntityId());
  }

  const instantiatedRootId = idMap.get(prefab.rootEntityId) ?? idMap.get(prefab.entities[0].id) ?? null;
  const clones: EntityData[] = prefab.entities.map((src, idx) => {
    const clone = structuredClone(src);
    const newId = idMap.get(src.id)!;
    const isRoot = src.id === prefab.rootEntityId || idx === 0;
    clone.id = newId;
    clone.parentId = isRoot ? parentId : (src.parentId ? idMap.get(src.parentId) ?? instantiatedRootId : instantiatedRootId);
    clone.prefabRef = {
      prefabAssetPath,
      prefabName: prefab.name,
      sourceEntityId: src.id,
    };
    if (isRoot && worldPosition) {
      clone.transform.position = [...worldPosition];
    }
    return clone;
  });

  nextScene.entities.push(...clones);
  return { scene: nextScene, rootEntityId: instantiatedRootId };
}

export function revertPrefabInstance(
  scene: SceneDocument,
  instanceRootId: string,
  prefab: PrefabDocument,
): SceneDocument {
  const targetRoot = scene.entities.find((e) => e.id === instanceRootId);
  if (!targetRoot?.prefabRef) return scene;

  const next = structuredClone(scene);
  const bySource = new Map<string, EntityData>(prefab.entities.map((e) => [e.id, e]));
  const savedWorldPos: Vec3 = [...targetRoot.transform.position];

  for (let i = 0; i < next.entities.length; i++) {
    const ent = next.entities[i];
    if (ent.prefabRef?.prefabAssetPath !== targetRoot.prefabRef.prefabAssetPath) continue;
    const template = bySource.get(ent.prefabRef.sourceEntityId);
    if (!template) continue;
    const isRoot = ent.id === instanceRootId;
    const restored = structuredClone(template);
    restored.id = ent.id;
    restored.parentId = ent.parentId;
    restored.prefabRef = ent.prefabRef;
    if (isRoot) {
      restored.transform.position = savedWorldPos;
    }
    next.entities[i] = restored;
  }

  return next;
}
