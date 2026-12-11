import React, { Component, ErrorInfo, ReactNode, StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import './index.css';
import { Viewport3D } from './components/Viewport3D';
import { OrvexAudioRuntime } from './engine/audio';
import { CSharpRuntime } from './engine/csharpRuntime';
import { clampEnvironmentSettings } from './engine/environment';
import { initRapierPhysics } from './engine/physicsWorld';
import { createDefaultScene } from './engine/sceneOps';
import { migrateSceneDocument } from './engine/sceneSerialization';
import { PlayState, SceneDocument, ViewportTelemetry } from './engine/types';

interface ExportManifest {
  projectName?: string;
  startScene?: string;
  buildHash?: string;
  scenes?: string[];
  scripts?: string[];
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class PlayerErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected runtime exception in ORVEX Player.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ORVEX Standalone Player]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen bg-[#090B0E] text-[#E6EBF5] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-sm bg-[#11141B] border border-red-500/35 p-5 space-y-3">
            <h1 className="text-sm font-bold text-red-400">Standalone Runtime Crashed</h1>
            <p className="text-xs font-mono text-[#CFD5E0] break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-1.5 rounded-sm bg-[#F06A35] hover:bg-[#D95B29] text-xs font-semibold text-white"
            >
              Reload Runtime
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function normalizeSceneFilename(raw: string): string {
  const base = raw.replace(/^Scenes\//i, '').trim();
  if (!base) return 'MainScene.orvexscene';
  return base.endsWith('.orvexscene') ? base : `${base}.orvexscene`;
}

const StandalonePlayer: React.FC = () => {
  const csharpRuntime = useMemo(() => new CSharpRuntime(), []);
  const audioRuntimeRef = useRef<OrvexAudioRuntime | null>(null);
  const hasManifestRef = useRef<boolean>(false);

  const [sceneDoc, setSceneDoc] = useState<SceneDocument>(() => createDefaultScene());
  const [initialScene, setInitialScene] = useState<SceneDocument | null>(null);
  const [projectTitle, setProjectTitle] = useState<string>('ORVEX Build');
  const [availableScenes, setAvailableScenes] = useState<string[]>([]);
  const [activeSceneFile, setActiveSceneFile] = useState<string>('MainScene.orvexscene');
  const [playState, setPlayState] = useState<PlayState>('edit');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<ViewportTelemetry | null>(null);
  const [muted, setMuted] = useState<boolean>(false);
  const [consoleOpen, setConsoleOpen] = useState<boolean>(false);
  const [logs, setLogs] = useState<Array<{ level: string; source: string; message: string; time: string }>>([]);
  const [snapshotStatus, setSnapshotStatus] = useState<string | null>(null);

  const handleConsoleLog = useCallback(
    (level: string, source: string, message: string) => {
      setLogs((prev) => [
        ...prev.slice(-119),
        { level, source, message, time: new Date().toLocaleTimeString() },
      ]);
    },
    [],
  );

  const loadSceneByName = useCallback(async (sceneTarget: string) => {
    const filename = normalizeSceneFilename(sceneTarget);
    let rawScene: unknown = null;
    if (hasManifestRef.current) {
      const scRes = await fetch(`./Scenes/${encodeURIComponent(filename)}`);
      if (scRes.ok) {
        rawScene = await scRes.json();
      }
    } else {
      const scRes = await fetch(`/api/scene?name=${encodeURIComponent(filename)}`);
      if (scRes.ok) {
        const payload = await scRes.json();
        rawScene = payload?.scene ?? payload;
      }
    }
    if (!rawScene || typeof rawScene !== 'object') {
      throw new Error(`Scene "${filename}" could not be loaded.`);
    }
    const { scene: migrated } = migrateSceneDocument(rawScene);
    const normalized: SceneDocument = {
      ...migrated,
      environment: clampEnvironmentSettings(migrated.environment),
    };
    setActiveSceneFile(filename);
    setInitialScene(normalized);
    setPlayState('edit');
    setSceneDoc(normalized);
    requestAnimationFrame(() => setPlayState('play'));
  }, []);

  const boot = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    await initRapierPhysics();

    try {
      const urlSceneParam =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('scene')?.trim() || ''
          : '';

      const manifestRes = await fetch('./ExportManifest.json');
      if (manifestRes.ok) {
        hasManifestRef.current = true;
        const manifest = (await manifestRes.json()) as ExportManifest;
        if (manifest.projectName) setProjectTitle(manifest.projectName);
        const scenesList = (manifest.scenes ?? []).map(normalizeSceneFilename);
        if (scenesList.length > 0) setAvailableScenes(scenesList);
        const targetScene = normalizeSceneFilename(
          urlSceneParam ||
            manifest.startScene ||
            scenesList[0] ||
            'MainScene.orvexscene',
        );

        const scriptFiles = manifest.scripts ?? [];
        await Promise.all(
          scriptFiles.map(async (relScript) => {
            const clean = relScript.replace(/^Assets\/Scripts\//i, '');
            const scRes = await fetch(`./Assets/Scripts/${clean}`);
            if (scRes.ok) {
              const code = await scRes.text();
              csharpRuntime.compileScriptSource(clean, code);
            }
          }),
        );

        await loadSceneByName(targetScene);
      } else {
        hasManifestRef.current = false;
        const requestedScene = normalizeSceneFilename(urlSceneParam || 'MainScene.orvexscene');
        const [projRes, scriptsRes] = await Promise.all([
          fetch('/api/project'),
          fetch('/api/scripts'),
        ]);
        if (projRes.ok) {
          const p = await projRes.json();
          if (p?.config?.name) setProjectTitle(p.config.name);
          if (Array.isArray(p?.scenes)) {
            setAvailableScenes(p.scenes.map((s: string) => normalizeSceneFilename(s)));
          }
        }
        if (scriptsRes.ok) {
          const s = await scriptsRes.json();
          if (Array.isArray(s?.scripts)) {
            for (const sc of s.scripts) {
              csharpRuntime.compileScriptSource(sc.filename, sc.content);
            }
          }
        }
        await loadSceneByName(requestedScene);
      }
    } catch (err) {
      setErrorMsg((err as Error).message || 'Failed to load standalone runtime build');
    } finally {
      setLoading(false);
    }
  }, [csharpRuntime, loadSceneByName]);

  useEffect(() => {
    void boot();
  }, [boot]);

  useEffect(() => {
    const unlockAudio = () => {
      audioRuntimeRef.current?.unlock();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Backquote') {
        e.preventDefault();
        setConsoleOpen((v) => !v);
      } else if (e.code === 'Escape') {
        setPlayState((s) => (s === 'play' ? 'paused' : s === 'paused' ? 'play' : s));
      }
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleRestart = () => {
    if (!initialScene) return;
    setPlayState('edit');
    setSceneDoc(initialScene);
    requestAnimationFrame(() => setPlayState('play'));
  };

  const handleSaveSlot = () => {
    try {
      const key = `orvex_player_slot_${projectTitle}_${activeSceneFile}`;
      localStorage.setItem(
        key,
        JSON.stringify({ savedAt: new Date().toISOString(), sceneDoc }),
      );
      setSnapshotStatus(`Saved slot (${new Date().toLocaleTimeString()})`);
    } catch {
      setSnapshotStatus('Save failed (storage limit)');
    }
  };

  const handleLoadSlot = () => {
    try {
      const key = `orvex_player_slot_${projectTitle}_${activeSceneFile}`;
      const raw = localStorage.getItem(key);
      if (!raw) {
        setSnapshotStatus('No saved slot found');
        return;
      }
      const parsed = JSON.parse(raw) as { savedAt?: string; sceneDoc?: SceneDocument };
      if (parsed.sceneDoc) {
        setPlayState('edit');
        setSceneDoc(parsed.sceneDoc);
        requestAnimationFrame(() => setPlayState('play'));
        setSnapshotStatus(`Loaded slot (${parsed.savedAt ?? ''})`);
      }
    } catch {
      setSnapshotStatus('Failed to load saved slot');
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    audioRuntimeRef.current?.setBusConfig('Master', { muted: nextMuted });
  };

  const handleHudButtonClick = useCallback(
    (entityId: string, methodName: string) => {
      csharpRuntime.queueEntityMethod(entityId, methodName);
    },
    [csharpRuntime],
  );

  const handleSceneLoadRequest = useCallback(
    (sceneTarget: string) => {
      void loadSceneByName(sceneTarget).catch((err) => {
        setErrorMsg((err as Error).message || `Failed to switch scene to ${sceneTarget}`);
      });
    },
    [loadSceneByName],
  );

  return (
    <div className="h-screen w-screen bg-[#090B0E] text-[#E6EBF5] flex flex-col overflow-hidden select-none">
      <div className="h-10 px-4 border-b border-white/[0.08] bg-[#0E1116] flex items-center justify-between gap-3 shrink-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-semibold tracking-tight text-white truncate">
            {projectTitle}
          </span>
          {availableScenes.length > 1 ? (
            <select
              aria-label="Active Scene"
              value={activeSceneFile}
              onChange={(e) => handleSceneLoadRequest(e.target.value)}
              className="bg-[#141922] border border-white/[0.08] rounded-sm px-2 py-0.5 text-[11px] font-mono text-[#CFD5E0]"
            >
              {availableScenes.map((sc) => (
                <option key={sc} value={sc}>
                  {sc}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-[11px] font-mono text-[#7E8799] tabular-nums">
              {sceneDoc.sceneName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#9BA3B4]">
          {telemetry && (
            <>
              <span>{telemetry.fps} FPS</span>
              <span className="text-white/20">·</span>
              <span>{telemetry.physicsBackend ?? 'Physics'}</span>
              <span className="text-white/20">·</span>
            </>
          )}
          <button
            type="button"
            onClick={() => setConsoleOpen((v) => !v)}
            className={`px-2 py-1 rounded-sm border text-[11px] whitespace-nowrap shrink-0 ${
              consoleOpen
                ? 'bg-[#38BDF8]/15 border-[#38BDF8]/40 text-[#38BDF8]'
                : 'bg-[#141922] hover:bg-[#1C222E] border-white/[0.08] text-white'
            }`}
          >
            Console ({logs.length})
          </button>
          <button
            type="button"
            onClick={handleToggleMute}
            title={muted ? 'Unmute Master Audio' : 'Mute Master Audio'}
            className="flex items-center gap-1 px-2 py-1 rounded-sm bg-[#141922] hover:bg-[#1C222E] border border-white/[0.08] text-white whitespace-nowrap shrink-0"
          >
            {muted ? (
              <VolumeX className="w-3 h-3 text-red-400" aria-hidden="true" />
            ) : (
              <Volume2 className="w-3 h-3 text-emerald-400" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setPlayState((s) => (s === 'play' ? 'paused' : 'play'))}
            className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#141922] hover:bg-[#1C222E] border border-white/[0.08] text-white whitespace-nowrap shrink-0"
          >
            {playState === 'play' ? (
              <>
                <Pause className="w-3 h-3" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3" aria-hidden="true" />
                <span>Resume</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleRestart}
            className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#F06A35] hover:bg-[#D95B29] text-white font-semibold whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Restart</span>
          </button>
        </div>
      </div>

      <div className="flex-1 relative min-h-0 flex">
        {loading ? (
          <div className="m-auto text-xs font-mono text-[#8F98AB]">
            Initializing ORVEX Standalone Runtime...
          </div>
        ) : errorMsg ? (
          <div className="m-auto max-w-md text-center space-y-3 p-4">
            <div className="text-xs font-mono text-red-400">{errorMsg}</div>
            <button
              type="button"
              onClick={() => void boot()}
              className="px-3 py-1.5 rounded-sm bg-[#F06A35] hover:bg-[#D95B29] text-xs font-semibold text-white"
            >
              Retry Boot
            </button>
          </div>
        ) : (
          <Viewport3D
            sceneDoc={sceneDoc}
            selectedId={null}
            playState={playState}
            viewMode="game"
            stepSignal={0}
            focusSignal={0}
            gizmoOp="select"
            gizmoSpace="world"
            showGrid={false}
            cameraSequencerCuts={sceneDoc.cameraSequencerCuts}
            csharpRuntime={csharpRuntime}
            onTelemetrySample={setTelemetry}
            onConsoleLog={handleConsoleLog}
            onSelectEntity={() => {}}
            onTransformCommit={() => {}}
            onHudButtonClick={handleHudButtonClick}
            onAudioRuntimeReady={(audio) => {
              audioRuntimeRef.current = audio;
              audio.setBusConfig('Master', { muted });
            }}
            onSceneLoadRequest={handleSceneLoadRequest}
          />
        )}

        {!loading && !errorMsg && playState === 'paused' && (
          <div className="absolute inset-0 bg-black/75 z-30 flex items-center justify-center p-4">
            <div className="w-full max-w-xs rounded-sm bg-[#11141B] border border-white/15 p-5 space-y-3 shadow-2xl">
              <div className="text-xs font-mono uppercase tracking-wider text-[#38BDF8]">
                Runtime Paused
              </div>
              <h2 className="text-sm font-bold text-white">{projectTitle}</h2>
              {snapshotStatus && (
                <div className="text-[11px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2 py-1 rounded-sm">
                  {snapshotStatus}
                </div>
              )}
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPlayState('play')}
                  className="w-full py-1.5 rounded-sm bg-[#38BDF8] hover:bg-[#0EA5E9] text-xs font-semibold text-[#090B0E]"
                >
                  Resume Game
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleSaveSlot}
                    className="py-1.5 rounded-sm bg-[#1C222E] hover:bg-[#252D3D] border border-white/10 text-xs text-white"
                  >
                    Save Slot
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSlot}
                    className="py-1.5 rounded-sm bg-[#1C222E] hover:bg-[#252D3D] border border-white/10 text-xs text-white"
                  >
                    Load Slot
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleRestart}
                  className="w-full py-1.5 rounded-sm bg-[#F06A35] hover:bg-[#D95B29] text-xs font-semibold text-white"
                >
                  Restart Scene
                </button>
              </div>
            </div>
          </div>
        )}

        {consoleOpen && (
          <div className="absolute bottom-0 left-0 right-0 h-44 bg-[#0B0E14]/95 border-t border-white/15 z-40 flex flex-col">
            <div className="px-3 py-1.5 border-b border-white/10 flex items-center justify-between text-[11px] font-mono text-[#9BA3B4]">
              <span>Runtime Console (~ to toggle)</span>
              <button
                type="button"
                onClick={() => setLogs([])}
                className="px-2 py-0.5 rounded bg-[#141922] hover:bg-[#1C222E] text-[10px] text-white"
              >
                Clear
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1 font-mono text-[11px]">
              {logs.length === 0 ? (
                <div className="text-[#6B7280]">No runtime log entries yet.</div>
              ) : (
                logs.map((entry, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span className="text-[#6B7280] shrink-0">[{entry.time}]</span>
                    <span
                      className={
                        entry.level === 'ERROR'
                          ? 'text-red-400'
                          : entry.level === 'WARN'
                            ? 'text-amber-300'
                            : 'text-sky-300'
                      }
                    >
                      [{entry.source}]
                    </span>
                    <span className="text-[#E6EBF5] break-all">{entry.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

createRoot(document.getElementById('player-root')!).render(
  <StrictMode>
    <PlayerErrorBoundary>
      <StandalonePlayer />
    </PlayerErrorBoundary>
  </StrictMode>,
);
