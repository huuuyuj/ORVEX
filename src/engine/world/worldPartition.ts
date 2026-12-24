import type { EntityData, SceneDocument, Vec3, WorldPartitionSettings } from '../core/types';

export type ChunkStreamState = 'Unloaded' | 'QueuedLoad' | 'Loading' | 'Loaded' | 'QueuedUnload';

export interface PartitionCellCoord {
  cx: number;
  cz: number;
  key: string;
  centerX: number;
  centerZ: number;
  distanceToObserver: number;
  loaded: boolean;
  streamState: ChunkStreamState;
  entityIds: string[];
}

export interface WorldPartitionEvalResult {
  settings: WorldPartitionSettings;
  activeCellKeys: Set<string>;
  activeEntityIds: Set<string>;
  culledEntityIds: Set<string>;
  cells: PartitionCellCoord[];
  activeCellCount: number;
  totalCellCount: number;
  culledEntityCount: number;
  pendingLoadCount: number;
  pendingUnloadCount: number;
}

export function createDefaultWorldPartitionSettings(): WorldPartitionSettings {
  return {
    enabled: false,
    cellSize: 16,
    loadRadius: 36,
    unloadRadius: 44,
    asyncStreaming: true,
    maxLoadsPerFrame: 2,
    maxUnloadsPerFrame: 2,
  };
}

export function clampWorldPartitionSettings(
  raw?: Partial<WorldPartitionSettings> | null,
): WorldPartitionSettings {
  const cellSize = Math.max(4, Math.min(128, Math.round(raw?.cellSize ?? 16)));
  const loadRadius = Math.max(cellSize, Math.min(400, raw?.loadRadius ?? 36));
  const unloadRadius = Math.max(loadRadius + 4, Math.min(500, raw?.unloadRadius ?? loadRadius + 8));
  return {
    enabled: Boolean(raw?.enabled),
    cellSize,
    loadRadius,
    unloadRadius,
    asyncStreaming: raw?.asyncStreaming ?? true,
    maxLoadsPerFrame: Math.max(1, Math.min(16, Math.round(raw?.maxLoadsPerFrame ?? 2))),
    maxUnloadsPerFrame: Math.max(1, Math.min(16, Math.round(raw?.maxUnloadsPerFrame ?? 2))),
  };
}

export function isAlwaysLoadedEntity(entity: EntityData): boolean {
  if (entity.alwaysLoaded) return true;
  if (
    entity.camera ||
    entity.directionalLight ||
    entity.uiCanvas ||
    entity.uiElement ||
    entity.tag === 'Player' ||
    entity.tag === 'MainCamera' ||
    entity.tag === 'UI'
  ) {
    return true;
  }
  if (
    entity.meshRenderer?.meshType === 'Terrain' ||
    entity.meshRenderer?.meshType === 'WaterPlane' ||
    (entity.transform.scale[0] >= 20 && entity.transform.scale[2] >= 20)
  ) {
    return true;
  }
  return false;
}

export function getCellForPosition(pos: Vec3, cellSize: number): { cx: number; cz: number; key: string } {
  const safeSize = Math.max(1, cellSize);
  const cx = Math.floor(pos[0] / safeSize);
  const cz = Math.floor(pos[2] / safeSize);
  return { cx, cz, key: `${cx},${cz}` };
}

/**
 * Budget-limited Async Chunk Streamer.
 * Schedules chunk load/unload operations across frames prioritized by distance to camera
 * so large worlds stream without frame hitches.
 */
export class WorldChunkStreamer {
  private chunkStates = new Map<string, ChunkStreamState>();
  private loadQueue: Array<{ key: string; distance: number }> = [];
  private unloadQueue: Array<{ key: string; distance: number }> = [];

  public getChunkState(key: string): ChunkStreamState {
    return this.chunkStates.get(key) ?? 'Unloaded';
  }

  public getLoadedKeys(): Set<string> {
    const out = new Set<string>();
    for (const [k, st] of this.chunkStates.entries()) {
      if (st === 'Loaded' || st === 'QueuedUnload') out.add(k);
    }
    return out;
  }

  public reset(): void {
    this.chunkStates.clear();
    this.loadQueue.length = 0;
    this.unloadQueue.length = 0;
  }

  public updateQueues(
    scene: SceneDocument,
    observerPos: Vec3,
  ): { queuedLoads: number; queuedUnloads: number } {
    const settings = clampWorldPartitionSettings(scene.worldPartition);
    this.loadQueue.length = 0;
    this.unloadQueue.length = 0;

    if (!settings.enabled) {
      return { queuedLoads: 0, queuedUnloads: 0 };
    }

    const seenCells = new Map<string, number>();
    for (const ent of scene.entities) {
      const { cx, cz, key } = getCellForPosition(ent.transform.position, settings.cellSize);
      if (!seenCells.has(key)) {
        const centerX = (cx + 0.5) * settings.cellSize;
        const centerZ = (cz + 0.5) * settings.cellSize;
        seenCells.set(key, Math.hypot(centerX - observerPos[0], centerZ - observerPos[2]));
      }
    }

    for (const [key, dist] of seenCells.entries()) {
      const state = this.chunkStates.get(key) ?? 'Unloaded';
      if (dist <= settings.loadRadius && (state === 'Unloaded' || state === 'QueuedUnload')) {
        this.chunkStates.set(key, 'QueuedLoad');
        this.loadQueue.push({ key, distance: dist });
      } else if (dist > settings.unloadRadius && (state === 'Loaded' || state === 'QueuedLoad')) {
        this.chunkStates.set(key, 'QueuedUnload');
        this.unloadQueue.push({ key, distance: dist });
      } else if (state === 'QueuedLoad') {
        this.loadQueue.push({ key, distance: dist });
      } else if (state === 'QueuedUnload') {
        this.unloadQueue.push({ key, distance: dist });
      }
    }

    // Load closest chunks first, unload farthest chunks first
    this.loadQueue.sort((a, b) => a.distance - b.distance);
    this.unloadQueue.sort((a, b) => b.distance - a.distance);

    return {
      queuedLoads: this.loadQueue.length,
      queuedUnloads: this.unloadQueue.length,
    };
  }

  public async stepAsyncStreaming(
    scene: SceneDocument,
    observerPos: Vec3,
    onLoadChunk?: (chunkKey: string) => Promise<void> | void,
    onUnloadChunk?: (chunkKey: string) => Promise<void> | void,
  ): Promise<{ loadedThisFrame: string[]; unloadedThisFrame: string[]; evalResult: WorldPartitionEvalResult }> {
    const settings = clampWorldPartitionSettings(scene.worldPartition);
    this.updateQueues(scene, observerPos);

    const maxLoads = settings.asyncStreaming ? (settings.maxLoadsPerFrame ?? 2) : Number.MAX_SAFE_INTEGER;
    const maxUnloads = settings.asyncStreaming ? (settings.maxUnloadsPerFrame ?? 2) : Number.MAX_SAFE_INTEGER;

    const loadedThisFrame: string[] = [];
    const unloadedThisFrame: string[] = [];

    for (let i = 0; i < Math.min(maxLoads, this.loadQueue.length); i++) {
      const item = this.loadQueue[i];
      this.chunkStates.set(item.key, 'Loading');
      if (onLoadChunk) await onLoadChunk(item.key);
      this.chunkStates.set(item.key, 'Loaded');
      loadedThisFrame.push(item.key);
    }

    for (let i = 0; i < Math.min(maxUnloads, this.unloadQueue.length); i++) {
      const item = this.unloadQueue[i];
      if (onUnloadChunk) await onUnloadChunk(item.key);
      this.chunkStates.set(item.key, 'Unloaded');
      unloadedThisFrame.push(item.key);
    }

    const evalResult = evaluateWorldPartition(scene, observerPos, this.getLoadedKeys(), this);
    return { loadedThisFrame, unloadedThisFrame, evalResult };
  }
}

export function evaluateWorldPartition(
  scene: SceneDocument,
  observerPos: Vec3,
  previouslyLoadedKeys: Set<string> = new Set(),
  streamer?: WorldChunkStreamer,
): WorldPartitionEvalResult {
  const settings = clampWorldPartitionSettings(scene.worldPartition);
  const cellMap = new Map<string, PartitionCellCoord>();
  const activeEntityIds = new Set<string>();
  const culledEntityIds = new Set<string>();
  const activeCellKeys = new Set<string>();

  for (const ent of scene.entities) {
    const { cx, cz, key } = getCellForPosition(ent.transform.position, settings.cellSize);
    const centerX = (cx + 0.5) * settings.cellSize;
    const centerZ = (cz + 0.5) * settings.cellSize;
    const distanceToObserver = Math.hypot(centerX - observerPos[0], centerZ - observerPos[2]);

    let cell = cellMap.get(key);
    if (!cell) {
      let loaded = true;
      let streamState: ChunkStreamState = 'Loaded';
      if (settings.enabled) {
        if (streamer) {
          streamState = streamer.getChunkState(key);
          loaded = streamState === 'Loaded' || streamState === 'QueuedUnload';
        } else {
          if (previouslyLoadedKeys.has(key)) {
            loaded = distanceToObserver <= settings.unloadRadius;
          } else {
            loaded = distanceToObserver <= settings.loadRadius;
          }
          streamState = loaded ? 'Loaded' : 'Unloaded';
        }
      }
      cell = {
        cx,
        cz,
        key,
        centerX,
        centerZ,
        distanceToObserver,
        loaded,
        streamState,
        entityIds: [],
      };
      cellMap.set(key, cell);
      if (loaded) activeCellKeys.add(key);
    }
    cell.entityIds.push(ent.id);

    if (!settings.enabled || !ent.active || cell.loaded || isAlwaysLoadedEntity(ent)) {
      activeEntityIds.add(ent.id);
    } else {
      culledEntityIds.add(ent.id);
    }
  }

  const cells = Array.from(cellMap.values()).sort((a, b) => a.distanceToObserver - b.distanceToObserver);

  return {
    settings,
    activeCellKeys,
    activeEntityIds,
    culledEntityIds,
    cells,
    activeCellCount: activeCellKeys.size,
    totalCellCount: cells.length,
    culledEntityCount: culledEntityIds.size,
    pendingLoadCount: cells.filter((c) => c.streamState === 'QueuedLoad' || c.streamState === 'Loading').length,
    pendingUnloadCount: cells.filter((c) => c.streamState === 'QueuedUnload').length,
  };
}
