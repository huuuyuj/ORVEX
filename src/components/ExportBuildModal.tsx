import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Package, Play, X } from 'lucide-react';
import { ProjectConfig } from '../engine/types';

export type ExportTargetPlatform =
  | 'WebStandalone'
  | 'DesktopManifest'
  | 'EmscriptenWasm'
  | 'DedicatedServer';
export type ExportBuildProfile = 'Release' | 'Debug';

interface ExportBuildModalProps {
  open: boolean;
  onClose: () => void;
  projectConfig: ProjectConfig;
  activeSceneFilename: string;
  sceneFiles: string[];
  onExported?: (message: string) => void;
}

interface ExportResultState {
  ok: boolean;
  message: string;
  exportDir?: string;
  manifest?: Record<string, unknown>;
}

export const ExportBuildModal: React.FC<ExportBuildModalProps> = ({
  open,
  onClose,
  projectConfig,
  activeSceneFilename,
  sceneFiles,
  onExported,
}) => {
  const [buildName, setBuildName] = useState(projectConfig.name || 'OrvexGame');
  const [targetPlatform, setTargetPlatform] = useState<ExportTargetPlatform>('WebStandalone');
  const [buildProfile, setBuildProfile] = useState<ExportBuildProfile>('Release');
  const [startScene, setStartScene] = useState(
    activeSceneFilename || projectConfig.startScene?.split('/').pop() || 'MainScene.orvexscene',
  );
  const [selectedScenes, setSelectedScenes] = useState<string[]>(sceneFiles);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExportResultState | null>(null);
  const [copiedManifest, setCopiedManifest] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBuildName(projectConfig.name || 'OrvexGame');
    const available = sceneFiles.length > 0 ? sceneFiles : [activeSceneFilename];
    setSelectedScenes(available);
    setStartScene(
      available.includes(activeSceneFilename) ? activeSceneFilename : available[0] || 'MainScene.orvexscene',
    );
    setResult(null);
  }, [open, projectConfig.name, activeSceneFilename, sceneFiles]);

  if (!open) return null;

  const availableScenes = sceneFiles.length > 0 ? sceneFiles : [activeSceneFilename];

  const toggleSceneIncluded = (filename: string) => {
    setSelectedScenes((prev) => {
      if (prev.includes(filename)) {
        if (prev.length <= 1) return prev;
        const next = prev.filter((f) => f !== filename);
        if (startScene === filename && next[0]) setStartScene(next[0]);
        return next;
      }
      return [...prev, filename];
    });
  };

  const handleRunExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      if (targetPlatform === 'EmscriptenWasm') {
        const res = await fetch('/api/export/wasm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            buildName: buildName.trim() || `${projectConfig.name}_wasm`,
          }),
        });
        const data = await res.json();
        if (res.ok && data?.ok) {
          const msg = `Generated C++20 Emscripten WebAssembly toolchain & CI pipeline (${data.wasmManifest?.cppSourceCount ?? 0} .cpp files).`;
          setResult({
            ok: true,
            message: msg,
            exportDir: data.outputDir,
            manifest: data.wasmManifest,
          });
          onExported?.(`Emscripten WASM pipeline exported to ${data.outputDir}`);
        } else {
          setResult({ ok: false, message: data?.error || 'WASM export failed.' });
        }
        return;
      }

      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetName: buildName.trim() || projectConfig.name,
          buildProfile,
          targetPlatform,
          startScene,
          selectedScenes,
        }),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        const msg = `Exported ${targetPlatform} (${buildProfile}) build for '${buildName.trim() || projectConfig.name}'.`;
        setResult({
          ok: true,
          message: msg,
          exportDir: data.exportDir || data.outputDir,
          manifest: data.manifest,
        });
        onExported?.(`Game exported to ${data.exportDir || data.outputDir}`);
      } else {
        setResult({
          ok: false,
          message: data?.error || 'Export failed.',
        });
      }
    } catch (err) {
      setResult({
        ok: false,
        message: (err as Error).message,
      });
    } finally {
      setBusy(false);
    }
  };

  const manifestJson = result?.manifest ? JSON.stringify(result.manifest, null, 2) : '';
  const playerUrl = `/player.html?scene=${encodeURIComponent(startScene)}`;

  const handleCopyManifest = () => {
    if (!manifestJson) return;
    navigator.clipboard?.writeText(manifestJson).then(() => {
      setCopiedManifest(true);
      setTimeout(() => setCopiedManifest(false), 1800);
    });
  };

  const handleDownloadManifest = () => {
    if (!manifestJson) return;
    const blob = new Blob([manifestJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(buildName.trim() || 'OrvexGame').replace(/[^a-zA-Z0-9_-]/g, '_')}_ExportManifest.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      data-testid="export-modal"
      data-ui-capture="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleRunExport}
        onClick={(e) => e.stopPropagation()}
        className="orvex-modal-enter w-full max-w-xl rounded-sm bg-[#18181b] border border-white/15 shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-5 py-3.5 border-b border-white/[0.08] bg-[#09090b] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-white">Build &amp; Export Game Package</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-sm hover:bg-white/10 text-[#8f98ab] hover:text-white"
            aria-label="Close Export Modal"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[#9aa3b5]">Build Target Name</span>
              <input
                type="text"
                required
                value={buildName}
                onChange={(e) => setBuildName(e.target.value)}
                className="w-full bg-[#09090b] border border-white/15 rounded-sm px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#3b82f6]"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[#9aa3b5]">Start Scene</span>
              <select
                value={startScene}
                onChange={(e) => {
                  const next = e.target.value;
                  setStartScene(next);
                  if (!selectedScenes.includes(next)) {
                    setSelectedScenes((prev) => [...prev, next]);
                  }
                }}
                className="w-full bg-[#09090b] border border-white/15 rounded-sm px-2.5 py-1.5 text-xs font-mono text-white"
              >
                {availableScenes.map((sc) => (
                  <option key={sc} value={sc}>
                    {sc}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[#9aa3b5]">Target Platform</span>
              <select
                value={targetPlatform}
                onChange={(e) => setTargetPlatform(e.target.value as ExportTargetPlatform)}
                className="w-full bg-[#09090b] border border-white/15 rounded-sm px-2.5 py-1.5 text-xs text-white"
              >
                <option value="WebStandalone">WebGL2 Standalone Player</option>
                <option value="DedicatedServer">Dedicated Server Build (Node.js Headless + Docker)</option>
                <option value="DesktopManifest">Desktop C++20 / .NET 10 Manifest</option>
                <option value="EmscriptenWasm">C++20 WebAssembly (Emscripten + CI)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[#9aa3b5]">Build Profile</span>
              <select
                value={buildProfile}
                onChange={(e) => setBuildProfile(e.target.value as ExportBuildProfile)}
                className="w-full bg-[#09090b] border border-white/15 rounded-sm px-2.5 py-1.5 text-xs text-white"
              >
                <option value="Release">Release (Optimized)</option>
                <option value="Debug">Debug (Symbols &amp; Telemetry)</option>
              </select>
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#9aa3b5]">
                Scenes Included ({selectedScenes.length}/{availableScenes.length})
              </span>
              <span className="text-[10px] font-mono text-[#6D768A]">
                Start: {startScene}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2.5 rounded-sm bg-[#09090b] border border-white/[0.08] max-h-28 overflow-y-auto">
              {availableScenes.map((sc) => {
                const checked = selectedScenes.includes(sc);
                return (
                  <label
                    key={sc}
                    className="flex items-center gap-2 text-[11px] font-mono text-[#CFD5E0] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSceneIncluded(sc)}
                    />
                    <span className="truncate">{sc}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {result && (
            <div className="space-y-2">
              <p className={result.ok ? 'text-emerald-300 font-medium' : 'text-red-400'}>
                {result.message}
              </p>
              {result.ok && result.manifest && (
                <div className="p-3 rounded-sm bg-[#09090b] border border-white/10 font-mono text-[11px] space-y-1.5 text-[#cfd5e0]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-white">Output: {result.exportDir}</span>
                    {typeof result.manifest.buildHash === 'string' && (
                      <span className="shrink-0 text-[#38BDF8] tabular-nums">
                        #{result.manifest.buildHash}
                        {result.manifest.incrementalReused ? ' (cached)' : ''}
                      </span>
                    )}
                  </div>
                  <div className="tabular-nums text-[#9aa3b5]">
                    Scenes: {Array.isArray(result.manifest.scenes) ? result.manifest.scenes.length : 1} · Scripts:{' '}
                    {Array.isArray(result.manifest.scripts) ? result.manifest.scripts.length : 0} · Assets:{' '}
                    {Array.isArray(result.manifest.assets) ? result.manifest.assets.length : 0}
                    {Array.isArray(result.manifest.assetManifest)
                      ? ` · SHA-256 Files: ${result.manifest.assetManifest.length}`
                      : ''}
                  </div>
                  <div className="text-[#8f98ab]">
                    Runtime: {String(result.manifest.dotnetStatus ?? result.manifest.emccVersion ?? 'OrvexAST VM')}
                  </div>
                  {typeof result.manifest.compiledWasm === 'boolean' && (
                    <div className="text-[#9aa3b5]">
                      WASM Binary: {result.manifest.compiledWasm ? 'Compiled (OrvexRuntime.wasm)' : 'Toolchain & Loader Ready'} · Files:{' '}
                      {Array.isArray(result.manifest.generatedFiles)
                        ? (result.manifest.generatedFiles as unknown[]).map(String).join(', ')
                        : ''}
                    </div>
                  )}
                  {Array.isArray(result.manifest.validationWarnings) &&
                    result.manifest.validationWarnings.length > 0 && (
                      <div className="p-2 rounded-sm bg-amber-500/10 border border-amber-500/25 text-amber-300 space-y-0.5">
                        {result.manifest.validationWarnings.map((warn, i) => (
                          <div key={i}>{String(warn)}</div>
                        ))}
                      </div>
                    )}
                  <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-white/[0.08]">
                    {typeof result.manifest.zipUrl === 'string' && (
                      <a
                        href={result.manifest.zipUrl}
                        download={typeof result.manifest.zipFilename === 'string' ? result.manifest.zipFilename : undefined}
                        data-testid="export-download-zip-btn"
                        className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] text-[11px] font-sans font-semibold text-white"
                      >
                        <Download className="w-3 h-3" aria-hidden="true" />
                        <span>
                          Download Standalone .ZIP
                          {typeof result.manifest.zipSizeBytes === 'number'
                            ? ` (${Math.max(1, Math.round(result.manifest.zipSizeBytes / 1024))} KB)`
                            : ''}
                        </span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyManifest}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 text-[11px] text-[#E6EBF5]"
                    >
                      {copiedManifest ? (
                        <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>{copiedManifest ? 'Copied Manifest' : 'Copy Manifest'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadManifest}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 text-[11px] text-[#E6EBF5]"
                    >
                      <Download className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
                      <span>Download JSON</span>
                    </button>
                    {targetPlatform !== 'DedicatedServer' && (
                      <a
                        href={playerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#16A34A] hover:bg-[#15803D] text-[11px] font-sans font-semibold text-white"
                      >
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        <span>Launch Standalone Player</span>
                        <ExternalLink className="w-3 h-3 opacity-80" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-[#09090b] border-t border-white/[0.08] flex items-center justify-between gap-2">
          <a
            href={playerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-[11px] font-medium text-[#38BDF8] hover:underline"
          >
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
            <span>Preview Standalone Runtime</span>
          </a>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="close-export-modal"
              onClick={onClose}
              className="px-3 py-1.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-xs font-medium text-[#CBD3E1]"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={busy || selectedScenes.length === 0}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{busy ? 'Building...' : 'Build Package'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
