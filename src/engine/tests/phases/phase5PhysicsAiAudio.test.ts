import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import { PhysicsWorld, stepKinematicCharacterController } from '../../physics/physicsWorld';
import { applyDynamicNavObstacles, bakeNavMesh, findNavPath, stepNavMeshAgents } from '../../world/navMesh';
import {
  createDefaultAIBehaviorTree,
  createGameplayRuntimeState,
  evaluateBehaviorTreeWithTrace,
  stepAIBrains,
} from '../../gameplay/gameplaySystems';
import {
  AUDIO_MIXER_GROUPS,
  OrvexAudioRuntime,
  computeDopplerPitchScale,
  evaluateAudioOcclusionFactor,
  evaluateReverbMixAtPoint,
} from '../../audio/audio';
import type { EntityData, SceneDocument, Vec3 } from '../../core/types';

type PresetKind = Parameters<typeof createEntityInScene>[1]['preset'];

function makeEmptyScene(name = 'Phase5Test'): SceneDocument {
  const base = createDefaultScene();
  base.sceneName = name;
  base.entities = [];
  return base;
}

function spawn(
  sceneHolder: { s: SceneDocument },
  name: string,
  preset: PresetKind = 'Empty',
  pos: Vec3 = [0, 0, 0],
): EntityData {
  const res = createEntityInScene(sceneHolder.s, { name, preset });
  sceneHolder.s = res.scene;
  const ent = sceneHolder.s.entities.find((e) => e.id === res.createdId)!;
  ent.transform.position = [...pos];
  return ent;
}

test('Phase 5: Swept CCD prevents high-speed projectiles from tunneling through thin walls', () => {
  const sh = { s: makeEmptyScene() };
  const wall = spawn(sh, 'ThinWall', 'Cube', [0, 1, 5]);
  wall.transform.scale = [8, 4, 0.3];
  wall.rigidbody = undefined;
  wall.collider = {
    enabled: true,
    shape: 'Box',
    size: [1, 1, 1],
    center: [0, 0, 0],
    radius: 0.5,
    height: 1,
    isTrigger: false,
    material: { dynamicFriction: 0.5, staticFriction: 0.6, restitution: 0.2 },
  };

  const bullet = spawn(sh, 'Bullet', 'Sphere', [0, 1, 0]);
  bullet.rigidbody = {
    enabled: true,
    bodyType: 'Dynamic',
    mass: 0.5,
    drag: 0,
    angularDrag: 0.05,
    useGravity: false,
    useBuoyancy: false,
    buoyancyDensity: 1,
    ccdEnabled: true,
    velocity: [0, 0, 500],
    angularVelocity: [0, 0, 0],
  };
  bullet.collider = {
    enabled: true,
    shape: 'Sphere',
    size: [0.3, 0.3, 0.3],
    center: [0, 0, 0],
    radius: 0.25,
    height: 0.5,
    isTrigger: false,
    material: { dynamicFriction: 0.2, staticFriction: 0.2, restitution: 0.3 },
  };

  const physics = new PhysicsWorld();
  physics.step(sh.s, 0.016, 0.016);

  assert.ok(bullet.transform.position[2] < 5.0);
  assert.ok(
    physics
      .getCollisionEvents()
      .some((ev) => ev.entityAId === bullet.id || ev.entityBId === bullet.id),
  );
});

test('Phase 5: Solves Fixed & Hinge joints and 4-wheel Raycast Vehicle suspension', () => {
  const sh = { s: makeEmptyScene() };
  const anchor = spawn(sh, 'Anchor', 'Empty', [0, 6, 0]);
  const hung = spawn(sh, 'HungPart', 'Cube', [0, 1, 0]);
  hung.rigidbody = {
    enabled: true,
    bodyType: 'Dynamic',
    mass: 1,
    drag: 0.05,
    angularDrag: 0.05,
    useGravity: false,
    useBuoyancy: false,
    buoyancyDensity: 1,
    ccdEnabled: false,
    velocity: [0, 0, 0],
    angularVelocity: [0, 0, 0],
  };
  hung.joint = {
    enabled: true,
    jointType: 'Fixed',
    connectedEntityId: anchor.id,
    restLength: 1.0,
    stiffness: 65,
    damping: 4,
    anchor: [0, 0, 0],
    axis: [0, 1, 0],
  };

  const hingeFollower = spawn(sh, 'HingeDoor', 'Cube', [2, 3, 0]);
  hingeFollower.rigidbody = {
    enabled: true,
    bodyType: 'Dynamic',
    mass: 1,
    drag: 0.05,
    angularDrag: 0.05,
    useGravity: false,
    useBuoyancy: false,
    buoyancyDensity: 1,
    ccdEnabled: false,
    velocity: [0, 0, 0],
    angularVelocity: [1, 2, 3],
  };
  hingeFollower.joint = {
    enabled: true,
    jointType: 'Hinge',
    connectedEntityId: anchor.id,
    restLength: 2,
    stiffness: 40,
    damping: 3,
    axis: [0, 1, 0],
  };

  const terrain = spawn(sh, 'FlatFloor', 'Terrain', [0, 0, 0]);
  terrain.meshRenderer!.heightmapData = new Array(65 * 65).fill(0);

  const car = spawn(sh, 'Buggy', 'Empty', [0, 0.75, 0]);
  car.rigidbody = {
    enabled: true,
    bodyType: 'Dynamic',
    mass: 100,
    drag: 0.02,
    angularDrag: 0.2,
    useGravity: true,
    useBuoyancy: false,
    buoyancyDensity: 1,
    velocity: [0, 0, 0],
    angularVelocity: [0, 0, 0],
  };
  car.vehicle = {
    enabled: true,
    engineForce: 2200,
    brakeForce: 800,
    maxSteerDeg: 28,
    suspensionRestLength: 0.45,
    suspensionStiffness: 42,
    suspensionDamping: 4.5,
    wheelRadius: 0.36,
    gearRatio: 3.4,
    throttleInput: 1,
    steerInput: 0.4,
    brakeActive: false,
    currentSpeedKmh: 0,
  };

  const physics = new PhysicsWorld();
  for (let i = 0; i < 15; i++) {
    physics.step(sh.s, 0.016, i * 0.016);
  }

  assert.ok(hung.transform.position[1] > 3.5);
  assert.ok(Math.abs(hingeFollower.rigidbody!.angularVelocity![0]) < 1e-3);
  assert.equal(car.vehicle!.groundedWheelCount, 4);
  assert.equal(car.vehicle!.wheelCompressions?.length, 4);
  assert.ok(car.transform.position[2] > 0.01);
});

test('Phase 5: Kinematic Character Controller moving platforms and dynamic body pushing', () => {
  const sh = { s: makeEmptyScene() };

  const platform = spawn(sh, 'MovingPlat', 'Cube', [0, 0, 0]);
  platform.rigidbody = {
    enabled: true,
    bodyType: 'Kinematic',
    mass: 100,
    drag: 0,
    angularDrag: 0,
    useGravity: false,
    useBuoyancy: false,
    buoyancyDensity: 1,
    velocity: [0, 0, 0],
    angularVelocity: [0, 0, 0],
  };
  platform.collider = {
    enabled: true,
    shape: 'Box',
    size: [6, 0.5, 6],
    center: [0, 0, 0],
    radius: 1,
    height: 0.5,
    isTrigger: false,
    material: { dynamicFriction: 0.6, staticFriction: 0.6, restitution: 0 },
  };

  const crate = spawn(sh, 'PushCrate', 'Cube', [0, 1.25, -1.35]);
  crate.rigidbody = {
    enabled: true,
    bodyType: 'Dynamic',
    mass: 1.5,
    drag: 0.1,
    angularDrag: 0.1,
    useGravity: false,
    useBuoyancy: false,
    buoyancyDensity: 1,
    velocity: [0, 0, 0],
    angularVelocity: [0, 0, 0],
  };
  crate.collider = {
    enabled: true,
    shape: 'Box',
    size: [1, 1.5, 1],
    center: [0, 0, 0],
    radius: 0.5,
    height: 1.5,
    isTrigger: false,
    material: { dynamicFriction: 0.4, staticFriction: 0.4, restitution: 0.1 },
  };

  const player = spawn(sh, 'Player', 'Capsule', [0, 1.15, 0]);
  player.collider = undefined;
  player.characterController = {
    enabled: true,
    moveSpeed: 6,
    sprintMultiplier: 1.5,
    jumpForce: 6,
    slopeLimitDeg: 45,
    stepOffset: 0.45,
    grounded: true,
    radius: 0.4,
    height: 1.8,
    moveVelocity: [0, 0, 0],
  };

  const idleInput = { w: false, a: false, s: false, d: false, space: false, shift: false };
  stepKinematicCharacterController(player, sh.s, idleInput, 0.016);
  platform.transform.position[0] += 1.5;
  const carryRes = stepKinematicCharacterController(player, sh.s, idleInput, 0.016);
  assert.equal(carryRes.ridingPlatformId, platform.id);
  assert.ok(Math.abs(player.transform.position[0] - 1.5) < 1e-2);

  crate.transform.position[0] = player.transform.position[0];
  crate.transform.position[2] = player.transform.position[2] - 0.9;
  const forwardRes = stepKinematicCharacterController(
    player,
    sh.s,
    { w: true, a: false, s: false, d: false, space: false, shift: false },
    0.05,
  );
  assert.ok(forwardRes.pushedEntityIds.includes(crate.id));
  assert.ok(crate.rigidbody!.velocity![2] < 0);
});

test('Phase 5: ParticleEmitter Mesh shape, curves, turbulence, world bounce collision, trails, and death sub-emitters', () => {
  const sh = { s: makeEmptyScene() };
  const childBurst = spawn(sh, 'DeathSpark', 'Empty', [0, 0, 0]);
  childBurst.particleEmitter = {
    enabled: true,
    maxParticles: 40,
    emissionRate: 0,
    lifetime: 1.0,
    startSpeed: 2,
    startSize: 0.1,
    endSize: 0.02,
    gravityScale: 0,
    shape: 'Sphere',
    spreadDeg: 60,
    startColor: [1, 1, 0, 1],
    endColor: [1, 0, 0, 0],
    burstCount: 0,
  };

  const emitter = spawn(sh, 'VfxSource', 'Empty', [0, 0.25, 0]);
  emitter.particleEmitter = {
    enabled: true,
    maxParticles: 30,
    emissionRate: 40,
    lifetime: 0.12,
    startSpeed: -4,
    startSize: 0.4,
    endSize: 0.1,
    gravityScale: 1,
    shape: 'Mesh',
    spreadDeg: 25,
    startColor: [0.2, 0.8, 1, 1],
    endColor: [1, 0.2, 0.5, 0],
    colorOverLifetime: [
      { t: 0, color: [0.1, 0.9, 1, 1] },
      { t: 1, color: [1, 0.1, 0.2, 0] },
    ],
    sizeOverLifetime: [
      { t: 0, size: 0.5 },
      { t: 1, size: 0.05 },
    ],
    turbulenceStrength: 2.0,
    turbulenceFrequency: 1.5,
    collisionEnabled: true,
    collisionBounce: 0.7,
    collisionDampen: 0.1,
    trailEnabled: true,
    trailLength: 6,
    trailWidth: 0.08,
    subEmitterOnDeathEntityId: childBurst.id,
    subEmitterBurstCount: 3,
    burstCount: 4,
  };

  const physics = new PhysicsWorld();
  for (let i = 0; i < 10; i++) {
    physics.step(sh.s, 0.03, i * 0.03);
  }

  const parentParticles = physics.getParticlePools().get(emitter.id)?.particles ?? [];
  const childParticles = physics.getParticlePools().get(childBurst.id)?.particles ?? [];
  assert.ok(parentParticles.length > 0);
  assert.ok((parentParticles[0].trail?.length ?? 0) >= 2);
  assert.ok(childParticles.length > 0);
});

test('Phase 5: NavMesh polygon regions, dynamic NavObstacles, OffMeshLinks, RVO avoidance, and AI BT Debugger', () => {
  const sh = { s: makeEmptyScene() };
  const nav = bakeNavMesh(sh.s, {
    halfExtent: 10,
    cellSize: 1,
    offMeshLinks: [
      {
        id: 'gap_jump',
        start: [-4, 0, 0],
        end: [4, 0, 0],
        kind: 'Jump',
        bidirectional: true,
        costMultiplier: 0.5,
      },
    ],
  });
  sh.s.navMesh = nav;
  assert.ok((nav.polygons?.length ?? 0) > 0);
  assert.equal(nav.offMeshLinks?.length, 1);

  const door = spawn(sh, 'SlidingGate', 'Cube', [0, 1, 0]);
  door.collider = undefined;
  door.navObstacle = { enabled: true, shape: 'Box', size: [2, 2, 10], radius: 1, carveOnlyWhenStationary: false };

  const carved = applyDynamicNavObstacles(nav, sh.s);
  assert.ok(carved.walkableCount < nav.walkableCount);

  const linkPath = findNavPath(nav, [-4, 0, 0], [4, 0, 0], sh.s);
  assert.ok(linkPath.length > 0);

  const a1 = spawn(sh, 'AgentA', 'Capsule', [0, 0, -2]);
  a1.navMeshAgent = {
    enabled: true,
    speed: 4,
    angularSpeed: 180,
    stoppingDistance: 0.2,
    autoBraking: true,
    destination: [0, 0, 4],
    avoidanceEnabled: true,
    avoidanceRadius: 1.0,
    maxAvoidanceForce: 6,
  };
  const a2 = spawn(sh, 'AgentB', 'Capsule', [0.05, 0, -1.6]);
  a2.navMeshAgent = {
    enabled: true,
    speed: 4,
    angularSpeed: 180,
    stoppingDistance: 0.2,
    autoBraking: true,
    destination: [0, 0, -4],
    avoidanceEnabled: true,
    avoidanceRadius: 1.0,
    maxAvoidanceForce: 6,
  };
  stepNavMeshAgents(sh.s, 0.1);
  const sepAfter = Math.hypot(
    a1.transform.position[0] - a2.transform.position[0],
    a1.transform.position[2] - a2.transform.position[2],
  );
  assert.ok(sepAfter > 0.4);

  const player = spawn(sh, 'Hero', 'Capsule', [0, 0, 2]);
  player.tag = 'Player';
  player.health = {
    enabled: true,
    currentHp: 100,
    maxHp: 100,
    shield: 0,
    maxShield: 0,
    armor: 0,
    regenPerSec: 0,
    teamId: 1,
    invulnerable: false,
    onDeathAction: 'Deactivate',
    respawnDelaySec: 3,
  };
  const ai = spawn(sh, 'GuardAI', 'Capsule', [0, 0, 0]);
  ai.aiBrain = {
    enabled: true,
    behaviorMode: 'ChaseAndAttack',
    targetTag: 'Player',
    alertState: 'Idle',
    sightRange: 14,
    sightFovDeg: 180,
    hearingRadius: 10,
    patrolWaypoints: [],
    attackRange: 3,
    attackDamage: 10,
    attackCooldownSec: 1,
    behaviorTree: createDefaultAIBehaviorTree('ChaseAndAttack'),
  };
  const runtime = createGameplayRuntimeState();
  stepAIBrains(sh.s, 0.05, runtime);

  assert.equal(ai.aiBrain!.blackboard?.canSeeTarget, true);
  assert.equal(ai.aiBrain!.lastBtTrace?.bt_can_see, 'Success');
  assert.equal(ai.aiBrain!.lastBtTrace?.bt_root, 'Running');

  const trace: Record<string, 'Success' | 'Failure' | 'Running'> = {};
  const repStatus = evaluateBehaviorTreeWithTrace(
    {
      id: 'rep',
      kind: 'Repeater',
      label: 'Repeat2',
      repeatCount: 2,
      children: [{ id: 'act', kind: 'Action', label: 'Ping', key: 'pinged' }],
    },
    { pinged: false },
    trace,
  );
  assert.equal(repStatus, 'Success');
  assert.equal(trace.rep, 'Success');
  assert.equal(trace.act, 'Success');
});

test('Phase 5: Audio BGM/UI buses, multi-wall fractional occlusion, Doppler pitch, and multi-zone reverb blend', () => {
  assert.ok(AUDIO_MIXER_GROUPS.includes('BGM'));
  assert.ok(AUDIO_MIXER_GROUPS.includes('UI'));

  const runtime = new OrvexAudioRuntime();
  runtime.setBusConfig('BGM', { volume: 0.4 });
  const buses = runtime.getAudioTelemetry().buses;
  assert.ok(Math.abs((buses.find((b) => b.group === 'BGM')?.volume ?? 0) - 0.4) < 1e-3);
  assert.ok(Math.abs((buses.find((b) => b.group === 'Music')?.volume ?? 0) - 0.4) < 1e-3);

  const sh = { s: makeEmptyScene() };
  const wall1 = spawn(sh, 'Wall1', 'Cube', [0, 0, 2]);
  wall1.rigidbody = undefined;
  wall1.collider = {
    enabled: true,
    shape: 'Box',
    size: [6, 4, 0.5],
    center: [0, 0, 0],
    radius: 0.5,
    height: 1,
    isTrigger: false,
    material: { dynamicFriction: 0.5, staticFriction: 0.5, restitution: 0 },
  };
  const wall2 = spawn(sh, 'Wall2', 'Cube', [0, 0, 4]);
  wall2.rigidbody = undefined;
  wall2.collider = {
    ...wall1.collider,
    material: { ...wall1.collider.material! },
  };

  const oneWall = evaluateAudioOcclusionFactor([0, 0, 0], [0, 0, 6], [wall1]);
  const twoWalls = evaluateAudioOcclusionFactor([0, 0, 0], [0, 0, 6], [wall1, wall2]);
  assert.equal(oneWall.occluded, true);
  assert.equal(twoWalls.occluderCount, 2);
  assert.ok(twoWalls.attenuationFactor < oneWall.attenuationFactor);
  assert.ok(twoWalls.lowpassCutoffHz < oneWall.lowpassCutoffHz);

  const approachPitch = computeDopplerPitchScale([0, 0, 0], [0, 0, 0], [0, 0, 10], [0, 0, -35]);
  assert.ok(approachPitch > 1.0);

  const rz1 = spawn(sh, 'CaveZone', 'Empty', [0, 0, 0]);
  rz1.audioReverbZone = {
    enabled: true,
    preset: 'Cave',
    minDistance: 2,
    maxDistance: 10,
    wetLevel: 0.7,
    decaySeconds: 2.8,
  };
  const rz2 = spawn(sh, 'HallZone', 'Empty', [1, 0, 0]);
  rz2.audioReverbZone = {
    enabled: true,
    preset: 'Hallway',
    minDistance: 2,
    maxDistance: 10,
    wetLevel: 0.4,
    decaySeconds: 1.4,
  };
  const reverbMix = evaluateReverbMixAtPoint([0, 0, 0], [rz1, rz2]);
  assert.equal(reverbMix.activeZoneCount, 2);
  assert.ok(reverbMix.wetLevel > 0.5);
});

test('Phase 1 Upgrade: OBB rotation-aware raycast, Hinge limits/breakForce, and cloth-body collision', () => {
  const sh = { s: makeEmptyScene('UpgradePhase1') };

  // Rotated thin wall (45 deg Y): world ray grazing rotated corner vs center
  const rotWall = spawn(sh, 'RotatedWall', 'Cube', [0, 1, 5]);
  rotWall.transform.rotation = [0, 45, 0];
  rotWall.transform.scale = [4, 2, 0.4];
  rotWall.collider = {
    enabled: true,
    shape: 'Box',
    size: [1, 1, 1],
    center: [0, 0, 0],
    radius: 0.5,
    height: 1,
    isTrigger: false,
  };

  const physics = new PhysicsWorld();
  // Ray at x=1.2 toward z=5 hits the 45-degree rotated long face, normal should point diagonally
  const hitWall = physics.raycast(sh.s, [1.2, 1, 0], [0, 0, 1], 20);
  assert.equal(hitWall.hit, true);
  assert.equal(hitWall.entityId, rotWall.id);
  assert.ok(Math.abs(hitWall.normal[0]) > 0.4 && Math.abs(hitWall.normal[2]) > 0.4);

  // Breakable Joint & Hinge Limits
  const post = spawn(sh, 'Post', 'Empty', [0, 3, 0]);
  const door = spawn(sh, 'MotorDoor', 'Cube', [2.5, 3, 0]);
  door.rigidbody = {
    enabled: true,
    bodyType: 'Dynamic',
    mass: 2,
    drag: 0.1,
    angularDrag: 0.1,
    useGravity: false,
    velocity: [0, 0, 0],
    angularVelocity: [0, 0, 0],
  };
  door.joint = {
    enabled: true,
    jointType: 'Hinge',
    connectedEntityId: post.id,
    restLength: 1.0,
    stiffness: 150,
    damping: 2,
    axis: [0, 1, 0],
    minAngleDeg: -45,
    maxAngleDeg: 45,
    motorTargetVelocity: 2,
    motorMaxForce: 20,
    breakForce: 150, // stretch is 1.5 * 150 = 225 > 150 -> breaks cleanly
  };
  physics.step(sh.s, 0.016, 0.016);
  assert.equal(door.joint.enabled, false);

  // Cloth collider pushout against a dynamic player sphere
  const banner = spawn(sh, 'Banner', 'ClothBanner', [10, 2, 0]);
  banner.cloth = {
    enabled: true,
    gridWidth: 5,
    gridHeight: 5,
    spacing: 0.4,
    stiffness: 0.85,
    damping: 0.05,
    windScale: 0,
  };
  const actor = spawn(sh, 'ClothActor', 'Sphere', [10, 1.2, 0.05]);
  actor.tag = 'Player';
  actor.transform.scale = [1.2, 1.2, 1.2];
  physics.step(sh.s, 0.016, 0.016);
  const clothMesh = physics.getClothMeshes().get(banner.id);
  assert.ok(clothMesh && clothMesh.particles.length === 25);
  // Center cloth particle should be pushed away from player center
  const centerP = clothMesh!.particles[12];
  const distToActor = Math.hypot(
    banner.transform.position[0] + centerP.position[0] - actor.transform.position[0],
    banner.transform.position[1] + centerP.position[1] - actor.transform.position[1],
    banner.transform.position[2] + centerP.position[2] - actor.transform.position[2],
  );
  assert.ok(distToActor >= 0.7);
});

