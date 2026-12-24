import { useCallback, useRef, useState } from 'react';

export interface GraphHistoryApi<T> {
  value: T;
  canUndo: boolean;
  canRedo: boolean;
  setLive: (updater: T | ((prev: T) => T)) => void;
  commit: (updater: T | ((prev: T) => T)) => void;
  beginDrag: () => void;
  endDrag: () => void;
  undo: () => T | null;
  redo: () => T | null;
  reset: (next: T) => void;
}

const MAX_HISTORY = 80;

/**
 * React StrictMode-safe graph undo/redo state manager.
 * Separates live drag previews from committed undo snapshots so dragging a node
 * across the canvas records exactly one history entry instead of flooding the stack.
 */
export function useGraphHistory<T>(initialValue: () => T): GraphHistoryApi<T> {
  const [value, setValue] = useState<T>(initialValue);
  const valueRef = useRef<T>(value);
  valueRef.current = value;

  const undoRef = useRef<T[]>([]);
  const redoRef = useRef<T[]>([]);
  const dragOriginRef = useRef<T | null>(null);
  const [counts, setCounts] = useState<{ undo: number; redo: number }>({ undo: 0, redo: 0 });

  const syncCounts = useCallback(() => {
    setCounts({ undo: undoRef.current.length, redo: redoRef.current.length });
  }, []);

  const setLive = useCallback((updater: T | ((prev: T) => T)) => {
    const next = typeof updater === 'function' ? (updater as (p: T) => T)(valueRef.current) : updater;
    valueRef.current = next;
    setValue(next);
  }, []);

  const commit = useCallback(
    (updater: T | ((prev: T) => T)) => {
      const prev = valueRef.current;
      const next = typeof updater === 'function' ? (updater as (p: T) => T)(prev) : updater;
      if (Object.is(prev, next)) return;
      undoRef.current.push(structuredClone(prev));
      if (undoRef.current.length > MAX_HISTORY) undoRef.current.shift();
      redoRef.current = [];
      valueRef.current = next;
      setValue(next);
      syncCounts();
    },
    [syncCounts],
  );

  const beginDrag = useCallback(() => {
    if (dragOriginRef.current === null) {
      dragOriginRef.current = structuredClone(valueRef.current);
    }
  }, []);

  const endDrag = useCallback(() => {
    const origin = dragOriginRef.current;
    dragOriginRef.current = null;
    if (!origin) return;
    if (JSON.stringify(origin) === JSON.stringify(valueRef.current)) return;
    undoRef.current.push(origin);
    if (undoRef.current.length > MAX_HISTORY) undoRef.current.shift();
    redoRef.current = [];
    syncCounts();
  }, [syncCounts]);

  const undo = useCallback((): T | null => {
    const prev = undoRef.current.pop();
    if (prev === undefined) return null;
    redoRef.current.push(structuredClone(valueRef.current));
    valueRef.current = prev;
    setValue(prev);
    syncCounts();
    return prev;
  }, [syncCounts]);

  const redo = useCallback((): T | null => {
    const next = redoRef.current.pop();
    if (next === undefined) return null;
    undoRef.current.push(structuredClone(valueRef.current));
    valueRef.current = next;
    setValue(next);
    syncCounts();
    return next;
  }, [syncCounts]);

  const reset = useCallback(
    (next: T) => {
      undoRef.current = [];
      redoRef.current = [];
      dragOriginRef.current = null;
      valueRef.current = next;
      setValue(next);
      syncCounts();
    },
    [syncCounts],
  );

  return {
    value,
    canUndo: counts.undo > 0,
    canRedo: counts.redo > 0,
    setLive,
    commit,
    beginDrag,
    endDrag,
    undo,
    redo,
    reset,
  };
}
