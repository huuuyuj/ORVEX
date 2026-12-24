import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultScene } from '../../scene/sceneOps';
import {
  clearRecoverySnapshot,
  loadRecoverySnapshot,
  saveRecoverySnapshot,
} from '../../editor/sceneRecovery';

test('sceneRecovery persists, loads, and clears local scene snapshots safely', () => {
  const store = new Map<string, string>();
  const adapter = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };

  const scene = createDefaultScene();
  scene.sceneName = 'TestRecoveryScene';

  const saved = saveRecoverySnapshot('/projects/Demo', 'MainScene.orvexscene', scene, adapter);
  assert.ok(saved);
  assert.equal(saved.entityCount, scene.entities.length);

  const loaded = loadRecoverySnapshot('/projects/Demo', 'MainScene.orvexscene', adapter);
  assert.ok(loaded);
  assert.equal(loaded.scene.sceneName, 'TestRecoveryScene');
  assert.equal(loaded.scene.entities.length, scene.entities.length);

  clearRecoverySnapshot('/projects/Demo', 'MainScene.orvexscene', adapter);
  assert.equal(loadRecoverySnapshot('/projects/Demo', 'MainScene.orvexscene', adapter), null);
});
