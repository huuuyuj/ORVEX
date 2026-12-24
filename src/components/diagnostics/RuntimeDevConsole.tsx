import React, { useEffect, useRef, useState } from 'react';
import { Terminal, X } from 'lucide-react';
import { executeDevConsoleCommand } from '../../engine/systems/packs/gameplayUpgradePack';

interface RuntimeDevConsoleProps {
  open: boolean;
  onClose: () => void;
  onExecuteAction: (action: {
    type: 'timescale' | 'noclip' | 'god' | 'fov' | 'spawn' | 'tp' | 'stat' | 'clear';
    value?: unknown;
  }) => void;
}

export const RuntimeDevConsole: React.FC<RuntimeDevConsoleProps> = ({
  open,
  onClose,
  onExecuteAction,
}) => {
  const [input, setInput] = useState('');
  const [lines, setLines] = useState<Array<{ text: string; ok: boolean }>>([
    { text: "ORVEX Developer Console Ready. Type 'help' for commands.", ok: true },
  ]);
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  if (!open) return null;

  const submitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = input.trim();
    if (!raw) return;
    const res = executeDevConsoleCommand(raw);
    if (res.action?.type === 'clear') {
      setLines([]);
    } else {
      setLines((prev) => [
        ...prev.slice(-30),
        { text: `> ${raw}`, ok: true },
        { text: res.message, ok: res.ok },
      ]);
    }
    if (res.action) {
      onExecuteAction(res.action);
    }
    setHistory((prev) => [raw, ...prev].slice(0, 20));
    setHistIdx(-1);
    setInput('');
  };

  return (
    <div
      data-testid="runtime-dev-console"
      className="studio-floating-popover fixed top-12 left-1/2 -translate-x-1/2 w-[min(680px,92vw)] z-50 rounded-[4px] overflow-hidden"
    >
      <div className="px-3 py-1.5 border-b border-white/[0.08] flex items-center justify-between bg-[#26262b]">
        <span className="text-[11px] font-mono font-semibold text-zinc-200 flex items-center gap-1.5">
          <Terminal className="w-3.5 h-3.5 text-zinc-400" /> Output Command Console (~)
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-0.5 rounded-[3px] text-zinc-400 hover:text-white hover:bg-white/[0.08]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="max-h-44 overflow-y-auto px-3 py-2 space-y-1 font-mono text-[11px] bg-[#141417]">
        {lines.map((l, idx) => (
          <div key={idx} className={l.ok ? 'text-zinc-200' : 'text-[#dc4446]'}>
            {l.text}
          </div>
        ))}
      </div>
      <form onSubmit={submitCommand} className="border-t border-white/[0.08] bg-[#1e1e22] flex items-center px-3 py-1.5 gap-2">
        <span className="text-[var(--orvex-accent,#0e76d8)] font-mono text-xs">&gt;</span>
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' && history.length > 0) {
              e.preventDefault();
              const nextIdx = Math.min(history.length - 1, histIdx + 1);
              setHistIdx(nextIdx);
              setInput(history[nextIdx] ?? '');
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              const nextIdx = histIdx - 1;
              setHistIdx(nextIdx);
              setInput(nextIdx >= 0 ? history[nextIdx] : '');
            } else if (e.key === 'Escape') {
              onClose();
            }
          }}
          placeholder="help | timescale 0.5 | fov 75 | spawn Cube | tp 0 3 0"
          className="flex-1 bg-transparent text-xs font-mono text-zinc-100 placeholder-zinc-500 outline-none"
        />
      </form>
    </div>
  );
};
