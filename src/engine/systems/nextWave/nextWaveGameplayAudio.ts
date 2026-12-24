import { findNavPath } from '../../world/navMesh';
import type { NavMeshBakeData, NavMeshOffMeshLink, Vec3 } from '../../core/types';

// ============================================================================
// 31. Hierarchical State Machine (HSM) & Parallel Statechart Editor
// ============================================================================

export interface HsmTransitionDef {
  id: string;
  from: string;
  to: string;
  event: string;
  guardKey?: string;
}

export interface HsmStateNodeDef {
  id: string;
  label: string;
  parentId: string | null;
  initialChildId?: string;
  parallel?: boolean;
  childRegionIds?: string[];
}

export interface HsmRuntimeState {
  activeStateIds: string[];
  historyMap: Record<string, string>;
  transitionLog: string[];
}

export function createDefaultHsmStates(): {
  nodes: HsmStateNodeDef[];
  transitions: HsmTransitionDef[];
} {
  return {
    nodes: [
      { id: 'Root', label: 'Root', parentId: null, initialChildId: 'Locomotion' },
      { id: 'Locomotion', label: 'Locomotion', parentId: 'Root', initialChildId: 'Idle' },
      { id: 'Idle', label: 'Idle', parentId: 'Locomotion' },
      { id: 'Sprint', label: 'Sprint', parentId: 'Locomotion' },
      { id: 'Combat', label: 'Combat', parentId: 'Root', parallel: true, childRegionIds: ['WeaponState', 'AimState'] },
      { id: 'WeaponState', label: 'Weapon Ready', parentId: 'Combat' },
      { id: 'AimState', label: 'Aiming', parentId: 'Combat' },
      { id: 'Staggered', label: 'Staggered', parentId: 'Root' },
    ],
    transitions: [
      { id: 't1', from: 'Idle', to: 'Sprint', event: 'MoveFast', guardKey: 'hasStamina' },
      { id: 't2', from: 'Sprint', to: 'Idle', event: 'Stop' },
      { id: 't3', from: 'Locomotion', to: 'Combat', event: 'DrawWeapon' },
      { id: 't4', from: 'Combat', to: 'Locomotion', event: 'Sheathe' },
      { id: 't5', from: 'Combat', to: 'Staggered', event: 'HeavyHit' },
      { id: 't6', from: 'Staggered', to: 'Locomotion', event: 'Recover' },
    ],
  };
}

export function stepHsmStatechart(
  nodes: HsmStateNodeDef[],
  transitions: HsmTransitionDef[],
  current: HsmRuntimeState,
  event: string,
  guards: Record<string, boolean> = {},
): HsmRuntimeState {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const activeSet = new Set(current.activeStateIds);
  const historyMap = { ...current.historyMap };
  const transitionLog = [...current.transitionLog];

  const expandAncestors = (parentId: string | null, into: Set<string>) => {
    let curId = parentId;
    while (curId && !into.has(curId)) {
      into.add(curId);
      curId = nodeMap.get(curId)?.parentId ?? null;
    }
  };

  const expandDescendants = (stateId: string, into: Set<string>) => {
    if (into.has(stateId)) return;
    const node = nodeMap.get(stateId);
    if (!node) return;
    into.add(node.id);
    if (node.parallel && node.childRegionIds) {
      for (const r of node.childRegionIds) {
        expandDescendants(r, into);
      }
    } else if (node.initialChildId) {
      const targetChild = historyMap[node.id] ?? node.initialChildId;
      expandDescendants(targetChild, into);
    }
  };

  for (const t of transitions) {
    if (t.event !== event) continue;
    if (!activeSet.has(t.from)) continue;
    if (t.guardKey && !guards[t.guardKey]) continue;

    // Record history for parent of 'from'
    const fromNode = nodeMap.get(t.from);
    if (fromNode?.parentId) {
      historyMap[fromNode.parentId] = fromNode.id;
    }

    const nextActive = new Set<string>();
    const targetNode = nodeMap.get(t.to);
    expandDescendants(t.to, nextActive);
    if (targetNode) {
      expandAncestors(targetNode.parentId, nextActive);
    }
    transitionLog.push(`${t.from} --(${event})--> ${t.to}`);
    return {
      activeStateIds: [...nextActive],
      historyMap,
      transitionLog: transitionLog.slice(-16),
    };
  }

  return current;
}

// ============================================================================
// 32. AI Squad Tactics Coordinator & Cover-Point Reservation System
// ============================================================================

export type SquadTacticRole = 'Suppress' | 'FlankLeft' | 'FlankRight' | 'Overwatch';

export interface SquadCoverCandidate {
  id: string;
  position: Vec3;
  coverNormal: Vec3;
  heightMeters: number;
  occupiedById?: string | null;
}

export function evaluateSquadCoverAndFlanking(
  squadIds: string[],
  threatPos: Vec3,
  coverPoints: SquadCoverCandidate[],
  squadCenter: Vec3,
): Array<{
  agentId: string;
  role: SquadTacticRole;
  assignedCoverId: string | null;
  targetPosition: Vec3;
  score: number;
}> {
  const usedCovers = new Set<string>();
  const dxThreat = threatPos[0] - squadCenter[0];
  const dzThreat = threatPos[2] - squadCenter[2];
  const distThreat = Math.hypot(dxThreat, dzThreat) || 1;
  const fwdX = dxThreat / distThreat;
  const fwdZ = dzThreat / distThreat;
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const roles: SquadTacticRole[] = ['Suppress', 'FlankLeft', 'FlankRight', 'Overwatch'];

  return squadIds.map((agentId, idx) => {
    const role = roles[idx % roles.length];
    let bestCover: SquadCoverCandidate | null = null;
    let bestScore = -Infinity;

    for (const c of coverPoints) {
      if (usedCovers.has(c.id)) continue;
      if (c.occupiedById && c.occupiedById !== agentId) continue;

      const toThreatX = threatPos[0] - c.position[0];
      const toThreatZ = threatPos[2] - c.position[2];
      const d = Math.hypot(toThreatX, toThreatZ) || 1;
      const dotShield = (c.coverNormal[0] * toThreatX + c.coverNormal[2] * toThreatZ) / d;
      const sideDot =
        ((c.position[0] - threatPos[0]) * rightX + (c.position[2] - threatPos[2]) * rightZ) /
        Math.max(1, d);

      let roleBonus = 0;
      if (role === 'FlankLeft' && sideDot < -0.25) roleBonus += 2.5;
      if (role === 'FlankRight' && sideDot > 0.25) roleBonus += 2.5;
      if (role === 'Overwatch' && d > 12) roleBonus += 2.0;
      if (role === 'Suppress' && d >= 6 && d <= 14) roleBonus += 2.0;

      const score = dotShield * 3.0 + Math.min(2, c.heightMeters) + roleBonus;
      if (score > bestScore) {
        bestScore = score;
        bestCover = c;
      }
    }

    if (bestCover) {
      usedCovers.add(bestCover.id);
      return {
        agentId,
        role,
        assignedCoverId: bestCover.id,
        targetPosition: [...bestCover.position] as Vec3,
        score: Number(bestScore.toFixed(2)),
      };
    }

    const flankSign = role === 'FlankLeft' ? -1 : role === 'FlankRight' ? 1 : 0;
    return {
      agentId,
      role,
      assignedCoverId: null,
      targetPosition: [
        Number((threatPos[0] - fwdX * 8 + rightX * flankSign * 7).toFixed(2)),
        threatPos[1],
        Number((threatPos[2] - fwdZ * 8 + rightZ * flankSign * 7).toFixed(2)),
      ],
      score: 0.5,
    };
  });
}

// ============================================================================
// 33. Dynamic NavMesh Runtime Carving & Off-Mesh Links (Jump, Climb, Vault)
// ============================================================================

export function carveNavMeshDynamicObstacles(
  baseNav: NavMeshBakeData,
  obstacles: Array<{ position: Vec3; radius: number }>,
): NavMeshBakeData {
  const walkable = baseNav.walkable.slice();
  for (let gz = 0; gz < baseNav.gridDepth; gz++) {
    const wz = baseNav.originZ + (gz + 0.5) * baseNav.cellSize;
    for (let gx = 0; gx < baseNav.gridWidth; gx++) {
      const idx = gz * baseNav.gridWidth + gx;
      if (walkable[idx] === 0) continue;
      const wx = baseNav.originX + (gx + 0.5) * baseNav.cellSize;
      for (const obs of obstacles) {
        const d = Math.hypot(wx - obs.position[0], wz - obs.position[2]);
        if (d <= obs.radius) {
          walkable[idx] = 0;
          break;
        }
      }
    }
  }
  const walkableCount = walkable.reduce((sum, v) => sum + (v ? 1 : 0), 0);
  return {
    ...baseNav,
    walkable,
    walkableCount,
  };
}

export function findNavPathWithOffMeshLinks(
  navMesh: NavMeshBakeData,
  start: Vec3,
  goal: Vec3,
): { points: Vec3[]; usedOffMeshLinkIds: string[] } {
  const direct = findNavPath(navMesh, start, goal);
  const links: NavMeshOffMeshLink[] = navMesh.offMeshLinks ?? [];
  if (direct.length >= 2) {
    return { points: direct, usedOffMeshLinkIds: [] };
  }

  for (const link of links) {
    const leg1 = findNavPath(navMesh, start, link.start);
    const leg2 = findNavPath(navMesh, link.end, goal);
    if (leg1.length > 0 && leg2.length > 0) {
      return {
        points: [...leg1, link.start, link.end, ...leg2],
        usedOffMeshLinkIds: [link.id],
      };
    }
    if (link.bidirectional) {
      const rev1 = findNavPath(navMesh, start, link.end);
      const rev2 = findNavPath(navMesh, link.start, goal);
      if (rev1.length > 0 && rev2.length > 0) {
        return {
          points: [...rev1, link.end, link.start, ...rev2],
          usedOffMeshLinkIds: [link.id],
        };
      }
    }
  }

  return { points: direct, usedOffMeshLinkIds: [] };
}

// ============================================================================
// 34. Ability / Skill Framework (Cooldowns, Costs, Cast Bars & Gameplay Tags)
// ============================================================================

export interface AbilitySpec {
  id: string;
  name: string;
  manaCost: number;
  staminaCost: number;
  cooldownSec: number;
  castTimeSec: number;
  blockedByTags: string[];
  grantedTagsDuringCast: string[];
}

export interface AttributeModifier {
  id: string;
  attribute: string;
  mode: 'Add' | 'Multiply';
  value: number;
  remainingSec: number;
}

export class AbilitySystemRuntime {
  mana = 100;
  stamina = 100;
  activeTags = new Set<string>();
  cooldowns = new Map<string, number>();
  modifiers: AttributeModifier[] = [];
  casting: { abilityId: string; remainingSec: number; totalSec: number } | null = null;

  canActivate(spec: AbilitySpec): { ok: boolean; reason?: string } {
    if (this.casting) return { ok: false, reason: 'Already casting' };
    if ((this.cooldowns.get(spec.id) ?? 0) > 0) return { ok: false, reason: 'On cooldown' };
    if (this.mana < spec.manaCost) return { ok: false, reason: 'Insufficient mana' };
    if (this.stamina < spec.staminaCost) return { ok: false, reason: 'Insufficient stamina' };
    for (const tag of spec.blockedByTags) {
      if (this.activeTags.has(tag)) return { ok: false, reason: `Blocked by tag: ${tag}` };
    }
    return { ok: true };
  }

  activate(spec: AbilitySpec): { started: boolean; reason?: string } {
    const check = this.canActivate(spec);
    if (!check.ok) return { started: false, reason: check.reason };
    this.mana -= spec.manaCost;
    this.stamina -= spec.staminaCost;
    this.cooldowns.set(spec.id, spec.cooldownSec);
    if (spec.castTimeSec > 0) {
      for (const t of spec.grantedTagsDuringCast) this.activeTags.add(t);
      this.casting = { abilityId: spec.id, remainingSec: spec.castTimeSec, totalSec: spec.castTimeSec };
    }
    return { started: true };
  }

  getAttributeValue(base: number, attribute: string): number {
    let additive = 0;
    let mult = 1;
    for (const mod of this.modifiers) {
      if (mod.attribute !== attribute) continue;
      if (mod.mode === 'Add') additive += mod.value;
      else mult *= 1 + mod.value;
    }
    return Number(((base + additive) * mult).toFixed(3));
  }

  step(dt: number): { completedAbilityId: string | null } {
    for (const [id, cd] of this.cooldowns.entries()) {
      const next = Math.max(0, cd - dt);
      if (next <= 0) this.cooldowns.delete(id);
      else this.cooldowns.set(id, next);
    }
    this.modifiers = this.modifiers
      .map((m) => ({ ...m, remainingSec: m.remainingSec - dt }))
      .filter((m) => m.remainingSec > 0);

    let completedAbilityId: string | null = null;
    if (this.casting) {
      this.casting.remainingSec -= dt;
      if (this.casting.remainingSec <= 0) {
        completedAbilityId = this.casting.abilityId;
        this.casting = null;
      }
    }
    return { completedAbilityId };
  }
}

// ============================================================================
// 35. Procedural Dungeon / Interior Room-Graph Decorator & Nav-Safe Clutter
// ============================================================================

export interface InteriorPropPlacement {
  id: string;
  propKind: 'Desk' | 'Crate' | 'WallTorch' | 'Bookshelf' | 'Table';
  position: Vec3;
  rotationYDeg: number;
}

export function decorateProceduralInteriorRooms(
  rooms: Array<{ id: string; center: Vec3; width: number; depth: number }>,
  seed = 101,
): InteriorPropPlacement[] {
  let rng = seed >>> 0;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967295;
  };

  const placements: InteriorPropPlacement[] = [];
  for (const room of rooms) {
    // Keep center 40% clear for NavMesh navigation; place props along walls/corners
    const halfW = Math.max(1.5, room.width * 0.5 - 0.8);
    const halfD = Math.max(1.5, room.depth * 0.5 - 0.8);
    const slots: Array<{ kind: InteriorPropPlacement['propKind']; ox: number; oz: number; rot: number }> = [
      { kind: 'Desk', ox: -halfW, oz: -halfD * 0.5, rot: 90 },
      { kind: 'Bookshelf', ox: halfW, oz: -halfD * 0.5, rot: -90 },
      { kind: 'Crate', ox: -halfW, oz: halfD, rot: Math.round(rand() * 35) },
      { kind: 'WallTorch', ox: 0, oz: -halfD, rot: 0 },
    ];
    slots.forEach((s, idx) => {
      if (rand() < 0.85) {
        placements.push({
          id: `${room.id}_prop_${idx}`,
          propKind: s.kind,
          position: [
            Number((room.center[0] + s.ox).toFixed(2)),
            room.center[1],
            Number((room.center[2] + s.oz).toFixed(2)),
          ],
          rotationYDeg: s.rot,
        });
      }
    });
  }
  return placements;
}

// ============================================================================
// 36. Economy, Crafting Recipe DAG & Dynamic Supply-Demand Merchant Engine
// ============================================================================

export interface CraftingRecipeNode {
  id: string;
  outputItemId: string;
  outputName: string;
  outputQty: number;
  ingredients: Array<{ itemId: string; qty: number }>;
  craftGoldCost: number;
}

export function craftItemFromInventory(
  recipe: CraftingRecipeNode,
  bag: Record<string, number>,
  gold: number,
): { ok: boolean; nextBag: Record<string, number>; nextGold: number; reason?: string } {
  if (gold < recipe.craftGoldCost) {
    return { ok: false, nextBag: bag, nextGold: gold, reason: 'Not enough currency' };
  }
  for (const ing of recipe.ingredients) {
    if ((bag[ing.itemId] ?? 0) < ing.qty) {
      return { ok: false, nextBag: bag, nextGold: gold, reason: `Missing ${ing.itemId}` };
    }
  }
  const nextBag = { ...bag };
  for (const ing of recipe.ingredients) {
    nextBag[ing.itemId] = (nextBag[ing.itemId] ?? 0) - ing.qty;
  }
  nextBag[recipe.outputItemId] = (nextBag[recipe.outputItemId] ?? 0) + recipe.outputQty;
  return {
    ok: true,
    nextBag,
    nextGold: gold - recipe.craftGoldCost,
  };
}

export function computeDynamicMerchantPrice(
  basePrice: number,
  stockSupply: number,
  recentDemand: number,
): number {
  const ratio = Math.max(0.45, Math.min(2.6, (1 + recentDemand * 0.08) / (1 + stockSupply * 0.05)));
  return Math.max(1, Math.round(basePrice * ratio));
}

// ============================================================================
// 37. Convolutional Reverb Impulse Response (IR) & Dynamic Acoustic Portal
// ============================================================================

export function generateProceduralRoomImpulseResponse(
  rt60Sec = 1.2,
  sampleRate = 44100,
  seed = 77,
): Float32Array {
  const length = Math.max(64, Math.min(sampleRate * 4, Math.round(rt60Sec * sampleRate)));
  const ir = new Float32Array(length);
  let rng = seed >>> 0;
  const decayRate = -6.907755 / Math.max(0.05, rt60Sec); // ln(0.001)

  for (let i = 0; i < length; i++) {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    const white = (rng / 4294967295) * 2 - 1;
    const t = i / sampleRate;
    ir[i] = white * Math.exp(decayRate * t);
  }
  if (length > 0) ir[0] = 1.0;
  return ir;
}

export function evaluateAcousticPortalTransmission(
  sourcePos: Vec3,
  listenerPos: Vec3,
  portalPos: Vec3,
  portalOpenRatio: number, // 0 = sealed door, 1 = wide open
): { transmissionGain: number; lowPassHz: number; diffractionPathMeters: number } {
  const open = Math.max(0, Math.min(1, portalOpenRatio));
  const d1 = Math.hypot(portalPos[0] - sourcePos[0], portalPos[1] - sourcePos[1], portalPos[2] - sourcePos[2]);
  const d2 = Math.hypot(listenerPos[0] - portalPos[0], listenerPos[1] - portalPos[1], listenerPos[2] - portalPos[2]);
  const diffractionPathMeters = Number((d1 + d2).toFixed(2));
  const transmissionGain = Number((0.12 + 0.88 * open).toFixed(3));
  const lowPassHz = Math.round(450 + open * 19550);
  return { transmissionGain, lowPassHz, diffractionPathMeters };
}

// ============================================================================
// 38. Granular & Concatenative Engine/Footstep/Weapon Sound Synthesizer
// ============================================================================

export type FootstepSurfaceKind = 'Stone' | 'Wood' | 'Grass' | 'Metal' | 'Water';

export function computeGranularEngineSynthParams(rpm: number, throttle: number): {
  baseFreqHz: number;
  harmonic2Hz: number;
  gritGain: number;
  filterCutoffHz: number;
} {
  const clampedRpm = Math.max(700, Math.min(9000, rpm));
  const baseFreqHz = Number(((clampedRpm / 60) * 2).toFixed(1));
  return {
    baseFreqHz,
    harmonic2Hz: Number((baseFreqHz * 1.5).toFixed(1)),
    gritGain: Number((0.12 + Math.max(0, Math.min(1, throttle)) * 0.45).toFixed(3)),
    filterCutoffHz: Math.round(280 + (clampedRpm / 9000) * 3200 + throttle * 800),
  };
}

export function triggerProceduralSurfaceFootstep(
  ctx: AudioContext | null,
  surface: FootstepSurfaceKind,
  volume = 0.25,
): { frequencyHz: number; decayMs: number } {
  const specs: Record<FootstepSurfaceKind, { freq: number; decayMs: number; q: number }> = {
    Stone: { freq: 620, decayMs: 65, q: 2.8 },
    Wood: { freq: 240, decayMs: 95, q: 4.0 },
    Grass: { freq: 1150, decayMs: 110, q: 0.9 },
    Metal: { freq: 920, decayMs: 145, q: 8.5 },
    Water: { freq: 480, decayMs: 180, q: 1.2 },
  };
  const spec = specs[surface];
  if (ctx && ctx.state === 'running') {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = surface === 'Metal' ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(spec.freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, spec.freq * 0.45), now + spec.decayMs / 1000);
    filter.type = 'bandpass';
    filter.frequency.value = spec.freq;
    filter.Q.value = spec.q;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + spec.decayMs / 1000);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + spec.decayMs / 1000 + 0.02);
  }
  return { frequencyHz: spec.freq, decayMs: spec.decayMs };
}

// ============================================================================
// 39. Accessibility Colorblind Filters, Dynamic Subtitles & ARIA Cue Hooks
// ============================================================================

export type ColorblindFilterMode = 'None' | 'Protanopia' | 'Deuteranopia' | 'Tritanopia';

export function applyColorblindMatrix(rgb: Vec3, mode: ColorblindFilterMode): Vec3 {
  if (mode === 'None') return rgb;
  const [r, g, b] = rgb;
  if (mode === 'Protanopia') {
    return [
      Number((0.567 * r + 0.433 * g).toFixed(4)),
      Number((0.558 * r + 0.442 * g).toFixed(4)),
      Number((0.242 * g + 0.758 * b).toFixed(4)),
    ];
  }
  if (mode === 'Deuteranopia') {
    return [
      Number((0.625 * r + 0.375 * g).toFixed(4)),
      Number((0.7 * r + 0.3 * g).toFixed(4)),
      Number((0.3 * g + 0.7 * b).toFixed(4)),
    ];
  }
  // Tritanopia
  return [
    Number((0.95 * r + 0.05 * g).toFixed(4)),
    Number((0.433 * g + 0.567 * b).toFixed(4)),
    Number((0.475 * g + 0.525 * b).toFixed(4)),
  ];
}

export function formatDirectionalSubtitleCue(
  speaker: string,
  text: string,
  panNorm: number, // -1 left .. +1 right
): string {
  if (panNorm <= -0.35) return `[<-- ${speaker}] ${text}`;
  if (panNorm >= 0.35) return `[${speaker} -->] ${text}`;
  return `[${speaker}] ${text}`;
}

// ============================================================================
// 40. In-Game Photo Mode, Free-Cam Pause & Depth-of-Field Aperture Controller
// ============================================================================

export interface PhotoModeSettings {
  active: boolean;
  fov: number;
  apertureFStop: number;
  focusDistanceM: number;
  exposureEv: number;
  rollDeg: number;
  filterPreset: 'None' | 'Noir' | 'WarmCinema' | 'TealOrange';
}

export function createDefaultPhotoModeSettings(): PhotoModeSettings {
  return {
    active: false,
    fov: 50,
    apertureFStop: 2.8,
    focusDistanceM: 8.0,
    exposureEv: 0,
    rollDeg: 0,
    filterPreset: 'None',
  };
}

export function computePhotoModeBokehRadiusPx(
  apertureFStop: number,
  focusDistanceM: number,
  subjectDistanceM: number,
): number {
  const coc = Math.abs(subjectDistanceM - focusDistanceM) / Math.max(0.5, subjectDistanceM * apertureFStop);
  return Number(Math.min(28, coc * 16).toFixed(2));
}
