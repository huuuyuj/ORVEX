import React, { useEffect, useRef, useState } from 'react';
import {
  FloatingDamagePopup,
  buildUiCanvasGroups,
  computeUiElementRect,
  getUiElementChildren,
  projectWorldPointToViewport,
} from '../engine/uiLayout';
import { sharedProceduralAudio } from '../engine/proceduralAudio';
import type { ProjectileAmmoKind } from '../engine/playerPhysicsRig';
import type { EntityData, UIElementComponent, Vec3, Vec4 } from '../engine/types';

export interface PlayModeHudSnapshot {
  active: boolean;
  grabbedEntityName: string | null;
  hoverTargetName: string | null;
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
  selectedId?: string | null;
  viewProjMatrix?: number[] | null;
  floatingPopups?: FloatingDamagePopup[];
  playHud?: PlayModeHudSnapshot | null;
  safeInsets?: { top: number; left: number; right: number; bottom: number };
  onSelectAmmo?: (kind: ProjectileAmmoKind) => void;
  onToggleFlashlight?: () => void;
  onSelectEntity?: (entityId: string) => void;
  onUpdateUiElementOffset?: (entityId: string, nextOffset: [number, number]) => void;
  onButtonClick?: (entityId: string, methodName: string) => void;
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
      className="w-full h-full border p-3 flex flex-col justify-start gap-1 shadow-xl backdrop-blur-sm overflow-hidden"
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
        {charCount < fullText.length && <span className="animate-pulse text-sky-400">▌</span>}
      </div>
    </div>
  );
};

export const HUDCanvasOverlay: React.FC<HUDCanvasOverlayProps> = ({
  entities,
  visible,
  interactive,
  editMode = false,
  selectedId = null,
  viewProjMatrix = null,
  floatingPopups = [],
  playHud = null,
  safeInsets,
  onSelectAmmo,
  onToggleFlashlight,
  onSelectEntity,
  onUpdateUiElementOffset,
  onButtonClick,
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
  ) => {
    if (!editMode || !ent.uiElement) return;
    e.stopPropagation();
    onSelectEntity?.(ent.id);
    if (!onUpdateUiElementOffset) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const origOffset = [...ent.uiElement.offset] as [number, number];
    const anchor = ent.uiElement.anchor;
    const signX =
      anchor === 'TopRight' || anchor === 'CenterRight' || anchor === 'BottomRight' ? -1 : 1;
    const signY =
      anchor === 'BottomLeft' || anchor === 'BottomCenter' || anchor === 'BottomRight' ? -1 : 1;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / Math.max(0.45, scale);
      const dy = (ev.clientY - startY) / Math.max(0.45, scale);
      onUpdateUiElementOffset(ent.id, [
        Math.round(origOffset[0] + dx * signX),
        Math.round(origOffset[1] + dy * signY),
      ]);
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
  ): React.ReactNode => {
    const ui = ent.uiElement;
    if (!ui || !ui.enabled) return null;

    const rect = computeUiElementRect(ui, parentWidth, parentHeight, refRes, scaleMode);
    const children = getUiElementChildren(entities, ent.id);
    const isSelected = editMode && selectedId === ent.id;
    const radiusPx = Math.round((ui.borderRadius ?? 6) * rect.scale);

    const wrapperStyle: React.CSSProperties = {
      position: 'absolute',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      opacity: ui.opacity ?? 1,
      zIndex: ui.zIndex ?? 0,
      outline: isSelected ? '1.5px dashed #38bdf8' : undefined,
      outlineOffset: isSelected ? '2px' : undefined,
    };

    const childNodes = children.map((child) =>
      renderElementTree(child, rect.width, rect.height, refRes, scaleMode),
    );

    if (ui.kind === 'Panel') {
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={(e) => startEditDrag(e, ent, rect.scale)}
          style={{
            ...wrapperStyle,
            backgroundColor: rgbaCss(ui.bgColor, 'rgba(15, 23, 42, 0.82)'),
            borderColor: rgbaCss(ui.borderColor, 'rgba(255, 255, 255, 0.12)'),
            borderRadius: `${radiusPx}px`,
          }}
          className={`border backdrop-blur-xs ${editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}`}
        >
          {childNodes}
        </div>
      );
    }

    if (ui.kind === 'Text') {
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={(e) => startEditDrag(e, ent, rect.scale)}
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
          <span className="truncate">{ui.text}</span>
          {childNodes}
        </div>
      );
    }

    if (ui.kind === 'Image') {
      const imgUrl = resolveProjectImage(ui.imageAssetPath);
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={(e) => startEditDrag(e, ent, rect.scale)}
          style={{
            ...wrapperStyle,
            backgroundColor: rgbaCss(ui.bgColor, 'rgba(15, 23, 42, 0.6)'),
            borderColor: rgbaCss(ui.borderColor, 'rgba(255, 255, 255, 0.14)'),
            borderRadius: `${radiusPx}px`,
          }}
          className={`overflow-hidden border flex items-center justify-center ${
            editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'
          }`}
        >
          {imgUrl ? (
            <img src={imgUrl} alt={ent.name} className="w-full h-full object-cover" />
          ) : (
            <span className="text-[10px] font-mono text-white/60 px-1 truncate">{ent.name}</span>
          )}
          {childNodes}
        </div>
      );
    }

    if (ui.kind === 'ProgressBar') {
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={(e) => startEditDrag(e, ent, rect.scale)}
          style={wrapperStyle}
          className={editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}
        >
          <GhostProgressBar ui={ui} scale={rect.scale} />
          {childNodes}
        </div>
      );
    }

    if (ui.kind === 'RadialProgress') {
      const pct = Math.max(0, Math.min(1, ui.progress));
      const r = 36;
      const circ = 2 * Math.PI * r;
      const offset = circ * (1 - pct);
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={(e) => startEditDrag(e, ent, rect.scale)}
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
        </div>
      );
    }

    if (ui.kind === 'DialogueBox') {
      return (
        <div
          key={ent.id}
          data-hud-id={ent.id}
          onPointerDown={(e) => startEditDrag(e, ent, rect.scale)}
          style={wrapperStyle}
          className={editMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}
        >
          <TypewriterDialogueBox ui={ui} scale={rect.scale} />
          {childNodes}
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
          onPointerDown={(e) => {
            if (editMode) {
              startEditDrag(e, ent, rect.scale);
            } else if (interactive && ui.interactive) {
              e.stopPropagation();
              setPressedId(ent.id);
            }
          }}
          onPointerUp={() => setPressedId(null)}
          onPointerLeave={() => setPressedId(null)}
          onClick={(e) => {
            e.stopPropagation();
            if (editMode) {
              onSelectEntity?.(ent.id);
              return;
            }
            if (interactive && ui.interactive) {
              sharedProceduralAudio.playClick();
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
            transform: isPressed ? 'scale(0.96)' : undefined,
          }}
          className={`pointer-events-auto border font-semibold flex items-center justify-center transition-all shadow-md ${
            editMode
              ? 'cursor-move hover:brightness-110'
              : interactive && ui.interactive
              ? 'hover:brightness-125 cursor-pointer'
              : 'opacity-85 cursor-default'
          }`}
        >
          <span className="truncate px-2">{ui.text || ent.name}</span>
          {childNodes}
        </button>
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
        }}
        className="pointer-events-none absolute overflow-hidden z-10"
      >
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
              {(playHud.grabbedEntityName || playHud.hoverTargetName) && (
                <div className="px-2 py-0.5 bg-slate-950/80 border border-white/15 rounded text-[10px] font-mono text-amber-200 whitespace-nowrap">
                  {playHud.grabbedEntityName
                    ? `Holding: ${playHud.grabbedEntityName} (${playHud.holdDistance.toFixed(1)}m) · LMB Throw · E Drop`
                    : `[E] Grab ${playHud.hoverTargetName}`}
                </div>
              )}
            </div>

            {/* Bottom-Right Tactical Weapon & Flashlight Dock */}
            <div
              data-testid="play-weapon-dock"
              data-ui-capture="true"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto absolute bottom-1.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2 py-1 bg-slate-950/85 backdrop-blur-md border border-white/15 rounded-md text-[10px] font-mono text-zinc-200 shadow-xl"
            >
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

      {/* World-Space UI Canvases (projected via full WebGL viewport matrix) */}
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
        const worldScale = (group.canvasEntity.uiCanvas?.worldScale ?? 1) * proj.distanceScale;
        return (
          <div
            key={key}
            style={{
              zIndex: 10 + group.sortOrder,
              left: `${Math.round(proj.screenX)}px`,
              top: `${Math.round(proj.screenY)}px`,
              width: '260px',
              height: '120px',
              transform: `translate(-50%, -100%) scale(${worldScale.toFixed(3)})`,
              transformOrigin: 'bottom center',
            }}
            className="absolute pointer-events-none"
          >
            {group.rootElements.map((el) =>
              renderElementTree(el, 260, 120, [260, 120], 'ConstantPixelSize'),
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
    </div>
  );
};
