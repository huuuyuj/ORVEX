import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, CornerDownLeft, Box, Search, X } from 'lucide-react';
import { EntityData } from '../../engine/core/types';

export interface CommandPaletteAction {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  actions: CommandPaletteAction[];
  entities: EntityData[];
  onSelectAndFocusEntity: (id: string) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  actions,
  entities,
  onSelectAndFocusEntity,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedActions = actions
      .filter((a) => !q || a.label.toLowerCase().includes(q) || a.category.toLowerCase().includes(q))
      .map((a) => ({
        kind: 'action' as const,
        id: `act:${a.id}`,
        title: a.label,
        subtitle: a.category,
        shortcut: a.shortcut,
        run: a.run,
      }));

    const matchedEntities = entities
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.tag.toLowerCase().includes(q))
      .slice(0, 14)
      .map((e) => ({
        kind: 'entity' as const,
        id: `ent:${e.id}`,
        title: `Focus "${e.name}"`,
        subtitle: `Entity · ${e.tag}`,
        shortcut: 'F',
        run: () => onSelectAndFocusEntity(e.id),
      }));

    return [...matchedActions, ...matchedEntities];
  }, [actions, entities, query, onSelectAndFocusEntity]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const execute = (idx: number) => {
    const item = items[idx];
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <div
      data-ui-capture="true"
      className="fixed inset-0 z-50 bg-black/65 flex items-start justify-center pt-[12vh] px-4"
      onClick={onClose}
    >
      <div
        className="orvex-modal-enter studio-floating-popover w-full max-w-xl rounded-[4px] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-white/[0.08] bg-[#26262b]">
          <Search className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  items.length ? (prev - 1 + items.length) % items.length : 0,
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(activeIndex);
              }
            }}
            placeholder="Search commands, views, presets, or scene entities..."
            className="flex-1 bg-transparent text-xs text-white placeholder-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-[3px] hover:bg-white/[0.08] text-zinc-400 hover:text-white"
            aria-label="Close Command Palette"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto py-1 divide-y divide-white/[0.04] bg-[#1e1e22]">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-zinc-500">
              No matching editor commands or entities found.
            </div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => execute(idx)}
                  className={`w-full px-3.5 py-2 flex items-center justify-between text-left transition-colors ${
                    selected
                      ? 'bg-[var(--orvex-accent,#0e76d8)]/25 text-white'
                      : 'text-zinc-300 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {item.kind === 'entity' ? (
                      <Box className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <Command className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                    )}
                    <span className="text-xs font-medium truncate">{item.title}</span>
                    <span className="text-[10px] text-zinc-400 bg-[#141417] px-1.5 py-0.5 rounded-[2px] border border-white/[0.07] shrink-0">
                      {item.subtitle}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 ml-2">
                    {item.shortcut && (
                      <kbd className="text-[10px] font-mono text-zinc-400 bg-[#141417] px-1.5 py-0.5 rounded-[2px] border border-white/[0.09]">
                        {item.shortcut}
                      </kbd>
                    )}
                    {selected && (
                      <CornerDownLeft className="w-3 h-3 text-zinc-200" aria-hidden="true" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-1.5 border-t border-white/[0.08] bg-[#161619] flex items-center justify-between text-[10px] text-zinc-500">
          <span>Up/Down to navigate · Enter to execute</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
};
