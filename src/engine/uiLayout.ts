import type {
  EntityData,
  SceneDocument,
  UIAnchorPreset,
  UICanvasScaleMode,
  UIElementComponent,
  Vec2,
  Vec3,
  Vec4,
} from './types';

export interface UiComputedRect {
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
}

export interface WorldProjectedUiPoint {
  visible: boolean;
  screenX: number;
  screenY: number;
  distanceScale: number;
}

export interface FloatingDamagePopup {
  id: string;
  worldPos: Vec3;
  text: string;
  color: string;
  ageSec: number;
  durationSec: number;
}

export type UiTemplateKitId =
  | 'ActionRPG'
  | 'SciFiShooter'
  | 'MinimalTimer'
  | 'DialogueOverlay';

/**
 * Computes exact pixel-space bounding rectangle for a 2D UI element within its container,
 * eliminating negative-offset clipping bugs on Right/Bottom anchors and supporting
 * ScaleWithScreenSize + 9-point + Stretch anchors.
 */
export function computeUiElementRect(
  ui: Pick<UIElementComponent, 'anchor' | 'offset' | 'size'>,
  containerWidth: number,
  containerHeight: number,
  referenceResolution: Vec2 = [1280, 720],
  scaleMode: UICanvasScaleMode = 'ScaleWithScreenSize',
): UiComputedRect {
  const safeW = Math.max(1, Number.isFinite(containerWidth) ? containerWidth : 1280);
  const safeH = Math.max(1, Number.isFinite(containerHeight) ? containerHeight : 720);
  const refW = Math.max(320, referenceResolution?.[0] || 1280);
  const refH = Math.max(240, referenceResolution?.[1] || 720);

  const scale =
    scaleMode === 'ScaleWithScreenSize'
      ? Math.max(0.45, Math.min(2.2, Math.min(safeW / refW, safeH / refH)))
      : 1.0;

  const ox = (Number.isFinite(ui.offset?.[0]) ? ui.offset[0] : 0) * scale;
  const oy = (Number.isFinite(ui.offset?.[1]) ? ui.offset[1] : 0) * scale;
  const rawW = Math.max(16, Number.isFinite(ui.size?.[0]) ? ui.size[0] : 160) * scale;
  const rawH = Math.max(16, Number.isFinite(ui.size?.[1]) ? ui.size[1] : 40) * scale;

  if (ui.anchor === 'Stretch') {
    const padX = Math.max(0, ox);
    const padY = Math.max(0, oy);
    return {
      left: padX,
      top: padY,
      width: Math.max(24, safeW - padX * 2),
      height: Math.max(24, safeH - padY * 2),
      scale,
    };
  }

  let left = 0;
  let top = 0;

  switch (ui.anchor) {
    case 'TopLeft':
      left = ox;
      top = oy;
      break;
    case 'TopCenter':
      left = (safeW - rawW) * 0.5 + ox;
      top = oy;
      break;
    case 'TopRight':
      // Positive offset moves inward from the right/top edge so UI never clips off-screen
      left = safeW - rawW - ox;
      top = oy;
      break;
    case 'CenterLeft':
      left = ox;
      top = (safeH - rawH) * 0.5 + oy;
      break;
    case 'Center':
      left = (safeW - rawW) * 0.5 + ox;
      top = (safeH - rawH) * 0.5 + oy;
      break;
    case 'CenterRight':
      left = safeW - rawW - ox;
      top = (safeH - rawH) * 0.5 + oy;
      break;
    case 'BottomLeft':
      left = ox;
      top = safeH - rawH - oy;
      break;
    case 'BottomCenter':
      left = (safeW - rawW) * 0.5 + ox;
      top = safeH - rawH - oy;
      break;
    case 'BottomRight':
      left = safeW - rawW - ox;
      top = safeH - rawH - oy;
      break;
  }

  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(rawW),
    height: Math.round(rawH),
    scale,
  };
}

/**
 * Projects a 3D world position using a 4x4 column-major view-projection matrix
 * (compatible with THREE.Matrix4.elements) to 2D viewport coordinates.
 */
export function projectWorldPointToViewport(
  worldPos: Vec3,
  viewProjMatrixElements: ArrayLike<number>,
  viewportWidth: number,
  viewportHeight: number,
): WorldProjectedUiPoint {
  const m = viewProjMatrixElements;
  const x = worldPos[0];
  const y = worldPos[1];
  const z = worldPos[2];

  const clipX = m[0] * x + m[4] * y + m[8] * z + m[12];
  const clipY = m[1] * x + m[5] * y + m[9] * z + m[13];
  const clipZ = m[2] * x + m[6] * y + m[10] * z + m[14];
  const clipW = m[3] * x + m[7] * y + m[11] * z + m[15];

  if (!Number.isFinite(clipW) || clipW <= 0.001) {
    return { visible: false, screenX: -9999, screenY: -9999, distanceScale: 1 };
  }

  const ndcX = clipX / clipW;
  const ndcY = clipY / clipW;
  const ndcZ = clipZ / clipW;

  if (ndcZ < -1 || ndcZ > 1 || Math.abs(ndcX) > 1.35 || Math.abs(ndcY) > 1.35) {
    return { visible: false, screenX: -9999, screenY: -9999, distanceScale: 1 };
  }

  const screenX = (ndcX * 0.5 + 0.5) * viewportWidth;
  const screenY = (-ndcY * 0.5 + 0.5) * viewportHeight;
  const distanceScale = Math.max(0.5, Math.min(1.45, 7.5 / Math.max(2.0, clipW)));

  return { visible: true, screenX, screenY, distanceScale };
}

export interface UiCanvasGroup {
  canvasEntity: EntityData | null;
  renderMode: 'ScreenSpaceOverlay' | 'WorldSpace';
  scaleMode: UICanvasScaleMode;
  referenceResolution: Vec2;
  sortOrder: number;
  rootElements: EntityData[];
}

export function buildUiCanvasGroups(entities: EntityData[]): UiCanvasGroup[] {
  const activeMap = new Map<string, EntityData>();
  for (const e of entities) {
    if (e.active) activeMap.set(e.id, e);
  }

  const canvases = entities
    .filter((e) => e.active && e.uiCanvas?.enabled)
    .sort((a, b) => (a.uiCanvas?.sortOrder ?? 0) - (b.uiCanvas?.sortOrder ?? 0));

  const findAncestorCanvas = (ent: EntityData): EntityData | null => {
    let cursor: string | null = ent.parentId;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const p = activeMap.get(cursor);
      if (!p) break;
      if (p.uiCanvas?.enabled) return p;
      cursor = p.parentId;
    }
    return null;
  };

  const groups: UiCanvasGroup[] = canvases.map((c) => ({
    canvasEntity: c,
    renderMode: c.uiCanvas!.renderMode,
    scaleMode: c.uiCanvas!.scaleMode ?? 'ScaleWithScreenSize',
    referenceResolution: c.uiCanvas!.referenceResolution ?? [1280, 720],
    sortOrder: c.uiCanvas!.sortOrder ?? 0,
    rootElements: [],
  }));

  const canvasGroupMap = new Map<string, UiCanvasGroup>();
  for (const g of groups) {
    if (g.canvasEntity) canvasGroupMap.set(g.canvasEntity.id, g);
  }

  const looseElements: EntityData[] = [];

  for (const ent of entities) {
    if (!ent.active || !ent.uiElement?.enabled) continue;
    // Skip elements whose direct parent is another active uiElement (rendered recursively inside parent)
    const parent = ent.parentId ? activeMap.get(ent.parentId) : undefined;
    if (parent?.uiElement?.enabled) continue;

    const ownerCanvas = findAncestorCanvas(ent);
    if (ownerCanvas && canvasGroupMap.has(ownerCanvas.id)) {
      canvasGroupMap.get(ownerCanvas.id)!.rootElements.push(ent);
    } else {
      looseElements.push(ent);
    }
  }

  const sortByZ = (a: EntityData, b: EntityData) =>
    (a.uiElement?.zIndex ?? 0) - (b.uiElement?.zIndex ?? 0);

  for (const g of groups) {
    g.rootElements.sort(sortByZ);
  }

  if (looseElements.length > 0) {
    looseElements.sort(sortByZ);
    groups.push({
      canvasEntity: null,
      renderMode: 'ScreenSpaceOverlay',
      scaleMode: 'ScaleWithScreenSize',
      referenceResolution: [1280, 720],
      sortOrder: 50,
      rootElements: looseElements,
    });
  }

  return groups;
}

export function getUiElementChildren(entities: EntityData[], parentId: string): EntityData[] {
  return entities
    .filter((e) => e.active && e.parentId === parentId && e.uiElement?.enabled)
    .sort((a, b) => (a.uiElement?.zIndex ?? 0) - (b.uiElement?.zIndex ?? 0));
}

export function clampUiElement(ui: UIElementComponent): UIElementComponent {
  const validAnchors: UIAnchorPreset[] = [
    'TopLeft',
    'TopCenter',
    'TopRight',
    'CenterLeft',
    'Center',
    'CenterRight',
    'BottomLeft',
    'BottomCenter',
    'BottomRight',
    'Stretch',
  ];
  const anchor = validAnchors.includes(ui.anchor) ? ui.anchor : 'TopLeft';
  return {
    ...ui,
    anchor,
    offset: [
      Number.isFinite(ui.offset?.[0]) ? ui.offset[0] : 0,
      Number.isFinite(ui.offset?.[1]) ? ui.offset[1] : 0,
    ],
    size: [
      Math.max(16, Number.isFinite(ui.size?.[0]) ? ui.size[0] : 180),
      Math.max(16, Number.isFinite(ui.size?.[1]) ? ui.size[1] : 40),
    ],
    fontSize: Math.max(8, Math.min(96, Number.isFinite(ui.fontSize) ? ui.fontSize : 14)),
    progress: Math.max(0, Math.min(1, Number.isFinite(ui.progress) ? ui.progress : 0.75)),
    opacity: Math.max(0, Math.min(1, ui.opacity ?? 1)),
    borderRadius: Math.max(0, Math.min(64, ui.borderRadius ?? 6)),
    zIndex: Math.round(ui.zIndex ?? 0),
    typewriterSpeed: Math.max(5, Math.min(120, ui.typewriterSpeed ?? 36)),
  };
}

export function spawnUiTemplateKit(
  scene: SceneDocument,
  templateId: UiTemplateKitId,
  makeId: () => string,
): { scene: SceneDocument; canvasId: string; createdIds: string[] } {
  const canvasId = makeId();
  const createdIds: string[] = [canvasId];
  const entities: EntityData[] = [...scene.entities];

  const makeEl = (
    name: string,
    parentId: string,
    patch: Partial<UIElementComponent>,
  ): EntityData => {
    const id = makeId();
    createdIds.push(id);
    return {
      id,
      name,
      tag: 'UI',
      active: true,
      parentId,
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      uiElement: clampUiElement({
        enabled: true,
        kind: 'Panel',
        anchor: 'TopLeft',
        offset: [20, 20],
        size: [200, 44],
        text: '',
        fontSize: 14,
        color: [0.96, 0.98, 1, 1],
        bgColor: [0.06, 0.09, 0.14, 0.84],
        progress: 1,
        interactive: false,
        ...patch,
      }),
    };
  };

  entities.push({
    id: canvasId,
    name: `HUD_${templateId}`,
    tag: 'UI',
    active: true,
    parentId: null,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    uiCanvas: {
      enabled: true,
      renderMode: 'ScreenSpaceOverlay',
      scaleMode: 'ScaleWithScreenSize',
      referenceResolution: [1280, 720],
      sortOrder: 10,
    },
  });

  if (templateId === 'ActionRPG') {
    const panel = makeEl('HUD_StatusPanel', canvasId, {
      kind: 'Panel',
      anchor: 'BottomLeft',
      offset: [14, 10],
      size: [260, 86],
      bgColor: [0.05, 0.08, 0.13, 0.85],
      borderRadius: 8,
    });
    entities.push(panel);
    entities.push(
      makeEl('HUD_HealthBar', panel.id, {
        kind: 'ProgressBar',
        anchor: 'TopLeft',
        offset: [12, 12],
        size: [236, 28],
        text: 'HP 850 / 1000',
        progress: 0.85,
        color: [0.92, 0.25, 0.32, 1],
        bgColor: [0.1, 0.12, 0.18, 0.92],
      }),
      makeEl('HUD_StaminaRing', canvasId, {
        kind: 'RadialProgress',
        anchor: 'BottomRight',
        offset: [14, 10],
        size: [68, 68],
        text: 'STM',
        progress: 0.72,
        color: [0.2, 0.85, 0.62, 1],
        bgColor: [0.06, 0.1, 0.14, 0.82],
      }),
      makeEl('HUD_ScoreText', canvasId, {
        kind: 'Text',
        anchor: 'TopRight',
        offset: [14, 8],
        size: [165, 32],
        text: 'SCORE: 0000',
        fontSize: 15,
        color: [0.98, 0.82, 0.28, 1],
      }),
    );
  } else if (templateId === 'SciFiShooter') {
    entities.push(
      makeEl('HUD_ShieldBar', canvasId, {
        kind: 'ProgressBar',
        anchor: 'TopLeft',
        offset: [14, 8],
        size: [220, 28],
        text: 'SHIELD 100%',
        progress: 1.0,
        color: [0.22, 0.74, 0.97, 1],
        bgColor: [0.04, 0.08, 0.14, 0.86],
      }),
      makeEl('HUD_AmmoCounter', canvasId, {
        kind: 'Text',
        anchor: 'BottomRight',
        offset: [14, 10],
        size: [180, 38],
        text: 'PLASMA · 30 / 120',
        fontSize: 15,
        color: [0.4, 0.9, 1, 1],
      }),
      makeEl('HUD_ActionBtn', canvasId, {
        kind: 'Button',
        anchor: 'BottomLeft',
        offset: [14, 10],
        size: [144, 36],
        text: 'BOOST PULSE',
        interactive: true,
        onClickScriptMethod: 'OnBoostClicked',
        bgColor: [0.12, 0.45, 0.88, 0.92],
        color: [1, 1, 1, 1],
      }),
    );
  } else if (templateId === 'MinimalTimer') {
    entities.push(
      makeEl('HUD_TimerText', canvasId, {
        kind: 'Text',
        anchor: 'TopCenter',
        offset: [0, 8],
        size: [170, 36],
        text: '02:00.0',
        fontSize: 20,
        color: [0.98, 0.98, 1, 1],
      }),
    );
  } else if (templateId === 'DialogueOverlay') {
    entities.push(
      makeEl('HUD_DialogueBox', canvasId, {
        kind: 'DialogueBox',
        anchor: 'BottomCenter',
        offset: [0, 12],
        size: [460, 96],
        speakerName: 'ORVEX Commander',
        text: 'Welcome to ORVEX. Press E to grab physics crates or Left-Click to fire projectiles!',
        typewriterSpeed: 42,
        fontSize: 13,
        color: [0.95, 0.97, 1, 1],
        bgColor: [0.04, 0.07, 0.12, 0.92],
        borderRadius: 10,
      }),
    );
  }

  return {
    scene: { ...scene, entities },
    canvasId,
    createdIds,
  };
}
