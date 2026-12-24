import RAPIER from '@dimforge/rapier3d-compat';
import { clampEnvironmentSettings, evaluateEnvironment, evaluateWaterHeight } from '../graphics/environment';
import {
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  isTerrainHoleAt,
  sampleHeightmapBilinear,
} from '../world/terrainBrush';
import { EntityData, PhysicsDebugTelemetry, SceneDocument, Vec3 } from '../core/types';

let rapierInitPromise: Promise<boolean> | null = null;
let rapierInitialized = false;

export async function initRapierPhysics(): Promise<boolean> {
  if (rapierInitialized) return true;
  if (!rapierInitPromise) {
    rapierInitPromise = (async () => {
      try {
        await RAPIER.init();
        rapierInitialized = true;
        return true;
      } catch {
        return false;
      }
    })();
  }
  return rapierInitPromise;
}

export function isRapierReady(): boolean {
  return rapierInitialized;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

function hashNumericArray(arr?: readonly number[]): string {
  if (!arr || arr.length === 0) return '0';
  let h = 2166136261;
  for (let i = 0; i < arr.length; i++) {
    const q = Math.round(arr[i] * 1000);
    h ^= q & 0xffff;
    h = Math.imul(h, 16777619);
  }
  return `${arr.length}:${h >>> 0}`;
}

function eulerDegToQuat(rot: Vec3): { x: number; y: number; z: number; w: number } {
  const hx = rot[0] * DEG2RAD * 0.5;
  const hy = rot[1] * DEG2RAD * 0.5;
  const hz = rot[2] * DEG2RAD * 0.5;
  const cx = Math.cos(hx);
  const sx = Math.sin(hx);
  const cy = Math.cos(hy);
  const sy = Math.sin(hy);
  const cz = Math.cos(hz);
  const sz = Math.sin(hz);
  // XYZ Euler order
  return {
    x: sx * cy * cz + cx * sy * sz,
    y: cx * sy * cz - sx * cy * sz,
    z: cx * cy * sz + sx * sy * cz,
    w: cx * cy * cz - sx * sy * sz,
  };
}

function quatToEulerDeg(q: { x: number; y: number; z: number; w: number }): Vec3 {
  const { x, y, z, w } = q;
  const m11 = 1 - 2 * (y * y + z * z);
  const m12 = 2 * (x * y - z * w);
  const m13 = 2 * (x * z + y * w);
  const m22 = 1 - 2 * (x * x + z * z);
  const m23 = 2 * (y * z - x * w);
  const m32 = 2 * (y * z + x * w);
  const m33 = 1 - 2 * (x * x + y * y);

  const sy = clamp(m13, -1, 1);
  const ry = Math.asin(sy);
  let rx = 0;
  let rz = 0;
  if (Math.abs(sy) < 0.99999) {
    rx = Math.atan2(-m23, m33);
    rz = Math.atan2(-m12, m11);
  } else {
    rx = Math.atan2(m32, m22);
    rz = 0;
  }
  const cleanZero = (deg: number) => (Math.abs(deg) < 1e-4 ? 0 : deg);
  return [cleanZero(rx * RAD2DEG), cleanZero(ry * RAD2DEG), cleanZero(rz * RAD2DEG)];
}

function eulerDegToMat3(rot: Vec3): [number, number, number, number, number, number, number, number, number] {
  const rx = rot[0] * DEG2RAD;
  const ry = rot[1] * DEG2RAD;
  const rz = rot[2] * DEG2RAD;
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  // Standard intrinsic XYZ rotation matrix R = Rx * Ry * Rz
  return [
    cy * cz,
    -cy * sz,
    sy,
    cx * sz + cz * sx * sy,
    cx * cz - sx * sy * sz,
    -cy * sx,
    sx * sz - cx * cz * sy,
    cz * sx + cx * sy * sz,
    cx * cy,
  ];
}

function mulMat3Vec(m: readonly number[], v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

function mulMat3TransposeVec(m: readonly number[], v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
  ];
}

export interface RaycastHit {
  hit: boolean;
  entityId: string | null;
  entityName: string;
  distance: number;
  point: Vec3;
  normal: Vec3;
}

export interface CollisionEvent {
  entityAId: string;
  entityAName: string;
  entityBId: string;
  entityBName: string;
  isTrigger: boolean;
  normal: Vec3;
  relativeSpeed: number;
}

export interface PhysicsDebugContact {
  point: Vec3;
  normal: Vec3;
  impulse: number;
  isTrigger?: boolean;
}

export interface PhysicsDebugVelocity {
  entityId: string;
  position: Vec3;
  velocity: Vec3;
  sleeping: boolean;
}

export interface ClothParticle {
  position: Vec3;
  previousPosition: Vec3;
  pinned: boolean;
}

export interface ClothSimMesh {
  width: number;
  height: number;
  spacing: number;
  particles: ClothParticle[];
  indices: number[];
}

export interface PhysicsParticle {
  position: Vec3;
  velocity: Vec3;
  age: number;
  lifetime: number;
  size: number;
  startSize: number;
  endSize: number;
  color: [number, number, number, number];
  trail?: Vec3[];
}

export interface ParticlePoolState {
  accumulator: number;
  burstFired: boolean;
  particles: PhysicsParticle[];
  subSpawnQueue: Array<{ position: Vec3; velocity: Vec3 }>;
}

interface AabbBounds {
  min: Vec3;
  max: Vec3;
  center: Vec3;
  half: Vec3;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function sampleTerrainLocalHeight(nx: number, nz: number): number {
  const distSq = nx * nx + nz * nz;
  if (distSq > 1.25) return -0.35;
  // Gentle buildable valley near center (nx,nz ~ 0) rising into rolling coastal ridges
  const radialBowl = Math.min(1.0, distSq * 1.45);
  const ridge =
    Math.sin(nx * 4.2 + 0.5) * Math.cos(nz * 2.8) * 0.85 +
    Math.cos((nx - nz) * 3.0) * 0.55;
  const edgeFade = Math.max(0, 1 - distSq * 0.78);
  return Math.max(-0.15, (ridge * 0.75 + 0.95) * radialBowl * edgeFade);
}

export function terrainHeightAt(x: number, z: number, scene?: SceneDocument): number {
  if (!scene) {
    // Generic normalized tile height fallback around origin when queried standalone
    return sampleTerrainLocalHeight(x / 12, z / 12);
  }
  let bestY = -Infinity;
  for (const entity of scene.entities) {
    if (!entity.active) continue;
    if (entity.meshRenderer?.enabled && entity.meshRenderer.meshType === 'Terrain') {
      const sx = Math.max(0.5, entity.transform.scale[0] * 0.5);
      const sz = Math.max(0.5, entity.transform.scale[2] * 0.5);
      const nx = (x - entity.transform.position[0]) / sx;
      const nz = (z - entity.transform.position[2]) / sz;
      if (Math.abs(nx) <= 1.0 && Math.abs(nz) <= 1.0) {
        const normU = nx * 0.5 + 0.5;
        const normV = nz * 0.5 + 0.5;
        if (!isTerrainHoleAt(entity.meshRenderer.terrainHoles, TERRAIN_SEG_X, TERRAIN_SEG_Z, normU, normV)) {
          const hm = entity.meshRenderer.heightmapData;
          const localH =
            hm && hm.length === (TERRAIN_SEG_X + 1) * (TERRAIN_SEG_Z + 1)
              ? sampleHeightmapBilinear(hm, TERRAIN_SEG_X, TERRAIN_SEG_Z, normU, normV)
              : sampleTerrainLocalHeight(nx, nz);
          const y = entity.transform.position[1] + localH * entity.transform.scale[1];
          if (y > bestY) bestY = y;
        }
      }
    }
    if (
      entity.collider?.enabled &&
      !entity.collider.isTrigger &&
      entity.meshRenderer?.meshType !== 'Terrain' &&
      (!entity.rigidbody?.enabled || entity.rigidbody.bodyType === 'Static')
    ) {
      const bounds = computeColliderBounds(entity);
      if (x >= bounds.min[0] && x <= bounds.max[0] && z >= bounds.min[2] && z <= bounds.max[2]) {
        if (bounds.max[1] > bestY) bestY = bounds.max[1];
      }
    }
  }
  return bestY > -Infinity ? bestY : 0;
}

function computeColliderBounds(entity: EntityData): AabbBounds {
  const col = entity.collider!;
  const pos = entity.transform.position;
  const scl = entity.transform.scale;
  const center: Vec3 = [
    pos[0] + col.center[0] * scl[0],
    pos[1] + col.center[1] * scl[1],
    pos[2] + col.center[2] * scl[2],
  ];

  let half: Vec3;
  if (col.shape === 'Sphere') {
    const r = Math.max(0.05, col.radius * Math.max(scl[0], scl[1], scl[2]));
    half = [r, r, r];
  } else if (col.shape === 'Capsule') {
    const rxz = Math.max(0.05, col.radius * Math.max(scl[0], scl[2]));
    const hy = Math.max(rxz, col.height * 0.5 * scl[1]);
    half = [rxz, hy, rxz];
  } else {
    half = [
      Math.max(0.05, col.size[0] * 0.5 * scl[0]),
      Math.max(0.05, col.size[1] * 0.5 * scl[1]),
      Math.max(0.05, col.size[2] * 0.5 * scl[2]),
    ];
  }

  return {
    min: [center[0] - half[0], center[1] - half[1], center[2] - half[2]],
    max: [center[0] + half[0], center[1] + half[1], center[2] + half[2]],
    center,
    half,
  };
}

function canLayersCollide(a?: EntityData['collider'], b?: EntityData['collider']): boolean {
  const layerA = Math.max(0, Math.min(15, Math.round(a?.layer ?? 0)));
  const layerB = Math.max(0, Math.min(15, Math.round(b?.layer ?? 0)));
  const maskA = a?.collisionMask ?? 0xffff;
  const maskB = b?.collisionMask ?? 0xffff;
  return ((maskA & (1 << layerB)) !== 0) && ((maskB & (1 << layerA)) !== 0);
}

interface RapierEntityBinding {
  entityId: string;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  signature: string;
  lastLinvel: Vec3;
  lastAngvel: Vec3;
  lastPosition: Vec3;
  lastRotation: Vec3;
}

export class PhysicsWorld {
  private gravity: Vec3 = [0, -9.81, 0];
  private activeOverlapPairs = new Set<string>();
  private collisionEvents: CollisionEvent[] = [];
  private clothMeshes = new Map<string, ClothSimMesh>();
  private particlePools = new Map<string, ParticlePoolState>();

  private rapierWorld: RAPIER.World | null = null;
  private rapierEventQueue: RAPIER.EventQueue | null = null;
  private rapierBindings = new Map<string, RapierEntityBinding>();
  private colliderHandleToEntityId = new Map<number, string>();
  private rapierJoints = new Map<string, RAPIER.ImpulseJoint>();
  private lastStepTimeMs = 0;
  private lastActiveBodies = 0;
  private lastSleepingBodies = 0;
  private lastStaticColliders = 0;
  private lastContactPairs = 0;
  private lastIslandCount = 0;
  private lastDebugContacts: PhysicsDebugContact[] = [];
  private lastDebugVelocities: PhysicsDebugVelocity[] = [];

  public reset(): void {
    this.activeOverlapPairs.clear();
    this.collisionEvents.length = 0;
    this.clothMeshes.clear();
    this.particlePools.clear();
    this.lastDebugContacts.length = 0;
    this.lastDebugVelocities.length = 0;
    this.lastActiveBodies = 0;
    this.lastSleepingBodies = 0;
    this.lastStaticColliders = 0;
    this.lastContactPairs = 0;
    this.lastIslandCount = 0;
    this.lastStepTimeMs = 0;
    this.disposeRapierWorld();
  }

  private disposeRapierWorld(): void {
    if (this.rapierEventQueue) {
      try { this.rapierEventQueue.free(); } catch { /* ignore */ }
      this.rapierEventQueue = null;
    }
    if (this.rapierWorld) {
      try { this.rapierWorld.free(); } catch { /* ignore */ }
      this.rapierWorld = null;
    }
    this.rapierBindings.clear();
    this.colliderHandleToEntityId.clear();
    this.rapierJoints.clear();
  }

  public getBackendMode(): 'Rapier3D' | 'DeterministicFallback' {
    return rapierInitialized ? 'Rapier3D' : 'DeterministicFallback';
  }

  public setGravity(g: Vec3): void {
    this.gravity = [g[0], g[1], g[2]];
    if (this.rapierWorld) {
      this.rapierWorld.gravity = { x: g[0], y: g[1], z: g[2] };
    }
  }

  public getCollisionEvents(): CollisionEvent[] {
    return this.collisionEvents;
  }

  public getClothMeshes(): Map<string, ClothSimMesh> {
    return this.clothMeshes;
  }

  public getParticlePools(): Map<string, ParticlePoolState> {
    return this.particlePools;
  }

  public getDebugTelemetry(scene?: SceneDocument): {
    stats: PhysicsDebugTelemetry;
    contacts: PhysicsDebugContact[];
    velocities: PhysicsDebugVelocity[];
  } {
    if (scene && this.lastDebugVelocities.length === 0 && this.lastActiveBodies === 0 && this.lastStaticColliders === 0) {
      // Populate static preview stats even while in Edit Mode before Play
      let staticCount = 0;
      let dynCount = 0;
      const vels: PhysicsDebugVelocity[] = [];
      for (const ent of scene.entities) {
        if (!ent.active) continue;
        if (ent.rigidbody?.enabled && ent.rigidbody.bodyType === 'Dynamic') {
          dynCount++;
          const vel: Vec3 = ent.rigidbody.velocity ? [...ent.rigidbody.velocity] as Vec3 : [0, 0, 0];
          vels.push({
            entityId: ent.id,
            position: [...ent.transform.position] as Vec3,
            velocity: vel,
            sleeping: false,
          });
        } else if (ent.collider?.enabled) {
          staticCount++;
        }
      }
      return {
        stats: {
          activeBodies: dynCount,
          sleepingBodies: 0,
          staticColliders: staticCount,
          contactPairs: 0,
          islandCount: dynCount,
          stepTimeMs: Number(this.lastStepTimeMs.toFixed(2)),
        },
        contacts: this.lastDebugContacts,
        velocities: vels,
      };
    }

    return {
      stats: {
        activeBodies: this.lastActiveBodies,
        sleepingBodies: this.lastSleepingBodies,
        staticColliders: this.lastStaticColliders,
        contactPairs: this.lastContactPairs,
        islandCount: this.lastIslandCount,
        stepTimeMs: Number(this.lastStepTimeMs.toFixed(2)),
      },
      contacts: this.lastDebugContacts,
      velocities: this.lastDebugVelocities,
    };
  }

  public step(scene: SceneDocument, fixedDt: number, elapsedTime: number): void {
    if (fixedDt <= 0) return;
    const stepT0 = performance.now();
    this.collisionEvents.length = 0;
    this.lastDebugContacts.length = 0;
    this.lastDebugVelocities.length = 0;
    this.lastContactPairs = 0;

    const envSettings = clampEnvironmentSettings(scene.environment);
    const envState = evaluateEnvironment(envSettings);
    const wind = envState.windVector;
    const water = envSettings.water;

    if (rapierInitialized) {
      this.stepRapier(scene, fixedDt, elapsedTime, wind, water);
      this.stepRaycastVehicles(scene, fixedDt);
      for (const entity of scene.entities) {
        if (!entity.active || !entity.cloth || !entity.cloth.enabled) continue;
        this.stepClothEntity(entity, scene, wind, fixedDt, elapsedTime);
      }
      for (const entity of scene.entities) {
        if (!entity.active || !entity.particleEmitter || !entity.particleEmitter.enabled) continue;
        this.stepParticleEmitter(entity, scene, wind, fixedDt, elapsedTime);
      }
      this.lastStepTimeMs = performance.now() - stepT0;
      return;
    }

    // Fallback deterministic solver when Rapier WASM is not yet initialized
    for (const entity of scene.entities) {
      if (!entity.active || !entity.rigidbody || !entity.rigidbody.enabled) continue;
      const rb = entity.rigidbody;
      rb.previousPosition = [...entity.transform.position] as Vec3;
      rb.previousRotation = [...entity.transform.rotation] as Vec3;

      if (rb.bodyType !== 'Dynamic') continue;
      if (!rb.velocity) rb.velocity = [0, 0, 0];
      if (!rb.angularVelocity) rb.angularVelocity = [0, 0, 0];

      if (rb.useGravity) {
        rb.velocity[0] += this.gravity[0] * fixedDt;
        rb.velocity[1] += this.gravity[1] * fixedDt;
        rb.velocity[2] += this.gravity[2] * fixedDt;
      }

      // Wind aerodynamic drag (only when explicitly enabled on rigidbody or floating in water)
      if (rb.applyWind || (rb.useBuoyancy && water.enabled)) {
        const relWindX = wind[0] - rb.velocity[0];
        const relWindZ = wind[2] - rb.velocity[2];
        const invMass = 1.0 / Math.max(0.05, rb.mass);
        rb.velocity[0] += relWindX * 0.04 * invMass * fixedDt;
        rb.velocity[2] += relWindZ * 0.04 * invMass * fixedDt;
      }

      // Gerstner Water Buoyancy & wave tilt
      if (rb.useBuoyancy && water.enabled) {
        const waveY = evaluateWaterHeight(
          water,
          entity.transform.position[0],
          entity.transform.position[2],
          elapsedTime,
        );
        const halfH = entity.collider?.enabled
          ? Math.max(0.25, entity.collider.size[1] * 0.5 * entity.transform.scale[1])
          : 0.5 * entity.transform.scale[1];
        const bottomY = entity.transform.position[1] - halfH;
        const submersion = clamp((waveY - bottomY) / (halfH * 2.0), 0, 1);
        if (submersion > 0) {
          const density = clamp(rb.buoyancyDensity ?? 0.55, 0.1, 3.0);
          const upForce = (-this.gravity[1] / density) * submersion;
          rb.velocity[1] += upForce * fixedDt;
          // Wind-driven water surface current drift
          rb.velocity[0] += (wind[0] * 0.24 - rb.velocity[0]) * 0.35 * submersion * fixedDt;
          rb.velocity[2] += (wind[2] * 0.24 - rb.velocity[2]) * 0.35 * submersion * fixedDt;
          // Water damping
          const waterDamp = Math.exp(-3.4 * submersion * fixedDt);
          rb.velocity[0] *= waterDamp;
          rb.velocity[1] *= waterDamp;
          rb.velocity[2] *= waterDamp;
          // Slight wave-driven bobbing roll/pitch
          const waveTilt = Math.sin(elapsedTime * 1.9 + entity.transform.position[0]) * 4.5 * submersion;
          entity.transform.rotation[0] = waveTilt;
          entity.transform.rotation[2] = waveTilt * 0.7;
        }
      }

      const damping = Math.exp(-Math.max(0, rb.drag) * fixedDt);
      rb.velocity[0] *= damping;
      rb.velocity[1] *= damping;
      rb.velocity[2] *= damping;

      entity.transform.position[0] += rb.velocity[0] * fixedDt;
      entity.transform.position[1] += rb.velocity[1] * fixedDt;
      entity.transform.position[2] += rb.velocity[2] * fixedDt;

      // Swept Continuous Collision Detection (CCD) in Fallback mode prevents fast bodies tunneling through thin obstacles
      if (rb.ccdEnabled && entity.collider?.enabled && !entity.collider.isTrigger) {
        const prev = rb.previousPosition ?? entity.transform.position;
        const curr = entity.transform.position;
        const segX = curr[0] - prev[0];
        const segY = curr[1] - prev[1];
        const segZ = curr[2] - prev[2];
        const segLen = Math.hypot(segX, segY, segZ);
        if (segLen > 1e-4) {
          const selfHalf = computeColliderBounds(entity).half;
          const invSegX = Math.abs(segX) > 1e-7 ? 1 / segX : 1e8;
          const invSegY = Math.abs(segY) > 1e-7 ? 1 / segY : 1e8;
          const invSegZ = Math.abs(segZ) > 1e-7 ? 1 / segZ : 1e8;
          let earliestT = 1.0001;
          let hitNorm: Vec3 = [0, 1, 0];
          let hitOther: EntityData | null = null;

          for (const other of scene.entities) {
            if (other.id === entity.id || !other.active || !other.collider?.enabled || other.collider.isTrigger) continue;
            if (other.meshRenderer?.meshType === 'WaterPlane') continue;
            if (!canLayersCollide(entity.collider, other.collider)) continue;
            const ob = computeColliderBounds(other);
            const minX = ob.min[0] - selfHalf[0];
            const maxX = ob.max[0] + selfHalf[0];
            const minY = ob.min[1] - selfHalf[1];
            const maxY = ob.max[1] + selfHalf[1];
            const minZ = ob.min[2] - selfHalf[2];
            const maxZ = ob.max[2] + selfHalf[2];

            let t0 = 0;
            let t1 = earliestT;
            let nCandidate: Vec3 = [0, 1, 0];
            let missed = false;
            const mins = [minX, minY, minZ];
            const maxs = [maxX, maxY, maxZ];
            const invs = [invSegX, invSegY, invSegZ];
            const segs = [segX, segY, segZ];
            for (let axis = 0; axis < 3; axis++) {
              if (Math.abs(segs[axis]) < 1e-7) {
                if (prev[axis] < mins[axis] || prev[axis] > maxs[axis]) {
                  missed = true;
                  break;
                }
              } else {
                let a = (mins[axis] - prev[axis]) * invs[axis];
                let b = (maxs[axis] - prev[axis]) * invs[axis];
                let sign = -1;
                if (a > b) {
                  const tmp = a;
                  a = b;
                  b = tmp;
                  sign = 1;
                }
                if (a > t0) {
                  t0 = a;
                  nCandidate = [0, 0, 0];
                  nCandidate[axis] = sign;
                }
                if (b < t1) t1 = b;
                if (t0 > t1) {
                  missed = true;
                  break;
                }
              }
            }
            if (!missed && t0 >= 0 && t0 < earliestT) {
              earliestT = t0;
              hitNorm = nCandidate;
              hitOther = other;
            }
          }

          if (hitOther && earliestT <= 1.0) {
            const safeT = Math.max(0, earliestT - 0.01);
            entity.transform.position = [
              prev[0] + segX * safeT + hitNorm[0] * 0.004,
              prev[1] + segY * safeT + hitNorm[1] * 0.004,
              prev[2] + segZ * safeT + hitNorm[2] * 0.004,
            ];
            const vn =
              rb.velocity[0] * hitNorm[0] +
              rb.velocity[1] * hitNorm[1] +
              rb.velocity[2] * hitNorm[2];
            if (vn < 0) {
              const rest = Math.max(
                entity.collider.material?.restitution ?? 0.25,
                hitOther.collider?.material?.restitution ?? 0.25,
              );
              rb.velocity[0] -= (1 + rest) * vn * hitNorm[0];
              rb.velocity[1] -= (1 + rest) * vn * hitNorm[1];
              rb.velocity[2] -= (1 + rest) * vn * hitNorm[2];
            }
            const pairKey = entity.id < hitOther.id ? `${entity.id}:${hitOther.id}` : `${hitOther.id}:${entity.id}`;
            if (!this.activeOverlapPairs.has(pairKey)) {
              this.activeOverlapPairs.add(pairKey);
              this.collisionEvents.push({
                entityAId: entity.id,
                entityAName: entity.name,
                entityBId: hitOther.id,
                entityBName: hitOther.name,
                isTrigger: false,
                normal: hitNorm,
                relativeSpeed: Math.hypot(rb.velocity[0], rb.velocity[1], rb.velocity[2]),
              });
            }
          }
        }
      }

      const angDamp = Math.exp(-Math.max(0, rb.angularDrag ?? 0.15) * fixedDt);
      rb.angularVelocity[0] *= angDamp;
      rb.angularVelocity[1] *= angDamp;
      rb.angularVelocity[2] *= angDamp;

      const freeze = rb.freezeRotation ?? [false, false, false];
      if (!freeze[0]) entity.transform.rotation[0] += rb.angularVelocity[0] * fixedDt;
      if (!freeze[1]) entity.transform.rotation[1] += rb.angularVelocity[1] * fixedDt;
      if (!freeze[2]) entity.transform.rotation[2] += rb.angularVelocity[2] * fixedDt;
    }

    // 2. Joints & Spring/Distance/Hinge/Fixed/BallSocket Constraints
    for (const entity of scene.entities) {
      if (!entity.active || !entity.joint || !entity.joint.enabled || !entity.rigidbody?.enabled) continue;
      if (entity.rigidbody.bodyType !== 'Dynamic') continue;
      const joint = entity.joint;
      const target = joint.connectedEntityId
        ? scene.entities.find((e) => e.id === joint.connectedEntityId && e.active)
        : undefined;
      if (!target) continue;

      const anchorOffset = joint.anchor ?? [0, 0, 0];
      const tx = target.transform.position[0] + anchorOffset[0];
      const ty = target.transform.position[1] + anchorOffset[1];
      const tz = target.transform.position[2] + anchorOffset[2];
      const dx = tx - entity.transform.position[0];
      const dy = ty - entity.transform.position[1];
      const dz = tz - entity.transform.position[2];
      const dist = Math.hypot(dx, dy, dz);

      if (!entity.rigidbody.velocity) entity.rigidbody.velocity = [0, 0, 0];

      if (joint.jointType === 'Fixed') {
        const rest = Math.max(0, joint.restLength);
        if (dist > 1e-5) {
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;
          const corr = dist - rest;
          entity.transform.position[0] += nx * corr;
          entity.transform.position[1] += ny * corr;
          entity.transform.position[2] += nz * corr;
        }
        entity.transform.rotation = [...target.transform.rotation] as Vec3;
        const tv = target.rigidbody?.velocity ?? [0, 0, 0];
        entity.rigidbody.velocity = [...tv] as Vec3;
        continue;
      }

      // Check breakable joint tension threshold
      const stretch = Math.abs(dist - joint.restLength);
      const relSpeed = target.rigidbody?.velocity
        ? Math.hypot(
            entity.rigidbody.velocity[0] - target.rigidbody.velocity[0],
            entity.rigidbody.velocity[1] - target.rigidbody.velocity[1],
            entity.rigidbody.velocity[2] - target.rigidbody.velocity[2],
          )
        : Math.hypot(entity.rigidbody.velocity[0], entity.rigidbody.velocity[1], entity.rigidbody.velocity[2]);
      if ((joint.breakForce ?? 0) > 0 && stretch * Math.max(10, joint.stiffness) + relSpeed * 12 > joint.breakForce!) {
        joint.enabled = false;
        continue;
      }

      if (dist < 1e-5) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const nz = dz / dist;
      const signedStretch = dist - joint.restLength;

      if (joint.jointType === 'Spring') {
        const accel = (signedStretch * joint.stiffness) / Math.max(0.1, entity.rigidbody.mass);
        entity.rigidbody.velocity[0] += nx * accel * fixedDt;
        entity.rigidbody.velocity[1] += ny * accel * fixedDt;
        entity.rigidbody.velocity[2] += nz * accel * fixedDt;
        const damp = Math.exp(-joint.damping * fixedDt * 0.2);
        entity.rigidbody.velocity[0] *= damp;
        entity.rigidbody.velocity[1] *= damp;
        entity.rigidbody.velocity[2] *= damp;
      } else if (joint.jointType === 'Hinge') {
        const corr = signedStretch * 0.7;
        entity.transform.position[0] += nx * corr;
        entity.transform.position[1] += ny * corr;
        entity.transform.position[2] += nz * corr;
        const axis = joint.axis ?? [0, 1, 0];
        const aLen = Math.max(1e-4, Math.hypot(axis[0], axis[1], axis[2]));
        const ax = axis[0] / aLen;
        const ay = axis[1] / aLen;
        const az = axis[2] / aLen;
        if (!entity.rigidbody.angularVelocity) entity.rigidbody.angularVelocity = [0, 0, 0];
        const av = entity.rigidbody.angularVelocity;
        let proj = av[0] * ax + av[1] * ay + av[2] * az;
        if (typeof joint.motorTargetVelocity === 'number' && Math.abs(joint.motorTargetVelocity) > 1e-4) {
          const targetDegPerSec = joint.motorTargetVelocity * RAD2DEG;
          const maxTorque = Math.max(0.5, joint.motorMaxForce ?? 25);
          proj += clamp(targetDegPerSec - proj, -maxTorque * fixedDt * 4, maxTorque * fixedDt * 4);
        }
        // Enforce angular hinge limits along dominant axis component
        if (
          typeof joint.minAngleDeg === 'number' &&
          typeof joint.maxAngleDeg === 'number' &&
          joint.maxAngleDeg > joint.minAngleDeg
        ) {
          const domAxis = Math.abs(ay) >= Math.abs(ax) && Math.abs(ay) >= Math.abs(az) ? 1 : Math.abs(ax) >= Math.abs(az) ? 0 : 2;
          const curAng = entity.transform.rotation[domAxis];
          if (curAng < joint.minAngleDeg) {
            entity.transform.rotation[domAxis] = joint.minAngleDeg;
            if (proj < 0) proj = 0;
          } else if (curAng > joint.maxAngleDeg) {
            entity.transform.rotation[domAxis] = joint.maxAngleDeg;
            if (proj > 0) proj = 0;
          }
        }
        entity.rigidbody.angularVelocity = [ax * proj, ay * proj, az * proj];
      } else {
        // BallSocket / Distance hard radial projection
        const corr = signedStretch * 0.65;
        entity.transform.position[0] += nx * corr;
        entity.transform.position[1] += ny * corr;
        entity.transform.position[2] += nz * corr;
        const vn =
          entity.rigidbody.velocity[0] * nx +
          entity.rigidbody.velocity[1] * ny +
          entity.rigidbody.velocity[2] * nz;
        if (vn < 0 && signedStretch > 0) {
          entity.rigidbody.velocity[0] -= vn * nx;
          entity.rigidbody.velocity[1] -= vn * ny;
          entity.rigidbody.velocity[2] -= vn * nz;
        }
      }
    }

    // 3. Pairwise Broadphase + Narrowphase Collision Detection & Impulse Response
    const collidables = scene.entities.filter(
      (e) =>
        e.active &&
        e.collider &&
        e.collider.enabled &&
        e.meshRenderer?.meshType !== 'WaterPlane',
    );
    const boundsList = collidables.map((e) => ({ entity: e, bounds: computeColliderBounds(e) }));
    const nextOverlapPairs = new Set<string>();

    for (let i = 0; i < boundsList.length; i++) {
      for (let j = i + 1; j < boundsList.length; j++) {
        const A = boundsList[i];
        const B = boundsList[j];

        const dynA = A.entity.rigidbody?.enabled && A.entity.rigidbody.bodyType === 'Dynamic';
        const dynB = B.entity.rigidbody?.enabled && B.entity.rigidbody.bodyType === 'Dynamic';
        const hasBodyA = Boolean(A.entity.rigidbody?.enabled && A.entity.rigidbody.bodyType !== 'Static');
        const hasBodyB = Boolean(B.entity.rigidbody?.enabled && B.entity.rigidbody.bodyType !== 'Static');
        const isTrigger = Boolean(A.entity.collider!.isTrigger || B.entity.collider!.isTrigger);

        // Skip static-static pairs and respect collision layer masks
        if (!dynA && !dynB && !(isTrigger && (hasBodyA || hasBodyB))) continue;
        if (!canLayersCollide(A.entity.collider, B.entity.collider)) continue;

        const overlapX = Math.min(A.bounds.max[0], B.bounds.max[0]) - Math.max(A.bounds.min[0], B.bounds.min[0]);
        const overlapY = Math.min(A.bounds.max[1], B.bounds.max[1]) - Math.max(A.bounds.min[1], B.bounds.min[1]);
        const overlapZ = Math.min(A.bounds.max[2], B.bounds.max[2]) - Math.max(A.bounds.min[2], B.bounds.min[2]);

        if (overlapX <= 0 || overlapY <= 0 || overlapZ <= 0) continue;

        // Minimum Translation Vector (pushing A out of B along normal from B -> A)
        const dirSignX = A.bounds.center[0] >= B.bounds.center[0] ? 1 : -1;
        const dirSignY = A.bounds.center[1] >= B.bounds.center[1] ? 1 : -1;
        const dirSignZ = A.bounds.center[2] >= B.bounds.center[2] ? 1 : -1;

        let normal: Vec3 = [0, 1, 0];
        let penetration = overlapY;
        if (overlapX < overlapY && overlapX <= overlapZ) {
          normal = [dirSignX, 0, 0];
          penetration = overlapX;
        } else if (overlapZ < overlapY && overlapZ <= overlapX) {
          normal = [0, 0, dirSignZ];
          penetration = overlapZ;
        } else {
          normal = [0, dirSignY, 0];
          penetration = overlapY;
        }

        const pairKey = A.entity.id < B.entity.id ? `${A.entity.id}:${B.entity.id}` : `${B.entity.id}:${A.entity.id}`;
        nextOverlapPairs.add(pairKey);

        const velA = A.entity.rigidbody?.velocity ?? [0, 0, 0];
        const velB = B.entity.rigidbody?.velocity ?? [0, 0, 0];
        const relVx = velA[0] - velB[0];
        const relVy = velA[1] - velB[1];
        const relVz = velA[2] - velB[2];
        const normalVel = relVx * normal[0] + relVy * normal[1] + relVz * normal[2];

        if (!this.activeOverlapPairs.has(pairKey)) {
          this.collisionEvents.push({
            entityAId: A.entity.id,
            entityAName: A.entity.name,
            entityBId: B.entity.id,
            entityBName: B.entity.name,
            isTrigger,
            normal,
            relativeSpeed: Math.hypot(relVx, relVy, relVz),
          });
        }

        if (isTrigger) continue;

        const invMassA = dynA ? 1 / Math.max(0.05, A.entity.rigidbody!.mass) : 0;
        const invMassB = dynB ? 1 / Math.max(0.05, B.entity.rigidbody!.mass) : 0;
        const invMassSum = invMassA + invMassB;
        if (invMassSum <= 0) continue;

        // Positional separation
        const slop = 0.002;
        const corrMag = (Math.max(0, penetration - slop) / invMassSum) * 0.85;
        if (dynA) {
          A.entity.transform.position[0] += normal[0] * corrMag * invMassA;
          A.entity.transform.position[1] += normal[1] * corrMag * invMassA;
          A.entity.transform.position[2] += normal[2] * corrMag * invMassA;
        }
        if (dynB) {
          B.entity.transform.position[0] -= normal[0] * corrMag * invMassB;
          B.entity.transform.position[1] -= normal[1] * corrMag * invMassB;
          B.entity.transform.position[2] -= normal[2] * corrMag * invMassB;
        }

        // Sequential impulse + Restitution + Coulomb Friction
        let recordedImp = Math.abs(normalVel);
        if (normalVel < 0) {
          const restA = A.entity.collider!.material?.restitution ?? 0.3;
          const restB = B.entity.collider!.material?.restitution ?? 0.3;
          const restitution = Math.abs(normalVel) < 0.45 ? 0 : Math.max(restA, restB);
          const jImp = (-(1 + restitution) * normalVel) / invMassSum;
          recordedImp = Math.max(recordedImp, Math.abs(jImp));

          if (dynA) {
            velA[0] += normal[0] * jImp * invMassA;
            velA[1] += normal[1] * jImp * invMassA;
            velA[2] += normal[2] * jImp * invMassA;
            A.entity.rigidbody!.velocity = velA;
          }
          if (dynB) {
            velB[0] -= normal[0] * jImp * invMassB;
            velB[1] -= normal[1] * jImp * invMassB;
            velB[2] -= normal[2] * jImp * invMassB;
            B.entity.rigidbody!.velocity = velB;
          }

          // Tangent friction
          const tx = relVx - normalVel * normal[0];
          const ty = relVy - normalVel * normal[1];
          const tz = relVz - normalVel * normal[2];
          const tLen = Math.hypot(tx, ty, tz);
          if (tLen > 1e-4) {
            const mu =
              ((A.entity.collider!.material?.dynamicFriction ?? 0.45) +
                (B.entity.collider!.material?.dynamicFriction ?? 0.45)) *
              0.5;
            const jt = clamp(-tLen / invMassSum, -jImp * mu, jImp * mu);
            const fx = (tx / tLen) * jt;
            const fy = (ty / tLen) * jt;
            const fz = (tz / tLen) * jt;
            if (dynA) {
              velA[0] += fx * invMassA;
              velA[1] += fy * invMassA;
              velA[2] += fz * invMassA;
            }
            if (dynB) {
              velB[0] -= fx * invMassB;
              velB[1] -= fy * invMassB;
              velB[2] -= fz * invMassB;
            }
          }
        }

        if (this.lastDebugContacts.length < 256) {
          const contactX = (Math.max(A.bounds.min[0], B.bounds.min[0]) + Math.min(A.bounds.max[0], B.bounds.max[0])) * 0.5;
          const contactY = (Math.max(A.bounds.min[1], B.bounds.min[1]) + Math.min(A.bounds.max[1], B.bounds.max[1])) * 0.5;
          const contactZ = (Math.max(A.bounds.min[2], B.bounds.min[2]) + Math.min(A.bounds.max[2], B.bounds.max[2])) * 0.5;
          this.lastDebugContacts.push({
            point: [contactX, contactY, contactZ],
            normal: [normal[0], normal[1], normal[2]],
            impulse: Number(recordedImp.toFixed(2)),
            isTrigger,
          });
        }
      }
    }
    this.activeOverlapPairs = nextOverlapPairs;
    this.lastContactPairs = nextOverlapPairs.size;

    let activeDyn = 0;
    let sleepingDyn = 0;
    let statCols = 0;
    for (const ent of scene.entities) {
      if (!ent.active) continue;
      if (ent.rigidbody?.enabled && ent.rigidbody.bodyType === 'Dynamic') {
        const v = ent.rigidbody.velocity ?? [0, 0, 0];
        const spd = Math.hypot(v[0], v[1], v[2]);
        const isSleep = spd < 0.02;
        if (isSleep) sleepingDyn++;
        else activeDyn++;
        this.lastDebugVelocities.push({
          entityId: ent.id,
          position: [...ent.transform.position] as Vec3,
          velocity: [v[0], v[1], v[2]],
          sleeping: isSleep,
        });
      } else if (ent.collider?.enabled) {
        statCols++;
      }
    }
    this.lastActiveBodies = activeDyn;
    this.lastSleepingBodies = sleepingDyn;
    this.lastStaticColliders = statCols;
    this.lastIslandCount = Math.max(activeDyn > 0 ? 1 : 0, activeDyn - Math.min(activeDyn, nextOverlapPairs.size));

    // 4. 4-Wheel Raycast Vehicle Suspension & Traction Solver
    this.stepRaycastVehicles(scene, fixedDt);

    // 5. Simulate Verlet Cloth Banners
    for (const entity of scene.entities) {
      if (!entity.active || !entity.cloth || !entity.cloth.enabled) continue;
      this.stepClothEntity(entity, scene, wind, fixedDt, elapsedTime);
    }

    // 6. Simulate Physics Particle Emitters
    for (const entity of scene.entities) {
      if (!entity.active || !entity.particleEmitter || !entity.particleEmitter.enabled) continue;
      this.stepParticleEmitter(entity, scene, wind, fixedDt, elapsedTime);
    }
    this.lastStepTimeMs = performance.now() - stepT0;
  }

  private stepRaycastVehicles(scene: SceneDocument, dt: number): void {
    for (const entity of scene.entities) {
      if (!entity.active || !entity.vehicle?.enabled) continue;
      const veh = entity.vehicle;
      const pos = entity.transform.position;
      const scl = entity.transform.scale;
      const yawRad = entity.transform.rotation[1] * DEG2RAD;
      const fwdX = Math.sin(yawRad);
      const fwdZ = Math.cos(yawRad);
      const rightX = Math.cos(yawRad);
      const rightZ = -Math.sin(yawRad);

      const halfTrack = Math.max(0.45, 0.45 * scl[0]);
      const halfWheelbase = Math.max(0.75, 0.72 * scl[2]);
      const restLen = Math.max(0.15, veh.suspensionRestLength);
      const wheelR = Math.max(0.15, veh.wheelRadius);
      const rayMax = restLen + wheelR + 0.15;

      const wheelOffsets: Array<[number, number]> = [
        [-halfTrack, halfWheelbase],  // FL
        [halfTrack, halfWheelbase],   // FR
        [-halfTrack, -halfWheelbase], // RL
        [halfTrack, -halfWheelbase],  // RR
      ];

      const compressions: [number, number, number, number] = [0, 0, 0, 0];
      let groundedCount = 0;
      let totalSuspForce = 0;

      for (let w = 0; w < 4; w++) {
        const [lx, lz] = wheelOffsets[w];
        const wx = pos[0] + rightX * lx + fwdX * lz;
        const wz = pos[2] + rightZ * lx + fwdZ * lz;
        const wy = pos[1];

        const hit = this.raycast(scene, [wx, wy, wz], [0, -1, 0], rayMax);
        const groundY =
          hit.hit && hit.entityId !== entity.id
            ? hit.point[1]
            : terrainHeightAt(wx, wz, scene);
        const dist = wy - groundY;
        if (dist <= rayMax) {
          const comp = clamp((rayMax - dist) / restLen, 0, 1);
          compressions[w] = Number(comp.toFixed(3));
          groundedCount++;
          const velY = entity.rigidbody?.velocity?.[1] ?? 0;
          const fSpring = comp * veh.suspensionStiffness - velY * veh.suspensionDamping;
          totalSuspForce += Math.max(0, fSpring);
        }
      }

      veh.wheelCompressions = compressions;
      veh.groundedWheelCount = groundedCount;

      const throttle = clamp(veh.throttleInput ?? 0, -1, 1);
      const steer = clamp(veh.steerInput ?? 0, -1, 1);
      const brake = Boolean(veh.brakeActive);

      const rb = entity.rigidbody;
      if (rb?.enabled && rb.bodyType === 'Dynamic') {
        if (!rb.velocity) rb.velocity = [0, 0, 0];
        const mass = Math.max(1, rb.mass);
        if (groundedCount > 0) {
          // Suspension counter-gravity support
          const suspAccel = Math.min(28, (totalSuspForce / Math.max(1, mass)) * 0.25);
          rb.velocity[1] += suspAccel * dt;

          // Engine longitudinal traction along chassis forward
          const driveAccel = (throttle * veh.engineForce) / Math.max(400, mass * 10);
          rb.velocity[0] += fwdX * driveAccel * dt;
          rb.velocity[2] += fwdZ * driveAccel * dt;

          // Lateral tire grip eliminates sideways drift smoothly
          const latSpeed = rb.velocity[0] * rightX + rb.velocity[2] * rightZ;
          const lateralDamp = Math.exp(-8.5 * dt);
          const latKeep = latSpeed * lateralDamp;
          const fwdSpeed = rb.velocity[0] * fwdX + rb.velocity[2] * fwdZ;
          let nextFwd = fwdSpeed * Math.exp(-0.22 * dt);
          if (brake && Math.abs(nextFwd) > 0.01) {
            nextFwd -= Math.sign(nextFwd) * Math.min(Math.abs(nextFwd), (veh.brakeForce * 0.16) * dt);
          }
          rb.velocity[0] = fwdX * nextFwd + rightX * latKeep;
          rb.velocity[2] = fwdZ * nextFwd + rightZ * latKeep;

          // Ackermann yaw turn proportional to forward speed & steer angle
          if (Math.abs(nextFwd) > 0.08 && Math.abs(steer) > 1e-3) {
            const steerRad = steer * veh.maxSteerDeg * DEG2RAD;
            const turnRate = (nextFwd / Math.max(1.2, halfWheelbase * 2)) * Math.tan(steerRad);
            entity.transform.rotation[1] += (turnRate * RAD2DEG) * dt;
          }
          veh.currentSpeedKmh = Number((Math.hypot(rb.velocity[0], rb.velocity[2]) * 3.6).toFixed(1));
        } else {
          veh.currentSpeedKmh = Number((Math.hypot(rb.velocity[0], rb.velocity[2]) * 3.6).toFixed(1));
        }

        const binding = this.rapierBindings.get(entity.id);
        if (binding && rapierInitialized) {
          binding.body.setLinvel({ x: rb.velocity[0], y: rb.velocity[1], z: rb.velocity[2] }, true);
          binding.body.setRotation(eulerDegToQuat(entity.transform.rotation), true);
        }
      } else {
        veh.currentSpeedKmh = 0;
      }
    }
  }

  private ensureRapierWorld(): RAPIER.World {
    if (!this.rapierWorld) {
      this.rapierWorld = new RAPIER.World({
        x: this.gravity[0],
        y: this.gravity[1],
        z: this.gravity[2],
      });
      this.rapierEventQueue = new RAPIER.EventQueue(true);
    }
    return this.rapierWorld;
  }

  private buildEntityColliderDesc(entity: EntityData): RAPIER.ColliderDesc {
    const col = entity.collider;
    const scl = entity.transform.scale;
    let desc: RAPIER.ColliderDesc;

    if (entity.meshRenderer?.meshType === 'Terrain') {
      const nrows = TERRAIN_SEG_Z + 1;
      const ncols = TERRAIN_SEG_X + 1;
      const hm = entity.meshRenderer.heightmapData;
      const hasHm = hm && hm.length === nrows * ncols;
      const holes = entity.meshRenderer.terrainHoles;
      const hasCarvedHoles = Boolean(holes && holes.some((v) => v >= 0.5));
      if (hasCarvedHoles && holes) {
        const verts = new Float32Array(nrows * ncols * 3);
        const halfX = Math.max(0.5, scl[0]) * 0.5;
        const halfZ = Math.max(0.5, scl[2]) * 0.5;
        for (let iz = 0; iz < nrows; iz++) {
          for (let ix = 0; ix < ncols; ix++) {
            const idx = iz * ncols + ix;
            const u = ix / TERRAIN_SEG_X;
            const v = iz / TERRAIN_SEG_Z;
            const nx = (u - 0.5) * 2;
            const nz = (v - 0.5) * 2;
            const h = hasHm ? hm![idx] : sampleTerrainLocalHeight(nx, nz);
            verts[idx * 3] = nx * halfX;
            verts[idx * 3 + 1] = h * scl[1];
            verts[idx * 3 + 2] = nz * halfZ;
          }
        }
        const indicesList: number[] = [];
        for (let iz = 0; iz < TERRAIN_SEG_Z; iz++) {
          for (let ix = 0; ix < TERRAIN_SEG_X; ix++) {
            const u = (ix + 0.5) / TERRAIN_SEG_X;
            const v = (iz + 0.5) / TERRAIN_SEG_Z;
            if (isTerrainHoleAt(holes, TERRAIN_SEG_X, TERRAIN_SEG_Z, u, v)) continue;
            const a = iz * ncols + ix;
            const b = a + 1;
            const c = a + ncols;
            const d = c + 1;
            indicesList.push(a, c, b, b, c, d);
          }
        }
        desc = RAPIER.ColliderDesc.trimesh(verts, new Uint32Array(indicesList));
      } else {
        const heights = new Float32Array(nrows * ncols);
        for (let ix = 0; ix < ncols; ix++) {
          for (let iz = 0; iz < nrows; iz++) {
            const srcIdx = iz * ncols + ix;
            const nx = (ix / TERRAIN_SEG_X - 0.5) * 2;
            const nz = (iz / TERRAIN_SEG_Z - 0.5) * 2;
            const h = hasHm ? hm![srcIdx] : sampleTerrainLocalHeight(nx, nz);
            heights[ix * nrows + iz] = h * scl[1];
          }
        }
        desc = RAPIER.ColliderDesc.heightfield(TERRAIN_SEG_Z, TERRAIN_SEG_X, heights, {
          x: Math.max(0.5, scl[0]),
          y: 1.0,
          z: Math.max(0.5, scl[2]),
        });
      }
    } else if (col?.shape === 'Sphere') {
      const r = Math.max(0.05, col.radius * Math.max(scl[0], scl[1], scl[2]));
      desc = RAPIER.ColliderDesc.ball(r);
    } else if (col?.shape === 'Capsule') {
      const r = Math.max(0.05, col.radius * Math.max(scl[0], scl[2]));
      const halfH = Math.max(0.04, (col.height * 0.5 * scl[1]) - r);
      desc = RAPIER.ColliderDesc.capsule(halfH, r);
    } else {
      const hx = Math.max(0.05, (col?.size[0] ?? 1) * 0.5 * scl[0]);
      const hy = Math.max(0.05, (col?.size[1] ?? 1) * 0.5 * scl[1]);
      const hz = Math.max(0.05, (col?.size[2] ?? 1) * 0.5 * scl[2]);
      desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz);
    }

    if (col) {
      if (entity.meshRenderer?.meshType !== 'Terrain') {
        desc.setTranslation(col.center[0] * scl[0], col.center[1] * scl[1], col.center[2] * scl[2]);
      }
      desc.setSensor(Boolean(col.isTrigger));
      desc.setFriction(col.material?.dynamicFriction ?? 0.45);
      desc.setRestitution(col.material?.restitution ?? 0.25);
      const membership = 1 << Math.max(0, Math.min(15, Math.round(col.layer ?? 0)));
      const filter = Math.max(0, Math.min(0xffff, Math.round(col.collisionMask ?? 0xffff)));
      desc.setCollisionGroups(((membership & 0xffff) << 16) | (filter & 0xffff));
    }
    desc.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    return desc;
  }

  private stepRapier(
    scene: SceneDocument,
    fixedDt: number,
    elapsedTime: number,
    wind: Vec3,
    water: ReturnType<typeof clampEnvironmentSettings>['water'],
  ): void {
    const world = this.ensureRapierWorld();
    world.timestep = fixedDt;

    const activeIds = new Set<string>();
    const entityById = new Map<string, EntityData>();

    for (const entity of scene.entities) {
      if (!entity.active || entity.meshRenderer?.meshType === 'WaterPlane') continue;
      const hasCol = Boolean(entity.collider?.enabled);
      const hasRb = Boolean(entity.rigidbody?.enabled);
      if (!hasCol && !hasRb) continue;

      activeIds.add(entity.id);
      entityById.set(entity.id, entity);

      const rb = entity.rigidbody;
      const col = entity.collider;
      const bodyType = rb?.enabled ? rb.bodyType : 'Static';
      const terrainSig =
        entity.meshRenderer?.meshType === 'Terrain'
          ? `${hashNumericArray(entity.meshRenderer.heightmapData)}|${hashNumericArray(entity.meshRenderer.terrainHoles)}`
          : '';
      const sig = `${bodyType}|${col?.shape ?? 'Box'}|${col?.isTrigger ? 1 : 0}|${col?.layer ?? 0}|${col?.collisionMask ?? 0xffff}|${entity.meshRenderer?.meshType ?? ''}|${terrainSig}|${entity.transform.scale.join(',')}|${col?.size.join(',') ?? ''}|${col?.radius ?? 0}|${col?.height ?? 0}|${rb?.ccdEnabled ? 1 : 0}|${(rb?.freezeRotation ?? []).join(',')}`;

      let binding = this.rapierBindings.get(entity.id);
      if (!binding || binding.signature !== sig) {
        if (binding) {
          this.colliderHandleToEntityId.delete(binding.collider.handle);
          try {
            world.removeRigidBody(binding.body);
          } catch { /* ignore */ }
        }

        const q = eulerDegToQuat(entity.transform.rotation);
        const bodyDesc =
          bodyType === 'Dynamic'
            ? RAPIER.RigidBodyDesc.dynamic()
            : bodyType === 'Kinematic'
            ? RAPIER.RigidBodyDesc.kinematicPositionBased()
            : RAPIER.RigidBodyDesc.fixed();

        bodyDesc
          .setTranslation(entity.transform.position[0], entity.transform.position[1], entity.transform.position[2])
          .setRotation(q)
          .setLinearDamping(Math.max(0, rb?.drag ?? 0.05))
          .setAngularDamping(Math.max(0, rb?.angularDrag ?? 0.25))
          .setGravityScale(rb?.useGravity === false ? 0 : 1)
          .setCcdEnabled(Boolean(rb?.ccdEnabled));

        const initVel: Vec3 = rb?.velocity ? [...rb.velocity] as Vec3 : [0, 0, 0];
        const initAng: Vec3 = rb?.angularVelocity ? [...rb.angularVelocity] as Vec3 : [0, 0, 0];
        if (rb?.velocity) {
          bodyDesc.setLinvel(initVel[0], initVel[1], initVel[2]);
        }
        if (rb?.angularVelocity) {
          bodyDesc.setAngvel({ x: initAng[0] * DEG2RAD, y: initAng[1] * DEG2RAD, z: initAng[2] * DEG2RAD });
        }

        const body = world.createRigidBody(bodyDesc);
        if (rb?.freezeRotation) {
          body.setEnabledRotations(!rb.freezeRotation[0], !rb.freezeRotation[1], !rb.freezeRotation[2], true);
        }
        if (rb?.mass && bodyType === 'Dynamic') {
          body.setAdditionalMass(Math.max(0, rb.mass - 1), true);
        }

        const colliderDesc = this.buildEntityColliderDesc(entity);
        const collider = world.createCollider(colliderDesc, body);
        this.colliderHandleToEntityId.set(collider.handle, entity.id);
        binding = {
          entityId: entity.id,
          body,
          collider,
          signature: sig,
          lastLinvel: initVel,
          lastAngvel: initAng,
          lastPosition: [...entity.transform.position] as Vec3,
          lastRotation: [...entity.transform.rotation] as Vec3,
        };
        this.rapierBindings.set(entity.id, binding);
      } else {
        // Sync kinematic / static positions or explicit script overrides without waking resting dynamic bodies
        const body = binding.body;
        if (bodyType !== 'Dynamic') {
          const q = eulerDegToQuat(entity.transform.rotation);
          if (bodyType === 'Kinematic') {
            body.setNextKinematicTranslation({
              x: entity.transform.position[0],
              y: entity.transform.position[1],
              z: entity.transform.position[2],
            });
            body.setNextKinematicRotation(q);
          } else {
            body.setTranslation(
              {
                x: entity.transform.position[0],
                y: entity.transform.position[1],
                z: entity.transform.position[2],
              },
              false,
            );
            body.setRotation(q, false);
          }
        } else if (rb) {
          if (rb.velocity) {
            const dv =
              Math.abs(rb.velocity[0] - binding.lastLinvel[0]) +
              Math.abs(rb.velocity[1] - binding.lastLinvel[1]) +
              Math.abs(rb.velocity[2] - binding.lastLinvel[2]);
            if (dv > 1e-4) {
              body.setLinvel({ x: rb.velocity[0], y: rb.velocity[1], z: rb.velocity[2] }, true);
            }
          }
          if (rb.angularVelocity) {
            const da =
              Math.abs(rb.angularVelocity[0] - binding.lastAngvel[0]) +
              Math.abs(rb.angularVelocity[1] - binding.lastAngvel[1]) +
              Math.abs(rb.angularVelocity[2] - binding.lastAngvel[2]);
            if (da > 1e-3) {
              body.setAngvel(
                {
                  x: rb.angularVelocity[0] * DEG2RAD,
                  y: rb.angularVelocity[1] * DEG2RAD,
                  z: rb.angularVelocity[2] * DEG2RAD,
                },
                true,
              );
            }
          }
          const dPos =
            Math.abs(entity.transform.position[0] - binding.lastPosition[0]) +
            Math.abs(entity.transform.position[1] - binding.lastPosition[1]) +
            Math.abs(entity.transform.position[2] - binding.lastPosition[2]);
          if (dPos > 1e-4) {
            body.setTranslation(
              {
                x: entity.transform.position[0],
                y: entity.transform.position[1],
                z: entity.transform.position[2],
              },
              true,
            );
          }
          const dRot =
            Math.abs(entity.transform.rotation[0] - binding.lastRotation[0]) +
            Math.abs(entity.transform.rotation[1] - binding.lastRotation[1]) +
            Math.abs(entity.transform.rotation[2] - binding.lastRotation[2]);
          if (dRot > 1e-3) {
            body.setRotation(eulerDegToQuat(entity.transform.rotation), true);
          }
          body.setGravityScale(rb.useGravity ? 1 : 0, false);
        }
      }

      // Apply wind (only when explicitly enabled or buoyant in water) & Gerstner water buoyancy
      if (rb?.enabled && rb.bodyType === 'Dynamic') {
        rb.previousPosition = [...entity.transform.position] as Vec3;
        rb.previousRotation = [...entity.transform.rotation] as Vec3;
        const body = binding.body;

        if ((rb.applyWind || (rb.useBuoyancy && water.enabled)) && !body.isSleeping()) {
          const lv = body.linvel();
          const invMass = 1.0 / Math.max(0.05, rb.mass);
          body.applyImpulse(
            {
              x: (wind[0] - lv.x) * 0.04 * invMass * fixedDt,
              y: 0,
              z: (wind[2] - lv.z) * 0.04 * invMass * fixedDt,
            },
            false,
          );
        }

        if (rb.useBuoyancy && water.enabled) {
          const t = body.translation();
          const spanX = Math.max(0.25, (entity.collider?.size[0] ?? 1) * 0.4 * entity.transform.scale[0]);
          const spanZ = Math.max(0.25, (entity.collider?.size[2] ?? 1) * 0.4 * entity.transform.scale[2]);
          const hC = evaluateWaterHeight(water, t.x, t.z, elapsedTime);
          const hPosX = evaluateWaterHeight(water, t.x + spanX, t.z, elapsedTime);
          const hNegX = evaluateWaterHeight(water, t.x - spanX, t.z, elapsedTime);
          const hPosZ = evaluateWaterHeight(water, t.x, t.z + spanZ, elapsedTime);
          const hNegZ = evaluateWaterHeight(water, t.x, t.z - spanZ, elapsedTime);
          const avgWaveY = (hC + hPosX + hNegX + hPosZ + hNegZ) / 5;
          const halfH = entity.collider?.enabled
            ? Math.max(0.25, entity.collider.size[1] * 0.5 * entity.transform.scale[1])
            : 0.5 * entity.transform.scale[1];
          const submersion = clamp((avgWaveY - (t.y - halfH)) / (halfH * 2.0), 0, 1);
          if (submersion > 0) {
            const density = clamp(rb.buoyancyDensity ?? 0.55, 0.1, 3.0);
            const upAccel = (-this.gravity[1] / density) * submersion;
            body.applyImpulse({ x: 0, y: upAccel * fixedDt * rb.mass, z: 0 }, true);
            // Multi-point wave slope pitch/roll torque
            const rollTorque = ((hPosX - hNegX) / Math.max(0.2, spanX * 2)) * submersion * rb.mass * 1.4;
            const pitchTorque = ((hPosZ - hNegZ) / Math.max(0.2, spanZ * 2)) * submersion * rb.mass * 1.4;
            body.applyTorqueImpulse(
              { x: pitchTorque * fixedDt, y: 0, z: -rollTorque * fixedDt },
              true,
            );
            const cur = body.linvel();
            // Gentle surface drift from wind wave currents
            const curX = cur.x + (wind[0] * 0.24 - cur.x) * 0.35 * submersion * fixedDt;
            const curZ = cur.z + (wind[2] * 0.24 - cur.z) * 0.35 * submersion * fixedDt;
            const damp = Math.exp(-3.2 * submersion * fixedDt);
            body.setLinvel({ x: curX * damp, y: cur.y * damp, z: curZ * damp }, true);
          }
        }
      }
    }

    // Remove despawned bindings
    for (const [id, binding] of this.rapierBindings.entries()) {
      if (!activeIds.has(id)) {
        this.colliderHandleToEntityId.delete(binding.collider.handle);
        try {
          world.removeRigidBody(binding.body);
        } catch { /* ignore */ }
        this.rapierBindings.delete(id);
      }
    }

    // Sync joints (includes full physical/limit/motor parameters in key)
    const wantedJoints = new Set<string>();
    const activeJointEntities: Array<{ key: string; entity: EntityData; a: RapierEntityBinding; b: RapierEntityBinding }> = [];
    for (const entity of scene.entities) {
      if (!entity.active || !entity.joint?.enabled || !entity.joint.connectedEntityId) continue;
      const a = this.rapierBindings.get(entity.id);
      const b = this.rapierBindings.get(entity.joint.connectedEntityId);
      if (!a || !b) continue;
      const j = entity.joint;
      const anchor = j.anchor ?? [0, 0, 0];
      const axis = j.axis ?? [0, 1, 0];
      const key = `${entity.id}->${j.connectedEntityId}:${j.jointType}:${j.restLength}:${j.stiffness}:${j.damping}:${anchor.join(',')}:${axis.join(',')}:${j.minAngleDeg ?? ''}:${j.maxAngleDeg ?? ''}:${j.motorTargetVelocity ?? ''}:${j.motorMaxForce ?? ''}`;
      wantedJoints.add(key);
      activeJointEntities.push({ key, entity, a, b });
      if (!this.rapierJoints.has(key)) {
        const aPt = { x: anchor[0], y: anchor[1], z: anchor[2] };
        const zero = { x: 0, y: 0, z: 0 };
        const unitQ = { x: 0, y: 0, z: 0, w: 1 };
        const axLen = Math.hypot(axis[0], axis[1], axis[2]) || 1;
        const normAxis = { x: axis[0] / axLen, y: axis[1] / axLen, z: axis[2] / axLen };
        const jData =
          j.jointType === 'Spring'
            ? RAPIER.JointData.spring(j.restLength, j.stiffness, j.damping, aPt, zero)
            : j.jointType === 'Hinge'
            ? RAPIER.JointData.revolute(aPt, zero, normAxis)
            : j.jointType === 'Fixed'
            ? RAPIER.JointData.fixed(aPt, unitQ, zero, unitQ)
            : RAPIER.JointData.spherical(aPt, zero);
        const joint = world.createImpulseJoint(jData, a.body, b.body, true);
        if (j.jointType === 'Hinge') {
          const rev = joint as unknown as RAPIER.RevoluteImpulseJoint;
          if (
            typeof j.minAngleDeg === 'number' &&
            typeof j.maxAngleDeg === 'number' &&
            j.maxAngleDeg > j.minAngleDeg
          ) {
            rev.setLimits(j.minAngleDeg * DEG2RAD, j.maxAngleDeg * DEG2RAD);
          }
          if (typeof j.motorTargetVelocity === 'number' && Math.abs(j.motorTargetVelocity) > 1e-4) {
            rev.configureMotorVelocity(j.motorTargetVelocity, Math.max(0.1, j.motorMaxForce ?? 25));
          }
        }
        this.rapierJoints.set(key, joint);
      }
    }
    for (const [key, joint] of this.rapierJoints.entries()) {
      if (!wantedJoints.has(key)) {
        try {
          world.removeImpulseJoint(joint, true);
        } catch { /* ignore */ }
        this.rapierJoints.delete(key);
      }
    }

    // Check breakable joint tension/stretch thresholds prior to stepping
    for (const item of activeJointEntities) {
      const bf = item.entity.joint?.breakForce ?? 0;
      if (bf <= 0) continue;
      const pa = item.a.body.translation();
      const pb = item.b.body.translation();
      const va = item.a.body.linvel();
      const vb = item.b.body.linvel();
      const relSpeed = Math.hypot(va.x - vb.x, va.y - vb.y, va.z - vb.z);
      const dist = Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z);
      const stretch = Math.max(0, dist - Math.max(0.25, item.entity.joint?.restLength ?? 1.0));
      const approxForce = stretch * Math.max(10, item.entity.joint?.stiffness ?? 120) + relSpeed * 12;
      if (approxForce > bf) {
        item.entity.joint!.enabled = false;
        const jHandle = this.rapierJoints.get(item.key);
        if (jHandle) {
          try {
            world.removeImpulseJoint(jHandle, true);
          } catch { /* ignore */ }
          this.rapierJoints.delete(item.key);
        }
      }
    }

    world.step(this.rapierEventQueue ?? undefined);

    // Drain Rapier collision & sensor events
    if (this.rapierEventQueue) {
      this.rapierEventQueue.drainCollisionEvents((h1, h2, started) => {
        if (!started) return;
        const idA = this.colliderHandleToEntityId.get(h1);
        const idB = this.colliderHandleToEntityId.get(h2);
        if (!idA || !idB) return;
        const entA = entityById.get(idA);
        const entB = entityById.get(idB);
        if (!entA || !entB) return;
        const isTrigger = Boolean(entA.collider?.isTrigger || entB.collider?.isTrigger);
        const vA = entA.rigidbody?.velocity ?? [0, 0, 0];
        const vB = entB.rigidbody?.velocity ?? [0, 0, 0];
        this.collisionEvents.push({
          entityAId: entA.id,
          entityAName: entA.name,
          entityBId: entB.id,
          entityBName: entB.name,
          isTrigger,
          normal: [0, 1, 0],
          relativeSpeed: Math.hypot(vA[0] - vB[0], vA[1] - vB[1], vA[2] - vB[2]),
        });
      });
    }

    // Write back Dynamic body transforms & velocities & collect debug telemetry
    let activeCount = 0;
    let sleepingCount = 0;
    let staticCount = 0;
    const seenPairs = new Set<string>();

    for (const binding of this.rapierBindings.values()) {
      const entity = entityById.get(binding.entityId);
      if (!entity) continue;

      if (!entity.rigidbody?.enabled || entity.rigidbody.bodyType !== 'Dynamic') {
        staticCount++;
        continue;
      }

      const sleeping = binding.body.isSleeping();
      if (sleeping) sleepingCount++;
      else activeCount++;

      const t = binding.body.translation();
      const r = binding.body.rotation();
      const lv = binding.body.linvel();
      let av = binding.body.angvel();

      // Suppress solver micro-jitter on resting blocks so they stay completely still
      const linSpeedSq = lv.x * lv.x + lv.y * lv.y + lv.z * lv.z;
      const angSpeedSq = av.x * av.x + av.y * av.y + av.z * av.z;
      if (linSpeedSq < 1e-4 && angSpeedSq < 4e-4 && !sleeping) {
        binding.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
        av = { x: 0, y: 0, z: 0 };
      }

      const nextPos: Vec3 = [t.x, t.y, t.z];
      const nextRot: Vec3 = quatToEulerDeg(r);
      const nextLinvel: Vec3 = [lv.x, lv.y, lv.z];
      const nextAngvel: Vec3 = [av.x * RAD2DEG, av.y * RAD2DEG, av.z * RAD2DEG];

      entity.transform.position = nextPos;
      entity.transform.rotation = nextRot;
      entity.rigidbody.velocity = nextLinvel;
      entity.rigidbody.angularVelocity = nextAngvel;

      binding.lastPosition = [...nextPos] as Vec3;
      binding.lastRotation = [...nextRot] as Vec3;
      binding.lastLinvel = [...nextLinvel] as Vec3;
      binding.lastAngvel = [...nextAngvel] as Vec3;

      this.lastDebugVelocities.push({
        entityId: entity.id,
        position: [...nextPos] as Vec3,
        velocity: [...nextLinvel] as Vec3,
        sleeping,
      });

      // Extract active contact manifolds & normals for Physics Debugger
      if (this.lastDebugContacts.length < 256) {
        try {
          world.contactPairsWith(binding.collider, (otherCol) => {
            const h1 = binding.collider.handle;
            const h2 = otherCol.handle;
            const pairKey = h1 < h2 ? `${h1}:${h2}` : `${h2}:${h1}`;
            if (seenPairs.has(pairKey)) return;
            seenPairs.add(pairKey);

            world.contactPair(binding.collider, otherCol, (manifold, flipped) => {
              const n = manifold.normal();
              const sign = flipped ? -1 : 1;
              const numPts = Math.min(4, manifold.numContacts());
              for (let k = 0; k < numPts && this.lastDebugContacts.length < 256; k++) {
                const lp = manifold.localContactPoint1(k);
                const imp = Math.abs(manifold.contactImpulse(k) || 0);
                this.lastDebugContacts.push({
                  point: [t.x + (lp?.x ?? 0), t.y + (lp?.y ?? 0), t.z + (lp?.z ?? 0)],
                  normal: [n.x * sign, n.y * sign, n.z * sign],
                  impulse: Number(imp.toFixed(2)),
                });
              }
            });
          });
        } catch {
          // ignore Rapier contact manifold read errors
        }
      }
    }

    this.lastActiveBodies = activeCount;
    this.lastSleepingBodies = sleepingCount;
    this.lastStaticColliders = staticCount;
    this.lastContactPairs = seenPairs.size;
    this.lastIslandCount = activeCount > 0 ? Math.max(1, activeCount - Math.min(activeCount, seenPairs.size)) : 0;
  }

  private stepClothEntity(
    entity: EntityData,
    scene: SceneDocument,
    wind: Vec3,
    dt: number,
    elapsed: number,
  ): void {
    const c = entity.cloth!;
    const w = clamp(Math.round(c.gridWidth), 3, 24);
    const h = clamp(Math.round(c.gridHeight), 3, 24);
    const spacing = Math.max(0.05, c.spacing);

    let mesh = this.clothMeshes.get(entity.id);
    if (!mesh || mesh.width !== w || mesh.height !== h) {
      const particles: ClothParticle[] = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const px = (x - (w - 1) * 0.5) * spacing;
          const py = -y * spacing;
          const pz = 0;
          particles.push({
            position: [px, py, pz],
            previousPosition: [px, py, pz],
            pinned: y === 0, // Top row pinned to banner bar
          });
        }
      }
      const indices: number[] = [];
      for (let y = 0; y < h - 1; y++) {
        for (let x = 0; x < w - 1; x++) {
          const i0 = y * w + x;
          const i1 = i0 + 1;
          const i2 = i0 + w;
          const i3 = i2 + 1;
          indices.push(i0, i2, i1, i1, i2, i3);
        }
      }
      mesh = { width: w, height: h, spacing, particles, indices };
      this.clothMeshes.set(entity.id, mesh);
    }

    const gust = 1.0 + 0.45 * Math.sin(elapsed * 2.3) * Math.cos(elapsed * 1.1);
    const accelX = wind[0] * c.windScale * gust * 2.2;
    const accelY = this.gravity[1] * 0.55;
    const accelZ = (wind[2] * c.windScale * gust + 0.65 * Math.sin(elapsed * 3.1)) * 2.2;
    const damp = 1.0 - clamp(c.damping, 0.01, 0.25);

    for (let i = 0; i < mesh.particles.length; i++) {
      const p = mesh.particles[i];
      if (p.pinned) continue;
      const vx = (p.position[0] - p.previousPosition[0]) * damp;
      const vy = (p.position[1] - p.previousPosition[1]) * damp;
      const vz = (p.position[2] - p.previousPosition[2]) * damp;
      p.previousPosition[0] = p.position[0];
      p.previousPosition[1] = p.position[1];
      p.previousPosition[2] = p.position[2];
      const ripple = Math.sin(elapsed * 4.5 + i * 0.6) * 0.22 * c.windScale;
      p.position[0] += vx + accelX * dt * dt;
      p.position[1] += vy + accelY * dt * dt;
      p.position[2] += vz + (accelZ + ripple) * dt * dt;
    }

    // Collect dynamic/player spherical collision volumes for cloth interaction
    const clothPos = entity.transform.position;
    const clothScale = entity.transform.scale;
    const colliders: Array<{ lx: number; ly: number; lz: number; r: number }> = [];
    for (const other of scene.entities) {
      if (!other.active || other.id === entity.id || other.cloth) continue;
      if (
        other.tag === 'Player' ||
        other.characterController?.enabled ||
        (other.rigidbody?.enabled && other.rigidbody.bodyType === 'Dynamic')
      ) {
        const radius =
          Math.max(
            0.25,
            Math.max(other.transform.scale[0], other.transform.scale[1], other.transform.scale[2]) * 0.55,
          ) + 0.08;
        colliders.push({
          lx: (other.transform.position[0] - clothPos[0]) / Math.max(0.1, clothScale[0]),
          ly: (other.transform.position[1] - clothPos[1]) / Math.max(0.1, clothScale[1]),
          lz: (other.transform.position[2] - clothPos[2]) / Math.max(0.1, clothScale[2]),
          r: radius / Math.max(0.1, Math.min(clothScale[0], clothScale[1], clothScale[2])),
        });
      }
    }

    const solveConstraint = (idxA: number, idxB: number, rest: number, stiff: number) => {
      const a = mesh!.particles[idxA];
      const b = mesh!.particles[idxB];
      const dx = b.position[0] - a.position[0];
      const dy = b.position[1] - a.position[1];
      const dz = b.position[2] - a.position[2];
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-6) return;
      const diff = ((d - rest) / d) * stiff;
      if (!a.pinned && !b.pinned) {
        a.position[0] += dx * diff * 0.5;
        a.position[1] += dy * diff * 0.5;
        a.position[2] += dz * diff * 0.5;
        b.position[0] -= dx * diff * 0.5;
        b.position[1] -= dy * diff * 0.5;
        b.position[2] -= dz * diff * 0.5;
      } else if (a.pinned && !b.pinned) {
        b.position[0] -= dx * diff;
        b.position[1] -= dy * diff;
        b.position[2] -= dz * diff;
      } else if (!a.pinned && b.pinned) {
        a.position[0] += dx * diff;
        a.position[1] += dy * diff;
        a.position[2] += dz * diff;
      }
    };

    const stiff = clamp(c.stiffness, 0.2, 1.0);
    const diag = spacing * Math.SQRT2;
    for (let iter = 0; iter < 3; iter++) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          if (x + 1 < w) solveConstraint(idx, idx + 1, spacing, stiff);
          if (y + 1 < h) solveConstraint(idx, idx + w, spacing, stiff);
          if (x + 1 < w && y + 1 < h) solveConstraint(idx, idx + w + 1, diag, stiff * 0.7);
        }
      }
    }

    // Terrain floor & dynamic collider pushout in final pass
    for (let i = 0; i < mesh.particles.length; i++) {
      const p = mesh.particles[i];
      if (p.pinned) continue;
      const wx = clothPos[0] + p.position[0] * clothScale[0];
      const wz = clothPos[2] + p.position[2] * clothScale[2];
      const floorLocalY =
        (terrainHeightAt(wx, wz, scene) + 0.04 - clothPos[1]) / Math.max(0.1, clothScale[1]);
      if (p.position[1] < floorLocalY) {
        p.position[1] = floorLocalY;
      }
      for (const col of colliders) {
        const dx = p.position[0] - col.lx;
        const dy = p.position[1] - col.ly;
        const dz = p.position[2] - col.lz;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < col.r && dist > 1e-5) {
          const push = col.r / dist;
          p.position[0] = col.lx + dx * push;
          p.position[1] = col.ly + dy * push;
          p.position[2] = col.lz + dz * push;
        }
      }
    }
  }

  public stepParticlesOnly(scene: SceneDocument, dt: number, elapsedTime = 0): void {
    if (dt <= 0) return;
    const envSettings = clampEnvironmentSettings(scene.environment);
    const envState = evaluateEnvironment(envSettings);
    const wind = envState.windVector;
    for (const entity of scene.entities) {
      if (!entity.active || !entity.particleEmitter || !entity.particleEmitter.enabled) continue;
      this.stepParticleEmitter(entity, scene, wind, dt, elapsedTime);
    }
  }

  private evaluateParticleColorCurve(
    pe: NonNullable<EntityData['particleEmitter']>,
    t: number,
  ): [number, number, number, number] {
    const stops = pe.colorOverLifetime;
    if (stops && stops.length > 0) {
      const sorted = [...stops].sort((a, b) => a.t - b.t);
      if (t <= sorted[0].t) return [...sorted[0].color] as [number, number, number, number];
      if (t >= sorted[sorted.length - 1].t) {
        return [...sorted[sorted.length - 1].color] as [number, number, number, number];
      }
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        if (t >= a.t && t <= b.t) {
          const span = Math.max(1e-5, b.t - a.t);
          const u = (t - a.t) / span;
          return [
            a.color[0] + (b.color[0] - a.color[0]) * u,
            a.color[1] + (b.color[1] - a.color[1]) * u,
            a.color[2] + (b.color[2] - a.color[2]) * u,
            a.color[3] + (b.color[3] - a.color[3]) * u,
          ];
        }
      }
    }
    const startColor = pe.startColor ?? [1, 0.62, 0.22, 1];
    const endColor = pe.endColor ?? [startColor[0], startColor[1] * 0.4, startColor[2] * 0.2, 0];
    return [
      startColor[0] + (endColor[0] - startColor[0]) * t,
      startColor[1] + (endColor[1] - startColor[1]) * t,
      startColor[2] + (endColor[2] - startColor[2]) * t,
      startColor[3] + (endColor[3] - startColor[3]) * t,
    ];
  }

  private evaluateParticleSizeCurve(
    pe: NonNullable<EntityData['particleEmitter']>,
    startSize: number,
    endSize: number,
    t: number,
  ): number {
    const stops = pe.sizeOverLifetime;
    if (stops && stops.length > 0) {
      const sorted = [...stops].sort((a, b) => a.t - b.t);
      if (t <= sorted[0].t) return Math.max(0.005, sorted[0].size);
      if (t >= sorted[sorted.length - 1].t) return Math.max(0.005, sorted[sorted.length - 1].size);
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        if (t >= a.t && t <= b.t) {
          const u = (t - a.t) / Math.max(1e-5, b.t - a.t);
          return Math.max(0.005, a.size + (b.size - a.size) * u);
        }
      }
    }
    return Math.max(0.005, startSize + (endSize - startSize) * t);
  }

  private stepParticleEmitter(
    entity: EntityData,
    scene: SceneDocument,
    wind: Vec3,
    dt: number,
    elapsedTime: number,
  ): void {
    const pe = entity.particleEmitter!;
    let pool = this.particlePools.get(entity.id);
    if (!pool) {
      pool = { accumulator: 0, burstFired: false, particles: [], subSpawnQueue: [] };
      this.particlePools.set(entity.id, pool);
    }

    const startSize = Math.max(0.02, pe.startSize ?? 0.14);
    const endSize = Math.max(0.01, pe.endSize ?? startSize * 0.25);
    const startColor = pe.startColor ?? [1, 0.62, 0.22, 1];
    const turbStrength = Math.max(0, pe.turbulenceStrength ?? 0);
    const turbFreq = Math.max(0.1, pe.turbulenceFrequency ?? 1.4);
    const colEnabled = Boolean(pe.collisionEnabled);
    const bounce = clamp(pe.collisionBounce ?? 0.45, 0, 1);
    const dampen = clamp(pe.collisionDampen ?? 0.2, 0, 1);
    const trailEnabled = Boolean(pe.trailEnabled);
    const maxTrailLen = Math.max(2, Math.min(24, Math.round(pe.trailLength ?? 8)));
    const subEmitterId = pe.subEmitterOnDeathEntityId ?? null;
    const subBurstCount = Math.max(1, Math.min(12, Math.round(pe.subEmitterBurstCount ?? 3)));

    const staticColBounds = colEnabled
      ? scene.entities
          .filter(
            (e) =>
              e.id !== entity.id &&
              e.active &&
              e.collider?.enabled &&
              !e.collider.isTrigger &&
              e.meshRenderer?.meshType !== 'Terrain' &&
              e.meshRenderer?.meshType !== 'WaterPlane' &&
              (!e.rigidbody?.enabled || e.rigidbody.bodyType === 'Static'),
          )
          .map((e) => computeColliderBounds(e))
      : [];

    // Drain any sub-emitter spawns queued from parent emitter deaths
    if (pool.subSpawnQueue.length > 0) {
      const maxP = Math.max(4, Math.round(pe.maxParticles));
      while (pool.subSpawnQueue.length > 0 && pool.particles.length < maxP) {
        const queued = pool.subSpawnQueue.shift()!;
        pool.particles.push({
          position: [...queued.position] as Vec3,
          velocity: [...queued.velocity] as Vec3,
          age: 0,
          lifetime: Math.max(0.15, pe.lifetime),
          size: startSize,
          startSize,
          endSize,
          color: [...startColor] as [number, number, number, number],
          trail: trailEnabled ? [[...queued.position] as Vec3] : undefined,
        });
      }
      pool.subSpawnQueue.length = 0;
    }

    // Advance active particles
    for (let i = pool.particles.length - 1; i >= 0; i--) {
      const p = pool.particles[i];
      p.age += dt;
      if (p.age >= p.lifetime) {
        if (subEmitterId) {
          let subPool = this.particlePools.get(subEmitterId);
          if (!subPool) {
            subPool = { accumulator: 0, burstFired: false, particles: [], subSpawnQueue: [] };
            this.particlePools.set(subEmitterId, subPool);
          }
          for (let s = 0; s < subBurstCount; s++) {
            const ang = (s / subBurstCount) * Math.PI * 2;
            subPool.subSpawnQueue.push({
              position: [...p.position] as Vec3,
              velocity: [Math.cos(ang) * 2.2, 2.6, Math.sin(ang) * 2.2],
            });
          }
        }
        pool.particles.splice(i, 1);
        continue;
      }

      const t = clamp(p.age / Math.max(0.01, p.lifetime), 0, 1);
      p.velocity[0] += wind[0] * 0.15 * dt;
      p.velocity[1] += this.gravity[1] * pe.gravityScale * dt;
      p.velocity[2] += wind[2] * 0.15 * dt;

      if (turbStrength > 0) {
        const px = p.position[0] * turbFreq + elapsedTime * 1.7;
        const py = p.position[1] * turbFreq - elapsedTime * 1.1;
        const pz = p.position[2] * turbFreq + elapsedTime * 1.3;
        p.velocity[0] += Math.sin(py + pz) * turbStrength * dt;
        p.velocity[1] += Math.cos(pz - px) * turbStrength * 0.65 * dt;
        p.velocity[2] += Math.sin(px - py) * turbStrength * dt;
      }

      p.position[0] += p.velocity[0] * dt;
      p.position[1] += p.velocity[1] * dt;
      p.position[2] += p.velocity[2] * dt;

      if (colEnabled) {
        const floorY = terrainHeightAt(p.position[0], p.position[2], scene);
        if (p.position[1] < floorY + 0.04) {
          p.position[1] = floorY + 0.04;
          if (p.velocity[1] < 0) {
            p.velocity[1] = -p.velocity[1] * bounce;
            p.velocity[0] *= 1 - dampen;
            p.velocity[2] *= 1 - dampen;
          }
        }
        for (const box of staticColBounds) {
          if (
            p.position[0] >= box.min[0] &&
            p.position[0] <= box.max[0] &&
            p.position[1] >= box.min[1] &&
            p.position[1] <= box.max[1] &&
            p.position[2] >= box.min[2] &&
            p.position[2] <= box.max[2]
          ) {
            const dTop = Math.abs(box.max[1] - p.position[1]);
            const dX = Math.min(Math.abs(p.position[0] - box.min[0]), Math.abs(box.max[0] - p.position[0]));
            const dZ = Math.min(Math.abs(p.position[2] - box.min[2]), Math.abs(box.max[2] - p.position[2]));
            if (dTop <= dX && dTop <= dZ) {
              p.position[1] = box.max[1] + 0.02;
              if (p.velocity[1] < 0) p.velocity[1] = -p.velocity[1] * bounce;
            } else if (dX <= dZ) {
              p.velocity[0] = -p.velocity[0] * bounce;
            } else {
              p.velocity[2] = -p.velocity[2] * bounce;
            }
            p.velocity[0] *= 1 - dampen;
            p.velocity[2] *= 1 - dampen;
            break;
          }
        }
      }

      if (trailEnabled) {
        if (!p.trail) p.trail = [];
        p.trail.push([p.position[0], p.position[1], p.position[2]]);
        if (p.trail.length > maxTrailLen) {
          p.trail.shift();
        }
      }

      p.size = this.evaluateParticleSizeCurve(pe, p.startSize, p.endSize, t);
      p.color = this.evaluateParticleColorCurve(pe, t);
    }

    if (pe.playing === false) {
      return;
    }

    const maxP = Math.max(4, Math.round(pe.maxParticles));
    const shape = pe.shape ?? 'Cone';
    const spreadRad = ((pe.spreadDeg ?? 28) * Math.PI) / 180;

    const spawnOne = (indexHint: number) => {
      const phi = ((indexHint * 2.39996 + entity.transform.position[0] * 1.7 + pool!.particles.length * 0.37) % (Math.PI * 2));
      const frac = ((indexHint * 0.6180339887) % 1);
      let ox = 0;
      let oy = 0.15;
      let oz = 0;
      let vx = 0;
      let vy = pe.startSpeed;
      let vz = 0;

      if (shape === 'Sphere') {
        const cosTheta = 1 - 2 * frac;
        const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
        const dx = Math.cos(phi) * sinTheta;
        const dy = cosTheta;
        const dz = Math.sin(phi) * sinTheta;
        ox = dx * 0.25;
        oy = dy * 0.25;
        oz = dz * 0.25;
        const spd = pe.startSpeed * (0.75 + (indexHint % 4) * 0.12);
        vx = dx * spd;
        vy = dy * spd;
        vz = dz * spd;
      } else if (shape === 'Mesh') {
        // Sample surface triangles/faces of entity's mesh bounds (Cube/Sphere/Cylinder/Custom scale)
        const sx = Math.max(0.25, entity.transform.scale[0]) * 0.5;
        const sy = Math.max(0.25, entity.transform.scale[1]) * 0.5;
        const sz = Math.max(0.25, entity.transform.scale[2]) * 0.5;
        const face = Math.abs(indexHint) % 6;
        const u = (frac - 0.5) * 2;
        const v = (((indexHint * 0.75487766) % 1) - 0.5) * 2;
        let nx = 0;
        let ny = 1;
        let nz = 0;
        if (face === 0) { ox = sx; oy = u * sy; oz = v * sz; nx = 1; ny = 0; nz = 0; }
        else if (face === 1) { ox = -sx; oy = u * sy; oz = v * sz; nx = -1; ny = 0; nz = 0; }
        else if (face === 2) { ox = u * sx; oy = sy; oz = v * sz; nx = 0; ny = 1; nz = 0; }
        else if (face === 3) { ox = u * sx; oy = -sy; oz = v * sz; nx = 0; ny = -1; nz = 0; }
        else if (face === 4) { ox = u * sx; oy = v * sy; oz = sz; nx = 0; ny = 0; nz = 1; }
        else { ox = u * sx; oy = v * sy; oz = -sz; nx = 0; ny = 0; nz = -1; }
        const spd = pe.startSpeed * (0.85 + (indexHint % 3) * 0.1);
        vx = nx * spd;
        vy = ny * spd;
        vz = nz * spd;
      } else if (shape === 'Box') {
        ox = (frac - 0.5) * 1.2;
        oy = (((indexHint * 0.37) % 1) - 0.5) * 0.4;
        oz = (((indexHint * 0.73) % 1) - 0.5) * 1.2;
        const coneSin = Math.sin(spreadRad * 0.5);
        vx = Math.cos(phi) * coneSin * pe.startSpeed;
        vy = Math.cos(spreadRad * 0.25) * pe.startSpeed;
        vz = Math.sin(phi) * coneSin * pe.startSpeed;
      } else {
        // Cone
        const angleOff = spreadRad * (0.25 + 0.75 * frac);
        const sinA = Math.sin(angleOff);
        const cosA = Math.cos(angleOff);
        ox = Math.cos(phi) * 0.12;
        oy = 0.25;
        oz = Math.sin(phi) * 0.12;
        const spd = pe.startSpeed * (0.8 + (indexHint % 5) * 0.08);
        vx = Math.cos(phi) * sinA * spd;
        vy = cosA * spd;
        vz = Math.sin(phi) * sinA * spd;
      }

      const initPos: Vec3 = [
        entity.transform.position[0] + ox,
        entity.transform.position[1] + oy,
        entity.transform.position[2] + oz,
      ];
      pool!.particles.push({
        position: initPos,
        velocity: [vx, vy, vz],
        age: 0,
        lifetime: Math.max(0.15, pe.lifetime),
        size: startSize,
        startSize,
        endSize,
        color: this.evaluateParticleColorCurve(pe, 0),
        trail: trailEnabled ? [[...initPos] as Vec3] : undefined,
      });
    };

    const burst = Math.max(0, Math.round(pe.burstCount ?? 0));
    if (burst > 0 && !pool.burstFired) {
      pool.burstFired = true;
      for (let b = 0; b < burst && pool.particles.length < maxP; b++) {
        spawnOne(b + 1);
      }
    }

    if (pe.loop !== false) {
      pool.accumulator += pe.emissionRate * dt;
      let seq = 0;
      while (pool.accumulator >= 1.0 && pool.particles.length < maxP) {
        pool.accumulator -= 1.0;
        seq += 1;
        spawnOne(pool.particles.length + seq);
      }
    }
  }

  public raycast(
    scene: SceneDocument,
    origin: Vec3,
    direction: Vec3,
    maxDistance = 200,
  ): RaycastHit {
    if (this.rapierWorld && rapierInitialized) {
      const dirLen = Math.hypot(direction[0], direction[1], direction[2]);
      if (dirLen > 1e-6) {
        const dir: Vec3 = [direction[0] / dirLen, direction[1] / dirLen, direction[2] / dirLen];
        const ray = new RAPIER.Ray(
          { x: origin[0], y: origin[1], z: origin[2] },
          { x: dir[0], y: dir[1], z: dir[2] },
        );
        const hit = this.rapierWorld.castRayAndGetNormal(ray, maxDistance, true);
        if (hit) {
          const entId = this.colliderHandleToEntityId.get(hit.collider.handle) ?? null;
          const ent = entId ? scene.entities.find((e) => e.id === entId) : undefined;
          const pt = ray.pointAt(hit.timeOfImpact);
          return {
            hit: true,
            entityId: entId,
            entityName: ent?.name ?? 'Collider',
            distance: hit.timeOfImpact,
            point: [pt.x, pt.y, pt.z],
            normal: [hit.normal.x, hit.normal.y, hit.normal.z],
          };
        }
        return {
          hit: false,
          entityId: null,
          entityName: '',
          distance: maxDistance,
          point: [0, 0, 0],
          normal: [0, 1, 0],
        };
      }
    }
    return this.castVolume(scene, origin, direction, 0, maxDistance);
  }

  public sphereCast(
    scene: SceneDocument,
    origin: Vec3,
    direction: Vec3,
    radius: number,
    maxDistance = 200,
  ): RaycastHit {
    const r = Math.max(0, radius);
    return this.castVolumeExtents(scene, origin, direction, [r, r, r], maxDistance);
  }

  public boxCast(
    scene: SceneDocument,
    origin: Vec3,
    direction: Vec3,
    halfExtents: Vec3,
    maxDistance = 200,
  ): RaycastHit {
    const hx = Math.max(0, halfExtents[0]);
    const hy = Math.max(0, halfExtents[1]);
    const hz = Math.max(0, halfExtents[2]);
    return this.castVolumeExtents(scene, origin, direction, [hx, hy, hz], maxDistance);
  }

  public capsuleCast(
    scene: SceneDocument,
    pointA: Vec3,
    pointB: Vec3,
    direction: Vec3,
    radius: number,
    maxDistance = 200,
  ): RaycastHit {
    const r = Math.max(0.01, radius);
    const origin: Vec3 = [
      (pointA[0] + pointB[0]) * 0.5,
      (pointA[1] + pointB[1]) * 0.5,
      (pointA[2] + pointB[2]) * 0.5,
    ];
    const halfSpan: Vec3 = [
      Math.abs(pointB[0] - pointA[0]) * 0.5 + r,
      Math.abs(pointB[1] - pointA[1]) * 0.5 + r,
      Math.abs(pointB[2] - pointA[2]) * 0.5 + r,
    ];
    return this.castVolumeExtents(scene, origin, direction, halfSpan, maxDistance);
  }

  private castVolume(
    scene: SceneDocument,
    origin: Vec3,
    direction: Vec3,
    inflateRadius: number,
    maxDistance: number,
  ): RaycastHit {
    return this.castVolumeExtents(
      scene,
      origin,
      direction,
      [inflateRadius, inflateRadius, inflateRadius],
      maxDistance,
    );
  }

  private castVolumeExtents(
    scene: SceneDocument,
    origin: Vec3,
    direction: Vec3,
    inflateExtents: Vec3,
    maxDistance: number,
  ): RaycastHit {
    const dirLen = Math.hypot(direction[0], direction[1], direction[2]);
    if (dirLen < 1e-6) {
      return {
        hit: false,
        entityId: null,
        entityName: '',
        distance: maxDistance,
        point: [0, 0, 0],
        normal: [0, 1, 0],
      };
    }
    const dir: Vec3 = [direction[0] / dirLen, direction[1] / dirLen, direction[2] / dirLen];

    let bestT = maxDistance;
    let bestHit: RaycastHit = {
      hit: false,
      entityId: null,
      entityName: '',
      distance: maxDistance,
      point: [0, 0, 0],
      normal: [0, 1, 0],
    };

    for (const entity of scene.entities) {
      if (!entity.active || !entity.collider || !entity.collider.enabled) continue;
      if (entity.meshRenderer?.meshType === 'WaterPlane') continue;

      const b = computeColliderBounds(entity);
      const rot = entity.transform.rotation;
      const hasRot =
        entity.meshRenderer?.meshType !== 'Terrain' &&
        (Math.abs(rot[0]) > 1e-3 || Math.abs(rot[1]) > 1e-3 || Math.abs(rot[2]) > 1e-3);

      let rayOrigin: Vec3 = origin;
      let rayDir: Vec3 = dir;
      let min: Vec3;
      let max: Vec3;
      let rotMat: number[] | null = null;

      if (hasRot) {
        rotMat = eulerDegToMat3(rot);
        const relOrigin: Vec3 = [
          origin[0] - b.center[0],
          origin[1] - b.center[1],
          origin[2] - b.center[2],
        ];
        rayOrigin = mulMat3TransposeVec(rotMat, relOrigin);
        rayDir = mulMat3TransposeVec(rotMat, dir);
        min = [
          -b.half[0] - inflateExtents[0],
          -b.half[1] - inflateExtents[1],
          -b.half[2] - inflateExtents[2],
        ];
        max = [
          b.half[0] + inflateExtents[0],
          b.half[1] + inflateExtents[1],
          b.half[2] + inflateExtents[2],
        ];
      } else {
        min = [
          b.min[0] - inflateExtents[0],
          b.min[1] - inflateExtents[1],
          b.min[2] - inflateExtents[2],
        ];
        max = [
          b.max[0] + inflateExtents[0],
          b.max[1] + inflateExtents[1],
          b.max[2] + inflateExtents[2],
        ];
      }

      let tMin = 0;
      let tMax = bestT;
      let hitNormal: Vec3 = [0, 1, 0];

      for (let axis = 0; axis < 3; axis++) {
        if (Math.abs(rayDir[axis]) < 1e-6) {
          if (rayOrigin[axis] < min[axis] || rayOrigin[axis] > max[axis]) {
            tMin = 1;
            tMax = 0;
            break;
          }
        } else {
          const invD = 1 / rayDir[axis];
          let t1 = (min[axis] - rayOrigin[axis]) * invD;
          let t2 = (max[axis] - rayOrigin[axis]) * invD;
          let sign = -1;
          if (t1 > t2) {
            const tmp = t1;
            t1 = t2;
            t2 = tmp;
            sign = 1;
          }
          if (t1 > tMin) {
            tMin = t1;
            hitNormal = [0, 0, 0];
            hitNormal[axis] = sign;
          }
          if (t2 < tMax) tMax = t2;
          if (tMin > tMax) break;
        }
      }

      if (tMin <= tMax && tMin >= 0 && tMin < bestT) {
        bestT = tMin;
        const worldNormal = rotMat ? mulMat3Vec(rotMat, hitNormal) : hitNormal;
        bestHit = {
          hit: true,
          entityId: entity.id,
          entityName: entity.name,
          distance: tMin,
          point: [
            origin[0] + dir[0] * tMin,
            origin[1] + dir[1] * tMin,
            origin[2] + dir[2] * tMin,
          ],
          normal: worldNormal,
        };
      }
    }

    return bestHit;
  }
}

export type ShapeCastKind = 'Ray' | 'Sphere' | 'Box' | 'Capsule';

export interface ShapeCastQuery {
  shape: ShapeCastKind;
  origin: Vec3;
  dir: Vec3;
  maxDist: number;
  radius?: number;
  halfExtents?: Vec3;
  capsuleHeight?: number;
}

export function shapeCastScene(scene: SceneDocument, query: ShapeCastQuery): RaycastHit {
  const pw = new PhysicsWorld();
  if (query.shape === 'Sphere') {
    return pw.sphereCast(scene, query.origin, query.dir, query.radius ?? 0.5, query.maxDist);
  }
  if (query.shape === 'Box') {
    return pw.boxCast(
      scene,
      query.origin,
      query.dir,
      query.halfExtents ?? [0.5, 0.5, 0.5],
      query.maxDist,
    );
  }
  if (query.shape === 'Capsule') {
    const halfH = Math.max(0.1, (query.capsuleHeight ?? 1.6) * 0.5);
    const pA: Vec3 = [query.origin[0], query.origin[1] - halfH, query.origin[2]];
    const pB: Vec3 = [query.origin[0], query.origin[1] + halfH, query.origin[2]];
    return pw.capsuleCast(scene, pA, pB, query.dir, query.radius ?? 0.4, query.maxDist);
  }
  return pw.raycast(scene, query.origin, query.dir, query.maxDist);
}

export interface HitboxOverlapResult {
  attackerId: string;
  attackerName: string;
  defenderId: string;
  defenderName: string;
  rawDamage: number;
  mitigatedDamage: number;
  contactPoint: Vec3;
  teamAttacker: number;
  teamDefender: number;
}
export type HitboxOverlapEvent = HitboxOverlapResult;

function getHitboxWorldAabb(entity: EntityData): { center: Vec3; half: Vec3; radius: number } {
  const hb = entity.hitbox!;
  const p = entity.transform.position;
  const s = entity.transform.scale;
  const center: Vec3 = [
    p[0] + (hb.offset?.[0] ?? 0) * s[0],
    p[1] + (hb.offset?.[1] ?? 0) * s[1],
    p[2] + (hb.offset?.[2] ?? 0) * s[2],
  ];
  if (hb.shape === 'Sphere') {
    const r = Math.max(0.1, hb.radius * Math.max(s[0], s[1], s[2]));
    return { center, half: [r, r, r], radius: r };
  }
  if (hb.shape === 'Capsule') {
    const r = Math.max(0.1, hb.radius * Math.max(s[0], s[2]));
    const hy = Math.max(r, (hb.size?.[1] ?? 1.6) * 0.5 * s[1]);
    return { center, half: [r, hy, r], radius: r };
  }
  const hx = Math.max(0.1, (hb.size?.[0] ?? 1) * 0.5 * s[0]);
  const hy = Math.max(0.1, (hb.size?.[1] ?? 1) * 0.5 * s[1]);
  const hz = Math.max(0.1, (hb.size?.[2] ?? 1) * 0.5 * s[2]);
  return { center, half: [hx, hy, hz], radius: Math.max(hx, hy, hz) };
}

/**
 * Evaluates all active Hitbox vs Hurtbox combat volumes across distinct teamIds.
 */
export function evaluateHitboxHurtboxOverlaps(entities: EntityData[]): HitboxOverlapResult[] {
  const hitboxes = entities.filter(
    (e) => e.active && e.hitbox?.enabled && e.hitbox.role === 'Hitbox' && e.hitbox.active !== false,
  );
  const hurtboxes = entities.filter(
    (e) => e.active && e.hitbox?.enabled && e.hitbox.role === 'Hurtbox',
  );
  const overlaps: HitboxOverlapResult[] = [];

  for (const atk of hitboxes) {
    const hbA = atk.hitbox!;
    const aBox = getHitboxWorldAabb(atk);
    for (const def of hurtboxes) {
      if (atk.id === def.id) continue;
      const hbD = def.hitbox!;
      if (hbA.teamId === hbD.teamId) continue;
      const dBox = getHitboxWorldAabb(def);

      let isHit = false;
      if (hbA.shape === 'Sphere' && hbD.shape === 'Sphere') {
        const dist = Math.hypot(
          aBox.center[0] - dBox.center[0],
          aBox.center[1] - dBox.center[1],
          aBox.center[2] - dBox.center[2],
        );
        isHit = dist <= aBox.radius + dBox.radius;
      } else {
        isHit =
          Math.abs(aBox.center[0] - dBox.center[0]) <= aBox.half[0] + dBox.half[0] &&
          Math.abs(aBox.center[1] - dBox.center[1]) <= aBox.half[1] + dBox.half[1] &&
          Math.abs(aBox.center[2] - dBox.center[2]) <= aBox.half[2] + dBox.half[2];
      }

      if (isHit) {
        const mitigation = 100 / (100 + Math.max(0, hbD.armorRating));
        const mitigatedDamage = Number((hbA.damage * mitigation).toFixed(1));
        overlaps.push({
          attackerId: atk.id,
          attackerName: atk.name,
          defenderId: def.id,
          defenderName: def.name,
          rawDamage: hbA.damage,
          mitigatedDamage,
          contactPoint: [
            (aBox.center[0] + dBox.center[0]) * 0.5,
            (aBox.center[1] + dBox.center[1]) * 0.5,
            (aBox.center[2] + dBox.center[2]) * 0.5,
          ],
          teamAttacker: hbA.teamId,
          teamDefender: hbD.teamId,
        });
      }
    }
  }

  return overlaps;
}

export const PHYSICS_LAYER_NAMES = [
  'Default',
  'Player',
  'Environment',
  'Projectile',
  'Trigger',
  'Vehicle',
  'Water',
  'UI',
] as const;

export interface PhysicsSceneStats {
  backend: 'Rapier3D' | 'DeterministicFallback';
  rigidbodyCount: number;
  dynamicCount: number;
  staticCount: number;
  kinematicCount: number;
  colliderCount: number;
  jointCount: number;
  clothCount: number;
  collisionEventCount: number;
}

export class CollisionLayerMatrix {
  private masks: number[] = Array.from({ length: 16 }, () => 0xffff);

  public canCollide(layerA: number, layerB: number): boolean {
    const a = Math.max(0, Math.min(15, Math.round(layerA)));
    const b = Math.max(0, Math.min(15, Math.round(layerB)));
    return (this.masks[a] & (1 << b)) !== 0;
  }

  public setLayerCollision(layerA: number, layerB: number, enabled: boolean): void {
    const a = Math.max(0, Math.min(15, Math.round(layerA)));
    const b = Math.max(0, Math.min(15, Math.round(layerB)));
    if (enabled) {
      this.masks[a] |= 1 << b;
      this.masks[b] |= 1 << a;
    } else {
      this.masks[a] &= ~(1 << b);
      this.masks[b] &= ~(1 << a);
    }
  }

  public getMaskForLayer(layer: number): number {
    const idx = Math.max(0, Math.min(15, Math.round(layer)));
    return this.masks[idx] & 0xffff;
  }

  public syncFromScene(scene: SceneDocument): void {
    for (const ent of scene.entities) {
      if (!ent.collider?.enabled) continue;
      const layer = Math.max(0, Math.min(15, Math.round(ent.collider.layer ?? 0)));
      if (typeof ent.collider.collisionMask === 'number') {
        this.masks[layer] = ent.collider.collisionMask & 0xffff;
      }
    }
  }

  public applyToScene(scene: SceneDocument): SceneDocument {
    return {
      ...scene,
      entities: scene.entities.map((ent) => {
        if (!ent.collider) return ent;
        const layer = Math.max(0, Math.min(15, Math.round(ent.collider.layer ?? 0)));
        return {
          ...ent,
          collider: {
            ...ent.collider,
            layer,
            collisionMask: this.getMaskForLayer(layer),
          },
        };
      }),
    };
  }
}

export function getPhysicsSceneStats(
  scene: SceneDocument,
  world?: PhysicsWorld,
): PhysicsSceneStats {
  let rigidbodyCount = 0;
  let dynamicCount = 0;
  let staticCount = 0;
  let kinematicCount = 0;
  let colliderCount = 0;
  let jointCount = 0;
  let clothCount = 0;

  for (const ent of scene.entities) {
    if (!ent.active) continue;
    if (ent.rigidbody?.enabled) {
      rigidbodyCount += 1;
      if (ent.rigidbody.bodyType === 'Dynamic') dynamicCount += 1;
      else if (ent.rigidbody.bodyType === 'Kinematic') kinematicCount += 1;
      else staticCount += 1;
    }
    if (ent.collider?.enabled) colliderCount += 1;
    if (ent.joint?.enabled) jointCount += 1;
    if (ent.cloth?.enabled) clothCount += 1;
  }

  return {
    backend: world ? world.getBackendMode() : isRapierReady() ? 'Rapier3D' : 'DeterministicFallback',
    rigidbodyCount,
    dynamicCount,
    staticCount,
    kinematicCount,
    colliderCount,
    jointCount,
    clothCount,
    collisionEventCount: world ? world.getCollisionEvents().length : 0,
  };
}

export interface CharacterControllerStepResult {
  grounded: boolean;
  slopeAngleDeg: number;
  steppedUp: boolean;
  ridingPlatformId: string | null;
  pushedEntityIds: string[];
}

const platformCarryState = new Map<string, { platformId: string; prevPos: Vec3 }>();

/**
 * Kinematic Character Controller supporting slope limits, auto-step stairs,
 * dynamic rigidbody pushing, and moving platform delta carry.
 */
export function stepKinematicCharacterController(
  entity: EntityData,
  scene: SceneDocument,
  input: { w: boolean; a: boolean; s: boolean; d: boolean; space: boolean; shift: boolean },
  dt: number,
  pushImpulseStrength = 4.5,
): CharacterControllerStepResult {
  const cc = entity.characterController;
  if (!cc || !cc.enabled || dt <= 0) {
    return {
      grounded: Boolean(cc?.grounded),
      slopeAngleDeg: 0,
      steppedUp: false,
      ridingPlatformId: null,
      pushedEntityIds: [],
    };
  }

  const pushedEntityIds: string[] = [];
  let steppedUp = false;
  let ridingPlatformId: string | null = null;

  // 1. Moving platform carry if currently supported by a kinematic/moving platform
  const supportBelow = findSupportSurfaceBelow(entity, scene);
  if (supportBelow.platformEntity && cc.grounded) {
    ridingPlatformId = supportBelow.platformEntity.id;
    const key = entity.id;
    const prev = platformCarryState.get(key);
    const curPlatPos = supportBelow.platformEntity.transform.position;
    if (prev && prev.platformId === ridingPlatformId) {
      entity.transform.position[0] += curPlatPos[0] - prev.prevPos[0];
      entity.transform.position[1] += curPlatPos[1] - prev.prevPos[1];
      entity.transform.position[2] += curPlatPos[2] - prev.prevPos[2];
    }
    platformCarryState.set(key, {
      platformId: ridingPlatformId,
      prevPos: [curPlatPos[0], curPlatPos[1], curPlatPos[2]],
    });
  } else {
    platformCarryState.delete(entity.id);
  }

  // 2. Desired horizontal motion
  const speedMul = input.shift ? cc.sprintMultiplier : 1.0;
  let moveX = 0;
  let moveZ = 0;
  if (input.w) moveZ -= 1;
  if (input.s) moveZ += 1;
  if (input.a) moveX -= 1;
  if (input.d) moveX += 1;

  const len = Math.hypot(moveX, moveZ);
  const charRadius = Math.max(0.2, cc.radius ?? 0.4);
  const charHalfH = Math.max(0.4, (cc.height ?? 1.8) * 0.5);

  if (len > 1e-4) {
    moveX /= len;
    moveZ /= len;
    const v = cc.moveSpeed * speedMul;
    let tryX = entity.transform.position[0] + moveX * v * dt;
    let tryZ = entity.transform.position[2] + moveZ * v * dt;
    const footY = entity.transform.position[1] - charHalfH;

    // Slope limit check against terrain gradient before committing horizontal step
    const slopeBefore = computeTerrainSlopeDeg(entity.transform.position[0], entity.transform.position[2], scene);
    const hHere = terrainHeightAt(entity.transform.position[0], entity.transform.position[2], scene);
    const hNext = terrainHeightAt(tryX, tryZ, scene);
    const stepHoriz = Math.max(1e-4, Math.hypot(tryX - entity.transform.position[0], tryZ - entity.transform.position[2]));
    const climbSlopeDeg = (Math.atan2(Math.max(0, hNext - hHere), stepHoriz) * 180) / Math.PI;
    const slopeLimit = Math.max(5, Math.min(85, cc.slopeLimitDeg ?? 45));

    if (climbSlopeDeg > slopeLimit || slopeBefore > slopeLimit) {
      // Reject uphill climb beyond slope limit; slide laterally/downhill
      tryX = entity.transform.position[0];
      tryZ = entity.transform.position[2];
    }

    // Resolve horizontal obstacle collisions, stair auto-step, and dynamic body pushing
    for (const other of scene.entities) {
      if (!other.active || other.id === entity.id) continue;
      if (!other.collider?.enabled || other.collider.isTrigger) continue;
      if (other.meshRenderer?.meshType === 'Terrain' || other.meshRenderer?.meshType === 'WaterPlane') continue;

      const b = computeColliderBounds(other);
      const topY = b.max[1];
      const botY = b.min[1];
      const curTopY = entity.transform.position[1] + charHalfH;

      // Vertical overlap check at attempted X/Z
      if (curTopY <= botY + 0.05 || footY >= topY - 0.02) continue;

      const minX = b.min[0] - charRadius;
      const maxX = b.max[0] + charRadius;
      const minZ = b.min[2] - charRadius;
      const maxZ = b.max[2] + charRadius;

      if (tryX > minX && tryX < maxX && tryZ > minZ && tryZ < maxZ) {
        const stepHeight = topY - footY;
        const maxStep = Math.max(0.05, cc.stepOffset ?? 0.35);

        if (other.rigidbody?.enabled && other.rigidbody.bodyType === 'Dynamic') {
          // Push dynamic rigidbody outward along movement direction
          if (!other.rigidbody.velocity) other.rigidbody.velocity = [0, 0, 0];
          const pushScale = pushImpulseStrength / Math.max(0.5, other.rigidbody.mass);
          other.rigidbody.velocity[0] += moveX * pushScale * dt * 12;
          other.rigidbody.velocity[2] += moveZ * pushScale * dt * 12;
          other.transform.position[0] += moveX * v * dt * 0.65;
          other.transform.position[2] += moveZ * v * dt * 0.65;
          pushedEntityIds.push(other.id);
        } else if (stepHeight > 0 && stepHeight <= maxStep && cc.grounded) {
          // Auto-step onto low stair / ledge
          entity.transform.position[1] = topY + charHalfH + 0.01;
          steppedUp = true;
        } else {
          // Slide along nearest wall face
          const dxMin = Math.abs(tryX - minX);
          const dxMax = Math.abs(maxX - tryX);
          const dzMin = Math.abs(tryZ - minZ);
          const dzMax = Math.abs(maxZ - tryZ);
          const best = Math.min(dxMin, dxMax, dzMin, dzMax);
          if (best === dxMin) tryX = minX;
          else if (best === dxMax) tryX = maxX;
          else if (best === dzMin) tryZ = minZ;
          else tryZ = maxZ;
        }
      }
    }

    entity.transform.position[0] = tryX;
    entity.transform.position[2] = tryZ;
    entity.transform.rotation[1] = (Math.atan2(moveX, moveZ) * 180) / Math.PI;
  }

  // 3. Vertical grounding + jump + gravity
  const postSupport = findSupportSurfaceBelow(entity, scene);
  const terrainY = terrainHeightAt(entity.transform.position[0], entity.transform.position[2], scene);
  const floorY = Math.max(terrainY, postSupport.surfaceY);
  const minEntityY = floorY + charHalfH;

  if (!cc.moveVelocity) cc.moveVelocity = [0, 0, 0];
  if (entity.transform.position[1] <= minEntityY + 0.04) {
    cc.grounded = true;
    entity.transform.position[1] = minEntityY;
    if (cc.moveVelocity[1] < 0) cc.moveVelocity[1] = 0;
    if (input.space) {
      cc.moveVelocity[1] = cc.jumpForce;
      cc.grounded = false;
    }
  } else {
    cc.grounded = false;
    cc.moveVelocity[1] -= 9.81 * dt;
  }

  entity.transform.position[1] += cc.moveVelocity[1] * dt;
  if (entity.transform.position[1] < minEntityY) {
    entity.transform.position[1] = minEntityY;
    cc.moveVelocity[1] = 0;
    cc.grounded = true;
  }

  const slopeAngleDeg = computeTerrainSlopeDeg(entity.transform.position[0], entity.transform.position[2], scene);
  return {
    grounded: cc.grounded,
    slopeAngleDeg,
    steppedUp,
    ridingPlatformId,
    pushedEntityIds,
  };
}

function computeTerrainSlopeDeg(x: number, z: number, scene: SceneDocument): number {
  const eps = 0.25;
  const gx = (terrainHeightAt(x + eps, z, scene) - terrainHeightAt(x - eps, z, scene)) / (2 * eps);
  const gz = (terrainHeightAt(x, z + eps, scene) - terrainHeightAt(x, z - eps, scene)) / (2 * eps);
  return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
}

function findSupportSurfaceBelow(
  entity: EntityData,
  scene: SceneDocument,
): { surfaceY: number; platformEntity: EntityData | null } {
  const px = entity.transform.position[0];
  const py = entity.transform.position[1];
  const pz = entity.transform.position[2];
  const charHalfH = Math.max(0.4, (entity.characterController?.height ?? 1.8) * 0.5);
  const footY = py - charHalfH;
  const charR = Math.max(0.15, entity.characterController?.radius ?? 0.4) * 0.6;

  let bestY = -Infinity;
  let bestEnt: EntityData | null = null;
  for (const other of scene.entities) {
    if (!other.active || other.id === entity.id || !other.collider?.enabled || other.collider.isTrigger) continue;
    if (other.meshRenderer?.meshType === 'Terrain' || other.meshRenderer?.meshType === 'WaterPlane') continue;
    const b = computeColliderBounds(other);
    if (
      px + charR >= b.min[0] &&
      px - charR <= b.max[0] &&
      pz + charR >= b.min[2] &&
      pz - charR <= b.max[2] &&
      b.max[1] <= footY + 0.45 &&
      b.max[1] > bestY
    ) {
      bestY = b.max[1];
      bestEnt = other;
    }
  }
  return { surfaceY: bestY, platformEntity: bestEnt };
}


