import assert from 'node:assert/strict';
import { PhysicsWorld, initRapierPhysics } from '../src/engine/physics/physicsWorld';
import { CSharpRuntime, type ScriptInputState } from '../src/engine/scripting/csharpRuntime';
import { createDefaultScene, createEntityInScene } from '../src/engine/scene/sceneOps';
import { migrateSceneDocument } from '../src/engine/scene/sceneSerialization';
import {
  AdditiveSceneManager,
  UnifiedGameplayLoop,
  evaluateRuntimeBudgetGate,
} from '../src/engine/core/runtimeUpgradeCore';
import {
  analyzeExportAssetTreeShake,
  generateOrvexBrandIconPng,
} from '../src/engine/systems/packs/pipelineUpgrade';

const EMPTY_INPUT: ScriptInputState = {
  w: false,
  a: false,
  s: false,
  d: false,
  space: false,
  shift: false,
};

async function main() {
  const startMs = Date.now();
  await initRapierPhysics();

  // 1. Scene migration + Entity setup
  let scene = createDefaultScene('3DHDR');
  const playerRes = createEntityInScene(scene, { name: 'Hero', preset: 'Cube' });
  scene = playerRes.scene;
  const hero = scene.entities.find((e) => e.id === playerRes.createdId)!;
  hero.tag = 'Player';
  hero.transform.position = [0, 1, 0];

  const targetRes = createEntityInScene(scene, { name: 'Crate', preset: 'Cube' });
  scene = targetRes.scene;
  const crate = scene.entities.find((e) => e.id === targetRes.createdId)!;
  crate.transform.position = [1.5, 1, 0];

  const { scene: migrated } = migrateSceneDocument(scene);
  assert.ok(migrated.entities.length >= 2, 'Migrated scene must preserve entities');
  const migratedHero = migrated.entities.find((e) => e.id === playerRes.createdId)!;

  // 2. C# Runtime compilation + Physics.OverlapSphere + Object.FindWithTag + LoadSceneAdditive
  const runtime = new CSharpRuntime();
  const csSource = `using ORVEX;

public class CiProbeScript : OrvexBehaviour
{
    public int NearbyCount = 0;
    public string FoundHeroId = "";

    public override void OnStart()
    {
        FoundHeroId = Object.FindWithTag("Player");
        NearbyCount = Physics.OverlapSphere(0.0f, 1.0f, 0.0f, 3.0f);
        SceneManager.LoadSceneAdditive("BossArena.orvexscene");
    }
}`;
  const compileRes = runtime.compileScriptSource('CiProbeScript.cs', csSource);
  assert.equal(
    compileRes.success,
    true,
    `C# compile error: ${compileRes.diagnostics.map((d) => d.message).join('; ')}`,
  );

  migratedHero.script = {
    enabled: true,
    className: 'CiProbeScript',
    speed: 1,
    amplitude: 1,
    phaseOffset: 0,
    serializedValues: {},
  };

  // 3. Headless Physics + C# + Gameplay Loop Stepping
  const physics = new PhysicsWorld();
  const gameplayLoop = new UnifiedGameplayLoop();
  for (let i = 0; i < 6; i++) {
    physics.step(migrated, 1 / 60, (i + 1) / 60);
    runtime.stepUpdate(migrated, EMPTY_INPUT, physics, 1 / 60, (i + 1) / 60);
    gameplayLoop.step(migrated, 1 / 60, migratedHero.transform.position);
  }

  const nearbyCount = Number(runtime.getInstanceField(migratedHero.id, 'NearbyCount') ?? 0);
  const foundHeroId = String(runtime.getInstanceField(migratedHero.id, 'FoundHeroId') ?? '');
  assert.ok(nearbyCount >= 2, `Expected OverlapSphere to find >= 2 colliders, got ${nearbyCount}`);
  assert.equal(foundHeroId, migratedHero.id, 'Object.FindWithTag("Player") must resolve Hero id');
  assert.ok(
    runtime.drainSceneLoadRequests().includes('additive:BossArena.orvexscene'),
    'SceneManager.LoadSceneAdditive must queue additive: prefix',
  );

  // 4. Additive Scene Layer Merge/Unload check
  const additive = new AdditiveSceneManager();
  const layerDoc = createDefaultScene('3DHDR');
  const merged = additive.mergeLayer(migrated, 'SubZone', layerDoc);
  assert.ok(merged.entities.length > migrated.entities.length);
  const unloaded = additive.unloadLayer(merged, 'SubZone');
  assert.equal(unloaded.entities.length, migrated.entities.length);

  // 5. PWA PNG Icon Generation & Asset Tree-Shaker & Runtime Budget Gate
  const pngBytes = generateOrvexBrandIconPng(192);
  assert.deepEqual(
    Array.from(pngBytes.subarray(0, 8)),
    [137, 80, 78, 71, 13, 10, 26, 10],
    'PWA icon must carry valid PNG signature',
  );

  migratedHero.meshRenderer && (migratedHero.meshRenderer.albedoTexturePath = 'Assets/Textures/hero_used.png');
  const shake = analyzeExportAssetTreeShake({
    scenes: [migrated],
    allAssets: ['Assets/Textures/hero_used.png', 'Assets/Textures/orphan_unused.png'],
  });
  assert.equal(shake.keptCount, 1);
  assert.equal(shake.strippedCount, 1);

  const budgetPass = evaluateRuntimeBudgetGate(
    {
      fps: 60,
      frameMs: 16.6,
      drawCalls: 120,
      triangles: 45000,
      geometries: 12,
      textures: 8,
      programs: 6,
      activeLights: 2,
      totalLights: 2,
      activeClusters: 4,
      shadowCacheState: 'Warm',
      vramEstimateMb: 64,
      scriptPassMs: 1.5,
    },
    migrated,
  );
  assert.equal(budgetPass.passed, true);

  console.log(`[ORVEX CI Playtest] Passed all headless checks in ${Date.now() - startMs}ms.`);
}

main().catch((err) => {
  console.error('[ORVEX CI Playtest] FAILED:', err);
  process.exit(1);
});
