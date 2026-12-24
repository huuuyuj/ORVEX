import {
  ComponentKey,
  EntityData,
  TerrainFoliageInstance,
  NavMeshBakeData,
  SceneDocument,
  ShaderGraphDocument,
  TransformComponent,
  VisualScriptComponent,
} from '../core/types';

// ============================================================================
// Delta Command Pattern + Gizmo Drag Coalescing
// ============================================================================

export interface UndoCommand {
  readonly label: string;
  readonly mergeKey?: string;
  readonly timestampMs: number;
  apply(doc: SceneDocument): SceneDocument;
  revert(doc: SceneDocument): SceneDocument;
  canMerge?(next: UndoCommand): boolean;
  mergeWith?(next: UndoCommand): UndoCommand;
}

export class TransformGizmoCommand implements UndoCommand {
  public readonly label: string;
  public readonly mergeKey: string;
  public readonly timestampMs: number;

  constructor(
    public readonly entityId: string,
    public readonly beforeTransform: TransformComponent,
    public readonly afterTransform: TransformComponent,
    mergeKey?: string,
    timestampMs = Date.now(),
  ) {
    this.label = `Transform ${entityId}`;
    this.mergeKey = mergeKey ?? `gizmo:${entityId}`;
    this.timestampMs = timestampMs;
  }

  public apply(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === this.entityId ? { ...e, transform: structuredClone(this.afterTransform) } : e,
      ),
    };
  }

  public revert(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === this.entityId ? { ...e, transform: structuredClone(this.beforeTransform) } : e,
      ),
    };
  }

  public canMerge(next: UndoCommand): boolean {
    if (!(next instanceof TransformGizmoCommand)) return false;
    return (
      next.entityId === this.entityId &&
      next.mergeKey === this.mergeKey &&
      next.timestampMs - this.timestampMs <= 1200
    );
  }

  public mergeWith(next: UndoCommand): UndoCommand {
    const n = next as TransformGizmoCommand;
    return new TransformGizmoCommand(
      this.entityId,
      this.beforeTransform,
      n.afterTransform,
      this.mergeKey,
      n.timestampMs,
    );
  }
}

export class PatchEntityCommand implements UndoCommand {
  public readonly label: string;
  public readonly mergeKey?: string;
  public readonly timestampMs: number;

  constructor(
    public readonly entityId: string,
    public readonly beforePatch: Partial<EntityData>,
    public readonly afterPatch: Partial<EntityData>,
    label = 'Edit Entity',
    mergeKey?: string,
    timestampMs = Date.now(),
  ) {
    this.label = label;
    this.mergeKey = mergeKey;
    this.timestampMs = timestampMs;
  }

  public apply(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === this.entityId ? { ...e, ...structuredClone(this.afterPatch) } : e,
      ),
    };
  }

  public revert(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === this.entityId ? { ...e, ...structuredClone(this.beforePatch) } : e,
      ),
    };
  }

  public canMerge(next: UndoCommand): boolean {
    if (!(next instanceof PatchEntityCommand)) return false;
    return (
      Boolean(this.mergeKey) &&
      next.mergeKey === this.mergeKey &&
      next.entityId === this.entityId &&
      next.timestampMs - this.timestampMs <= 800
    );
  }

  public mergeWith(next: UndoCommand): UndoCommand {
    const n = next as PatchEntityCommand;
    return new PatchEntityCommand(
      this.entityId,
      this.beforePatch,
      n.afterPatch,
      n.label,
      this.mergeKey,
      n.timestampMs,
    );
  }
}

export class AddComponentCommand implements UndoCommand {
  public readonly label: string;
  public readonly timestampMs = Date.now();

  constructor(
    public readonly entityId: string,
    public readonly componentKey: ComponentKey,
    public readonly componentData: Partial<EntityData>,
  ) {
    this.label = `Add ${componentKey}`;
  }

  public apply(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === this.entityId ? { ...e, ...structuredClone(this.componentData) } : e,
      ),
    };
  }

  public revert(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) => {
        if (e.id !== this.entityId) return e;
        const copy = { ...e };
        delete (copy as Record<string, unknown>)[this.componentKey];
        return copy;
      }),
    };
  }
}

export class RemoveComponentCommand implements UndoCommand {
  public readonly label: string;
  public readonly timestampMs = Date.now();

  constructor(
    public readonly entityId: string,
    public readonly componentKey: ComponentKey,
    public readonly previousComponentData: unknown,
  ) {
    this.label = `Remove ${componentKey}`;
  }

  public apply(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) => {
        if (e.id !== this.entityId) return e;
        const copy = { ...e };
        delete (copy as Record<string, unknown>)[this.componentKey];
        return copy;
      }),
    };
  }

  public revert(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === this.entityId
          ? { ...e, [this.componentKey]: structuredClone(this.previousComponentData) }
          : e,
      ),
    };
  }
}

export interface TerrainSnapshotSlice {
  heightmapData?: number[];
  splatmapWeights?: number[];
  terrainHoles?: number[];
  foliageInstances?: TerrainFoliageInstance[];
}

export class TerrainEditCommand implements UndoCommand {
  public readonly label: string;
  public readonly mergeKey?: string;
  public readonly timestampMs: number;

  constructor(
    public readonly entityId: string,
    public readonly beforeTerrain: TerrainSnapshotSlice,
    public readonly afterTerrain: TerrainSnapshotSlice,
    label = 'Terrain Sculpt',
    mergeKey?: string,
    timestampMs = Date.now(),
  ) {
    this.label = label;
    this.mergeKey = mergeKey;
    this.timestampMs = timestampMs;
  }

  private applySlice(doc: SceneDocument, slice: TerrainSnapshotSlice): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) => {
        if (e.id !== this.entityId || !e.meshRenderer) return e;
        return {
          ...e,
          meshRenderer: {
            ...e.meshRenderer,
            heightmapData: slice.heightmapData ? slice.heightmapData.slice() : e.meshRenderer.heightmapData,
            splatmapWeights: slice.splatmapWeights ? slice.splatmapWeights.slice() : e.meshRenderer.splatmapWeights,
            terrainHoles: slice.terrainHoles ? slice.terrainHoles.slice() : e.meshRenderer.terrainHoles,
            foliageInstances: slice.foliageInstances
              ? structuredClone(slice.foliageInstances)
              : e.meshRenderer.foliageInstances,
          },
        };
      }),
    };
  }

  public apply(doc: SceneDocument): SceneDocument {
    return this.applySlice(doc, this.afterTerrain);
  }

  public revert(doc: SceneDocument): SceneDocument {
    return this.applySlice(doc, this.beforeTerrain);
  }

  public canMerge(next: UndoCommand): boolean {
    if (!(next instanceof TerrainEditCommand)) return false;
    return (
      Boolean(this.mergeKey) &&
      next.mergeKey === this.mergeKey &&
      next.entityId === this.entityId &&
      next.timestampMs - this.timestampMs <= 1000
    );
  }

  public mergeWith(next: UndoCommand): UndoCommand {
    const n = next as TerrainEditCommand;
    return new TerrainEditCommand(
      this.entityId,
      this.beforeTerrain,
      n.afterTerrain,
      n.label,
      this.mergeKey,
      n.timestampMs,
    );
  }
}

export class VisualScriptGraphCommand implements UndoCommand {
  public readonly label: string;
  public readonly mergeKey?: string;
  public readonly timestampMs: number;

  constructor(
    public readonly entityId: string,
    public readonly beforeVisualScript: VisualScriptComponent | undefined,
    public readonly afterVisualScript: VisualScriptComponent | undefined,
    label = 'Edit Visual Script',
    mergeKey?: string,
    timestampMs = Date.now(),
  ) {
    this.label = label;
    this.mergeKey = mergeKey;
    this.timestampMs = timestampMs;
  }

  public apply(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) => {
        if (e.id !== this.entityId) return e;
        if (!this.afterVisualScript) {
          const copy = { ...e };
          delete copy.visualScript;
          return copy;
        }
        return { ...e, visualScript: structuredClone(this.afterVisualScript) };
      }),
    };
  }

  public revert(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) => {
        if (e.id !== this.entityId) return e;
        if (!this.beforeVisualScript) {
          const copy = { ...e };
          delete copy.visualScript;
          return copy;
        }
        return { ...e, visualScript: structuredClone(this.beforeVisualScript) };
      }),
    };
  }
}

export class ShaderGraphCommand implements UndoCommand {
  public readonly label: string;
  public readonly mergeKey?: string;
  public readonly timestampMs: number;

  constructor(
    public readonly entityId: string,
    public readonly beforeShaderGraph: ShaderGraphDocument | undefined,
    public readonly afterShaderGraph: ShaderGraphDocument | undefined,
    label = 'Edit Shader Graph',
    mergeKey?: string,
    timestampMs = Date.now(),
  ) {
    this.label = label;
    this.mergeKey = mergeKey;
    this.timestampMs = timestampMs;
  }

  public apply(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) => {
        if (e.id !== this.entityId || !e.meshRenderer) return e;
        return {
          ...e,
          meshRenderer: {
            ...e.meshRenderer,
            shaderGraph: this.afterShaderGraph ? structuredClone(this.afterShaderGraph) : undefined,
            shaderGraphName: this.afterShaderGraph?.name ?? e.meshRenderer.shaderGraphName,
          },
        };
      }),
    };
  }

  public revert(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) => {
        if (e.id !== this.entityId || !e.meshRenderer) return e;
        return {
          ...e,
          meshRenderer: {
            ...e.meshRenderer,
            shaderGraph: this.beforeShaderGraph ? structuredClone(this.beforeShaderGraph) : undefined,
            shaderGraphName: this.beforeShaderGraph?.name ?? e.meshRenderer.shaderGraphName,
          },
        };
      }),
    };
  }
}

export class ReparentEntityCommand implements UndoCommand {
  public readonly label: string;
  public readonly timestampMs = Date.now();

  constructor(
    public readonly entityId: string,
    public readonly beforeParentId: string | null,
    public readonly afterParentId: string | null,
  ) {
    this.label = `Reparent ${entityId}`;
  }

  public apply(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === this.entityId ? { ...e, parentId: this.afterParentId } : e,
      ),
    };
  }

  public revert(doc: SceneDocument): SceneDocument {
    return {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === this.entityId ? { ...e, parentId: this.beforeParentId } : e,
      ),
    };
  }
}

export class CreateEntityCommand implements UndoCommand {
  public readonly label: string;
  public readonly timestampMs = Date.now();

  constructor(private readonly createdEntities: EntityData[]) {
    this.label = `Create ${createdEntities[0]?.name ?? 'Entity'}`;
  }

  public apply(doc: SceneDocument): SceneDocument {
    const existingIds = new Set(doc.entities.map((e) => e.id));
    const toAdd = this.createdEntities
      .filter((e) => !existingIds.has(e.id))
      .map((e) => structuredClone(e));
    return { ...doc, entities: [...doc.entities, ...toAdd] };
  }

  public revert(doc: SceneDocument): SceneDocument {
    const removeIds = new Set(this.createdEntities.map((e) => e.id));
    return { ...doc, entities: doc.entities.filter((e) => !removeIds.has(e.id)) };
  }
}

export class DuplicateEntityCommand extends CreateEntityCommand {
  public override readonly label: string;
  constructor(duplicatedEntities: EntityData[]) {
    super(duplicatedEntities);
    this.label = `Duplicate ${duplicatedEntities[0]?.name ?? 'Entity'}`;
  }
}

export class DeleteEntityCommand implements UndoCommand {
  public readonly label: string;
  public readonly timestampMs = Date.now();

  constructor(private readonly removedEntities: EntityData[]) {
    this.label = `Delete ${removedEntities[0]?.name ?? 'Entity'}`;
  }

  public apply(doc: SceneDocument): SceneDocument {
    const removeIds = new Set(this.removedEntities.map((e) => e.id));
    return { ...doc, entities: doc.entities.filter((e) => !removeIds.has(e.id)) };
  }

  public revert(doc: SceneDocument): SceneDocument {
    const existingIds = new Set(doc.entities.map((e) => e.id));
    const toRestore = this.removedEntities
      .filter((e) => !existingIds.has(e.id))
      .map((e) => structuredClone(e));
    return { ...doc, entities: [...doc.entities, ...toRestore] };
  }
}

export class CompositeUndoCommand implements UndoCommand {
  public readonly timestampMs = Date.now();
  constructor(
    public readonly label: string,
    private readonly commands: UndoCommand[],
  ) {}

  public apply(doc: SceneDocument): SceneDocument {
    let cur = doc;
    for (const cmd of this.commands) cur = cmd.apply(cur);
    return cur;
  }

  public revert(doc: SceneDocument): SceneDocument {
    let cur = doc;
    for (let i = this.commands.length - 1; i >= 0; i--) cur = this.commands[i].revert(cur);
    return cur;
  }
}

// ============================================================================
// Interned Snapshot Fallback (for coarse whole-scene mutations)
// ============================================================================

interface TerrainBlobRef {
  entityId: string;
  heightKey?: string;
  splatKey?: string;
  foliageKey?: string;
}

interface SnapshotEntry {
  kind: 'snapshot';
  skeletonJson: string;
  fingerprint: string;
  terrainRefs: TerrainBlobRef[];
  navMeshKey?: string;
}

interface CommandEntry {
  kind: 'command';
  command: UndoCommand;
}

type HistoryEntry = SnapshotEntry | CommandEntry;

type BlobValue = number[] | any[] | NavMeshBakeData;

function hashNumberArray(arr: number[]): string {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < arr.length; i++) {
    const q = Math.round(arr[i] * 10000);
    h = Math.imul(h ^ q, 16777619) >>> 0;
  }
  return `n:${arr.length}:${h.toString(16)}`;
}

function hashJsonBlob(prefix: string, data: unknown): string {
  const s = JSON.stringify(data);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  }
  return `${prefix}:${s.length}:${h.toString(16)}`;
}

function arraysEqual(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export class UndoHistory {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private blobPool = new Map<string, BlobValue>();
  private readonly maxEntries: number;
  private activeTransaction: { label: string; commands: UndoCommand[] } | null = null;

  constructor(maxEntries = 100) {
    this.maxEntries = maxEntries;
  }

  private internNumberArray(arr: number[]): string {
    const baseKey = hashNumberArray(arr);
    let key = baseKey;
    let suffix = 0;
    while (this.blobPool.has(key)) {
      const existing = this.blobPool.get(key);
      if (Array.isArray(existing) && arraysEqual(existing as number[], arr)) {
        return key;
      }
      suffix += 1;
      key = `${baseKey}#${suffix}`;
    }
    this.blobPool.set(key, arr.slice());
    return key;
  }

  private internJsonBlob<T extends any[] | NavMeshBakeData>(prefix: string, data: T): string {
    const serialized = JSON.stringify(data);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < serialized.length; i++) {
      h = Math.imul(h ^ serialized.charCodeAt(i), 16777619) >>> 0;
    }
    const baseKey = `${prefix}:${serialized.length}:${h.toString(16)}`;
    let key = baseKey;
    let suffix = 0;
    while (this.blobPool.has(key)) {
      const existing = this.blobPool.get(key);
      if (JSON.stringify(existing) === serialized) {
        return key;
      }
      suffix += 1;
      key = `${baseKey}#${suffix}`;
    }
    this.blobPool.set(key, JSON.parse(serialized) as T);
    return key;
  }

  private captureSnapshot(doc: SceneDocument): SnapshotEntry {
    const terrainRefs: TerrainBlobRef[] = [];
    let navMeshKey: string | undefined;

    const strippedEntities = doc.entities.map((entity) => {
      const mr = entity.meshRenderer;
      if (!mr || (mr.meshType !== 'Terrain' && !mr.heightmapData)) return entity;
      const ref: TerrainBlobRef = { entityId: entity.id };
      if (Array.isArray(mr.heightmapData) && mr.heightmapData.length > 0) {
        ref.heightKey = this.internNumberArray(mr.heightmapData);
      }
      if (Array.isArray(mr.splatmapWeights) && mr.splatmapWeights.length > 0) {
        ref.splatKey = this.internNumberArray(mr.splatmapWeights);
      }
      if (Array.isArray(mr.foliageInstances) && mr.foliageInstances.length > 0) {
        ref.foliageKey = this.internJsonBlob('fol', mr.foliageInstances);
      }
      terrainRefs.push(ref);
      return {
        ...entity,
        meshRenderer: {
          ...mr,
          heightmapData: [],
          splatmapWeights: mr.splatmapWeights ? [] : undefined,
          foliageInstances: mr.foliageInstances ? [] : undefined,
        },
      };
    });

    const strippedScene: SceneDocument = {
      ...doc,
      entities: strippedEntities,
      navMesh: doc.navMesh ? undefined : doc.navMesh,
    };

    if (doc.navMesh) {
      navMeshKey = this.internJsonBlob('nav', doc.navMesh);
    }

    const skeletonJson = JSON.stringify(strippedScene);
    const refPart = terrainRefs
      .map((r) => `${r.entityId}:${r.heightKey ?? ''}:${r.splatKey ?? ''}:${r.foliageKey ?? ''}`)
      .join('|');
    const fingerprint = `${hashJsonBlob('sk', skeletonJson)}|${refPart}|${navMeshKey ?? ''}`;

    return {
      kind: 'snapshot',
      skeletonJson,
      fingerprint,
      terrainRefs,
      navMeshKey,
    };
  }

  private hydrateSnapshot(entry: SnapshotEntry): SceneDocument {
    const doc = JSON.parse(entry.skeletonJson) as SceneDocument;

    if (entry.terrainRefs.length > 0) {
      const refMap = new Map(entry.terrainRefs.map((r) => [r.entityId, r]));
      for (const ent of doc.entities) {
        const ref = refMap.get(ent.id);
        const mr = ent.meshRenderer;
        if (!ref || !mr) continue;
        if (ref.heightKey) {
          const h = this.blobPool.get(ref.heightKey) as number[] | undefined;
          mr.heightmapData = h ? h.slice() : [];
        }
        if (ref.splatKey) {
          const s = this.blobPool.get(ref.splatKey) as number[] | undefined;
          mr.splatmapWeights = s ? s.slice() : [];
        }
        if (ref.foliageKey) {
          const f = this.blobPool.get(ref.foliageKey) as any[] | undefined;
          mr.foliageInstances = f ? JSON.parse(JSON.stringify(f)) : [];
        }
      }
    }

    if (entry.navMeshKey) {
      const nav = this.blobPool.get(entry.navMeshKey) as NavMeshBakeData | undefined;
      if (nav) {
        doc.navMesh = JSON.parse(JSON.stringify(nav)) as NavMeshBakeData;
      }
    }

    return doc;
  }

  private pruneUnusedBlobs(): void {
    const activeKeys = new Set<string>();
    const collect = (entries: HistoryEntry[]) => {
      for (const e of entries) {
        if (e.kind !== 'snapshot') continue;
        if (e.navMeshKey) activeKeys.add(e.navMeshKey);
        for (const r of e.terrainRefs) {
          if (r.heightKey) activeKeys.add(r.heightKey);
          if (r.splatKey) activeKeys.add(r.splatKey);
          if (r.foliageKey) activeKeys.add(r.foliageKey);
        }
      }
    };
    collect(this.undoStack);
    collect(this.redoStack);

    for (const key of this.blobPool.keys()) {
      if (!activeKeys.has(key)) {
        this.blobPool.delete(key);
      }
    }
  }

  public beginTransaction(label: string): void {
    this.activeTransaction = { label, commands: [] };
  }

  public commitTransaction(): void {
    if (!this.activeTransaction) return;
    const { label, commands } = this.activeTransaction;
    this.activeTransaction = null;
    if (commands.length === 0) return;
    const composite = commands.length === 1 ? commands[0] : new CompositeUndoCommand(label, commands);
    this.recordCommand(composite);
  }

  public recordCommand(command: UndoCommand): void {
    if (this.activeTransaction) {
      const list = this.activeTransaction.commands;
      const top = list[list.length - 1];
      if (top && top.canMerge?.(command) && top.mergeWith) {
        list[list.length - 1] = top.mergeWith(command);
      } else {
        list.push(command);
      }
      return;
    }

    const top = this.undoStack[this.undoStack.length - 1];
    if (top?.kind === 'command' && top.command.canMerge?.(command) && top.command.mergeWith) {
      this.undoStack[this.undoStack.length - 1] = {
        kind: 'command',
        command: top.command.mergeWith(command),
      };
      this.redoStack.length = 0;
      return;
    }

    this.undoStack.push({ kind: 'command', command });
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.shift();
      this.pruneUnusedBlobs();
    }
    this.redoStack.length = 0;
  }

  public executeCommand(doc: SceneDocument, command: UndoCommand): SceneDocument {
    const next = command.apply(doc);
    this.recordCommand(command);
    return next;
  }

  public pushSnapshot(doc: SceneDocument): void {
    const snap = this.captureSnapshot(doc);
    const top = this.undoStack[this.undoStack.length - 1];
    if (top?.kind === 'snapshot' && top.fingerprint === snap.fingerprint) {
      return;
    }
    this.undoStack.push(snap);
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.shift();
      this.pruneUnusedBlobs();
    }
    this.redoStack.length = 0;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public getUndoCount(): number {
    return this.undoStack.length;
  }

  public getRedoCount(): number {
    return this.redoStack.length;
  }

  public undo(current: SceneDocument): SceneDocument | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    if (prev.kind === 'command') {
      this.redoStack.push(prev);
      return prev.command.revert(current);
    }
    this.redoStack.push(this.captureSnapshot(current));
    return this.hydrateSnapshot(prev);
  }

  public redo(current: SceneDocument): SceneDocument | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    if (next.kind === 'command') {
      this.undoStack.push(next);
      return next.command.apply(current);
    }
    this.undoStack.push(this.captureSnapshot(current));
    return this.hydrateSnapshot(next);
  }

  public getHistoryTimeline(): {
    undoItems: Array<{ index: number; label: string; kind: 'command' | 'snapshot'; timestampMs: number }>;
    redoItems: Array<{ index: number; label: string; kind: 'command' | 'snapshot'; timestampMs: number }>;
  } {
    const undoItems = this.undoStack.map((entry, idx) => ({
      index: idx,
      label: entry.kind === 'command' ? entry.command.label : `Scene Snapshot #${idx + 1}`,
      kind: entry.kind,
      timestampMs: entry.kind === 'command' ? entry.command.timestampMs : 0,
    }));
    const redoItems = this.redoStack
      .slice()
      .reverse()
      .map((entry, idx) => ({
        index: idx,
        label: entry.kind === 'command' ? entry.command.label : `Redo Snapshot #${idx + 1}`,
        kind: entry.kind,
        timestampMs: entry.kind === 'command' ? entry.command.timestampMs : 0,
      }));
    return { undoItems, redoItems };
  }

  public jumpToUndoCount(targetUndoCount: number, current: SceneDocument): SceneDocument | null {
    const clamped = Math.max(0, Math.min(this.undoStack.length + this.redoStack.length, Math.round(targetUndoCount)));
    if (clamped === this.undoStack.length) return null;
    let doc = current;
    while (this.undoStack.length > clamped) {
      const prev = this.undo(doc);
      if (!prev) break;
      doc = prev;
    }
    while (this.undoStack.length < clamped) {
      const next = this.redo(doc);
      if (!next) break;
      doc = next;
    }
    return doc;
  }

  public clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.activeTransaction = null;
    this.blobPool.clear();
  }
}
