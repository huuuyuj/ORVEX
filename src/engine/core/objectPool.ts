export type PoolEvictionPolicy = 'none' | 'oldest';

export interface ObjectPoolConfig {
  id: string;
  name: string;
  prefabPath: string;
  initialSize: number;
  maxSize: number;
  eviction: PoolEvictionPolicy;
}

export interface ObjectPoolStats {
  id: string;
  name: string;
  active: number;
  inactive: number;
  total: number;
  maxSize: number;
  peakActive: number;
  hits: number;
  misses: number;
  evictions: number;
}

export class ObjectPool<T> {
  private readonly config: ObjectPoolConfig;
  private readonly factory: () => T;
  private readonly onReset?: (item: T) => void;
  private readonly inactive: T[] = [];
  private readonly activeOrder: T[] = [];
  private readonly activeSet = new Set<T>();
  private peakActive = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(config: ObjectPoolConfig, factory: () => T, onReset?: (item: T) => void) {
    this.config = {
      ...config,
      initialSize: Math.max(0, Math.min(config.initialSize, Math.max(1, config.maxSize))),
      maxSize: Math.max(1, config.maxSize),
    };
    this.factory = factory;
    this.onReset = onReset;
    this.warmUp(this.config.initialSize);
  }

  public warmUp(count: number): void {
    const target = Math.min(this.config.maxSize, Math.max(0, Math.floor(count)));
    while (this.inactive.length + this.activeOrder.length < target) {
      this.inactive.push(this.factory());
    }
  }

  public acquire(): T | null {
    if (this.inactive.length > 0) {
      const item = this.inactive.pop()!;
      this.activeOrder.push(item);
      this.activeSet.add(item);
      this.hits += 1;
      this.peakActive = Math.max(this.peakActive, this.activeOrder.length);
      return item;
    }
    if (this.activeOrder.length < this.config.maxSize) {
      const item = this.factory();
      this.activeOrder.push(item);
      this.activeSet.add(item);
      this.misses += 1;
      this.peakActive = Math.max(this.peakActive, this.activeOrder.length);
      return item;
    }
    if (this.config.eviction === 'oldest' && this.activeOrder.length > 0) {
      const recycled = this.activeOrder.shift()!;
      this.onReset?.(recycled);
      this.activeOrder.push(recycled);
      this.evictions += 1;
      this.hits += 1;
      return recycled;
    }
    return null;
  }

  public release(item: T): boolean {
    if (!this.activeSet.has(item)) return false;
    this.activeSet.delete(item);
    const idx = this.activeOrder.indexOf(item);
    if (idx !== -1) this.activeOrder.splice(idx, 1);
    this.onReset?.(item);
    this.inactive.push(item);
    return true;
  }

  public releaseAll(): void {
    while (this.activeOrder.length > 0) {
      const item = this.activeOrder.pop()!;
      this.activeSet.delete(item);
      this.onReset?.(item);
      this.inactive.push(item);
    }
  }

  public getStats(): ObjectPoolStats {
    return {
      id: this.config.id,
      name: this.config.name,
      active: this.activeOrder.length,
      inactive: this.inactive.length,
      total: this.activeOrder.length + this.inactive.length,
      maxSize: this.config.maxSize,
      peakActive: this.peakActive,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }
}

export class SceneObjectPoolManager {
  private pools = new Map<string, { config: ObjectPoolConfig; pool: ObjectPool<Record<string, unknown>> }>();
  private seq = 0;

  public registerPool(config: ObjectPoolConfig): ObjectPoolStats {
    const pool = new ObjectPool<Record<string, unknown>>(
      config,
      () => ({ instanceId: `${config.name}_${++this.seq}`, active: false }),
      (inst) => {
        inst.active = false;
      },
    );
    this.pools.set(config.id, { config, pool });
    return pool.getStats();
  }

  public removePool(id: string): void {
    this.pools.delete(id);
  }

  public acquire(id: string): Record<string, unknown> | null {
    const entry = this.pools.get(id);
    if (!entry) return null;
    const inst = entry.pool.acquire();
    if (inst) inst.active = true;
    return inst;
  }

  public release(id: string, inst: Record<string, unknown>): boolean {
    const entry = this.pools.get(id);
    return entry ? entry.pool.release(inst) : false;
  }

  public releaseAll(id?: string): void {
    if (id) {
      this.pools.get(id)?.pool.releaseAll();
      return;
    }
    for (const entry of this.pools.values()) {
      entry.pool.releaseAll();
    }
  }

  public listStats(): ObjectPoolStats[] {
    return Array.from(this.pools.values()).map((e) => e.pool.getStats());
  }
}
