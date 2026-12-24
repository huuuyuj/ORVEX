import type { ComponentKey, EntityData, SceneDocument } from './types';
import {
  ARCH_ACTIVE,
  ARCH_AI,
  ARCH_AUDIO,
  ARCH_COLLIDER,
  ARCH_PARTICLES,
  ARCH_RENDER,
  ARCH_RIGIDBODY,
  ARCH_TRANSFORM,
  HybridEcsWorld,
} from './ecsWorld';

export {
  ARCH_ACTIVE,
  ARCH_AI,
  ARCH_AUDIO,
  ARCH_COLLIDER,
  ARCH_PARTICLES,
  ARCH_RENDER,
  ARCH_RIGIDBODY,
  ARCH_TRANSFORM,
  HybridEcsWorld,
};

// ============================================================================
// 1. Typed Engine EventBus (multi-channel, wildcard & replay history)
// ============================================================================

export type DirtyComponentFlag =
  | 'TransformDirty'
  | 'MaterialDirty'
  | 'LightDirty'
  | 'PhysicsDirty'
  | 'TerrainDirty'
  | 'MeshDirty'
  | 'AnimatorDirty'
  | 'HierarchyDirty'
  | 'EnvironmentDirty'
  | 'SceneReset';

export interface EntityDirtyPayload {
  entityId: string;
  flags: DirtyComponentFlag[];
  componentKey?: ComponentKey;
  timestampMs: number;
}

export type EngineEventChannel =
  | 'global'
  | 'scene'
  | 'entity'
  | 'component'
  | 'collision'
  | 'input'
  | 'animation'
  | 'audio'
  | 'ai'
  | 'network'
  | 'visualScript'
  | 'custom';

export interface EngineEventRecord<T = unknown> {
  id: string;
  seq: number;
  timestampMs: number;
  channel: EngineEventChannel;
  name: string;
  payload: T;
  sourceId?: string;
}

export type EngineEventListener<T = unknown> = (event: EngineEventRecord<T>) => void;

interface ListenerEntry {
  fn: EngineEventListener<unknown>;
  once: boolean;
}

export class EngineEventBus {
  private listeners = new Map<string, ListenerEntry[]>();
  private history: EngineEventRecord[] = [];
  private seq = 0;
  private maxHistory = 200;

  private makeKey(channel: EngineEventChannel | '*', name: string | '*'): string {
    return `${channel}::${name}`;
  }

  public on<T = unknown>(
    channel: EngineEventChannel | '*',
    name: string | '*',
    listener: EngineEventListener<T>,
  ): () => void {
    const key = this.makeKey(channel, name);
    const list = this.listeners.get(key) ?? [];
    const entry: ListenerEntry = {
      fn: listener as EngineEventListener<unknown>,
      once: false,
    };
    list.push(entry);
    this.listeners.set(key, list);
    return () => this.off(channel, name, listener);
  }

  public once<T = unknown>(
    channel: EngineEventChannel | '*',
    name: string | '*',
    listener: EngineEventListener<T>,
  ): () => void {
    const key = this.makeKey(channel, name);
    const list = this.listeners.get(key) ?? [];
    const entry: ListenerEntry = {
      fn: listener as EngineEventListener<unknown>,
      once: true,
    };
    list.push(entry);
    this.listeners.set(key, list);
    return () => this.off(channel, name, listener);
  }

  public off<T = unknown>(
    channel: EngineEventChannel | '*',
    name: string | '*',
    listener: EngineEventListener<T>,
  ): void {
    const key = this.makeKey(channel, name);
    const list = this.listeners.get(key);
    if (!list) return;
    const next = list.filter((item) => item.fn !== (listener as EngineEventListener<unknown>));
    if (next.length === 0) this.listeners.delete(key);
    else this.listeners.set(key, next);
  }

  public emit<T = unknown>(
    channel: EngineEventChannel,
    name: string,
    payload: T,
    sourceId?: string,
  ): EngineEventRecord<T> {
    this.seq += 1;
    const record: EngineEventRecord<T> = {
      id: `evt_${this.seq}`,
      seq: this.seq,
      timestampMs: Date.now(),
      channel,
      name,
      payload,
      sourceId,
    };

    this.history.push(record as EngineEventRecord);
    if (this.history.length > this.maxHistory) {
      this.history.splice(0, this.history.length - this.maxHistory);
    }

    const keys = [
      this.makeKey(channel, name),
      this.makeKey(channel, '*'),
      this.makeKey('*', name),
      this.makeKey('*', '*'),
    ];
    for (const key of keys) {
      const entries = this.listeners.get(key);
      if (!entries || entries.length === 0) continue;
      const snapshot = [...entries];
      const remaining: ListenerEntry[] = [];
      for (const entry of snapshot) {
        if (!entry.once) remaining.push(entry);
        try {
          entry.fn(record as EngineEventRecord);
        } catch {
          // isolate listener failures from engine loop
        }
      }
      if (remaining.length === 0) this.listeners.delete(key);
      else this.listeners.set(key, remaining);
    }

    return record;
  }

  /**
   * Emits component-level dirty flags so Viewport3D and ECS systems only sync affected Three.js nodes.
   */
  public emitDirty(
    entityId: string,
    flags: DirtyComponentFlag[],
    componentKey?: ComponentKey,
    sourceId?: string,
  ): void {
    if (flags.length === 0) return;
    const payload: EntityDirtyPayload = {
      entityId,
      flags,
      componentKey,
      timestampMs: Date.now(),
    };
    this.emit('component', 'dirty', payload, sourceId);
    for (const flag of flags) {
      this.emit('component', flag, payload, sourceId);
    }
  }

  public onDirty(
    listener: (payload: EntityDirtyPayload) => void,
    specificFlag?: DirtyComponentFlag,
  ): () => void {
    return this.on<EntityDirtyPayload>('component', specificFlag ?? 'dirty', (evt) => {
      listener(evt.payload);
    });
  }

  public getHistory(limit = 50, channel?: EngineEventChannel): EngineEventRecord[] {
    const filtered = channel ? this.history.filter((h) => h.channel === channel) : this.history;
    if (limit <= 0) return [];
    return filtered.slice(Math.max(0, filtered.length - limit));
  }

  public clearHistory(): void {
    this.history = [];
  }

  public clearListeners(): void {
    this.listeners.clear();
  }

  public getListenerCount(): number {
    let total = 0;
    for (const list of this.listeners.values()) total += list.length;
    return total;
  }
}

// ============================================================================
// 2. Component Registry (Schemas, Dependency Graph & Validation)
// ============================================================================

export type ComponentCategory =
  | 'Rendering'
  | 'Lighting'
  | 'Physics'
  | 'Gameplay'
  | 'AI & Nav'
  | 'Audio & Video'
  | 'UI & HUD'
  | 'Scripting'
  | 'Network';

export interface ComponentSchemaDef {
  key: ComponentKey;
  label: string;
  category: ComponentCategory;
  description: string;
  requires?: ComponentKey[];
  recommendedWith?: ComponentKey[];
  singletonInScene?: boolean;
}

export interface ComponentValidationIssue {
  entityId: string;
  entityName: string;
  componentKey: ComponentKey;
  severity: 'Error' | 'Warning';
  message: string;
}

const DEFAULT_COMPONENT_SCHEMAS: ComponentSchemaDef[] = [
  { key: 'meshRenderer', label: 'MeshRenderer', category: 'Rendering', description: 'PBR / ShaderGraph 3D geometry renderer.' },
  { key: 'decal', label: 'Projected Decal', category: 'Rendering', description: 'Surface-projected decal volume.' },
  { key: 'lodGroup', label: 'LOD Group', category: 'Rendering', requires: ['meshRenderer'], description: 'Distance-based mesh decimation levels.' },
  { key: 'particleEmitter', label: 'ParticleEmitter', category: 'Rendering', description: 'GPU-instanced particle VFX with color/size curves, turbulence, collision, trails & sub-emitters.' },
  { key: 'camera', label: 'Camera', category: 'Rendering', description: 'Perspective camera rig with smooth follow target support.' },
  { key: 'directionalLight', label: 'DirectionalLight', category: 'Lighting', description: 'Cascaded shadow-casting sun/moon directional source.' },
  { key: 'pointLight', label: 'PointLight', category: 'Lighting', description: 'Omnidirectional clustered light source.' },
  { key: 'spotLight', label: 'SpotLight', category: 'Lighting', description: 'Cone-attenuated spotlight with Kelvin temp support.' },
  { key: 'lightProbe', label: 'LightProbe (GI)', category: 'Lighting', description: 'Indirect spherical irradiance sampling volume.' },
  { key: 'postProcessVolume', label: 'Post-Process Volume', category: 'Lighting', description: 'Localized/global tone mapping, bloom, SSAO & grading.' },
  { key: 'rigidbody', label: 'Rigidbody', category: 'Physics', recommendedWith: ['collider'], description: 'Rapier3D rigid body dynamics, CCD, gravity & buoyancy.' },
  { key: 'collider', label: 'Collider', category: 'Physics', description: 'Collision shape with layer masks & physical material.' },
  { key: 'joint', label: 'Joint', category: 'Physics', requires: ['rigidbody'], description: 'Distance, Spring, Hinge, Fixed, or BallSocket constraint.' },
  { key: 'cloth', label: 'Cloth', category: 'Physics', description: 'Verlet wind-responsive cloth simulation.' },
  { key: 'softBody', label: 'SoftBody', category: 'Physics', description: 'Deformable pressure-conserving soft body mesh.' },
  { key: 'vehicle', label: 'Vehicle (4-Wheel)', category: 'Physics', requires: ['rigidbody'], description: 'Raycast suspension, Ackermann steering, and drivetrain vehicle rig.' },
  { key: 'fluidEmitter', label: 'SPH Fluid Emitter', category: 'Physics', description: '3D smoothed-particle hydrodynamics fluid emitter.' },
  { key: 'characterController', label: 'CharacterController', category: 'Gameplay', description: 'Slope-limited, stair-stepping, moving-platform KCC locomotion.' },
  { key: 'health', label: 'Health & Armor', category: 'Gameplay', description: 'Hit points, shield, regeneration, team & respawn rules.' },
  { key: 'inventory', label: 'Inventory & Currency', category: 'Gameplay', description: 'Capacity-managed item stacks and currency pouch.' },
  { key: 'interactable', label: 'Interactable Trigger', category: 'Gameplay', description: 'Proximity [E] pickup, heal, door, dialogue, or scene portal.' },
  { key: 'hitbox', label: 'Combat Hitbox / Hurtbox', category: 'Gameplay', description: 'Team-filtered overlap volume for combat damage.' },
  { key: 'aiBrain', label: 'AI Brain & Perception', category: 'AI & Nav', requires: ['navMeshAgent'], description: 'Behavior tree, blackboard, sight cone & hearing perception.' },
  { key: 'navMeshAgent', label: 'NavMesh Agent', category: 'AI & Nav', description: 'A* grid & off-mesh link pathfinding agent with RVO avoidance.' },
  { key: 'navObstacle', label: 'NavMesh Dynamic Obstacle', category: 'AI & Nav', description: 'Runtime NavMesh carving obstacle for doors and moving props.' },
  { key: 'animator', label: 'Animator', category: 'Rendering', description: 'Keyframe timeline, state machine & IK controller.' },
  { key: 'audioSource', label: 'AudioSource', category: 'Audio & Video', description: 'WebAudio 3D HRTF spatialized sound source with mixer routing.' },
  { key: 'audioReverbZone', label: 'AudioReverbZone', category: 'Audio & Video', description: 'Acoustic room convolution & wet decay zone.' },
  { key: 'videoPlayer', label: 'VideoPlayer', category: 'Audio & Video', description: 'Streaming video surface playback.' },
  { key: 'uiCanvas', label: 'UI Canvas', category: 'UI & HUD', description: 'Screen-space or World-space UI layout root.' },
  { key: 'uiElement', label: 'UI Element (HUD)', category: 'UI & HUD', description: 'Anchored text, button, gauge, or dialogue widget.' },
  { key: 'script', label: 'Script (C#)', category: 'Scripting', description: 'AST-compiled C# OrvexBehaviour component.' },
  { key: 'visualScript', label: 'Visual Script Graph', category: 'Scripting', description: 'Live node graph execution & C# compiler target.' },
  { key: 'netReplication', label: 'Net Replication (MP)', category: 'Network', description: 'Authoritative transform/physics network state sync.' },
];

export class ComponentRegistry {
  private schemas = new Map<ComponentKey, ComponentSchemaDef>();

  constructor(initial: ComponentSchemaDef[] = DEFAULT_COMPONENT_SCHEMAS) {
    for (const def of initial) {
      this.schemas.set(def.key, def);
    }
  }

  public register(def: ComponentSchemaDef): void {
    this.schemas.set(def.key, def);
  }

  public get(key: ComponentKey): ComponentSchemaDef | undefined {
    return this.schemas.get(key);
  }

  public listAll(): ComponentSchemaDef[] {
    return Array.from(this.schemas.values());
  }

  public listByCategory(): Record<ComponentCategory, ComponentSchemaDef[]> {
    const grouped: Record<ComponentCategory, ComponentSchemaDef[]> = {
      Rendering: [],
      Lighting: [],
      Physics: [],
      Gameplay: [],
      'AI & Nav': [],
      'Audio & Video': [],
      'UI & HUD': [],
      Scripting: [],
      Network: [],
    };
    for (const def of this.schemas.values()) {
      grouped[def.category].push(def);
    }
    return grouped;
  }

  public validateEntity(entity: EntityData): ComponentValidationIssue[] {
    const issues: ComponentValidationIssue[] = [];
    for (const def of this.schemas.values()) {
      const comp = entity[def.key];
      if (!comp) continue;

      if (def.requires) {
        for (const reqKey of def.requires) {
          if (!entity[reqKey]) {
            const reqLabel = this.schemas.get(reqKey)?.label ?? reqKey;
            issues.push({
              entityId: entity.id,
              entityName: entity.name,
              componentKey: def.key,
              severity: 'Error',
              message: `${def.label} requires ${reqLabel} on '${entity.name}'.`,
            });
          }
        }
      }
      if (def.recommendedWith) {
        for (const recKey of def.recommendedWith) {
          if (!entity[recKey]) {
            const recLabel = this.schemas.get(recKey)?.label ?? recKey;
            issues.push({
              entityId: entity.id,
              entityName: entity.name,
              componentKey: def.key,
              severity: 'Warning',
              message: `${def.label} usually works best paired with ${recLabel} on '${entity.name}'.`,
            });
          }
        }
      }
    }

    if (entity.hitbox?.enabled && entity.hitbox.role === 'Hurtbox' && !entity.health) {
      issues.push({
        entityId: entity.id,
        entityName: entity.name,
        componentKey: 'hitbox',
        severity: 'Warning',
        message: `Hurtbox on '${entity.name}' has no Health component to receive damage.`,
      });
    }

    if (entity.interactable?.enabled && entity.interactable.kind === 'Pickup' && !entity.interactable.grantItemName) {
      issues.push({
        entityId: entity.id,
        entityName: entity.name,
        componentKey: 'interactable',
        severity: 'Warning',
        message: `Pickup interactable on '${entity.name}' has no grantItemName configured.`,
      });
    }

    return issues;
  }

  public validateScene(scene: SceneDocument): ComponentValidationIssue[] {
    const out: ComponentValidationIssue[] = [];
    for (const ent of scene.entities) {
      out.push(...this.validateEntity(ent));
    }
    return out;
  }
}

// ============================================================================
// 3. Resource Manager (Ref-Counting, Budget Tracking & LRU Eviction)
// ============================================================================

export type ResourceCategory = 'mesh' | 'texture' | 'audio' | 'script' | 'shader' | 'prefab';

export interface ResourceRecord {
  key: string;
  category: ResourceCategory;
  refCount: number;
  byteSize: number;
  pinned: boolean;
  lastAccessedAt: number;
}

export interface ResourceManagerStats {
  entryCount: number;
  pinnedCount: number;
  totalBytes: number;
  budgetBytes: number;
  utilizationRatio: number;
  byCategory: Record<ResourceCategory, { count: number; bytes: number }>;
}

export class ResourceManager {
  private entries = new Map<string, ResourceRecord>();
  private budgetBytes: number;
  private clock = 0;

  constructor(budgetBytes = 512 * 1024 * 1024) {
    this.budgetBytes = Math.max(1024 * 1024, budgetBytes);
  }

  public setBudgetBytes(bytes: number): void {
    this.budgetBytes = Math.max(1024 * 1024, bytes);
  }

  public getBudgetBytes(): number {
    return this.budgetBytes;
  }

  public acquire(
    key: string,
    category: ResourceCategory,
    byteSize = 0,
    pinned = false,
  ): ResourceRecord {
    this.clock += 1;
    const existing = this.entries.get(key);
    if (existing) {
      existing.refCount += 1;
      if (byteSize > 0) existing.byteSize = byteSize;
      if (pinned) existing.pinned = true;
      existing.lastAccessedAt = this.clock;
      return existing;
    }
    const created: ResourceRecord = {
      key,
      category,
      refCount: 1,
      byteSize: Math.max(0, byteSize),
      pinned,
      lastAccessedAt: this.clock,
    };
    this.entries.set(key, created);
    return created;
  }

  public release(key: string): number {
    const existing = this.entries.get(key);
    if (!existing) return 0;
    existing.refCount = Math.max(0, existing.refCount - 1);
    existing.lastAccessedAt = ++this.clock;
    return existing.refCount;
  }

  public pin(key: string, pinned = true): void {
    const existing = this.entries.get(key);
    if (existing) existing.pinned = pinned;
  }

  public evictUnused(targetBytes = this.budgetBytes): string[] {
    let total = 0;
    for (const r of this.entries.values()) total += r.byteSize;

    const evictable = Array.from(this.entries.values())
      .filter((r) => !r.pinned && r.refCount <= 0)
      .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

    const evicted: string[] = [];
    for (const candidate of evictable) {
      if (total <= targetBytes && candidate.refCount <= 0) {
        // Still allow reclaiming unreferenced entries when explicitly called below budget if desired?
        // Only evict strictly when over budget OR caller passed targetBytes < total
        break;
      }
      this.entries.delete(candidate.key);
      total -= candidate.byteSize;
      evicted.push(candidate.key);
    }
    return evicted;
  }

  public listEntries(): ResourceRecord[] {
    return Array.from(this.entries.values()).sort((a, b) => b.byteSize - a.byteSize);
  }

  public getStats(): ResourceManagerStats {
    const byCategory: Record<ResourceCategory, { count: number; bytes: number }> = {
      mesh: { count: 0, bytes: 0 },
      texture: { count: 0, bytes: 0 },
      audio: { count: 0, bytes: 0 },
      script: { count: 0, bytes: 0 },
      shader: { count: 0, bytes: 0 },
      prefab: { count: 0, bytes: 0 },
    };
    let totalBytes = 0;
    let pinnedCount = 0;
    for (const r of this.entries.values()) {
      totalBytes += r.byteSize;
      if (r.pinned) pinnedCount += 1;
      byCategory[r.category].count += 1;
      byCategory[r.category].bytes += r.byteSize;
    }
    return {
      entryCount: this.entries.size,
      pinnedCount,
      totalBytes,
      budgetBytes: this.budgetBytes,
      utilizationRatio: this.budgetBytes > 0 ? totalBytes / this.budgetBytes : 0,
      byCategory,
    };
  }

  public clear(): void {
    this.entries.clear();
  }
}

// ============================================================================
// 4. Deterministic Time System (Fixed Step, TimeScale, Pause, Step Indexing)
// ============================================================================

export class TimeSystem {
  public fixedDt = 1 / 60;
  public timeScale = 1.0;
  public paused = false;
  public maxDtClamp = 0.05;
  public maxSubsteps = 8;

  public frameCount = 0;
  public fixedTickCount = 0;
  public unscaledTimeSec = 0;
  public simTimeSec = 0;
  public lastDt = 0;
  public lastScaledDt = 0;
  private accumulator = 0;

  public reset(): void {
    this.frameCount = 0;
    this.fixedTickCount = 0;
    this.unscaledTimeSec = 0;
    this.simTimeSec = 0;
    this.lastDt = 0;
    this.lastScaledDt = 0;
    this.accumulator = 0;
  }

  public advance(
    rawDt: number,
    onFixedStep?: (fixedDt: number, simTimeSec: number) => void,
  ): { scaledDt: number; fixedSteps: number } {
    const clampedDt = Math.max(0, Math.min(this.maxDtClamp, rawDt));
    this.frameCount += 1;
    this.lastDt = clampedDt;
    this.unscaledTimeSec += clampedDt;

    if (this.paused || this.timeScale <= 0) {
      this.lastScaledDt = 0;
      return { scaledDt: 0, fixedSteps: 0 };
    }

    const scaledDt = clampedDt * this.timeScale;
    this.lastScaledDt = scaledDt;
    this.simTimeSec += scaledDt;
    this.accumulator = Math.min(
      this.accumulator + scaledDt,
      this.fixedDt * this.maxSubsteps,
    );

    let fixedSteps = 0;
    while (this.accumulator >= this.fixedDt && fixedSteps < this.maxSubsteps) {
      this.accumulator -= this.fixedDt;
      this.fixedTickCount += 1;
      fixedSteps += 1;
      onFixedStep?.(this.fixedDt, this.simTimeSec);
    }

    return { scaledDt, fixedSteps };
  }
}

// ============================================================================
// 5. Plugin Registry & Lifecycle System
// ============================================================================

export interface OrvexPluginManifest {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  dependencies?: string[];
  builtIn?: boolean;
}

export interface OrvexPluginHooks {
  onEnable?: (core: OrvexEngineCore) => void;
  onDisable?: (core: OrvexEngineCore) => void;
}

export interface OrvexPluginState {
  manifest: OrvexPluginManifest;
  enabled: boolean;
  lastError: string | null;
}

export class PluginRegistry {
  private plugins = new Map<string, { state: OrvexPluginState; hooks?: OrvexPluginHooks }>();

  public register(
    manifest: OrvexPluginManifest,
    hooks?: OrvexPluginHooks,
    autoEnable = true,
    core?: OrvexEngineCore,
  ): { ok: boolean; error?: string } {
    for (const dep of manifest.dependencies ?? []) {
      const depEntry = this.plugins.get(dep);
      if (!depEntry) {
        const error = `Missing dependency plugin '${dep}' required by '${manifest.id}'.`;
        this.plugins.set(manifest.id, {
          state: { manifest, enabled: false, lastError: error },
          hooks,
        });
        return { ok: false, error };
      }
    }
    const state: OrvexPluginState = { manifest, enabled: false, lastError: null };
    this.plugins.set(manifest.id, { state, hooks });
    if (autoEnable && core) {
      return this.setEnabled(manifest.id, true, core);
    }
    if (autoEnable) state.enabled = true;
    return { ok: true };
  }

  public setEnabled(
    pluginId: string,
    enabled: boolean,
    core: OrvexEngineCore,
  ): { ok: boolean; error?: string } {
    const entry = this.plugins.get(pluginId);
    if (!entry) return { ok: false, error: `Unknown plugin '${pluginId}'.` };
    if (entry.state.enabled === enabled) return { ok: true };

    if (enabled) {
      for (const dep of entry.state.manifest.dependencies ?? []) {
        const depState = this.plugins.get(dep);
        if (!depState || !depState.state.enabled) {
          const error = `Dependency '${dep}' must be enabled before '${pluginId}'.`;
          entry.state.lastError = error;
          return { ok: false, error };
        }
      }
      try {
        entry.hooks?.onEnable?.(core);
        entry.state.enabled = true;
        entry.state.lastError = null;
        core.eventBus.emit('global', 'plugin:enabled', { pluginId }, pluginId);
        return { ok: true };
      } catch (err) {
        const error = (err as Error).message || 'Plugin failed to enable';
        entry.state.lastError = error;
        return { ok: false, error };
      }
    }

    // Prevent disabling if enabled dependents exist
    for (const other of this.plugins.values()) {
      if (
        other.state.enabled &&
        other.state.manifest.dependencies?.includes(pluginId)
      ) {
        const error = `Cannot disable '${pluginId}' while '${other.state.manifest.id}' depends on it.`;
        entry.state.lastError = error;
        return { ok: false, error };
      }
    }

    try {
      entry.hooks?.onDisable?.(core);
      entry.state.enabled = false;
      entry.state.lastError = null;
      core.eventBus.emit('global', 'plugin:disabled', { pluginId }, pluginId);
      return { ok: true };
    } catch (err) {
      const error = (err as Error).message || 'Plugin failed to disable';
      entry.state.lastError = error;
      return { ok: false, error };
    }
  }

  public list(): OrvexPluginState[] {
    return Array.from(this.plugins.values()).map((p) => p.state);
  }
}

// ============================================================================
// 6. Unified Engine Core Facade
// ============================================================================

export class OrvexEngineCore {
  public readonly eventBus = new EngineEventBus();
  public readonly components = new ComponentRegistry();
  public readonly resources = new ResourceManager();
  public readonly time = new TimeSystem();
  public readonly plugins = new PluginRegistry();
  public readonly ecs = new HybridEcsWorld(1024);

  constructor() {
    this.plugins.register(
      {
        id: 'orvex.core.rendering',
        name: 'ORVEX PBR & HDR Pipeline',
        version: '4.2.0',
        author: 'ORVEX Core',
        description: 'Clustered Forward+ lighting, dual-cascade CSM shadows, PMREM IBL, and ShaderGraph.',
        builtIn: true,
      },
      undefined,
      true,
      this,
    );
    this.plugins.register(
      {
        id: 'orvex.core.physics',
        name: 'Rapier3D & Soft/Fluid Solver',
        version: '4.2.0',
        author: 'ORVEX Core',
        description: 'Deterministic rigidbodies, joints, cloth, vehicles, and SPH fluids.',
        builtIn: true,
      },
      undefined,
      true,
      this,
    );
    this.plugins.register(
      {
        id: 'orvex.core.gameplay-ai',
        name: 'ORVEX Gameplay, Combat & AI Perception',
        version: '4.2.0',
        author: 'ORVEX Core',
        description: 'Health, Inventory, Interactables, Sight/Hearing Perception, and NavMesh AI FSM.',
        dependencies: ['orvex.core.physics'],
        builtIn: true,
      },
      undefined,
      true,
      this,
    );
    this.plugins.register(
      {
        id: 'orvex.core.world-partition',
        name: 'World Partition Spatial Streamer',
        version: '4.2.0',
        author: 'ORVEX Core',
        description: 'Grid cell distance-based entity streaming with hysteresis.',
        dependencies: ['orvex.core.rendering'],
        builtIn: true,
      },
      undefined,
      true,
      this,
    );
  }
}

export const sharedEngineCore = new OrvexEngineCore();
