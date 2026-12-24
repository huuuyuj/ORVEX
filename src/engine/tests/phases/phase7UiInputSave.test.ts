import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InputActionManager,
  createDefaultInputConfig,
} from '../../gameplay/inputSystem';
import {
  LocalizationManager,
  getFontStackForLocale,
  parseCsvRows,
} from '../../gameplay/localization';
import {
  loadEncryptedSlot,
  openSaveEnvelope,
  saveEncryptedSlot,
  sealSavePayload,
} from '../../gameplay/saveSystem';
import {
  computeContainerChildRects,
  computeUiElementRect,
  parseRichTextRuns,
  resolveFocusNavigation,
} from '../../scene/uiLayout';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import type { EntityData, UIElementComponent } from '../../core/types';

test('Phase 7.1: UI Layout - FlexContainer & GridContainer child box solvers', () => {
  const parentRect = { left: 0, top: 0, width: 400, height: 300, scale: 1 };

  const flexColParent: UIElementComponent = {
    enabled: true,
    kind: 'FlexContainer',
    anchor: 'Center',
    offset: [0, 0],
    size: [400, 300],
    text: '',
    fontSize: 14,
    color: [1, 1, 1, 1],
    bgColor: [0, 0, 0, 1],
    progress: 1,
    interactive: false,
    layoutDirection: 'Column',
    layoutGap: 10,
    layoutPadding: [10, 10, 10, 10],
  };

  const children: EntityData[] = [
    {
      id: 'c1',
      name: 'Item1',
      tag: 'UI',
      active: true,
      parentId: 'p',
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      uiElement: { ...flexColParent, size: [200, 40] },
    },
    {
      id: 'c2',
      name: 'Item2',
      tag: 'UI',
      active: true,
      parentId: 'p',
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      uiElement: { ...flexColParent, size: [200, 50] },
    },
  ];

  const colRects = computeContainerChildRects(flexColParent, parentRect, children);
  assert.equal(colRects.size, 2);
  const r1 = colRects.get('c1')!;
  const r2 = colRects.get('c2')!;
  assert.equal(r1.left, 10);
  assert.equal(r1.top, 10);
  assert.equal(r1.height, 40);
  // c2 should be at 10 + 40 + gap(10) = 60
  assert.equal(r2.top, 60);
  assert.equal(r2.height, 50);

  // Grid layout (2 columns)
  const gridParent: UIElementComponent = {
    ...flexColParent,
    kind: 'GridContainer',
    gridColumns: 2,
    layoutGap: 8,
    layoutPadding: [8, 8, 8, 8],
  };
  const gridRects = computeContainerChildRects(gridParent, parentRect, children);
  const g1 = gridRects.get('c1')!;
  const g2 = gridRects.get('c2')!;
  assert.equal(g1.top, g2.top);
  assert.ok(g2.left > g1.left);
});

test('Phase 7.2: UI Layout - RichText safe token parser & Focus navigation', () => {
  const spans = parseRichTextRuns('Normal [b]Bold[/b] and [i][color=#38BDF8]Cyan Italic[/color][/i]');
  assert.equal(spans.length, 4);
  assert.equal(spans[0].text, 'Normal ');
  assert.equal(spans[1].text, 'Bold');
  assert.equal(spans[1].bold, true);
  assert.equal(spans[3].text, 'Cyan Italic');
  assert.equal(spans[3].italic, true);
  assert.equal(spans[3].color, '#38BDF8');

  // Directional Focus Navigation
  const makeUiEnt = (id: string, anchor: any, offset: [number, number], size: [number, number], focusNav?: any): EntityData => ({
    id,
    name: id,
    tag: 'UI',
    active: true,
    parentId: null,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    uiElement: {
      enabled: true,
      kind: 'Button',
      anchor,
      offset,
      size,
      text: id,
      fontSize: 14,
      color: [1, 1, 1, 1],
      bgColor: [0.1, 0.1, 0.1, 1],
      progress: 1,
      interactive: true,
      focusNav,
    },
  });

  const btnTop = makeUiEnt('btnTop', 'TopCenter', [0, 20], [100, 40]);
  const btnBottom = makeUiEnt('btnBottom', 'TopCenter', [0, 100], [100, 40]);
  const btnRight = makeUiEnt('btnRight', 'TopLeft', [300, 20], [100, 40], { left: 'btnTop' });
  const uiList = [btnTop, btnBottom, btnRight];

  // Geometric downward navigation from btnTop lands on btnBottom
  const nextDown = resolveFocusNavigation(uiList, 'btnTop', 'down', 800, 600);
  assert.equal(nextDown, 'btnBottom');

  // Explicit focusNav link: btnRight -> left goes directly to btnTop
  const nextLeft = resolveFocusNavigation(uiList, 'btnRight', 'left', 800, 600);
  assert.equal(nextLeft, 'btnTop');
});

test('Phase 7.3: InputActionManager - Action maps, 1D/2D axes, input buffering & combo detector', () => {
  const input = new InputActionManager(createDefaultInputConfig());
  input.setActionMapForBinding('fire', 'Gameplay');
  input.setActionMapForBinding('interact', 'UI');

  input.setActiveActionMap('Gameplay');
  input.handleKeyDown('Mouse0'); // fire primary
  input.handleKeyDown('KeyE');   // interact primary
  assert.equal(input.isActionDown('fire'), true);
  assert.equal(input.isActionDown('interact'), false); // blocked because interact is in UI map

  input.setActiveActionMap('UI');
  assert.equal(input.isActionDown('fire'), false);
  assert.equal(input.isActionDown('interact'), true);

  // 1D & 2D axes
  input.setActiveActionMap('Gameplay');
  input.clearAll();
  input.handleKeyDown('KeyD');
  input.handleKeyDown('KeyW');
  assert.equal(input.getAxis1D('moveLeft', 'moveRight'), 1);
  const axis2D = input.getAxis2D();
  assert.ok(Math.abs(axis2D[0] - 0.707) < 0.05); // normalized [1, 1] diagonal
  assert.ok(Math.abs(axis2D[1] - 0.707) < 0.05);

  // Input buffering
  input.clearAll();
  const now = 2000;
  input.handleKeyDown('Space', false, now); // jump buffered
  assert.equal(input.consumeBufferedPress('jump', 150, now + 80), true);
  assert.equal(input.consumeBufferedPress('jump', 150, now + 80), false); // consumed

  // Combo detection
  input.clearAll();
  input.registerCombo('DashStrike', ['moveForward', 'fire'], 300);
  input.handleKeyDown('KeyW', false, 3000);
  input.handleKeyDown('Mouse0', false, 3120);
  assert.equal(input.consumeTriggeredCombo('DashStrike'), true);
  assert.equal(input.consumeTriggeredCombo('DashStrike'), false);
});

test('Phase 7.4: LocalizationManager - RFC-4180 CSV & JSON parsing, VN/CJK font stacks & interpolation', () => {
  const loc = new LocalizationManager();

  const csv = `key,en,vi,ja,zh\nhud.greeting,"Hello, {name}!","Xin chào, {name}!","こんにちは、{name}！","你好，{name}！"\nhud.desc,"Line 1\nLine 2","Dòng 1\nDòng 2","行 1\n行 2","第 1 行\n第 2 行"`;
  const res = loc.importCsv(csv);
  assert.equal(res.importedKeys, 2);

  loc.setLocale('vi');
  assert.equal(loc.t('hud.greeting', { name: 'ORVEX' }), 'Xin chào, ORVEX!');
  assert.ok(getFontStackForLocale('vi').includes('Inter'));

  loc.setLocale('ja');
  assert.equal(loc.t('hud.greeting', { name: '太郎' }), 'こんにちは、太郎！');
  assert.ok(getFontStackForLocale('ja').includes('Noto Sans JP'));

  // Fallback chain
  assert.equal(loc.t('hud.unknown_key'), 'hud.unknown_key');

  // CSV export roundtrip
  const exported = loc.exportCsv(['en', 'vi', 'ja']);
  const reParsed = parseCsvRows(exported);
  assert.ok(reParsed.length >= 3);
});

test('Phase 7.5: SaveSystem - AES-256-GCM + HMAC-SHA256 integrity envelope, tamper rejection & backups', async () => {
  const scene = createDefaultScene();
  const hero = createEntityInScene(scene, { name: 'PlayerKnight' });
  const doc = hero.scene;

  const pass = 'SuperSecretEncryptionPassphrase#123';
  const sealed = await sealSavePayload(
    {
      slotIndex: 0,
      projectName: 'A3DQuest',
      sceneName: doc.sceneName,
      savedAtIso: new Date().toISOString(),
      score: 9950,
      scene: doc,
    },
    pass,
  );

  assert.equal(sealed.version, 2);
  assert.equal(sealed.algorithm, 'AES-256-GCM+HMAC-SHA256');

  // Clean decrypt
  const openResult = await openSaveEnvelope(sealed, pass);
  assert.equal(openResult.ok, true);
  assert.equal(openResult.payload?.score, 9950);
  assert.equal(openResult.payload?.scene.entities.length, doc.entities.length);

  // Tamper detection: modifying 1 character in ciphertext must trigger HMAC verification failure
  const tamperedSealed = { ...sealed, ciphertextB64: sealed.ciphertextB64.slice(0, -4) + 'AAAA' };
  const tamperedRes = await openSaveEnvelope(tamperedSealed, pass);
  assert.equal(tamperedRes.ok, false);
  assert.ok(tamperedRes.error?.includes('HMAC'));

  // Wrong passphrase rejection
  const wrongPassRes = await openSaveEnvelope(sealed, 'WrongPassphrase#999');
  assert.equal(wrongPassRes.ok, false);

  // Rotating backups in saveEncryptedSlot & loadEncryptedSlot
  await saveEncryptedSlot('TestProject', doc, 1, pass, { score: 100, rotateBackups: 2 });
  const loaded = await loadEncryptedSlot('TestProject', 1, pass);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.payload?.score, 100);
});
