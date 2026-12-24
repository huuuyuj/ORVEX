import { useCallback, useRef, useSyncExternalStore } from 'react';
import { DirtyComponentFlag, sharedEngineCore } from '../core/coreEngine';
import { createDefaultScene } from '../scene/sceneOps';
import type {
  ComponentKey,
  EntityData,
  EnvironmentSettings,
  PlayState,
  SceneDocument,
} from '../core/types';

export interface EditorStoreState {
  sceneDoc: SceneDocument;
  entityById: Map<string, EntityData>;
  selectedId: string | null;
  selectedIds: string[];
  playState: PlayState;
  isDirty: boolean;
  activeSceneFilename: string;
  sceneRevision: number;
  selectionRevision: number;
}

type StoreListener = () => void;

export function inferDirtyFlagsFromComponent(key?: ComponentKey): DirtyComponentFlag[] {
  switch (key) {
    case 'meshRenderer':
    case 'decal':
    case 'lodGroup':
      return ['MaterialDirty'];
    case 'directionalLight':
    case 'pointLight':
    case 'spotLight':
    case 'lightProbe':
    case 'postProcessVolume':
      return ['LightDirty'];
    case 'rigidbody':
    case 'collider':
    case 'joint':
    case 'cloth':
    case 'softBody':
    case 'vehicle':
    case 'fluidEmitter':
    case 'characterController':
      return ['PhysicsDirty'];
    case 'animator':
      return ['AnimatorDirty'];
    default:
      return ['MaterialDirty'];
  }
}

function buildEntityMap(entities: EntityData[]): Map<string, EntityData> {
  const map = new Map<string, EntityData>();
  for (let i = 0; i < entities.length; i++) {
    map.set(entities[i].id, entities[i]);
  }
  return map;
}

/**
 * External Editor Store powered by React useSyncExternalStore + EngineEventBus Dirty Flags.
 * Supports O(1) entity lookups and granular per-entity subscriptions so gizmo drags or
 * inspector slider edits do not re-render unrelated panels.
 */
export class EditorStore {
  private state: EditorStoreState;
  private globalListeners = new Set<StoreListener>();
  private channelListeners = new Map<string, Set<StoreListener>>();

  constructor(initialScene?: SceneDocument) {
    const doc = initialScene ?? createDefaultScene();
    this.state = {
      sceneDoc: doc,
      entityById: buildEntityMap(doc.entities),
      selectedId: doc.entities[1]?.id ?? doc.entities[0]?.id ?? null,
      selectedIds: doc.entities[1]?.id ? [doc.entities[1].id] : [],
      playState: 'edit',
      isDirty: false,
      activeSceneFilename: 'MainScene.orvexscene',
      sceneRevision: 0,
      selectionRevision: 0,
    };
  }

  public getState(): EditorStoreState {
    return this.state;
  }

  public getScene(): SceneDocument {
    return this.state.sceneDoc;
  }

  public getEntity(entityId: string | null | undefined): EntityData | null {
    if (!entityId) return null;
    return this.state.entityById.get(entityId) ?? null;
  }

  public getSelectedId(): string | null {
    return this.state.selectedId;
  }

  public getSelectedIds(): string[] {
    return this.state.selectedIds;
  }

  public subscribe = (listener: StoreListener): (() => void) => {
    this.globalListeners.add(listener);
    return () => {
      this.globalListeners.delete(listener);
    };
  };

  public subscribeChannel(channel: string, listener: StoreListener): () => void {
    let set = this.channelListeners.get(channel);
    if (!set) {
      set = new Set();
      this.channelListeners.set(channel, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        this.channelListeners.delete(channel);
      }
    };
  }

  private emitChannel(channel: string): void {
    const set = this.channelListeners.get(channel);
    if (!set) return;
    for (const fn of set) fn();
  }

  private emitGlobal(): void {
    for (const fn of this.globalListeners) fn();
  }

  public setScene(
    updater: SceneDocument | ((prev: SceneDocument) => SceneDocument),
    options?: {
      dirtyFlags?: DirtyComponentFlag[];
      dirtyEntityId?: string;
      componentKey?: ComponentKey;
      markDirty?: boolean;
      sourceId?: string;
    },
  ): SceneDocument {
    const prev = this.state.sceneDoc;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    if (next === prev) return prev;

    const prevMap = this.state.entityById;
    const nextMap = buildEntityMap(next.entities);
    const changedEntityIds = new Set<string>();

    for (const [id, ent] of nextMap) {
      const oldEnt = prevMap.get(id);
      if (oldEnt !== ent) changedEntityIds.add(id);
    }
    for (const id of prevMap.keys()) {
      if (!nextMap.has(id)) changedEntityIds.add(id);
    }

    const markDirty = options?.markDirty ?? true;
    this.state = {
      ...this.state,
      sceneDoc: next,
      entityById: nextMap,
      isDirty: markDirty ? true : this.state.isDirty,
      sceneRevision: this.state.sceneRevision + 1,
    };

    // Emit granular entity channel updates
    for (const id of changedEntityIds) {
      this.emitChannel(`entity:${id}`);
    }
    if (prev.environment !== next.environment) {
      this.emitChannel('environment');
      sharedEngineCore.eventBus.emitDirty('__env__', ['EnvironmentDirty'], undefined, options?.sourceId);
    }

    // Emit EngineEventBus dirty flags for Viewport3D reactive sync
    if (options?.dirtyFlags && options.dirtyFlags.length > 0) {
      const targetId = options.dirtyEntityId ?? Array.from(changedEntityIds)[0] ?? '*';
      sharedEngineCore.eventBus.emitDirty(
        targetId,
        options.dirtyFlags,
        options.componentKey,
        options.sourceId,
      );
    } else if (changedEntityIds.size === 1) {
      const singleId = Array.from(changedEntityIds)[0];
      const prevEnt = prevMap.get(singleId);
      const nextEnt = nextMap.get(singleId);
      if (prevEnt && nextEnt) {
        const flags: DirtyComponentFlag[] = [];
        if (prevEnt.transform !== nextEnt.transform) flags.push('TransformDirty');
        if (prevEnt.meshRenderer !== nextEnt.meshRenderer) {
          if (
            prevEnt.meshRenderer?.heightmapData !== nextEnt.meshRenderer?.heightmapData ||
            prevEnt.meshRenderer?.splatmapWeights !== nextEnt.meshRenderer?.splatmapWeights
          ) {
            flags.push('TerrainDirty');
          } else {
            flags.push('MaterialDirty');
          }
        }
        if (
          prevEnt.directionalLight !== nextEnt.directionalLight ||
          prevEnt.pointLight !== nextEnt.pointLight ||
          prevEnt.spotLight !== nextEnt.spotLight ||
          prevEnt.lightProbe !== nextEnt.lightProbe
        ) {
          flags.push('LightDirty');
        }
        if (
          prevEnt.rigidbody !== nextEnt.rigidbody ||
          prevEnt.collider !== nextEnt.collider ||
          prevEnt.fluidEmitter !== nextEnt.fluidEmitter ||
          prevEnt.cloth !== nextEnt.cloth
        ) {
          flags.push('PhysicsDirty');
        }
        if (prevEnt.parentId !== nextEnt.parentId || prevEnt.active !== nextEnt.active) {
          flags.push('HierarchyDirty');
        }
        if (flags.length === 0) flags.push('MaterialDirty');
        sharedEngineCore.eventBus.emitDirty(singleId, flags, options?.componentKey, options?.sourceId);
      } else {
        sharedEngineCore.eventBus.emitDirty(singleId, ['HierarchyDirty'], undefined, options?.sourceId);
      }
    } else if (changedEntityIds.size > 1) {
      sharedEngineCore.eventBus.emitDirty('*', ['SceneReset'], undefined, options?.sourceId);
    }

    this.emitChannel('scene');
    this.emitGlobal();
    return next;
  }

  public updateEntity(
    entityId: string,
    updater: Partial<EntityData> | ((prev: EntityData) => EntityData),
    dirtyFlags?: DirtyComponentFlag[],
    componentKey?: ComponentKey,
  ): EntityData | null {
    const existing = this.state.entityById.get(entityId);
    if (!existing) return null;
    const updated =
      typeof updater === 'function' ? updater(existing) : { ...existing, ...updater };
    if (updated === existing) return existing;

    this.setScene(
      (prev) => ({
        ...prev,
        entities: prev.entities.map((e) => (e.id === entityId ? updated : e)),
      }),
      {
        dirtyFlags,
        dirtyEntityId: entityId,
        componentKey,
      },
    );
    return updated;
  }

  public updateEnvironment(
    updater: Partial<EnvironmentSettings> | ((prev: EnvironmentSettings) => EnvironmentSettings),
  ): void {
    this.setScene(
      (prev) => {
        const curEnv = prev.environment;
        if (!curEnv) return prev;
        const nextEnv =
          typeof updater === 'function' ? updater(curEnv) : { ...curEnv, ...updater };
        return { ...prev, environment: nextEnv };
      },
      {
        dirtyFlags: ['EnvironmentDirty'],
        dirtyEntityId: '__env__',
      },
    );
  }

  public setSelection(selectedId: string | null, selectedIds?: string[]): void {
    const nextIds = selectedIds ?? (selectedId ? [selectedId] : []);
    const sameId = this.state.selectedId === selectedId;
    const sameIds =
      this.state.selectedIds.length === nextIds.length &&
      this.state.selectedIds.every((id, i) => id === nextIds[i]);
    if (sameId && sameIds) return;

    this.state = {
      ...this.state,
      selectedId,
      selectedIds: nextIds,
      selectionRevision: this.state.selectionRevision + 1,
    };
    this.emitChannel('selection');
    this.emitGlobal();
  }

  public setPlayState(playState: PlayState): void {
    if (this.state.playState === playState) return;
    this.state = { ...this.state, playState };
    this.emitChannel('playState');
    this.emitGlobal();
  }

  public setIsDirty(isDirty: boolean): void {
    if (this.state.isDirty === isDirty) return;
    this.state = { ...this.state, isDirty };
    this.emitChannel('dirty');
    this.emitGlobal();
  }

  public setActiveSceneFilename(filename: string): void {
    if (this.state.activeSceneFilename === filename) return;
    this.state = { ...this.state, activeSceneFilename: filename };
    this.emitChannel('sceneMeta');
    this.emitGlobal();
  }
}

export const editorStore = new EditorStore();

export function useEditorSelector<T>(
  selector: (state: EditorStoreState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
  channel?: string,
): T {
  const cachedRef = useRef<{ hasValue: boolean; value: T }>({
    hasValue: false,
    value: undefined as T,
  });

  const subscribeFn = useCallback(
    (onStoreChange: () => void) =>
      channel
        ? editorStore.subscribeChannel(channel, onStoreChange)
        : editorStore.subscribe(onStoreChange),
    [channel],
  );

  const getSnapshot = useCallback(() => {
    const next = selector(editorStore.getState());
    if (cachedRef.current.hasValue && isEqual(cachedRef.current.value, next)) {
      return cachedRef.current.value;
    }
    cachedRef.current = { hasValue: true, value: next };
    return next;
  }, [selector, isEqual]);

  return useSyncExternalStore(subscribeFn, getSnapshot, getSnapshot);
}

/**
 * Granular per-entity React hook: only re-renders when the specific entityId mutates.
 */
export function useEntitySelector(entityId: string | null | undefined): EntityData | null {
  const subscribeFn = useCallback(
    (onStoreChange: () => void) =>
      entityId ? editorStore.subscribeChannel(`entity:${entityId}`, onStoreChange) : () => {},
    [entityId],
  );
  const getSnapshot = useCallback(() => editorStore.getEntity(entityId), [entityId]);
  return useSyncExternalStore(subscribeFn, getSnapshot, getSnapshot);
}

export function useSelectionSelector(): { selectedId: string | null; selectedIds: string[] } {
  return useEditorSelector(
    (s) => ({ selectedId: s.selectedId, selectedIds: s.selectedIds }),
    (a, b) =>
      a.selectedId === b.selectedId &&
      a.selectedIds.length === b.selectedIds.length &&
      a.selectedIds.every((id, i) => id === b.selectedIds[i]),
    'selection',
  );
}

export function useEnvironmentSelector(): EnvironmentSettings | undefined {
  return useEditorSelector(
    (s) => s.sceneDoc.environment,
    Object.is,
    'environment',
  );
}
