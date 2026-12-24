import { HitboxOverlapEvent, evaluateHitboxHurtboxOverlaps } from '../physics/physicsWorld';
import { GoapAction, planGoapActions } from '../systems/packs/engineSystems80';
import { sharedEngineCore } from '../core/coreEngine';
import type {
  BehaviorNodeStatus,
  BehaviorTreeNodeConfig,
  EntityData,
  InventoryItem,
  SceneDocument,
  Vec3,
} from '../core/types';

export type AIPerceptionRaycastFn = (
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
) => { hit: boolean; entityId?: string | null; distance?: number };

// ============================================================================
// Runtime Gameplay State Tracking
// ============================================================================

export interface GameplayPopupCue {
  text: string;
  color: string;
  worldPos: Vec3;
}

export interface GameplayRuntimeState {
  respawnTimers: Map<string, number>;
  interactCooldowns: Map<string, number>;
  hitboxCooldowns: Map<string, number>;
  lastNoiseEvent: { position: Vec3; radius: number; ageSec: number } | null;
  activeDialogue: { speaker: string; text: string; remainingSec: number } | null;
  popups: GameplayPopupCue[];
  playerScore: number;
}

export function createGameplayRuntimeState(): GameplayRuntimeState {
  return {
    respawnTimers: new Map(),
    interactCooldowns: new Map(),
    hitboxCooldowns: new Map(),
    lastNoiseEvent: null,
    activeDialogue: null,
    popups: [],
    playerScore: 0,
  };
}

// ============================================================================
// Health, Shield, Armor Damage & Respawn Step
// ============================================================================

export function applyDamageToEntity(
  target: EntityData,
  rawDamage: number,
  state?: GameplayRuntimeState,
  sourceName = 'Attack',
): { appliedDamage: number; killed: boolean } {
  if (!target.health || !target.health.enabled || target.health.invulnerable || !target.active) {
    return { appliedDamage: 0, killed: false };
  }
  const h = target.health;
  const armorMitigation = 100 / (100 + Math.max(0, h.armor));
  let dmg = Math.max(1, Math.round(rawDamage * armorMitigation));

  if (h.shield > 0) {
    const absorbed = Math.min(h.shield, dmg);
    h.shield = Number((h.shield - absorbed).toFixed(2));
    dmg -= absorbed;
  }

  const prevHp = h.currentHp;
  h.currentHp = Math.max(0, Number((h.currentHp - dmg).toFixed(2)));
  const appliedDamage = Number((prevHp - h.currentHp).toFixed(1));
  const killed = prevHp > 0 && h.currentHp <= 0;

  if (state && appliedDamage > 0) {
    state.popups.push({
      text: killed ? `KO -${Math.round(appliedDamage)}` : `-${Math.round(appliedDamage)}`,
      color: killed ? '#EF4444' : '#F97316',
      worldPos: [target.transform.position[0], target.transform.position[1] + 1.1, target.transform.position[2]],
    });
  }

  sharedEngineCore.eventBus.emit(
    'collision',
    killed ? 'entity:killed' : 'entity:damaged',
    { entityId: target.id, entityName: target.name, appliedDamage, remainingHp: h.currentHp, sourceName },
    target.id,
  );

  if (killed) {
    if (h.onDeathAction === 'Deactivate') {
      target.active = false;
    } else if (h.onDeathAction === 'Respawn') {
      target.active = false;
      state?.respawnTimers.set(target.id, Math.max(0.25, h.respawnDelaySec));
    }
  }

  return { appliedDamage, killed };
}

export function healEntity(
  target: EntityData,
  amount: number,
  state?: GameplayRuntimeState,
): number {
  if (!target.health || !target.health.enabled || amount <= 0) return 0;
  const before = target.health.currentHp;
  target.health.currentHp = Math.min(target.health.maxHp, Number((before + amount).toFixed(2)));
  const gained = Number((target.health.currentHp - before).toFixed(1));
  if (state && gained > 0) {
    state.popups.push({
      text: `+${Math.round(gained)} HP`,
      color: '#10B981',
      worldPos: [target.transform.position[0], target.transform.position[1] + 1.0, target.transform.position[2]],
    });
  }
  return gained;
}

export function stepHealthAndCombat(
  scene: SceneDocument,
  dt: number,
  state: GameplayRuntimeState,
): { overlaps: HitboxOverlapEvent[] } {
  if (dt <= 0) return { overlaps: [] };

  // Tick respawn timers & passive HP regen
  for (let i = scene.entities.length - 1; i >= 0; i--) {
    const ent = scene.entities[i];
    if (!ent.health || !ent.health.enabled) continue;

    if (!ent.active && ent.health.onDeathAction === 'Respawn') {
      const rem = state.respawnTimers.get(ent.id);
      if (rem !== undefined) {
        const nextRem = rem - dt;
        if (nextRem <= 0) {
          state.respawnTimers.delete(ent.id);
          ent.active = true;
          ent.health.currentHp = ent.health.maxHp;
          ent.health.shield = ent.health.maxShield ?? 0;
        } else {
          state.respawnTimers.set(ent.id, nextRem);
        }
      }
      continue;
    }

    if (ent.health.onDeathAction === 'Destroy' && ent.health.currentHp <= 0) {
      scene.entities.splice(i, 1);
      continue;
    }

    if (ent.active && ent.health.currentHp > 0 && ent.health.regenPerSec > 0 && ent.health.currentHp < ent.health.maxHp) {
      ent.health.currentHp = Math.min(
        ent.health.maxHp,
        ent.health.currentHp + ent.health.regenPerSec * dt,
      );
    }
  }

  // Decay hitbox cooldowns & noise event
  for (const [k, v] of state.hitboxCooldowns.entries()) {
    if (v - dt <= 0) state.hitboxCooldowns.delete(k);
    else state.hitboxCooldowns.set(k, v - dt);
  }
  for (const [k, v] of state.interactCooldowns.entries()) {
    if (v - dt <= 0) state.interactCooldowns.delete(k);
    else state.interactCooldowns.set(k, v - dt);
  }
  if (state.lastNoiseEvent) {
    state.lastNoiseEvent.ageSec += dt;
    if (state.lastNoiseEvent.ageSec > 1.8) state.lastNoiseEvent = null;
  }
  if (state.activeDialogue) {
    state.activeDialogue.remainingSec -= dt;
    if (state.activeDialogue.remainingSec <= 0) state.activeDialogue = null;
  }

  // Evaluate hitbox vs hurtbox overlaps
  const overlaps = evaluateHitboxHurtboxOverlaps(scene.entities);
  for (const ov of overlaps) {
    const pairKey = `${ov.attackerId}->${ov.defenderId}`;
    if (state.hitboxCooldowns.has(pairKey)) continue;
    const defender = scene.entities.find((e) => e.id === ov.defenderId);
    if (defender?.health) {
      applyDamageToEntity(defender, ov.mitigatedDamage, state, ov.attackerName);
      state.hitboxCooldowns.set(pairKey, 0.45);
    }
  }

  return { overlaps };
}

// ============================================================================
// Inventory Helper Operations
// ============================================================================

export function addInventoryItem(
  actor: EntityData,
  item: InventoryItem,
): { added: number; overflow: number } {
  if (!actor.inventory || !actor.inventory.enabled || item.qty <= 0) {
    return { added: 0, overflow: item.qty };
  }
  const inv = actor.inventory;
  let remaining = item.qty;

  // Fill existing stacks first
  for (const slot of inv.items) {
    if (slot.id === item.id && slot.qty < slot.stackMax) {
      const space = slot.stackMax - slot.qty;
      const take = Math.min(space, remaining);
      slot.qty += take;
      remaining -= take;
      if (remaining <= 0) break;
    }
  }

  // Open new stacks if capacity allows
  while (remaining > 0 && inv.items.length < inv.capacity) {
    const take = Math.min(item.stackMax, remaining);
    inv.items.push({ ...item, qty: take });
    remaining -= take;
  }

  const added = item.qty - remaining;
  if (added > 0) {
    sharedEngineCore.eventBus.emit(
      'entity',
      'inventory:added',
      { actorId: actor.id, itemId: item.id, itemName: item.name, qty: added },
      actor.id,
    );
  }
  return { added, overflow: remaining };
}

export function consumeInventoryItem(
  actor: EntityData,
  itemId: string,
  state?: GameplayRuntimeState,
): boolean {
  if (!actor.inventory) return false;
  const idx = actor.inventory.items.findIndex((it) => it.id === itemId && it.qty > 0);
  if (idx < 0) return false;
  const item = actor.inventory.items[idx];
  if (item.kind === 'Consumable' && item.healAmount) {
    healEntity(actor, item.healAmount, state);
  }
  item.qty -= 1;
  if (item.qty <= 0) {
    actor.inventory.items.splice(idx, 1);
  }
  return true;
}

// ============================================================================
// Interactable Proximity & Trigger System
// ============================================================================

export function findNearestInteractable(
  scene: SceneDocument,
  observerPos: Vec3,
): { entity: EntityData; distance: number } | null {
  let best: { entity: EntityData; distance: number } | null = null;
  for (const ent of scene.entities) {
    if (!ent.active || !ent.interactable || !ent.interactable.enabled) continue;
    if (ent.interactable.oneShot && ent.interactable.triggered) continue;
    const dist = Math.hypot(
      ent.transform.position[0] - observerPos[0],
      ent.transform.position[1] - observerPos[1],
      ent.transform.position[2] - observerPos[2],
    );
    if (dist <= ent.interactable.range && (!best || dist < best.distance)) {
      best = { entity: ent, distance: dist };
    }
  }
  return best;
}

export function triggerInteractable(
  scene: SceneDocument,
  targetEntityId: string,
  actor: EntityData | null,
  state: GameplayRuntimeState,
  onSceneRequest?: (sceneName: string) => void,
): { ok: boolean; message: string } {
  const target = scene.entities.find((e) => e.id === targetEntityId);
  if (!target || !target.active || !target.interactable || !target.interactable.enabled) {
    return { ok: false, message: 'No active interactable found.' };
  }
  const inter = target.interactable;
  if (inter.oneShot && inter.triggered) {
    return { ok: false, message: 'Already triggered.' };
  }
  if (state.interactCooldowns.has(target.id)) {
    return { ok: false, message: 'Cooldown active.' };
  }

  let message = `${target.name} activated`;
  if (inter.kind === 'Heal') {
    if (actor?.health) {
      const gained = healEntity(actor, inter.healAmount ?? 25, state);
      message = gained > 0 ? `Healed +${Math.round(gained)} HP` : 'HP already full';
    } else {
      state.popups.push({
        text: `+${Math.round(inter.healAmount ?? 25)} HP`,
        color: '#10B981',
        worldPos: [...target.transform.position] as Vec3,
      });
      message = `Collected ${target.name}`;
    }
  } else if (inter.kind === 'Pickup') {
    if (actor?.inventory) {
      addInventoryItem(actor, {
        id: inter.grantItemId || target.id,
        name: inter.grantItemName || target.name,
        qty: inter.grantQty ?? 1,
        stackMax: 99,
        kind: 'Quest',
      });
      actor.inventory.currency += inter.currencyReward ?? 0;
    }
    state.playerScore += inter.currencyReward ?? 10;
    state.popups.push({
      text: `+${inter.grantQty ?? 1} ${inter.grantItemName || target.name}`,
      color: '#38BDF8',
      worldPos: [...target.transform.position] as Vec3,
    });
    message = `Picked up ${inter.grantItemName || target.name}`;
  } else if (inter.kind === 'Dialogue') {
    const speaker = inter.dialogueSpeaker || target.name;
    const text = inter.dialogueText || inter.promptText;
    state.activeDialogue = { speaker, text, remainingSec: 4.5 };
    message = `${speaker}: ${text}`;
  } else if (inter.kind === 'Door') {
    const isOpen = Math.abs(target.transform.rotation[1]) > 45;
    target.transform.rotation[1] = isOpen ? 0 : 90;
    if (target.collider) target.collider.isTrigger = !isOpen;
    message = isOpen ? `Closed ${target.name}` : `Opened ${target.name}`;
  } else if (inter.kind === 'TriggerScene' && inter.targetScene) {
    onSceneRequest?.(inter.targetScene);
    message = `Loading ${inter.targetScene}`;
  } else if (inter.kind === 'Checkpoint') {
    saveRuntimeSlot('ActiveProject', scene, 0, {
      label: `Checkpoint · ${target.name}`,
      score: state.playerScore,
    });
    state.popups.push({
      text: 'CHECKPOINT SAVED',
      color: '#A78BFA',
      worldPos: [...target.transform.position] as Vec3,
    });
    message = 'Saved checkpoint to Slot 0';
  }

  if (inter.oneShot) {
    inter.triggered = true;
    if (inter.kind === 'Pickup' || inter.kind === 'Heal') {
      target.active = false;
    }
  } else {
    state.interactCooldowns.set(target.id, Math.max(0.2, inter.cooldownSec));
  }

  sharedEngineCore.eventBus.emit(
    'entity',
    'interactable:triggered',
    { targetId: target.id, kind: inter.kind, message },
    target.id,
  );
  return { ok: true, message };
}

// ============================================================================
// AI Perception (Sight Cone + Obstruction Check + Hearing) & Brain Step
// ============================================================================

function intersectRayObbLocal(
  rayOrigin: Vec3,
  rayDir: Vec3,
  rayDist: number,
  obs: EntityData,
): boolean {
  const col = obs.collider!;
  const offset = col.center ?? [0, 0, 0];
  const size = col.size ?? [1, 1, 1];
  const centerX = obs.transform.position[0] + offset[0] * obs.transform.scale[0];
  const centerY = obs.transform.position[1] + offset[1] * obs.transform.scale[1];
  const centerZ = obs.transform.position[2] + offset[2] * obs.transform.scale[2];

  const halfX = Math.max(0.08, 0.5 * Math.abs(obs.transform.scale[0]) * Math.abs(size[0]));
  const halfY = Math.max(0.08, 0.5 * Math.abs(obs.transform.scale[1]) * Math.abs(size[1]));
  const halfZ = Math.max(0.08, 0.5 * Math.abs(obs.transform.scale[2]) * Math.abs(size[2]));

  // Transform ray into obstacle's local frame (inverse ZYX Euler)
  const rxDeg = (obs.transform.rotation[0] * Math.PI) / 180;
  const ryDeg = (obs.transform.rotation[1] * Math.PI) / 180;
  const rzDeg = (obs.transform.rotation[2] * Math.PI) / 180;

  const toLocal = (vx: number, vy: number, vz: number): [number, number, number] => {
    // Inverse Rz -> Ry -> Rx
    const cz = Math.cos(-rzDeg);
    const sz = Math.sin(-rzDeg);
    const x1 = vx * cz - vy * sz;
    const y1 = vx * sz + vy * cz;
    const z1 = vz;

    const cy = Math.cos(-ryDeg);
    const sy = Math.sin(-ryDeg);
    const x2 = x1 * cy + z1 * sy;
    const y2 = y1;
    const z2 = -x1 * sy + z1 * cy;

    const cx = Math.cos(-rxDeg);
    const sx = Math.sin(-rxDeg);
    return [x2, y2 * cx - z2 * sx, y2 * sx + z2 * cx];
  };

  const lo = toLocal(rayOrigin[0] - centerX, rayOrigin[1] - centerY, rayOrigin[2] - centerZ);
  const ld = toLocal(rayDir[0], rayDir[1], rayDir[2]);
  const half = [halfX, halfY, halfZ];

  let tMin = 0.05;
  let tMax = rayDist - 0.15;

  for (let axis = 0; axis < 3; axis++) {
    const o = lo[axis];
    const d = ld[axis];
    const h = half[axis];
    if (Math.abs(d) < 1e-6) {
      if (o < -h || o > h) return false;
    } else {
      let t1 = (-h - o) / d;
      let t2 = (h - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }
  }
  return tMax >= tMin;
}

function hasLineOfSight(
  from: Vec3,
  to: Vec3,
  entities: EntityData[],
  ignoreIds: Set<string>,
  raycastFn?: AIPerceptionRaycastFn,
): boolean {
  const fromEye: Vec3 = [from[0], from[1] + 0.9, from[2]];
  const toEye: Vec3 = [to[0], to[1] + 0.9, to[2]];
  const dx = toEye[0] - fromEye[0];
  const dy = toEye[1] - fromEye[1];
  const dz = toEye[2] - fromEye[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.25) return true;

  const inv = 1 / dist;
  const rayDir: Vec3 = [dx * inv, dy * inv, dz * inv];

  if (raycastFn) {
    const physHit = raycastFn(fromEye, rayDir, dist - 0.25);
    if (physHit.hit && (!physHit.entityId || !ignoreIds.has(physHit.entityId))) {
      return false;
    }
  }

  for (const obs of entities) {
    if (!obs.active || ignoreIds.has(obs.id) || !obs.collider?.enabled || obs.collider.isTrigger) {
      continue;
    }
    if (intersectRayObbLocal(fromEye, rayDir, dist, obs)) {
      return false;
    }
  }
  return true;
}

export function evaluateAIPerception(
  aiEntity: EntityData,
  entities: EntityData[],
  state?: GameplayRuntimeState,
  raycastFn?: AIPerceptionRaycastFn,
): {
  perceivedTarget: EntityData | null;
  canSee: boolean;
  canHear: boolean;
  distance: number;
} {
  const brain = aiEntity.aiBrain;
  if (!brain || !brain.enabled) {
    return { perceivedTarget: null, canSee: false, canHear: false, distance: Infinity };
  }

  // Resolve target candidate by tag, falling back to MainCamera only when no explicit Player exists
  const targetTagLower = (brain.targetTag ?? 'Player').toLowerCase();
  const explicitCandidates = entities.filter(
    (e) =>
      e.active &&
      e.id !== aiEntity.id &&
      ((e.tag ?? '').toLowerCase() === targetTagLower ||
        (targetTagLower === 'player' && Boolean(e.characterController))),
  );
  const candidates =
    explicitCandidates.length > 0
      ? explicitCandidates
      : targetTagLower === 'player'
      ? entities.filter((e) => e.active && e.id !== aiEntity.id && e.tag === 'MainCamera')
      : [];

  const yawRad = (aiEntity.transform.rotation[1] * Math.PI) / 180;
  const forwardX = Math.sin(yawRad);
  const forwardZ = Math.cos(yawRad);
  const cosHalfFov = Math.cos(((brain.sightFovDeg * 0.5) * Math.PI) / 180);

  let bestTarget: EntityData | null = null;
  let bestDist = Infinity;
  let canSee = false;
  let canHear = false;

  for (const cand of candidates) {
    if (cand.health && cand.health.currentHp <= 0) continue;
    const dx = cand.transform.position[0] - aiEntity.transform.position[0];
    const dz = cand.transform.position[2] - aiEntity.transform.position[2];
    const dist = Math.hypot(dx, dz);
    if (dist >= bestDist) continue;

    let seen = false;
    if (dist <= brain.sightRange) {
      const nx = dist > 1e-4 ? dx / dist : forwardX;
      const nz = dist > 1e-4 ? dz / dist : forwardZ;
      const dot = forwardX * nx + forwardZ * nz;
      if (dot >= cosHalfFov || dist < 1.8) {
        seen = hasLineOfSight(
          aiEntity.transform.position,
          cand.transform.position,
          entities,
          new Set([aiEntity.id, cand.id]),
          raycastFn,
        );
      }
    }

    let heard = dist <= brain.hearingRadius;
    if (!heard && state?.lastNoiseEvent) {
      const noiseDist = Math.hypot(
        state.lastNoiseEvent.position[0] - aiEntity.transform.position[0],
        state.lastNoiseEvent.position[2] - aiEntity.transform.position[2],
      );
      if (noiseDist <= brain.hearingRadius + state.lastNoiseEvent.radius) {
        heard = true;
      }
    }

    if (seen || heard) {
      bestTarget = cand;
      bestDist = dist;
      canSee = seen;
      canHear = heard;
    }
  }

  return { perceivedTarget: bestTarget, canSee, canHear, distance: bestDist };
}

export function createDefaultAIBehaviorTree(mode: string): BehaviorTreeNodeConfig {
  return {
    id: 'bt_root',
    kind: 'Selector',
    label: `Root (${mode})`,
    children: [
      {
        id: 'bt_combat_seq',
        kind: 'Sequence',
        label: 'Engage Target',
        children: [
          { id: 'bt_can_see', kind: 'Condition', label: 'CanSeeTarget', key: 'canSeeTarget' },
          { id: 'bt_chase_act', kind: 'Action', label: 'MoveToTarget', key: 'chasingTarget' },
          { id: 'bt_in_range', kind: 'Condition', label: 'InAttackRange', key: 'inAttackRange' },
          { id: 'bt_attack_act', kind: 'Action', label: 'ExecuteAttack', key: 'didAttack' },
        ],
      },
      {
        id: 'bt_investigate_seq',
        kind: 'Sequence',
        label: 'Investigate Noise',
        children: [
          { id: 'bt_can_hear', kind: 'Condition', label: 'CanHearTarget', key: 'canHearTarget' },
          { id: 'bt_search_act', kind: 'Action', label: 'SearchArea', key: 'searching' },
        ],
      },
      { id: 'bt_patrol_act', kind: 'Action', label: 'PatrolWaypoints', key: 'patrolling' },
    ],
  };
}

export function evaluateBehaviorTreeWithTrace(
  node: BehaviorTreeNodeConfig,
  blackboard: Record<string, number | boolean | string>,
  traceOut: Record<string, BehaviorNodeStatus> = {},
): BehaviorNodeStatus {
  let result: BehaviorNodeStatus = 'Failure';

  if (node.kind === 'Condition') {
    result = Boolean(node.key ? blackboard[node.key] : true) ? 'Success' : 'Failure';
    traceOut[node.id] = result;
    return result;
  }

  if (node.kind === 'Action') {
    if (node.key) blackboard[node.key] = true;
    result = node.label === 'PatrolWaypoints' || node.label === 'MoveToTarget' ? 'Running' : 'Success';
    traceOut[node.id] = result;
    return result;
  }

  const children = node.children ?? [];
  if (node.kind === 'Inverter') {
    if (children.length === 0) {
      traceOut[node.id] = 'Failure';
      return 'Failure';
    }
    const childStatus = evaluateBehaviorTreeWithTrace(children[0], blackboard, traceOut);
    result = childStatus === 'Success' ? 'Failure' : childStatus === 'Failure' ? 'Success' : 'Running';
    traceOut[node.id] = result;
    return result;
  }

  if (node.kind === 'Repeater') {
    const count = Math.max(1, Math.min(16, node.repeatCount ?? 2));
    for (let i = 0; i < count; i++) {
      for (const child of children) {
        const st = evaluateBehaviorTreeWithTrace(child, blackboard, traceOut);
        if (st === 'Failure') {
          traceOut[node.id] = 'Failure';
          return 'Failure';
        }
      }
    }
    traceOut[node.id] = 'Success';
    return 'Success';
  }

  if (node.kind === 'Sequence') {
    for (const child of children) {
      const st = evaluateBehaviorTreeWithTrace(child, blackboard, traceOut);
      if (st !== 'Success') {
        traceOut[node.id] = st;
        return st;
      }
    }
    traceOut[node.id] = 'Success';
    return 'Success';
  }

  // Selector
  for (const child of children) {
    const st = evaluateBehaviorTreeWithTrace(child, blackboard, traceOut);
    if (st === 'Success' || st === 'Running') {
      traceOut[node.id] = st;
      return st;
    }
  }
  traceOut[node.id] = 'Failure';
  return 'Failure';
}

const AI_GOAP_ACTIONS: GoapAction[] = [
  {
    name: 'PatrolArea',
    cost: 1,
    preconditions: {},
    effects: { holdingPosition: true },
  },
  {
    name: 'InvestigateNoise',
    cost: 2,
    preconditions: { canHearTarget: true },
    effects: { targetLocated: true },
  },
  {
    name: 'AcquireSight',
    cost: 2,
    preconditions: { canSeeTarget: true },
    effects: { targetLocated: true },
  },
  {
    name: 'FlankOrCloseIn',
    cost: 3,
    preconditions: { targetLocated: true, lowHealth: false },
    effects: { inCombatPosition: true },
  },
  {
    name: 'ExecuteAttack',
    cost: 1,
    preconditions: { inCombatPosition: true, inAttackRange: true },
    effects: { targetNeutralized: true },
  },
  {
    name: 'SeekCover',
    cost: 2,
    preconditions: { lowHealth: true, hasNearbyCover: true },
    effects: { survived: true },
  },
  {
    name: 'FleeDanger',
    cost: 4,
    preconditions: { lowHealth: true },
    effects: { survived: true },
  },
];

function findNearestCoverPoint(
  aiEntity: EntityData,
  threatPos: Vec3,
  entities: EntityData[],
): Vec3 | null {
  let bestPos: Vec3 | null = null;
  let bestScore = Infinity;
  for (const obs of entities) {
    if (
      !obs.active ||
      obs.id === aiEntity.id ||
      !obs.collider?.enabled ||
      obs.collider.isTrigger
    ) {
      continue;
    }
    const dx = obs.transform.position[0] - threatPos[0];
    const dz = obs.transform.position[2] - threatPos[2];
    const len = Math.hypot(dx, dz);
    if (len < 1.2 || len > 18) continue;
    const coverOffset = Math.max(obs.transform.scale[0], obs.transform.scale[2]) * 0.5 + 1.1;
    const cx = obs.transform.position[0] + (dx / len) * coverOffset;
    const cz = obs.transform.position[2] + (dz / len) * coverOffset;
    const distFromAi = Math.hypot(cx - aiEntity.transform.position[0], cz - aiEntity.transform.position[2]);
    if (distFromAi < bestScore) {
      bestScore = distFromAi;
      bestPos = [cx, aiEntity.transform.position[1], cz];
    }
  }
  return bestPos;
}

export function stepAIBrains(
  scene: SceneDocument,
  dt: number,
  state: GameplayRuntimeState,
  raycastFn?: AIPerceptionRaycastFn,
): void {
  if (dt <= 0) return;

  for (const ent of scene.entities) {
    if (!ent.active || !ent.aiBrain || !ent.aiBrain.enabled) continue;
    const brain = ent.aiBrain;
    brain.attackTimerSec = Math.max(0, (brain.attackTimerSec ?? 0) - dt);

    const perception = evaluateAIPerception(ent, scene.entities, state, raycastFn);
    const target = perception.perceivedTarget;

    if (!brain.blackboard) brain.blackboard = {};
    const hpRatio =
      ent.health && ent.health.enabled && ent.health.maxHp > 0
        ? ent.health.currentHp / ent.health.maxHp
        : 1;
    const lowHealth = hpRatio <= 0.35 || brain.behaviorMode === 'Flee';
    const coverPos =
      target && lowHealth ? findNearestCoverPoint(ent, target.transform.position, scene.entities) : null;

    brain.blackboard.canSeeTarget = Boolean(target && perception.canSee);
    brain.blackboard.canHearTarget = Boolean(target && perception.canHear);
    brain.blackboard.inAttackRange = Boolean(target && perception.distance <= brain.attackRange);
    brain.blackboard.lowHealth = lowHealth;
    brain.blackboard.hasNearbyCover = Boolean(coverPos);
    brain.blackboard.targetDistance = Number.isFinite(perception.distance)
      ? Number(perception.distance.toFixed(2))
      : -1;
    brain.blackboard.didAttack = false;
    brain.blackboard.chasingTarget = false;
    brain.blackboard.searching = false;
    brain.blackboard.patrolling = false;

    // Solve tactical sub-goal sequence with GOAP planner
    const goapGoal: Record<string, boolean> = lowHealth && target
      ? { survived: true }
      : target && perception.canSee
      ? brain.blackboard.inAttackRange
        ? { targetNeutralized: true }
        : { inCombatPosition: true }
      : target && perception.canHear
      ? { targetLocated: true }
      : { holdingPosition: true };

    const goapPlan = planGoapActions(
      {
        canSeeTarget: Boolean(brain.blackboard.canSeeTarget),
        canHearTarget: Boolean(brain.blackboard.canHearTarget),
        inAttackRange: Boolean(brain.blackboard.inAttackRange),
        lowHealth,
        hasNearbyCover: Boolean(coverPos),
        targetLocated: false,
        inCombatPosition: false,
        holdingPosition: false,
        survived: false,
        targetNeutralized: false,
      },
      goapGoal,
      AI_GOAP_ACTIONS,
    );
    brain.blackboard.goapPlan = goapPlan.plan.join(' > ') || 'PatrolArea';
    brain.blackboard.goapGoal = Object.keys(goapGoal)[0] ?? 'holdingPosition';

    const topAction = goapPlan.plan[0] ?? 'PatrolArea';

    if (target) {
      brain.lastKnownTargetPos = [...target.transform.position] as Vec3;

      if (topAction === 'SeekCover' && coverPos) {
        brain.alertState = 'Flee';
        if (ent.navMeshAgent) {
          ent.navMeshAgent.destination = coverPos;
        }
      } else if (brain.behaviorMode === 'Flee' || topAction === 'FleeDanger') {
        brain.alertState = 'Flee';
        const dx = ent.transform.position[0] - target.transform.position[0];
        const dz = ent.transform.position[2] - target.transform.position[2];
        const len = Math.max(0.01, Math.hypot(dx, dz));
        if (ent.navMeshAgent) {
          ent.navMeshAgent.destination = [
            ent.transform.position[0] + (dx / len) * 8,
            ent.transform.position[1],
            ent.transform.position[2] + (dz / len) * 8,
          ];
        }
      } else if (brain.behaviorMode === 'ChaseAndAttack' || perception.canSee) {
        brain.alertState = 'Combat';
        if (ent.navMeshAgent) {
          ent.navMeshAgent.destination = [...target.transform.position] as Vec3;
        }
        if (perception.distance <= brain.attackRange && (brain.attackTimerSec ?? 0) <= 0) {
          brain.attackTimerSec = brain.attackCooldownSec;
          brain.blackboard.didAttack = true;
          if (target.health && target.health.enabled) {
            applyDamageToEntity(target, brain.attackDamage, state, ent.name);
          } else {
            state.popups.push({
              text: `${ent.name} STRIKE`,
              color: '#F59E0B',
              worldPos: [target.transform.position[0], target.transform.position[1] + 1.0, target.transform.position[2]],
            });
          }
          sharedEngineCore.eventBus.emit(
            'ai',
            'ai:attack',
            { attackerId: ent.id, targetId: target.id, damage: brain.attackDamage },
            ent.id,
          );
        }
      } else {
        brain.alertState = 'Suspicious';
        if (ent.navMeshAgent && brain.lastKnownTargetPos) {
          ent.navMeshAgent.destination = [...brain.lastKnownTargetPos] as Vec3;
        }
      }
    } else if (brain.behaviorMode === 'Patrol' || (brain.patrolWaypoints && brain.patrolWaypoints.length > 0)) {
      brain.alertState = 'Patrol';
      const wps = brain.patrolWaypoints ?? [];
      if (wps.length > 0 && ent.navMeshAgent) {
        const idx = (brain.activeWaypointIdx ?? 0) % wps.length;
        const wp = wps[idx];
        const distToWp = Math.hypot(
          ent.transform.position[0] - wp[0],
          ent.transform.position[2] - wp[2],
        );
        if (distToWp <= Math.max(0.8, ent.navMeshAgent.stoppingDistance)) {
          brain.activeWaypointIdx = (idx + 1) % wps.length;
        }
        ent.navMeshAgent.destination = [...wps[brain.activeWaypointIdx ?? idx]] as Vec3;
      }
    } else {
      brain.alertState = 'Idle';
    }

    brain.blackboard.alertState = brain.alertState ?? 'Idle';
    const tree = brain.behaviorTree ?? createDefaultAIBehaviorTree(brain.behaviorMode);
    if (!brain.behaviorTree) brain.behaviorTree = tree;
    const btTrace: Record<string, BehaviorNodeStatus> = {};
    evaluateBehaviorTreeWithTrace(tree, brain.blackboard, btTrace);
    brain.lastBtTrace = btTrace;
  }
}

// ============================================================================
// Atomic Save / Load Slot Manager
// ============================================================================

export interface RuntimeSaveSlot {
  version: number;
  slotIndex: number;
  label: string;
  projectName: string;
  sceneName: string;
  savedAtIso: string;
  checksum: string;
  score: number;
  scene: SceneDocument;
}

const SAVE_SLOT_PREFIX = 'orvex.saveSlot.v1';

const memorySaveFallback = new Map<string, string>();

function slotKey(projectName: string, slotIndex: number): string {
  return `${SAVE_SLOT_PREFIX}:${projectName || 'default'}:slot${slotIndex}`;
}

function hashString(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function writeStorage(key: string, value: string): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(key, value);
      return;
    } catch {
      // fall through to memory store
    }
  }
  memorySaveFallback.set(key, value);
}

function readStorage(key: string): string | null {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memorySaveFallback.get(key) ?? null;
    }
  }
  return memorySaveFallback.get(key) ?? null;
}

function deleteStorage(key: string): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
  memorySaveFallback.delete(key);
}

export function saveRuntimeSlot(
  projectName: string,
  scene: SceneDocument,
  slotIndex = 0,
  meta?: { label?: string; score?: number },
): RuntimeSaveSlot {
  const clonedScene = structuredClone(scene);
  const payloadJson = JSON.stringify(clonedScene);
  const slot: RuntimeSaveSlot = {
    version: 1,
    slotIndex,
    label: meta?.label || `Save Slot ${slotIndex + 1}`,
    projectName,
    sceneName: clonedScene.sceneName,
    savedAtIso: new Date().toISOString(),
    checksum: hashString(payloadJson),
    score: meta?.score ?? 0,
    scene: clonedScene,
  };
  writeStorage(slotKey(projectName, slotIndex), JSON.stringify(slot));
  sharedEngineCore.eventBus.emit('scene', 'save:written', { slotIndex, checksum: slot.checksum }, projectName);
  return slot;
}

export function loadRuntimeSlot(
  projectName: string,
  slotIndex = 0,
): { ok: boolean; slot: RuntimeSaveSlot | null; error?: string } {
  const raw = readStorage(slotKey(projectName, slotIndex));
  if (!raw) return { ok: false, slot: null, error: 'Save slot is empty.' };
  try {
    const parsed = JSON.parse(raw) as RuntimeSaveSlot;
    if (!parsed || !parsed.scene || !Array.isArray(parsed.scene.entities)) {
      return { ok: false, slot: null, error: 'Corrupt save slot payload.' };
    }
    const recomputed = hashString(JSON.stringify(parsed.scene));
    if (recomputed !== parsed.checksum) {
      return { ok: false, slot: null, error: 'Checksum mismatch (corrupt save data).' };
    }
    return { ok: true, slot: parsed };
  } catch {
    return { ok: false, slot: null, error: 'Failed to parse save slot JSON.' };
  }
}

export function listRuntimeSlots(projectName: string, maxSlots = 4): Array<RuntimeSaveSlot | null> {
  const out: Array<RuntimeSaveSlot | null> = [];
  for (let i = 0; i < maxSlots; i++) {
    const res = loadRuntimeSlot(projectName, i);
    out.push(res.ok ? res.slot : null);
  }
  return out;
}

export function deleteRuntimeSlot(projectName: string, slotIndex: number): void {
  deleteStorage(slotKey(projectName, slotIndex));
}
