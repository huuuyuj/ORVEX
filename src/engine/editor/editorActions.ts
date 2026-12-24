import { DirtyComponentFlag, sharedEngineCore } from '../core/coreEngine';
import { editorStore, inferDirtyFlagsFromComponent } from './editorStore';
import { createDefaultComponent, generateUuidHex } from '../scene/sceneOps';
import type {
  ComponentKey,
  EntityData,
  EnvironmentSettings,
  TerrainFoliageInstance,
  SceneDocument,
  ShaderGraphDocument,
  TransformComponent,
  VisualScriptComponent,
} from '../core/types';
import {
  AddComponentCommand,
  CreateEntityCommand,
  DeleteEntityCommand,
  DuplicateEntityCommand,
  PatchEntityCommand,
  RemoveComponentCommand,
  ReparentEntityCommand,
  ShaderGraphCommand,
  TerrainEditCommand,
  TerrainSnapshotSlice,
  TransformGizmoCommand,
  UndoCommand,
  UndoHistory,
  VisualScriptGraphCommand,
} from './undoHistory';

export const sharedUndoHistory = new UndoHistory(120);

function emitDirty(entityId: string, flags: DirtyComponentFlag[], componentKey?: ComponentKey) {
  sharedEngineCore.eventBus.emitDirty(entityId, flags, componentKey);
}

export function executeUndoableCommand(
  command: UndoCommand,
  options?: {
    history?: UndoHistory;
    dirtyFlags?: DirtyComponentFlag[];
    dirtyEntityId?: string;
    componentKey?: ComponentKey;
  },
): SceneDocument {
  const history = options?.history ?? sharedUndoHistory;
  const next = editorStore.setScene((prev) => history.executeCommand(prev, command), {
    dirtyFlags: options?.dirtyFlags,
    dirtyEntityId: options?.dirtyEntityId,
    componentKey: options?.componentKey,
  });
  return next;
}

export function commitTransformAction(
  entityId: string,
  beforeTransform: TransformComponent,
  afterTransform: TransformComponent,
  mergeKey?: string,
  history: UndoHistory = sharedUndoHistory,
): SceneDocument {
  const cmd = new TransformGizmoCommand(entityId, beforeTransform, afterTransform, mergeKey);
  return executeUndoableCommand(cmd, {
    history,
    dirtyFlags: ['TransformDirty'],
    dirtyEntityId: entityId,
  });
}

export function commitEntityPatchAction(
  entityId: string,
  patch: Partial<EntityData>,
  options?: {
    label?: string;
    mergeKey?: string;
    dirtyFlags?: DirtyComponentFlag[];
    componentKey?: ComponentKey;
    history?: UndoHistory;
  },
): SceneDocument {
  const existing = editorStore.getEntity(entityId);
  if (!existing) return editorStore.getScene();

  const beforePatch: Partial<EntityData> = {};
  for (const key of Object.keys(patch) as (keyof EntityData)[]) {
    (beforePatch as Record<string, unknown>)[key as string] = structuredClone(existing[key]);
  }

  const cmd = new PatchEntityCommand(
    entityId,
    beforePatch,
    patch,
    options?.label ?? 'Edit Entity',
    options?.mergeKey,
  );
  const flags =
    options?.dirtyFlags ??
    (options?.componentKey ? inferDirtyFlagsFromComponent(options.componentKey) : undefined);

  return executeUndoableCommand(cmd, {
    history: options?.history,
    dirtyFlags: flags,
    dirtyEntityId: entityId,
    componentKey: options?.componentKey,
  });
}

export function addComponentAction(
  entityId: string,
  componentKey: ComponentKey,
  customData?: Partial<EntityData>,
  history: UndoHistory = sharedUndoHistory,
): SceneDocument {
  const data = customData ?? createDefaultComponent(componentKey);
  const cmd = new AddComponentCommand(entityId, componentKey, data);
  return executeUndoableCommand(cmd, {
    history,
    dirtyFlags: inferDirtyFlagsFromComponent(componentKey),
    dirtyEntityId: entityId,
    componentKey,
  });
}

export function removeComponentAction(
  entityId: string,
  componentKey: ComponentKey,
  history: UndoHistory = sharedUndoHistory,
): SceneDocument {
  const existing = editorStore.getEntity(entityId);
  if (!existing) return editorStore.getScene();
  const prevValue = (existing as unknown as Record<string, unknown>)[componentKey];
  if (prevValue === undefined) return editorStore.getScene();

  const cmd = new RemoveComponentCommand(entityId, componentKey, prevValue);
  return executeUndoableCommand(cmd, {
    history,
    dirtyFlags: inferDirtyFlagsFromComponent(componentKey),
    dirtyEntityId: entityId,
    componentKey,
  });
}

export function commitTerrainEditAction(
  entityId: string,
  beforeTerrain: TerrainSnapshotSlice,
  afterTerrain: TerrainSnapshotSlice,
  label = 'Terrain Sculpt',
  mergeKey?: string,
  history: UndoHistory = sharedUndoHistory,
): SceneDocument {
  const cmd = new TerrainEditCommand(entityId, beforeTerrain, afterTerrain, label, mergeKey);
  return executeUndoableCommand(cmd, {
    history,
    dirtyFlags: ['TerrainDirty'],
    dirtyEntityId: entityId,
    componentKey: 'meshRenderer',
  });
}

export function commitVisualScriptAction(
  entityId: string,
  afterVisualScript: VisualScriptComponent | undefined,
  label = 'Edit Visual Script',
  mergeKey?: string,
  history: UndoHistory = sharedUndoHistory,
): SceneDocument {
  const existing = editorStore.getEntity(entityId);
  if (!existing) return editorStore.getScene();
  const cmd = new VisualScriptGraphCommand(
    entityId,
    existing.visualScript,
    afterVisualScript,
    label,
    mergeKey,
  );
  return executeUndoableCommand(cmd, {
    history,
    dirtyFlags: ['MaterialDirty'],
    dirtyEntityId: entityId,
    componentKey: 'visualScript',
  });
}

export function commitShaderGraphAction(
  entityId: string,
  afterShaderGraph: ShaderGraphDocument | undefined,
  label = 'Edit Shader Graph',
  mergeKey?: string,
  history: UndoHistory = sharedUndoHistory,
): SceneDocument {
  const existing = editorStore.getEntity(entityId);
  if (!existing) return editorStore.getScene();
  const cmd = new ShaderGraphCommand(
    entityId,
    existing.meshRenderer?.shaderGraph,
    afterShaderGraph,
    label,
    mergeKey,
  );
  return executeUndoableCommand(cmd, {
    history,
    dirtyFlags: ['MaterialDirty'],
    dirtyEntityId: entityId,
    componentKey: 'meshRenderer',
  });
}

export function createEntitiesAction(
  entities: EntityData[],
  selectFirst = true,
  history: UndoHistory = sharedUndoHistory,
): SceneDocument {
  if (entities.length === 0) return editorStore.getScene();
  const cmd = new CreateEntityCommand(entities);
  const next = executeUndoableCommand(cmd, {
    history,
    dirtyFlags: ['HierarchyDirty'],
    dirtyEntityId: entities[0].id,
  });
  if (selectFirst) {
    editorStore.setSelection(entities[0].id, entities.map((e) => e.id));
  }
  return next;
}

export function duplicateEntityAction(
  entityId: string,
  history: UndoHistory = sharedUndoHistory,
): EntityData | null {
  const doc = editorStore.getScene();
  const src = doc.entities.find((e) => e.id === entityId);
  if (!src) return null;

  const cloneTree = (rootId: string, newParentId: string | null): EntityData[] => {
    const node = doc.entities.find((e) => e.id === rootId);
    if (!node) return [];
    const clonedId = generateUuidHex();
    const copy: EntityData = structuredClone(node);
    copy.id = clonedId;
    copy.parentId = newParentId;
    if (rootId === entityId) {
      copy.name = `${node.name} Copy`;
      copy.transform.position = [
        node.transform.position[0] + 0.75,
        node.transform.position[1],
        node.transform.position[2],
      ];
    }
    const children = doc.entities.filter((e) => e.parentId === rootId);
    return [copy, ...children.flatMap((c) => cloneTree(c.id, clonedId))];
  };

  const created = cloneTree(entityId, src.parentId ?? null);
  if (created.length === 0) return null;
  const cmd = new DuplicateEntityCommand(created);
  executeUndoableCommand(cmd, {
    history,
    dirtyFlags: ['HierarchyDirty'],
    dirtyEntityId: created[0].id,
  });
  editorStore.setSelection(created[0].id, [created[0].id]);
  return created[0];
}

export function deleteEntitiesAction(
  entityIds: string[],
  history: UndoHistory = sharedUndoHistory,
): SceneDocument {
  if (entityIds.length === 0) return editorStore.getScene();
  const doc = editorStore.getScene();
  const toRemoveSet = new Set<string>();
  const collectDescendants = (id: string) => {
    if (toRemoveSet.has(id)) return;
    toRemoveSet.add(id);
    for (const child of doc.entities) {
      if (child.parentId === id) collectDescendants(child.id);
    }
  };
  for (const id of entityIds) collectDescendants(id);
  const removed = doc.entities.filter((e) => toRemoveSet.has(e.id));
  if (removed.length === 0) return doc;

  const cmd = new DeleteEntityCommand(removed);
  const next = executeUndoableCommand(cmd, {
    history,
    dirtyFlags: ['HierarchyDirty'],
    dirtyEntityId: '*',
  });
  const selectedId = editorStore.getSelectedId();
  if (selectedId && toRemoveSet.has(selectedId)) {
    const fallback = next.entities[0]?.id ?? null;
    editorStore.setSelection(fallback, fallback ? [fallback] : []);
  }
  return next;
}

export function reparentEntityAction(
  entityId: string,
  newParentId: string | null,
  history: UndoHistory = sharedUndoHistory,
): SceneDocument {
  const existing = editorStore.getEntity(entityId);
  if (!existing || existing.id === newParentId) return editorStore.getScene();
  const cmd = new ReparentEntityCommand(entityId, existing.parentId ?? null, newParentId);
  return executeUndoableCommand(cmd, {
    history,
    dirtyFlags: ['HierarchyDirty'],
    dirtyEntityId: entityId,
  });
}

export function updateEnvironmentAction(
  updater: Partial<EnvironmentSettings> | ((prev: EnvironmentSettings) => EnvironmentSettings),
  history: UndoHistory = sharedUndoHistory,
): SceneDocument {
  history.pushSnapshot(editorStore.getScene());
  editorStore.updateEnvironment(updater);
  return editorStore.getScene();
}

export function undoSceneAction(history: UndoHistory = sharedUndoHistory): SceneDocument | null {
  const prev = history.undo(editorStore.getScene());
  if (!prev) return null;
  editorStore.setScene(prev, { dirtyFlags: ['SceneReset'], dirtyEntityId: '*' });
  emitDirty('*', ['SceneReset']);
  return prev;
}

export function redoSceneAction(history: UndoHistory = sharedUndoHistory): SceneDocument | null {
  const next = history.redo(editorStore.getScene());
  if (!next) return null;
  editorStore.setScene(next, { dirtyFlags: ['SceneReset'], dirtyEntityId: '*' });
  emitDirty('*', ['SceneReset']);
  return next;
}

export type { TerrainFoliageInstance };
