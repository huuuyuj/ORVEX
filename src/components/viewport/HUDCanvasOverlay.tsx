import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FloatingDamagePopup,
  UiComputedRect,
  buildUiCanvasGroups,
  computeContainerChildRects,
  computeUiAnchorPinPoint,
  computeUiElementRect,
  evaluateUiAnimationClip,
  getUiElementChildren,
  parseRichTextRuns,
  projectWorldPointToViewport,
  resolveFocusNavigation,
  snapUiRectToGuides,
} from '../../engine/scene/uiLayout';
import { sharedLocalization } from '../../engine/gameplay/localization';
import { sharedProceduralAudio } from '../../engine/audio/proceduralAudio';
import type { ProjectileAmmoKind } from '../../engine/physics/playerPhysicsRig';
import type { EntityData, UIElementComponent, UIElementKind, Vec3, Vec4 } from '../../engine/core/types';

export interface PlayModeHudSnapshot {
  active: boolean;
  grabbedEntityName: string | null;
  hoverTargetName: string | null;
  interactPrompt?: string | null;
  playerHp?: number;
  playerMaxHp?: number;
  playerScore?: number;
  inventoryCount?: number;
  activeDialogue?: string | null;
  activeAmmo: ProjectileAmmoKind;
  flashlightOn: boolean;
  shotsFired: number;
  impactsTriggered: number;
  holdDistance: number;
}

interface HUDCanvasOverlayProps {
  entities: EntityData[];
  visible: boolean;
  interactive: boolean;
  editMode?: boolean;
  uiEditorActive?: boolean;
  selectedId?: string | null;
  viewProjMatrix?: number[] | null;
  floatingPopups?: FloatingDamagePopup[];
  playHud?: PlayModeHudSnapshot | null;
  safeInsets?: { top: number; left: number; right: number; bottom: number };
  onSelectAmmo?: (kind: ProjectileAmmoKind) => void;
  onToggleFlashlight?: () => void;
  onSelectEntity?: (entityId: string) => void;
  onUpdateUiElementOffset?: (entityId: string, nextOffset: [number, number]) => void;
  onUpdateUiElementRect?: (
    entityId: string,
    nextOffset: [number, number],
    nextSize: [number, number],
  ) => void;
  onCreateUiWidget?: (kind: UIElementKind | 'WorldCanvas') => void;
  onToggleUiEditor?: () => void;
  onButtonClick?: (entityId: string, methodName: string) => void;
  onUiValueChanged?: (
    entityId: string,
    methodName: string | undefined,
    value: number | boolean | string,
  ) => void;
  devicePreviewPreset?: 'Desktop' | 'Phone19x9' | 'Tablet4x3';
  safeAreaPreview?: boolean;
  showTouchControls?: boolean;
  onVirtualMove?: (axis: [number, number]) => void;
  onVirtualJump?: () => void;
}

function rgbaCss(v: Vec4 | undefined, fallback = 'rgba(255,255,255,1)'): string {
  if (!v) return fallback;
  const r = Math.round(Math.max(0, Math.min(1, v[0] ?? 1)) * 255);
  const g = Math.round(Math.max(0, Math.min(1, v[1] ?? 1)) * 255);
  const b = Math.round(Math.max(0, Math.min(1, v[2] ?? 1)) * 255);
  const a = Math.max(0, Math.min(1, v[3] ?? 1));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function resolveProjectImage(raw?: string): string {
  if (!raw) return '';
  if (/^(https?:|data:|blob:|\/)/i.test(raw)) return raw;
  const norm = raw.replace(/\\/g, '/').replace(/^\.\//, '');
  const rel = norm.startsWith('Assets/') ? norm.slice(7) : norm;
  return '/project-assets/' + rel.split('/').map(encodeURIComponent).join('/');
}

const GhostProgressBar: React.FC<{
  ui: UIElementComponent;
  scale: number;
}> = ({ ui, scale }) => {
  const pct = Math.max(0, Math.min(1, ui.progress)) * 100;
  const [ghostPct, setGhostPct] = useState(pct);

  useEffect(() => {
    if (pct >= ghostPct) {
      setGhostPct(pct);
      return;
    }
    const timer = window.setTimeout(() => {
      setGhostPct(pct);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [pct, ghostPct]);

  return (
    <div
      style={{
        backgroundColor: rgbaCss(ui.bgColor, 'rgba(15, 23, 42, 0.85)'),
        borderColor: rgbaCss(ui.borderColor, 'rgba(255, 255, 255, 0.16)'),
        borderRadius: `${Math.round((ui.borderRadius ?? 6) * scale)}px`,
      }}
      className="w-full h-full border overflow-hidden relative flex items-center"
    >
      {/* Ghost trailing depletion bar */}
      <div
        style={{ width: `${ghostPct}%` }}
        className="absolute inset-y-0 left-0 bg-white/40 transition-[width] duration-500 ease-out"
      />
      {/* Primary fill bar */}
      <div
        style={{
          width: `${pct}%`,
          backgroundColor: rgbaCss(ui.color, 'rgba(56, 189, 248, 1)'),
        }}
        className="relative z-10 h-full transition-[width] duration-150"
      />
      {ui.text && (
        <div
          style={{ fontSize: `${Math.max(10, Math.round(ui.fontSize * 0.78 * scale))}px` }}
          className="absolute inset-0 z-20 flex items-center justify-center font-mono text-white font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] px-2 leading-none"
        >
          <span className="truncate">{ui.text}</span>
        </div>
      )}
    </div>
  );
};

const TypewriterDialogueBox: React.FC<{
  ui: UIElementComponent;
  scale: number;
}> = ({ ui, scale }) => {
  const fullText = ui.text || '';
  const speed = Math.max(10, ui.typewriterSpeed ?? 40);
  const [charCount, setCharCount] = useState(fullText.length);

  useEffect(() => {
    setCharCount(0);
    if (!fullText) return;
    let count = 0;
    const intervalMs = Math.max(12, Math.round(1000 / speed));
    const id = window.setInterval(() => {
      count += 1;
      setCharCount(count);
      if (count >= fullText.length) {
        window.clearInterval(id);
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [fullText, speed]);

  return (
    <div
      style={{
        backgroundColor: rgbaCss(ui.bgColor, 'rgba(10, 14, 24, 0.9)'),
        borderColor: rgbaCss(ui.borderColor, 'rgba(56, 189, 248, 0.35)'),
        borderRadius: `${Math.round((ui.borderRadius ?? 8) * scale)}px`,
        color: rgbaCss(ui.color, '#f8fafc'),
      }}
      className="w-full h-full border p-3 flex flex-col justify-start gap-1 shadow-xl overflow-hidden"
    >
      {ui.speakerName && (
        <div
          style={{ fontSize: `${Math.max(10, Math.round((ui.fontSize - 1) * scale))}px` }}
          className="font-bold tracking-wide text-sky-400 uppercase"
        >
          {ui.speakerName}
        </div>
      )}
      <div
        style={{ fontSize: `${Math.max(11, Math.round(ui.fontSize * scale))}px` }}
        className="leading-snug font-medium"
      >
        {fullText.slice(0, charCount)}
        {charCount < fullText.length && <span className="text-sky-400">▌</span>}
      </div>
    </div>
  );
};

type ResizeHandleDir = 'nw' | 'n' | 'ne' | 'w' | 'e' | 'sw' | 's' | 'se';

export const HUDCanvasOverlay: React.FC<HUDCanvasOverlayProps> = ({
  entities,
  visible,
  interactive,
  editMode = false,
  uiEditorActive = false,
  selectedId = null,
  viewProjMatrix = null,
  floatingPopups = [],
  playHud = null,
  safeInsets,
  onSelectAmmo,
  onToggleFlashlight,
  onSelectEntity,
  onUpdateUiElementOffset,
  onUpdateUiElementRect,
  onCreateUiWidget,
  onToggleUiEditor,
  onButtonClick,
  onUiValueChanged,
  devicePreviewPreset = 'Desktop',
  safeAreaPreview = false,
  showTouchControls = false,
  onVirtualMove,
  onVirtualJump,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const safeContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({
    w: 1280,
    h: 720,
  });
  const [safeSize, setSafeSize] = useState<{ w: number; h: number }>({
    w: 840,
    h: 540,
  });
  const [pressedId, setPressedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedUiId, setFocusedUiId] = useState<string | null>(null);
  const [snapGuides, setSnapGuides] = useState<{ x: number | null; y: number | null }>({
    x: null,
    y: null,
  });
  const [animClockSec, setAnimClockSec] = useState<number>(0);
  const animTriggerStartsRef = useRef<Record<string, { clipName: string; startSec: number }>>({});
  const mountTimeRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() / 1000 : 0);
  const [runtimeControlState, setRuntimeControlState] = useState<
    Record<string, { slider?: number; checked?: boolean; text?: string }>
  >({});

  const hasActiveAnimations = useMemo(() => {
    const nowRel =
      (typeof performance !== 'undefined' ? performance.now() / 1000 : 0) - mountTimeRef.current;
    return entities.some((e) => {
      if (!e.active || !e.uiElement?.enabled) return false;
      const ui = e.uiElement;
      if (ui.activeAnimationPlaying) return true;
      const anims = ui.animations;
      if (!anims || anims.length === 0) return false;
      const trigInfo = animTriggerStartsRef.current[e.id];
      if (trigInfo) {
        const trigClip = anims.find((c) => c.name === trigInfo.clipName);
        if (trigClip && (trigClip.loop || nowRel - trigInfo.startSec < Math.max(0.05, trigClip.durationSec))) {
          return true;
        }
      }
      if (!editMode && hoveredId === e.id && anims.some((c) => c.trigger === 'OnHover')) {
        return true;
      }
      const mountClip = anims.find((c) => c.trigger === 'OnMount');
      if (mountClip) {
        if (mountClip.loop && !editMode) return true;
        if (nowRel < Math.max(0.05, mountClip.durationSec)) return true;
      }
      return false;
    });
  }, [entities, editMode, hoveredId]);

  useEffect(() => {
    if (!visible || !hasActiveAnimations) return;
    let raf = 0;
    let active = true;
    const tick = () => {
      if (!active) return;
      const nowRel = performance.now() / 1000 - mountTimeRef.current;
      setAnimClockSec(nowRel);
      const stillNeedsTick = entities.some((e) => {
        if (!e.active || !e.uiElement?.enabled) return false;
        const ui = e.uiElement;
        if (ui.activeAnimationPlaying) return true;
        const anims = ui.animations;
        if (!anims || anims.length === 0) return false;
        const trigInfo = animTriggerStartsRef.current[e.id];
        if (trigInfo) {
          const trigClip = anims.find((c) => c.name === trigInfo.clipName);
          if (trigClip && (trigClip.loop || nowRel - trigInfo.startSec < Math.max(0.05, trigClip.durationSec))) {
            return true;
          }
        }
        if (!editMode && hoveredId === e.id && anims.some((c) => c.trigger === 'OnHover')) {
          return true;
        }
        const mountClip = anims.find((c) => c.trigger === 'OnMount');
        if (mountClip) {
          if (mountClip.loop && !editMode) return true;
          if (nowRel < Math.max(0.05, mountClip.durationSec)) return true;
        }
        return false;
      });
      if (stillNeedsTick) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(raf);
    };
  }, [visible, hasActiveAnimations, entities, editMode, hoveredId]);

  useEffect(() => {
    if (!interactive || editMode || !visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      let dir: 'up' | 'down' | 'left' | 'right' | null = null;
      if (e.key === 'ArrowUp') dir = 'up';
      else if (e.key === 'ArrowDown') dir = 'down';
      else if (e.key === 'ArrowLeft') dir = 'left';
      else if (e.key === 'ArrowRight') dir = 'right';
      if (!dir) return;
      const next = resolveFocusNavigation(entities, focusedUiId, dir, safeSize.w, safeSize.h);
      if (next) setFocusedUiId(next);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [interactive, editMode, visible, entities, focusedUiId, safeSize.w, safeSize.h]);

  const safeTop = safeInsets?.top ?? 10;
  const safeLeft = safeInsets?.left ?? 10;
  const safeRight = safeInsets?.right ?? 10;
  const safeBottom = safeInsets?.bottom ?? 10;

  useEffect(() => {
    const fullEl = containerRef.current;
    const safeEl = safeContainerRef.current;
    if (!fullEl && !safeEl) return;
    const sync = () => {
      if (fullEl) {
        const rect = fullEl.getBoundingClientRect();
        if (rect.width > 10 && rect.height > 10) {
          setContainerSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
        }
      }
      if (safeEl) {
        const rect = safeEl.getBoundingClientRect();
        if (rect.width > 10 && rect.height > 10) {
          setSafeSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
        }
      }
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(sync);
    if (fullEl) ro.observe(fullEl);
    if (safeEl) ro.observe(safeEl);
    return () => ro.disconnect();
  }, [safeTop, safeLeft, safeRight, safeBottom, visible, playHud?.active]);

  if (!visible && !playHud?.active) return null;

  const canvasGroups = visible ? buildUiCanvasGroups(entities) : [];

  const startEditDrag = (
    e: React.PointerEvent,
    ent: EntityData,
    scale: number,
    parentW: number,
    parentH: number,
    refRes: [number, number],
    scaleMode: 'ConstantPixelSize' | 'ScaleWithScreenSize',
  ) => {
    if (!editMode || !ent.uiElement) return;
    e.stopPropagation();
    onSelectEntity?.(ent.id);
    if (!onUpdateUiElementOffset && !onUpdateUiElementRect) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const origOffset = [...ent.uiElement.offset] as [number, number];
    const origSize = [...ent.uiElement.size] as [number, number];
    const anchor = ent.uiElement.anchor;
    const signX =
      anchor === 'TopRight' || anchor === 'CenterRight' || anchor === 'BottomRight' ? -1 : 1;
    const signY =
      anchor === 'BottomLeft' || anchor === 'BottomCenter' || anchor === 'BottomRight' ? -1 : 1;

    const origRect = computeUiElementRect(ent.uiElement, parentW, parentH, refRes, scaleMode);
    const siblingRects = entities
      .filter((other) => other.active && other.id !== ent.id && other.parentId === ent.parentId && other.uiElement?.enabled)
      .map((other) => computeUiElementRect(other.uiElement!, parentW, parentH, refRes, scaleMode));

    const onMove = (ev: PointerEvent) => {
      const rawDx = ev.clientX - startX;
      const rawDy = ev.clientY - startY;
      const draftLeft = origRect.left + rawDx;
      const draftTop = origRect.top + rawDy;
      const snapped = snapUiRectToGuides(
        { left: draftLeft, top: draftTop, width: origRect.width, height: origRect.height },
        siblingRects,
        parentW,
        parentH,
        6,
      );
      setSnapGuides({ x: snapped.guideX, y: snapped.guideY });
      const snappedDx = (snapped.left - origRect.left) / Math.max(0.45, scale);
      const snappedDy = (snapped.top - origRect.top) / Math.max(0.45, scale);
      const nextOffset: [number, number] = [
        Math.round(origOffset[0] + snappedDx * signX),
        Math.round(origOffset[1] + snappedDy * signY),
      ];
      if (onUpdateUiElementRect) {
        onUpdateUiElementRect(ent.id, nextOffset, origSize);
      } else {
        onUpdateUiElementOffset?.(ent.id, nextOffset);
      }
    };
    const onUp = () => {
      setSnapGuides({ x: null, y: null });
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startEditResize = (
    e: React.PointerEvent,
    ent: EntityData,
    dir: ResizeHandleDir,
    scale: number,
  ) => {
    if (!editMode || !ent.uiElement) return;
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origOffset = [...ent.uiElement.offset] as [number, number];
    const origSize = [...ent.uiElement.size] as [number, number];
    const anchor = ent.uiElement.anchor;
    const signX =
      anchor === 'TopRight' || anchor === 'CenterRight' || anchor === 'BottomRight' ? -1 : 1;
    const signY =
      anchor === 'BottomLeft' || anchor === 'BottomCenter' || anchor === 'BottomRight' ? -1 : 1;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / Math.max(0.45, scale);
      const dy = (ev.clientY - startY) / Math.max(0.45, scale);
      let nextW = origSize[0];
      let nextH = origSize[1];
      let nextOx = origOffset[0];
      let nextOy = origOffset[1];

      if (dir.includes('e')) {
        nextW = Math.max(16, Math.round(origSize[0] + dx));
        if (signX < 0) nextOx = Math.round(origOffset[0] - (nextW - origSize[0]));
      }
      if (dir.includes('w')) {
        nextW = Math.max(16, Math.round(origSize[0] - dx));
        const deltaW = nextW - origSize[0];
        if (signX > 0) nextOx = Math.round(origOffset[0] - deltaW);
      }
      if (dir.includes('s')) {
        nextH = Math.max(16, Math.round(origSize[1] + dy));
        if (signY < 0) nextOy = Math.round(origOffset[1] - (nextH - origSize[1]));
      }
      if (dir.includes('n')) {
        nextH = Math.max(16, Math.round(origSize[1] - dy));
        const deltaH = nextH - origSize[1];
        if (signY > 0) nextOy = Math.round(origOffset[1] - deltaH);
      }

      if (onUpdateUiElementRect) {
        onUpdateUiElementRect(ent.id, [nextOx, nextOy], [nextW, nextH]);
      } else {
        onUpdateUiElementOffset?.(ent.id, [nextOx, nextOy]);
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const renderElementTree = (
    ent: EntityData,
    parentWidth: number,
    parentHeight: number,
    refRes: [number, number],
    scaleMode: 'ConstantPixelSize' | 'ScaleWithScreenSize',
    rectOverride?: UiComputedRect,
  ): React.ReactNode => {
    const ui = ent.uiElement;
    if (!ui || !ui.enabled) return null;

    const baseRect = rectOverride ?? computeUiElementRect(ui, parentWidth, parentHeight, refRes, scaleMode);

    // Evaluate active UI Animation clip (OnMount / OnHover / OnClick / C# PlayAnimation)
    let animValues: ReturnType<typeof evaluateUiAnimationClip> = {};
    if (ui.animations && ui.animations.length > 0) {
      const explicitClip = ui.activeAnimationPlaying && ui.activeAnimationName
        ? ui.animations.find((c) => c.name === ui.activeAnimationName)
        : undefined;
      const trigInfo = animTriggerStartsRef.current[ent.id];
      const trigClip = trigInfo ? ui.animations.find((c) => c.name === trigInfo.clipName) : undefined;
      const hoverClip = !editMode && hoveredId === ent.id ? ui.animations.find((c) => c.trigger === 'OnHover') : undefined;
      const mountClip = ui.animations.find((c) => c.trigger === 'OnMount');
      const activeClip = explicitClip ?? trigClip ?? hoverClip ?? mountClip;
      if (activeClip) {
        const elapsed = explicitClip
          ? (ui.activeAnimationElapsed ?? animClockSec)
          : trigClip && trigInfo
          ? Math.max(0, animClockSec - trigInfo.startSec)
          : animClockSec;
        animValues = evaluateUiAnimationClip(activeClip, elapsed);
      }
    }

    const rect: UiComputedRect = {
      left: Math.round(baseRect.left + (animValues.offsetX ?? 0) * baseRect.scale),
      top: Math.round(baseRect.top + (animValues.offsetY ?? 0) * baseRect.scale),
      width: Math.round(animValues.width !== undefined ? animValues.width * baseRect.scale : baseRect.width),
      height: Math.round(animValues.height !== undefined ? animValues.height * baseRect.scale : baseRect.height),
      scale: baseRect.scale,
    };
    const effectiveUi: UIElementComponent =
      animValues.progress !== undefined ? { ...ui, progress: animValues.progress } : ui;

    const children = getUiElementChildren(entities, ent.id);
    const isSelected = editMode && selectedId === ent.id;
    const isFocused = !editMode && interactive && focusedUiId === ent.id;
    const radiusPx = Math.round((ui.borderRadius ?? 6) * rect.scale);
    const displayLabel = ui.localizationKey ? sharedLocalization.t(ui.localizationKey) : ui.text;
    const fontFamily = sharedLocalization.getFontStack();
    const scaleX = (ui.scale?.[0] ?? 1) * (animValues.scaleX ?? 1);
    const scaleY = (ui.scale?.[1] ?? 1) * (animValues.scaleY ?? 1);
    const rotDeg = (ui.rotationDeg ?? 0) + (animValues.rotationDeg ?? 0);
    const transformParts: string[] = [];
    if (scaleX !== 1 || scaleY !== 1) transformParts.push(`scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`);
    if (rotDeg !== 0) transformParts.push(`rotate(${rotDeg.toFixed(1)}deg)`);

    const wrapperStyle: React.CSSProperties = {
      position: 'absolute',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      opacity: animValues.opacity ?? ui.opacity ?? 1,
      zIndex: ui.zIndex ?? 0,
      fontFamily,
      transform: transformParts.length > 0 ? transformParts.join(' ') : undefined,
      outline: isSelected
        ? '1.5px solid #38bdf8'
        : isFocused
        ? `2px solid ${rgbaCss(ui.styleBox?.focusRingColor, '#38bdf8')}`
        : undefined,
      outlineOffset: isSelected || isFocused ? '1px' : undefined,
      boxShadow: ui.styleBox?.shadowBlur
        ? `0 4px ${Math.round(ui.styleBox.shadowBlur * rect.scale)}px rgba(0,0,0,0.45)`
        : undefined,
    };

    const layoutChildRects =
      ui.kind === 'FlexContainer' || ui.kind === 'GridContainer'
        ? computeContainerChildRects(ui, rect, children)
        : null;

    const childNodes = children.map((child) =>
      renderElementTree(
        child,
        rect.width,
        rect.height,
        refRes,
        scaleMode,
        layoutChildRects?.get(child.id),
      ),
    );

    const resizeHandlesNode =
      isSelected && editMode && ui.anchor !== 'Stretch' ? (
        <>
          {(
            [
              { dir: 'nw', cls: '-top-1 -left-1 cursor-nwse-resize' },
              { dir: 'n', cls: '-top-1 left-1/2 -translate-x-1/2 cursor-ns-resize' },
              { dir: 'ne', cls: '-top-1 -right-1 cursor-nesw-resize' },
              { dir: 'w', cls: 'top-1/2 -translate-y-1/2 -left-1 cursor-ew-resize' },
              { dir: 'e', cls: 'top-1/2 -translate-y-1/2 -right-1 cursor-ew-resize' },
              { dir: 'sw', cls: '-bottom-1 -left-1 cursor-nesw-resize' },
              { dir: 's', cls: '-bottom-1 left-1/2 -translate-x-1/2 cursor-ns-resize' },
              { dir: 'se', cls: '-bottom-1 -right-1 cursor-nwse-resize' },
            ] as const
          ).map((h) => (
            <span
              key={h.dir}
              data-resize-handle={h.dir}
              onPointerDown={(e) => startEditResize(e, ent, h.dir, rect.scale)}
              className={`pointer-events-auto absolute w-2 h-2 bg-white border border-sky-500 rounded-[1px] z-50 ${h.cls}`}
            />
          ))}
        </>
      ) : null;

    const canDragEdit =
      editMode &&
      (uiEditorActive ||
        isSelected ||
        (ui.kind !== 'Panel' && ui.kind !== 'FlexContainer' && ui.kind !== 'GridContainer'));

    const beginDrag = (e: React.PointerEvent) => {
      if (!canDragEdit) return;
      startEditDrag(e, ent, rect.scale, parentWidth, parentHeight, refRes, scaleMode);
    };

    if (ui.kind === 'Panel' || ui.kind === 'FlexContainer' || ui.kind === 'GridContainer') {
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={beginDrag}
          style={{
            ...wrapperStyle,
            backgroundColor: rgbaCss(ui.bgColor, 'rgba(15, 23, 42, 0.86)'),
            borderColor: rgbaCss(ui.borderColor, 'rgba(255, 255, 255, 0.14)'),
            borderWidth: `${ui.styleBox?.borderWidth ?? 1}px`,
            borderRadius: `${radiusPx}px`,
          }}
          className={`border ${isSelected ? 'overflow-visible' : 'overflow-hidden'} ${canDragEdit ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}`}
        >
          {childNodes}
          {resizeHandlesNode}
        </div>
      );
    }

    if (ui.kind === 'NinePatch') {
      const m = ui.ninePatchMargins ?? [12, 12, 12, 12];
      const imgUrl = resolveProjectImage(ui.imageAssetPath);
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={beginDrag}
          style={{
            ...wrapperStyle,
            backgroundColor: rgbaCss(ui.bgColor, 'rgba(15, 23, 42, 0.85)'),
            borderStyle: 'solid',
            borderColor: rgbaCss(ui.borderColor, 'rgba(56, 189, 248, 0.45)'),
            borderTopWidth: `${Math.max(1, Math.round(m[0] * 0.25 * rect.scale))}px`,
            borderRightWidth: `${Math.max(1, Math.round(m[1] * 0.25 * rect.scale))}px`,
            borderBottomWidth: `${Math.max(1, Math.round(m[2] * 0.25 * rect.scale))}px`,
            borderLeftWidth: `${Math.max(1, Math.round(m[3] * 0.25 * rect.scale))}px`,
            borderRadius: `${radiusPx}px`,
            backgroundImage: imgUrl ? `url("${imgUrl}")` : undefined,
            backgroundSize: '100% 100%',
          }}
          className={editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}
        >
          {childNodes}
          {resizeHandlesNode}
        </div>
      );
    }

    if (ui.kind === 'RichText') {
      const runs = parseRichTextRuns(displayLabel || '');
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={beginDrag}
          style={{
            ...wrapperStyle,
            color: rgbaCss(ui.color, '#f8fafc'),
            backgroundColor: ui.bgColor?.[3] > 0.02 ? rgbaCss(ui.bgColor) : 'transparent',
            borderRadius: `${radiusPx}px`,
            fontSize: `${Math.max(10, Math.round(ui.fontSize * rect.scale))}px`,
          }}
          className={`flex items-center px-2 leading-snug ${editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}`}
        >
          <span>
            {runs.map((r, i) => (
              <span
                key={i}
                style={{
                  fontWeight: r.bold ? 700 : undefined,
                  fontStyle: r.italic ? 'italic' : undefined,
                  color: r.color,
                }}
              >
                {r.text}
              </span>
            ))}
          </span>
          {childNodes}
          {resizeHandlesNode}
        </div>
      );
    }

    if (ui.kind === 'Text') {
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={beginDrag}
          style={{
            ...wrapperStyle,
            color: rgbaCss(ui.color, '#f8fafc'),
            backgroundColor: ui.bgColor?.[3] > 0.02 ? rgbaCss(ui.bgColor) : 'transparent',
            borderRadius: `${radiusPx}px`,
            fontSize: `${Math.max(10, Math.round(ui.fontSize * rect.scale))}px`,
          }}
          className={`flex items-center px-2 font-semibold tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] ${
            editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'
          }`}
        >
          <span className="truncate">{displayLabel}</span>
          {childNodes}
          {resizeHandlesNode}
        </div>
      );
    }

    if (ui.kind === 'Image') {
      const imgUrl = resolveProjectImage(ui.imageAssetPath);
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={beginDrag}
          style={{
            ...wrapperStyle,
            backgroundColor: rgbaCss(ui.bgColor, 'rgba(15, 23, 42, 0.6)'),
            borderColor: rgbaCss(ui.borderColor, 'rgba(255, 255, 255, 0.14)'),
            borderRadius: `${radiusPx}px`,
          }}
          className={`${isSelected ? 'overflow-visible' : 'overflow-hidden'} border flex items-center justify-center ${
            editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'
          }`}
        >
          {imgUrl ? (
            <img src={imgUrl} alt={ent.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          ) : (
            <span className="text-[10px] font-mono text-white/60 px-1 truncate">{ent.name}</span>
          )}
          {childNodes}
          {resizeHandlesNode}
        </div>
      );
    }

    if (ui.kind === 'ProgressBar') {
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={beginDrag}
          style={wrapperStyle}
          className={editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}
        >
          <GhostProgressBar ui={effectiveUi} scale={rect.scale} />
          {childNodes}
          {resizeHandlesNode}
        </div>
      );
    }

    if (ui.kind === 'RadialProgress') {
      const pct = Math.max(0, Math.min(1, effectiveUi.progress));
      const r = 36;
      const circ = 2 * Math.PI * r;
      const offset = circ * (1 - pct);
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={beginDrag}
          style={{
            ...wrapperStyle,
            backgroundColor: rgbaCss(ui.bgColor, 'rgba(15, 23, 42, 0.72)'),
            borderRadius: '9999px',
          }}
          className={`flex items-center justify-center relative ${
            editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'
          }`}
        >
          <svg viewBox="0 0 88 88" className="w-full h-full -rotate-90">
            <circle
              cx="44"
              cy="44"
              r={r}
              fill="none"
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="8"
            />
            <circle
              cx="44"
              cy="44"
              r={r}
              fill="none"
              stroke={rgbaCss(ui.color, '#34d399')}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={offset}
              className="transition-[stroke-dashoffset] duration-150"
            />
          </svg>
          <span
            style={{ fontSize: `${Math.max(9, Math.round(ui.fontSize * 0.78 * rect.scale))}px` }}
            className="absolute font-mono font-bold text-white"
          >
            {ui.text || `${Math.round(pct * 100)}%`}
          </span>
          {childNodes}
          {resizeHandlesNode}
        </div>
      );
    }

    if (ui.kind === 'DialogueBox') {
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={beginDrag}
          style={wrapperStyle}
          className={editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}
        >
          <TypewriterDialogueBox ui={effectiveUi} scale={rect.scale} />
          {childNodes}
          {resizeHandlesNode}
        </div>
      );
    }

    if (ui.kind === 'Button') {
      const isPressed = pressedId === ent.id;
      return (
        <button
          key={ent.id}
          type="button"
          data-hud-id={ent.id}
          disabled={!editMode && (!interactive || !ui.interactive)}
          onPointerEnter={() => {
            setHoveredId(ent.id);
            const hoverAnim = ui.animations?.find((c) => c.trigger === 'OnHover');
            if (hoverAnim && !editMode) {
              const nowRel = performance.now() / 1000 - mountTimeRef.current;
              animTriggerStartsRef.current[ent.id] = { clipName: hoverAnim.name, startSec: nowRel };
              setAnimClockSec(nowRel);
            }
          }}
          onPointerLeave={() => {
            setHoveredId((cur) => (cur === ent.id ? null : cur));
            setPressedId(null);
          }}
          onPointerDown={(e) => {
            if (editMode) {
              beginDrag(e);
            } else if (interactive && ui.interactive) {
              e.stopPropagation();
              setPressedId(ent.id);
            }
          }}
          onPointerUp={() => setPressedId(null)}
          onClick={(e) => {
            e.stopPropagation();
            if (editMode) {
              onSelectEntity?.(ent.id);
              return;
            }
            if (interactive && ui.interactive) {
              sharedProceduralAudio.playClick();
              const clickAnim = ui.animations?.find((c) => c.trigger === 'OnClick');
              if (clickAnim) {
                const nowRel = performance.now() / 1000 - mountTimeRef.current;
                animTriggerStartsRef.current[ent.id] = { clipName: clickAnim.name, startSec: nowRel };
                setAnimClockSec(nowRel);
              }
              if (ui.onClickScriptMethod) {
                onButtonClick?.(ent.id, ui.onClickScriptMethod);
              }
            }
          }}
          style={{
            ...wrapperStyle,
            backgroundColor: rgbaCss(ui.bgColor, 'rgba(37, 99, 235, 0.92)'),
            color: rgbaCss(ui.color, '#ffffff'),
            borderColor: rgbaCss(ui.borderColor, 'rgba(255, 255, 255, 0.25)'),
            borderRadius: `${radiusPx}px`,
            fontSize: `${Math.max(11, Math.round(ui.fontSize * rect.scale))}px`,
            transform: `${wrapperStyle.transform ? wrapperStyle.transform + ' ' : ''}${isPressed ? 'scale(0.96)' : ''}`.trim() || undefined,
          }}
          className={`pointer-events-auto border font-semibold flex items-center justify-center transition-all shadow-md ${
            editMode
              ? 'cursor-move hover:brightness-110'
              : interactive && ui.interactive
              ? 'hover:brightness-125 cursor-pointer'
              : 'opacity-85 cursor-default'
          }`}
        >
          <span className="truncate px-2">{displayLabel || ent.name}</span>
          {childNodes}
          {resizeHandlesNode}
        </button>
      );
    }

    if (ui.kind === 'Slider') {
      const min = ui.sliderMin ?? 0;
      const max = ui.sliderMax ?? 100;
      const step = ui.sliderStep ?? 1;
      const curVal = runtimeControlState[ent.id]?.slider ?? ui.sliderValue ?? 50;
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={(e) => {
            if (editMode) beginDrag(e);
            else e.stopPropagation();
          }}
          style={{
            ...wrapperStyle,
            backgroundColor: rgbaCss(ui.bgColor, 'rgba(15, 23, 42, 0.84)'),
            borderColor: rgbaCss(ui.borderColor, 'rgba(255,255,255,0.14)'),
            borderRadius: `${radiusPx}px`,
            color: rgbaCss(ui.color, '#f8fafc'),
          }}
          className="pointer-events-auto border px-2 flex items-center gap-2"
        >
          {displayLabel && (
            <span className="text-[10px] truncate shrink-0">{displayLabel}</span>
          )}
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            disabled={editMode || !interactive}
            value={curVal}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              setRuntimeControlState((prev) => ({
                ...prev,
                [ent.id]: { ...prev[ent.id], slider: v },
              }));
              onUiValueChanged?.(ent.id, ui.onValueChangedScriptMethod ?? ui.onClickScriptMethod, v);
            }}
            className="w-full accent-sky-400"
          />
          <span className="font-mono text-[10px] tabular-nums shrink-0">{curVal}</span>
          {resizeHandlesNode}
        </div>
      );
    }

    if (ui.kind === 'Checkbox') {
      const checked = runtimeControlState[ent.id]?.checked ?? Boolean(ui.checked);
      return (
        <label
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={(e) => {
            if (editMode) beginDrag(e);
            else e.stopPropagation();
          }}
          style={{
            ...wrapperStyle,
            backgroundColor: rgbaCss(ui.bgColor, 'rgba(15, 23, 42, 0.82)'),
            borderColor: rgbaCss(ui.borderColor, 'rgba(255,255,255,0.14)'),
            borderRadius: `${radiusPx}px`,
            color: rgbaCss(ui.color, '#f8fafc'),
            fontSize: `${Math.max(10, Math.round(ui.fontSize * rect.scale))}px`,
          }}
          className="pointer-events-auto border px-2 flex items-center gap-2 cursor-pointer"
        >
          <input
            type="checkbox"
            disabled={editMode || !interactive}
            checked={checked}
            onChange={(e) => {
              sharedProceduralAudio.playClick();
              setRuntimeControlState((prev) => ({
                ...prev,
                [ent.id]: { ...prev[ent.id], checked: e.target.checked },
              }));
              onUiValueChanged?.(ent.id, ui.onValueChangedScriptMethod ?? ui.onClickScriptMethod, e.target.checked);
            }}
            className="accent-sky-400"
          />
          <span className="truncate">{displayLabel || ent.name}</span>
          {resizeHandlesNode}
        </label>
      );
    }

    if (ui.kind === 'TextInput') {
      const val = runtimeControlState[ent.id]?.text ?? ui.text ?? '';
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={(e) => {
            if (editMode) beginDrag(e);
            else e.stopPropagation();
          }}
          style={{
            ...wrapperStyle,
            backgroundColor: rgbaCss(ui.bgColor, 'rgba(9, 9, 11, 0.9)'),
            borderColor: rgbaCss(ui.borderColor, 'rgba(255,255,255,0.2)'),
            borderRadius: `${radiusPx}px`,
          }}
          className="pointer-events-auto border px-2 flex items-center"
        >
          <input
            type="text"
            readOnly={editMode || !interactive}
            placeholder={ui.placeholder ?? 'Enter text...'}
            value={val}
            onChange={(e) => {
              const txt = e.target.value;
              setRuntimeControlState((prev) => ({
                ...prev,
                [ent.id]: { ...prev[ent.id], text: txt },
              }));
              onUiValueChanged?.(ent.id, ui.onValueChangedScriptMethod ?? ui.onClickScriptMethod, txt);
            }}
            style={{
              color: rgbaCss(ui.color, '#f8fafc'),
              fontSize: `${Math.max(10, Math.round(ui.fontSize * rect.scale))}px`,
            }}
            className="w-full bg-transparent outline-none"
          />
          {resizeHandlesNode}
        </div>
      );
    }

    return null;
  };

  return (
    <div
      ref={containerRef}
      data-testid="hud-canvas-overlay"
      className="pointer-events-none absolute inset-0 overflow-hidden z-10"
    >
      {/* Safe Viewport Container (inset clear of floating Hierarchy, Inspector, and Bottom Dock) */}
      <div
        ref={safeContainerRef}
        data-testid="hud-safe-viewport"
        style={{
          top: `${safeTop}px`,
          left: `${safeLeft}px`,
          right: `${safeRight}px`,
          bottom: `${safeBottom}px`,
          border: editMode && uiEditorActive ? '1px dashed rgba(56, 189, 248, 0.35)' : undefined,
        }}
        className="pointer-events-none absolute overflow-hidden z-10"
      >
        {/* Direct In-Viewport UI Editor Floating Bar & Anchor Pin Gizmo */}
        {editMode && uiEditorActive && (
          <div
            data-testid="viewport-ui-editor-bar"
            data-ui-capture="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute top-1.5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 px-2 py-1 bg-zinc-950/95 border border-sky-500/40 rounded-md text-[10px] font-medium text-zinc-200 shadow-lg"
          >
            <span className="text-sky-400 font-semibold pr-1.5 border-r border-white/10 whitespace-nowrap">
              UI Editor
            </span>
            {(
              [
                { kind: 'Panel', label: '+ Panel' },
                { kind: 'FlexContainer', label: '+ Layout' },
                { kind: 'Text', label: '+ Text' },
                { kind: 'Image', label: '+ Image' },
                { kind: 'Button', label: '+ Button' },
                { kind: 'Slider', label: '+ Slider' },
                { kind: 'WorldCanvas', label: '+ World3D' },
              ] as const
            ).map((item) => (
              <button
                key={item.kind}
                type="button"
                onClick={() => onCreateUiWidget?.(item.kind)}
                className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-sky-500/25 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {item.label}
              </button>
            ))}
            {onToggleUiEditor && (
              <button
                type="button"
                onClick={onToggleUiEditor}
                className="ml-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 whitespace-nowrap shrink-0"
              >
                Done
              </button>
            )}
          </div>
        )}

        {/* Snap Guide Lines while dragging */}
        {editMode && snapGuides.x !== null && (
          <div
            style={{ left: `${snapGuides.x}px` }}
            className="pointer-events-none absolute inset-y-0 w-px bg-cyan-400/80 z-30"
          />
        )}
        {editMode && snapGuides.y !== null && (
          <div
            style={{ top: `${snapGuides.y}px` }}
            className="pointer-events-none absolute inset-x-0 h-px bg-cyan-400/80 z-30"
          />
        )}

        {/* Selected Element 9-Anchor Pin & Tether Indicator */}
        {editMode &&
          (() => {
            const selEnt = selectedId ? entities.find((e) => e.id === selectedId && e.active && e.uiElement?.enabled) : null;
            if (!selEnt?.uiElement) return null;
            const parentEnt = selEnt.parentId ? entities.find((e) => e.id === selEnt.parentId && e.active && e.uiElement?.enabled) : null;
            const parentRect = parentEnt?.uiElement
              ? computeUiElementRect(parentEnt.uiElement, safeSize.w, safeSize.h)
              : { left: 0, top: 0, width: safeSize.w, height: safeSize.h, scale: 1 };
            const pin = computeUiAnchorPinPoint(selEnt.uiElement.anchor, parentRect.width, parentRect.height);
            const elRect = computeUiElementRect(selEnt.uiElement, parentRect.width, parentRect.height);
            const pinX = parentRect.left + pin[0];
            const pinY = parentRect.top + pin[1];
            const elCx = parentRect.left + elRect.left + elRect.width * 0.5;
            const elCy = parentRect.top + elRect.top + elRect.height * 0.5;
            return (
              <svg className="pointer-events-none absolute inset-0 w-full h-full z-30">
                <line
                  x1={pinX}
                  y1={pinY}
                  x2={elCx}
                  y2={elCy}
                  stroke="#38bdf8"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  opacity="0.7"
                />
                <circle cx={pinX} cy={pinY} r="4" fill="#38bdf8" stroke="#09090b" strokeWidth="1.5" />
              </svg>
            );
          })()}

        {canvasGroups
          .filter((group) => !(group.renderMode === 'WorldSpace' && group.canvasEntity))
          .map((group, idx) => {
            const key = group.canvasEntity?.id ?? `loose_${idx}`;
            return (
              <div
                key={key}
                style={{ zIndex: 10 + group.sortOrder }}
                className="absolute inset-0 pointer-events-none"
              >
                {group.rootElements.map((el) =>
                  renderElementTree(
                    el,
                    safeSize.w,
                    safeSize.h,
                    group.referenceResolution,
                    group.scaleMode,
                  ),
                )}
              </div>
            );
          })}

        {/* Interactive Play Mode Tactical Reticle & Physics Rig Bar */}
        {playHud?.active && (
          <>
            {/* Center Dynamic Reticle */}
            <div
              data-testid="play-reticle"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-2"
            >
              <div
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all duration-100 ${
                  playHud.grabbedEntityName
                    ? 'border-amber-400 scale-125 bg-amber-400/15'
                    : playHud.hoverTargetName
                    ? 'border-orange-400 scale-110'
                    : 'border-sky-400/75'
                }`}
              >
                <div
                  className={`w-1 h-1 rounded-full ${
                    playHud.grabbedEntityName || playHud.hoverTargetName
                      ? 'bg-amber-400'
                      : 'bg-sky-300'
                  }`}
                />
              </div>
              {(playHud.grabbedEntityName || playHud.interactPrompt || playHud.hoverTargetName) && (
                <div className="px-2 py-0.5 bg-slate-950/90 border border-white/15 rounded text-[10px] font-mono text-amber-200 whitespace-nowrap">
                  {playHud.grabbedEntityName
                    ? `Holding: ${playHud.grabbedEntityName} (${playHud.holdDistance.toFixed(1)}m) · LMB Throw · E Drop`
                    : playHud.interactPrompt
                    ? playHud.interactPrompt
                    : `[E] Grab ${playHud.hoverTargetName}`}
                </div>
              )}
            </div>

            {playHud.activeDialogue && (
              <div
                data-testid="play-dialogue-banner"
                className="pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 max-w-md px-3 py-1.5 bg-slate-950/95 border border-sky-500/40 rounded text-xs text-zinc-100 shadow-lg text-center"
              >
                {playHud.activeDialogue}
              </div>
            )}

            {/* Bottom Tactical Weapon, Stats & Flashlight Dock (opaque dark panel, no backdrop-blur over WebGL) */}
            <div
              data-testid="play-weapon-dock"
              data-ui-capture="true"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto absolute bottom-1.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2 py-1 bg-slate-950/92 border border-white/15 rounded-md text-[10px] font-mono text-zinc-200 shadow-xl"
            >
              {typeof playHud.playerHp === 'number' && typeof playHud.playerMaxHp === 'number' && (
                <div className="flex items-center gap-1.5 border-r border-white/10 pr-1.5 tabular-nums whitespace-nowrap">
                  <span className={playHud.playerHp / Math.max(1, playHud.playerMaxHp) > 0.35 ? 'text-emerald-400' : 'text-rose-400'}>
                    HP {Math.round(playHud.playerHp)}/{Math.round(playHud.playerMaxHp)}
                  </span>
                  {typeof playHud.playerScore === 'number' && playHud.playerScore > 0 && (
                    <span className="text-amber-300">Score {playHud.playerScore}</span>
                  )}
                  {typeof playHud.inventoryCount === 'number' && playHud.inventoryCount > 0 && (
                    <span className="text-sky-300">Bag {playHud.inventoryCount}</span>
                  )}
                </div>
              )}
              <div className="flex items-center gap-1 border-r border-white/10 pr-1.5">
                {(
                  [
                    { id: 'HeavyIron', label: '1: Iron' },
                    { id: 'BouncyRubber', label: '2: Bouncy' },
                    { id: 'PlasmaOrb', label: '3: Plasma' },
                  ] as const
                ).map((ammo) => (
                  <button
                    key={ammo.id}
                    type="button"
                    onClick={() => onSelectAmmo?.(ammo.id)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors whitespace-nowrap ${
                      playHud.activeAmmo === ammo.id
                        ? 'bg-sky-600 text-white'
                        : 'bg-white/5 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {ammo.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onToggleFlashlight?.()}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  playHud.flashlightOn
                    ? 'bg-amber-500/90 text-slate-950'
                    : 'bg-white/5 text-zinc-400 hover:text-white'
                }`}
              >
                [F] Light {playHud.flashlightOn ? 'ON' : 'OFF'}
              </button>
              <div className="text-[10px] text-zinc-400 pl-1 border-l border-white/10 tabular-nums whitespace-nowrap">
                Shots {playHud.shotsFired} · Hits {playHud.impactsTriggered}
              </div>
            </div>
          </>
        )}
      </div>

      {/* World-Space UI Canvases (projected via full WebGL viewport matrix with 3D scale & billboard modes) */}
      {canvasGroups.map((group, idx) => {
        if (group.renderMode !== 'WorldSpace' || !group.canvasEntity) return null;
        const key = group.canvasEntity.id ?? `world_${idx}`;
        if (!viewProjMatrix || viewProjMatrix.length < 16) return null;
        const worldOrigin: Vec3 = [
          group.canvasEntity.transform.position[0],
          group.canvasEntity.transform.position[1] + 1.8,
          group.canvasEntity.transform.position[2],
        ];
        const proj = projectWorldPointToViewport(
          worldOrigin,
          viewProjMatrix,
          containerSize.w,
          containerSize.h,
        );
        if (!proj.visible) return null;
        const canvasComp = group.canvasEntity.uiCanvas;
        const wSize = canvasComp?.worldSize ?? [260, 120];
        const worldScale = (canvasComp?.worldScale ?? 1) * proj.distanceScale;
        const rotY = canvasComp?.billboardMode === 'Fixed3D' ? group.canvasEntity.transform.rotation[1] : 0;
        const rotX = canvasComp?.billboardMode === 'Fixed3D' ? group.canvasEntity.transform.rotation[0] : 0;
        const isWorldSelected = editMode && selectedId === group.canvasEntity.id;
        return (
          <div
            key={key}
            data-world-canvas-id={group.canvasEntity.id}
            style={{
              zIndex: 10 + group.sortOrder,
              left: `${Math.round(proj.screenX)}px`,
              top: `${Math.round(proj.screenY)}px`,
              width: `${wSize[0]}px`,
              height: `${wSize[1]}px`,
              transform: `translate(-50%, -100%) perspective(900px) rotateX(${rotX.toFixed(1)}deg) rotateY(${rotY.toFixed(1)}deg) scale(${worldScale.toFixed(3)})`,
              transformOrigin: 'bottom center',
              outline: isWorldSelected ? '1.5px dashed #38bdf8' : editMode ? '1px dashed rgba(56,189,248,0.35)' : undefined,
            }}
            className="absolute pointer-events-none"
          >
            {group.rootElements.map((el) =>
              renderElementTree(el, wSize[0], wSize[1], wSize, 'ConstantPixelSize'),
            )}
          </div>
        );
      })}

      {/* Floating Damage & Impact Popups in World Space */}
      {floatingPopups.length > 0 &&
        viewProjMatrix &&
        viewProjMatrix.length >= 16 &&
        floatingPopups.map((p) => {
          const riseY = p.ageSec * 1.45;
          const proj = projectWorldPointToViewport(
            [p.worldPos[0], p.worldPos[1] + riseY, p.worldPos[2]],
            viewProjMatrix,
            containerSize.w,
            containerSize.h,
          );
          if (!proj.visible) return null;
          const alpha = Math.max(0, 1 - p.ageSec / Math.max(0.1, p.durationSec));
          return (
            <div
              key={p.id}
              style={{
                left: `${Math.round(proj.screenX)}px`,
                top: `${Math.round(proj.screenY)}px`,
                opacity: alpha,
                color: p.color,
                transform: 'translate(-50%, -50%)',
              }}
              className="pointer-events-none absolute z-30 font-mono text-sm font-extrabold drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]"
            >
              {p.text}
            </div>
          );
        })}

      {/* Responsive Device Frame & Safe-Area Inset Guides (#28) */}
      {(devicePreviewPreset !== 'Desktop' || safeAreaPreview) && (
        <div
          data-testid="device-safe-area-preview"
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
        >
          <div
            style={{
              width:
                devicePreviewPreset === 'Phone19x9'
                  ? '360px'
                  : devicePreviewPreset === 'Tablet4x3'
                  ? '720px'
                  : '92%',
              height:
                devicePreviewPreset === 'Phone19x9'
                  ? '640px'
                  : devicePreviewPreset === 'Tablet4x3'
                  ? '540px'
                  : '88%',
              maxWidth: '94%',
              maxHeight: '90%',
            }}
            className="relative border-2 border-sky-400/75 rounded-lg"
          >
            <div className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-slate-950/90 border border-sky-500/40 text-[10px] font-mono text-sky-300">
              {devicePreviewPreset} {safeAreaPreview ? '· Safe Area' : ''}
            </div>
            {safeAreaPreview && (
              <div className="absolute inset-x-4 inset-y-6 border border-dashed border-amber-400/70 rounded">
                <div className="mx-auto mt-1 h-2 w-20 rounded bg-amber-400/35" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Touch Virtual Controls (#5) */}
      {showTouchControls && interactive && (
        <div
          data-testid="touch-virtual-controls"
          data-ui-capture="true"
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-none absolute inset-x-4 bottom-12 z-30 flex items-end justify-between"
        >
          <div className="pointer-events-auto grid grid-cols-3 gap-1 bg-slate-950/85 border border-white/15 p-1.5 rounded-md">
            <div />
            <button
              type="button"
              onPointerDown={() => onVirtualMove?.([0, 1])}
              onPointerUp={() => onVirtualMove?.([0, 0])}
              onPointerLeave={() => onVirtualMove?.([0, 0])}
              className="w-8 h-8 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-100"
            >
              W
            </button>
            <div />
            <button
              type="button"
              onPointerDown={() => onVirtualMove?.([-1, 0])}
              onPointerUp={() => onVirtualMove?.([0, 0])}
              onPointerLeave={() => onVirtualMove?.([0, 0])}
              className="w-8 h-8 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-100"
            >
              A
            </button>
            <button
              type="button"
              onPointerDown={() => onVirtualMove?.([0, -1])}
              onPointerUp={() => onVirtualMove?.([0, 0])}
              onPointerLeave={() => onVirtualMove?.([0, 0])}
              className="w-8 h-8 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-100"
            >
              S
            </button>
            <button
              type="button"
              onPointerDown={() => onVirtualMove?.([1, 0])}
              onPointerUp={() => onVirtualMove?.([0, 0])}
              onPointerLeave={() => onVirtualMove?.([0, 0])}
              className="w-8 h-8 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-100"
            >
              D
            </button>
          </div>
          <button
            type="button"
            onPointerDown={() => onVirtualJump?.()}
            className="pointer-events-auto px-4 py-3 rounded-md bg-sky-600/90 hover:bg-sky-500 border border-sky-300/40 text-xs font-bold text-white shadow-lg"
          >
            JUMP
          </button>
        </div>
      )}
    </div>
  );
};
