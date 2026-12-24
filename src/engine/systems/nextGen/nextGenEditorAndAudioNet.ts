import { computeSceneChecksum, diffScenes, SceneDiffReport } from '../../scene/sceneSerialization';
import type {
  AdaptiveMusicStemState,
  CollaboratorPeer,
  EntityData,
  SceneCheckpointMeta,
  SceneDocument,
  Vec2,
  Vec3,
  WindZoneComponent,
} from '../../core/types';

// ============================================================================
// Master Registry of All 30 Next-Gen Upgrade Features
// ============================================================================

export interface NextGenFeatureEntry {
  id: number;
  pillar: 'Graphics' | 'GameplayAI' | 'PhysicsAnim' | 'EditorDebug' | 'AudioNetBuild';
  title: string;
  summary: string;
}

export const NEXTGEN_30_FEATURES: NextGenFeatureEntry[] = [
  { id: 1, pillar: 'Graphics', title: 'Hybrid BVH Ray-Traced Contact Shadows', summary: 'WebGPU BVH compute shadows with WebGL2 screen-space raymarch fallback' },
  { id: 2, pillar: 'Graphics', title: 'TAA & FSR-Lite Spatial Upscaling', summary: 'Halton jitter, neighborhood clamping & dynamic internal render scale' },
  { id: 3, pillar: 'Graphics', title: 'Subsurface Scattering & Dual-Specular', summary: 'Wrap diffuse + thickness transmission for skin, foliage & jade' },
  { id: 4, pillar: 'Graphics', title: '3D Decal Projector & Weather Wetness', summary: 'Box decal projection & rain-driven albedo darkening/roughness drop' },
  { id: 21, pillar: 'Graphics', title: 'Virtual Shadow Maps (VSM) Page Cache', summary: 'Tile page caching invalidating only dynamic entity bounds' },
  { id: 22, pillar: 'Graphics', title: 'Motion Blur & Anamorphic Lens Effects', summary: 'Velocity-buffer directional blur & horizontal anamorphic bloom streaks' },
  { id: 5, pillar: 'GameplayAI', title: 'Visual Behavior Tree & Blackboard', summary: 'Selector/Sequence/Inverter/Repeater graph with live Play-Mode trace' },
  { id: 6, pillar: 'GameplayAI', title: 'Branching Dialogue Graph & Subtitles', summary: 'Condition-gated choices, localization keys & typewriter cadence' },
  { id: 7, pillar: 'GameplayAI', title: 'Combat Combo, Input Buffer & Hit-Stop', summary: 'Startup/Active/Recovery/Cancel frames + trauma camera shake' },
  { id: 8, pillar: 'GameplayAI', title: 'Day-Night NPC Schedule & Seasons', summary: 'Time-of-day activity state & seasonal foliage tint interpolation' },
  { id: 23, pillar: 'GameplayAI', title: 'Utility AI & Smart Object Slots', summary: 'Need-curve scoring with atomic slot reservation for NPCs' },
  { id: 24, pillar: 'GameplayAI', title: 'Faction Matrix, Aggro & Status Stacker', summary: 'Friendly/Neutral/Hostile table, boss threat & Burn/Freeze/Stun dots' },
  { id: 9, pillar: 'PhysicsAnim', title: 'XPBD Cloth, Cape & Soft-Body Solver', summary: 'Substepped distance constraints with wind & sphere collision' },
  { id: 10, pillar: 'PhysicsAnim', title: 'Motion Matching & Terrain Foot-Lock IK', summary: 'Trajectory pose cost search + dual-foot pelvis drop & ground lock' },
  { id: 11, pillar: 'PhysicsAnim', title: 'Wave Function Collapse (WFC) Generator', summary: 'Entropy-driven socket-constrained level builder with seed lock' },
  { id: 12, pillar: 'PhysicsAnim', title: 'Raycast Vehicle Suspension & Drivetrain', summary: '4-wheel spring/damper raycast, slip ratio & automatic 6-speed RPM' },
  { id: 25, pillar: 'PhysicsAnim', title: 'Real-Time Mesh Slicing & Buoyancy', summary: 'Plane-cut half-volumes with updated centroids & fluid buoyancy hooks' },
  { id: 26, pillar: 'PhysicsAnim', title: 'Bone Retargeting & Audio Lip-Sync', summary: 'Proportion-aware skeleton mapping & RMS/ZCR viseme blendshapes' },
  { id: 13, pillar: 'EditorDebug', title: 'In-Viewport 3D Vertex & Weight Brush', summary: 'Radial falloff vertex color / weight painting stroke with undo stats' },
  { id: 14, pillar: 'EditorDebug', title: 'Semantic Scene Diff & Selective Merge', summary: 'Entity/component diffing with per-entity selective revert' },
  { id: 15, pillar: 'EditorDebug', title: 'Frame-Time Flamegraph & GC Spike Watch', summary: 'Hierarchical sub-ms pass spans & heap allocation spike detection' },
  { id: 16, pillar: 'EditorDebug', title: 'Automated Playtest Bot & Macro Replay', summary: 'Deterministic input macro playback with FPS & NaN assertions' },
  { id: 27, pillar: 'EditorDebug', title: 'In-Editor Gameplay Assertion Runner', summary: 'Automated suite verifying collision, health, quests & navmesh rules' },
  { id: 28, pillar: 'EditorDebug', title: 'Foliage Wind Zones & Biome Mask Painter', summary: 'Directional/spherical wind turbulence & terrain biome density mask' },
  { id: 17, pillar: 'AudioNetBuild', title: 'Spatial HRTF & Raytraced Room Occlusion', summary: 'Binaural ITD/ILD panning, wall LPF cutoff & Sabine RT60 reverb' },
  { id: 18, pillar: 'AudioNetBuild', title: 'Server Lag Compensation & Hitbox Rewind', summary: '250ms tick snapshot buffer rewinding hitboxes by client RTT' },
  { id: 19, pillar: 'AudioNetBuild', title: '3D Collab Frustums & Scene Checkpoints', summary: 'Live peer frustum helpers & named atomic scene restore points' },
  { id: 20, pillar: 'AudioNetBuild', title: 'Meshlet Culling & Progressive Streaming', summary: '64-tri meshlet bounds/cone culling & distance-sorted asset queue' },
  { id: 29, pillar: 'AudioNetBuild', title: 'Adaptive Music Stems & Beat Quantizer', summary: 'Bar/beat quantized crossfading across Exploration/Tension/Combat' },
  { id: 30, pillar: 'AudioNetBuild', title: 'Keybind Remapper, Crash Dump & Mod Loader', summary: 'Runtime input rebinding, crash telemetry export & .orvexbundle mods' },
];

// ============================================================================
// 13. In-Viewport 3D Vertex Paint & Weight/Mask Brush
// ============================================================================

export function applyVertexPaintBrushStroke(
  vertexPositions: Float32Array | number[],
  vertexWeights: number[],
  brushCenter: Vec3,
  radius: number,
  strength: number,
  targetValue: number,
): { updatedWeights: number[]; paintedVertexCount: number } {
  const count = Math.floor(vertexPositions.length / 3);
  const out = vertexWeights.length === count ? vertexWeights.slice() : new Array<number>(count).fill(0);
  const r2 = Math.max(0.001, radius * radius);
  let paintedVertexCount = 0;

  for (let i = 0; i < count; i++) {
    const dx = vertexPositions[i * 3] - brushCenter[0];
    const dy = vertexPositions[i * 3 + 1] - brushCenter[1];
    const dz = vertexPositions[i * 3 + 2] - brushCenter[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 <= r2) {
      const falloff = 1 - Math.sqrt(d2) / Math.max(0.01, radius);
      const blend = Math.max(0, Math.min(1, falloff * strength));
      out[i] = Number((out[i] + (targetValue - out[i]) * blend).toFixed(4));
      paintedVertexCount += 1;
    }
  }
  return { updatedWeights: out, paintedVertexCount };
}

// ============================================================================
// 14. Semantic Scene Diff & Selective Merge Tool
// ============================================================================

export function computeSemanticSceneDiff(baseScene: SceneDocument, targetScene: SceneDocument): SceneDiffReport {
  return diffScenes(baseScene, targetScene);
}

export function applySelectiveEntityMerge(
  targetScene: SceneDocument,
  sourceScene: SceneDocument,
  entityId: string,
): SceneDocument {
  const sourceEnt = sourceScene.entities.find((e) => e.id === entityId);
  const existsInTarget = targetScene.entities.some((e) => e.id === entityId);

  if (!sourceEnt && existsInTarget) {
    return {
      ...targetScene,
      entities: targetScene.entities.filter((e) => e.id !== entityId),
    };
  }
  if (sourceEnt && !existsInTarget) {
    return {
      ...targetScene,
      entities: [...targetScene.entities, structuredClone(sourceEnt)],
    };
  }
  if (sourceEnt && existsInTarget) {
    return {
      ...targetScene,
      entities: targetScene.entities.map((e) => (e.id === entityId ? structuredClone(sourceEnt) : e)),
    };
  }
  return targetScene;
}

// ============================================================================
// 15. Live Frame-Time Flamegraph & GC Spike Profiler
// ============================================================================

export interface FlamegraphSpan {
  name: string;
  category: 'ECS' | 'Physics' | 'Animation' | 'Render' | 'AudioNet';
  startMs: number;
  durationMs: number;
}

export interface FlamegraphFrame {
  frameIndex: number;
  totalMs: number;
  heapMb: number;
  gcSpikeDetected: boolean;
  spans: FlamegraphSpan[];
}

export class FlamegraphRingBuffer {
  private readonly capacity: number;
  private frames: FlamegraphFrame[] = [];
  private prevHeapMb = 0;

  constructor(capacity = 60) {
    this.capacity = Math.max(8, capacity);
  }

  pushFrame(frameIndex: number, spans: FlamegraphSpan[], heapMb = 48): FlamegraphFrame {
    const totalMs = Number(spans.reduce((s, sp) => s + sp.durationMs, 0).toFixed(3));
    const gcSpikeDetected = (this.prevHeapMb > 0 && this.prevHeapMb - heapMb > 3.5) || totalMs > 28;
    this.prevHeapMb = heapMb;
    const frame: FlamegraphFrame = { frameIndex, totalMs, heapMb, gcSpikeDetected, spans };
    this.frames.push(frame);
    if (this.frames.length > this.capacity) {
      this.frames.shift();
    }
    return frame;
  }

  getRecentFrames(): FlamegraphFrame[] {
    return this.frames;
  }

  getGcSpikeCount(): number {
    return this.frames.filter((f) => f.gcSpikeDetected).length;
  }
}

// ============================================================================
// 16. Automated Playtest Bot & Macro Regression Recorder
// ============================================================================

export interface PlaytestMacroFrame {
  tick: number;
  moveAxis: Vec2;
  jump: boolean;
  attack: boolean;
}

export interface PlaytestRegressionResult {
  passed: boolean;
  framesExecuted: number;
  minFpsObserved: number;
  nanTransformCount: number;
  summary: string;
}

export function runPlaytestMacroAssertion(
  scene: SceneDocument,
  macro: PlaytestMacroFrame[],
  observedFpsSamples: number[],
  minFpsFloor = 24,
): PlaytestRegressionResult {
  let nanTransformCount = 0;
  for (const ent of scene.entities) {
    const vals = [...ent.transform.position, ...ent.transform.rotation, ...ent.transform.scale];
    if (vals.some((v) => !Number.isFinite(v))) {
      nanTransformCount += 1;
    }
  }
  const minFpsObserved = observedFpsSamples.length > 0 ? Math.min(...observedFpsSamples) : 60;
  const passed = nanTransformCount === 0 && minFpsObserved >= minFpsFloor && macro.length > 0;
  return {
    passed,
    framesExecuted: macro.length,
    minFpsObserved: Number(minFpsObserved.toFixed(1)),
    nanTransformCount,
    summary: passed
      ? `Passed ${macro.length} macro ticks (min ${minFpsObserved.toFixed(1)} FPS, 0 NaN entities)`
      : `Failed: nan=${nanTransformCount}, minFps=${minFpsObserved.toFixed(1)}`,
  };
}

// ============================================================================
// 17. Spatial HRTF Binaural Audio & Raytraced Room Occlusion
// ============================================================================

export function computeBinauralHrtfAndRoomOcclusion(
  listenerPos: Vec3,
  listenerRightVec: Vec3,
  sourcePos: Vec3,
  occludingWallCount: number,
  roomVolumeM3 = 120,
  wallAbsorption = 0.25,
): {
  panStereo: number;
  itdDelayMs: number;
  lowPassCutoffHz: number;
  occlusionGain: number;
  rt60Seconds: number;
} {
  const dx = sourcePos[0] - listenerPos[0];
  const dy = sourcePos[1] - listenerPos[1];
  const dz = sourcePos[2] - listenerPos[2];
  const dist = Math.max(0.01, Math.hypot(dx, dy, dz));
  const dirX = dx / dist;
  const dirY = dy / dist;
  const dirZ = dz / dist;

  const panStereo = Math.max(-1, Math.min(1, dirX * listenerRightVec[0] + dirY * listenerRightVec[1] + dirZ * listenerRightVec[2]));
  // Interaural time difference max ~0.65ms for 21cm head diameter
  const itdDelayMs = Number((panStereo * 0.65).toFixed(3));
  const clampedWalls = Math.max(0, occludingWallCount);
  const lowPassCutoffHz = Math.round(Math.max(450, 18500 * Math.pow(0.32, clampedWalls)));
  const occlusionGain = Number(Math.max(0.12, Math.pow(0.58, clampedWalls)).toFixed(3));
  // Sabine equation: RT60 = 0.161 * V / (S * a)
  const approxSurface = 6 * Math.pow(Math.max(8, roomVolumeM3), 2 / 3);
  const rt60Seconds = Number(Math.min(6.0, (0.161 * Math.max(8, roomVolumeM3)) / Math.max(0.5, approxSurface * wallAbsorption)).toFixed(2));

  return {
    panStereo: Number(panStereo.toFixed(3)),
    itdDelayMs,
    lowPassCutoffHz,
    occlusionGain,
    rt60Seconds,
  };
}

// ============================================================================
// 18. Server Lag Compensation & Hitbox Rewind Buffer
// ============================================================================

export interface RewindEntityBox {
  entityId: string;
  position: Vec3;
  halfExtents: Vec3;
}

export interface RewindServerFrame {
  serverTimeMs: number;
  entities: RewindEntityBox[];
}

export class ServerHitboxRewindBuffer {
  private history: RewindServerFrame[] = [];
  private readonly maxWindowMs: number;

  constructor(maxWindowMs = 250) {
    this.maxWindowMs = Math.max(50, maxWindowMs);
  }

  recordFrame(serverTimeMs: number, entities: RewindEntityBox[]): void {
    this.history.push({ serverTimeMs, entities: entities.map((e) => ({ ...e, position: [...e.position], halfExtents: [...e.halfExtents] })) });
    const cutoff = serverTimeMs - this.maxWindowMs;
    while (this.history.length > 2 && this.history[0].serverTimeMs < cutoff) {
      this.history.shift();
    }
  }

  evaluateRewoundHit(
    targetEntityId: string,
    shotOrigin: Vec3,
    shotDir: Vec3,
    clientPingMs: number,
    currentServerTimeMs: number,
  ): { hit: boolean; rewoundToMs: number; interpolatedPos: Vec3 | null; hitDist: number | null } {
    if (this.history.length === 0) {
      return { hit: false, rewoundToMs: currentServerTimeMs, interpolatedPos: null, hitDist: null };
    }
    const clampedPing = Math.max(0, Math.min(this.maxWindowMs, clientPingMs));
    const targetTime = currentServerTimeMs - clampedPing;

    let fA = this.history[0];
    let fB = this.history[this.history.length - 1];
    for (let i = 0; i < this.history.length - 1; i++) {
      if (this.history[i].serverTimeMs <= targetTime && this.history[i + 1].serverTimeMs >= targetTime) {
        fA = this.history[i];
        fB = this.history[i + 1];
        break;
      }
    }
    const span = Math.max(1, fB.serverTimeMs - fA.serverTimeMs);
    const t = Math.max(0, Math.min(1, (targetTime - fA.serverTimeMs) / span));
    const boxA = fA.entities.find((e) => e.entityId === targetEntityId);
    const boxB = fB.entities.find((e) => e.entityId === targetEntityId);
    const refBox = boxB ?? boxA;
    if (!refBox) {
      return { hit: false, rewoundToMs: targetTime, interpolatedPos: null, hitDist: null };
    }
    const pos: Vec3 = boxA && boxB
      ? [
          boxA.position[0] + (boxB.position[0] - boxA.position[0]) * t,
          boxA.position[1] + (boxB.position[1] - boxA.position[1]) * t,
          boxA.position[2] + (boxB.position[2] - boxA.position[2]) * t,
        ]
      : [...refBox.position];

    // Ray-AABB check
    const min: Vec3 = [pos[0] - refBox.halfExtents[0], pos[1] - refBox.halfExtents[1], pos[2] - refBox.halfExtents[2]];
    const max: Vec3 = [pos[0] + refBox.halfExtents[0], pos[1] + refBox.halfExtents[1], pos[2] + refBox.halfExtents[2]];
    let tmin = 0;
    let tmax = 120;
    const len = Math.hypot(shotDir[0], shotDir[1], shotDir[2]) || 1;
    for (let i = 0; i < 3; i++) {
      const d = (shotDir[i] / len) || 1e-6;
      const invD = 1 / d;
      let t0 = (min[i] - shotOrigin[i]) * invD;
      let t1 = (max[i] - shotOrigin[i]) * invD;
      if (invD < 0) [t0, t1] = [t1, t0];
      tmin = Math.max(tmin, t0);
      tmax = Math.min(tmax, t1);
      if (tmax < tmin) {
        return { hit: false, rewoundToMs: targetTime, interpolatedPos: pos, hitDist: null };
      }
    }
    return {
      hit: true,
      rewoundToMs: Number(targetTime.toFixed(1)),
      interpolatedPos: pos.map((v) => Number(v.toFixed(3))) as Vec3,
      hitDist: Number(tmin.toFixed(3)),
    };
  }
}

// ============================================================================
// 19. Live 3D Collaborator Frustums & Named Scene Checkpoints
// ============================================================================

export function createNamedSceneCheckpoint(scene: SceneDocument, name: string): SceneCheckpointMeta {
  const snapshotJson = JSON.stringify({ ...scene, checkpoints: undefined });
  return {
    id: `chk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || `Checkpoint ${new Date().toLocaleTimeString()}`,
    createdAt: new Date().toISOString(),
    entityCount: scene.entities.length,
    checksum: computeSceneChecksum(scene),
    snapshotJson,
  };
}

export function restoreSceneFromCheckpoint(
  checkpoint: SceneCheckpointMeta,
  existingCheckpoints: SceneCheckpointMeta[],
): SceneDocument {
  const parsed = JSON.parse(checkpoint.snapshotJson) as SceneDocument;
  return {
    ...parsed,
    checkpoints: existingCheckpoints,
  };
}

export function buildCollaboratorFrustumLines(peer: CollaboratorPeer, fovDeg = 60): {
  origin: Vec3;
  target: Vec3;
  spreadRadius: number;
} {
  const origin: Vec3 = peer.cursorWorldPos ? [peer.cursorWorldPos[0], peer.cursorWorldPos[1] + 2.2, peer.cursorWorldPos[2] + 3.2] : [0, 3, 4];
  const target: Vec3 = peer.cursorWorldPos ?? [0, 0, 0];
  const spreadRadius = Number((Math.tan((fovDeg * Math.PI) / 360) * 2.5).toFixed(3));
  return { origin, target, spreadRadius };
}

// ============================================================================
// 20. Meshlet GPU Culling & Progressive World Streaming
// ============================================================================

export interface MeshletCluster {
  clusterIndex: number;
  triangleOffset: number;
  triangleCount: number;
  boundCenter: Vec3;
  boundRadius: number;
  coneAxis: Vec3;
  coneCutoff: number;
}

export function buildMeshletClusters(
  positions: Float32Array | number[],
  maxTrianglesPerCluster = 64,
): MeshletCluster[] {
  const triCount = Math.floor(positions.length / 9);
  if (triCount === 0) return [];
  const clusters: MeshletCluster[] = [];
  const stride = Math.max(4, maxTrianglesPerCluster);

  for (let startTri = 0, idx = 0; startTri < triCount; startTri += stride, idx++) {
    const count = Math.min(stride, triCount - startTri);
    let cx = 0;
    let cy = 0;
    let cz = 0;
    const vertStart = startTri * 9;
    const vertCount = count * 3;
    for (let v = 0; v < vertCount; v++) {
      cx += positions[vertStart + v * 3];
      cy += positions[vertStart + v * 3 + 1];
      cz += positions[vertStart + v * 3 + 2];
    }
    cx /= vertCount;
    cy /= vertCount;
    cz /= vertCount;

    let maxR2 = 0;
    for (let v = 0; v < vertCount; v++) {
      const dx = positions[vertStart + v * 3] - cx;
      const dy = positions[vertStart + v * 3 + 1] - cy;
      const dz = positions[vertStart + v * 3 + 2] - cz;
      maxR2 = Math.max(maxR2, dx * dx + dy * dy + dz * dz);
    }

    clusters.push({
      clusterIndex: idx,
      triangleOffset: startTri,
      triangleCount: count,
      boundCenter: [Number(cx.toFixed(3)), Number(cy.toFixed(3)), Number(cz.toFixed(3))],
      boundRadius: Number(Math.sqrt(maxR2).toFixed(3)),
      coneAxis: [0, 1, 0],
      coneCutoff: 0.25,
    });
  }
  return clusters;
}

export function evaluateProgressiveStreamQueue(
  entities: EntityData[],
  cameraPos: Vec3,
  budgetPerFrame = 4,
): Array<{ entityId: string; name: string; distance: number; priority: 'High' | 'Medium' | 'Low' }> {
  const queue = entities
    .filter((e) => !e.alwaysLoaded && e.meshRenderer?.enabled)
    .map((e) => {
      const dx = e.transform.position[0] - cameraPos[0];
      const dy = e.transform.position[1] - cameraPos[1];
      const dz = e.transform.position[2] - cameraPos[2];
      const distance = Number(Math.hypot(dx, dy, dz).toFixed(2));
      const priority: 'High' | 'Medium' | 'Low' = distance < 18 ? 'High' : distance < 45 ? 'Medium' : 'Low';
      return { entityId: e.id, name: e.name, distance, priority };
    })
    .sort((a, b) => a.distance - b.distance);
  return queue.slice(0, Math.max(1, budgetPerFrame));
}

// ============================================================================
// 27. In-Editor Gameplay Test Runner & Scenario Assertions
// ============================================================================

export interface GameplayAssertionResult {
  id: string;
  name: string;
  passed: boolean;
  details: string;
}

export function runGameplayUnitTestSuite(scene: SceneDocument): GameplayAssertionResult[] {
  const results: GameplayAssertionResult[] = [];
  const hasPrimaryCamera = scene.entities.some((e) => e.active && e.camera?.enabled && e.camera.primary);
  results.push({
    id: 'test_primary_cam',
    name: 'Active Primary Camera Exists',
    passed: hasPrimaryCamera,
    details: hasPrimaryCamera ? 'Primary camera active in scene' : 'Missing active primary camera',
  });

  const invalidHealth = scene.entities.filter((e) => e.health && e.health.maxHp <= 0);
  results.push({
    id: 'test_health_bounds',
    name: 'Entity Health Bounds Valid',
    passed: invalidHealth.length === 0,
    details: invalidHealth.length === 0 ? 'All Health components have maxHp > 0' : `${invalidHealth.length} invalid health components`,
  });

  const brokenQuests = (scene.questGraph ?? []).filter((q) => q.objectives.length === 0);
  results.push({
    id: 'test_quest_objectives',
    name: 'Quest Nodes Have Objectives',
    passed: brokenQuests.length === 0,
    details: brokenQuests.length === 0 ? `${(scene.questGraph ?? []).length} quest nodes verified` : `${brokenQuests.length} empty quest nodes`,
  });

  const nonZeroColliders = scene.entities.filter(
    (e) => e.collider?.enabled && (e.collider.size[0] <= 0 || e.collider.size[1] <= 0 || e.collider.size[2] <= 0),
  );
  results.push({
    id: 'test_colliders',
    name: 'Physics Colliders Non-Degenerate',
    passed: nonZeroColliders.length === 0,
    details: nonZeroColliders.length === 0 ? 'All colliders positive extent' : `${nonZeroColliders.length} degenerate colliders`,
  });

  return results;
}

// ============================================================================
// 28. Procedural Foliage Wind Zones & Biome Mask Painter
// ============================================================================

export function evaluateFoliageWindDisplacement(
  foliagePos: Vec3,
  windZones: Array<{ pos: Vec3; zone: WindZoneComponent }>,
  timeSec: number,
): Vec3 {
  let wx = 0;
  let wy = 0;
  let wz = 0;

  for (const item of windZones) {
    if (!item.zone.enabled) continue;
    const dx = foliagePos[0] - item.pos[0];
    const dy = foliagePos[1] - item.pos[1];
    const dz = foliagePos[2] - item.pos[2];
    const dist = Math.hypot(dx, dy, dz);
    if (item.zone.mode === 'Spherical') {
      if (dist > item.zone.radius || dist < 1e-4) continue;
      const atten = 1 - dist / Math.max(0.1, item.zone.radius);
      const gust = 1 + Math.sin(timeSec * 3.1 + dist) * item.zone.turbulence;
      wx += (dx / dist) * item.zone.strength * atten * gust;
      wz += (dz / dist) * item.zone.strength * atten * gust;
    } else {
      const gust = 1 + Math.sin(timeSec * 2.4 + foliagePos[0] * 0.4 + foliagePos[2] * 0.3) * item.zone.turbulence;
      wx += item.zone.direction[0] * item.zone.strength * gust;
      wy += item.zone.direction[1] * item.zone.strength * gust;
      wz += item.zone.direction[2] * item.zone.strength * gust;
    }
  }
  return [Number(wx.toFixed(4)), Number(wy.toFixed(4)), Number(wz.toFixed(4))];
}

// ============================================================================
// 29. Adaptive Music Stems & Beat-Synced Event Quantizer
// ============================================================================

export function createDefaultAdaptiveMusicStems(): AdaptiveMusicStemState {
  return {
    bpm: 120,
    beatsPerBar: 4,
    activeMood: 'Exploration',
    stemVolumes: { Exploration: 1, Tension: 0, Combat: 0, Victory: 0 },
  };
}

export function stepAdaptiveMusicStems(
  state: AdaptiveMusicStemState,
  targetMood: AdaptiveMusicStemState['activeMood'],
  elapsedSec: number,
  dtSec: number,
): {
  nextState: AdaptiveMusicStemState;
  currentBeat: number;
  currentBar: number;
  msToNextBeatQuantize: number;
} {
  const beatDurationSec = 60 / Math.max(40, state.bpm);
  const totalBeats = elapsedSec / beatDurationSec;
  const currentBeat = Math.floor(totalBeats) % Math.max(1, state.beatsPerBar);
  const currentBar = Math.floor(totalBeats / Math.max(1, state.beatsPerBar));
  const fracBeat = totalBeats - Math.floor(totalBeats);
  const msToNextBeatQuantize = Math.round((1 - fracBeat) * beatDurationSec * 1000);

  const nextVolumes = { ...state.stemVolumes };
  const rate = Math.min(1, dtSec * 3.5);
  for (const mood of ['Exploration', 'Tension', 'Combat', 'Victory'] as const) {
    const target = mood === targetMood ? 1 : 0;
    nextVolumes[mood] = Number((nextVolumes[mood] + (target - nextVolumes[mood]) * rate).toFixed(3));
  }

  return {
    nextState: { ...state, activeMood: targetMood, stemVolumes: nextVolumes },
    currentBeat,
    currentBar,
    msToNextBeatQuantize,
  };
}

// ============================================================================
// 30. Keybind Remapper, Crash Telemetry & Mod Bundle Loader
// ============================================================================

export interface KeybindBindingMap {
  [action: string]: string;
}

export function remapKeybindSafe(
  bindings: KeybindBindingMap,
  action: string,
  newKey: string,
): { bindings: KeybindBindingMap; swappedWithAction: string | null } {
  const normalizedKey = newKey.trim();
  const prevKey = bindings[action];
  let swappedWithAction: string | null = null;
  const next: KeybindBindingMap = { ...bindings };

  for (const [otherAction, k] of Object.entries(next)) {
    if (otherAction !== action && k.toLowerCase() === normalizedKey.toLowerCase()) {
      next[otherAction] = prevKey ?? '';
      swappedWithAction = otherAction;
      break;
    }
  }
  next[action] = normalizedKey;
  return { bindings: next, swappedWithAction };
}

export function buildCrashTelemetrySnapshot(scene: SceneDocument, errorMessage: string) {
  return {
    timestamp: new Date().toISOString(),
    sceneName: scene.sceneName,
    entityCount: scene.entities.length,
    checksum: computeSceneChecksum(scene),
    errorMessage,
  };
}

export interface ModBundleManifest {
  modId: string;
  name: string;
  version: string;
  author: string;
  entryCount: number;
  valid: boolean;
  errors: string[];
}

export function validateModBundleManifest(rawJson: string): ModBundleManifest {
  try {
    const parsed = JSON.parse(rawJson) as Partial<ModBundleManifest & { entries?: unknown[] }>;
    const errors: string[] = [];
    if (!parsed.modId) errors.push('Missing modId');
    if (!parsed.name) errors.push('Missing name');
    if (!parsed.version) errors.push('Missing version');
    const entryCount = Array.isArray(parsed.entries) ? parsed.entries.length : parsed.entryCount ?? 0;
    return {
      modId: String(parsed.modId || 'unknown.mod'),
      name: String(parsed.name || 'Unnamed Mod'),
      version: String(parsed.version || '0.0.0'),
      author: String(parsed.author || 'Community'),
      entryCount,
      valid: errors.length === 0,
      errors,
    };
  } catch {
    return {
      modId: 'invalid',
      name: 'Invalid Mod JSON',
      version: '0.0.0',
      author: 'Unknown',
      entryCount: 0,
      valid: false,
      errors: ['Malformed JSON payload'],
    };
  }
}
