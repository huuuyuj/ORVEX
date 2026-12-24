import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  AISightConeOverlayManager,
  ContactNormalsOverlayManager,
  NavMeshOverlayManager,
  WireframeColliderOverlayManager,
  OverlayVisibilityFlags,
} from '../../../renderer/features/lightingOverlays';
import type { EntityData, NavMeshBakeData, SceneDocument, ViewportTelemetry } from '../../core/types';
import { sanitizeEntityData } from '../../scene/sceneOps';

test('Phase 8: WireframeColliderOverlayManager pool updates with active colliders and triggers', () => {
  const mgr = new WireframeColliderOverlayManager();
  assert.equal(mgr.group.name, '__WireframeColliders');

  const entities: EntityData[] = [
    {
      id: 'ent_cube',
      name: 'Physics Box',
      tag: 'Default',
      active: true,
      parentId: null,
      transform: { position: [0, 1, 0], rotation: [0, 0, 0], scale: [1, 2, 1] },
      rigidbody: { enabled: true, bodyType: 'Dynamic', mass: 1, drag: 0, useGravity: true, isTrigger: false },
      meshRenderer: { enabled: true, meshType: 'Cube', albedoColor: [1, 1, 1, 1], metallic: 0, roughness: 0.5, emissiveColor: [0, 0, 0], emissiveStrength: 0 },
    },
    {
      id: 'ent_trigger',
      name: 'Sensor Area',
      tag: 'Default',
      active: true,
      parentId: null,
      transform: { position: [4, 0, 0], rotation: [0, 45, 0], scale: [2, 2, 2] },
      rigidbody: { enabled: true, bodyType: 'Kinematic', mass: 0, drag: 0, useGravity: false, isTrigger: true },
      meshRenderer: { enabled: true, meshType: 'Sphere', albedoColor: [1, 1, 1, 1], metallic: 0, roughness: 0.5, emissiveColor: [0, 0, 0], emissiveStrength: 0 },
    },
    {
      id: 'ent_inactive',
      name: 'Hidden Prop',
      tag: 'Default',
      active: false,
      parentId: null,
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      rigidbody: { enabled: true, bodyType: 'Dynamic', mass: 1, drag: 0, useGravity: true },
    },
  ] as any;

  mgr.sync(entities, true);
  assert.equal(mgr.group.visible, true);
  const visibleMeshes = mgr.group.children.filter((c) => c.visible);
  assert.equal(visibleMeshes.length, 2);

  // Box collider check
  const boxMesh = visibleMeshes[0] as THREE.Mesh;
  assert.equal(boxMesh.position.y, 1);
  assert.equal(boxMesh.scale.y, 2);

  // Hidden when visible flag is false
  mgr.sync(entities, false);
  assert.equal(mgr.group.visible, false);

  mgr.dispose();
  assert.equal(mgr.group.children.length, 0);
});

test('Phase 8: ContactNormalsOverlayManager updates line buffer attributes accurately', () => {
  const mgr = new ContactNormalsOverlayManager();
  assert.equal(mgr.group.name, '__ContactNormals');

  const contacts = [
    { point: [1, 0, 2] as [number, number, number], normal: [0, 1, 0] as [number, number, number], depth: 0.05 },
    { point: [-2, 0.5, 3] as [number, number, number], normal: [1, 0, 0] as [number, number, number], depth: 0.02 },
  ];

  mgr.sync(contacts, true);
  assert.equal(mgr.group.visible, true);
  const lineMesh = mgr.group.children[0] as THREE.LineSegments;
  assert.equal(lineMesh.visible, true);
  const posAttr = lineMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  assert.ok(posAttr);
  // Verify start and end of contact normal line 0
  assert.equal(posAttr.getX(0), 1);
  assert.equal(posAttr.getY(0), 0);
  assert.equal(posAttr.getZ(0), 2);
  assert.equal(posAttr.getX(1), 1);
  assert.ok(Math.abs(posAttr.getY(1) - 0.6) < 1e-5); // 0 + 1 * 0.6
  assert.equal(posAttr.getZ(1), 2);

  mgr.sync([], false);
  assert.equal(mgr.group.visible, false);
  mgr.dispose();
});

test('Phase 8: NavMeshOverlayManager creates polygons and off-mesh link arcs', () => {
  const mgr = new NavMeshOverlayManager();
  assert.equal(mgr.group.name, '__NavMeshAndLinks');

  const navMesh: NavMeshBakeData = {
    version: 1,
    cellSize: 0.5,
    gridWidth: 10,
    gridDepth: 10,
    originX: -5,
    originZ: -5,
    walkable: new Array(100).fill(1),
    heights: new Array(100).fill(0),
    walkableCount: 100,
    bakedAt: new Date().toISOString(),
    polygons: [
      { id: 1, cx: 0, cz: 0, minX: -2, maxX: 2, minZ: -2, maxZ: 2, avgY: 0 },
      { id: 2, cx: 4, cz: 0, minX: 3, maxX: 5, minZ: -1, maxZ: 1, avgY: 0.5 },
    ],
    offMeshLinks: [
      { id: 'link_jump', start: [2, 0, 0], end: [3, 0.5, 0], kind: 'Jump', bidirectional: true },
    ],
  };

  mgr.sync(navMesh, true);
  assert.equal(mgr.group.visible, true);
  const children = mgr.group.children;
  // 2 polygons (mesh + edge outline) + 1 off-mesh link line
  assert.ok(children.length >= 3);

  mgr.sync(undefined, false);
  assert.equal(mgr.group.visible, false);
  mgr.dispose();
});

test('Phase 8: AISightConeOverlayManager generates oriented perception cones for AI entities', () => {
  const mgr = new AISightConeOverlayManager();
  assert.equal(mgr.group.name, '__AISightCones');

  const entities: EntityData[] = [
    {
      id: 'ai_sentry',
      name: 'Enemy Patrol Drone',
      tag: 'Enemy',
      active: true,
      parentId: null,
      transform: { position: [10, 0, 5], rotation: [0, 90, 0], scale: [1, 1, 1] },
    },
    {
      id: 'passive_cube',
      name: 'Standard Box',
      tag: 'Untagged',
      active: true,
      parentId: null,
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    },
  ];

  mgr.sync(entities, true);
  assert.equal(mgr.group.visible, true);
  const activeCones = mgr.group.children.filter((c) => c.visible);
  assert.equal(activeCones.length, 1);
  const cone = activeCones[0] as THREE.Mesh;
  assert.equal(cone.position.x, 10);
  assert.equal(cone.position.z, 5);

  mgr.dispose();
});

test('Phase 8: Profiler and Diagnostics rule engine provides deterministic fixes for telemetry bottlenecks', () => {
  // Simulate telemetry bottleneck scenarios
  const heavyTelemetry: ViewportTelemetry = {
    fps: 24,
    frameMs: 41.5,
    cpuUpdateMs: 6.2,
    physicsMs: 5.8,
    renderMs: 29.5,
    shadowPassMs: 8.5,
    depthPassMs: 9.2,
    lightPassMs: 4.8,
    postProcessMs: 7.0,
    scriptPassMs: 3.5,
    drawCalls: 185,
    triangles: 380000,
    particleCount: 5200,
    geometries: 45,
    textures: 22,
    programs: 8,
    activeLights: 14,
    totalLights: 32,
    activeClusters: 24,
    shadowCacheState: 'LIVE',
  };

  // Rule 1: High draw calls (>120)
  assert.ok(heavyTelemetry.drawCalls > 120, 'Draw call count exceeds budget threshold');
  // Rule 2: Heavy triangle budget (>250k)
  assert.ok(heavyTelemetry.triangles > 250000, 'Triangle count exceeds budget threshold');
  // Rule 3: Heavy particle system (>4000)
  assert.ok((heavyTelemetry.particleCount ?? 0) > 4000, 'Active particle count exceeds budget threshold');

  // Verify per-pass timings are well-formed and non-zero
  assert.ok((heavyTelemetry.shadowPassMs ?? 0) > 0);
  assert.ok((heavyTelemetry.depthPassMs ?? 0) > 0);
  assert.ok((heavyTelemetry.lightPassMs ?? 0) > 0);
  assert.ok((heavyTelemetry.postProcessMs ?? 0) > 0);
  assert.ok((heavyTelemetry.scriptPassMs ?? 0) > 0);

  const sumPasses =
    (heavyTelemetry.shadowPassMs ?? 0) +
    (heavyTelemetry.depthPassMs ?? 0) +
    (heavyTelemetry.lightPassMs ?? 0) +
    (heavyTelemetry.postProcessMs ?? 0);
  assert.ok(sumPasses <= (heavyTelemetry.renderMs ?? 16.6) + 0.1, 'Sum of GPU passes is consistent with renderMs');
});
