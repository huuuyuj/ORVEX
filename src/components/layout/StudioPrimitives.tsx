import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';

interface DockPanelHeaderProps {
  icon?: React.ReactNode;
  title: string;
  meta?: string;
  actions?: React.ReactNode;
  className?: string;
}

/**
 * Compact 28px UE5/Unity docked panel title strip.
 */
export const DockPanelHeader: React.FC<DockPanelHeaderProps> = ({
  icon,
  title,
  meta,
  actions,
  className = '',
}) => (
  <div
    className={`h-7 px-2.5 bg-[#26262b] border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0 select-none ${className}`}
  >
    <div className="flex items-center gap-1.5 min-w-0">
      {icon && <span className="text-zinc-400 shrink-0">{icon}</span>}
      <span className="text-[11px] font-semibold tracking-[0.01em] text-[#ececef] truncate whitespace-nowrap">
        {title}
      </span>
      {meta && (
        <span className="text-[10px] font-mono tabular-nums text-zinc-500 whitespace-nowrap shrink-0">
          {meta}
        </span>
      )}
    </div>
    {actions && <div className="flex items-center gap-1 shrink-0">{actions}</div>}
  </div>
);

interface CollapsibleRibbonProps {
  title: string;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * UE5 Details-style collapsible category ribbon with flat recessed surface contrast.
 */
export const CollapsibleRibbon: React.FC<CollapsibleRibbonProps> = ({
  title,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
  leading,
  trailing,
  children,
  className = '',
}) => {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen ?? internalOpen;
  const toggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <section className={`border-b border-white/[0.06] ${className}`}>
      <div className="h-[26px] px-2 bg-[#25252a] hover:bg-[#2b2b31] transition-colors flex items-center justify-between gap-1.5 select-none">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={toggle}
            aria-expanded={isOpen}
            className="flex items-center gap-1 min-w-0 text-left text-[11px] font-semibold text-[#e4e4e7] hover:text-white"
          >
            {isOpen ? (
              <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate whitespace-nowrap">{title}</span>
          </button>
          {leading}
        </div>
        {trailing && <div className="flex items-center gap-1 shrink-0">{trailing}</div>}
      </div>
      {isOpen && <div className="px-2.5 py-2 bg-[#1e1e22] space-y-2">{children}</div>}
    </section>
  );
};

interface PropertyRowProps {
  label: string;
  children: React.ReactNode;
  onReset?: () => void;
  resetDisabled?: boolean;
  resetTitle?: string;
  alignTop?: boolean;
}

/**
 * UE5 2-column property row (36% label | 64% input) with optional revert arrow.
 */
export const PropertyRow: React.FC<PropertyRowProps> = ({
  label,
  children,
  onReset,
  resetDisabled,
  resetTitle = 'Reset to default',
  alignTop = false,
}) => (
  <div
    className={`grid grid-cols-[minmax(82px,38%)_minmax(0,1fr)] gap-2 ${
      alignTop ? 'items-start' : 'items-center'
    } min-h-[22px]`}
  >
    <span className="text-[11px] text-[#a1a1aa] truncate whitespace-nowrap" title={label}>
      {label}
    </span>
    <div className="flex items-center gap-1 min-w-0">
      <div className="flex-1 min-w-0">{children}</div>
      {onReset && (
        <button
          type="button"
          disabled={resetDisabled}
          onClick={onReset}
          title={resetTitle}
          aria-label={resetTitle}
          className="w-4 h-4 flex items-center justify-center rounded-sm text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.08] disabled:opacity-25 shrink-0 transition-colors"
        >
          <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
        </button>
      )}
    </div>
  </div>
);

interface ScrubAxisInputProps {
  axis: 'X' | 'Y' | 'Z' | 'W';
  value: number;
  disabled?: boolean;
  step?: number;
  min?: number;
  max?: number;
  decimals?: number;
  ariaLabel?: string;
  onChange: (next: number) => void;
}

const AXIS_HEX: Record<'X' | 'Y' | 'Z' | 'W', string> = {
  X: '#e05252',
  Y: '#52b755',
  Z: '#4a90e2',
  W: '#a1a1aa',
};

/**
 * UE5/Unity RGB-striped numeric field with horizontal drag scrubbing.
 * Drag label to scrub (Shift = 0.1x precision, Alt/Ctrl = 5x coarse).
 */
export const ScrubAxisInput: React.FC<ScrubAxisInputProps> = ({
  axis,
  value,
  disabled,
  step = 0.1,
  min,
  max,
  decimals = 3,
  ariaLabel,
  onChange,
}) => {
  const formatVal = (v: number) => {
    const num = Number.isFinite(v) ? v : 0;
    return String(Number(num.toFixed(decimals)));
  };
  const [draft, setDraft] = useState<string>(() => formatVal(value));
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startVal: number } | null>(null);

  useEffect(() => {
    if (!focused && !dragging) {
      setDraft(formatVal(value));
    }
  }, [value, focused, dragging]);

  const clampNum = (n: number) => {
    let out = n;
    if (min !== undefined) out = Math.max(min, out);
    if (max !== undefined) out = Math.min(max, out);
    return out;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startVal: Number.isFinite(value) ? value : 0 };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!dragRef.current || disabled) return;
    const dx = e.clientX - dragRef.current.startX;
    const mult = e.shiftKey ? 0.1 : e.ctrlKey || e.metaKey || e.altKey ? 5 : 1;
    const next = clampNum(dragRef.current.startVal + dx * step * 0.25 * mult);
    const rounded = Number(next.toFixed(decimals));
    setDraft(formatVal(rounded));
    onChange(rounded);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!dragRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore release if already lost
    }
    dragRef.current = null;
    setDragging(false);
  };

  return (
    <div
      className={`flex items-center h-[22px] rounded-[3px] bg-[#141417] border overflow-hidden transition-colors ${
        focused || dragging
          ? 'border-[var(--orvex-accent,#0e76d8)]'
          : 'border-white/[0.09] hover:border-white/[0.18]'
      } ${disabled ? 'opacity-45' : ''}`}
    >
      <span
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        title={disabled ? undefined : `Drag horizontally to adjust ${axis} (Shift: fine)`}
        style={{ backgroundColor: AXIS_HEX[axis] }}
        className={`w-[15px] h-full flex items-center justify-center text-[9px] font-bold text-white/95 select-none shrink-0 ${
          disabled ? 'cursor-default' : 'cursor-ew-resize'
        }`}
      >
        {axis}
      </span>
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        disabled={disabled}
        aria-label={ariaLabel}
        value={focused ? draft : formatVal(value)}
        onFocus={(e) => {
          setFocused(true);
          setDraft(formatVal(value));
          e.currentTarget.select();
        }}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (raw === '' || raw === '-' || raw.endsWith('.')) return;
          const parsed = parseFloat(raw);
          if (Number.isFinite(parsed)) {
            onChange(clampNum(parsed));
          }
        }}
        onBlur={() => {
          setFocused(false);
          const parsed = parseFloat(draft);
          if (Number.isFinite(parsed)) {
            const clamped = clampNum(parsed);
            setDraft(formatVal(clamped));
            onChange(clamped);
          } else {
            setDraft(formatVal(value));
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setDraft(formatVal(value));
            e.currentTarget.blur();
          }
        }}
        className="w-full h-full px-1.5 bg-transparent text-[11px] font-mono tabular-nums text-[#ececef] focus:outline-none min-w-0"
      />
    </div>
  );
};
