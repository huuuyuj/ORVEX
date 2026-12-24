import { PhysicsWorld } from './physicsWorld';
import { EntityData, SceneDocument, Vec3 } from '../core/types';

export type ProjectileAmmoKind = 'HeavyIron' | 'BouncyRubber' | 'PlasmaOrb';

export interface ActiveProjectile {
  id: string;
  entityId: string;
  kind: ProjectileAmmoKind;
  ageSec: number;
  maxAgeSec: number;
  impactedCount: number;
}

export interface PhysicsGrabState {
  grabbedEntityId: string | null;
  holdDistance: number;
  targetWorldPos: Vec3;
  hoverTargetId: string | null;
  hoverTargetName: string | null;
  flashlightOn: boolean;
  activeAmmo: ProjectileAmmoKind;
  shotsFired: number;
  objectsGrabbed: number;
  impactsTriggered: number;
}

export function createInitialPlayerPhysicsState(): PhysicsGrabState {
  return {
    grabbedEntityId: null,
    holdDistance: 4.0,
    targetWorldPos: [0, 0, 0],
    hoverTargetId: null,
    hoverTargetName: null,
    flashlightOn: false,
    activeAmmo: 'HeavyIron',
    shotsFired: 0,
    objectsGrabbed: 0,
    impactsTriggered: 0,
  };
}

export function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-6) return [0, 0, -1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function clampHoldDistance(dist: number): number {
  return Math.max(1.8, Math.min(12.0, Number.isFinite(dist) ? dist : 4.0));
}

export function computeGrabTargetPoint(
  cameraPos: Vec3,
  cameraDir: Vec3,
  holdDistance: number,
): Vec3 {
  const dir = normalizeVec3(cameraDir);
  const d = clampHoldDistance(holdDistance);
  return [
    cameraPos[0] + dir[0] * d,
    cameraPos[1] + dir[1] * d,
    cameraPos[2] + dir[2] * d,
  ];
}

/**
 * Raycasts from camera into the scene to detect grabbable Dynamic RigidBody entities.
 */
export function findGrabbableTarget(
  scene: SceneDocument,
  physicsWorld: PhysicsWorld,
  cameraPos: Vec3,
  cameraDir: Vec3,
  maxRange = 14,
): { entityId: string | null; entityName: string | null; distance: number } {
  const dir = normalizeVec3(cameraDir);
  const origin: Vec3 = [
    cameraPos[0] + dir[0] * 0.45,
    cameraPos[1] + dir[1] * 0.45,
    cameraPos[2] + dir[2] * 0.45,
  ];
  const hit = physicsWorld.raycast(scene, origin, dir, maxRange);
  if (!hit.hit || !hit.entityId) {
    return { entityId: null, entityName: null, distance: maxRange };
  }
  const ent = scene.entities.find((e) => e.id === hit.entityId && e.active);
  if (!ent || !ent.rigidbody?.enabled || ent.rigidbody.bodyType !== 'Dynamic') {
    return { entityId: null, entityName: null, distance: hit.distance };
  }
  return {
    entityId: ent.id,
    entityName: ent.name,
    distance: Math.max(1.8, hit.distance + 0.45),
  };
}

export function tryToggleGrabEntity(
  state: PhysicsGrabState,
  scene: SceneDocument,
  physicsWorld: PhysicsWorld,
  cameraPos: Vec3,
  cameraDir: Vec3,
): { grabbed: boolean; entityId: string | null; entityName: string | null } {
  if (state.grabbedEntityId) {
    state.grabbedEntityId = null;
    return { grabbed: false, entityId: null, entityName: null };
  }
  const target = findGrabbableTarget(scene, physicsWorld, cameraPos, cameraDir, 14);
  if (!target.entityId) {
    return { grabbed: false, entityId: null, entityName: null };
  }
  state.grabbedEntityId = target.entityId;
  state.holdDistance = clampHoldDistance(target.distance);
  state.targetWorldPos = computeGrabTargetPoint(cameraPos, cameraDir, state.holdDistance);
  state.objectsGrabbed += 1;
  return { grabbed: true, entityId: target.entityId, entityName: target.entityName };
}

/**
 * Applies a spring-damper velocity pull on the currently grabbed entity toward the camera hold point.
 */
export function stepPhysicsGrabber(
  state: PhysicsGrabState,
  scene: SceneDocument,
  cameraPos: Vec3,
  cameraDir: Vec3,
  dt: number,
): boolean {
  if (!state.grabbedEntityId) return false;
  const ent = scene.entities.find((e) => e.id === state.grabbedEntityId && e.active);
  if (!ent || !ent.rigidbody?.enabled || ent.rigidbody.bodyType !== 'Dynamic') {
    state.grabbedEntityId = null;
    return false;
  }

  const target = computeGrabTargetPoint(cameraPos, cameraDir, state.holdDistance);
  state.targetWorldPos = target;

  const pos = ent.transform.position;
  const dx = target[0] - pos[0];
  const dy = target[1] - pos[1];
  const dz = target[2] - pos[2];

  // Spring velocity proportional to displacement with velocity clamp to avoid tunneling
  const stiffness = 12.5;
  const maxSpeed = 24;
  let vx = dx * stiffness;
  let vy = dy * stiffness;
  let vz = dz * stiffness;
  const spd = Math.hypot(vx, vy, vz);
  if (spd > maxSpeed) {
    const scale = maxSpeed / spd;
    vx *= scale;
    vy *= scale;
    vz *= scale;
  }

  // Compensate gravity slightly while held
  const gravComp = ent.rigidbody.useGravity !== false ? 9.81 * Math.min(0.05, Math.max(0.005, dt)) : 0;
  ent.rigidbody.velocity = [vx, vy + gravComp, vz];
  return true;
}

export function throwGrabbedEntity(
  state: PhysicsGrabState,
  scene: SceneDocument,
  cameraDir: Vec3,
  throwSpeed = 22,
): { thrown: boolean; entityId: string | null } {
  if (!state.grabbedEntityId) return { thrown: false, entityId: null };
  const ent = scene.entities.find((e) => e.id === state.grabbedEntityId && e.active);
  const thrownId = state.grabbedEntityId;
  state.grabbedEntityId = null;
  if (!ent || !ent.rigidbody?.enabled) {
    return { thrown: false, entityId: null };
  }
  const dir = normalizeVec3(cameraDir);
  ent.rigidbody.velocity = [
    dir[0] * throwSpeed,
    dir[1] * throwSpeed + 2.2,
    dir[2] * throwSpeed,
  ];
  return { thrown: true, entityId: thrownId };
}

export function getAmmoPresetSpec(kind: ProjectileAmmoKind): {
  speed: number;
  mass: number;
  restitution: number;
  radius: number;
  color: [number, number, number, number];
  emissive: [number, number, number];
  emissiveStrength: number;
} {
  if (kind === 'BouncyRubber') {
    return {
      speed: 24,
      mass: 0.75,
      restitution: 0.94,
      radius: 0.24,
      color: [0.16, 0.92, 0.54, 1],
      emissive: [0.08, 0.65, 0.35],
      emissiveStrength: 0.45,
    };
  }
  if (kind === 'PlasmaOrb') {
    return {
      speed: 32,
      mass: 1.6,
      restitution: 0.62,
      radius: 0.22,
      color: [0.22, 0.78, 1.0, 1],
      emissive: [0.25, 0.85, 1.0],
      emissiveStrength: 2.6,
    };
  }
  return {
    speed: 28,
    mass: 4.5,
    restitution: 0.38,
    radius: 0.26,
    color: [0.22, 0.25, 0.3, 1],
    emissive: [0.95, 0.42, 0.14],
    emissiveStrength: 0.3,
  };
}

export function spawnPhysicsProjectile(
  scene: SceneDocument,
  state: PhysicsGrabState,
  projectiles: ActiveProjectile[],
  cameraPos: Vec3,
  cameraDir: Vec3,
  makeId: () => string,
): { entity: EntityData; projectile: ActiveProjectile } {
  const dir = normalizeVec3(cameraDir);
  const spec = getAmmoPresetSpec(state.activeAmmo);
  const entId = makeId();
  const spawnPos: Vec3 = [
    cameraPos[0] + dir[0] * 1.15,
    cameraPos[1] + dir[1] * 1.15,
    cameraPos[2] + dir[2] * 1.15,
  ];
  const entity: EntityData = {
    id: entId,
    name: `Projectile_${state.activeAmmo}_${state.shotsFired + 1}`,
    tag: 'Projectile',
    active: true,
    parentId: null,
    transform: {
      position: spawnPos,
      rotation: [0, 0, 0],
      scale: [spec.radius * 2, spec.radius * 2, spec.radius * 2],
    },
    meshRenderer: {
      enabled: true,
      meshType: 'Sphere',
      meshAssetPath: '',
      materialAssetPath: '',
      albedoTexturePath: '',
      albedoColor: spec.color,
      metallic: state.activeAmmo === 'HeavyIron' ? 0.85 : 0.12,
      roughness: state.activeAmmo === 'BouncyRubber' ? 0.35 : 0.24,
      clearcoat: state.activeAmmo === 'BouncyRubber' ? 0.6 : 0.1,
      normalStrength: 1,
      textureTiling: [1, 1],
      emissiveColor: spec.emissive,
      emissiveStrength: spec.emissiveStrength,
      castShadows: true,
      receiveShadows: true,
      doubleSided: false,
    },
    rigidbody: {
      enabled: true,
      bodyType: 'Dynamic',
      mass: spec.mass,
      drag: 0.04,
      angularDrag: 0.15,
      useGravity: state.activeAmmo !== 'PlasmaOrb',
      ccdEnabled: true,
      velocity: [dir[0] * spec.speed, dir[1] * spec.speed + (state.activeAmmo === 'PlasmaOrb' ? 0 : 1.4), dir[2] * spec.speed],
    },
    collider: {
      enabled: true,
      shape: 'Sphere',
      size: [1, 1, 1],
      center: [0, 0, 0],
      radius: 0.5,
      height: 1,
      isTrigger: false,
      material: {
        dynamicFriction: 0.3,
        staticFriction: 0.35,
        restitution: spec.restitution,
      },
    },
  };

  scene.entities.push(entity);
  const projectile: ActiveProjectile = {
    id: makeId(),
    entityId: entId,
    kind: state.activeAmmo,
    ageSec: 0,
    maxAgeSec: 8.5,
    impactedCount: 0,
  };
  projectiles.push(projectile);
  state.shotsFired += 1;

  // Cap active runtime projectiles at 24 for smooth FPS
  while (projectiles.length > 24) {
    const oldest = projectiles.shift();
    if (oldest) {
      const idx = scene.entities.findIndex((e) => e.id === oldest.entityId);
      if (idx >= 0) scene.entities.splice(idx, 1);
    }
  }

  return { entity, projectile };
}

/**
 * Applies an inverse-square radial shockwave impulse to all dynamic RigidBodies within radius.
 */
export function applyRadialExplosionImpulse(
  scene: SceneDocument,
  epicenter: Vec3,
  radius = 7.5,
  maxImpulse = 16.0,
): string[] {
  const affected: string[] = [];
  const rMax = Math.max(0.5, radius);

  for (const ent of scene.entities) {
    if (!ent.active || !ent.rigidbody?.enabled || ent.rigidbody.bodyType !== 'Dynamic') continue;
    const dx = ent.transform.position[0] - epicenter[0];
    const dy = ent.transform.position[1] - epicenter[1] + 0.35;
    const dz = ent.transform.position[2] - epicenter[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist > rMax) continue;

    const falloff = Math.pow(1 - dist / rMax, 1.5);
    const invLen = dist > 1e-4 ? 1 / dist : 0;
    const impulse = (maxImpulse * falloff) / Math.max(0.4, ent.rigidbody.mass * 0.45);
    const cur = ent.rigidbody.velocity ?? [0, 0, 0];
    ent.rigidbody.velocity = [
      cur[0] + dx * invLen * impulse,
      cur[1] + Math.max(0.35, dy * invLen) * impulse,
      cur[2] + dz * invLen * impulse,
    ];
    affected.push(ent.id);
  }
  return affected;
}
