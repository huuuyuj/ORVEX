import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  Bug,
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Cpu,
  FileCode2,
  FlaskConical,
  Link2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  CSHARP_SCRIPT_TEMPLATES,
  renderCSharpTemplate,
} from '../../engine/scripting/csharpTemplates';
import {
  CSHARP_TEMPLATES,
  CSharpCompileResult,
  CSharpDebugSnapshot,
  CSharpDiagnostic,
  CSharpRuntime,
  CSharpUnitTestResult,
  sharedCSharpLanguageService,
} from '../../engine/scripting/csharpRuntime';
import { DotNetWasmStatus, sharedDotNetWasmBridge } from '../../engine/scripting/dotnetWasmBridge';
import { getContextualCSharpCompletions } from '../../engine/systems/packs/pipelineUpgrade';
import { EntityData, ScriptAssetFile } from '../../engine/core/types';

export type CSharpTemplateKey = keyof typeof CSHARP_TEMPLATES;

interface CSharpExplorerPanelProps {
  scripts: ScriptAssetFile[];
  entities: EntityData[];
  selectedEntity: EntityData | null;
  csharpRuntime: CSharpRuntime;
  selectedScriptName: string;
  jumpToScriptLine?: { filename: string; line: number; token: number } | null;
  debugSnapshot?: CSharpDebugSnapshot | null;
  onDebugContinue?: () => void;
  onDebugStepOver?: () => void;
  onDebugStepInto?: () => void;
  onDebugStop?: () => void;
  readOnly: boolean;
  onSelectScriptName: (filename: string) => void;
  onSaveAndCompileScript: (filename: string, content: string) => CSharpCompileResult;
  onCreateScript: (payload: {
    filename: string;
    content: string;
    attachToEntityId?: string;
  }) => Promise<boolean> | boolean;
  onRenameScript: (oldFilename: string, newFilename: string) => Promise<boolean> | boolean;
  onDeleteScript: (filename: string) => Promise<boolean> | boolean;
  onAttachScriptToSelected?: (className: string, assetPath?: string) => void;
  onLog?: (level: 'INFO' | 'WARN' | 'ERROR', category: string, message: string) => void;
}

const CS_KEYWORDS = new Set([
  'using',
  'namespace',
  'public',
  'private',
  'protected',
  'internal',
  'class',
  'struct',
  'override',
  'virtual',
  'static',
  'readonly',
  'void',
  'float',
  'int',
  'double',
  'bool',
  'string',
  'var',
  'if',
  'else',
  'while',
  'for',
  'return',
  'true',
  'false',
  'new',
]);

const CS_APIS = new Set([
  'ORVEX',
  'OrvexBehaviour',
  'MonoBehaviour',
  'Transform',
  'Rigidbody',
  'Physics',
  'Input',
  'Mathf',
  'Time',
  'Debug',
  'EventBus',
  'Animator',
  'NavMeshAgent',
  'AudioSource',
  'Audio',
  'VideoPlayer',
  'UI',
  'Light',
  'Lighting',
  'Prefab',
  'Object',
  'SceneManager',
  'Assert',
  'OnAwake',
  'OnStart',
  'OnUpdate',
  'OnFixedUpdate',
  'OnLateUpdate',
  'OnDestroy',
  'OnCollisionEnter',
  'OnCollisionStay',
  'OnCollisionExit',
  'OnTriggerEnter',
  'OnTriggerStay',
  'OnTriggerExit',
]);

function renderHighlightedLine(line: string, lineIdx: number): React.ReactNode {
  if (!line) return ' ';
  const tokens: Array<{ text: string; cls: string }> = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '/' && line[i + 1] === '/') {
      tokens.push({ text: line.slice(i), cls: 'text-[#6A768C] italic' });
      break;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < line.length && line[j] !== '"') {
        if (line[j] === '\\') j += 1;
        j += 1;
      }
      const end = Math.min(line.length, j + 1);
      tokens.push({ text: line.slice(i, end), cls: 'text-amber-300' });
      i = end;
      continue;
    }
    if (ch === '[') {
      const close = line.indexOf(']', i);
      if (close > i && close - i < 36) {
        tokens.push({ text: line.slice(i, close + 1), cls: 'text-violet-300' });
        i = close + 1;
        continue;
      }
    }
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < line.length && /[0-9.fF]/.test(line[j])) j += 1;
      tokens.push({ text: line.slice(i, j), cls: 'text-emerald-300' });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < line.length && /[a-zA-Z0-9_]/.test(line[j])) j += 1;
      const word = line.slice(i, j);
      const cls = CS_KEYWORDS.has(word)
        ? 'text-sky-400 font-medium'
        : CS_APIS.has(word)
        ? 'text-[#F08A5D]'
        : 'text-[#E6EBF5]';
      tokens.push({ text: word, cls });
      i = j;
      continue;
    }
    let j = i + 1;
    while (j < line.length && !/[a-zA-Z0-9_"[/]/.test(line[j])) j += 1;
    tokens.push({ text: line.slice(i, j), cls: 'text-[#8F98AB]' });
    i = j;
  }

  return (
    <React.Fragment key={lineIdx}>
      {tokens.map((tok, idx) => (
        <span key={idx} className={tok.cls}>
          {tok.text}
        </span>
      ))}
    </React.Fragment>
  );
}

type StripTab = 'diagnostics' | 'debugger' | 'fields' | 'symbols' | 'tests' | 'api';

export const CSharpExplorerPanel: React.FC<CSharpExplorerPanelProps> = ({
  scripts,
  entities,
  selectedEntity,
  csharpRuntime,
  selectedScriptName,
  jumpToScriptLine,
  debugSnapshot = null,
  onDebugContinue,
  onDebugStepOver,
  onDebugStepInto,
  onDebugStop,
  readOnly,
  onSelectScriptName,
  onSaveAndCompileScript,
  onCreateScript,
  onRenameScript,
  onDeleteScript,
  onAttachScriptToSelected,
  onLog,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [openTabs, setOpenTabs] = useState<string[]>(() => {
    const first = selectedScriptName || scripts[0]?.filename || 'HeroController.cs';
    return first ? [first] : [];
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savedSnapshots, setSavedSnapshots] = useState<Record<string, string>>({});
  const [diagnosticsMap, setDiagnosticsMap] = useState<Record<string, CSharpDiagnostic[]>>({});
  const [statusNote, setStatusNote] = useState<string>('');

  // Create inline form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newFileInput, setNewFileInput] = useState('PlayerDash');
  const [newTemplate, setNewTemplate] = useState<string>('OrvexBehaviour');
  const [attachNewToEntity, setAttachNewToEntity] = useState(true);

  // Rename / Delete inline states
  const [renamingFile, setRenamingFile] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [pendingDeleteFile, setPendingDeleteFile] = useState<string | null>(null);

  // Editor ergonomics & Visual C# Debugger
  const [cursorInfo, setCursorInfo] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const [stripExpanded, setStripExpanded] = useState(true);
  const [stripTab, setStripTab] = useState<StripTab>('diagnostics');
  const [testResults, setTestResults] = useState<CSharpUnitTestResult[]>([]);
  const [dotnetBuildMsg, setDotnetBuildMsg] = useState<string>('');
  const [workerVerifyNote, setWorkerVerifyNote] = useState<string>('');
  const [wasmStatus, setWasmStatus] = useState<DotNetWasmStatus>(() =>
    sharedDotNetWasmBridge.getStatus(),
  );
  const [hotReloadNonce, setHotReloadNonce] = useState<number>(0);
  const [showAutocomplete, setShowAutocomplete] = useState(false);
  const [acFilter, setAcFilter] = useState('');
  const [acCursorOffset, setAcCursorOffset] = useState(0);
  const [acIndex, setAcIndex] = useState(0);
  const [bpVersion, setBpVersion] = useState(0);
  const [watchExpr, setWatchExpr] = useState('Time.deltaTime');
  const [watchHistory, setWatchHistory] = useState<
    Array<{ expr: string; value: string; ok: boolean }>
  >([]);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const highlightPreRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    void sharedDotNetWasmBridge.initialize().then((status) => {
      setWasmStatus(status);
    });
  }, []);

  useEffect(() => {
    if (debugSnapshot) {
      setStripTab('debugger');
      setStripExpanded(true);
    }
  }, [debugSnapshot]);

  // Keep savedSnapshots & drafts synced when scripts list updates from server
  useEffect(() => {
    setSavedSnapshots((prev) => {
      const next = { ...prev };
      for (const s of scripts) {
        next[s.filename] = s.content;
      }
      return next;
    });
    setDrafts((prev) => {
      const next = { ...prev };
      for (const s of scripts) {
        if (next[s.filename] === undefined) {
          next[s.filename] = s.content;
        }
      }
      return next;
    });
  }, [scripts]);

  // Open newly selected script tab automatically
  const activeFilename = useMemo(() => {
    if (selectedScriptName && scripts.some((s) => s.filename === selectedScriptName)) {
      return selectedScriptName;
    }
    return openTabs.find((t) => scripts.some((s) => s.filename === t)) ?? scripts[0]?.filename ?? '';
  }, [selectedScriptName, scripts, openTabs]);

  useEffect(() => {
    if (!activeFilename) return;
    setOpenTabs((prev) => (prev.includes(activeFilename) ? prev : [...prev, activeFilename]));
  }, [activeFilename]);

  // Jump to line from diagnostics/console click
  useEffect(() => {
    if (!jumpToScriptLine) return;
    const match = scripts.find(
      (s) =>
        s.filename === jumpToScriptLine.filename ||
        s.filename.endsWith(`/${jumpToScriptLine.filename}`),
    );
    if (match) {
      onSelectScriptName(match.filename);
      setOpenTabs((prev) => (prev.includes(match.filename) ? prev : [...prev, match.filename]));
      setHighlightedLine(jumpToScriptLine.line);
      setStripTab('diagnostics');
      setStripExpanded(true);
      requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (!ta) return;
        const lines = ta.value.split('\n');
        let offset = 0;
        for (let i = 0; i < Math.min(jumpToScriptLine.line - 1, lines.length); i++) {
          offset += lines[i].length + 1;
        }
        ta.focus();
        ta.setSelectionRange(offset, offset);
        const lineHeight = 19;
        ta.scrollTop = Math.max(0, (jumpToScriptLine.line - 3) * lineHeight);
      });
    }
  }, [jumpToScriptLine, scripts, onSelectScriptName]);

  const activeScript = scripts.find((s) => s.filename === activeFilename) ?? null;
  const activeDraft = activeScript ? drafts[activeScript.filename] ?? activeScript.content : '';
  const activeSaved = activeScript ? savedSnapshots[activeScript.filename] ?? activeScript.content : '';
  const isActiveDirty = Boolean(activeScript && activeDraft !== activeSaved);
  const activeDiagnostics = activeScript ? diagnosticsMap[activeScript.filename] ?? [] : [];

  const entityRefCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const ent of entities) {
      if (ent.script?.enabled && ent.script.className) {
        map.set(ent.script.className, (map.get(ent.script.className) ?? 0) + 1);
      }
    }
    return map;
  }, [entities]);

  const filteredScripts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? scripts.filter(
          (s) =>
            s.filename.toLowerCase().includes(q) ||
            s.className.toLowerCase().includes(q),
        )
      : scripts;
    return [...list].sort((a, b) => a.filename.localeCompare(b.filename));
  }, [scripts, searchQuery]);

  const completionItems = useMemo(() => {
    sharedCSharpLanguageService.indexWorkspaceFiles(
      scripts.map((s) => ({ filename: s.filename, content: drafts[s.filename] ?? s.content })),
    );
    const contextItems = sharedCSharpLanguageService.getCompletions(
      activeDraft,
      acCursorOffset,
      scripts.map((s) => ({ filename: s.filename, content: drafts[s.filename] ?? s.content })),
    );
    const enhanced = getContextualCSharpCompletions(activeDraft, acCursorOffset).map((c) => ({
      label: c.label,
      insertText: c.insertText,
      kind: c.category,
      detail: c.signature,
    }));
    const mergedMap = new Map<string, { label: string; insertText: string; kind: string; detail: string }>();
    for (const item of [...enhanced, ...contextItems]) {
      if (!mergedMap.has(item.label)) mergedMap.set(item.label, item);
    }
    const q = acFilter.trim().toLowerCase();
    const base = mergedMap.size > 0 ? Array.from(mergedMap.values()) : csharpRuntime.getCompletionItems();
    if (!q) return base.slice(0, 14);
    return base
      .filter((item) => item.label.toLowerCase().includes(q) || item.detail.toLowerCase().includes(q))
      .slice(0, 14);
  }, [csharpRuntime, acFilter, acCursorOffset, activeDraft, scripts, drafts]);

  const symbolOutline = useMemo(
    () => sharedCSharpLanguageService.getSymbolOutline(activeDraft),
    [activeDraft],
  );

  const serializedFields = useMemo(() => {
    if (!activeScript) return [];
    return csharpRuntime.getSerializedFields(activeScript.className);
  }, [activeScript, csharpRuntime, activeSaved]);

  const scriptProfiles = useMemo(() => csharpRuntime.getScriptProfiles(), [csharpRuntime, activeScript]);

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (gutterRef.current) gutterRef.current.scrollTop = ta.scrollTop;
    if (highlightPreRef.current) {
      highlightPreRef.current.scrollTop = ta.scrollTop;
      highlightPreRef.current.scrollLeft = ta.scrollLeft;
    }
  };

  const updateCursorInfo = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const before = ta.value.slice(0, ta.selectionStart);
    const lines = before.split('\n');
    setCursorInfo({
      line: lines.length,
      col: lines[lines.length - 1].length + 1,
    });
  };

  const runtimeSummary = useMemo(() => {
    void hotReloadNonce;
    void bpVersion;
    return csharpRuntime.getRuntimeSummary();
  }, [csharpRuntime, hotReloadNonce, bpVersion, activeSaved]);

  const handleCompileCurrent = useCallback(
    (targetFilename?: string) => {
      const fn = targetFilename ?? activeFilename;
      const script = scripts.find((s) => s.filename === fn);
      if (!script) return;
      const source = drafts[fn] ?? script.content;
      const res = onSaveAndCompileScript(fn, source);
      setDiagnosticsMap((prev) => ({ ...prev, [fn]: res.diagnostics }));
      if (res.success) {
        setSavedSnapshots((prev) => ({ ...prev, [fn]: source }));
        setStatusNote(`Compiled ${res.className} (0 errors)`);
        setHighlightedLine(null);
        void csharpRuntime.verifyClassInWorker(res.className).then((wRes) => {
          setWorkerVerifyNote(wRes.ok ? 'Worker OK' : `Worker: ${wRes.error ?? 'Error'}`);
        });
      } else {
        setStatusNote(
          `${res.diagnostics.length} error(s) in ${fn} — line ${res.diagnostics[0]?.line ?? 1}`,
        );
        setStripTab('diagnostics');
        setStripExpanded(true);
      }
    },
    [activeFilename, scripts, drafts, onSaveAndCompileScript, csharpRuntime],
  );

  const handleHotReloadCurrent = useCallback(() => {
    if (!activeScript) return;
    const source = drafts[activeScript.filename] ?? activeScript.content;
    const hr = csharpRuntime.hotReloadScript(activeScript.filename, source);
    setDiagnosticsMap((prev) => ({ ...prev, [activeScript.filename]: hr.diagnostics }));
    setHotReloadNonce((n) => n + 1);
    if (hr.success) {
      onSaveAndCompileScript(activeScript.filename, source);
      setSavedSnapshots((prev) => ({ ...prev, [activeScript.filename]: source }));
      const summary = csharpRuntime.getRuntimeSummary();
      setStatusNote(`Hot-Reloaded ${hr.className} (Gen #${summary.hotReloadGeneration})`);
      onLog?.('INFO', 'C# Hot-Reload', `Reloaded ${hr.className} preserving [SerializeField] state (Gen #${summary.hotReloadGeneration})`);
      void csharpRuntime.verifyClassInWorker(hr.className).then((wRes) => {
        setWorkerVerifyNote(wRes.ok ? 'Worker OK' : `Worker: ${wRes.error ?? 'Error'}`);
      });
    } else {
      setStatusNote(`Hot-Reload failed (${hr.diagnostics.length} error(s))`);
      setStripTab('diagnostics');
      setStripExpanded(true);
    }
  }, [activeScript, drafts, csharpRuntime, onSaveAndCompileScript, onLog]);

  const handleRunUnitTests = () => {
    const results = csharpRuntime.runScriptUnitTests(activeDraft || undefined);
    setTestResults(results);
    setStripTab('tests');
    setStripExpanded(true);
    const passed = results.filter((r) => r.passed).length;
    onLog?.(
      passed === results.length ? 'INFO' : 'WARN',
      'C# Tests',
      results.length === 0
        ? `No [Test] methods found in ${activeFilename}. Use UnitTestSuite template to add tests.`
        : `Executed ${results.length} C# unit test(s): ${passed} passed, ${results.length - passed} failed`,
    );
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const raw = newFileInput.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!raw) return;
    const withExt = raw.toLowerCase().endsWith('.cs') ? raw : `${raw}.cs`;
    const baseName = withExt.split('/').pop()?.replace(/\.cs$/i, '') || 'NewBehaviour';
    const className = baseName.replace(/[^a-zA-Z0-9_]/g, '') || 'NewBehaviour';
    const normalizedPath = withExt.replace(/[^a-zA-Z0-9_./-]/g, '');
    const source = newTemplate.startsWith('w1:')
      ? renderCSharpTemplate(newTemplate.slice(3), className).code
      : CSHARP_TEMPLATES[newTemplate as CSharpTemplateKey].buildSource(className);
    const ok = await onCreateScript({
      filename: normalizedPath,
      content: source,
      attachToEntityId: attachNewToEntity && selectedEntity ? selectedEntity.id : undefined,
    });
    if (ok) {
      setDrafts((prev) => ({ ...prev, [normalizedPath]: source }));
      setSavedSnapshots((prev) => ({ ...prev, [normalizedPath]: source }));
      setOpenTabs((prev) => (prev.includes(normalizedPath) ? prev : [...prev, normalizedPath]));
      onSelectScriptName(normalizedPath);
      setShowCreateForm(false);
      setStatusNote(`Created ${normalizedPath}`);
    }
  };

  const handleRenameSubmit = async (oldFilename: string) => {
    const trimmed = renameDraft.trim().replace(/\\/g, '/');
    if (!trimmed || trimmed === oldFilename) {
      setRenamingFile(null);
      return;
    }
    const nextFilename = trimmed.toLowerCase().endsWith('.cs') ? trimmed : `${trimmed}.cs`;
    const ok = await onRenameScript(oldFilename, nextFilename);
    if (ok) {
      setOpenTabs((prev) => prev.map((t) => (t === oldFilename ? nextFilename : t)));
      setDrafts((prev) => {
        const copy = { ...prev };
        if (copy[oldFilename] !== undefined) {
          copy[nextFilename] = copy[oldFilename];
          delete copy[oldFilename];
        }
        return copy;
      });
      setSavedSnapshots((prev) => {
        const copy = { ...prev };
        if (copy[oldFilename] !== undefined) {
          copy[nextFilename] = copy[oldFilename];
          delete copy[oldFilename];
        }
        return copy;
      });
      setRenamingFile(null);
      setStatusNote(`Renamed ${oldFilename} -> ${nextFilename}`);
    }
  };

  const handleConfirmDelete = async (filename: string) => {
    const ok = await onDeleteScript(filename);
    if (ok) {
      setOpenTabs((prev) => prev.filter((t) => t !== filename));
      setPendingDeleteFile(null);
      setStatusNote(`Deleted ${filename}`);
    }
  };

  const insertCompletion = (insertText: string) => {
    const ta = textareaRef.current;
    if (!ta || !activeScript) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const val = activeDraft;
    // Replace partial token right before cursor if matching
    let wordStart = start;
    while (wordStart > 0 && /[a-zA-Z0-9_.]/.test(val[wordStart - 1])) {
      wordStart -= 1;
    }
    const prefix = val.slice(wordStart, start);
    const replaceFrom = prefix && insertText.toLowerCase().startsWith(prefix.toLowerCase()) ? wordStart : start;
    const nextVal = val.slice(0, replaceFrom) + insertText + val.slice(end);
    setDrafts((prev) => ({ ...prev, [activeScript.filename]: nextVal }));
    setShowAutocomplete(false);
    requestAnimationFrame(() => {
      ta.focus();
      const pos = replaceFrom + insertText.length;
      ta.setSelectionRange(pos, pos);
      updateCursorInfo();
    });
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showAutocomplete && completionItems.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcIndex((i) => (i + 1) % completionItems.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcIndex((i) => (i - 1 + completionItems.length) % completionItems.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertCompletion(completionItems[acIndex]?.insertText ?? completionItems[0].insertText);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowAutocomplete(false);
        return;
      }
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleCompileCurrent();
      return;
    }

    if (e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      const ta = e.currentTarget;
      const before = ta.value.slice(0, ta.selectionStart);
      const match = /([a-zA-Z0-9_.]+)$/.exec(before);
      setAcCursorOffset(ta.selectionStart);
      setAcFilter(match?.[1] ?? '');
      setAcIndex(0);
      setShowAutocomplete(true);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const nextVal = activeDraft.slice(0, start) + '    ' + activeDraft.slice(end);
      if (activeScript) {
        setDrafts((prev) => ({ ...prev, [activeScript.filename]: nextVal }));
      }
      requestAnimationFrame(() => {
        ta.setSelectionRange(start + 4, start + 4);
        updateCursorInfo();
      });
    }
  };

  const handleDotnetBuild = async () => {
    setDotnetBuildMsg('Running .NET 10 Roslyn build...');
    try {
      const res = await fetch('/api/dotnet/build', { method: 'POST' });
      const data = await res.json();
      if (Array.isArray(data?.diagnostics) && data.diagnostics.length > 0 && activeScript) {
        setDiagnosticsMap((prev) => ({
          ...prev,
          [activeScript.filename]: data.diagnostics,
        }));
        setStripTab('diagnostics');
        setStripExpanded(true);
      }
      const msg = data.message || data.output || (data.ok ? 'dotnet build succeeded' : 'OrvexAST fallback active');
      setDotnetBuildMsg(msg);
      onLog?.(data.ok ? 'INFO' : 'WARN', 'C# Compiler', msg);
    } catch {
      setDotnetBuildMsg('Build endpoint unavailable');
    }
  };

  const handleBuildWasmCheck = async () => {
    if (!activeScript) return;
    setStatusNote('Checking C# / .NET WASM build...');
    try {
      const res = await fetch('/api/csharp/build-wasm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: activeScript.filename,
          source: activeDraft,
        }),
      });
      const data = await res.json();
      const msg = data?.message || (data?.ok ? 'WASM / Roslyn check passed' : 'WASM check finished');
      setStatusNote(msg);
      onLog?.(data?.ok ? 'INFO' : 'WARN', 'C# WASM', msg);
    } catch {
      setStatusNote('WASM check endpoint unavailable');
    }
  };

  const handleAiAutoFix = async () => {
    if (!activeScript || readOnly) return;
    setStatusNote('Running AI Auto-Fix...');
    try {
      const res = await fetch('/api/ai/autofix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: activeScript.filename,
          code: activeDraft,
          diagnostics: activeDiagnostics,
        }),
      });
      const data = await res.json();
      if (res.ok && typeof data?.fixedCode === 'string' && data.fixedCode.trim()) {
        setDrafts((prev) => ({ ...prev, [activeScript.filename]: data.fixedCode }));
        const compiled = onSaveAndCompileScript(activeScript.filename, data.fixedCode);
        setDiagnosticsMap((prev) => ({ ...prev, [activeScript.filename]: compiled.diagnostics }));
        setStatusNote(data.summary || `AI Auto-Fix applied (${compiled.diagnostics.length} errors left)`);
        onLog?.('INFO', 'AI Auto-Fix', data.summary || `Patched ${activeScript.filename}`);
      } else {
        setStatusNote(data?.error || 'AI Auto-Fix could not produce a patch.');
      }
    } catch {
      setStatusNote('AI Auto-Fix request failed');
    }
  };

  const codeLines = useMemo(() => activeDraft.split('\n'), [activeDraft]);
  const errorLineSet = useMemo(() => new Set(activeDiagnostics.map((d) => d.line)), [activeDiagnostics]);
  const activeBreakpointLines = useMemo(() => {
    void bpVersion;
    if (!activeScript) return new Set<number>();
    return new Set(csharpRuntime.getClassBreakpoints(activeScript.className || activeScript.filename));
  }, [activeScript, csharpRuntime, bpVersion]);
  const allBreakpoints = useMemo(() => {
    void bpVersion;
    return csharpRuntime.getBreakpoints();
  }, [csharpRuntime, bpVersion]);
  const pausedLineInActive =
    debugSnapshot &&
    activeScript &&
    debugSnapshot.className === activeScript.className
      ? debugSnapshot.line
      : null;

  return (
    <div
      data-testid="csharp-explorer-panel"
      className="h-full flex bg-[#09090b] border border-white/[0.08] rounded-sm overflow-hidden min-h-0"
    >
      {/* Left Pane: C# Script Explorer */}
      <aside className="w-60 shrink-0 border-r border-white/[0.08] flex flex-col bg-[#090C12] min-h-0">
        <div className="px-2.5 py-1.5 border-b border-white/[0.08] flex items-center justify-between gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <FileCode2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="text-[11px] font-semibold text-white truncate">
              C# Scripts ({scripts.length})
            </span>
          </div>
          <button
            type="button"
            data-testid="csharp-new-file-btn"
            disabled={readOnly}
            onClick={() => setShowCreateForm((v) => !v)}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-[10px] font-semibold text-white whitespace-nowrap shrink-0"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>New .cs</span>
          </button>
        </div>

        {showCreateForm && (
          <form
            onSubmit={handleCreateSubmit}
            className="p-2 border-b border-white/[0.08] bg-[#0D1119] space-y-1.5 shrink-0"
          >
            <div className="text-[10px] font-semibold text-[#CFD5E0]">Create C# Script</div>
            <input
              type="text"
              data-testid="csharp-new-filename-input"
              value={newFileInput}
              onChange={(e) => setNewFileInput(e.target.value)}
              placeholder="Controllers/PlayerDash.cs"
              className="w-full bg-[#09090b] border border-white/[0.12] rounded-sm px-2 py-1 text-[11px] font-mono text-white focus:outline-none focus:border-[#3b82f6]"
            />
            <select
              aria-label="C# Template"
              value={newTemplate}
              onChange={(e) => setNewTemplate(e.target.value)}
              className="w-full bg-[#09090b] border border-white/[0.12] rounded-sm px-2 py-1 text-[11px] text-[#E6EBF5]"
            >
              <optgroup label="Core Templates">
                {Object.entries(CSHARP_TEMPLATES).map(([key, tpl]) => (
                  <option key={key} value={key}>
                    {tpl.label} — {tpl.description.slice(0, 28)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Starter Gallery (8)">
                {CSHARP_SCRIPT_TEMPLATES.map((tpl) => (
                  <option key={`w1:${tpl.id}`} value={`w1:${tpl.id}`}>
                    {tpl.label} ({tpl.category})
                  </option>
                ))}
              </optgroup>
            </select>
            {selectedEntity && (
              <label className="flex items-center gap-1.5 text-[10px] text-[#B7C0D1]">
                <input
                  type="checkbox"
                  checked={attachNewToEntity}
                  onChange={(e) => setAttachNewToEntity(e.target.checked)}
                  className="accent-[#3b82f6]"
                />
                <span className="truncate">Attach to {selectedEntity.name}</span>
              </label>
            )}
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-2 py-0.5 rounded-sm bg-[#27272a] text-[10px] text-[#9AA3B5] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="csharp-create-submit-btn"
                className="px-2 py-0.5 rounded-sm bg-emerald-600 hover:bg-emerald-500 text-[10px] font-semibold text-white"
              >
                Create
              </button>
            </div>
          </form>
        )}

        <div className="px-2 py-1.5 border-b border-white/[0.06] shrink-0">
          <div className="flex items-center gap-1.5 bg-[#18181b] border border-white/[0.08] rounded-sm px-2 py-1">
            <Search className="w-3 h-3 text-[#6D768A] shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter .cs scripts..."
              className="w-full bg-transparent text-[11px] text-white placeholder-[#6D768A] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-1 space-y-0.5 min-h-0">
          {filteredScripts.length === 0 ? (
            <div className="px-3 py-4 text-[11px] text-[#6D768A] text-center">
              No matching .cs scripts
            </div>
          ) : (
            filteredScripts.map((script) => {
              const isSelected = script.filename === activeFilename;
              const isDirty = (drafts[script.filename] ?? script.content) !== (savedSnapshots[script.filename] ?? script.content);
              const errs = diagnosticsMap[script.filename]?.length ?? 0;
              const refs = entityRefCounts.get(script.className) ?? 0;

              if (renamingFile === script.filename) {
                return (
                  <div key={script.filename} className="px-2 py-1 bg-[#27272a] space-y-1">
                    <input
                      type="text"
                      autoFocus
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleRenameSubmit(script.filename);
                        if (e.key === 'Escape') setRenamingFile(null);
                      }}
                      className="w-full bg-[#09090b] border border-[#3b82f6] rounded-sm px-1.5 py-0.5 text-[11px] font-mono text-white focus:outline-none"
                    />
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setRenamingFile(null)}
                        className="px-1.5 py-0.5 text-[10px] text-[#9AA3B5] hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRenameSubmit(script.filename)}
                        className="px-1.5 py-0.5 rounded-sm bg-[#3b82f6] text-[10px] font-semibold text-white"
                      >
                        Rename
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={script.filename}
                  className={`group px-2 py-1 flex items-center justify-between gap-1 text-[11px] transition-colors ${
                    isSelected
                      ? 'bg-[#27272a] text-white'
                      : 'text-[#B5BECE] hover:bg-white/[0.03] hover:text-white'
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`csharp-file-${script.filename}`}
                    onClick={() => {
                      onSelectScriptName(script.filename);
                      setOpenTabs((prev) =>
                        prev.includes(script.filename) ? prev : [...prev, script.filename],
                      );
                    }}
                    className="flex-1 flex items-center gap-1.5 min-w-0 text-left"
                  >
                    <span className="font-mono text-[10px] text-emerald-400 shrink-0">C#</span>
                    <span className="font-mono truncate">
                      {script.filename}
                      {isDirty ? '*' : ''}
                    </span>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {refs > 0 && (
                      <span
                        title={`Attached to ${refs} entity`}
                        className="font-mono text-[9px] tabular-nums text-[#7C8598]"
                      >
                        {refs}x
                      </span>
                    )}
                    {errs > 0 && (
                      <span className="font-mono text-[9px] tabular-nums text-red-400">
                        {errs}e
                      </span>
                    )}
                    {!readOnly && pendingDeleteFile === script.filename ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleConfirmDelete(script.filename)}
                          className="px-1 py-0.5 rounded-sm bg-red-600 text-[9px] font-semibold text-white"
                        >
                          Del?
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteFile(null)}
                          className="text-[#8F98AB] hover:text-white"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : !readOnly ? (
                      <div className="hidden group-hover:flex items-center gap-0.5">
                        <button
                          type="button"
                          title="Rename .cs file"
                          onClick={() => {
                            setRenamingFile(script.filename);
                            setRenameDraft(script.filename);
                          }}
                          className="p-0.5 text-[#8F98AB] hover:text-white"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Delete .cs file"
                          onClick={() => setPendingDeleteFile(script.filename)}
                          className="p-0.5 text-[#8F98AB] hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="p-2 border-t border-white/[0.08] flex items-center justify-between gap-1.5 shrink-0 bg-[#09090b]">
          <button
            type="button"
            onClick={handleDotnetBuild}
            className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] font-medium text-[#D7DCE5] whitespace-nowrap"
          >
            <Cpu className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
            <span>.NET 10 Build</span>
          </button>
        </div>
        {dotnetBuildMsg && (
          <div className="px-2 pb-1.5 text-[9px] font-mono text-[#8F98AB] truncate">
            {dotnetBuildMsg}
          </div>
        )}
      </aside>

      {/* Right Pane: Tabbed Split Code Editor */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#18181b]">
        {/* Open File Tabs */}
        <div className="h-7 border-b border-white/[0.08] bg-[#09090b] flex items-center overflow-x-auto no-scrollbar shrink-0">
          {openTabs.map((tabFile) => {
            const exists = scripts.some((s) => s.filename === tabFile);
            if (!exists) return null;
            const active = tabFile === activeFilename;
            const dirty =
              (drafts[tabFile] ?? savedSnapshots[tabFile] ?? '') !== (savedSnapshots[tabFile] ?? '');
            return (
              <div
                key={tabFile}
                className={`h-full flex items-center gap-1.5 px-2.5 border-r border-white/[0.06] text-[11px] font-mono shrink-0 ${
                  active
                    ? 'bg-[#18181b] text-white border-t border-t-[#3b82f6]'
                    : 'text-[#8B94A7] hover:text-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectScriptName(tabFile)}
                  className="truncate max-w-[160px]"
                >
                  {tabFile}
                  {dirty ? ' *' : ''}
                </button>
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${tabFile}`}
                    onClick={() => {
                      const remaining = openTabs.filter((t) => t !== tabFile);
                      setOpenTabs(remaining);
                      if (active && remaining[0]) onSelectScriptName(remaining[0]);
                    }}
                    className="text-[#6D768A] hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Editor Action Bar */}
        <div className="h-8 px-2.5 border-b border-white/[0.08] bg-[#0B0F16] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-[10px] text-[#7C8598] truncate">
              {activeScript?.assetPath ?? 'No file open'}
            </span>
            <span className="font-mono text-[10px] tabular-nums text-[#8F98AB] shrink-0">
              Ln {cursorInfo.line}, Col {cursorInfo.col}
            </span>
            <span
              data-testid="csharp-runtime-mode-badge"
              className="px-1.5 py-0.5 rounded-sm bg-[#18181b] border border-white/[0.08] font-mono text-[9px] text-sky-300 shrink-0"
              title={wasmStatus.detail}
            >
              {wasmStatus.mode === 'MonoWasm' ? 'MonoWASM' : runtimeSummary.executionMode} · HR#{runtimeSummary.hotReloadGeneration}
              {workerVerifyNote ? ` · ${workerVerifyNote}` : ''}
            </span>
            {statusNote && (
              <span
                className={`text-[10px] font-mono truncate ${
                  activeDiagnostics.length > 0 ? 'text-red-400' : 'text-emerald-400'
                }`}
              >
                {statusNote}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {debugSnapshot && (
              <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-amber-500/15 border border-amber-400/35">
                <Bug className="w-3 h-3 text-amber-300 shrink-0" aria-hidden="true" />
                <span className="text-[10px] font-mono text-amber-200 whitespace-nowrap">
                  {debugSnapshot.className}:{debugSnapshot.line}
                </span>
                <button
                  type="button"
                  data-testid="csharp-debug-continue"
                  title="Continue (Resume Play Mode)"
                  onClick={() => {
                    if (onDebugContinue) onDebugContinue();
                    else csharpRuntime.continueDebug();
                  }}
                  className="px-1.5 py-0.5 rounded-sm bg-emerald-600 hover:bg-emerald-500 text-[9px] font-semibold text-white whitespace-nowrap"
                >
                  Continue
                </button>
                <button
                  type="button"
                  data-testid="csharp-debug-step-over"
                  title="Step Over (Next Statement)"
                  onClick={() => {
                    if (onDebugStepOver) onDebugStepOver();
                    else csharpRuntime.stepOverDebug();
                  }}
                  className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] text-[9px] text-white whitespace-nowrap"
                >
                  <CornerDownRight className="w-2.5 h-2.5 text-sky-400" aria-hidden="true" />
                  <span>Over</span>
                </button>
                <button
                  type="button"
                  data-testid="csharp-debug-step-into"
                  title="Step Into Call"
                  onClick={() => {
                    if (onDebugStepInto) onDebugStepInto();
                    else csharpRuntime.stepIntoDebug();
                  }}
                  className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] text-[9px] text-white whitespace-nowrap"
                >
                  <ArrowDownRight className="w-2.5 h-2.5 text-sky-400" aria-hidden="true" />
                  <span>Into</span>
                </button>
                <button
                  type="button"
                  data-testid="csharp-debug-stop"
                  title="Stop Debugging"
                  onClick={() => {
                    if (onDebugStop) onDebugStop();
                    else csharpRuntime.stopDebug();
                  }}
                  className="p-0.5 rounded-sm bg-red-600/80 hover:bg-red-500 text-white"
                >
                  <Square className="w-2.5 h-2.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setAcFilter('');
                setAcIndex(0);
                setShowAutocomplete((v) => !v);
              }}
              className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-[#CBD3E1] whitespace-nowrap"
              title="ORVEX C# IntelliSense (Ctrl+Space)"
            >
              <Sparkles className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
              <span>API</span>
            </button>

            <button
              type="button"
              data-testid="csharp-run-tests-btn"
              onClick={handleRunUnitTests}
              className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-[#CBD3E1] whitespace-nowrap"
            >
              <FlaskConical className="w-3 h-3 text-violet-400" aria-hidden="true" />
              <span>Run [Test]</span>
            </button>

            {selectedEntity && activeScript && onAttachScriptToSelected && (
              <button
                type="button"
                disabled={readOnly}
                onClick={() =>
                  onAttachScriptToSelected(activeScript.className, activeScript.assetPath)
                }
                className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] disabled:opacity-40 text-[10px] text-[#38BDF8] whitespace-nowrap"
              >
                <Link2 className="w-3 h-3" aria-hidden="true" />
                <span>Attach to {selectedEntity.name}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="csharp-hot-reload-btn"
              disabled={!activeScript || readOnly}
              onClick={handleHotReloadCurrent}
              title="Hot-Reload script live while preserving [SerializeField] values"
              className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] disabled:opacity-40 text-[10px] font-medium text-amber-300 whitespace-nowrap"
            >
              <RefreshCw className="w-2.5 h-2.5" aria-hidden="true" />
              <span>Hot Reload</span>
            </button>

            <button
              type="button"
              data-testid="csharp-wasm-check-btn"
              disabled={!activeScript}
              onClick={() => void handleBuildWasmCheck()}
              title="Verify C# compilation via .NET / Mono WASM toolchain"
              className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] disabled:opacity-40 text-[10px] text-sky-300 whitespace-nowrap"
            >
              <Cpu className="w-2.5 h-2.5" aria-hidden="true" />
              <span>.NET WASM</span>
            </button>

            <button
              type="button"
              data-testid="csharp-compile-save-btn"
              disabled={!activeScript || readOnly}
              onClick={() => handleCompileCurrent()}
              className={`flex items-center gap-1 px-2.5 py-0.5 rounded-sm disabled:opacity-40 text-[10px] font-semibold text-white whitespace-nowrap ${
                isActiveDirty
                  ? 'bg-[#3b82f6] hover:bg-[#2563eb]'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              <Play className="w-2.5 h-2.5" aria-hidden="true" />
              <span>Save &amp; Compile</span>
            </button>
          </div>
        </div>

        {/* Code Area + Gutter + Highlight Overlay */}
        <div className="relative flex-1 flex min-h-0 overflow-hidden font-mono text-[12px] leading-[19px]">
          {activeScript ? (
            <>
              <div
                ref={gutterRef}
                className="w-12 shrink-0 py-2 bg-[#09090b] border-r border-white/[0.06] text-right select-none overflow-hidden tabular-nums text-[11px]"
              >
                {codeLines.map((_, idx) => {
                  const ln = idx + 1;
                  const hasErr = errorLineSet.has(ln);
                  const hasBp = activeBreakpointLines.has(ln);
                  const isPausedLine = pausedLineInActive === ln;
                  const isJumped = highlightedLine === ln;
                  return (
                    <button
                      key={ln}
                      type="button"
                      data-testid={`csharp-bp-gutter-${ln}`}
                      title={hasBp ? `Remove breakpoint at line ${ln}` : `Set breakpoint at line ${ln}`}
                      onClick={() => {
                        csharpRuntime.toggleBreakpoint(
                          activeScript.className || activeScript.filename,
                          ln,
                        );
                        setBpVersion((v) => v + 1);
                      }}
                      className={`w-full px-1.5 flex items-center justify-between leading-[19px] hover:bg-white/[0.04] ${
                        isPausedLine
                          ? 'bg-amber-500/25 text-amber-200 font-semibold'
                          : hasErr
                          ? 'bg-red-500/20 text-red-400 font-semibold'
                          : isJumped
                          ? 'bg-[#3b82f6]/20 text-[#3b82f6] font-semibold'
                          : cursorInfo.line === ln
                          ? 'text-[#E6EBF5]'
                          : 'text-[#556075]'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          hasBp ? 'bg-red-500' : 'bg-transparent'
                        }`}
                      />
                      <span>{ln}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative flex-1 min-w-0 min-h-0 overflow-hidden bg-[#18181b]">
                <pre
                  ref={highlightPreRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 m-0 p-2 overflow-hidden whitespace-pre font-mono text-[12px] leading-[19px]"
                >
                  {codeLines.map((line, idx) => (
                    <div
                      key={idx}
                      className={
                        pausedLineInActive === idx + 1
                          ? 'bg-amber-500/15'
                          : errorLineSet.has(idx + 1)
                          ? 'bg-red-500/10'
                          : highlightedLine === idx + 1
                          ? 'bg-[#3b82f6]/10'
                          : ''
                      }
                    >
                      {renderHighlightedLine(line, idx)}
                    </div>
                  ))}
                </pre>

                <textarea
                  ref={textareaRef}
                  data-testid="csharp-code-textarea"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoComplete="off"
                  readOnly={readOnly}
                  value={activeDraft}
                  onScroll={syncScroll}
                  onClick={updateCursorInfo}
                  onKeyUp={updateCursorInfo}
                  onKeyDown={handleEditorKeyDown}
                  onChange={(e) => {
                    const val = e.target.value;
                    const caret = e.target.selectionStart ?? val.length;
                    setDrafts((prev) => ({ ...prev, [activeScript.filename]: val }));
                    updateCursorInfo();
                    setAcCursorOffset(caret);
                    if (caret > 0 && val[caret - 1] === '.') {
                      setAcFilter('');
                      setAcIndex(0);
                      setShowAutocomplete(true);
                    }
                    // Live parse diagnostics preview
                    const preview = csharpRuntime.compileScriptSource(activeScript.filename, val);
                    setDiagnosticsMap((prev) => ({ ...prev, [activeScript.filename]: preview.diagnostics }));
                  }}
                  className="relative z-10 w-full h-full p-2 bg-transparent text-transparent caret-white resize-none focus:outline-none whitespace-pre overflow-auto font-mono text-[12px] leading-[19px] selection:bg-[#38BDF8]/25"
                />

                {showAutocomplete && completionItems.length > 0 && (
                  <div className="absolute right-3 top-2 z-30 w-72 max-h-48 overflow-y-auto bg-[#0D1119] border border-white/[0.15] rounded-sm shadow-2xl">
                    <div className="px-2 py-1 border-b border-white/[0.08] flex items-center justify-between text-[10px] text-[#8F98AB]">
                      <span>ORVEX C# IntelliSense</span>
                      <button
                        type="button"
                        onClick={() => setShowAutocomplete(false)}
                        className="hover:text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    {completionItems.map((item, idx) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => insertCompletion(item.insertText)}
                        className={`w-full px-2 py-1 text-left flex flex-col gap-0.5 text-[11px] ${
                          idx === acIndex
                            ? 'bg-[#182030] text-white'
                            : 'text-[#CFD5E0] hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="font-mono truncate">{item.label}</span>
                          <span className="text-[9px] text-[#7C8598] shrink-0">{item.kind}</span>
                        </div>
                        {item.detail && (
                          <span className="text-[9px] font-mono text-[#7C8598] truncate w-full">
                            {item.detail}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-[#6D768A]">
              Select or create a .cs script to begin editing.
            </div>
          )}
        </div>

        {/* Collapsible Bottom Sub-Strip: Diagnostics / Debugger / Serialized Fields / Tests & Profiler / API */}
        <div className="border-t border-white/[0.08] bg-[#09090b] shrink-0">
          <div className="h-6 px-2 flex items-center justify-between border-b border-white/[0.06] text-[10px]">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'diagnostics', label: `Diagnostics (${activeDiagnostics.length})` },
                  {
                    id: 'debugger',
                    label: debugSnapshot
                      ? `Debugger (PAUSED Ln ${debugSnapshot.line})`
                      : `Debugger (${allBreakpoints.length} BP)`,
                  },
                  { id: 'fields', label: `[SerializeField] (${serializedFields.length})` },
                  { id: 'symbols', label: `Symbols (${symbolOutline.length})` },
                  { id: 'tests', label: `Tests (${testResults.length}) & Profiler` },
                  { id: 'api', label: 'ORVEX API Snippets' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`csharp-strip-tab-${tab.id}`}
                  onClick={() => {
                    setStripTab(tab.id);
                    setStripExpanded(true);
                  }}
                  className={`px-2 py-0.5 rounded-sm font-medium ${
                    stripTab === tab.id && stripExpanded
                      ? tab.id === 'debugger' && debugSnapshot
                        ? 'bg-amber-500/25 text-amber-200'
                        : 'bg-[#27272a] text-white'
                      : 'text-[#8B94A7] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setStripExpanded((v) => !v)}
              className="text-[#8B94A7] hover:text-white p-0.5"
              aria-label="Toggle C# inspector strip"
            >
              {stripExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {stripExpanded && (
            <div className="h-28 overflow-y-auto px-2.5 py-1.5 text-[11px]">
              {stripTab === 'diagnostics' && (
                activeDiagnostics.length === 0 ? (
                  <div className="flex items-center gap-1.5 text-emerald-400 font-mono text-[10px]">
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>0 compile errors in {activeFilename || 'project'}.</span>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between pb-1 border-b border-white/[0.06]">
                      <span className="text-[10px] text-red-300 font-mono">
                        {activeDiagnostics.length} diagnostic(s)
                      </span>
                      <button
                        type="button"
                        data-testid="csharp-ai-autofix-btn"
                        disabled={readOnly}
                        onClick={() => void handleAiAutoFix()}
                        className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-[10px] font-semibold text-white"
                      >
                        <Sparkles className="w-2.5 h-2.5" aria-hidden="true" />
                        <span>AI Auto-Fix</span>
                      </button>
                    </div>
                    {activeDiagnostics.map((d, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setHighlightedLine(d.line)}
                        className="w-full text-left flex items-center gap-2 font-mono text-[10px] text-red-400 hover:bg-white/[0.03] px-1 py-0.5 rounded-sm"
                      >
                        <span className="tabular-nums shrink-0">
                          Ln {d.line}:{d.column}
                        </span>
                        <span className="truncate">{d.message}</span>
                      </button>
                    ))}
                  </div>
                )
              )}

              {stripTab === 'debugger' && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[10px] font-mono">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[#8F98AB]">
                      <span>Call Stack ({debugSnapshot?.callStack.length ?? 0})</span>
                      {allBreakpoints.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            csharpRuntime.clearBreakpoints();
                            setBpVersion((v) => v + 1);
                          }}
                          className="text-[9px] text-red-300 hover:text-red-200"
                        >
                          Clear BPs ({allBreakpoints.length})
                        </button>
                      )}
                    </div>
                    {debugSnapshot ? (
                      <div className="space-y-0.5 max-h-20 overflow-y-auto">
                        {debugSnapshot.callStack.map((frame, i) => (
                          <div
                            key={i}
                            className="px-1.5 py-0.5 rounded-sm bg-[#0D1119] border border-white/[0.06] text-amber-200 truncate"
                          >
                            {frame.className}.{frame.methodName}() : Ln {frame.line}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[#7C8598]">
                        Click a gutter line number to toggle a red breakpoint, then press Play.
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <span className="text-[#8F98AB] block">Locals &amp; Instance Fields</span>
                    {debugSnapshot ? (
                      <div className="space-y-0.5 max-h-20 overflow-y-auto">
                        {Object.entries(debugSnapshot.locals).map(([k, v]) => (
                          <div key={`l-${k}`} className="flex justify-between px-1.5 py-0.5 bg-[#0D1119] rounded-sm">
                            <span className="text-sky-300">{k}</span>
                            <span className="text-emerald-300">{String(v)}</span>
                          </div>
                        ))}
                        {Object.entries(debugSnapshot.fields).map(([k, v]) => (
                          <div key={`f-${k}`} className="flex justify-between px-1.5 py-0.5 bg-[#0D1119] rounded-sm">
                            <span className="text-[#CBD3E1]">this.{k}</span>
                            <span className="text-[#38BDF8]">{String(v)}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[#7C8598]">Paused variables will inspect here.</div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <span className="text-[#8F98AB] block">Watch Evaluator</span>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        data-testid="csharp-watch-input"
                        value={watchExpr}
                        onChange={(e) => setWatchExpr(e.target.value)}
                        placeholder="e.g. speed * 2"
                        className="flex-1 bg-[#18181b] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-white min-w-0"
                      />
                      <button
                        type="button"
                        data-testid="csharp-watch-eval-btn"
                        onClick={() => {
                          const res = csharpRuntime.evalWatchExpression(watchExpr);
                          setWatchHistory((prev) => [
                            {
                              expr: watchExpr,
                              value: res.ok ? String(res.value) : String(res.value || 'Error'),
                              ok: res.ok,
                            },
                            ...prev.slice(0, 6),
                          ]);
                        }}
                        className="px-2 py-0.5 rounded-sm bg-[#3b82f6] text-white font-semibold shrink-0"
                      >
                        Eval
                      </button>
                    </div>
                    <div className="space-y-0.5 max-h-14 overflow-y-auto">
                      {watchHistory.map((item, i) => (
                        <div
                          key={i}
                          className={`flex justify-between px-1.5 py-0.5 rounded-sm bg-[#0D1119] ${
                            item.ok ? 'text-emerald-300' : 'text-red-400'
                          }`}
                        >
                          <span className="truncate">{item.expr}</span>
                          <span className="shrink-0">= {item.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {stripTab === 'fields' && (
                serializedFields.length === 0 ? (
                  <div className="text-[10px] text-[#7C8598]">
                    Add [SerializeField] or public fields to expose properties in the Entity Inspector.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5 font-mono text-[10px]">
                    {serializedFields.map((f) => (
                      <div
                        key={f.name}
                        className="px-2 py-1 rounded-sm bg-[#0D1119] border border-white/[0.06] flex items-center justify-between gap-1.5"
                      >
                        <span className="text-[#E6EBF5] truncate">{f.name}</span>
                        <span className="text-[#38BDF8] shrink-0">
                          {f.fieldType}={String(f.defaultValue)}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              )}

              {stripTab === 'symbols' && (
                symbolOutline.length === 0 ? (
                  <div className="text-[10px] text-[#7C8598]">
                    No C# classes, fields, or methods detected in active script.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5 font-mono text-[10px]">
                    {symbolOutline.map((sym, idx) => (
                      <button
                        key={`${sym.name}-${idx}`}
                        type="button"
                        onClick={() => setHighlightedLine(sym.line)}
                        className="px-2 py-1 rounded-sm bg-[#0D1119] hover:bg-[#161C28] border border-white/[0.06] flex items-center justify-between gap-1.5 text-left"
                      >
                        <span className="truncate text-[#E6EBF5]">
                          <span className="text-emerald-400 mr-1">{sym.kind[0].toUpperCase()}</span>
                          {sym.name}
                        </span>
                        <span className="text-[#7C8598] shrink-0">Ln {sym.line}</span>
                      </button>
                    ))}
                  </div>
                )
              )}

              {stripTab === 'tests' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[10px] font-mono">
                  <div className="space-y-1">
                    {testResults.length === 0 ? (
                      <div className="text-[#7C8598]">
                        Click "Run [Test]" to execute [Test] / Test* methods using Assert.AreEqual / IsTrue.
                      </div>
                    ) : (
                      testResults.map((tr, idx) => (
                        <div
                          key={idx}
                          className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded-sm bg-[#0D1119] ${
                            tr.passed ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          <span className="truncate">
                            {tr.passed ? 'PASS' : 'FAIL'} · {tr.className}.{tr.methodName}
                          </span>
                          <span className="tabular-nums shrink-0 text-[#9AA3B5]">
                            {tr.durationMs}ms · {tr.message}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="space-y-1">
                    {scriptProfiles.length === 0 ? (
                      <div className="text-[#7C8598]">
                        Enter Play Mode to collect per-class C# VM execution timings.
                      </div>
                    ) : (
                      scriptProfiles.map((sp) => (
                        <div
                          key={sp.className}
                          className="flex items-center justify-between px-1.5 py-0.5 rounded-sm bg-[#0D1119] text-[#CFD5E0] tabular-nums"
                        >
                          <span>{sp.className}</span>
                          <span className="text-[#38BDF8]">
                            {sp.calls} calls · {sp.avgMs}ms avg
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {stripTab === 'api' && (
                <div className="flex flex-wrap gap-1">
                  {csharpRuntime.getCompletionItems().map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={readOnly}
                      onClick={() => insertCompletion(item.insertText)}
                      title={item.detail}
                      className="px-2 py-0.5 rounded-sm bg-[#0D1119] hover:bg-[#161C28] border border-white/[0.08] font-mono text-[10px] text-[#CBD3E1]"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
