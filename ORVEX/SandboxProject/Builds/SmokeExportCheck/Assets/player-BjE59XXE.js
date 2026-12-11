import { Bt as RotateCcw, Gt as require_react, Ht as Pause, Kt as __toESM, Lt as require_jsx_runtime, Ot as clampEnvironmentSettings, Rt as VolumeX, Vt as Play, Wt as require_client, Y as CSharpRuntime, bt as initRapierPhysics, pt as migrateSceneDocument, t as Viewport3D, tt as createDefaultScene, zt as Volume2 } from "./src-BxKZzij5.js";
// src/playerMain.tsx
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
var import_client = require_client();
var import_jsx_runtime = require_jsx_runtime();
var PlayerErrorBoundary = class extends import_react.Component {
	constructor(..._args) {
		super(..._args);
		this.state = {
			hasError: false,
			message: ""
		};
	}
	static getDerivedStateFromError(error) {
		return {
			hasError: true,
			message: error?.message || "Unexpected runtime exception in ORVEX Player."
		};
	}
	componentDidCatch(error, info) {
		console.error("[ORVEX Standalone Player]", error, info.componentStack);
	}
	render() {
		if (this.state.hasError) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: "h-screen w-screen bg-[#090B0E] text-[#E6EBF5] flex items-center justify-center p-6",
			children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "max-w-md w-full rounded-sm bg-[#11141B] border border-red-500/35 p-5 space-y-3",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
						className: "text-sm font-bold text-red-400",
						children: "Standalone Runtime Crashed"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-xs font-mono text-[#CFD5E0] break-words",
						children: this.state.message
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						type: "button",
						onClick: () => window.location.reload(),
						className: "px-3 py-1.5 rounded-sm bg-[#F06A35] hover:bg-[#D95B29] text-xs font-semibold text-white",
						children: "Reload Runtime"
					})
				]
			})
		});
		return this.props.children;
	}
};
function normalizeSceneFilename(raw) {
	const base = raw.replace(/^Scenes\//i, "").trim();
	if (!base) return "MainScene.orvexscene";
	return base.endsWith(".orvexscene") ? base : `${base}.orvexscene`;
}
var StandalonePlayer = () => {
	const csharpRuntime = (0, import_react.useMemo)(() => new CSharpRuntime(), []);
	const audioRuntimeRef = (0, import_react.useRef)(null);
	const hasManifestRef = (0, import_react.useRef)(false);
	const [sceneDoc, setSceneDoc] = (0, import_react.useState)(() => createDefaultScene());
	const [initialScene, setInitialScene] = (0, import_react.useState)(null);
	const [projectTitle, setProjectTitle] = (0, import_react.useState)("ORVEX Build");
	const [availableScenes, setAvailableScenes] = (0, import_react.useState)([]);
	const [activeSceneFile, setActiveSceneFile] = (0, import_react.useState)("MainScene.orvexscene");
	const [playState, setPlayState] = (0, import_react.useState)("edit");
	const [loading, setLoading] = (0, import_react.useState)(true);
	const [errorMsg, setErrorMsg] = (0, import_react.useState)(null);
	const [telemetry, setTelemetry] = (0, import_react.useState)(null);
	const [muted, setMuted] = (0, import_react.useState)(false);
	const loadSceneByName = (0, import_react.useCallback)(async (sceneTarget) => {
		const filename = normalizeSceneFilename(sceneTarget);
		let rawScene = null;
		if (hasManifestRef.current) {
			const scRes = await fetch(`./Scenes/${encodeURIComponent(filename)}`);
			if (scRes.ok) rawScene = await scRes.json();
		} else {
			const scRes = await fetch(`/api/scene?name=${encodeURIComponent(filename)}`);
			if (scRes.ok) {
				const payload = await scRes.json();
				rawScene = payload?.scene ?? payload;
			}
		}
		if (!rawScene || typeof rawScene !== "object") throw new Error(`Scene "${filename}" could not be loaded.`);
		const { scene: migrated } = migrateSceneDocument(rawScene);
		const normalized = {
			...migrated,
			environment: clampEnvironmentSettings(migrated.environment)
		};
		setActiveSceneFile(filename);
		setInitialScene(normalized);
		setPlayState("edit");
		setSceneDoc(normalized);
		requestAnimationFrame(() => setPlayState("play"));
	}, []);
	const boot = (0, import_react.useCallback)(async () => {
		setLoading(true);
		setErrorMsg(null);
		await initRapierPhysics();
		try {
			const urlSceneParam = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("scene")?.trim() || "" : "";
			const manifestRes = await fetch("./ExportManifest.json");
			if (manifestRes.ok) {
				hasManifestRef.current = true;
				const manifest = await manifestRes.json();
				if (manifest.projectName) setProjectTitle(manifest.projectName);
				const scenesList = (manifest.scenes ?? []).map(normalizeSceneFilename);
				if (scenesList.length > 0) setAvailableScenes(scenesList);
				const targetScene = normalizeSceneFilename(urlSceneParam || manifest.startScene || scenesList[0] || "MainScene.orvexscene");
				const scriptFiles = manifest.scripts ?? [];
				await Promise.all(scriptFiles.map(async (relScript) => {
					const clean = relScript.replace(/^Assets\/Scripts\//i, "");
					const scRes = await fetch(`./Assets/Scripts/${clean}`);
					if (scRes.ok) {
						const code = await scRes.text();
						csharpRuntime.compileScriptSource(clean, code);
					}
				}));
				await loadSceneByName(targetScene);
			} else {
				hasManifestRef.current = false;
				const requestedScene = normalizeSceneFilename(urlSceneParam || "MainScene.orvexscene");
				const [projRes, scriptsRes] = await Promise.all([fetch("/api/project"), fetch("/api/scripts")]);
				if (projRes.ok) {
					const p = await projRes.json();
					if (p?.config?.name) setProjectTitle(p.config.name);
					if (Array.isArray(p?.scenes)) setAvailableScenes(p.scenes.map((s) => normalizeSceneFilename(s)));
				}
				if (scriptsRes.ok) {
					const s = await scriptsRes.json();
					if (Array.isArray(s?.scripts)) for (const sc of s.scripts) csharpRuntime.compileScriptSource(sc.filename, sc.content);
				}
				await loadSceneByName(requestedScene);
			}
		} catch (err) {
			setErrorMsg(err.message || "Failed to load standalone runtime build");
		} finally {
			setLoading(false);
		}
	}, [csharpRuntime, loadSceneByName]);
	(0, import_react.useEffect)(() => {
		boot();
	}, [boot]);
	(0, import_react.useEffect)(() => {
		const unlockAudio = () => {
			audioRuntimeRef.current?.unlock();
		};
		window.addEventListener("pointerdown", unlockAudio, { passive: true });
		window.addEventListener("keydown", unlockAudio, { passive: true });
		return () => {
			window.removeEventListener("pointerdown", unlockAudio);
			window.removeEventListener("keydown", unlockAudio);
		};
	}, []);
	const handleRestart = () => {
		if (!initialScene) return;
		setPlayState("edit");
		setSceneDoc(initialScene);
		requestAnimationFrame(() => setPlayState("play"));
	};
	const handleToggleMute = () => {
		const nextMuted = !muted;
		setMuted(nextMuted);
		audioRuntimeRef.current?.setBusConfig("Master", { muted: nextMuted });
	};
	const handleHudButtonClick = (0, import_react.useCallback)((entityId, methodName) => {
		csharpRuntime.queueEntityMethod(entityId, methodName);
	}, [csharpRuntime]);
	const handleSceneLoadRequest = (0, import_react.useCallback)((sceneTarget) => {
		loadSceneByName(sceneTarget).catch((err) => {
			setErrorMsg(err.message || `Failed to switch scene to ${sceneTarget}`);
		});
	}, [loadSceneByName]);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "h-screen w-screen bg-[#090B0E] text-[#E6EBF5] flex flex-col overflow-hidden select-none",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "h-10 px-4 border-b border-white/[0.08] bg-[#0E1116] flex items-center justify-between gap-3 shrink-0 z-30",
			children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex items-center gap-3 min-w-0",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: "text-xs font-semibold tracking-tight text-white truncate",
					children: projectTitle
				}), availableScenes.length > 1 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("select", {
					"aria-label": "Active Scene",
					value: activeSceneFile,
					onChange: (e) => handleSceneLoadRequest(e.target.value),
					className: "bg-[#141922] border border-white/[0.08] rounded-sm px-2 py-0.5 text-[11px] font-mono text-[#CFD5E0]",
					children: availableScenes.map((sc) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", {
						value: sc,
						children: sc
					}, sc))
				}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: "text-[11px] font-mono text-[#7E8799] tabular-nums",
					children: sceneDoc.sceneName
				})]
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#9BA3B4]",
				children: [
					telemetry && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [telemetry.fps, " FPS"] }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "text-white/20",
							children: "·"
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: telemetry.physicsBackend ?? "Physics" }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "text-white/20",
							children: "·"
						})
					] }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						type: "button",
						onClick: handleToggleMute,
						title: muted ? "Unmute Master Audio" : "Mute Master Audio",
						className: "flex items-center gap-1 px-2 py-1 rounded-sm bg-[#141922] hover:bg-[#1C222E] border border-white/[0.08] text-white whitespace-nowrap shrink-0",
						children: muted ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(VolumeX, {
							className: "w-3 h-3 text-red-400",
							"aria-hidden": "true"
						}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Volume2, {
							className: "w-3 h-3 text-emerald-400",
							"aria-hidden": "true"
						})
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						type: "button",
						onClick: () => setPlayState((s) => s === "play" ? "paused" : "play"),
						className: "flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#141922] hover:bg-[#1C222E] border border-white/[0.08] text-white whitespace-nowrap shrink-0",
						children: playState === "play" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pause, {
							className: "w-3 h-3",
							"aria-hidden": "true"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "Pause" })] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Play, {
							className: "w-3 h-3",
							"aria-hidden": "true"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "Resume" })] })
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
						type: "button",
						onClick: handleRestart,
						className: "flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#F06A35] hover:bg-[#D95B29] text-white font-semibold whitespace-nowrap shrink-0",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(RotateCcw, {
							className: "w-3 h-3",
							"aria-hidden": "true"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "Restart" })]
					})
				]
			})]
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: "flex-1 relative min-h-0 flex",
			children: loading ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "m-auto text-xs font-mono text-[#8F98AB]",
				children: "Initializing ORVEX Standalone Runtime..."
			}) : errorMsg ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "m-auto max-w-md text-center space-y-3 p-4",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: "text-xs font-mono text-red-400",
					children: errorMsg
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					onClick: () => void boot(),
					className: "px-3 py-1.5 rounded-sm bg-[#F06A35] hover:bg-[#D95B29] text-xs font-semibold text-white",
					children: "Retry Boot"
				})]
			}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Viewport3D, {
				sceneDoc,
				selectedId: null,
				playState,
				viewMode: "game",
				stepSignal: 0,
				focusSignal: 0,
				gizmoOp: "select",
				gizmoSpace: "world",
				showGrid: false,
				csharpRuntime,
				onTelemetrySample: setTelemetry,
				onSelectEntity: () => {},
				onTransformCommit: () => {},
				onHudButtonClick: handleHudButtonClick,
				onAudioRuntimeReady: (audio) => {
					audioRuntimeRef.current = audio;
					audio.setBusConfig("Master", { muted });
				},
				onSceneLoadRequest: handleSceneLoadRequest
			})
		})]
	});
};
(0, import_client.createRoot)(document.getElementById("player-root")).render(/* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_react.StrictMode, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(PlayerErrorBoundary, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StandalonePlayer, {}) }) }));
