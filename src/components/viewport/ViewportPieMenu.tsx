import React from 'react';
import {
  Box,
  Circle,
  Compass,
  Eye,
  Lightbulb,
  Move,
  Paintbrush,
  RotateCw,
  Scale,
  Spline,
  Sun,
  X,
} from 'lucide-react';
import type { GizmoOperation } from '../../engine/core/types';
import type { EntityCreationPreset } from '../../engine/scene/sceneOps';

interface ViewportPieMenuProps {
  open: boolean;
  position: { x: number; y: number };
  hasSelection: boolean;
  sculptActive: boolean;
  splineActive: boolean;
  onClose: () => void;
  onSpawnPreset: (preset: EntityCreationPreset) => void;
  onChangeGizmo: (op: GizmoOperation) => void;
  onDropToSurface: () => void;
  onToggleIsolate: () => void;
  onToggleSculpt: () => void;
  onToggleSpline: () => void;
}

export const ViewportPieMenu: React.FC<ViewportPieMenuProps> = ({
  open,
  position,
  hasSelection,
  sculptActive,
  splineActive,
  onClose,
  onSpawnPreset,
  onChangeGizmo,
  onDropToSurface,
  onToggleIsolate,
  onToggleSculpt,
  onToggleSpline,
}) => {
  if (!open) return null;

  const cx = Math.max(150, Math.min(typeof window !== 'undefined' ? window.innerWidth - 150 : 600, position.x));
  const cy = Math.max(150, Math.min(typeof window !== 'undefined' ? window.innerHeight - 150 : 400, position.y));

  const slices = [
    { label: 'Cube', icon: Box, angleDeg: -90, action: () => onSpawnPreset('Cube') },
    { label: 'Sphere', icon: Circle, angleDeg: -45, action: () => onSpawnPreset('Sphere') },
    { label: 'Light', icon: Lightbulb, angleDeg: 0, action: () => onSpawnPreset('PointLight') },
    { label: 'Move', icon: Move, angleDeg: 45, action: () => onChangeGizmo('translate') },
    { label: 'Rotate', icon: RotateCw, angleDeg: 90, action: () => onChangeGizmo('rotate') },
    { label: 'Scale', icon: Scale, angleDeg: 135, action: () => onChangeGizmo('scale') },
    {
      label: sculptActive ? 'Sculpt On' : 'Sculpt',
      icon: Paintbrush,
      angleDeg: 180,
      action: onToggleSculpt,
    },
    {
      label: splineActive ? 'Spline On' : 'Spline',
      icon: Spline,
      angleDeg: -135,
      action: onToggleSpline,
    },
  ];

  const radius = 92;

  return (
    <div
      data-testid="viewport-pie-menu"
      data-ui-capture="true"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/25"
    >
      <div
        style={{ left: `${cx}px`, top: `${cy}px` }}
        className="fixed -translate-x-1/2 -translate-y-1/2 w-60 h-60 pointer-events-none"
      >
        {slices.map((item) => {
          const Icon = item.icon;
          const rad = (item.angleDeg * Math.PI) / 180;
          const ox = Math.cos(rad) * radius;
          const oy = Math.sin(rad) * radius;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                item.action();
                onClose();
              }}
              style={{
                left: `calc(50% + ${ox}px)`,
                top: `calc(50% + ${oy}px)`,
              }}
              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-[3px] bg-[#1e1e22] hover:bg-[var(--orvex-accent,#0e76d8)] border border-white/[0.14] hover:border-transparent text-[11px] font-medium text-zinc-100 shadow-xl flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Icon className="w-3.5 h-3.5 text-zinc-300" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}

        <div className="pointer-events-auto absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1">
          {hasSelection && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  onDropToSurface();
                  onClose();
                }}
                title="Drop selected to surface"
                className="px-2 py-1 rounded-[3px] bg-[#26262b] hover:bg-[#323239] border border-white/[0.12] text-[10px] text-zinc-200 flex items-center gap-1 whitespace-nowrap"
              >
                <Compass className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                <span>Drop</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleIsolate();
                  onClose();
                }}
                title="Isolate selected"
                className="px-2 py-1 rounded-[3px] bg-[#26262b] hover:bg-[#323239] border border-white/[0.12] text-[10px] text-zinc-200 flex items-center gap-1 whitespace-nowrap"
              >
                <Eye className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                <span>Iso</span>
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Pie Menu"
            className="w-7 h-7 rounded-full bg-[#26262b] hover:bg-[#323239] border border-white/[0.14] flex items-center justify-center text-zinc-300"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
