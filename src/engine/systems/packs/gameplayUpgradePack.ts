import { generateUuidHex } from '../../scene/sceneOps';
import {
  EntityData,
  EventChannelConfig,
  HlodClusterConfig,
  QuestNodeConfig,
  SceneDocument,
  StudioAudioMixerConfig,
  Vec2,
  Vec3,
} from '../../core/types';

// ============================================================================
// 4. Gameplay, AI, Audio & Scripting Pro (Features 31–40)
// ============================================================================

export function computeRvoAvoidanceVelocity(
  selfPos: Vec3,
  desiredVel: Vec3,
  selfRadius: number,
  neighbors: Array<{ pos: Vec3; vel: Vec3; radius: number }>,
  maxSpeed = 6.0,
): Vec3 {
  let vx = desiredVel[0];
  let vz = desiredVel[2];
  for (const nb of neighbors) {
    const dx = nb.pos[0] - selfPos[0];
    const dz = nb.pos[2] - selfPos[2];
    const dist = Math.hypot(dx, dz);
    const minSep = selfRadius + nb.radius + 0.35;
    if (dist > 0.001 && dist < minSep * 2.2) {
      const push = (minSep * 2.2 - dist) / (minSep * 2.2);
      vx -= (dx / dist) * push * 3.8;
      vz -= (dz / dist) * push * 3.8;
    }
  }
  const speed = Math.hypot(vx, vz);
  if (speed > maxSpeed) {
    vx = (vx / speed) * maxSpeed;
    vz = (vz / speed) * maxSpeed;
  }
  return [Number(vx.toFixed(3)), desiredVel[1], Number(vz.toFixed(3))];
}

export function stepAiSensoryPerception(params: {
  aiPos: Vec3;
  aiForwardYawDeg: number;
  sightRange: number;
  sightFovDeg: number;
  hearingRadius: number;
  targetPos: Vec3;
  targetNoiseRadius: number;
  losBlocked: boolean;
  currentSuspicion: number;
  memoryDecayRate: number;
  dt: number;
}): { suspicion: number; alertState: 'Patrol' | 'Suspicious' | 'Combat'; canSee: boolean; canHear: boolean } {
  const dx = params.targetPos[0] - params.aiPos[0];
  const dy = params.targetPos[1] - params.aiPos[1];
  const dz = params.targetPos[2] - params.aiPos[2];
  const dist = Math.hypot(dx, dy, dz);

  let canSee = false;
  if (!params.losBlocked && dist <= params.sightRange) {
    const angleToTarget = (Math.atan2(dx, dz) * 180) / Math.PI;
    const delta = Math.abs((((angleToTarget - params.aiForwardYawDeg + 540) % 360) - 180));
    canSee = delta <= params.sightFovDeg * 0.5;
  }
  const canHear = dist <= params.hearingRadius + params.targetNoiseRadius;

  let suspicion = params.currentSuspicion;
  if (canSee) {
    suspicion = Math.min(1, suspicion + params.dt * 1.4);
  } else if (canHear) {
    suspicion = Math.min(0.85, suspicion + params.dt * 0.75);
  } else {
    suspicion = Math.max(0, suspicion - params.memoryDecayRate * params.dt);
  }

  const alertState = suspicion >= 0.75 ? 'Combat' : suspicion >= 0.2 ? 'Suspicious' : 'Patrol';
  return { suspicion: Number(suspicion.toFixed(3)), alertState, canSee, canHear };
}

export interface LootTableEntry {
  itemId: string;
  itemName: string;
  weight: number;
  minQty: number;
  maxQty: number;
}

export function rollWeightedLootTable(
  entries: LootTableEntry[],
  seed = Date.now(),
): { itemId: string; itemName: string; qty: number } | null {
  if (!entries || entries.length === 0) return null;
  const totalWeight = entries.reduce((sum, e) => sum + Math.max(0, e.weight), 0);
  if (totalWeight <= 0) return null;
  const pseudo = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
  let roll = pseudo * totalWeight;
  for (const e of entries) {
    roll -= Math.max(0, e.weight);
    if (roll <= 0) {
      const span = Math.max(0, e.maxQty - e.minQty);
      const qty = e.minQty + Math.round(pseudo * span);
      return { itemId: e.itemId, itemName: e.itemName, qty };
    }
  }
  const last = entries[entries.length - 1];
  return { itemId: last.itemId, itemName: last.itemName, qty: last.minQty };
}

export function createDefaultAudioMixer(): StudioAudioMixerConfig {
  return {
    activeSnapshot: 'Default',
    sidechainDuckingEnabled: true,
    duckThresholdDb: -18,
    buses: {
      Master: { gainDb: 0, muted: false, solo: false, duckAmount: 0 },
      SFX: { gainDb: -1.5, muted: false, solo: false, duckAmount: 0 },
      Music: { gainDb: -4.0, muted: false, solo: false, duckAmount: 0 },
      Voice: { gainDb: 1.0, muted: false, solo: false, duckAmount: 0 },
    },
  };
}

export function computeAudioMixerEffectiveGains(
  mixer: StudioAudioMixerConfig,
  voiceActive = false,
): Record<'Master' | 'SFX' | 'Music' | 'Voice', number> {
  const dbToLinear = (db: number) => Math.pow(10, db / 20);
  const anySolo = Object.values(mixer.buses).some((b) => b.solo);
  const snapshotMusicBias =
    mixer.activeSnapshot === 'Interior' ? -4 : mixer.activeSnapshot === 'Pause' ? -9 : mixer.activeSnapshot === 'Combat' ? 2 : 0;

  const master = mixer.buses.Master.muted ? 0 : dbToLinear(mixer.buses.Master.gainDb);
  const out = {} as Record<'Master' | 'SFX' | 'Music' | 'Voice', number>;
  out.Master = Number(master.toFixed(3));

  for (const busKey of ['SFX', 'Music', 'Voice'] as const) {
    const bus = mixer.buses[busKey];
    if (bus.muted || (anySolo && !bus.solo)) {
      out[busKey] = 0;
      continue;
    }
    let db = bus.gainDb;
    if (busKey === 'Music') {
      db += snapshotMusicBias;
      if (mixer.sidechainDuckingEnabled && voiceActive) {
        db -= 8.5;
      }
    }
    out[busKey] = Number((master * dbToLinear(db)).toFixed(3));
  }
  return out;
}

export function advanceQuestObjective(
  quests: QuestNodeConfig[],
  questId: string,
  objectiveId: string,
  delta = 1,
): QuestNodeConfig[] {
  const next = quests.map((q) => {
    if (q.id !== questId) return q;
    const objectives = q.objectives.map((o) => {
      if (o.id !== objectiveId) return o;
      const currentCount = Math.min(o.requiredCount, o.currentCount + delta);
      return { ...o, currentCount, completed: currentCount >= o.requiredCount };
    });
    const allDone = objectives.every((o) => o.completed);
    return {
      ...q,
      objectives,
      status: allDone ? ('Completed' as const) : q.status,
    };
  });
  // Unlock next quests when parent completed
  const completedIds = new Set(next.filter((q) => q.status === 'Completed').map((q) => q.id));
  return next.map((q) => {
    if (q.status === 'Locked') {
      const unlockedByParent = next.some((p) => completedIds.has(p.id) && p.nextQuestIds.includes(q.id));
      if (unlockedByParent) return { ...q, status: 'Active' as const };
    }
    return q;
  });
}

export function projectMinimapMarkers(
  quests: QuestNodeConfig[],
  playerPos: Vec3,
  mapRadiusMeters = 45,
): Array<{ id: string; title: string; nx: number; ny: number; distanceMeters: number }> {
  const markers: Array<{ id: string; title: string; nx: number; ny: number; distanceMeters: number }> = [];
  for (const q of quests) {
    if (q.status !== 'Active') continue;
    for (const obj of q.objectives) {
      if (obj.completed || !obj.markerPos) continue;
      const dx = obj.markerPos[0] - playerPos[0];
      const dz = obj.markerPos[2] - playerPos[2];
      const dist = Math.hypot(dx, dz);
      const clamped = Math.min(dist, mapRadiusMeters) / Math.max(1, mapRadiusMeters);
      const ang = Math.atan2(dz, dx);
      markers.push({
        id: obj.id,
        title: obj.title,
        nx: Number((0.5 + Math.cos(ang) * clamped * 0.45).toFixed(3)),
        ny: Number((0.5 + Math.sin(ang) * clamped * 0.45).toFixed(3)),
        distanceMeters: Number(dist.toFixed(1)),
      });
    }
  }
  return markers;
}

export interface InputActionBinding {
  action: string;
  key: string;
  gamepadButton: string;
  interaction: 'Press' | 'Hold' | 'DoubleTap';
  deadzone: number;
  sensitivity: number;
}

export function applyGamepadDeadzone(axis: Vec2, deadzone = 0.15, sensitivity = 1.0): Vec2 {
  const mag = Math.hypot(axis[0], axis[1]);
  if (mag < deadzone) return [0, 0];
  const scaled = Math.min(1, ((mag - deadzone) / Math.max(0.01, 1 - deadzone)) * sensitivity);
  return [
    Number(((axis[0] / mag) * scaled).toFixed(3)),
    Number(((axis[1] / mag) * scaled).toFixed(3)),
  ];
}

export function dispatchEventChannels(
  scene: SceneDocument,
  sourceEntityId: string,
  triggerEvent: EventChannelConfig['triggerEvent'],
): { scene: SceneDocument; triggeredCount: number; logs: string[] } {
  const channels = (scene.eventChannels ?? []).filter(
    (c) => c.sourceEntityId === sourceEntityId && c.triggerEvent === triggerEvent,
  );
  if (channels.length === 0) return { scene, triggeredCount: 0, logs: [] };

  let next = scene;
  const logs: string[] = [];
  for (const ch of channels) {
    next = {
      ...next,
      entities: next.entities.map((ent) => {
        if (ent.id !== ch.targetEntityId) return ent;
        if (ch.targetAction === 'ToggleActive') {
          logs.push(`Event '${ch.name}' toggled '${ent.name}'`);
          return { ...ent, active: !ent.active };
        }
        if (ch.targetAction === 'OpenDoor') {
          logs.push(`Event '${ch.name}' opened '${ent.name}'`);
          return {
            ...ent,
            transform: {
              ...ent.transform,
              position: [ent.transform.position[0], ent.transform.position[1] + 2.4, ent.transform.position[2]],
            },
          };
        }
        if (ch.targetAction === 'SpawnBurst' && ent.particleEmitter) {
          logs.push(`Event '${ch.name}' fired particle burst on '${ent.name}'`);
          return { ...ent, particleEmitter: { ...ent.particleEmitter, playing: true, burstCount: 24 } };
        }
        logs.push(`Event '${ch.name}' invoked ${ch.targetAction} on '${ent.name}'`);
        return ent;
      }),
    };
  }
  return { scene: next, triggeredCount: channels.length, logs };
}

// ============================================================================
// 5. Optimization, HLOD, Texture Atlas, Dev Console, Extensions & Benchmark
// ============================================================================

export function buildHlodClustersFromScene(
  scene: SceneDocument,
  cellSize = 24,
): { clusters: HlodClusterConfig[]; totalSavedDrawCalls: number } {
  const buckets = new Map<string, EntityData[]>();
  for (const ent of scene.entities) {
    if (!ent.active || !ent.meshRenderer || ent.rigidbody?.bodyType === 'Dynamic') continue;
    const gx = Math.floor(ent.transform.position[0] / cellSize);
    const gz = Math.floor(ent.transform.position[2] / cellSize);
    const key = `${gx}_${gz}`;
    const list = buckets.get(key) ?? [];
    list.push(ent);
    buckets.set(key, list);
  }

  const clusters: HlodClusterConfig[] = [];
  let totalSavedDrawCalls = 0;
  for (const [key, list] of buckets.entries()) {
    if (list.length < 2) continue;
    const saved = list.length - 1;
    totalSavedDrawCalls += saved;
    clusters.push({
      id: `hlod_${key}_${generateUuidHex().slice(0, 4)}`,
      name: `HLOD_Cell_${key}`,
      entityIds: list.map((e) => e.id),
      maxDistance: 48,
      mergedTriangles: list.length * 12,
      savedDrawCalls: saved,
    });
  }
  return { clusters, totalSavedDrawCalls };
}

export interface TextureAtlasRegion {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function packTextureAtlasShelf(
  items: Array<{ id: string; name: string; width: number; height: number }>,
  atlasSize = 2048,
): { regions: TextureAtlasRegion[]; occupancyPct: number; vramSavedMb: number } {
  const sorted = items.slice().sort((a, b) => b.height - a.height);
  let cursorX = 0;
  let cursorY = 0;
  let shelfHeight = 0;
  const regions: TextureAtlasRegion[] = [];
  let usedArea = 0;

  for (const item of sorted) {
    const w = Math.max(16, Math.min(atlasSize, item.width));
    const h = Math.max(16, Math.min(atlasSize, item.height));
    if (cursorX + w > atlasSize) {
      cursorX = 0;
      cursorY += shelfHeight;
      shelfHeight = 0;
    }
    if (cursorY + h > atlasSize) break;
    regions.push({ id: item.id, name: item.name, x: cursorX, y: cursorY, width: w, height: h });
    usedArea += w * h;
    cursorX += w;
    shelfHeight = Math.max(shelfHeight, h);
  }

  const occupancyPct = Number(((usedArea / (atlasSize * atlasSize)) * 100).toFixed(1));
  const vramSavedMb = Number((Math.max(0, regions.length - 1) * 0.45).toFixed(2));
  return { regions, occupancyPct, vramSavedMb };
}

export interface DevConsoleOutput {
  ok: boolean;
  message: string;
  action?: {
    type: 'timescale' | 'noclip' | 'god' | 'fov' | 'spawn' | 'tp' | 'stat' | 'clear';
    value?: unknown;
  };
}

export function executeDevConsoleCommand(rawInput: string): DevConsoleOutput {
  const trimmed = rawInput.trim();
  if (!trimmed) return { ok: false, message: 'Empty command.' };
  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();

  if (cmd === 'help') {
    return {
      ok: true,
      message:
        'Commands: help | timescale <0.1..4> | noclip | god | fov <30..120> | spawn <Cube|Sphere|GuardNPC> | tp <x> <y> <z> | stat | clear',
    };
  }
  if (cmd === 'clear') {
    return { ok: true, message: 'Console cleared.', action: { type: 'clear' } };
  }
  if (cmd === 'timescale') {
    const scale = Math.max(0.05, Math.min(5, Number(parts[1] ?? 1)));
    return { ok: true, message: `TimeScale set to ${scale}x`, action: { type: 'timescale', value: scale } };
  }
  if (cmd === 'noclip') {
    return { ok: true, message: 'Toggled Noclip flight mode.', action: { type: 'noclip' } };
  }
  if (cmd === 'god') {
    return { ok: true, message: 'Toggled God-Mode invulnerability.', action: { type: 'god' } };
  }
  if (cmd === 'fov') {
    const fov = Math.max(30, Math.min(120, Number(parts[1] ?? 60)));
    return { ok: true, message: `Camera FOV set to ${fov}°`, action: { type: 'fov', value: fov } };
  }
  if (cmd === 'spawn') {
    const preset = parts[1] || 'Cube';
    return { ok: true, message: `Spawned '${preset}' ahead of camera.`, action: { type: 'spawn', value: preset } };
  }
  if (cmd === 'tp' && parts.length >= 4) {
    const coords: Vec3 = [Number(parts[1]) || 0, Number(parts[2]) || 1, Number(parts[3]) || 0];
    return { ok: true, message: `Teleported to [${coords.join(', ')}]`, action: { type: 'tp', value: coords } };
  }
  if (cmd === 'stat') {
    return { ok: true, message: 'Toggled runtime unit telemetry overlay.', action: { type: 'stat' } };
  }
  return { ok: false, message: `Unknown command '${cmd}'. Type 'help'.` };
}

export interface OrvexExtensionManifest {
  id: string;
  name: string;
  category: 'Graphics' | 'LevelDesign' | 'Physics' | 'Gameplay' | 'Optimization';
  description: string;
  defaultEnabled: boolean;
}

export const STUDIO_EXTENSIONS: OrvexExtensionManifest[] = [
  { id: 'ext_spline_pro', name: 'Spline Road & River Architect', category: 'LevelDesign', description: 'Bezier spline mesh & terrain conformer', defaultEnabled: true },
  { id: 'ext_frame_dbg', name: 'Render Pass Frame Debugger', category: 'Graphics', description: 'Live G-Buffer, Bloom Mip, SSR & Stencil inspector', defaultEnabled: true },
  { id: 'ext_ragdoll_ik', name: 'Active Ragdoll & Bone Masking', category: 'Physics', description: 'Physics hit reactions & upper/lower body splits', defaultEnabled: true },
  { id: 'ext_audio_mixer', name: 'Studio 4-Bus Audio Mixer', category: 'Gameplay', description: 'VU meters, sidechain ducking & snapshots', defaultEnabled: true },
  { id: 'ext_hlod_atlas', name: 'HLOD Batcher & Atlas Packer', category: 'Optimization', description: 'Draw-call merging & VRAM mip budgeting', defaultEnabled: true },
];

export interface StudioFeatureEntry {
  id: number;
  group: 'Graphics' | 'EditorUX' | 'PhysicsAnim' | 'GameplayAI' | 'PerfNetBuild';
  title: string;
  workbenchTab: 'render' | 'level' | 'animPhysics' | 'gameplayAudio' | 'perfNet';
}

export const STUDIO_50_FEATURES: StudioFeatureEntry[] = [
  // 1-10 Graphics
  { id: 1, group: 'Graphics', title: 'Planar Mirror & Local Reflection Probes', workbenchTab: 'render' },
  { id: 2, group: 'Graphics', title: 'Height-Blended PBR & Micro-Detail Layering', workbenchTab: 'render' },
  { id: 3, group: 'Graphics', title: 'Volumetric Fog Froxel & Local Density Volumes', workbenchTab: 'render' },
  { id: 4, group: 'Graphics', title: 'Screen-Space Reflections (SSR) & Denoising', workbenchTab: 'render' },
  { id: 5, group: 'Graphics', title: 'Volumetric Cloud Layers & Ground Cloud Shadows', workbenchTab: 'render' },
  { id: 6, group: 'Graphics', title: 'GPU Particle Ribbon Trails & Mesh Surface Emitters', workbenchTab: 'render' },
  { id: 7, group: 'Graphics', title: '2D Light Cookie & IES Light Profile Projector', workbenchTab: 'render' },
  { id: 8, group: 'Graphics', title: '3D LUT Color Grading (.CUBE) & EV Histogram', workbenchTab: 'render' },
  { id: 9, group: 'Graphics', title: 'Render Pipeline Frame Debugger (Pass-by-Pass)', workbenchTab: 'render' },
  { id: 10, group: 'Graphics', title: 'Stencil Outline & Occluded X-Ray Render Feature', workbenchTab: 'render' },
  // 11-20 Editor UX & Level Design
  { id: 11, group: 'EditorUX', title: 'Spline Bezier Tool (Road, Fence, River, Pipe)', workbenchTab: 'level' },
  { id: 12, group: 'EditorUX', title: 'Greybox Blockout (Extrude, Inset & Boolean)', workbenchTab: 'level' },
  { id: 13, group: 'EditorUX', title: 'Multi-Select, Pivot Mode & Vertex Snapping (V)', workbenchTab: 'level' },
  { id: 14, group: 'EditorUX', title: 'Camera Bookmarks (Ctrl+1..9) & Quad Ortho Split', workbenchTab: 'level' },
  { id: 15, group: 'EditorUX', title: 'Asset Scatter Painter & Physics Drop-to-Ground (End)', workbenchTab: 'level' },
  { id: 16, group: 'EditorUX', title: 'Scene Ruler, Protractor & Clearance Gauge', workbenchTab: 'level' },
  { id: 17, group: 'EditorUX', title: 'Inspector Lock, Multi-Edit & Component Presets', workbenchTab: 'level' },
  { id: 18, group: 'EditorUX', title: 'Nested Prefabs & Visual Override Diff Viewer', workbenchTab: 'level' },
  { id: 19, group: 'EditorUX', title: 'Hierarchy Color Folders, Layer Matrix & Isolate (Shift+H)', workbenchTab: 'level' },
  { id: 20, group: 'EditorUX', title: 'Visual Undo/Redo History Stack Browser', workbenchTab: 'level' },
  // 21-30 Physics, Animation & Rigging
  { id: 21, group: 'PhysicsAnim', title: 'Active Ragdoll & Physics Hit-Reaction Blending', workbenchTab: 'animPhysics' },
  { id: 22, group: 'PhysicsAnim', title: 'F-Curve Animation Keyframe Bezier Editor', workbenchTab: 'animPhysics' },
  { id: 23, group: 'PhysicsAnim', title: '2D Directional Blend Tree Visualizer', workbenchTab: 'animPhysics' },
  { id: 24, group: 'PhysicsAnim', title: 'Procedural Look-At Aim Offset & Spine Tracking', workbenchTab: 'animPhysics' },
  { id: 25, group: 'PhysicsAnim', title: 'Avatar Bone Masking (Upper/Lower Split Layers)', workbenchTab: 'animPhysics' },
  { id: 26, group: 'PhysicsAnim', title: 'Verlet Rope, Cable & Chain Component', workbenchTab: 'animPhysics' },
  { id: 27, group: 'PhysicsAnim', title: 'Structural Stress Graph for Pre-Fractured Meshes', workbenchTab: 'animPhysics' },
  { id: 28, group: 'PhysicsAnim', title: 'Pro Character Controller (Step, Slope, Platform Lock)', workbenchTab: 'animPhysics' },
  { id: 29, group: 'PhysicsAnim', title: '16x16 Collision Layer Matrix & Material Combine', workbenchTab: 'animPhysics' },
  { id: 30, group: 'PhysicsAnim', title: 'Multi-Track Cutscene Sequencer (Cam/Audio/Events)', workbenchTab: 'animPhysics' },
  // 31-40 Gameplay, AI, Audio & Scripting
  { id: 31, group: 'GameplayAI', title: 'Live Visual Node Debugger (Breakpoints & Watch)', workbenchTab: 'gameplayAudio' },
  { id: 32, group: 'GameplayAI', title: 'Hot-Reload C# Script with State Preservation', workbenchTab: 'gameplayAudio' },
  { id: 33, group: 'GameplayAI', title: 'AI Crowd Avoidance (RVO) & Patrol Waypoint Spline', workbenchTab: 'gameplayAudio' },
  { id: 34, group: 'GameplayAI', title: 'AI Perception (Sight LOS, Hearing & Memory Decay)', workbenchTab: 'gameplayAudio' },
  { id: 35, group: 'GameplayAI', title: 'Inventory Grid, Equipment & Weighted Loot Table', workbenchTab: 'gameplayAudio' },
  { id: 36, group: 'GameplayAI', title: 'Modular Quest Graph & Minimap/Compass Markers', workbenchTab: 'gameplayAudio' },
  { id: 37, group: 'GameplayAI', title: 'Studio Audio Mixer Console (VU, Ducking, Snapshots)', workbenchTab: 'gameplayAudio' },
  { id: 38, group: 'GameplayAI', title: 'Input Action Map & Gamepad/Touch Stick Builder', workbenchTab: 'gameplayAudio' },
  { id: 39, group: 'GameplayAI', title: 'Thumbnail Save Slots & Deterministic Replay Export', workbenchTab: 'gameplayAudio' },
  { id: 40, group: 'GameplayAI', title: 'No-Code Scriptable Event Channels & Signal Linker', workbenchTab: 'gameplayAudio' },
  // 41-50 Performance, Multiplayer & Publishing
  { id: 41, group: 'PerfNetBuild', title: 'HLOD & Static Mesh Batch Combiner', workbenchTab: 'perfNet' },
  { id: 42, group: 'PerfNetBuild', title: 'Texture Atlas Packer & Mipmap Streaming Budgeter', workbenchTab: 'perfNet' },
  { id: 43, group: 'PerfNetBuild', title: 'GPU Frame Budgeter & Dynamic Resolution Scaling', workbenchTab: 'perfNet' },
  { id: 44, group: 'PerfNetBuild', title: 'Off-Thread Web Worker Importer & Compression', workbenchTab: 'perfNet' },
  { id: 45, group: 'PerfNetBuild', title: 'Multiplayer Lobby Browser & Rollback Netcode', workbenchTab: 'perfNet' },
  { id: 46, group: 'PerfNetBuild', title: 'Spatial Proximity Comms & Netcode Packet Sniffer', workbenchTab: 'perfNet' },
  { id: 47, group: 'PerfNetBuild', title: 'Automated Flythrough Benchmark & Stress Suite', workbenchTab: 'perfNet' },
  { id: 48, group: 'PerfNetBuild', title: 'Multi-Target Build Profiles (PWA/Desktop/Mobile)', workbenchTab: 'perfNet' },
  { id: 49, group: 'PerfNetBuild', title: 'Runtime Developer Command Console (~) & Telemetry', workbenchTab: 'perfNet' },
  { id: 50, group: 'PerfNetBuild', title: 'Studio Extension Registry, Keymaps & Profiles', workbenchTab: 'perfNet' },
];
