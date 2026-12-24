import type { EntityData, MeshRendererComponent, Vec3, Vec4 } from '../../core/types';

export type PivotMode = 'Active' | 'Median' | 'BoundingBox' | 'WorldOrigin' | 'Cursor3D';
export type SelectionSetMap = Record<number, string[]>;

export interface LayerConfig {
  index: number;
  name: string;
}

export const DEFAULT_ENGINE_LAYERS: LayerConfig[] = [
  { index: 0, name: 'Default' },
  { index: 1, name: 'Environment' },
  { index: 2, name: 'Player' },
  { index: 3, name: 'Enemy' },
  { index: 4, name: 'Props' },
  { index: 5, name: 'Lighting' },
  { index: 6, name: 'VFX' },
  { index: 7, name: 'Triggers' },
  { index: 8, name: 'UI' },
  { index: 9, name: 'Audio' },
  { index: 10, name: 'Foliage' },
  { index: 11, name: 'Water' },
  { index: 12, name: 'Navigation' },
  { index: 13, name: 'Decals' },
  { index: 14, name: 'Vehicles' },
  { index: 15, name: 'IgnoreRaycast' },
  ...Array.from({ length: 16 }, (_, i) => ({ index: i + 16, name: `UserLayer_${i + 16}` })),
];

export interface CollisionLogEntry {
  id: string;
  timeSec: number;
  kind: 'Enter' | 'Stay' | 'Exit' | 'Trigger';
  entityA: string;
  entityB: string;
  impulse: number;
  point: Vec3;
}

export type FeaturePillar = 'Graphics' | 'World & UX' | 'Physics & Anim' | 'Gameplay & AI' | 'Netcode & Pipeline';
export type FeatureWave = 'Đ1' | 'Đ2' | 'Đ3';

export interface RoadmapFeatureEntry {
  id: string;
  num: number;
  title: string;
  pillar: FeaturePillar;
  wave: FeatureWave;
  status: 'Active' | 'Planned';
  toolKey?: string;
  summary: string;
}

export const WAVE1_50_CATALOG: RoadmapFeatureEntry[] = [
  // Pillar 1: Graphics, Lighting & Materials (01-10)
  { id: 'f01', num: 1, title: '3D LUT (.cube) Importer & Color Scopes', pillar: 'Graphics', wave: 'Đ2', status: 'Planned', summary: 'Load cinema 16³/32³ LUTs with live Histogram, Waveform, and Vectorscope.' },
  { id: 'f02', num: 2, title: 'Physical Area Lights (Rect / Disk / Tube)', pillar: 'Graphics', wave: 'Đ2', status: 'Planned', summary: 'Soft studio lightboxes with elongated specular reflections on metal and glass.' },
  { id: 'f03', num: 3, title: 'Light Cookies / Gobos & IES Profiles', pillar: 'Graphics', wave: 'Đ3', status: 'Planned', summary: 'Project shadow patterns and load measured .ies intensity distributions.' },
  { id: 'f04', num: 4, title: 'Physical Camera (ISO / f-stop / Shutter) & Lens Dirt', pillar: 'Graphics', wave: 'Đ2', status: 'Planned', summary: 'EV100 physical exposure model with bloom-driven lens dirt masking.' },
  { id: 'f05', num: 5, title: 'Planar Mirrors & Portal Rendering', pillar: 'Graphics', wave: 'Đ3', status: 'Planned', summary: 'Real-time reflective planes and portals with oblique near-plane clipping.' },
  { id: 'f06', num: 6, title: 'Flipbook / Sprite-Sheet Sub-UV Animation', pillar: 'Graphics', wave: 'Đ2', status: 'Planned', summary: 'Smoothly blended frame sequences for fire, smoke, lightning, and screens.' },
  { id: 'f07', num: 7, title: 'Shader Variant Auditor & Stripper', pillar: 'Graphics', wave: 'Đ3', status: 'Planned', summary: 'Analyze keyword combinations and strip unused shader variants on export.' },
  { id: 'f08', num: 8, title: 'MatCap & Zebra Curvature Viewport Modes', pillar: 'Graphics', wave: 'Đ1', status: 'Active', toolKey: 'shading', summary: 'Instant studio clay MatCap and reflection-stripe curvature inspection.' },
  { id: 'f09', num: 9, title: 'GPU Ribbon / Trail Renderer', pillar: 'Graphics', wave: 'Đ2', status: 'Planned', summary: 'Smooth motion trails for blades and projectiles with width and alpha curves.' },
  { id: 'f10', num: 10, title: 'Depth-Normal Outlines & Toon/Hatching Shaders', pillar: 'Graphics', wave: 'Đ2', status: 'Planned', summary: 'Inverted-hull/Sobel outlines paired with ramp shading and cross-hatching.' },

  // Pillar 2: Editor UX, Level Building & Collaboration (11-20)
  { id: 'f11', num: 11, title: 'Unified Studio Hub (Consolidated Workbenches)', pillar: 'World & UX', wave: 'Đ1', status: 'Active', toolKey: 'overview', summary: 'Unifies 4 overlapping workbenches into one searchable, lazy-loaded hub (Ctrl+Shift+U).' },
  { id: 'f12', num: 12, title: 'Multi-Select Batch Inspector', pillar: 'World & UX', wave: 'Đ1', status: 'Active', toolKey: 'transform', summary: 'Edit shared transform, layer, lock, and PBR properties with mixed-value (—) awareness.' },
  { id: 'f13', num: 13, title: 'Selection Sets, 32 Layers & Solo/Lock Mode', pillar: 'World & UX', wave: 'Đ1', status: 'Active', toolKey: 'layers', summary: 'Toggle show/lock across 32 layers, isolate selection, and save/recall sets 1–9.' },
  { id: 'f14', num: 14, title: 'Align, Distribute & Procedural Array Tool', pillar: 'World & UX', wave: 'Đ1', status: 'Active', toolKey: 'transform', summary: 'Align/distribute along X/Y/Z and spawn Linear, Grid, or Circular entity arrays.' },
  { id: 'f15', num: 15, title: 'Flexible Pivot Mode Switcher & 3D Cursor', pillar: 'World & UX', wave: 'Đ1', status: 'Active', toolKey: 'transform', summary: 'Switch Active, Median, BoundingBox, WorldOrigin, or movable 3D Cursor pivot.' },
  { id: 'f16', num: 16, title: '3D Annotation Pins & Review Threads', pillar: 'World & UX', wave: 'Đ2', status: 'Planned', summary: 'Drop pinned feedback notes in 3D space synced over LiveSync.' },
  { id: 'f17', num: 17, title: 'Pinned Favorite Assets Shelf', pillar: 'World & UX', wave: 'Đ1', status: 'Active', toolKey: 'assets', summary: 'Star frequently used assets and prefabs for one-click access across tabs.' },
  { id: 'f18', num: 18, title: 'Workspace Layout Presets & Per-Project Sizes', pillar: 'World & UX', wave: 'Đ2', status: 'Planned', summary: 'Switch Default, Level, Animation, Code, and Zen layouts persisted per project.' },
  { id: 'f19', num: 19, title: 'Smart Hierarchy Query Filter', pillar: 'World & UX', wave: 'Đ1', status: 'Active', toolKey: 'layers', summary: 'Filter with c: t: l: missing: locked: active: tokens directly in Hierarchy.' },
  { id: 'f20', num: 20, title: 'Custom Editor Keybindings & Shortcut Cheatsheet', pillar: 'World & UX', wave: 'Đ2', status: 'Planned', summary: 'Rebind editor shortcuts with conflict detection and context-aware overlay.' },

  // Pillar 3: Physics, Animation, Camera & 3D World (21-30)
  { id: 'f21', num: 21, title: 'Virtual Camera Manager & Smooth Blending', pillar: 'Physics & Anim', wave: 'Đ2', status: 'Planned', summary: 'Priority-based FreeLook, Dolly, Lock-On, and Fixed cameras with ease blending.' },
  { id: 'f22', num: 22, title: 'Camera Occlusion Avoidance & Confiner', pillar: 'Physics & Anim', wave: 'Đ2', status: 'Planned', summary: 'Pull third-person camera forward from walls and clamp inside 3D bounds.' },
  { id: 'f23', num: 23, title: 'Multi-Track Cutscene Timeline Sequencer', pillar: 'Physics & Anim', wave: 'Đ3', status: 'Planned', summary: 'Synchronize camera cuts, animation, audio/SFX, entity toggles, signals, and fades.' },
  { id: 'f24', num: 24, title: 'Animation Event Markers & Root Motion', pillar: 'Physics & Anim', wave: 'Đ2', status: 'Planned', summary: 'Trigger SFX, hitboxes, and VFX on exact frames plus root-motion extraction.' },
  { id: 'f25', num: 25, title: 'Vertex-Animation Texture (VAT) Baker', pillar: 'Physics & Anim', wave: 'Đ3', status: 'Planned', summary: 'Bake looping deformation for crowds, cloth, and foliage onto InstancedMesh.' },
  { id: 'f26', num: 26, title: 'Voronoi Fracture & Pooled Debris', pillar: 'Physics & Anim', wave: 'Đ3', status: 'Planned', summary: 'Shatter meshes into pooled rigidbody shards based on impact impulse.' },
  { id: 'f27', num: 27, title: 'Multi-Pontoon Buoyancy & Interactive Ripples', pillar: 'Physics & Anim', wave: 'Đ3', status: 'Planned', summary: 'Attach floaters to vessels with live wake and ripple waves.' },
  { id: 'f28', num: 28, title: 'Arc-Length Parameterized Spline Follower', pillar: 'Physics & Anim', wave: 'Đ2', status: 'Planned', summary: 'Constant-speed motion along splines regardless of control point density.' },
  { id: 'f29', num: 29, title: 'Physics Collision Debugger & +1 Tick Step', pillar: 'Physics & Anim', wave: 'Đ1', status: 'Active', toolKey: 'physics', summary: 'Control 0.1×–2× simulation speed, step +1 fixed tick, and inspect contact logs.' },
  { id: 'f30', num: 30, title: 'Rule-Based Modular Building Generator', pillar: 'Physics & Anim', wave: 'Đ3', status: 'Planned', summary: 'Generate multi-story facades from lot size, floor count, and grammar rules.' },

  // Pillar 4: Gameplay, AI, Game UI & Audio (31-40)
  { id: 'f31', num: 31, title: 'Data Table Editor (CSV & JSON Import/Export)', pillar: 'Gameplay & AI', wave: 'Đ1', status: 'Active', toolKey: 'datatables', summary: 'Typed spreadsheet editor for items, enemies, and stats persisted to disk.' },
  { id: 'f32', num: 32, title: 'Achievements & Player Statistics System', pillar: 'Gameplay & AI', wave: 'Đ3', status: 'Planned', summary: 'Track cumulative stats, unlock achievements with popups, and store with saves.' },
  { id: 'f33', num: 33, title: 'Minimap, Compass Bar & Fog of War Widget', pillar: 'Gameplay & AI', wave: 'Đ2', status: 'Planned', summary: 'Rotating radar with objective markers, compass strip, and explored fog mask.' },
  { id: 'f34', num: 34, title: '3D Health Bars, Floating Damage & Off-Screen Arrows', pillar: 'Gameplay & AI', wave: 'Đ2', status: 'Planned', summary: 'Pooled combat damage popups, world-space health bars, and edge indicators.' },
  { id: 'f35', num: 35, title: 'Gamepad Support & Mobile Virtual Controls', pillar: 'Gameplay & AI', wave: 'Đ2', status: 'Planned', summary: 'Deadzones, response curves, haptic rumble, and adaptive touch joysticks.' },
  { id: 'f36', num: 36, title: 'UI Templates (Title / Pause / Options / Saves)', pillar: 'Gameplay & AI', wave: 'Đ2', status: 'Planned', summary: 'Wired menu kits with graphics/audio settings and thumbnail save slots.' },
  { id: 'f37', num: 37, title: 'Object Pooling Manager (Zero-GC Spawner)', pillar: 'Gameplay & AI', wave: 'Đ1', status: 'Active', toolKey: 'pools', summary: 'Configure reusable entity pools with warm-up, max size, and oldest eviction.' },
  { id: 'f38', num: 38, title: 'Adaptive Difficulty & Wave Director', pillar: 'Gameplay & AI', wave: 'Đ3', status: 'Planned', summary: 'Spawn enemy waves by point budget, pacing breaks, and off-camera locations.' },
  { id: 'f39', num: 39, title: 'Audio Zone Snapshots & Sidechain Ducking', pillar: 'Gameplay & AI', wave: 'Đ3', status: 'Planned', summary: 'Blend mixer snapshots across 3D zones and duck music under dialogue/SFX.' },
  { id: 'f40', num: 40, title: 'Audio Cue Randomizer (Non-Repeating)', pillar: 'Gameplay & AI', wave: 'Đ2', status: 'Planned', summary: 'Group clips with no-repeat shuffle, pitch/volume variance, and cooldowns.' },

  // Pillar 5: Pipeline, Assets, Architecture, C# & Export (41-50)
  { id: 'f41', num: 41, title: 'Asset CRUD & Reference-Guarded Delete', pillar: 'Netcode & Pipeline', wave: 'Đ1', status: 'Active', toolKey: 'assets', summary: 'Scan scene/prefab/material references before deleting assets, scenes, prefabs, or snapshots.' },
  { id: 'f42', num: 42, title: 'ORM Channel Packer & Texture Atlas Builder', pillar: 'Netcode & Pipeline', wave: 'Đ2', status: 'Planned', summary: 'Pack AO/Roughness/Metallic into one texture and generate sprite-sheet UV JSON.' },
  { id: 'f43', num: 43, title: 'C# Debugger Upgrade (Watch & Breakpoints)', pillar: 'Netcode & Pipeline', wave: 'Đ2', status: 'Planned', summary: 'Live watch expressions, call stack inspection, and conditional breakpoints.' },
  { id: 'f44', num: 44, title: 'C# Script Templates Gallery & Scaffolding', pillar: 'Netcode & Pipeline', wave: 'Đ1', status: 'Active', toolKey: 'templates', summary: 'Generate 8 ready-to-run C# starter scripts (FPS, TPS, AI, Platform, Door, etc.).' },
  { id: 'f45', num: 45, title: 'Additive Multi-Scene Loading & Transitions', pillar: 'Netcode & Pipeline', wave: 'Đ3', status: 'Planned', summary: 'Load/unload sub-scenes concurrently in Play Mode with fade/wipe screens.' },
  { id: 'f46', num: 46, title: 'Build Size Breakdown & Compression Advisor', pillar: 'Netcode & Pipeline', wave: 'Đ1', status: 'Active', toolKey: 'buildsize', summary: 'Inspect category byte budgets vs Web (15MB) & Mobile (8MB) limits.' },
  { id: 'f47', num: 47, title: 'Build Profiles (Debug / Staging / Release / Lite)', pillar: 'Netcode & Pipeline', wave: 'Đ3', status: 'Planned', summary: 'Save per-target export presets with texture caps, scene lists, and health gates.' },
  { id: 'f48', num: 48, title: 'Project Backup Browser & One-Click Restore', pillar: 'Netcode & Pipeline', wave: 'Đ1', status: 'Active', toolKey: 'backups', summary: 'Browse, restore (with automatic safety backup), and prune project backups.' },
  { id: 'f49', num: 49, title: 'AI Copilot Upgrade (Streaming, Multi-Turn & Vision)', pillar: 'Netcode & Pipeline', wave: 'Đ2', status: 'Planned', summary: 'Streaming multi-turn interactions with viewport screenshot critique.' },
  { id: 'f50', num: 50, title: 'Modular Split, Lazy Panels & E2E Smoke Suite', pillar: 'Netcode & Pipeline', wave: 'Đ1', status: 'Active', toolKey: 'overview', summary: 'Lazy-load heavy dock editors with React.lazy, error boundaries, and smoke tests.' },
];

export interface MixedResult<T> {
  mixed: boolean;
  value: T | undefined;
}

export function computeMixedValue<T>(values: T[], equals?: (a: T, b: T) => boolean): MixedResult<T> {
  if (values.length === 0) return { mixed: false, value: undefined };
  const first = values[0];
  const cmp = equals ?? ((a: T, b: T) => a === b);
  for (let i = 1; i < values.length; i++) {
    if (!cmp(first, values[i])) {
      return { mixed: true, value: undefined };
    }
  }
  return { mixed: false, value: first };
}

export interface BatchEntityPatch {
  active?: boolean;
  tag?: string;
  layerIndex?: number;
  lockedInViewport?: boolean;
  position?: Partial<Record<0 | 1 | 2, number>>;
  rotation?: Partial<Record<0 | 1 | 2, number>>;
  scale?: Partial<Record<0 | 1 | 2, number>>;
  castShadows?: boolean;
  receiveShadows?: boolean;
  albedoColor?: Vec4;
  metallic?: number;
  roughness?: number;
}

export function applyBatchEntityPatch(
  entities: EntityData[],
  selectedIds: string[],
  patch: BatchEntityPatch,
): EntityData[] {
  const idSet = new Set(selectedIds);
  if (idSet.size === 0) return entities;
  return entities.map((ent) => {
    if (!idSet.has(ent.id)) return ent;
    const nextPos: Vec3 = [...ent.transform.position] as Vec3;
    const nextRot: Vec3 = [...ent.transform.rotation] as Vec3;
    const nextScale: Vec3 = [...ent.transform.scale] as Vec3;
    if (patch.position) {
      if (typeof patch.position[0] === 'number' && Number.isFinite(patch.position[0])) nextPos[0] = patch.position[0];
      if (typeof patch.position[1] === 'number' && Number.isFinite(patch.position[1])) nextPos[1] = patch.position[1];
      if (typeof patch.position[2] === 'number' && Number.isFinite(patch.position[2])) nextPos[2] = patch.position[2];
    }
    if (patch.rotation) {
      if (typeof patch.rotation[0] === 'number' && Number.isFinite(patch.rotation[0])) nextRot[0] = patch.rotation[0];
      if (typeof patch.rotation[1] === 'number' && Number.isFinite(patch.rotation[1])) nextRot[1] = patch.rotation[1];
      if (typeof patch.rotation[2] === 'number' && Number.isFinite(patch.rotation[2])) nextRot[2] = patch.rotation[2];
    }
    if (patch.scale) {
      if (typeof patch.scale[0] === 'number' && Number.isFinite(patch.scale[0])) nextScale[0] = patch.scale[0];
      if (typeof patch.scale[1] === 'number' && Number.isFinite(patch.scale[1])) nextScale[1] = patch.scale[1];
      if (typeof patch.scale[2] === 'number' && Number.isFinite(patch.scale[2])) nextScale[2] = patch.scale[2];
    }

    let nextMr: MeshRendererComponent | undefined = ent.meshRenderer;
    const wantsMr =
      patch.castShadows !== undefined ||
      patch.receiveShadows !== undefined ||
      patch.albedoColor !== undefined ||
      patch.metallic !== undefined ||
      patch.roughness !== undefined;
    if (wantsMr && ent.meshRenderer) {
      nextMr = {
        ...ent.meshRenderer,
        castShadows: patch.castShadows ?? ent.meshRenderer.castShadows,
        receiveShadows: patch.receiveShadows ?? ent.meshRenderer.receiveShadows,
        albedoColor: patch.albedoColor ? ([...patch.albedoColor] as Vec4) : ent.meshRenderer.albedoColor,
        metallic:
          patch.metallic !== undefined ? Math.max(0, Math.min(1, patch.metallic)) : ent.meshRenderer.metallic,
        roughness:
          patch.roughness !== undefined ? Math.max(0, Math.min(1, patch.roughness)) : ent.meshRenderer.roughness,
      };
    }

    const nextLayerIdx =
      patch.layerIndex !== undefined ? Math.max(0, Math.min(31, Math.round(patch.layerIndex))) : ent.layerIndex;
    const nextLayerName =
      patch.layerIndex !== undefined
        ? DEFAULT_ENGINE_LAYERS[nextLayerIdx ?? 0]?.name ?? `Layer ${nextLayerIdx}`
        : ent.layer;

    return {
      ...ent,
      active: patch.active ?? ent.active,
      tag: patch.tag ?? ent.tag,
      layerIndex: nextLayerIdx,
      layer: nextLayerName,
      lockedInViewport: patch.lockedInViewport ?? ent.lockedInViewport,
      transform: {
        ...ent.transform,
        position: nextPos,
        rotation: nextRot,
        scale: nextScale,
      },
      meshRenderer: nextMr,
    };
  });
}

export type AlignAxis = 0 | 1 | 2;
export type AlignMode = 'min' | 'center' | 'max' | 'active';

export function alignEntities(
  entities: EntityData[],
  selectedIds: string[],
  axis: AlignAxis,
  mode: AlignMode,
  activeId?: string | null,
): EntityData[] {
  const picked = entities.filter((e) => selectedIds.includes(e.id));
  if (picked.length < 2) return entities;
  const coords = picked.map((e) => e.transform.position[axis]);
  let target = coords[0];
  if (mode === 'min') target = Math.min(...coords);
  else if (mode === 'max') target = Math.max(...coords);
  else if (mode === 'center') target = (Math.min(...coords) + Math.max(...coords)) * 0.5;
  else if (mode === 'active') {
    const active = picked.find((e) => e.id === activeId) ?? picked[picked.length - 1];
    target = active.transform.position[axis];
  }
  const idSet = new Set(selectedIds);
  return entities.map((e) => {
    if (!idSet.has(e.id)) return e;
    const pos: Vec3 = [...e.transform.position] as Vec3;
    pos[axis] = Number(target.toFixed(4));
    return { ...e, transform: { ...e.transform, position: pos } };
  });
}

export function distributeEntities(
  entities: EntityData[],
  selectedIds: string[],
  axis: AlignAxis,
): EntityData[] {
  const picked = entities
    .filter((e) => selectedIds.includes(e.id))
    .sort((a, b) => a.transform.position[axis] - b.transform.position[axis]);
  if (picked.length < 3) return entities;
  const start = picked[0].transform.position[axis];
  const end = picked[picked.length - 1].transform.position[axis];
  const step = (end - start) / (picked.length - 1);
  const targetById = new Map<string, number>();
  picked.forEach((e, idx) => {
    targetById.set(e.id, Number((start + step * idx).toFixed(4)));
  });
  return entities.map((e) => {
    const nextVal = targetById.get(e.id);
    if (nextVal === undefined) return e;
    const pos: Vec3 = [...e.transform.position] as Vec3;
    pos[axis] = nextVal;
    return { ...e, transform: { ...e.transform, position: pos } };
  });
}

function cloneEntityWithTransform(
  source: EntityData,
  suffix: string,
  position: Vec3,
  rotation?: Vec3,
  idFactory?: (index: number) => string,
  idx = 0,
): EntityData {
  const cloned = JSON.parse(JSON.stringify(source)) as EntityData;
  cloned.id = idFactory
    ? idFactory(idx)
    : `ent_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 6)}_${idx}`;
  cloned.name = `${source.name}_${suffix}`;
  cloned.transform.position = [
    Number(position[0].toFixed(4)),
    Number(position[1].toFixed(4)),
    Number(position[2].toFixed(4)),
  ];
  if (rotation) {
    cloned.transform.rotation = [
      Number(rotation[0].toFixed(4)),
      Number(rotation[1].toFixed(4)),
      Number(rotation[2].toFixed(4)),
    ];
  }
  return cloned;
}

export function generateLinearArray(
  source: EntityData,
  count: number,
  offset: Vec3,
  idFactory?: (index: number) => string,
): EntityData[] {
  const n = Math.max(1, Math.min(200, Math.floor(count)));
  const out: EntityData[] = [];
  for (let i = 1; i < n; i++) {
    out.push(
      cloneEntityWithTransform(
        source,
        `${i + 1}`,
        [
          source.transform.position[0] + offset[0] * i,
          source.transform.position[1] + offset[1] * i,
          source.transform.position[2] + offset[2] * i,
        ],
        undefined,
        idFactory,
        out.length,
      ),
    );
  }
  return out;
}

export function generateGridArray(
  source: EntityData,
  countX: number,
  countY: number,
  countZ: number,
  spacing: Vec3,
  idFactory?: (index: number) => string,
): EntityData[] {
  const nx = Math.max(1, Math.min(20, Math.floor(countX)));
  const ny = Math.max(1, Math.min(10, Math.floor(countY)));
  const nz = Math.max(1, Math.min(20, Math.floor(countZ)));
  const out: EntityData[] = [];
  for (let x = 0; x < nx; x++) {
    for (let y = 0; y < ny; y++) {
      for (let z = 0; z < nz; z++) {
        if (x === 0 && y === 0 && z === 0) continue;
        if (out.length >= 250) return out;
        out.push(
          cloneEntityWithTransform(
            source,
            `${x}_${y}_${z}`,
            [
              source.transform.position[0] + x * spacing[0],
              source.transform.position[1] + y * spacing[1],
              source.transform.position[2] + z * spacing[2],
            ],
            undefined,
            idFactory,
            out.length,
          ),
        );
      }
    }
  }
  return out;
}

export function generateCircularArray(
  source: EntityData,
  count: number,
  radius: number,
  center: Vec3,
  faceCenter = true,
  idFactory?: (index: number) => string,
): EntityData[] {
  const n = Math.max(2, Math.min(120, Math.floor(count)));
  const r = Math.max(0.1, radius);
  const out: EntityData[] = [];
  for (let i = 0; i < n; i++) {
    const angle = (i / n) * Math.PI * 2;
    const x = center[0] + Math.cos(angle) * r;
    const y = source.transform.position[1];
    const z = center[2] + Math.sin(angle) * r;
    const yawDeg = faceCenter ? ((-angle * 180) / Math.PI - 90) % 360 : source.transform.rotation[1];
    out.push(
      cloneEntityWithTransform(
        source,
        `rad_${i + 1}`,
        [x, y, z],
        [source.transform.rotation[0], yawDeg, source.transform.rotation[2]],
        idFactory,
        out.length,
      ),
    );
  }
  return out;
}

export function computeTransformPivot(
  entities: EntityData[],
  selectedIds: string[],
  activeId: string | null,
  mode: PivotMode,
  cursor3D: Vec3,
): Vec3 {
  if (mode === 'WorldOrigin') return [0, 0, 0];
  if (mode === 'Cursor3D') return [...cursor3D] as Vec3;
  const picked = entities.filter((e) => selectedIds.includes(e.id));
  if (picked.length === 0) return [0, 0, 0];
  if (mode === 'Active') {
    const act = picked.find((e) => e.id === activeId) ?? picked[picked.length - 1];
    return [...act.transform.position] as Vec3;
  }
  if (mode === 'Median') {
    const sum: Vec3 = [0, 0, 0];
    for (const e of picked) {
      sum[0] += e.transform.position[0];
      sum[1] += e.transform.position[1];
      sum[2] += e.transform.position[2];
    }
    return [sum[0] / picked.length, sum[1] / picked.length, sum[2] / picked.length];
  }
  // BoundingBox center
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const e of picked) {
    const [px, py, pz] = e.transform.position;
    const [sx, sy, sz] = e.transform.scale;
    minX = Math.min(minX, px - Math.abs(sx) * 0.5);
    minY = Math.min(minY, py - Math.abs(sy) * 0.5);
    minZ = Math.min(minZ, pz - Math.abs(sz) * 0.5);
    maxX = Math.max(maxX, px + Math.abs(sx) * 0.5);
    maxY = Math.max(maxY, py + Math.abs(sy) * 0.5);
    maxZ = Math.max(maxZ, pz + Math.abs(sz) * 0.5);
  }
  return [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
}

function listEntityComponentKeys(ent: EntityData): string[] {
  const keys: string[] = ['transform'];
  const candidates: Array<[string, unknown]> = [
    ['meshrenderer', ent.meshRenderer],
    ['mesh', ent.meshRenderer],
    ['camera', ent.camera],
    ['directionallight', ent.directionalLight],
    ['pointlight', ent.pointLight],
    ['spotlight', ent.spotLight],
    ['light', ent.directionalLight || ent.pointLight || ent.spotLight],
    ['lightprobe', ent.lightProbe],
    ['reflectionprobe', ent.reflectionProbe],
    ['fogvolume', ent.fogVolume],
    ['spline', ent.spline],
    ['greybox', ent.greybox],
    ['ropeverlet', ent.ropeVerlet],
    ['rigidbody', ent.rigidbody],
    ['collider', ent.collider],
    ['joint', ent.joint],
    ['cloth', ent.cloth],
    ['softbody', ent.softBody],
    ['vehicle', ent.vehicle],
    ['decal', ent.decal],
    ['lodgroup', ent.lodGroup],
    ['postprocessvolume', ent.postProcessVolume],
    ['audiosource', ent.audioSource],
    ['particleemitter', ent.particleEmitter],
    ['particlesystem', ent.particleEmitter],
    ['particle', ent.particleEmitter],
    ['script', ent.script],
    ['csharp', ent.script],
    ['visualscript', ent.visualScript],
    ['animator', ent.animator],
    ['navmeshagent', ent.navMeshAgent],
    ['health', ent.health],
    ['inventory', ent.inventory],
    ['interactable', ent.interactable],
    ['aibrain', ent.aiBrain],
    ['uicanvas', ent.uiCanvas],
    ['charactercontroller', ent.characterController],
    ['prefabref', ent.prefabRef],
    ['terrain', ent.meshRenderer?.meshType === 'Terrain'],
    ['water', ent.meshRenderer?.meshType === 'WaterPlane'],
  ];
  for (const [k, v] of candidates) {
    if (v) keys.push(k);
  }
  return keys;
}

export function matchesHierarchyQuery(ent: EntityData, rawQuery: string): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return true;
  const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  const compKeys = listEntityComponentKeys(ent);
  const layerIdx = ent.layerIndex ?? 0;
  const layerName = (ent.layer || DEFAULT_ENGINE_LAYERS[layerIdx]?.name || '').toLowerCase();

  for (const tok of tokens) {
    if (tok.startsWith('c:') || tok.startsWith('comp:')) {
      const needle = tok.slice(tok.indexOf(':') + 1);
      if (!needle) continue;
      if (!compKeys.some((k) => k.includes(needle))) return false;
      continue;
    }
    if (tok.startsWith('t:') || tok.startsWith('tag:')) {
      const needle = tok.slice(tok.indexOf(':') + 1);
      if (!needle) continue;
      if (!(ent.tag || '').toLowerCase().includes(needle)) return false;
      continue;
    }
    if (tok.startsWith('l:') || tok.startsWith('layer:')) {
      const needle = tok.slice(tok.indexOf(':') + 1);
      if (!needle) continue;
      if (String(layerIdx) !== needle && !layerName.includes(needle)) return false;
      continue;
    }
    if (tok.startsWith('locked:')) {
      const want = tok.slice(7);
      const isLocked = Boolean(ent.lockedInViewport);
      if ((want === 'true' || want === '1') && !isLocked) return false;
      if ((want === 'false' || want === '0') && isLocked) return false;
      continue;
    }
    if (tok.startsWith('active:')) {
      const want = tok.slice(7);
      if ((want === 'true' || want === '1') && !ent.active) return false;
      if ((want === 'false' || want === '0') && ent.active) return false;
      continue;
    }
    if (tok.startsWith('missing:')) {
      const kind = tok.slice(8);
      if (kind === 'script') {
        if (!ent.script || Boolean(ent.script.className?.trim() || ent.script.scriptAssetPath?.trim())) return false;
      } else if (kind === 'mesh') {
        if (ent.meshRenderer?.meshType !== 'ImportedMesh' || Boolean(ent.meshRenderer.meshAssetPath?.trim())) return false;
      } else if (kind === 'collider') {
        if (!ent.rigidbody || Boolean(ent.collider)) return false;
      } else if (kind === 'any') {
        const missingScript = Boolean(ent.script && !ent.script.className?.trim() && !ent.script.scriptAssetPath?.trim());
        const missingMesh = Boolean(ent.meshRenderer?.meshType === 'ImportedMesh' && !ent.meshRenderer.meshAssetPath?.trim());
        const missingCollider = Boolean(ent.rigidbody && !ent.collider);
        if (!missingScript && !missingMesh && !missingCollider) return false;
      }
      continue;
    }
    const hay = `${ent.name} ${ent.tag || ''} ${layerName} ${ent.meshRenderer?.meshType || ''}`.toLowerCase();
    if (!hay.includes(tok)) return false;
  }
  return true;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
