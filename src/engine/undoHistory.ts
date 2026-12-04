import { NavMeshBakeData, SceneDocument } from './types';

interface TerrainBlobRef {
  entityId: string;
  heightKey?: string;
  splatKey?: string;
  foliageKey?: string;
}

interface SnapshotEntry {
  skeletonJson: string;
  fingerprint: string;
  terrainRefs: TerrainBlobRef[];
  navMeshKey?: string;
}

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
  private undoStack: SnapshotEntry[] = [];
  private redoStack: SnapshotEntry[] = [];
  private blobPool = new Map<string, BlobValue>();
  private readonly maxEntries: number;

  constructor(maxEntries = 60) {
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
    const collect = (entries: SnapshotEntry[]) => {
      for (const e of entries) {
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

  public pushSnapshot(doc: SceneDocument): void {
    const snap = this.captureSnapshot(doc);
    if (this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1].fingerprint === snap.fingerprint) {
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

  public undo(current: SceneDocument): SceneDocument | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    this.redoStack.push(this.captureSnapshot(current));
    return this.hydrateSnapshot(prev);
  }

  public redo(current: SceneDocument): SceneDocument | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.undoStack.push(this.captureSnapshot(current));
    return this.hydrateSnapshot(next);
  }

  public clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.blobPool.clear();
  }
}
