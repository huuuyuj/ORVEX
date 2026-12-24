import type {
  BehaviorNodeStatus,
  BehaviorTreeNodeConfig,
  CombatActorComponent,
  DialogueGraphComponent,
  DialogueNodeDef,
  EntityData,
  NpcScheduleEntry,
  SmartObjectComponent,
  Vec3,
} from '../../core/types';

// ============================================================================
// 05. Visual Behavior Tree & Blackboard AI Editor Runner
// ============================================================================

export type BlackboardValue = number | boolean | string;

export interface BehaviorTreeStepResult {
  rootStatus: BehaviorNodeStatus;
  trace: Record<string, BehaviorNodeStatus>;
  blackboard: Record<string, BlackboardValue>;
  executedActions: string[];
}

export function createDefaultBehaviorTreeConfig(): BehaviorTreeNodeConfig {
  return {
    id: 'bt_root',
    kind: 'Selector',
    label: 'Root Selector',
    children: [
      {
        id: 'bt_combat_seq',
        kind: 'Sequence',
        label: 'Engage Target',
        children: [
          { id: 'bt_cond_see', kind: 'Condition', label: 'CanSeeTarget', key: 'canSeeTarget' },
          { id: 'bt_act_attack', kind: 'Action', label: 'ChaseAndAttack', key: 'attackTarget' },
        ],
      },
      {
        id: 'bt_patrol_seq',
        kind: 'Sequence',
        label: 'Patrol Route',
        children: [
          { id: 'bt_cond_alive', kind: 'Inverter', label: 'Not Alerted', children: [{ id: 'bt_chk_alert', kind: 'Condition', label: 'IsAlerted', key: 'isAlerted' }] },
          { id: 'bt_act_patrol', kind: 'Action', label: 'PatrolNextWaypoint', key: 'patrolNext' },
        ],
      },
    ],
  };
}

export function stepBehaviorTreeGraph(
  root: BehaviorTreeNodeConfig,
  blackboardInput: Record<string, BlackboardValue>,
  actionHandlers?: Record<string, (bb: Record<string, BlackboardValue>) => BehaviorNodeStatus>,
): BehaviorTreeStepResult {
  const bb: Record<string, BlackboardValue> = { ...blackboardInput };
  const trace: Record<string, BehaviorNodeStatus> = {};
  const executedActions: string[] = [];

  const evalNode = (node: BehaviorTreeNodeConfig): BehaviorNodeStatus => {
    const children = node.children ?? [];
    let status: BehaviorNodeStatus = 'Failure';

    if (node.kind === 'Selector') {
      for (const child of children) {
        const res = evalNode(child);
        if (res === 'Success' || res === 'Running') {
          status = res;
          break;
        }
      }
    } else if (node.kind === 'Sequence') {
      status = children.length > 0 ? 'Success' : 'Failure';
      for (const child of children) {
        const res = evalNode(child);
        if (res === 'Failure' || res === 'Running') {
          status = res;
          break;
        }
      }
    } else if (node.kind === 'Inverter') {
      const child = children[0];
      if (!child) {
        status = 'Failure';
      } else {
        const res = evalNode(child);
        status = res === 'Success' ? 'Failure' : res === 'Failure' ? 'Success' : 'Running';
      }
    } else if (node.kind === 'Repeater') {
      const count = Math.max(1, Math.min(16, node.repeatCount ?? 2));
      const child = children[0];
      status = 'Success';
      if (child) {
        for (let i = 0; i < count; i++) {
          const res = evalNode(child);
          if (res === 'Failure') {
            status = 'Failure';
            break;
          }
          if (res === 'Running') {
            status = 'Running';
          }
        }
      }
    } else if (node.kind === 'Condition') {
      const val = node.key ? bb[node.key] : false;
      status = Boolean(val) ? 'Success' : 'Failure';
    } else if (node.kind === 'Action') {
      const key = node.key || node.label;
      executedActions.push(key);
      if (actionHandlers?.[key]) {
        status = actionHandlers[key](bb);
      } else {
        bb[`lastAction`] = key;
        status = 'Success';
      }
    }

    trace[node.id] = status;
    return status;
  };

  const rootStatus = evalNode(root);
  return { rootStatus, trace, blackboard: bb, executedActions };
}

// ============================================================================
// 06. Branching Dialogue Graph & Localized Voice/Subtitle Sequencer
// ============================================================================

export interface DialogueSessionState {
  active: boolean;
  currentNodeId: string | null;
  revealedChars: number;
  fullText: string;
  speaker: string;
  cameraTargetEntityId: string | null;
  availableChoices: DialogueNodeDef['choices'];
}

export function startDialogueSession(
  graph: DialogueGraphComponent,
  completedQuestIds: Set<string> = new Set(),
  ownedItemIds: Set<string> = new Set(),
  translations?: Record<string, string>,
): DialogueSessionState {
  const node = graph.nodes.find((n) => n.id === graph.startNodeId) ?? graph.nodes[0];
  if (!node) {
    return {
      active: false,
      currentNodeId: null,
      revealedChars: 0,
      fullText: '',
      speaker: '',
      cameraTargetEntityId: null,
      availableChoices: [],
    };
  }
  const fullText = node.localizationKey && translations?.[node.localizationKey] ? translations[node.localizationKey] : node.text;
  const availableChoices = node.choices.filter(
    (c) =>
      (!c.requiredQuestId || completedQuestIds.has(c.requiredQuestId)) &&
      (!c.requiredItemId || ownedItemIds.has(c.requiredItemId)),
  );
  return {
    active: true,
    currentNodeId: node.id,
    revealedChars: 0,
    fullText,
    speaker: node.speaker,
    cameraTargetEntityId: node.cameraTargetEntityId ?? null,
    availableChoices,
  };
}

export function stepDialogueSubtitle(state: DialogueSessionState, dt: number, charsPerSec = 36): DialogueSessionState {
  if (!state.active) return state;
  const nextChars = Math.min(state.fullText.length, state.revealedChars + dt * charsPerSec);
  return { ...state, revealedChars: nextChars };
}

export function selectDialogueChoice(
  graph: DialogueGraphComponent,
  state: DialogueSessionState,
  choiceId: string,
  completedQuestIds: Set<string> = new Set(),
  ownedItemIds: Set<string> = new Set(),
  translations?: Record<string, string>,
): DialogueSessionState {
  if (!state.active) return state;
  const choice = state.availableChoices.find((c) => c.id === choiceId);
  if (!choice || !choice.nextNodeId) {
    return { ...state, active: false, currentNodeId: null, availableChoices: [] };
  }
  const nextNode = graph.nodes.find((n) => n.id === choice.nextNodeId);
  if (!nextNode) {
    return { ...state, active: false, currentNodeId: null, availableChoices: [] };
  }
  const fullText =
    nextNode.localizationKey && translations?.[nextNode.localizationKey] ? translations[nextNode.localizationKey] : nextNode.text;
  return {
    active: true,
    currentNodeId: nextNode.id,
    revealedChars: 0,
    fullText,
    speaker: nextNode.speaker,
    cameraTargetEntityId: nextNode.cameraTargetEntityId ?? null,
    availableChoices: nextNode.choices.filter(
      (c) =>
        (!c.requiredQuestId || completedQuestIds.has(c.requiredQuestId)) &&
        (!c.requiredItemId || ownedItemIds.has(c.requiredItemId)),
    ),
  };
}

// ============================================================================
// 07. Combat Combo State, Input Buffer & Hit-Stop System
// ============================================================================

export type CombatPhase = 'Idle' | 'Startup' | 'Active' | 'Recovery';

export interface CombatRuntimeState {
  comboIndex: number;
  phase: CombatPhase;
  elapsedInStepMs: number;
  bufferedAttackAgeMs: number | null;
  hitStopRemainingMs: number;
  cameraTrauma: number;
  didHitThisSwing: boolean;
}

export function createCombatRuntimeState(): CombatRuntimeState {
  return {
    comboIndex: -1,
    phase: 'Idle',
    elapsedInStepMs: 0,
    bufferedAttackAgeMs: null,
    hitStopRemainingMs: 0,
    cameraTrauma: 0,
    didHitThisSwing: false,
  };
}

export function stepCombatComboState(
  actor: CombatActorComponent,
  state: CombatRuntimeState,
  dtSec: number,
  attackPressed: boolean,
  hitConfirmed: boolean,
): {
  nextState: CombatRuntimeState;
  activeDamage: number;
  shakeOffset: Vec3;
  timeDilation: number;
} {
  const dtMs = Math.max(0, dtSec * 1000);
  let next: CombatRuntimeState = { ...state };
  next.cameraTrauma = Math.max(0, next.cameraTrauma - dtSec * 1.85);

  if (attackPressed) {
    next.bufferedAttackAgeMs = 0;
  } else if (next.bufferedAttackAgeMs !== null) {
    next.bufferedAttackAgeMs += dtMs;
    if (next.bufferedAttackAgeMs > actor.inputBufferWindowMs) {
      next.bufferedAttackAgeMs = null;
    }
  }

  // Hit-stop freezes combo timer briefly for weighty impact feel
  if (next.hitStopRemainingMs > 0) {
    next.hitStopRemainingMs = Math.max(0, next.hitStopRemainingMs - dtMs);
    const shakeAmp = next.cameraTrauma * next.cameraTrauma * 0.25;
    return {
      nextState: next,
      activeDamage: 0,
      shakeOffset: [
        Number((Math.sin(next.hitStopRemainingMs * 0.45) * shakeAmp).toFixed(4)),
        Number((Math.cos(next.hitStopRemainingMs * 0.62) * shakeAmp).toFixed(4)),
        0,
      ],
      timeDilation: 0.08,
    };
  }

  if (next.phase === 'Idle') {
    if (next.bufferedAttackAgeMs !== null && actor.comboChain.length > 0) {
      next.comboIndex = 0;
      next.phase = 'Startup';
      next.elapsedInStepMs = 0;
      next.bufferedAttackAgeMs = null;
      next.didHitThisSwing = false;
    }
  } else {
    const step = actor.comboChain[next.comboIndex];
    if (!step) {
      next.phase = 'Idle';
      next.comboIndex = -1;
    } else {
      next.elapsedInStepMs += dtMs;
      const activeEnd = step.startupMs + step.activeMs;
      const totalEnd = activeEnd + step.recoveryMs;

      if (next.elapsedInStepMs < step.startupMs) {
        next.phase = 'Startup';
      } else if (next.elapsedInStepMs < activeEnd) {
        next.phase = 'Active';
      } else if (next.elapsedInStepMs < totalEnd) {
        next.phase = 'Recovery';
      }

      if (
        next.phase === 'Active' &&
        hitConfirmed &&
        !next.didHitThisSwing
      ) {
        next.didHitThisSwing = true;
        next.hitStopRemainingMs = step.hitStopMs;
        next.cameraTrauma = Math.min(1, next.cameraTrauma + step.cameraTrauma);
      }

      // Cancel window lets buffered input chain directly to next combo step
      if (
        next.bufferedAttackAgeMs !== null &&
        next.elapsedInStepMs >= step.cancelWindowStartMs &&
        next.comboIndex + 1 < actor.comboChain.length
      ) {
        next.comboIndex += 1;
        next.phase = 'Startup';
        next.elapsedInStepMs = 0;
        next.bufferedAttackAgeMs = null;
        next.didHitThisSwing = false;
      } else if (next.elapsedInStepMs >= totalEnd) {
        next.phase = 'Idle';
        next.comboIndex = -1;
        next.elapsedInStepMs = 0;
      }
    }
  }

  const currentStep = next.comboIndex >= 0 ? actor.comboChain[next.comboIndex] : null;
  const activeDamage = next.phase === 'Active' && currentStep ? currentStep.damage : 0;
  const shakeAmp = next.cameraTrauma * next.cameraTrauma * 0.25;
  return {
    nextState: next,
    activeDamage,
    shakeOffset: [
      Number((Math.sin(next.elapsedInStepMs * 0.19) * shakeAmp).toFixed(4)),
      Number((Math.cos(next.elapsedInStepMs * 0.27) * shakeAmp).toFixed(4)),
      0,
    ],
    timeDilation: 1.0,
  };
}

// ============================================================================
// 08. Dynamic Day-Night NPC Schedule & World Ecosystem
// ============================================================================

export function evaluateNpcDailySchedule(
  schedule: NpcScheduleEntry[],
  timeOfDayHours: number,
  season: 'Spring' | 'Summer' | 'Autumn' | 'Winter' = 'Spring',
): {
  activeEntry: NpcScheduleEntry | null;
  activity: NpcScheduleEntry['activity'];
  doorOpen: boolean;
  foliageSeasonTint: Vec3;
} {
  const hour = ((timeOfDayHours % 24) + 24) % 24;
  let activeEntry: NpcScheduleEntry | null = null;
  for (const entry of schedule) {
    if (entry.startHour <= entry.endHour) {
      if (hour >= entry.startHour && hour < entry.endHour) {
        activeEntry = entry;
        break;
      }
    } else if (hour >= entry.startHour || hour < entry.endHour) {
      activeEntry = entry;
      break;
    }
  }

  const foliageSeasonTint: Vec3 =
    season === 'Spring'
      ? [0.46, 0.78, 0.36]
      : season === 'Summer'
      ? [0.28, 0.64, 0.25]
      : season === 'Autumn'
      ? [0.85, 0.46, 0.16]
      : [0.78, 0.84, 0.9];

  const activity = activeEntry?.activity ?? (hour >= 22 || hour < 6 ? 'Rest' : 'Patrol');
  return {
    activeEntry,
    activity,
    doorOpen: activity === 'ShopOpen' || activity === 'Work',
    foliageSeasonTint,
  };
}

// ============================================================================
// 23. Utility AI & Smart Object Interaction Slots
// ============================================================================

export function evaluateUtilityAiAndReserveSlot(
  npcId: string,
  npcPos: Vec3,
  needs: Record<string, number>, // e.g. { fatigue: 0.8, smithing: 0.4, injury: 0.2 }
  smartObjects: Array<{ entityId: string; pos: Vec3; smartObject: SmartObjectComponent }>,
): {
  chosenEntityId: string | null;
  chosenType: SmartObjectComponent['interactionType'] | null;
  utilityScore: number;
  updatedObjects: Array<{ entityId: string; smartObject: SmartObjectComponent }>;
} {
  let bestId: string | null = null;
  let bestType: SmartObjectComponent['interactionType'] | null = null;
  let bestScore = -1;

  for (const obj of smartObjects) {
    const so = obj.smartObject;
    if (!so.enabled) continue;
    const alreadyOwned = so.occupiedByEntityIds.includes(npcId);
    if (!alreadyOwned && so.occupiedByEntityIds.length >= so.maxSlots) continue;

    const needKey =
      so.interactionType === 'HealStation'
        ? 'injury'
        : so.interactionType === 'Forge'
        ? 'smithing'
        : 'fatigue';
    const urgency = Math.max(0.05, Math.min(1, needs[needKey] ?? 0.5));
    const dist = Math.hypot(obj.pos[0] - npcPos[0], obj.pos[1] - npcPos[1], obj.pos[2] - npcPos[2]);
    const distPenalty = 1 / (1 + dist * 0.08);
    const score = urgency * so.utilityGain * distPenalty;
    if (score > bestScore) {
      bestScore = score;
      bestId = obj.entityId;
      bestType = so.interactionType;
    }
  }

  const updatedObjects = smartObjects.map((obj) => {
    const withoutNpc = obj.smartObject.occupiedByEntityIds.filter((id) => id !== npcId);
    if (obj.entityId === bestId) {
      return {
        entityId: obj.entityId,
        smartObject: {
          ...obj.smartObject,
          occupiedByEntityIds: [...withoutNpc, npcId],
        },
      };
    }
    return {
      entityId: obj.entityId,
      smartObject: { ...obj.smartObject, occupiedByEntityIds: withoutNpc },
    };
  });

  return {
    chosenEntityId: bestId,
    chosenType: bestType,
    utilityScore: Number(Math.max(0, bestScore).toFixed(3)),
    updatedObjects,
  };
}

// ============================================================================
// 24. Faction Reputation Matrix, Aggro Table & Status Effect Stacker
// ============================================================================

export type FactionRelation = 'Friendly' | 'Neutral' | 'Hostile';

export class FactionAggroStatusSystem {
  private aggroTables = new Map<string, Map<string, number>>();

  resolveRelation(
    matrix: Record<string, Record<string, FactionRelation>>,
    factionA: string,
    factionB: string,
  ): FactionRelation {
    if (factionA === factionB) return 'Friendly';
    return matrix[factionA]?.[factionB] ?? matrix[factionB]?.[factionA] ?? 'Neutral';
  }

  addThreat(npcId: string, sourceEntityId: string, threatAmount: number): { topTargetId: string | null; topThreat: number } {
    let table = this.aggroTables.get(npcId);
    if (!table) {
      table = new Map<string, number>();
      this.aggroTables.set(npcId, table);
    }
    const next = Math.max(0, (table.get(sourceEntityId) ?? 0) + threatAmount);
    table.set(sourceEntityId, next);

    let topTargetId: string | null = null;
    let topThreat = -1;
    for (const [eid, val] of table.entries()) {
      if (val > topThreat) {
        topThreat = val;
        topTargetId = eid;
      }
    }
    return { topTargetId, topThreat };
  }
}

export type StatusEffectId = 'Burn' | 'Freeze' | 'Stun' | 'Poison';

export function applyAndStepStatusEffects(
  current: NonNullable<CombatActorComponent['activeStatuses']>,
  incoming: { id: StatusEffectId; durationSec: number; dps: number } | null,
  dtSec: number,
  resistances: Partial<Record<StatusEffectId, number>> = {},
): {
  nextStatuses: NonNullable<CombatActorComponent['activeStatuses']>;
  totalDotDamage: number;
  isStunned: boolean;
  moveSpeedMultiplier: number;
} {
  let list = current.map((s) => ({ ...s }));
  if (incoming) {
    const res = Math.max(0, Math.min(1, resistances[incoming.id] ?? 0));
    if (res < 0.95) {
      const existing = list.find((s) => s.id === incoming.id);
      const effDuration = incoming.durationSec * (1 - res);
      if (existing) {
        existing.stacks = Math.min(5, existing.stacks + 1);
        existing.remainingSec = Math.max(existing.remainingSec, effDuration);
      } else {
        list.push({
          id: incoming.id,
          stacks: 1,
          remainingSec: effDuration,
          dps: incoming.dps * (1 - res),
        });
      }
    }
  }

  let totalDotDamage = 0;
  let isStunned = false;
  let moveSpeedMultiplier = 1.0;

  const nextStatuses: NonNullable<CombatActorComponent['activeStatuses']> = [];
  for (const s of list) {
    const tickSec = Math.min(dtSec, s.remainingSec);
    if (tickSec > 0) {
      totalDotDamage += s.dps * s.stacks * tickSec;
      if (s.id === 'Stun') isStunned = true;
      if (s.id === 'Freeze') moveSpeedMultiplier = Math.min(moveSpeedMultiplier, Math.max(0.25, 1 - s.stacks * 0.15));
    }
    const rem = s.remainingSec - dtSec;
    if (rem > 0.01) {
      nextStatuses.push({ ...s, remainingSec: Number(rem.toFixed(3)) });
    }
  }

  return {
    nextStatuses,
    totalDotDamage: Number(totalDotDamage.toFixed(2)),
    isStunned,
    moveSpeedMultiplier: Number(moveSpeedMultiplier.toFixed(3)),
  };
}
