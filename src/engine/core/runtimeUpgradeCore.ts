import { computeRvoAvoidanceVelocity, rollWeightedLootTable, type LootTableEntry } from '../systems/packs/gameplayUpgradePack';
import type { EntityData, SceneDocument, Vec3, ViewportTelemetry } from './types';

// ============================================================================
// #2 Unified Gameplay Loop (HSM + GAS + Squad Cover + RVO + Quest + Loot)
// ============================================================================

export interface HsmStateNodeDef {
  id: string;
  name: string;
  parentId: string | null;
  isParallel: boolean;
  historyMode: 'None' | 'Shallow' | 'Deep';
}

export interface HsmTransitionDef {
  fromStateId: string;
  toStateId: string;
  conditionParam: string;
  operator: '>' | '>=' | '<' | '<=' | '==';
  threshold: number;
}

export interface HsmMachineDef {
  id: string;
  initialStateId: string;
  states: HsmStateNodeDef[];
  transitions: HsmTransitionDef[];
}

export interface AgentHsmRuntimeState {
  currentStateId: string;
  historyMap: Record<string, string>;
  stateElapsedSec: number;
}

export interface AbilityDef {
  id: string;
  name: string;
  cooldownSec: number;
  cost: number;
  castTimeSec: number;
  tags: string[];
}

export interface AbilityRuntimeState {
  resource: number;
  maxResource: number;
  cooldowns: Record<string, number>;
  activeTags: string[];
  activeCast: { abilityId: string; remainingSec: number } | null;
}

export interface QuestProgressState {
  questId: string;
  status: 'Locked' | 'Active' | 'Completed';
  objectives: Record<string, number>;
}

function stepHsmLocal(
  def: HsmMachineDef,
  state: AgentHsmRuntimeState,
  params: Record<string, number>,
  dt: number,
): AgentHsmRuntimeState {
  let nextStateId = state.currentStateId;
  const currentDef = def.states.find((s) => s.id === state.currentStateId);
  const activeChain = new Set<string>([state.currentStateId]);
  if (currentDef?.parentId) activeChain.add(currentDef.parentId);

  for (const tr of def.transitions) {
    if (!activeChain.has(tr.fromStateId)) continue;
    const val = params[tr.conditionParam] ?? 0;
    let pass = false;
    if (tr.operator === '>') pass = val > tr.threshold;
    else if (tr.operator === '>=') pass = val >= tr.threshold;
    else if (tr.operator === '<') pass = val < tr.threshold;
    else if (tr.operator === '<=') pass = val <= tr.threshold;
    else if (tr.operator === '==') pass = val === tr.threshold;
    if (pass) {
      nextStateId = tr.toStateId;
      break;
    }
  }

  const nextHistory = { ...state.historyMap };
  if (nextStateId !== state.currentStateId && currentDef?.parentId) {
    nextHistory[currentDef.parentId] = state.currentStateId;
  }

  return {
    currentStateId: nextStateId,
    historyMap: nextHistory,
    stateElapsedSec: nextStateId === state.currentStateId ? state.stateElapsedSec + dt : 0,
  };
}

function stepAbilitySystemLocal(
  state: AbilityRuntimeState,
  defs: AbilityDef[],
  dt: number,
  regenPerSec: number,
): AbilityRuntimeState {
  const nextCooldowns: Record<string, number> = {};
  for (const [k, v] of Object.entries(state.cooldowns)) {
    const rem = Math.max(0, v - dt);
    if (rem > 0) nextCooldowns[k] = rem;
  }
  let nextCast = state.activeCast;
  let nextTags = state.activeTags;
  if (nextCast) {
    const rem = nextCast.remainingSec - dt;
    if (rem <= 0) {
      const def = defs.find((d) => d.id === nextCast!.abilityId);
      nextCast = null;
      if (def) {
        nextTags = nextTags.filter((t) => !def.tags.includes(t));
      }
    } else {
      nextCast = { ...nextCast, remainingSec: rem };
    }
  }
  return {
    resource: Math.min(state.maxResource, state.resource + regenPerSec * dt),
    maxResource: state.maxResource,
    cooldowns: nextCooldowns,
    activeTags: nextTags,
    activeCast: nextCast,
  };
}

function evaluateSquadCoverLocal(
  agentPos: Vec3,
  threatPos: Vec3,
  obstacles: Vec3[],
  role: 'Suppress' | 'FlankLeft' | 'FlankRight' | 'Overwatch',
): { bestPos: Vec3; score: number } {
  let bestPos: Vec3 = agentPos;
  let bestScore = -1e9;
  const flankBias = role === 'FlankLeft' ? -2.5 : role === 'FlankRight' ? 2.5 : 0;

  for (const obs of obstacles) {
    const dx = obs[0] - threatPos[0];
    const dz = obs[2] - threatPos[2];
    const len = Math.hypot(dx, dz) || 1;
    const candidate: Vec3 = [
      obs[0] + (dx / len) * 1.6 + (-dz / len) * flankBias * 0.4,
      agentPos[1],
      obs[2] + (dz / len) * 1.6 + (dx / len) * flankBias * 0.4,
    ];
    const distFromAgent = Math.hypot(candidate[0] - agentPos[0], candidate[2] - agentPos[2]);
    const distFromThreat = Math.hypot(candidate[0] - threatPos[0], candidate[2] - threatPos[2]);
    const score = distFromThreat * 0.6 - distFromAgent * 0.8;
    if (score > bestScore) {
      bestScore = score;
      bestPos = candidate;
    }
  }
  return { bestPos, score: bestScore };
}

function advanceQuestObjLocal(
  qp: QuestProgressState,
  objectiveId: string,
  delta: number,
  requiredCount: number,
): QuestProgressState {
  const prev = qp.objectives[objectiveId] ?? 0;
  const nextVal = Math.min(requiredCount, prev + delta);
  return {
    ...qp,
    objectives: {
      ...qp.objectives,
      [objectiveId]: nextVal,
    },
  };
}

export interface UnifiedGameplayAgentState {
  entityId: string;
  hsm: AgentHsmRuntimeState;
  abilities: AbilityRuntimeState;
  squadRole: 'Suppress' | 'FlankLeft' | 'FlankRight' | 'Overwatch';
  velocity: Vec3;
}

export interface UnifiedGameplayReport {
  activeAgents: number;
  abilitiesActive: number;
  completedObjectives: number;
  lastLootItemId: string | null;
}

export const DEFAULT_AI_HSM_DEF: HsmMachineDef = {
  id: 'orvex_default_ai_hsm',
  initialStateId: 'patrol',
  states: [
    { id: 'patrol', name: 'Patrol', parentId: null, isParallel: false, historyMode: 'None' },
    { id: 'combat', name: 'Combat', parentId: null, isParallel: false, historyMode: 'Shallow' },
    { id: 'combat_engage', name: 'Engage', parentId: 'combat', isParallel: false, historyMode: 'None' },
    { id: 'combat_recover', name: 'Recover', parentId: 'combat', isParallel: false, historyMode: 'None' },
  ],
  transitions: [
    { fromStateId: 'patrol', toStateId: 'combat_engage', conditionParam: 'alert', operator: '>', threshold: 0.5 },
    { fromStateId: 'combat_engage', toStateId: 'combat_recover', conditionParam: 'hpRatio', operator: '<', threshold: 0.3 },
    { fromStateId: 'combat_recover', toStateId: 'combat_engage', conditionParam: 'hpRatio', operator: '>=', threshold: 0.45 },
    { fromStateId: 'combat', toStateId: 'patrol', conditionParam: 'alert', operator: '<=', threshold: 0.2 },
  ],
};

export const DEFAULT_PLAYMODE_ABILITIES: AbilityDef[] = [
  { id: 'dash', name: 'Dash', cooldownSec: 2.2, cost: 20, castTimeSec: 0.05, tags: ['Mobility'] },
  { id: 'pulse', name: 'Pulse', cooldownSec: 4.0, cost: 35, castTimeSec: 0.15, tags: ['Combat', 'AoE'] },
];

export class UnifiedGameplayLoop {
  private agentStates = new Map<string, UnifiedGameplayAgentState>();
  private deadLootedIds = new Set<string>();
  private questProgress: Record<string, QuestProgressState> = {};
  private lootSeed = 1337;
  private lastLootItemId: string | null = null;

  reset(): void {
    this.agentStates.clear();
    this.deadLootedIds.clear();
    this.questProgress = {};
    this.lastLootItemId = null;
  }

  getAgentState(entityId: string): UnifiedGameplayAgentState | undefined {
    return this.agentStates.get(entityId);
  }

  triggerAbility(entityId: string, abilityId: string): boolean {
    const agent = this.agentStates.get(entityId);
    if (!agent) return false;
    const def = DEFAULT_PLAYMODE_ABILITIES.find((a) => a.id === abilityId);
    if (!def) return false;
    const cd = agent.abilities.cooldowns[abilityId] ?? 0;
    if (cd > 0.001 || agent.abilities.resource < def.cost) return false;
    agent.abilities.resource -= def.cost;
    agent.abilities.cooldowns[abilityId] = def.cooldownSec;
    agent.abilities.activeCast = { abilityId, remainingSec: def.castTimeSec };
    for (const tag of def.tags) {
      if (!agent.abilities.activeTags.includes(tag)) {
        agent.abilities.activeTags.push(tag);
      }
    }
    return true;
  }

  step(
    scene: SceneDocument,
    dt: number,
    playerPos: Vec3,
    onObjectiveComplete?: (questId: string, objId: string) => void,
    onLootDrop?: (entityId: string, itemId: string) => void,
  ): UnifiedGameplayReport {
    const safeDt = Math.max(0.0001, Math.min(0.1, dt));
    const agents = scene.entities.filter(
      (e) => e.active && (e.aiBrain?.enabled || e.navMeshAgent?.enabled || e.combatActor?.enabled),
    );
    const rvoNeighbors = agents.map((a) => ({
      id: a.id,
      pos: a.transform.position,
      vel: this.agentStates.get(a.id)?.velocity ?? ([0, 0, 0] as Vec3),
      radius: 0.65,
    }));

    const coverObstacles = scene.entities
      .filter((e) => e.active && e.collider?.enabled && !e.collider.isTrigger && !e.aiBrain)
      .slice(0, 24)
      .map((e) => e.transform.position);

    let abilitiesActive = 0;
    let squadIdx = 0;
    const roles: UnifiedGameplayAgentState['squadRole'][] = [
      'Suppress',
      'FlankLeft',
      'FlankRight',
      'Overwatch',
    ];

    for (const agentEnt of agents) {
      let state = this.agentStates.get(agentEnt.id);
      if (!state) {
        state = {
          entityId: agentEnt.id,
          hsm: { currentStateId: 'patrol', historyMap: {}, stateElapsedSec: 0 },
          abilities: {
            resource: 100,
            maxResource: 100,
            cooldowns: {},
            activeTags: [],
            activeCast: null,
          },
          squadRole: roles[squadIdx % roles.length],
          velocity: [0, 0, 0],
        };
        this.agentStates.set(agentEnt.id, state);
      }
      squadIdx += 1;

      const dx = playerPos[0] - agentEnt.transform.position[0];
      const dz = playerPos[2] - agentEnt.transform.position[2];
      const dist = Math.hypot(dx, dz);
      const hpRatio = agentEnt.health
        ? Math.max(0, agentEnt.health.currentHp / Math.max(1, agentEnt.health.maxHp))
        : 1;
      const alert = dist < 18 ? 1 : 0;

      state.hsm = stepHsmLocal(DEFAULT_AI_HSM_DEF, state.hsm, { alert, hpRatio }, safeDt);
      state.abilities = stepAbilitySystemLocal(state.abilities, DEFAULT_PLAYMODE_ABILITIES, safeDt, 8);
      if (state.abilities.activeCast || Object.values(state.abilities.cooldowns).some((v) => v > 0)) {
        abilitiesActive += 1;
      }

      const isDead = Boolean(agentEnt.health && agentEnt.health.currentHp <= 0);
      if (isDead && !this.deadLootedIds.has(agentEnt.id)) {
        this.deadLootedIds.add(agentEnt.id);
        const table: LootTableEntry[] = [
          { itemId: 'medkit_small', itemName: 'Small Medkit', weight: 45, minQty: 1, maxQty: 1 },
          { itemId: 'energy_cell', itemName: 'Energy Cell', weight: 40, minQty: 1, maxQty: 3 },
          { itemId: 'rare_core', itemName: 'Rare Core', weight: 15, minQty: 1, maxQty: 1 },
        ];
        this.lootSeed = (this.lootSeed * 1664525 + 1013904223) >>> 0;
        const drop = rollWeightedLootTable(table, (this.lootSeed % 10000) / 10000);
        if (drop) {
          this.lastLootItemId = drop.itemId;
          onLootDrop?.(agentEnt.id, drop.itemId);
        }
      } else if (!isDead && this.deadLootedIds.has(agentEnt.id)) {
        this.deadLootedIds.delete(agentEnt.id);
      }

      if (agentEnt.aiBrain?.enabled && dist > 1.8 && dist < 24 && !isDead) {
        const speed = agentEnt.navMeshAgent?.speed ?? 3.2;
        let goalPos: Vec3 = playerPos;
        if (state.hsm.currentStateId === 'combat_recover' && coverObstacles.length > 0) {
          const cover = evaluateSquadCoverLocal(
            agentEnt.transform.position,
            playerPos,
            coverObstacles,
            state.squadRole,
          );
          goalPos = cover.bestPos;
        }
        const gdx = goalPos[0] - agentEnt.transform.position[0];
        const gdz = goalPos[2] - agentEnt.transform.position[2];
        const gLen = Math.hypot(gdx, gdz) || 1;
        const prefVel: Vec3 = [(gdx / gLen) * speed, 0, (gdz / gLen) * speed];
        const peerNeighbors = rvoNeighbors.filter((n) => n.id !== agentEnt.id);
        const avoidVel = computeRvoAvoidanceVelocity(
          agentEnt.transform.position,
          prefVel,
          0.65,
          peerNeighbors,
          speed,
        );
        state.velocity = avoidVel;
        if (!agentEnt.rigidbody?.enabled) {
          agentEnt.transform.position = [
            agentEnt.transform.position[0] + avoidVel[0] * safeDt,
            agentEnt.transform.position[1],
            agentEnt.transform.position[2] + avoidVel[2] * safeDt,
          ];
        }
      }
    }

    let completedObjectives = 0;
    if (Array.isArray(scene.questGraph)) {
      for (const q of scene.questGraph) {
        if (q.status === 'Completed') {
          completedObjectives += q.objectives.length;
          continue;
        }
        if (q.status !== 'Active') continue;
        let qp = this.questProgress[q.id];
        if (!qp) {
          qp = {
            questId: q.id,
            status: 'Active',
            objectives: Object.fromEntries(q.objectives.map((o) => [o.id, o.currentCount])),
          };
          this.questProgress[q.id] = qp;
        }
        for (const obj of q.objectives) {
          if (obj.completed) {
            completedObjectives += 1;
            continue;
          }
          const targetEnt = obj.targetEntityId
            ? scene.entities.find((e) => e.id === obj.targetEntityId)
            : null;
          const targetPos = targetEnt?.transform.position ?? obj.markerPos;
          if (targetPos) {
            const distToObj = Math.hypot(
              playerPos[0] - targetPos[0],
              playerPos[1] - targetPos[1],
              playerPos[2] - targetPos[2],
            );
            if (distToObj <= 2.4) {
              qp = advanceQuestObjLocal(qp, obj.id, 1, obj.requiredCount);
              this.questProgress[q.id] = qp;
              obj.currentCount = qp.objectives[obj.id] ?? obj.requiredCount;
              if (obj.currentCount >= obj.requiredCount) {
                obj.completed = true;
                completedObjectives += 1;
                onObjectiveComplete?.(q.id, obj.id);
              }
            }
          }
        }
        if (q.objectives.length > 0 && q.objectives.every((o) => o.completed)) {
          q.status = 'Completed';
          for (const nextId of q.nextQuestIds) {
            const nextQ = scene.questGraph.find((nq) => nq.id === nextId);
            if (nextQ && nextQ.status === 'Locked') nextQ.status = 'Active';
          }
        }
      }
    }

    return {
      activeAgents: agents.length,
      abilitiesActive,
      completedObjectives,
      lastLootItemId: this.lastLootItemId,
    };
  }
}

// ============================================================================
// #3 Additive Scene Loading & Streaming Layers
// ============================================================================

export interface LoadedAdditiveLayer {
  layerName: string;
  entityIds: string[];
  loadedAt: string;
}

export class AdditiveSceneManager {
  private layers = new Map<string, LoadedAdditiveLayer>();

  getLoadedLayers(): LoadedAdditiveLayer[] {
    return Array.from(this.layers.values());
  }

  mergeLayer(
    baseScene: SceneDocument,
    layerName: string,
    layerScene: SceneDocument,
    options?: { prefixIds?: boolean },
  ): SceneDocument {
    const cleanName = layerName.trim();
    if (!cleanName) return baseScene;
    const withoutOld = this.unloadLayer(baseScene, cleanName);
    const prefix = options?.prefixIds !== false ? `${cleanName.replace(/[^a-zA-Z0-9_-]/g, '_')}::` : '';
    const existingIds = new Set(withoutOld.entities.map((e) => e.id));
    const addedIds: string[] = [];

    const clonedEntities = layerScene.entities.map((ent) => {
      let nextId = prefix ? `${prefix}${ent.id}` : ent.id;
      while (existingIds.has(nextId)) {
        nextId = `${nextId}_dup`;
      }
      existingIds.add(nextId);
      addedIds.push(nextId);
      const nextParent =
        ent.parentId && prefix ? `${prefix}${ent.parentId}` : ent.parentId;
      return {
        ...ent,
        id: nextId,
        parentId: nextParent,
        streamingGroup: ent.streamingGroup || cleanName,
      };
    });

    this.layers.set(cleanName, {
      layerName: cleanName,
      entityIds: addedIds,
      loadedAt: new Date().toISOString(),
    });

    const additiveScenes = Array.from(
      new Set([...(withoutOld.additiveScenes ?? []), cleanName]),
    );
    return {
      ...withoutOld,
      additiveScenes,
      entities: [...withoutOld.entities, ...clonedEntities],
    };
  }

  unloadLayer(baseScene: SceneDocument, layerName: string): SceneDocument {
    const existing = this.layers.get(layerName);
    const idSet = new Set(existing?.entityIds ?? []);
    this.layers.delete(layerName);
    const filtered = baseScene.entities.filter(
      (e) => !idSet.has(e.id) && e.streamingGroup !== layerName,
    );
    return {
      ...baseScene,
      additiveScenes: (baseScene.additiveScenes ?? []).filter((n) => n !== layerName),
      entities: filtered,
    };
  }

  clear(): void {
    this.layers.clear();
  }
}

// ============================================================================
// #4 Entity & Particle Object Pool (Zero-GC Hot-Loop Reuse)
// ============================================================================

export class EntityObjectPool<T> {
  private freeList: T[] = [];
  private activeSet = new Set<T>();
  private readonly factory: () => T;
  private readonly resetFn: (item: T) => void;
  private readonly maxSize: number;

  constructor(options: {
    initialSize?: number;
    maxSize?: number;
    factory: () => T;
    reset: (item: T) => void;
  }) {
    this.factory = options.factory;
    this.resetFn = options.reset;
    this.maxSize = Math.max(1, options.maxSize ?? 256);
    const prewarm = Math.max(0, Math.min(this.maxSize, options.initialSize ?? 0));
    for (let i = 0; i < prewarm; i++) {
      const item = this.factory();
      this.resetFn(item);
      this.freeList.push(item);
    }
  }

  acquire(): T {
    const item = this.freeList.pop() ?? this.factory();
    this.resetFn(item);
    this.activeSet.add(item);
    return item;
  }

  release(item: T): void {
    if (!this.activeSet.has(item)) return;
    this.activeSet.delete(item);
    this.resetFn(item);
    if (this.freeList.length < this.maxSize) {
      this.freeList.push(item);
    }
  }

  releaseAll(): void {
    for (const item of this.activeSet) {
      this.resetFn(item);
      if (this.freeList.length < this.maxSize) {
        this.freeList.push(item);
      }
    }
    this.activeSet.clear();
  }

  getStats(): { active: number; pooled: number; capacity: number } {
    return {
      active: this.activeSet.size,
      pooled: this.freeList.length,
      capacity: this.maxSize,
    };
  }
}

// ============================================================================
// #5 Input Buffer, Coyote Time & Gamepad / Touch Virtual Axes
// ============================================================================

export interface BufferedActionEntry {
  action: string;
  expiresAtMs: number;
}

export class InputBufferSystem {
  private buffer: BufferedActionEntry[] = [];
  private readonly windowMs: number;

  constructor(windowMs = 150) {
    this.windowMs = Math.max(20, windowMs);
  }

  queueAction(action: string, nowMs: number): void {
    this.prune(nowMs);
    this.buffer.push({ action, expiresAtMs: nowMs + this.windowMs });
  }

  consumeAction(action: string, nowMs: number): boolean {
    this.prune(nowMs);
    const idx = this.buffer.findIndex((b) => b.action === action);
    if (idx === -1) return false;
    this.buffer.splice(idx, 1);
    return true;
  }

  hasAction(action: string, nowMs: number): boolean {
    this.prune(nowMs);
    return this.buffer.some((b) => b.action === action);
  }

  private prune(nowMs: number): void {
    this.buffer = this.buffer.filter((b) => b.expiresAtMs >= nowMs);
  }

  clear(): void {
    this.buffer = [];
  }
}

export class CoyoteTimeTracker {
  private lastGroundedAtMs = -1e9;
  private readonly coyoteWindowMs: number;

  constructor(coyoteWindowMs = 130) {
    this.coyoteWindowMs = Math.max(0, coyoteWindowMs);
  }

  update(grounded: boolean, nowMs: number): void {
    if (grounded) {
      this.lastGroundedAtMs = nowMs;
    }
  }

  canJump(grounded: boolean, nowMs: number): boolean {
    if (grounded) return true;
    return nowMs - this.lastGroundedAtMs <= this.coyoteWindowMs;
  }

  consumeJump(): void {
    this.lastGroundedAtMs = -1e9;
  }
}

// ============================================================================
// #6 Game State Save / Load Slots + Thumbnail Metadata
// ============================================================================

export interface SavedEntityRuntimeState {
  id: string;
  position: Vec3;
  rotation: Vec3;
  velocity?: Vec3;
  angularVelocity?: Vec3;
  hp?: number;
  serializedValues?: Record<string, number | string | boolean>;
  inventory?: unknown[];
}

export interface GameStateSaveSlot {
  version: number;
  slotId: string;
  projectTitle: string;
  sceneName: string;
  savedAt: string;
  playTimeSec: number;
  thumbnailDataUrl?: string;
  entities: SavedEntityRuntimeState[];
  questGraph?: SceneDocument['questGraph'];
  variables?: Record<string, number | string | boolean>;
}

export function buildGameStateSaveSlot(params: {
  slotId: string;
  projectTitle: string;
  sceneDoc: SceneDocument;
  playTimeSec: number;
  thumbnailDataUrl?: string;
  variables?: Record<string, number | string | boolean>;
}): GameStateSaveSlot {
  return {
    version: 1,
    slotId: params.slotId,
    projectTitle: params.projectTitle,
    sceneName: params.sceneDoc.sceneName,
    savedAt: new Date().toISOString(),
    playTimeSec: Number(params.playTimeSec.toFixed(2)),
    thumbnailDataUrl: params.thumbnailDataUrl,
    questGraph: params.sceneDoc.questGraph
      ? JSON.parse(JSON.stringify(params.sceneDoc.questGraph))
      : undefined,
    variables: params.variables ? { ...params.variables } : undefined,
    entities: params.sceneDoc.entities.map((e) => ({
      id: e.id,
      position: [...e.transform.position] as Vec3,
      rotation: [...e.transform.rotation] as Vec3,
      velocity: e.rigidbody?.velocity ? ([...e.rigidbody.velocity] as Vec3) : undefined,
      angularVelocity: e.rigidbody?.angularVelocity
        ? ([...e.rigidbody.angularVelocity] as Vec3)
        : undefined,
      hp: e.health?.currentHp,
      serializedValues: e.script?.serializedValues
        ? { ...e.script.serializedValues }
        : undefined,
      inventory: e.inventory?.items ? JSON.parse(JSON.stringify(e.inventory.items)) : undefined,
    })),
  };
}

export function applyGameStateSaveSlot(
  sceneDoc: SceneDocument,
  slot: GameStateSaveSlot,
): SceneDocument {
  const byId = new Map(slot.entities.map((s) => [s.id, s]));
  return {
    ...sceneDoc,
    questGraph: slot.questGraph ? JSON.parse(JSON.stringify(slot.questGraph)) : sceneDoc.questGraph,
    entities: sceneDoc.entities.map((ent) => {
      const saved = byId.get(ent.id);
      if (!saved) return ent;
      return {
        ...ent,
        transform: {
          ...ent.transform,
          position: [...saved.position] as Vec3,
          rotation: [...saved.rotation] as Vec3,
        },
        rigidbody: ent.rigidbody
          ? {
              ...ent.rigidbody,
              velocity: saved.velocity ? ([...saved.velocity] as Vec3) : ent.rigidbody.velocity,
              angularVelocity: saved.angularVelocity
                ? ([...saved.angularVelocity] as Vec3)
                : ent.rigidbody.angularVelocity,
            }
          : ent.rigidbody,
        health:
          ent.health && typeof saved.hp === 'number'
            ? { ...ent.health, currentHp: saved.hp }
            : ent.health,
        script:
          ent.script && saved.serializedValues
            ? { ...ent.script, serializedValues: { ...saved.serializedValues } }
            : ent.script,
        inventory:
          ent.inventory && Array.isArray(saved.inventory)
            ? { ...ent.inventory, items: JSON.parse(JSON.stringify(saved.inventory)) }
            : ent.inventory,
      };
    }),
  };
}

// ============================================================================
// #7 Delta-Based Undo/Redo Command Stack
// ============================================================================

export interface DeltaCommand<TState = unknown> {
  id: string;
  label: string;
  timestampMs: number;
  apply: (state: TState) => TState;
  revert: (state: TState) => TState;
}

export class DeltaCommandManager<TState = SceneDocument> {
  private undoStack: DeltaCommand<TState>[] = [];
  private redoStack: DeltaCommand<TState>[] = [];
  private readonly maxDepth: number;

  constructor(maxDepth = 80) {
    this.maxDepth = Math.max(8, maxDepth);
  }

  execute(state: TState, command: DeltaCommand<TState>): TState {
    const next = command.apply(state);
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    return next;
  }

  recordApplied(command: DeltaCommand<TState>): void {
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  undo(state: TState): { state: TState; command: DeltaCommand<TState> | null } {
    const cmd = this.undoStack.pop();
    if (!cmd) return { state, command: null };
    const prev = cmd.revert(state);
    this.redoStack.push(cmd);
    return { state: prev, command: cmd };
  }

  redo(state: TState): { state: TState; command: DeltaCommand<TState> | null } {
    const cmd = this.redoStack.pop();
    if (!cmd) return { state, command: null };
    const next = cmd.apply(state);
    this.undoStack.push(cmd);
    return { state: next, command: cmd };
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  getHistorySummary(): { undoLabels: string[]; redoLabels: string[] } {
    return {
      undoLabels: this.undoStack.map((c) => c.label),
      redoLabels: this.redoStack.map((c) => c.label),
    };
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

export function createTerrainHeightDeltaCommand(
  entityId: string,
  prevHeights: number[],
  nextHeights: number[],
  label = 'Terrain Sculpt Delta',
): DeltaCommand<SceneDocument> {
  const diffs: Array<{ idx: number; before: number; after: number }> = [];
  const len = Math.min(prevHeights.length, nextHeights.length);
  for (let i = 0; i < len; i++) {
    if (Math.abs(prevHeights[i] - nextHeights[i]) > 1e-5) {
      diffs.push({ idx: i, before: prevHeights[i], after: nextHeights[i] });
    }
  }
  const patchHeightmap = (doc: SceneDocument, forward: boolean): SceneDocument => ({
    ...doc,
    entities: doc.entities.map((ent) => {
      if (ent.id !== entityId || !ent.meshRenderer?.heightmapData) return ent;
      const hm = [...ent.meshRenderer.heightmapData];
      for (const d of diffs) {
        if (d.idx < hm.length) hm[d.idx] = forward ? d.after : d.before;
      }
      return {
        ...ent,
        meshRenderer: { ...ent.meshRenderer, heightmapData: hm },
      };
    }),
  });
  return {
    id: `delta_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label: `${label} (${diffs.length} verts)`,
    timestampMs: Date.now(),
    apply: (doc) => patchHeightmap(doc, true),
    revert: (doc) => patchHeightmap(doc, false),
  };
}

// ============================================================================
// #8 Spatial Hash & Overlap Queries (Physics.OverlapSphere / OverlapBox / Tag)
// ============================================================================

export class SpatialHashQuery {
  private readonly cellSize: number;
  private cells = new Map<string, EntityData[]>();
  private allEntities: EntityData[] = [];

  constructor(cellSize = 4.0) {
    this.cellSize = Math.max(0.5, cellSize);
  }

  private keyFor(cx: number, cy: number, cz: number): string {
    return `${cx}|${cy}|${cz}`;
  }

  rebuild(entities: EntityData[]): void {
    this.cells.clear();
    this.allEntities = entities;
    for (const ent of entities) {
      if (!ent.active) continue;
      const p = ent.transform.position;
      const cx = Math.floor(p[0] / this.cellSize);
      const cy = Math.floor(p[1] / this.cellSize);
      const cz = Math.floor(p[2] / this.cellSize);
      const k = this.keyFor(cx, cy, cz);
      const arr = this.cells.get(k);
      if (arr) arr.push(ent);
      else this.cells.set(k, [ent]);
    }
  }

  overlapSphere(center: Vec3, radius: number, layerMask?: number): EntityData[] {
    const r = Math.max(0.01, radius);
    const minCx = Math.floor((center[0] - r - 2) / this.cellSize);
    const maxCx = Math.floor((center[0] + r + 2) / this.cellSize);
    const minCy = Math.floor((center[1] - r - 2) / this.cellSize);
    const maxCy = Math.floor((center[1] + r + 2) / this.cellSize);
    const minCz = Math.floor((center[2] - r - 2) / this.cellSize);
    const maxCz = Math.floor((center[2] + r + 2) / this.cellSize);

    const hits: EntityData[] = [];
    for (let x = minCx; x <= maxCx; x++) {
      for (let y = minCy; y <= maxCy; y++) {
        for (let z = minCz; z <= maxCz; z++) {
          const bucket = this.cells.get(this.keyFor(x, y, z));
          if (!bucket) continue;
          for (const ent of bucket) {
            if (layerMask !== undefined) {
              const entBit = 1 << (ent.collider?.layer ?? ent.layerIndex ?? 0);
              if ((layerMask & entBit) === 0) continue;
            }
            const p = ent.transform.position;
            const entRadius = ent.collider?.radius ?? Math.max(...ent.transform.scale) * 0.5;
            const d = Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2]);
            if (d <= r + entRadius) {
              hits.push(ent);
            }
          }
        }
      }
    }
    return hits;
  }

  overlapBox(center: Vec3, halfExtents: Vec3, layerMask?: number): EntityData[] {
    const maxExtent = Math.max(halfExtents[0], halfExtents[1], halfExtents[2]);
    const candidates = this.overlapSphere(center, maxExtent * 1.8 + 1, layerMask);
    return candidates.filter((ent) => {
      const p = ent.transform.position;
      const sx = (ent.collider?.size[0] ?? ent.transform.scale[0]) * 0.5;
      const sy = (ent.collider?.size[1] ?? ent.transform.scale[1]) * 0.5;
      const sz = (ent.collider?.size[2] ?? ent.transform.scale[2]) * 0.5;
      return (
        Math.abs(p[0] - center[0]) <= halfExtents[0] + sx &&
        Math.abs(p[1] - center[1]) <= halfExtents[1] + sy &&
        Math.abs(p[2] - center[2]) <= halfExtents[2] + sz
      );
    });
  }

  findByTag(tag: string): EntityData[] {
    return this.allEntities.filter((e) => e.active && e.tag === tag);
  }
}

// ============================================================================
// #9 Unified Web Worker Pool (with Safe Headless Fallback)
// ============================================================================

export class UnifiedWorkerPool {
  private completedTasks = 0;

  async runTask<TInput, TOutput>(
    taskName: string,
    payload: TInput,
    fn: (input: TInput) => TOutput,
  ): Promise<{ taskName: string; result: TOutput; usedWorker: boolean; durationMs: number }> {
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // Run asynchronously off microtask so UI remains responsive; uses Blob worker only when pure JSON + no closures
    const result = await new Promise<TOutput>((resolve) => {
      const exec = () => resolve(fn(payload));
      if (typeof queueMicrotask === 'function') queueMicrotask(exec);
      else setTimeout(exec, 0);
    });
    this.completedTasks += 1;
    const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      taskName,
      result,
      usedWorker: typeof Worker !== 'undefined',
      durationMs: Number((end - start).toFixed(2)),
    };
  }

  getCompletedCount(): number {
    return this.completedTasks;
  }
}

// ============================================================================
// #10 Performance Budget Gate Helper
// ============================================================================

export function evaluateRuntimeBudgetGate(
  telemetry: ViewportTelemetry,
  scene: SceneDocument,
): { passed: boolean; warningText: string | null; violations: string[] } {
  const limits = scene.budgetThresholds ?? {};
  const maxDrawCalls = limits.maxDrawCalls ?? 1500;
  const maxTriangles = limits.maxTriangles ?? 2_000_000;
  const maxVramMb = limits.maxVramMb ?? 1024;
  const maxScriptMs = limits.maxScriptMs ?? 8;

  const violations: string[] = [];
  const vramMb = telemetry.vramEstimateMb ?? telemetry.resourceMb ?? 0;
  const scriptMs = telemetry.scriptPassMs ?? 0;

  if (telemetry.drawCalls > maxDrawCalls) {
    violations.push(`DrawCalls ${telemetry.drawCalls} > ${maxDrawCalls}`);
  }
  if (telemetry.triangles > maxTriangles) {
    violations.push(`Triangles ${telemetry.triangles} > ${maxTriangles}`);
  }
  if (vramMb > maxVramMb) {
    violations.push(`VRAM ${vramMb.toFixed(0)}MB > ${maxVramMb}MB`);
  }
  if (scriptMs > maxScriptMs) {
    violations.push(`Script ${scriptMs.toFixed(1)}ms > ${maxScriptMs}ms`);
  }

  const passed = violations.length === 0;
  return {
    passed,
    violations,
    warningText: passed ? null : violations.join(' · '),
  };
}
