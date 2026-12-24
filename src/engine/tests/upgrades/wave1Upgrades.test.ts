import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import {
  hasHiddenPathSegment,
  readJsonFileSafe,
  resolveSafeChildPath,
  sanitizeSingleSegment,
  writeFileAtomic,
} from '../../../server/utils/safePaths';
import {
  CSHARP_SCRIPT_TEMPLATES,
  renderCSharpTemplate,
  sanitizeCSharpClassName,
} from '../../scripting/csharpTemplates';
import {
  coerceCellValue,
  createSampleDataTable,
  parseCsvToDataTable,
  serializeDataTableToCsv,
} from '../../gameplay/dataTables';
import { ObjectPool, SceneObjectPoolManager } from '../../core/objectPool';
import {
  WAVE1_50_CATALOG,
  alignEntities,
  applyBatchEntityPatch,
  computeMixedValue,
  computeTransformPivot,
  distributeEntities,
  formatBytesCompact,
  generateCircularArray,
  generateGridArray,
  generateLinearArray,
  matchesHierarchyQuery,
} from '../../systems/packs/studioWave1';
import { createDefaultComponent } from '../../scene/sceneOps';
import type { EntityData, MeshRendererComponent, RigidbodyComponent, ScriptComponent } from '../../core/types';

function makeEntity(overrides: Partial<EntityData> & { id: string; name: string }): EntityData {
  return {
    id: overrides.id,
    name: overrides.name,
    active: overrides.active ?? true,
    tag: overrides.tag ?? 'Untagged',
    layer: overrides.layer ?? 'Default',
    layerIndex: overrides.layerIndex ?? 0,
    parentId: overrides.parentId ?? null,
    transform: overrides.transform ?? {
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    },
    lockedInViewport: overrides.lockedInViewport,
    meshRenderer: overrides.meshRenderer,
    rigidbody: overrides.rigidbody,
    collider: overrides.collider,
    script: overrides.script,
    pointLight: overrides.pointLight,
  };
}

describe('safePaths helpers', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orvex-safepaths-'));
  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('sanitizeSingleSegment rejects traversal, separators, dotfiles, and empties', () => {
    assert.equal(sanitizeSingleSegment(''), null);
    assert.equal(sanitizeSingleSegment('   '), null);
    assert.equal(sanitizeSingleSegment('.'), null);
    assert.equal(sanitizeSingleSegment('..'), null);
    assert.equal(sanitizeSingleSegment('../secret'), null);
    assert.equal(sanitizeSingleSegment('a/b'), null);
    assert.equal(sanitizeSingleSegment('a\\b'), null);
    assert.equal(sanitizeSingleSegment('foo\0bar'), null);
    assert.equal(sanitizeSingleSegment('.env'), null);
    assert.equal(sanitizeSingleSegment('a..b'), null);
    assert.equal(sanitizeSingleSegment('My Scene 01.json'), 'My_Scene_01.json');
    assert.equal(sanitizeSingleSegment('.hidden', { allowHidden: true }), '.hidden');
    assert.equal(sanitizeSingleSegment('a.b', { allowDot: false }), 'a_b');
  });

  it('hasHiddenPathSegment detects dot segments on POSIX and Windows separators', () => {
    assert.equal(hasHiddenPathSegment('Assets/Textures/albedo.png'), false);
    assert.equal(hasHiddenPathSegment('.git/config'), true);
    assert.equal(hasHiddenPathSegment('Assets/.env'), true);
    assert.equal(hasHiddenPathSegment('Assets\\.secret\\key'), true);
  });

  it('resolveSafeChildPath stays inside baseDir and respects options', () => {
    assert.equal(resolveSafeChildPath(tmpDir, '../outside'), null);
    assert.equal(resolveSafeChildPath(tmpDir, 'sub/../../outside'), null);
    assert.equal(resolveSafeChildPath(tmpDir, 'a/./b'), null);
    assert.equal(resolveSafeChildPath(tmpDir, 'a\0b'), null);
    assert.equal(resolveSafeChildPath(tmpDir, ''), null);
    assert.equal(resolveSafeChildPath(tmpDir, '', { allowBaseDir: true }), path.resolve(tmpDir));
    assert.equal(resolveSafeChildPath(tmpDir, 'Assets/.env', { rejectHidden: true }), null);
    const ok = resolveSafeChildPath(tmpDir, 'Assets/Textures/wood.png');
    assert.equal(ok, path.join(path.resolve(tmpDir), 'Assets', 'Textures', 'wood.png'));
  });

  it('writeFileAtomic and readJsonFileSafe handle valid and corrupt JSON', () => {
    const validPath = path.join(tmpDir, 'nested', 'ok.json');
    writeFileAtomic(validPath, JSON.stringify({ hello: 'world', count: 42 }));
    const readOk = readJsonFileSafe<{ hello: string; count: number }>(validPath);
    assert.equal(readOk.ok, true);
    if (readOk.ok) {
      assert.deepEqual(readOk.data, { hello: 'world', count: 42 });
    }

    const badPath = path.join(tmpDir, 'bad.json');
    writeFileAtomic(badPath, '{not valid json');
    const readBad = readJsonFileSafe(badPath);
    assert.equal(readBad.ok, false);

    // Ensure no leftover .tmp files exist in tmpDir/nested
    const nestedFiles = fs.readdirSync(path.join(tmpDir, 'nested'));
    assert.deepEqual(nestedFiles, ['ok.json']);
  });
});

describe('studioWave1 catalog & tools', () => {
  it('WAVE1_50_CATALOG contains 50 unique entries split 16 Đ1 / 21 Đ2 / 13 Đ3', () => {
    assert.equal(WAVE1_50_CATALOG.length, 50);
    const ids = new Set(WAVE1_50_CATALOG.map((e) => e.id));
    const nums = new Set(WAVE1_50_CATALOG.map((e) => e.num));
    assert.equal(ids.size, 50);
    assert.equal(nums.size, 50);
    assert.equal(WAVE1_50_CATALOG.filter((e) => e.wave === 'Đ1').length, 16);
    assert.equal(WAVE1_50_CATALOG.filter((e) => e.wave === 'Đ2').length, 21);
    assert.equal(WAVE1_50_CATALOG.filter((e) => e.wave === 'Đ3').length, 13);
    assert.equal(WAVE1_50_CATALOG.filter((e) => e.status === 'Active').length, 16);
  });

  it('computeMixedValue detects uniform, mixed, and empty lists', () => {
    assert.deepEqual(computeMixedValue([]), { mixed: false, value: undefined });
    assert.deepEqual(computeMixedValue([5, 5, 5]), { mixed: false, value: 5 });
    assert.deepEqual(computeMixedValue([5, 6, 5]), { mixed: true, value: undefined });
  });

  it('applyBatchEntityPatch updates selected entities and clamps PBR values', () => {
    const a = makeEntity({
      id: 'a',
      name: 'A',
      transform: { position: [1, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] },
      meshRenderer: {
        ...(createDefaultComponent('meshRenderer') as MeshRendererComponent),
        meshType: 'Cube',
        albedoColor: [1, 1, 1, 1],
        metallic: 0.1,
        roughness: 0.5,
        castShadows: false,
        receiveShadows: true,
      },
    });
    const b = makeEntity({ id: 'b', name: 'B', transform: { position: [10, 20, 30], rotation: [0, 0, 0], scale: [1, 1, 1] } });
    const res = applyBatchEntityPatch([a, b], ['a'], {
      position: { 1: 99 },
      layerIndex: 2,
      lockedInViewport: true,
      metallic: 2.5,
      roughness: -0.2,
      castShadows: true,
    });
    assert.deepEqual(res[0].transform.position, [1, 99, 3]);
    assert.equal(res[0].layerIndex, 2);
    assert.equal(res[0].layer, 'Player');
    assert.equal(res[0].lockedInViewport, true);
    assert.equal(res[0].meshRenderer?.metallic, 1);
    assert.equal(res[0].meshRenderer?.roughness, 0);
    assert.equal(res[0].meshRenderer?.castShadows, true);
    assert.deepEqual(res[1].transform.position, [10, 20, 30]);
  });

  it('alignEntities and distributeEntities position entities along an axis', () => {
    const list = [
      makeEntity({ id: '1', name: 'E1', transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } }),
      makeEntity({ id: '2', name: 'E2', transform: { position: [2, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } }),
      makeEntity({ id: '3', name: 'E3', transform: { position: [10, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } }),
    ];
    const aligned = alignEntities(list, ['1', '2', '3'], 0, 'center');
    assert.deepEqual(aligned.map((e) => e.transform.position[0]), [5, 5, 5]);

    const alignedActive = alignEntities(list, ['1', '2', '3'], 0, 'active', '2');
    assert.deepEqual(alignedActive.map((e) => e.transform.position[0]), [2, 2, 2]);

    const distributed = distributeEntities(list, ['1', '2', '3'], 0);
    assert.deepEqual(distributed.map((e) => e.transform.position[0]), [0, 5, 10]);
  });

  it('array generators produce expected clone counts and positions', () => {
    const src = makeEntity({ id: 'src', name: 'Pillar', transform: { position: [1, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] } });
    const linear = generateLinearArray(src, 4, [2, 0, 0], (i) => `lin_${i}`);
    assert.equal(linear.length, 3);
    assert.deepEqual(linear.map((e) => e.transform.position), [
      [3, 2, 3],
      [5, 2, 3],
      [7, 2, 3],
    ]);

    const grid = generateGridArray(src, 2, 2, 2, [1, 1, 1], (i) => `g_${i}`);
    assert.equal(grid.length, 7);

    const circ = generateCircularArray(src, 4, 5, [0, 0, 0], true, (i) => `c_${i}`);
    assert.equal(circ.length, 4);
    assert.ok(Math.abs(circ[0].transform.position[0] - 5) < 0.001);
    assert.ok(Math.abs(circ[0].transform.position[2]) < 0.001);
    assert.ok(Math.abs(circ[1].transform.position[2] - 5) < 0.001);
  });

  it('computeTransformPivot supports all 5 pivot modes', () => {
    const list = [
      makeEntity({ id: 'a', name: 'A', transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [2, 2, 2] } }),
      makeEntity({ id: 'b', name: 'B', transform: { position: [10, 0, 0], rotation: [0, 0, 0], scale: [4, 2, 2] } }),
    ];
    assert.deepEqual(computeTransformPivot(list, ['a', 'b'], 'a', 'WorldOrigin', [3, 4, 5]), [0, 0, 0]);
    assert.deepEqual(computeTransformPivot(list, ['a', 'b'], 'a', 'Cursor3D', [3, 4, 5]), [3, 4, 5]);
    assert.deepEqual(computeTransformPivot(list, ['a', 'b'], 'a', 'Active', [0, 0, 0]), [0, 0, 0]);
    assert.deepEqual(computeTransformPivot(list, ['a', 'b'], 'a', 'Median', [0, 0, 0]), [5, 0, 0]);
    // minX = -1, maxX = 12 => center 5.5
    assert.deepEqual(computeTransformPivot(list, ['a', 'b'], 'a', 'BoundingBox', [0, 0, 0]), [5.5, 0, 0]);
  });

  it('matchesHierarchyQuery evaluates c:, t:, l:, missing:, locked:, active: tokens', () => {
    const hero = makeEntity({
      id: 'h',
      name: 'HeroGuard',
      tag: 'Player',
      layer: 'Player',
      layerIndex: 2,
      active: true,
      lockedInViewport: true,
      rigidbody: {
        ...(createDefaultComponent('rigidbody') as RigidbodyComponent),
        bodyType: 'Dynamic',
        mass: 1,
        useGravity: true,
        drag: 0,
      },
      script: {
        ...(createDefaultComponent('script') as ScriptComponent),
        className: '',
        scriptAssetPath: '',
        enabled: true,
      },
    });
    assert.equal(matchesHierarchyQuery(hero, 'hero t:player l:2 c:rigidbody locked:true active:true'), true);
    assert.equal(matchesHierarchyQuery(hero, 'missing:script'), true);
    assert.equal(matchesHierarchyQuery(hero, 'missing:collider'), true);
    assert.equal(matchesHierarchyQuery(hero, 'missing:any'), true);
    assert.equal(matchesHierarchyQuery(hero, 'locked:false'), false);
    assert.equal(matchesHierarchyQuery(hero, 'active:false'), false);
    assert.equal(matchesHierarchyQuery(hero, 'c:light'), false);
  });

  it('formatBytesCompact formats byte sizes cleanly', () => {
    assert.equal(formatBytesCompact(0), '0 B');
    assert.equal(formatBytesCompact(512), '512 B');
    assert.equal(formatBytesCompact(1536), '1.5 KB');
    assert.equal(formatBytesCompact(2 * 1024 * 1024), '2.00 MB');
  });
});

describe('dataTables CSV/JSON helpers', () => {
  it('parses quoted commas, escaped quotes, and infers column types', () => {
    const csv = 'id,label,damage,rare\n1,"Iron, ""Fine"" Blade",42,true\n2,Oak Club,12,false';
    const doc = parseCsvToDataTable(csv, 'Weapons');
    assert.equal(doc.name, 'Weapons');
    assert.deepEqual(
      doc.columns.map((c) => c.type),
      ['number', 'string', 'number', 'boolean'],
    );
    assert.equal(doc.rows.length, 2);
    assert.equal(doc.rows[0].label, 'Iron, "Fine" Blade');
    assert.equal(doc.rows[0].damage, 42);
    assert.equal(doc.rows[0].rare, true);

    const roundTrip = parseCsvToDataTable(serializeDataTableToCsv(doc), 'Weapons');
    assert.deepEqual(roundTrip.rows, doc.rows);
  });

  it('coerceCellValue handles primitive and json types', () => {
    assert.equal(coerceCellValue('yes', 'boolean'), true);
    assert.equal(coerceCellValue('nope', 'boolean'), false);
    assert.equal(coerceCellValue('3.5', 'number'), 3.5);
    assert.equal(coerceCellValue('NaN', 'number'), 0);
    assert.deepEqual(coerceCellValue('{"a":1}', 'json'), { a: 1 });
    assert.equal(coerceCellValue(null, 'string'), '');
    assert.equal(createSampleDataTable().rows.length, 3);
  });
});

describe('objectPool & SceneObjectPoolManager', () => {
  it('handles warm-up, hits/misses, maxSize cap, and release', () => {
    let seq = 0;
    const pool = new ObjectPool(
      { id: 'p1', name: 'Bullet', prefabPath: 'Assets/Bullet.prefab', initialSize: 2, maxSize: 3, eviction: 'none' },
      () => ({ n: ++seq }),
    );
    assert.equal(pool.getStats().inactive, 2);
    const a = pool.acquire();
    const b = pool.acquire();
    const c = pool.acquire();
    const d = pool.acquire();
    assert.ok(a && b && c);
    assert.equal(d, null);
    assert.equal(pool.getStats().hits, 2);
    assert.equal(pool.getStats().misses, 1);
    assert.equal(pool.release(b), true);
    assert.equal(pool.release(b), false);
    pool.releaseAll();
    assert.equal(pool.getStats().active, 0);
    assert.equal(pool.getStats().inactive, 3);
  });

  it('evicts oldest active item when eviction is oldest', () => {
    let seq = 0;
    let resets = 0;
    const pool = new ObjectPool(
      { id: 'p2', name: 'Decal', prefabPath: '', initialSize: 0, maxSize: 2, eviction: 'oldest' },
      () => ({ n: ++seq }),
      () => {
        resets += 1;
      },
    );
    const first = pool.acquire();
    const second = pool.acquire();
    const third = pool.acquire();
    assert.equal(third, first);
    assert.notEqual(third, second);
    assert.equal(pool.getStats().evictions, 1);
    assert.equal(resets, 1);
  });

  it('SceneObjectPoolManager manages named pools', () => {
    const mgr = new SceneObjectPoolManager();
    mgr.registerPool({ id: 'fx', name: 'Spark', prefabPath: '', initialSize: 1, maxSize: 4, eviction: 'none' });
    const inst = mgr.acquire('fx');
    assert.ok(inst);
    assert.equal(inst.active, true);
    assert.equal(mgr.release('fx', inst), true);
    assert.equal(inst.active, false);
    assert.equal(mgr.listStats().length, 1);
    mgr.removePool('fx');
    assert.equal(mgr.listStats().length, 0);
  });
});

describe('csharpTemplates gallery', () => {
  it('provides 8 templates and sanitizes generated class names', () => {
    assert.equal(CSHARP_SCRIPT_TEMPLATES.length, 8);
    assert.equal(sanitizeCSharpClassName('123 bad-name!'), '_123badname');
    for (const tpl of CSHARP_SCRIPT_TEMPLATES) {
      const rendered = renderCSharpTemplate(tpl.id, `My_${tpl.defaultClassName}`);
      assert.ok(rendered.code.includes(`class ${rendered.className}`), `Missing class for ${tpl.id}`);
    }
  });
});
