import React, { useEffect, useRef, useState } from 'react';
import { Cpu, Play } from 'lucide-react';
import { CSharpDiagnostic, CSharpRuntime } from '../../engine/scripting/csharpRuntime';
import { ScriptAssetFile } from '../../engine/core/types';

interface ScriptTabInspectorProps {
  readOnly: boolean;
  scripts: ScriptAssetFile[];
  selectedScriptName: string;
  csharpRuntime: CSharpRuntime;
  jumpToScriptLine?: { filename: string; line: number; token: number } | null;
  onSelectScriptName: (filename: string) => void;
  onSaveAndCompileScript: (filename: string, content: string) => {
    success: boolean;
    className: string;
    diagnostics: CSharpDiagnostic[];
  };
}

export const ScriptTabInspector: React.FC<ScriptTabInspectorProps> = ({
  readOnly,
  scripts,
  selectedScriptName,
  csharpRuntime,
  jumpToScriptLine,
  onSelectScriptName,
  onSaveAndCompileScript,
}) => {
  const [scriptDraft, setScriptDraft] = useState<string>('');
  const [compileStatus, setCompileStatus] = useState<{
    success: boolean;
    message: string;
    diagnostics: CSharpDiagnostic[];
  } | null>(null);
  const [dotnetStatus, setDotnetStatus] = useState<string | null>(null);
  const [dotnetBusy, setDotnetBusy] = useState(false);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const found = scripts.find((s) => s.filename === selectedScriptName) ?? scripts[0];
    if (found) {
      setScriptDraft(found.content);
      setCompileStatus(null);
    } else {
      const fallback = csharpRuntime.getClassSource('HeroController') ?? '';
      setScriptDraft(fallback);
    }
  }, [selectedScriptName, scripts, csharpRuntime]);

  const jumpCursorToLine = (line: number) => {
    const ta = editorTextareaRef.current;
    setHighlightedLine(line);
    if (!ta) return;
    const lines = scriptDraft.split('\n');
    let offset = 0;
    for (let i = 0; i < Math.min(lines.length, Math.max(0, line - 1)); i++) {
      offset += lines[i].length + 1;
    }
    ta.focus();
    ta.setSelectionRange(offset, offset + (lines[line - 1]?.length ?? 0));
    const approxLineHeight = 17.8;
    ta.scrollTop = Math.max(0, (line - 4) * approxLineHeight);
    if (gutterRef.current) gutterRef.current.scrollTop = ta.scrollTop;
  };

  useEffect(() => {
    if (!jumpToScriptLine) return;
    if (jumpToScriptLine.filename && jumpToScriptLine.filename !== selectedScriptName) {
      onSelectScriptName(jumpToScriptLine.filename);
    }
    const timer = window.setTimeout(() => jumpCursorToLine(jumpToScriptLine.line), 40);
    return () => window.clearTimeout(timer);
  }, [jumpToScriptLine]);

  const handleCompileClick = () => {
    const filename = selectedScriptName || 'HeroController.cs';
    const res = onSaveAndCompileScript(filename, scriptDraft);
    if (res.success) {
      setHighlightedLine(null);
      setCompileStatus({
        success: true,
        message: `Compiled & saved ${res.className}.cs cleanly (ORVEX AST + net10.0).`,
        diagnostics: [],
      });
    } else {
      if (res.diagnostics[0]) setHighlightedLine(res.diagnostics[0].line);
      setCompileStatus({
        success: false,
        message: `Compilation failed with ${res.diagnostics.length} error(s).`,
        diagnostics: res.diagnostics,
      });
    }
  };

  const handleDotNetBuild = async () => {
    setDotnetBusy(true);
    setDotnetStatus(null);
    try {
      const res = await fetch('/api/dotnet/build', { method: 'POST' });
      const data = await res.json();
      if (data.sdkAvailable && (data.ok || data.success)) {
        setDotnetStatus(`dotnet ${data.sdkVersion ?? data.version ?? '10.0'} build succeeded cleanly.`);
      } else if (data.sdkAvailable) {
        setDotnetStatus(`dotnet build failed: ${data.message || data.stderr || data.stdout || 'Unknown error'}`);
      } else {
        setDotnetStatus(data.message || '.NET 10 SDK unavailable in container; using ORVEX C# AST VM.');
      }
    } catch (err) {
      setDotnetStatus(`Build request failed: ${(err as Error).message}`);
    } finally {
      setDotnetBusy(false);
    }
  };

  const scriptLines = scriptDraft.split('\n');

  return (
    <div className="flex-1 flex flex-col p-2.5 gap-2 min-h-0">
      <div className="flex items-center justify-between gap-1.5">
        <select
          aria-label="C# Script File"
          value={selectedScriptName}
          onChange={(e) => onSelectScriptName(e.target.value)}
          className="flex-1 bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white min-w-0"
        >
          {scripts.map((sc) => (
            <option key={sc.filename} value={sc.filename}>
              {sc.filename}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={readOnly}
          onClick={handleCompileClick}
          className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
        >
          <Play className="w-3 h-3 fill-current" aria-hidden="true" />
          <span>Compile</span>
        </button>
        <button
          type="button"
          data-testid="dotnet-build-btn"
          disabled={readOnly || dotnetBusy}
          onClick={handleDotNetBuild}
          title="Run dotnet build (.NET 10.0)"
          className="flex items-center gap-1 px-2 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 disabled:opacity-40 text-[11px] font-mono text-[#cfd5e0] whitespace-nowrap shrink-0"
        >
          <Cpu className="w-3 h-3 text-[#60a5fa]" aria-hidden="true" />
          <span>{dotnetBusy ? '...' : '.NET 10'}</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 flex rounded border border-white/[0.08] bg-[#09090b] overflow-hidden">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-8 shrink-0 py-2.5 bg-[#0d1016] border-r border-white/[0.06] overflow-hidden select-none text-right pr-1.5 font-mono text-[10px] leading-[17.8px] tabular-nums"
        >
          {scriptLines.map((_, idx) => {
            const ln = idx + 1;
            const isErr = compileStatus?.diagnostics.some((d) => d.line === ln);
            const isHl = highlightedLine === ln;
            return (
              <div
                key={ln}
                className={
                  isErr
                    ? 'text-red-400 font-bold'
                    : isHl
                    ? 'text-[#3b82f6] font-bold'
                    : 'text-[#5b6476]'
                }
              >
                {ln}
              </div>
            );
          })}
        </div>
        <textarea
          ref={editorTextareaRef}
          aria-label="C# Script Editor"
          spellCheck={false}
          disabled={readOnly}
          value={scriptDraft}
          onScroll={(e) => {
            if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
          }}
          onChange={(e) => setScriptDraft(e.target.value)}
          className="flex-1 w-full bg-transparent px-2.5 py-2.5 text-[11px] font-mono text-[#e6e9ef] leading-[17.8px] resize-none focus:outline-none"
        />
      </div>

      {dotnetStatus && (
        <div className="px-2 py-1.5 rounded border border-sky-500/25 bg-sky-950/30 text-[10px] font-mono text-sky-200">
          {dotnetStatus}
        </div>
      )}

      {compileStatus && (
        <div
          className={`p-2 rounded border text-[11px] font-mono space-y-1 max-h-28 overflow-y-auto ${
            compileStatus.success
              ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
              : 'bg-red-950/40 border-red-500/30 text-red-300'
          }`}
        >
          <div className="font-semibold">{compileStatus.message}</div>
          {compileStatus.diagnostics.map((d, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => jumpCursorToLine(d.line)}
              className="block w-full text-left underline decoration-dotted hover:text-white"
            >
              Line {d.line}, Col {d.column}: {d.message}
            </button>
          ))}
        </div>
      )}

      <details className="rounded-sm border border-white/[0.08] bg-[#09090b] px-2 py-1.5 text-[10px]">
        <summary className="cursor-pointer font-semibold uppercase tracking-wider text-[#94A3B8]">
          ORVEX C# API Reference
        </summary>
        <div className="mt-1.5 space-y-1 font-mono text-[10px] text-[#cbd5e1] leading-relaxed">
          <div>Physics.Raycast(origin, dir, maxDist)</div>
          <div>Prefab.Instantiate(path, pos) / Object.Destroy(id)</div>
          <div>StartCoroutine(MethodName()) / WaitForSeconds(sec)</div>
          <div>Animator.SetTrigger(name) / SetFloat(name, val)</div>
          <div>NavMeshAgent.SetDestination(pos)</div>
          <div>UI.SetText(entity, text) / UI.SetProgress(entity, v)</div>
          <div>Audio.PlayOneShot(freq, duration)</div>
        </div>
      </details>
    </div>
  );
};
