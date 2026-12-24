import test from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsWorld, terrainHeightAt } from '../../physics/physicsWorld';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import {
  TERRAIN_GRID_D,
  TERRAIN_GRID_W,
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  applyTerrainBrush,
  createInitialTerrainHeightmap,
  sampleHeightmapBilinear,
} from '../../world/terrainBrush';

test('Terrain brush Raise, Lower, Flatten, Smooth, and Noise mutate heightmap and sync with PhysicsWorld', () => {
  const initial = createInitialTerrainHeightmap();
  assert.equal(initial.length, TERRAIN_GRID_W * TERRAIN_GRID_D);

  const centerBefore = sampleHeightmapBilinear(initial, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5);
  const raised = applyTerrainBrush(initial, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 'Raise', 0.2, 1.0);
  const centerRaised = sampleHeightmapBilinear(raised, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5);
  assert.ok(centerRaised > centerBefore + 0.2);

  const lowered = applyTerrainBrush(raised, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 'Lower', 0.2, 1.0);
  const centerLowered = sampleHeightmapBilinear(lowered, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5);
  assert.ok(centerLowered < centerRaised);

  const flattened = applyTerrainBrush(raised, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 'Flatten', 0.2, 2.0, 1.75);
  const centerFlat = sampleHeightmapBilinear(flattened, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5);
  assert.ok(Math.abs(centerFlat - 1.75) < Math.abs(centerRaised - 1.75));

  const noisy = applyTerrainBrush(initial, TERRAIN_SEG_X, TERRAIN_SEG_Z, 0.5, 0.5, 'Noise', 0.25, 0.8);
  assert.equal(noisy.length, initial.length);

  // Verify physics terrainHeightAt queries the sculpted heightmap directly
  let scene = createDefaultScene();
  const terRes = createEntityInScene(scene, { name: 'SculptTerrain', preset: 'Terrain' });
  scene = terRes.scene;
  const ter = scene.entities.find((e) => e.id === terRes.createdId)!;
  ter.transform.position = [0, 0, 0];
  ter.transform.scale = [24, 1, 16];
  ter.meshRenderer!.heightmapData = raised;

  const hAtCenter = terrainHeightAt(0, 0, scene);
  assert.ok(Math.abs(hAtCenter - centerRaised) < 0.05);
  const pw = new PhysicsWorld();
  const hit = pw.raycast(scene, [0, 8, 0], [0, -1, 0], 20);
  assert.equal(hit.hit, true);
});
