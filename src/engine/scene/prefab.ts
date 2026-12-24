import {
  EntityData,
  PrefabDocument,
  PrefabNestedRef,
  PrefabOverrideEntry,
  SceneDocument,
  Vec3,
} from '../core/types';

export const CURRENT_PREFAB_SCHEMA_VERSION = 2;

function generateEntityId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ============================================================================
// RFC 6901 JSON Pointer helpers for Prefab Variants & Instance Overrides
// ============================================================================

export function escapeJsonPointerToken(token: string): string {
  return token.replace(/~/g, '~0').replace(/\//g, '~1');
}

export function unescapeJsonPointerToken(token: string): string {
  return token.replace(/~1/g, '/').replace(/~0/g, '~');
}

export function parseJsonPointer(pointer: string): string[] {
  if (!pointer || pointer === '/') return [];
  const trimmed = pointer.startsWith('/') ? pointer.slice(1) : pointer;
  return trimmed.split('/').map(unescapeJsonPointerToken);
}

export function getAtJsonPointer(target: unknown, pointer: string): unknown {
  const parts = parseJsonPointer(pointer);
  let cur: unknown = target;
  for (const key of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(key);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
    } else {
      cur = (cur as Record<string, unknown>)[key];
    }
  }
  return cur;
}

export function setAtJsonPointer<T>(root: T, pointer: string, value: unknown): T {
  const parts = parseJsonPointer(pointer);
  if (parts.length === 0) return structuredClone(value) as T;
  const clone = structuredClone(root) as Record<string, unknown>;
  let cur: Record<string, unknown> | unknown[] = clone;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const nextIsIndex = /^\d+$/.test(parts[i + 1]);
    if (Array.isArray(cur)) {
      const idx = Number(key);
      if (cur[idx] === undefined || typeof cur[idx] !== 'object' || cur[idx] === null) {
        cur[idx] = nextIsIndex ? [] : {};
      }
      cur = cur[idx] as Record<string, unknown> | unknown[];
    } else {
      const nextVal = cur[key];
      if (nextVal === undefined || typeof nextVal !== 'object' || nextVal === null) {
        cur[key] = nextIsIndex ? [] : {};
      }
      cur = cur[key] as Record<string, unknown> | unknown[];
    }
  }
  const last = parts[parts.length - 1];
  if (Array.isArray(cur)) {
    const idx = Number(last);
    if (Number.isInteger(idx) && idx >= 0) {
      cur[idx] = structuredClone(value);
    }
  } else {
    cur[last] = structuredClone(value);
  }
  return clone as T;
}

const IGNORED_OVERRIDE_ROOT_KEYS = new Set([
  'id',
  'parentId',
  'prefabRef',
]);

function diffObjectToPointers(
  baseVal: unknown,
  curVal: unknown,
  prefix: string,
  out: Array<{ path: string; value: unknown }>,
): void {
  if (Object.is(baseVal, curVal)) return;
  if (
    baseVal === null ||
    curVal === null ||
    typeof baseVal !== 'object' ||
    typeof curVal !== 'object'
  ) {
    out.push({ path: prefix, value: structuredClone(curVal) });
    return;
  }
  if (Array.isArray(baseVal) || Array.isArray(curVal)) {
    if (JSON.stringify(baseVal) !== JSON.stringify(curVal)) {
      out.push({ path: prefix, value: structuredClone(curVal) });
    }
    return;
  }

  const baseObj = baseVal as Record<string, unknown>;
  const curObj = curVal as Record<string, unknown>;
  const keys = new Set([...Object.keys(baseObj), ...Object.keys(curObj)]);
  for (const key of keys) {
    if (!prefix && IGNORED_OVERRIDE_ROOT_KEYS.has(key)) continue;
    const nextPath = `${prefix}/${escapeJsonPointerToken(key)}`;
    if (!(key in curObj)) {
      out.push({ path: nextPath, value: undefined });
    } else if (!(key in baseObj)) {
      out.push({ path: nextPath, value: structuredClone(curObj[key]) });
    } else {
      diffObjectToPointers(baseObj[key], curObj[key], nextPath, out);
    }
  }
}

export function migratePrefabDocument(raw: Partial<PrefabDocument> | unknown): PrefabDocument | null {
  if (!raw || typeof raw !== 'object') return null;
  const input = raw as Partial<PrefabDocument>;
  const entities = Array.isArray(input.entities) ? structuredClone(input.entities) : [];
  if (entities.length === 0 && !input.basePrefabPath && !input.basePrefabGuid) return null;
  const rootEntityId = input.rootEntityId || entities[0]?.id || generateEntityId();
  return {
    version: CURRENT_PREFAB_SCHEMA_VERSION,
    guid: typeof input.guid === 'string' && input.guid.trim() ? input.guid : generateUuidV4(),
    name: typeof input.name === 'string' && input.name.trim() ? input.name.trim() : 'Prefab',
    rootEntityId,
    ...(input.basePrefabGuid ? { basePrefabGuid: input.basePrefabGuid } : {}),
    ...(input.basePrefabPath ? { basePrefabPath: input.basePrefabPath } : {}),
    ...(Array.isArray(input.nestedPrefabs) ? { nestedPrefabs: structuredClone(input.nestedPrefabs) } : {}),
    ...(Array.isArray(input.variantOverrides) ? { variantOverrides: structuredClone(input.variantOverrides) } : {}),
    entities,
    createdAt: input.createdAt || new Date().toISOString(),
  };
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

  // Detect nested prefabs inside children
  const nestedPrefabs: PrefabNestedRef[] = [];
  for (let i = 1; i < subtree.length; i++) {
    const child = subtree[i];
    if (child.prefabRef && child.prefabRef.sourceEntityId && child.prefabRef.prefabAssetPath) {
      const parentInSubtree = subtree.find((e) => e.id === child.parentId);
      const isNestedRoot =
        !parentInSubtree?.prefabRef ||
        parentInSubtree.prefabRef.prefabAssetPath !== child.prefabRef.prefabAssetPath;
      if (isNestedRoot) {
        nestedPrefabs.push({
          localEntityId: child.id,
          prefabGuid: child.prefabRef.prefabGuid,
          prefabAssetPath: child.prefabRef.prefabAssetPath,
        });
      }
    }
  }

  return {
    version: CURRENT_PREFAB_SCHEMA_VERSION,
    guid: generateUuidV4(),
    name: resolvedName,
    rootEntityId: root.id,
    ...(nestedPrefabs.length > 0 ? { nestedPrefabs } : {}),
    entities: subtree,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Creates a Prefab Variant inheriting from a base PrefabDocument with JSON Pointer overrides.
 */
export function createPrefabVariant(
  basePrefab: PrefabDocument,
  basePrefabAssetPath: string,
  variantName: string,
  overrides: PrefabOverrideEntry[] = [],
): PrefabDocument {
  const migratedBase = migratePrefabDocument(basePrefab) ?? basePrefab;
  return {
    version: CURRENT_PREFAB_SCHEMA_VERSION,
    guid: generateUuidV4(),
    name: variantName.trim() || `${migratedBase.name}_Variant`,
    rootEntityId: migratedBase.rootEntityId,
    basePrefabGuid: migratedBase.guid,
    basePrefabPath: basePrefabAssetPath,
    variantOverrides: structuredClone(overrides),
    entities: [], // Inherited dynamically via resolvePrefabHierarchy
    createdAt: new Date().toISOString(),
  };
}

export type PrefabLookupFn = (guidOrPath: string) => PrefabDocument | null | undefined;

/**
 * Resolves Prefab Variant inheritance chains and Nested Prefabs into a flattened,
 * deterministic entity list with cycle protection.
 */
export function resolvePrefabHierarchy(
  prefab: PrefabDocument,
  lookupPrefab?: PrefabLookupFn,
  visitedKeys: Set<string> = new Set(),
): PrefabDocument {
  const normalized = migratePrefabDocument(prefab) ?? prefab;
  const selfKey = normalized.guid || normalized.name;
  if (visitedKeys.has(selfKey)) {
    return normalized;
  }
  const nextVisited = new Set(visitedKeys);
  nextVisited.add(selfKey);

  let resolvedEntities: EntityData[] = structuredClone(normalized.entities);
  let resolvedRootId = normalized.rootEntityId;

  // 1. Resolve Variant inheritance chain
  if ((normalized.basePrefabGuid || normalized.basePrefabPath) && lookupPrefab) {
    const baseRaw =
      (normalized.basePrefabGuid && lookupPrefab(normalized.basePrefabGuid)) ||
      (normalized.basePrefabPath && lookupPrefab(normalized.basePrefabPath));
    if (baseRaw) {
      const baseResolved = resolvePrefabHierarchy(baseRaw, lookupPrefab, nextVisited);
      resolvedEntities = structuredClone(baseResolved.entities);
      resolvedRootId = baseResolved.rootEntityId;
    }
  }

  // Apply variant overrides onto inherited entities
  if (normalized.variantOverrides && normalized.variantOverrides.length > 0) {
    for (const ov of normalized.variantOverrides) {
      const idx = resolvedEntities.findIndex(
        (e) => e.id === ov.targetSourceEntityId || e.prefabRef?.sourceEntityId === ov.targetSourceEntityId,
      );
      if (idx >= 0) {
        resolvedEntities[idx] = setAtJsonPointer(resolvedEntities[idx], ov.path, ov.value);
      }
    }
  }

  // 2. Expand nested prefab references recursively with multi-level hierarchy & override preservation
  if (normalized.nestedPrefabs && normalized.nestedPrefabs.length > 0 && lookupPrefab) {
    for (const nested of normalized.nestedPrefabs) {
      const childRaw =
        (nested.prefabGuid && lookupPrefab(nested.prefabGuid)) ||
        lookupPrefab(nested.prefabAssetPath);
      if (!childRaw) continue;
      const childResolved = resolvePrefabHierarchy(childRaw, lookupPrefab, nextVisited);
      const alreadyPresentIdx = resolvedEntities.findIndex((e) => e.id === nested.localEntityId);

      // Build deterministic ID map for childResolved entities so multi-level grandchildren keep their hierarchy
      const nestedIdMap = new Map<string, string>();
      for (let i = 0; i < childResolved.entities.length; i++) {
        const srcEnt = childResolved.entities[i];
        const isNestedRoot = i === 0 || srcEnt.id === childResolved.rootEntityId;
        nestedIdMap.set(
          srcEnt.id,
          isNestedRoot ? nested.localEntityId : `${nested.localEntityId}__${srcEnt.id}`,
        );
      }

      const overrideMap = new Map<string, PrefabOverrideEntry[]>();
      if (Array.isArray(nested.nestedOverrides)) {
        for (const ov of nested.nestedOverrides) {
          const list = overrideMap.get(ov.targetSourceEntityId) ?? [];
          list.push(ov);
          overrideMap.set(ov.targetSourceEntityId, list);
        }
      }

      for (let i = 0; i < childResolved.entities.length; i++) {
        const srcEnt = childResolved.entities[i];
        const mappedId = nestedIdMap.get(srcEnt.id)!;
        const isNestedRoot = i === 0 || srcEnt.id === childResolved.rootEntityId;
        let clone = structuredClone(srcEnt);

        // Apply nestedOverrides from outer prefab before instance overrides
        const perEntOverrides = overrideMap.get(srcEnt.id) ?? [];
        for (const ov of perEntOverrides) {
          clone = setAtJsonPointer(clone, ov.path, ov.value);
        }

        const existingChildIdx = resolvedEntities.findIndex((e) => e.id === mappedId);
        if (existingChildIdx >= 0) {
          // Preserve materialized overrides stored directly inside the outer prefab
          const materialized = resolvedEntities[existingChildIdx];
          if (materialized.prefabRef?.overrides) {
            for (const ov of materialized.prefabRef.overrides) {
              clone = setAtJsonPointer(clone, ov.path, ov.value);
            }
          }
          clone.id = materialized.id;
          clone.parentId = materialized.parentId;
          clone.prefabRef = {
            prefabAssetPath: nested.prefabAssetPath,
            prefabGuid: childResolved.guid,
            prefabName: childResolved.name,
            sourceEntityId: srcEnt.id,
            nestedChain: [
              ...(srcEnt.prefabRef?.nestedChain ?? []),
              nested.prefabAssetPath,
            ],
            ...(perEntOverrides.length > 0 || materialized.prefabRef?.overrides?.length
              ? {
                  overrides: [
                    ...perEntOverrides,
                    ...(materialized.prefabRef?.overrides ?? []),
                  ],
                }
              : {}),
          };
          resolvedEntities[existingChildIdx] = clone;
          continue;
        }

        if (isNestedRoot && alreadyPresentIdx >= 0) continue;

        clone.id = mappedId;
        if (isNestedRoot) {
          clone.parentId = nested.parentLocalEntityId ?? resolvedRootId;
        } else {
          clone.parentId = srcEnt.parentId
            ? nestedIdMap.get(srcEnt.parentId) ?? nested.localEntityId
            : nested.localEntityId;
        }
        clone.prefabRef = {
          prefabAssetPath: nested.prefabAssetPath,
          prefabGuid: childResolved.guid,
          prefabName: childResolved.name,
          sourceEntityId: srcEnt.id,
          nestedChain: [
            ...(srcEnt.prefabRef?.nestedChain ?? []),
            nested.prefabAssetPath,
          ],
          ...(perEntOverrides.length > 0 ? { overrides: structuredClone(perEntOverrides) } : {}),
        };
        resolvedEntities.push(clone);
      }
    }
  }

  return {
    ...normalized,
    rootEntityId: resolvedRootId,
    entities: resolvedEntities,
  };
}

/**
 * Resolves effective per-property overrides for a scene instance, including nested prefab chains.
 */
export function resolveEffectivePrefabOverrides(
  scene: SceneDocument,
  instanceEntityId: string,
  prefab: PrefabDocument,
  lookupPrefab?: PrefabLookupFn,
): PrefabOverrideEntry[] {
  return computePrefabOverrides(scene, instanceEntityId, prefab, lookupPrefab);
}

/**
 * Applies a deep property override targeting a nested prefab child inside a parent PrefabDocument
 * without mutating the inner child prefab asset.
 */
export function applyNestedPrefabOverride(
  parentPrefab: PrefabDocument,
  nestedLocalEntityId: string,
  overrideEntry: PrefabOverrideEntry,
): PrefabDocument {
  const next = migratePrefabDocument(parentPrefab) ?? structuredClone(parentPrefab);
  const nestedList = Array.isArray(next.nestedPrefabs) ? [...next.nestedPrefabs] : [];
  const nestedIdx = nestedList.findIndex((n) => n.localEntityId === nestedLocalEntityId);
  if (nestedIdx >= 0) {
    const targetNested = structuredClone(nestedList[nestedIdx]);
    const list = targetNested.nestedOverrides ? [...targetNested.nestedOverrides] : [];
    const ovIdx = list.findIndex(
      (o) =>
        o.targetSourceEntityId === overrideEntry.targetSourceEntityId &&
        o.path === overrideEntry.path,
    );
    if (ovIdx >= 0) list[ovIdx] = structuredClone(overrideEntry);
    else list.push(structuredClone(overrideEntry));
    targetNested.nestedOverrides = list;
    nestedList[nestedIdx] = targetNested;
    next.nestedPrefabs = nestedList;
    return next;
  }
  return applyOverrideToPrefab(next, overrideEntry);
}

export function revertNestedPrefabOverride(
  parentPrefab: PrefabDocument,
  nestedLocalEntityId: string,
  targetSourceEntityId: string,
  path: string,
): PrefabDocument {
  const next = migratePrefabDocument(parentPrefab) ?? structuredClone(parentPrefab);
  if (!Array.isArray(next.nestedPrefabs)) return next;
  next.nestedPrefabs = next.nestedPrefabs.map((n) => {
    if (n.localEntityId !== nestedLocalEntityId || !Array.isArray(n.nestedOverrides)) return n;
    return {
      ...n,
      nestedOverrides: n.nestedOverrides.filter(
        (o) => !(o.targetSourceEntityId === targetSourceEntityId && o.path === path),
      ),
    };
  });
  return next;
}

export function instantiatePrefabIntoScene(
  scene: SceneDocument,
  prefab: PrefabDocument,
  prefabAssetPath: string,
  worldPosition?: Vec3,
  parentId: string | null = null,
  lookupPrefab?: PrefabLookupFn,
): { scene: SceneDocument; rootEntityId: string | null } {
  const resolved = resolvePrefabHierarchy(prefab, lookupPrefab);
  if (!resolved.entities || resolved.entities.length === 0) {
    return { scene, rootEntityId: null };
  }

  const nextScene = structuredClone(scene);
  const idMap = new Map<string, string>();
  for (const ent of resolved.entities) {
    idMap.set(ent.id, generateEntityId());
  }

  const instantiatedRootId =
    idMap.get(resolved.rootEntityId) ?? idMap.get(resolved.entities[0].id) ?? null;

  const clones: EntityData[] = resolved.entities.map((src, idx) => {
    const clone = structuredClone(src);
    const newId = idMap.get(src.id)!;
    const isRoot = src.id === resolved.rootEntityId || idx === 0;
    clone.id = newId;
    clone.parentId = isRoot
      ? parentId
      : src.parentId
      ? idMap.get(src.parentId) ?? instantiatedRootId
      : instantiatedRootId;
    clone.prefabRef = {
      prefabAssetPath,
      prefabGuid: resolved.guid,
      prefabName: resolved.name,
      sourceEntityId: src.id,
      ...(resolved.basePrefabGuid ? { variantOfGuid: resolved.basePrefabGuid } : {}),
      overrides: [],
    };
    if (isRoot && worldPosition) {
      clone.transform.position = [...worldPosition];
    }
    return clone;
  });

  nextScene.entities.push(...clones);
  return { scene: nextScene, rootEntityId: instantiatedRootId };
}

/**
 * Computes JSON Pointer overrides between a scene instance entity (or subtree) and its source Prefab.
 */
export function computePrefabOverrides(
  scene: SceneDocument,
  instanceEntityId: string,
  prefab: PrefabDocument,
  lookupPrefab?: PrefabLookupFn,
): PrefabOverrideEntry[] {
  const resolved = resolvePrefabHierarchy(prefab, lookupPrefab);
  const target = scene.entities.find((e) => e.id === instanceEntityId);
  if (!target?.prefabRef) return [];

  const instanceSubtree = collectEntitySubtree(scene, instanceEntityId);
  const bySource = new Map<string, EntityData>(resolved.entities.map((e) => [e.id, e]));
  const overrides: PrefabOverrideEntry[] = [];

  for (const inst of instanceSubtree) {
    const srcId = inst.prefabRef?.sourceEntityId;
    if (!srcId) continue;
    const template = bySource.get(srcId);
    if (!template) continue;
    const diffs: Array<{ path: string; value: unknown }> = [];
    diffObjectToPointers(template, inst, '', diffs);
    for (const d of diffs) {
      // Ignore root world position offset unless explicitly desired? Keep all non-id/parentId/prefabRef diffs,
      // except skip root transform.position if unchanged from spawn? No, tracking exact diffs lets users
      // selectively Revert or Apply Transform/Material/Component overrides!
      overrides.push({
        targetSourceEntityId: srcId,
        path: d.path,
        value: d.value,
      });
    }
  }

  return overrides;
}

/**
 * Reverts a single JSON Pointer override on an instance back to the Prefab template value.
 */
export function revertPrefabOverride(
  scene: SceneDocument,
  instanceEntityId: string,
  overrideEntry: PrefabOverrideEntry,
  prefab: PrefabDocument,
  lookupPrefab?: PrefabLookupFn,
): SceneDocument {
  const resolved = resolvePrefabHierarchy(prefab, lookupPrefab);
  const template = resolved.entities.find((e) => e.id === overrideEntry.targetSourceEntityId);
  if (!template) return scene;

  const templateValue = getAtJsonPointer(template, overrideEntry.path);
  const subtree = collectEntitySubtree(scene, instanceEntityId);
  const targetInScene = subtree.find(
    (e) => e.prefabRef?.sourceEntityId === overrideEntry.targetSourceEntityId,
  );
  if (!targetInScene) return scene;

  const next = structuredClone(scene);
  const idx = next.entities.findIndex((e) => e.id === targetInScene.id);
  if (idx < 0) return scene;

  const updated = setAtJsonPointer(next.entities[idx], overrideEntry.path, templateValue);
  if (updated.prefabRef?.overrides) {
    updated.prefabRef.overrides = updated.prefabRef.overrides.filter(
      (o) =>
        !(
          o.targetSourceEntityId === overrideEntry.targetSourceEntityId &&
          o.path === overrideEntry.path
        ),
    );
  }
  next.entities[idx] = updated;
  return next;
}

/**
 * Applies a single JSON Pointer override (or all overrides) from an instance back into the PrefabDocument
 * (if the Prefab is a Variant, stores into variantOverrides; otherwise mutates the prefab entity directly).
 */
export function applyOverrideToPrefab(
  prefab: PrefabDocument,
  overrideEntry: PrefabOverrideEntry,
): PrefabDocument {
  const nextPrefab = migratePrefabDocument(prefab) ?? structuredClone(prefab);
  if (nextPrefab.basePrefabGuid || nextPrefab.basePrefabPath) {
    const existing = nextPrefab.variantOverrides ? [...nextPrefab.variantOverrides] : [];
    const idx = existing.findIndex(
      (o) =>
        o.targetSourceEntityId === overrideEntry.targetSourceEntityId &&
        o.path === overrideEntry.path,
    );
    if (idx >= 0) existing[idx] = structuredClone(overrideEntry);
    else existing.push(structuredClone(overrideEntry));
    nextPrefab.variantOverrides = existing;
    return nextPrefab;
  }

  const entIdx = nextPrefab.entities.findIndex(
    (e) => e.id === overrideEntry.targetSourceEntityId,
  );
  if (entIdx >= 0) {
    nextPrefab.entities[entIdx] = setAtJsonPointer(
      nextPrefab.entities[entIdx],
      overrideEntry.path,
      overrideEntry.value,
    );
  }
  return nextPrefab;
}

export function revertPrefabInstance(
  scene: SceneDocument,
  instanceRootId: string,
  prefab: PrefabDocument,
  lookupPrefab?: PrefabLookupFn,
): SceneDocument {
  const targetRoot = scene.entities.find((e) => e.id === instanceRootId);
  if (!targetRoot?.prefabRef) return scene;

  const resolved = resolvePrefabHierarchy(prefab, lookupPrefab);
  const next = structuredClone(scene);
  const bySource = new Map<string, EntityData>(resolved.entities.map((e) => [e.id, e]));
  const savedWorldPos: Vec3 = [...targetRoot.transform.position];
  const subtreeIds = new Set(collectEntitySubtree(scene, instanceRootId).map((e) => e.id));

  for (let i = 0; i < next.entities.length; i++) {
    const ent = next.entities[i];
    if (!subtreeIds.has(ent.id)) continue;
    if (ent.prefabRef?.prefabAssetPath !== targetRoot.prefabRef.prefabAssetPath) continue;
    const template = bySource.get(ent.prefabRef.sourceEntityId);
    if (!template) continue;
    const isRoot = ent.id === instanceRootId;
    const restored = structuredClone(template);
    restored.id = ent.id;
    restored.parentId = ent.parentId;
    restored.prefabRef = {
      ...ent.prefabRef,
      overrides: [],
    };
    if (isRoot) {
      restored.transform.position = savedWorldPos;
    }
    next.entities[i] = restored;
  }

  return next;
}
