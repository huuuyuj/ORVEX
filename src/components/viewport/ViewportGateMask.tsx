import React, { useEffect, useRef, useState } from 'react';

export type GateMaskPreset = 'Off' | '2.39:1' | '16:9' | '9:16' | '1:1';
export type GateGuidePreset = 'None' | 'Thirds' | 'Golden' | 'Crosshair';

export const GATE_MASK_OPTIONS: readonly GateMaskPreset[] = ['Off', '2.39:1', '16:9', '9:16', '1:1'];
export const GATE_GUIDE_OPTIONS: readonly GateGuidePreset[] = ['None', 'Thirds', 'Golden', 'Crosshair'];

function presetToAspect(preset: GateMaskPreset): number | null {
  switch (preset) {
    case '2.39:1':
      return 2.39;
    case '16:9':
      return 16 / 9;
    case '9:16':
      return 9 / 16;
    case '1:1':
      return 1;
    default:
      return null;
  }
}

interface ViewportGateMaskProps {
  preset: GateMaskPreset;
  guide: GateGuidePreset;
}

export const ViewportGateMask: React.FC<ViewportGateMaskProps> = ({ preset, guide }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });

  useEffect(() => {
    const el = ref.current;
    if (!el || (preset === 'Off' && guide === 'None')) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [preset, guide]);

  if (preset === 'Off' && guide === 'None') return null;

  const targetAspect = presetToAspect(preset);
  let gateW = size.w;
  let gateH = size.h;
  if (targetAspect !== null) {
    const padScale = 0.92;
    const availW = size.w * padScale;
    const availH = size.h * padScale;
    if (availW / availH > targetAspect) {
      gateH = availH;
      gateW = gateH * targetAspect;
    } else {
      gateW = availW;
      gateH = gateW / targetAspect;
    }
  }
  const gx = (size.w - gateW) / 2;
  const gy = (size.h - gateH) / 2;
  const phiA = 0.381966;
  const phiB = 1 - phiA;

  return (
    <div
      ref={ref}
      data-testid="viewport-gate-mask"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      <svg width={size.w} height={size.h} className="block w-full h-full">
        {targetAspect !== null && (
          <>
            {/* Matte Letterbox / Pillarbox */}
            <rect x={0} y={0} width={size.w} height={gy} fill="rgba(0,0,0,0.62)" />
            <rect x={0} y={gy + gateH} width={size.w} height={Math.max(0, size.h - gy - gateH)} fill="rgba(0,0,0,0.62)" />
            <rect x={0} y={gy} width={gx} height={gateH} fill="rgba(0,0,0,0.62)" />
            <rect x={gx + gateW} y={gy} width={Math.max(0, size.w - gx - gateW)} height={gateH} fill="rgba(0,0,0,0.62)" />
            {/* Gate Border */}
            <rect
              x={gx + 0.5}
              y={gy + 0.5}
              width={Math.max(0, gateW - 1)}
              height={Math.max(0, gateH - 1)}
              fill="none"
              stroke="rgba(244,244,245,0.65)"
              strokeWidth={1}
            />
            <text
              x={gx + 8}
              y={gy + 16}
              fill="rgba(244,244,245,0.75)"
              fontSize={10}
              className="font-mono"
            >
              {preset}
            </text>
          </>
        )}

        {guide === 'Thirds' && (
          <g stroke="rgba(255,255,255,0.34)" strokeWidth={1}>
            <line x1={gx + gateW / 3} y1={gy} x2={gx + gateW / 3} y2={gy + gateH} />
            <line x1={gx + (gateW * 2) / 3} y1={gy} x2={gx + (gateW * 2) / 3} y2={gy + gateH} />
            <line x1={gx} y1={gy + gateH / 3} x2={gx + gateW} y2={gy + gateH / 3} />
            <line x1={gx} y1={gy + (gateH * 2) / 3} x2={gx + gateW} y2={gy + (gateH * 2) / 3} />
          </g>
        )}

        {guide === 'Golden' && (
          <g stroke="rgba(251,191,36,0.38)" strokeWidth={1} strokeDasharray="4 3">
            <line x1={gx + gateW * phiA} y1={gy} x2={gx + gateW * phiA} y2={gy + gateH} />
            <line x1={gx + gateW * phiB} y1={gy} x2={gx + gateW * phiB} y2={gy + gateH} />
            <line x1={gx} y1={gy + gateH * phiA} x2={gx + gateW} y2={gy + gateH * phiA} />
            <line x1={gx} y1={gy + gateH * phiB} x2={gx + gateW} y2={gy + gateH * phiB} />
          </g>
        )}

        {guide === 'Crosshair' && (
          <g stroke="rgba(56,189,248,0.6)" strokeWidth={1}>
            <line x1={gx + gateW / 2 - 14} y1={gy + gateH / 2} x2={gx + gateW / 2 - 4} y2={gy + gateH / 2} />
            <line x1={gx + gateW / 2 + 4} y1={gy + gateH / 2} x2={gx + gateW / 2 + 14} y2={gy + gateH / 2} />
            <line x1={gx + gateW / 2} y1={gy + gateH / 2 - 14} x2={gx + gateW / 2} y2={gy + gateH / 2 - 4} />
            <line x1={gx + gateW / 2} y1={gy + gateH / 2 + 4} x2={gx + gateW / 2} y2={gy + gateH / 2 + 14} />
          </g>
        )}
      </svg>
    </div>
  );
};
