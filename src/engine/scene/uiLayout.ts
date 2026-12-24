import type {
  EntityData,
  SceneDocument,
  UIAnimatedProperty,
  UIAnchorPreset,
  UIAnimationClip,
  UICanvasScaleMode,
  UIEasingKind,
  UIElementComponent,
  Vec2,
  Vec3,
} from '../core/types';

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

export interface RichTextSpan {
  text: string;
  bold: boolean;
  italic: boolean;
  color?: string;
}

/**
 * Safe structured parser for inline BBCode-like rich text tokens:
 * supports [b]...[/b], [i]...[/i], and [color=#RRGGBB]...[/color].
 * Never produces raw HTML strings (React-safe text nodes only).
 */
export function parseRichTextRuns(input: string): RichTextSpan[] {
  if (!input) return [];
  const tokenRegex = /(\[b\]|\[\/b\]|\[i\]|\[\/i\]|\[color=(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)\]|\[\/color\])/g;
  const spans: RichTextSpan[] = [];
  let bold = false;
  let italic = false;
  let color: string | undefined;
  let lastIdx = 0;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(input)) !== null) {
    if (match.index > lastIdx) {
      spans.push({ text: input.slice(lastIdx, match.index), bold, italic, color });
    }
    const tok = match[1];
    if (tok === '[b]') bold = true;
    else if (tok === '[/b]') bold = false;
    else if (tok === '[i]') italic = true;
    else if (tok === '[/i]') italic = false;
    else if (tok === '[/color]') color = undefined;
    else if (tok.startsWith('[color=')) color = match[2];
    lastIdx = tokenRegex.lastIndex;
  }

  if (lastIdx < input.length) {
    spans.push({ text: input.slice(lastIdx), bold, italic, color });
  }
  return spans;
}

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
 * Computes deterministic child bounding boxes inside FlexContainer or GridContainer parents.
 */
export function computeContainerChildRects(
  parentUi: UIElementComponent,
  parentRect: UiComputedRect,
  children: EntityData[],
): Map<string, UiComputedRect> {
  const result = new Map<string, UiComputedRect>();
  if (children.length === 0) return result;

  const scale = parentRect.scale;
  const pad = parentUi.layoutPadding ?? [8, 8, 8, 8];
  const padTop = Math.max(0, pad[0]) * scale;
  const padRight = Math.max(0, pad[1]) * scale;
  const padBottom = Math.max(0, pad[2]) * scale;
  const padLeft = Math.max(0, pad[3]) * scale;
  const gap = Math.max(0, parentUi.layoutGap ?? 6) * scale;

  const innerW = Math.max(16, parentRect.width - padLeft - padRight);
  const innerH = Math.max(16, parentRect.height - padTop - padBottom);

  if (parentUi.kind === 'GridContainer') {
    const cols = Math.max(1, Math.round(parentUi.gridColumns ?? 2));
    const cellW = Math.max(16, (innerW - gap * (cols - 1)) / cols);
    const rows = Math.max(1, Math.ceil(children.length / cols));
    const defaultCellH = Math.max(20, (innerH - gap * (rows - 1)) / rows);

    children.forEach((child, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const childH = child.uiElement?.size?.[1]
        ? Math.min(defaultCellH, Math.max(20, child.uiElement.size[1] * scale))
        : defaultCellH;
      result.set(child.id, {
        left: Math.round(padLeft + col * (cellW + gap)),
        top: Math.round(padTop + row * (defaultCellH + gap)),
        width: Math.round(cellW),
        height: Math.round(childH),
        scale,
      });
    });
    return result;
  }

  // FlexContainer (Row or Column)
  const dir = parentUi.layoutDirection ?? 'Column';
  const align = parentUi.layoutAlignment ?? 'Start';
  const forceExpand = Boolean(parentUi.childForceExpand);

  if (dir === 'Row') {
    const baseSizes = children.map((c) => ({
      w: Math.min(innerW, Math.max(16, (c.uiElement?.size?.[0] ?? 120) * scale)),
      h: Math.min(innerH, Math.max(16, (c.uiElement?.size?.[1] ?? 32) * scale)),
    }));
    const expandedW = forceExpand
      ? Math.max(16, (innerW - gap * Math.max(0, children.length - 1)) / Math.max(1, children.length))
      : null;
    const totalW = baseSizes.reduce((acc, s) => acc + (expandedW ?? s.w), 0) + gap * Math.max(0, children.length - 1);
    const freeSpace = Math.max(0, innerW - totalW);
    let cursorX = padLeft;
    let dynamicGap = gap;
    if (!forceExpand && align === 'Center') cursorX = padLeft + freeSpace * 0.5;
    else if (!forceExpand && align === 'End') cursorX = padLeft + freeSpace;
    else if (!forceExpand && align === 'SpaceBetween' && children.length > 1) {
      dynamicGap = gap + freeSpace / (children.length - 1);
    }
    let cursorY = padTop;
    children.forEach((child, idx) => {
      const w = expandedW ?? baseSizes[idx].w;
      const h = forceExpand ? innerH : baseSizes[idx].h;
      if (!forceExpand && cursorX > padLeft && cursorX + w > parentRect.width - padRight + 1) {
        cursorX = padLeft;
        cursorY += h + gap;
      }
      result.set(child.id, {
        left: Math.round(cursorX),
        top: Math.round(cursorY),
        width: Math.round(w),
        height: Math.round(h),
        scale,
      });
      cursorX += w + dynamicGap;
    });
  } else {
    const baseSizes = children.map((c) => ({
      w: Math.min(innerW, Math.max(16, (c.uiElement?.size?.[0] ?? 120) * scale)),
      h: Math.min(innerH, Math.max(16, (c.uiElement?.size?.[1] ?? 32) * scale)),
    }));
    const expandedH = forceExpand
      ? Math.max(16, (innerH - gap * Math.max(0, children.length - 1)) / Math.max(1, children.length))
      : null;
    const totalH = baseSizes.reduce((acc, s) => acc + (expandedH ?? s.h), 0) + gap * Math.max(0, children.length - 1);
    const freeSpace = Math.max(0, innerH - totalH);
    let cursorY = padTop;
    let dynamicGap = gap;
    if (!forceExpand && align === 'Center') cursorY = padTop + freeSpace * 0.5;
    else if (!forceExpand && align === 'End') cursorY = padTop + freeSpace;
    else if (!forceExpand && align === 'SpaceBetween' && children.length > 1) {
      dynamicGap = gap + freeSpace / (children.length - 1);
    }
    children.forEach((child, idx) => {
      const w = forceExpand ? innerW : baseSizes[idx].w;
      const h = expandedH ?? baseSizes[idx].h;
      let left = padLeft;
      if (!forceExpand && align === 'Center') left = padLeft + Math.max(0, innerW - w) * 0.5;
      else if (!forceExpand && align === 'End') left = padLeft + Math.max(0, innerW - w);
      result.set(child.id, {
        left: Math.round(left),
        top: Math.round(cursorY),
        width: Math.round(w),
        height: Math.round(h),
        scale,
      });
      cursorY += h + dynamicGap;
    });
  }

  return result;
}

export type FocusDirection = 'up' | 'down' | 'left' | 'right';

function isUiFocusable(ent: EntityData): boolean {
  const ui = ent.uiElement;
  if (!ent.active || !ui || !ui.enabled) return false;
  if (ui.focusable !== undefined) return ui.focusable;
  return (
    ui.interactive ||
    ui.kind === 'Button' ||
    ui.kind === 'Slider' ||
    ui.kind === 'Checkbox' ||
    ui.kind === 'TextInput'
  );
}

/**
 * Resolves directional keyboard/gamepad focus navigation between focusable UI nodes.
 * Uses explicit focusNav links first, then falls back to geometric 2D center projection.
 */
export function resolveFocusNavigation(
  entities: EntityData[],
  currentFocusedId: string | null,
  direction: FocusDirection,
  containerWidth = 1280,
  containerHeight = 720,
): string | null {
  const focusables = entities.filter(isUiFocusable);
  if (focusables.length === 0) return null;
  if (!currentFocusedId) return focusables[0].id;

  const current = focusables.find((e) => e.id === currentFocusedId);
  if (!current || !current.uiElement) return focusables[0].id;

  const explicitTarget = current.uiElement.focusNav?.[direction];
  if (explicitTarget) {
    const match = focusables.find((e) => e.id === explicitTarget || e.name === explicitTarget);
    if (match) return match.id;
  }

  const curRect = computeUiElementRect(current.uiElement, containerWidth, containerHeight);
  const cx = curRect.left + curRect.width * 0.5;
  const cy = curRect.top + curRect.height * 0.5;

  let bestId: string | null = null;
  let bestScore = Infinity;

  for (const cand of focusables) {
    if (cand.id === current.id || !cand.uiElement) continue;
    const r = computeUiElementRect(cand.uiElement, containerWidth, containerHeight);
    const tx = r.left + r.width * 0.5;
    const ty = r.top + r.height * 0.5;
    const dx = tx - cx;
    const dy = ty - cy;

    let inCone = false;
    let primary = 0;
    let perp = 0;
    if (direction === 'up' && dy < -2) {
      inCone = true;
      primary = -dy;
      perp = Math.abs(dx);
    } else if (direction === 'down' && dy > 2) {
      inCone = true;
      primary = dy;
      perp = Math.abs(dx);
    } else if (direction === 'left' && dx < -2) {
      inCone = true;
      primary = -dx;
      perp = Math.abs(dy);
    } else if (direction === 'right' && dx > 2) {
      inCone = true;
      primary = dx;
      perp = Math.abs(dy);
    }
    if (!inCone) continue;

    const score = primary + perp * 2.2;
    if (score < bestScore) {
      bestScore = score;
      bestId = cand.id;
    }
  }

  return bestId ?? current.id;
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
  const minSlider = Number.isFinite(ui.sliderMin) ? ui.sliderMin! : 0;
  const maxSlider = Number.isFinite(ui.sliderMax) ? Math.max(minSlider + 0.001, ui.sliderMax!) : 100;
  const valSlider = Number.isFinite(ui.sliderValue)
    ? Math.max(minSlider, Math.min(maxSlider, ui.sliderValue!))
    : (minSlider + maxSlider) * 0.5;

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
    layoutGap: ui.layoutGap !== undefined ? Math.max(0, Math.min(64, ui.layoutGap)) : undefined,
    gridColumns: ui.gridColumns !== undefined ? Math.max(1, Math.min(12, Math.round(ui.gridColumns))) : undefined,
    sliderMin: ui.kind === 'Slider' || ui.sliderMin !== undefined ? minSlider : undefined,
    sliderMax: ui.kind === 'Slider' || ui.sliderMax !== undefined ? maxSlider : undefined,
    sliderValue: ui.kind === 'Slider' || ui.sliderValue !== undefined ? valSlider : undefined,
    sliderStep: ui.sliderStep !== undefined ? Math.max(0.001, ui.sliderStep) : undefined,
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

export function evaluateUiEasing(rawT: number, easing: UIEasingKind = 'EaseOut'): number {
  const t = Math.max(0, Math.min(1, rawT));
  switch (easing) {
    case 'Linear':
      return t;
    case 'EaseIn':
      return t * t * t;
    case 'EaseOut':
      return 1 - Math.pow(1 - t, 3);
    case 'EaseInOut':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case 'Spring': {
      const c4 = (2 * Math.PI) / 3;
      if (t === 0 || t === 1) return t;
      return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
    }
    case 'Bounce': {
      const n1 = 7.5625;
      const d1 = 2.75;
      if (t < 1 / d1) return n1 * t * t;
      if (t < 2 / d1) {
        const u = t - 1.5 / d1;
        return n1 * u * u + 0.75;
      }
      if (t < 2.5 / d1) {
        const u = t - 2.25 / d1;
        return n1 * u * u + 0.9375;
      }
      const u = t - 2.625 / d1;
      return n1 * u * u + 0.984375;
    }
    default:
      return t;
  }
}

export function evaluateUiAnimationClip(
  clip: UIAnimationClip,
  elapsedSec: number,
): Partial<Record<UIAnimatedProperty, number>> {
  const out: Partial<Record<UIAnimatedProperty, number>> = {};
  const dur = Math.max(0.05, clip.durationSec || 0.35);
  let t = Math.max(0, elapsedSec);
  if (clip.loop) {
    if (clip.pingPong) {
      const cycle = t % (dur * 2);
      t = cycle <= dur ? cycle : dur * 2 - cycle;
    } else {
      t = t % dur;
    }
  } else {
    t = Math.min(dur, t);
  }

  for (const track of clip.tracks) {
    const kfs = [...track.keyframes].sort((a, b) => a.timeSec - b.timeSec);
    if (kfs.length === 0) continue;
    if (kfs.length === 1 || t <= kfs[0].timeSec) {
      out[track.property] = kfs[0].value;
      continue;
    }
    if (t >= kfs[kfs.length - 1].timeSec) {
      out[track.property] = kfs[kfs.length - 1].value;
      continue;
    }
    for (let i = 0; i < kfs.length - 1; i++) {
      const a = kfs[i];
      const b = kfs[i + 1];
      if (t >= a.timeSec && t <= b.timeSec) {
        const span = Math.max(1e-4, b.timeSec - a.timeSec);
        const alpha = evaluateUiEasing((t - a.timeSec) / span, b.easing ?? 'EaseOut');
        out[track.property] = a.value + (b.value - a.value) * alpha;
        break;
      }
    }
  }
  return out;
}

export function createUiAnimationPreset(
  preset: 'FadeIn' | 'SlideUpIn' | 'PulseScale' | 'BouncePop',
  id: string,
): UIAnimationClip {
  if (preset === 'SlideUpIn') {
    return {
      id,
      name: 'SlideUpIn',
      trigger: 'OnMount',
      durationSec: 0.45,
      loop: false,
      tracks: [
        {
          property: 'opacity',
          keyframes: [
            { timeSec: 0, value: 0 },
            { timeSec: 0.45, value: 1, easing: 'EaseOut' },
          ],
        },
        {
          property: 'offsetY',
          keyframes: [
            { timeSec: 0, value: 28 },
            { timeSec: 0.45, value: 0, easing: 'EaseOut' },
          ],
        },
      ],
    };
  }
  if (preset === 'PulseScale') {
    return {
      id,
      name: 'PulseScale',
      trigger: 'OnHover',
      durationSec: 0.6,
      loop: true,
      pingPong: true,
      tracks: [
        {
          property: 'scaleX',
          keyframes: [
            { timeSec: 0, value: 1 },
            { timeSec: 0.6, value: 1.06, easing: 'EaseInOut' },
          ],
        },
        {
          property: 'scaleY',
          keyframes: [
            { timeSec: 0, value: 1 },
            { timeSec: 0.6, value: 1.06, easing: 'EaseInOut' },
          ],
        },
      ],
    };
  }
  if (preset === 'BouncePop') {
    return {
      id,
      name: 'BouncePop',
      trigger: 'OnClick',
      durationSec: 0.4,
      loop: false,
      tracks: [
        {
          property: 'scaleX',
          keyframes: [
            { timeSec: 0, value: 0.88 },
            { timeSec: 0.4, value: 1, easing: 'Bounce' },
          ],
        },
        {
          property: 'scaleY',
          keyframes: [
            { timeSec: 0, value: 0.88 },
            { timeSec: 0.4, value: 1, easing: 'Bounce' },
          ],
        },
      ],
    };
  }
  return {
    id,
    name: 'FadeIn',
    trigger: 'OnMount',
    durationSec: 0.35,
    loop: false,
    tracks: [
      {
        property: 'opacity',
        keyframes: [
          { timeSec: 0, value: 0 },
          { timeSec: 0.35, value: 1, easing: 'EaseOut' },
        ],
      },
    ],
  };
}

export function computeUiAnchorPinPoint(
  anchor: UIAnchorPreset,
  parentWidth: number,
  parentHeight: number,
): Vec2 {
  switch (anchor) {
    case 'TopLeft':
      return [0, 0];
    case 'TopCenter':
      return [parentWidth * 0.5, 0];
    case 'TopRight':
      return [parentWidth, 0];
    case 'CenterLeft':
      return [0, parentHeight * 0.5];
    case 'Center':
      return [parentWidth * 0.5, parentHeight * 0.5];
    case 'CenterRight':
      return [parentWidth, parentHeight * 0.5];
    case 'BottomLeft':
      return [0, parentHeight];
    case 'BottomCenter':
      return [parentWidth * 0.5, parentHeight];
    case 'BottomRight':
      return [parentWidth, parentHeight];
    case 'Stretch':
      return [parentWidth * 0.5, parentHeight * 0.5];
  }
}

export interface UiSnapResult {
  left: number;
  top: number;
  guideX: number | null;
  guideY: number | null;
}

export function snapUiRectToGuides(
  draftRect: { left: number; top: number; width: number; height: number },
  siblingRects: ReadonlyArray<{ left: number; top: number; width: number; height: number }>,
  containerWidth: number,
  containerHeight: number,
  thresholdPx = 6,
): UiSnapResult {
  let bestLeft = draftRect.left;
  let bestTop = draftRect.top;
  let bestDx = thresholdPx + 1;
  let bestDy = thresholdPx + 1;
  let guideX: number | null = null;
  let guideY: number | null = null;

  const xTargets: number[] = [0, containerWidth * 0.5, containerWidth];
  const yTargets: number[] = [0, containerHeight * 0.5, containerHeight];
  for (const s of siblingRects) {
    xTargets.push(s.left, s.left + s.width * 0.5, s.left + s.width);
    yTargets.push(s.top, s.top + s.height * 0.5, s.top + s.height);
  }

  const candXAnchors = [
    { offset: 0, pos: draftRect.left },
    { offset: draftRect.width * 0.5, pos: draftRect.left + draftRect.width * 0.5 },
    { offset: draftRect.width, pos: draftRect.left + draftRect.width },
  ];
  for (const targetX of xTargets) {
    for (const c of candXAnchors) {
      const d = Math.abs(targetX - c.pos);
      if (d <= thresholdPx && d < bestDx) {
        bestDx = d;
        bestLeft = Math.round(targetX - c.offset);
        guideX = Math.round(targetX);
      }
    }
  }

  const candYAnchors = [
    { offset: 0, pos: draftRect.top },
    { offset: draftRect.height * 0.5, pos: draftRect.top + draftRect.height * 0.5 },
    { offset: draftRect.height, pos: draftRect.top + draftRect.height },
  ];
  for (const targetY of yTargets) {
    for (const c of candYAnchors) {
      const d = Math.abs(targetY - c.pos);
      if (d <= thresholdPx && d < bestDy) {
        bestDy = d;
        bestTop = Math.round(targetY - c.offset);
        guideY = Math.round(targetY);
      }
    }
  }

  return { left: bestLeft, top: bestTop, guideX, guideY };
}
