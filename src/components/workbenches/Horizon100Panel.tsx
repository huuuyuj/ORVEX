import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Compass,
  Film,
  Flag,
  GitBranch,
  Layers,
  ListChecks,
  MapPin,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
  Wind,
} from 'lucide-react';
import {
  type CutsceneKeyframe,
  type ForceFieldKind,
  GAME_FEEL_PRESETS,
  type GameFeelConfig,
  type GameFeelPresetId,
  HORIZON_100_FEATURES,
  HORIZON_PILLARS,
  type HorizonFeatureStatus,
  type HorizonPillar,
  type HorizonPriority,
  type HorizonViewId,
  KEYMAP_PROFILES,
  type KeymapProfileId,
  type ProceduralPropId,
  type QuestNode,
  type QuestObjectiveKind,
  STARTER_GAME_TEMPLATES,
  type SpatialReviewPin,
  type StarterTemplateId,
  ZERO_404_PROP_KIT,
  advanceQuestObjective,
  computeSurfaceNormalEulerDeg,
  detectHardwareQualityTier,
  evaluateCutsceneAtTime,
  filterHorizonFeatures,
  mergeTemplateIntoScene,
  sampleBuoyancyLift,
  sampleForceFieldAtPoint,
  sampleJumpArc,
  spawnProceduralPropKit,
  validateQuestGraph,
} from '../../engine/systems/packs/horizon100';
import type {
  EntityData,
  EnvironmentSettings,
  SceneDocument,
  Vec3,
  WorkspaceSettings,
} from '../../engine/core/types';

export interface Horizon100PanelProps {
  sceneDoc: SceneDocument;
  selectedEntity: EntityData | null;
  workspaceSettings?: WorkspaceSettings;
  onUpdateScene: (updater: (prev: SceneDocument) => SceneDocument, logMsg?: string) => void;
  onUpdateEnvironment: (updater: (prev: EnvironmentSettings) => EnvironmentSettings) => void;
  onUpdateWorkspaceSettings?: (patch: Partial<WorkspaceSettings>) => void;
  onSelectEntity: (id: string | null) => void;
  onLog?: (level: 'INFO' | 'WARN' | 'ERROR', category: string, message: string) => void;
}

const VIEWS: Array<{ id: HorizonViewId; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'catalog', label: '100 Features', icon: ListChecks },
  { id: 'templates', label: 'Templates & Kit', icon: Layers },
  { id: 'gamefeel', label: 'Game Feel Lab', icon: Activity },
  { id: 'cutscene', label: 'Cutscene', icon: Film },
  { id: 'quest', label: 'Quest Graph', icon: GitBranch },
  { id: 'physics', label: 'Physics & Sky', icon: Wind },
  { id: 'ai', label: 'AI Studio', icon: Sparkles },
  { id: 'collab', label: 'Pins & Keys', icon: MapPin },
];

const INITIAL_CUTSCENE: CutsceneKeyframe[] = [
  { id: 'ck_1', track: 'camera', timeSec: 0, label: 'Establishing Shot', easing: 'smooth', position: [14, 7, 16], target: [0, 1.5, 0], fov: 56 },
  { id: 'ck_2', track: 'camera', timeSec: 3.5, label: 'Hero Push-In', easing: 'smooth', position: [2, 2.8, 7], target: [0, 1.4, 0], fov: 44 },
  { id: 'ck_3', track: 'subtitle', timeSec: 0.4, label: 'Intro Line', easing: 'step', text: 'The signal from the ridge just went silent.' },
  { id: 'ck_4', track: 'audio', timeSec: 0.0, label: 'Ambient Wind Bed', easing: 'step' },
  { id: 'ck_5', track: 'event', timeSec: 3.2, label: 'Door_Unlock', easing: 'step' },
];

const INITIAL_QUEST: QuestNode[] = [
  { id: 'q_1', title: 'Inspect the outpost gate', kind: 'Reach', target: 'Stone_Arch_Gate', requiredCount: 1, currentCount: 0, rewardXp: 120, nextIds: ['q_2'], status: 'Active' },
  { id: 'q_2', title: 'Recover energy cells', kind: 'Collect', target: 'Energy_Cell', requiredCount: 3, currentCount: 0, rewardXp: 250, nextIds: ['q_3'], status: 'Locked' },
  { id: 'q_3', title: 'Report to Watchtower lookout', kind: 'Talk', target: 'Lookout_NPC', requiredCount: 1, currentCount: 0, rewardXp: 400, nextIds: [], status: 'Locked' },
];

export const Horizon100Panel: React.FC<Horizon100PanelProps> = ({
  sceneDoc,
  selectedEntity,
  workspaceSettings,
  onUpdateScene,
  onUpdateEnvironment,
  onUpdateWorkspaceSettings,
  onSelectEntity,
  onLog,
}) => {
  const [view, setView] = useState<HorizonViewId>('catalog');
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const notify = (kind: 'ok' | 'err', text: string) => {
    setStatusMsg({ kind, text });
    onLog?.(kind === 'err' ? 'ERROR' : 'INFO', 'Horizon100', text);
  };

  // --- Catalog state ---
  const [query, setQuery] = useState('');
  const [pillarFilter, setPillarFilter] = useState<HorizonPillar | 'All'>('All');
  const [priorityFilter, setPriorityFilter] = useState<HorizonPriority | 'All'>('All');
  const [statusFilter, setStatusFilter] = useState<HorizonFeatureStatus | 'All'>('All');

  const filteredFeatures = useMemo(
    () => filterHorizonFeatures(query, pillarFilter, priorityFilter, statusFilter),
    [query, pillarFilter, priorityFilter, statusFilter],
  );
  const activeCount = useMemo(
    () => HORIZON_100_FEATURES.filter((f) => f.status === 'Active').length,
    [],
  );

  // --- Templates & Kit ---
  const [templateMode, setTemplateMode] = useState<'replace' | 'append'>('append');

  const handleLoadTemplate = (id: StarterTemplateId, label: string) => {
    onUpdateScene((prev) => mergeTemplateIntoScene(prev, id, templateMode), `Load template: ${label}`);
    const spec = STARTER_GAME_TEMPLATES.find((t) => t.id === id);
    if (spec) {
      onUpdateEnvironment((prev) => ({
        ...prev,
        timeOfDayHours: spec.timeOfDayHours,
        fogDensity: spec.fogDensity,
        fogEnabled: true,
      }));
    }
    notify('ok', `${templateMode === 'replace' ? 'Loaded' : 'Added'} template "${label}".`);
  };

  const handleSpawnProp = (id: ProceduralPropId, name: string) => {
    const base: Vec3 = selectedEntity
      ? [selectedEntity.transform.position[0] + 3, 0, selectedEntity.transform.position[2]]
      : [0, 0, 0];
    const parts = spawnProceduralPropKit(id, base);
    onUpdateScene((prev) => ({ ...prev, entities: [...prev.entities, ...parts] }), `Spawn ${name}`);
    if (parts[0]) onSelectEntity(parts[0].id);
    notify('ok', `Spawned "${name}" (${parts.length - 1} procedural parts).`);
  };

  // --- Game Feel Lab ---
  const [gameFeel, setGameFeel] = useState<GameFeelConfig>(GAME_FEEL_PRESETS.snappy_platformer.config);
  const jumpPoints = useMemo(() => sampleJumpArc(gameFeel, 1.8, 32), [gameFeel]);
  const maxJumpY = Math.max(1, ...jumpPoints.map((p) => p.y));

  // --- Cutscene Sequencer ---
  const [keyframes, setKeyframes] = useState<CutsceneKeyframe[]>(INITIAL_CUTSCENE);
  const [cutTime, setCutTime] = useState(0);
  const [cutPlaying, setCutPlaying] = useState(false);
  const [newCutLabel, setNewCutLabel] = useState('Action Cut');
  const [newCutTrack, setNewCutTrack] = useState<CutsceneKeyframe['track']>('camera');

  useEffect(() => {
    if (!cutPlaying) return;
    const id = window.setInterval(() => {
      setCutTime((t) => (t >= 6 ? 0 : Number((t + 0.05).toFixed(2))));
    }, 50);
    return () => window.clearInterval(id);
  }, [cutPlaying]);

  const evalCut = useMemo(() => evaluateCutsceneAtTime(keyframes, cutTime), [keyframes, cutTime]);

  const handleAddCutKeyframe = () => {
    const kf: CutsceneKeyframe = {
      id: `ck_${Date.now()}`,
      track: newCutTrack,
      timeSec: cutTime,
      label: newCutLabel.trim() || 'Keyframe',
      easing: newCutTrack === 'camera' ? 'smooth' : 'step',
      position: selectedEntity ? [...selectedEntity.transform.position] : [0, 4, 10],
      target: [0, 1, 0],
      fov: 52,
      text: newCutTrack === 'subtitle' ? newCutLabel.trim() || 'Subtitle line' : undefined,
    };
    setKeyframes((prev) => [...prev, kf].sort((a, b) => a.timeSec - b.timeSec));
    notify('ok', `Added ${newCutTrack} keyframe at ${cutTime.toFixed(2)}s.`);
  };

  // --- Quest Graph ---
  const [questNodes, setQuestNodes] = useState<QuestNode[]>(INITIAL_QUEST);
  const [newQuestTitle, setNewQuestTitle] = useState('');
  const [newQuestKind, setNewQuestKind] = useState<QuestObjectiveKind>('Collect');
  const questValidation = useMemo(() => validateQuestGraph(questNodes), [questNodes]);

  const handleAddQuestNode = () => {
    if (!newQuestTitle.trim()) return;
    const newId = `q_${Date.now()}`;
    setQuestNodes((prev) => {
      const next = prev.map((n, idx) =>
        idx === prev.length - 1 ? { ...n, nextIds: [...n.nextIds, newId] } : n,
      );
      return [
        ...next,
        {
          id: newId,
          title: newQuestTitle.trim(),
          kind: newQuestKind,
          target: 'Target_Object',
          requiredCount: newQuestKind === 'Collect' || newQuestKind === 'Kill' ? 3 : 1,
          currentCount: 0,
          rewardXp: 150,
          nextIds: [],
          status: prev.length === 0 ? 'Active' : 'Locked',
        },
      ];
    });
    setNewQuestTitle('');
  };

  // --- Physics & Sky ---
  const [fieldKind, setFieldKind] = useState<ForceFieldKind>('Vortex');
  const [fieldRadius, setFieldRadius] = useState(12);
  const [fieldStrength, setFieldStrength] = useState(18);
  const [waterLevel, setWaterLevel] = useState(0);
  const [waveHeight, setWaveHeight] = useState(0.5);
  const [skyHour, setSkyHour] = useState(sceneDoc.environment?.timeOfDayHours ?? 14.5);
  const hwTier = useMemo(() => detectHardwareQualityTier(), []);
  const sampleForce = useMemo(
    () =>
      sampleForceFieldAtPoint(
        { kind: fieldKind, origin: [0, 0, 0], radius: fieldRadius, strength: fieldStrength, direction: [1, 0.2, 0] },
        [3, 0.5, 2],
      ),
    [fieldKind, fieldRadius, fieldStrength],
  );
  const sampleBuoy = useMemo(
    () =>
      sampleBuoyancyLift({
        waterLevelY: waterLevel,
        bodyY: waterLevel - 0.15,
        bodyRadius: 0.75,
        velocityY: -0.4,
        waveHeight,
        timeSec: 1.2,
      }),
    [waterLevel, waveHeight],
  );

  // --- AI Studio ---
  const [aiMoodPrompt, setAiMoodPrompt] = useState('Warm misty sunrise over coastal pines');
  const [aiMusicPrompt, setAiMusicPrompt] = useState('Tense synthwave stealth theme with dynamic combat drums');
  const [aiVoiceText, setAiVoiceText] = useState('Watch the northern ridge. The storm hits before dusk.');
  const [aiVoiceName, setAiVoiceName] = useState('Kore');
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiOutput, setAiOutput] = useState<string>('');
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const [qaAnswers, setQaAnswers] = useState<Record<string, unknown> | null>(null);
  const sketchInputRef = useRef<HTMLInputElement | null>(null);

  const runAtmosphereAi = async () => {
    setAiBusy('atmosphere');
    try {
      const r = await fetch('/api/horizon/ai/atmosphere', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiMoodPrompt }),
      });
      const d = await r.json();
      if (!r.ok || !d?.ok) throw new Error(d?.error || 'Request failed');
      const a = d.atmosphere ?? {};
      if (typeof a.timeOfDayHours === 'number') {
        onUpdateEnvironment((prev) => ({
          ...prev,
          timeOfDayHours: Math.max(0, Math.min(24, a.timeOfDayHours)),
          fogEnabled: Boolean(a.fogEnabled ?? true),
          fogDensity: typeof a.fogDensity === 'number' ? Math.max(0, Math.min(0.1, a.fogDensity)) : prev.fogDensity,
        }));
      }
      setAiOutput(JSON.stringify(a, null, 2));
      notify('ok', `Applied AI atmosphere: ${a.title || aiMoodPrompt}`);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'AI atmosphere failed.');
    } finally {
      setAiBusy(null);
    }
  };

  const runMusicPlanAi = async () => {
    setAiBusy('music');
    try {
      const r = await fetch('/api/horizon/ai/music-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiMusicPrompt }),
      });
      const d = await r.json();
      if (!r.ok || !d?.ok) throw new Error(d?.error || 'Request failed');
      setAiOutput(JSON.stringify(d.plan, null, 2));
      notify('ok', `Generated 4-stem music blueprint (${d.plan?.bpm ?? '?'} BPM).`);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'AI music plan failed.');
    } finally {
      setAiBusy(null);
    }
  };

  const runVoiceTts = async () => {
    setAiBusy('voice');
    try {
      const r = await fetch('/api/horizon/ai/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: aiVoiceText, voice: aiVoiceName, style: 'Grounded dramatic NPC dialogue' }),
      });
      const d = await r.json();
      if (!r.ok || !d?.ok) throw new Error(d?.error || 'Request failed');
      const dataUrl = `data:${d.mimeType || 'audio/wav'};base64,${d.audioBase64}`;
      setTtsAudioUrl(dataUrl);
      setAiOutput(`Saved NPC voice clip: ${d.assetPath || 'inline WAV'}`);
      notify('ok', `Synthesized NPC voice (${d.model}).`);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'AI TTS failed.');
    } finally {
      setAiBusy(null);
    }
  };

  const runQaRubric = async () => {
    setAiBusy('qa');
    try {
      const lightCount = sceneDoc.entities.filter(
        (e) => e.directionalLight || e.pointLight || e.spotLight,
      ).length;
      const hasCam = sceneDoc.entities.some((e) => e.camera);
      const summary = `Scene "${sceneDoc.sceneName}": ${sceneDoc.entities.length} entities, ${lightCount} lights, hasCamera=${hasCam}, timeOfDay=${sceneDoc.environment?.timeOfDayHours ?? 12}, fogEnabled=${Boolean(sceneDoc.environment?.fogEnabled)}.`;
      const r = await fetch('/api/horizon/ai/qa-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sceneSummary: summary }),
      });
      const d = await r.json();
      if (!r.ok || !d?.ok) throw new Error(d?.error || 'Request failed');
      setQaAnswers(d.answers ?? {});
      setAiOutput(JSON.stringify(d.answers, null, 2));
      notify('ok', 'QA rubric completed via Decisions API.');
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'QA rubric evaluation failed.');
    } finally {
      setAiBusy(null);
    }
  };

  const handleSketchUpload = async (file: File) => {
    setAiBusy('sketch');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read sketch file'));
        reader.readAsDataURL(file);
      });
      const r = await fetch('/api/horizon/ai/blockout-from-sketch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: base64, mimeType: file.type || 'image/png' }),
      });
      const d = await r.json();
      if (!r.ok || !d?.ok) throw new Error(d?.error || 'Conversion failed');
      const items = Array.isArray(d.blockout?.entities) ? d.blockout.entities : [];
      setAiOutput(JSON.stringify(d.blockout, null, 2));
      notify('ok', `Parsed ${items.length} blockout pieces from sketch.`);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'Sketch conversion failed.');
    } finally {
      setAiBusy(null);
    }
  };

  // --- Spatial Review Pins & Keymaps ---
  const [pins, setPins] = useState<SpatialReviewPin[]>([]);
  const [pinNote, setPinNote] = useState('');
  const [pinCat, setPinCat] = useState<SpatialReviewPin['category']>('Lighting');
  const [slopeNormal, setSlopeNormal] = useState<Vec3>([0.2, 0.94, 0.25]);
  const [keymap, setKeymap] = useState<KeymapProfileId>((workspaceSettings?.keymapProfile as KeymapProfileId) || 'ORVEX');

  const alignedEuler = useMemo(() => computeSurfaceNormalEulerDeg(slopeNormal), [slopeNormal]);

  const handleDropPin = () => {
    if (!pinNote.trim()) return;
    const pos: Vec3 = selectedEntity ? [...selectedEntity.transform.position] : [0, 1.5, 0];
    setPins((prev) => [
      {
        id: `pin_${Date.now()}`,
        position: pos,
        author: 'Lead Dev',
        category: pinCat,
        note: pinNote.trim(),
        status: 'Open',
        createdAt: new Date().toLocaleTimeString(),
      },
      ...prev,
    ]);
    setPinNote('');
    notify('ok', `Pinned note at [${pos.map((n) => n.toFixed(1)).join(', ')}].`);
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0d0d11] text-zinc-200 text-xs">
      {/* Sub-navigation bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/10 bg-[#121217] shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1">
          {VIEWS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`horizon-tab-${item.id}`}
                onClick={() => setView(item.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                  active ? 'bg-sky-600 text-white font-medium' : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] text-zinc-400 font-mono tabular-nums whitespace-nowrap shrink-0">
          {activeCount}/100 Active
        </span>
      </div>

      {statusMsg && (
        <div
          className={`flex items-center justify-between px-3 py-1 text-[11px] border-b border-white/10 shrink-0 ${
            statusMsg.kind === 'err' ? 'bg-red-950/50 text-red-200' : 'bg-emerald-950/40 text-emerald-200'
          }`}
        >
          <span className="truncate">{statusMsg.text}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-[10px] text-zinc-300 hover:text-white ml-2 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {/* 1. 100-FEATURE CATALOG */}
        {view === 'catalog' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search 100 features..."
                  className="w-full pl-7 pr-2 py-1 rounded bg-[#15151c] border border-white/10 text-[11px] text-zinc-100 focus:outline-none focus:border-sky-500"
                />
              </div>
              <select
                value={pillarFilter}
                onChange={(e) => setPillarFilter(e.target.value as HorizonPillar | 'All')}
                className="px-2 py-1 rounded bg-[#15151c] border border-white/10 text-[11px] text-zinc-200"
              >
                <option value="All">All Pillars</option>
                {HORIZON_PILLARS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as HorizonPriority | 'All')}
                className="px-2 py-1 rounded bg-[#15151c] border border-white/10 text-[11px] text-zinc-200"
              >
                <option value="All">All Priority</option>
                <option value="P0">P0</option>
                <option value="P1">P1</option>
                <option value="P2">P2</option>
                <option value="P3">P3</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as HorizonFeatureStatus | 'All')}
                className="px-2 py-1 rounded bg-[#15151c] border border-white/10 text-[11px] text-zinc-200"
              >
                <option value="All">All Status</option>
                <option value="Active">Active</option>
                <option value="Planned">Planned</option>
              </select>
              <span className="text-[11px] text-zinc-400 font-mono tabular-nums">
                {filteredFeatures.length} shown
              </span>
            </div>

            <div className="rounded border border-white/10 bg-[#121217] overflow-x-auto max-h-[300px]">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-[#17171f] border-b border-white/10 text-zinc-400">
                  <tr>
                    <th className="px-2.5 py-1.5 w-10">#</th>
                    <th className="px-2.5 py-1.5">Feature</th>
                    <th className="px-2.5 py-1.5">Pillar</th>
                    <th className="px-2.5 py-1.5 w-16">Priority</th>
                    <th className="px-2.5 py-1.5 w-20">Status</th>
                    <th className="px-2.5 py-1.5 w-16 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFeatures.map((f) => (
                    <tr key={f.id} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                      <td className="px-2.5 py-1.5 font-mono tabular-nums text-zinc-500">
                        {String(f.id).padStart(2, '0')}
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="text-zinc-100 font-medium">{f.title}</div>
                        <div className="text-[10px] text-zinc-400">{f.summary}</div>
                      </td>
                      <td className="px-2.5 py-1.5 text-zinc-400 whitespace-nowrap">{f.pillar}</td>
                      <td className="px-2.5 py-1.5 font-mono tabular-nums text-zinc-300">{f.priority}</td>
                      <td className={`px-2.5 py-1.5 whitespace-nowrap ${f.status === 'Active' ? 'text-emerald-400' : 'text-zinc-500'}`}>
                        {f.status}
                      </td>
                      <td className="px-2.5 py-1.5 text-right">
                        {f.targetView && (
                          <button
                            type="button"
                            onClick={() => setView(f.targetView!)}
                            className="px-2 py-0.5 rounded bg-sky-600/25 hover:bg-sky-600/45 text-sky-200 text-[10px] whitespace-nowrap"
                          >
                            Open
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2. STARTER TEMPLATES (#91) & ZERO-404 PROP KIT (#99) */}
        {view === 'templates' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-white">Starter Game Templates</h3>
                <p className="text-[10px] text-zinc-400">6 grounded 3D playable scenes with lighting, cameras, and colliders.</p>
              </div>
              <div className="flex items-center gap-1 bg-[#16161d] p-0.5 rounded border border-white/10">
                <button
                  type="button"
                  onClick={() => setTemplateMode('append')}
                  className={`px-2 py-0.5 rounded text-[10px] ${templateMode === 'append' ? 'bg-zinc-700 text-white' : 'text-zinc-400'}`}
                >
                  Append
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateMode('replace')}
                  className={`px-2 py-0.5 rounded text-[10px] ${templateMode === 'replace' ? 'bg-zinc-700 text-white' : 'text-zinc-400'}`}
                >
                  Replace Scene
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {STARTER_GAME_TEMPLATES.map((tpl) => (
                <div key={tpl.id} className="p-2.5 rounded border border-white/10 bg-[#131319] flex flex-col justify-between gap-2">
                  <div>
                    <div className="text-zinc-100 font-medium">{tpl.name}</div>
                    <div className="text-[10px] text-zinc-500 mt-0.5">{tpl.genre} · {tpl.timeOfDayHours.toFixed(1)}h Sky</div>
                    <p className="text-[10px] text-zinc-400 mt-1">{tpl.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleLoadTemplate(tpl.id, tpl.name)}
                    className="w-full py-1 rounded bg-sky-600/80 hover:bg-sky-500 text-white text-[11px] font-medium"
                  >
                    {templateMode === 'replace' ? 'Load Template' : 'Add to Scene'}
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div>
                <h3 className="font-semibold text-white">Zero-404 Procedural Composite Prop Kit</h3>
                <p className="text-[10px] text-zinc-400">Multi-part PBR props built 100% in code with zero external downloads.</p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                {ZERO_404_PROP_KIT.map((prop) => (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={() => handleSpawnProp(prop.id, prop.name)}
                    className="p-2 rounded border border-white/10 bg-[#131319] hover:border-sky-500/60 text-left flex flex-col gap-1 transition-colors"
                  >
                    <span className="text-zinc-100 font-medium text-[11px]">{prop.name}</span>
                    <span className="text-[10px] text-zinc-500 font-mono tabular-nums">{prop.category} · {prop.partCount} parts</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 3. GAME FEEL LAB (#43) */}
        {view === 'gamefeel' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded border border-white/10 bg-[#131319] space-y-2.5">
              <div className="flex flex-wrap gap-1">
                {(Object.keys(GAME_FEEL_PRESETS) as GameFeelPresetId[]).map((pid) => (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => setGameFeel(GAME_FEEL_PRESETS[pid].config)}
                    className={`px-2 py-0.5 rounded text-[10px] whitespace-nowrap ${
                      gameFeel.presetId === pid ? 'bg-sky-600 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                    }`}
                  >
                    {GAME_FEEL_PRESETS[pid].label}
                  </button>
                ))}
              </div>

              {(
                [
                  ['coyoteTimeSec', 'Coyote Time (s)', 0, 0.35, 0.01],
                  ['jumpBufferSec', 'Jump Buffer (s)', 0, 0.35, 0.01],
                  ['hitStopMs', 'Hit-Stop Freeze (ms)', 0, 180, 5],
                  ['gravityScale', 'Gravity Scale', 0.4, 2.5, 0.05],
                  ['jumpVelocity', 'Jump Velocity', 0, 18, 0.5],
                  ['fovKickDeg', 'FOV Kick (deg)', 0, 24, 1],
                ] as const
              ).map(([key, label, min, max, step]) => (
                <label key={key} className="block space-y-0.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-300">{label}</span>
                    <span className="font-mono tabular-nums text-sky-300">{gameFeel[key]}</span>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={gameFeel[key]}
                    onChange={(e) => setGameFeel((prev) => ({ ...prev, presetId: 'custom', [key]: Number(e.target.value) }))}
                    className="w-full accent-sky-500"
                  />
                </label>
              ))}
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#131319] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-white">Simulated Jump Arc & Responsiveness</span>
                <span className="font-mono tabular-nums text-[10px] text-zinc-400">
                  Peak {maxJumpY.toFixed(2)}m
                </span>
              </div>
              <svg viewBox="0 0 320 140" className="w-full h-36 bg-[#0d0d12] rounded border border-white/5">
                <line x1="20" y1="120" x2="300" y2="120" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
                <path
                  d={jumpPoints
                    .map((p, idx) => {
                      const x = 20 + (p.t / 1.8) * 280;
                      const y = 120 - (p.y / maxJumpY) * 95;
                      return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                    })
                    .join(' ')}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2.5"
                />
                <rect x="20" y="120" width={Math.min(80, gameFeel.coyoteTimeSec * 220)} height="5" fill="#f59e0b" />
              </svg>
              <button
                type="button"
                onClick={() => notify('ok', `Saved Game Feel profile (${gameFeel.presetId}, hit-stop ${gameFeel.hitStopMs}ms).`)}
                className="py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium"
              >
                Save Active Game Feel Profile
              </button>
            </div>
          </div>
        )}

        {/* 4. CUTSCENE SEQUENCER (#41) */}
        {view === 'cutscene' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCutPlaying((p) => !p)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px]"
              >
                <Play className="w-3 h-3" />
                {cutPlaying ? 'Pause' : 'Play'}
              </button>
              <input
                type="range"
                min={0}
                max={6}
                step={0.05}
                value={cutTime}
                onChange={(e) => setCutTime(Number(e.target.value))}
                className="flex-1 min-w-[140px] accent-sky-500"
              />
              <span className="font-mono tabular-nums text-sky-300 w-12 text-right">{cutTime.toFixed(2)}s</span>
              <select
                value={newCutTrack}
                onChange={(e) => setNewCutTrack(e.target.value as CutsceneKeyframe['track'])}
                className="px-2 py-1 rounded bg-[#15151c] border border-white/10 text-[11px]"
              >
                <option value="camera">Camera</option>
                <option value="audio">Audio</option>
                <option value="subtitle">Subtitle</option>
                <option value="event">Event</option>
              </select>
              <input
                value={newCutLabel}
                onChange={(e) => setNewCutLabel(e.target.value)}
                placeholder="Label / line"
                className="px-2 py-1 rounded bg-[#15151c] border border-white/10 text-[11px] w-36"
              />
              <button
                type="button"
                onClick={handleAddCutKeyframe}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]"
              >
                <Plus className="w-3 h-3" /> Key
              </button>
            </div>

            <div className="p-2.5 rounded border border-white/10 bg-[#131319] flex flex-wrap justify-between gap-2 font-mono tabular-nums text-[10px]">
              <span>Cam Pos: [{evalCut.cameraPos.map((n) => n.toFixed(1)).join(', ')}]</span>
              <span>FOV: {evalCut.fov.toFixed(1)}°</span>
              <span>Audio: {evalCut.activeAudio || 'None'}</span>
              <span className="text-amber-300">Sub: {evalCut.activeSubtitle || '—'}</span>
            </div>

            <div className="space-y-1">
              {keyframes.map((k) => (
                <div key={k.id} className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#131319] border border-white/[0.06]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono tabular-nums text-sky-300 w-11">{k.timeSec.toFixed(2)}s</span>
                    <span className="text-zinc-500 w-16">{k.track}</span>
                    <span className="text-zinc-100 truncate">{k.text || k.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setKeyframes((prev) => prev.filter((item) => item.id !== k.id))}
                    className="text-zinc-500 hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. QUEST GRAPH (#42) */}
        {view === 'quest' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <input
                  value={newQuestTitle}
                  onChange={(e) => setNewQuestTitle(e.target.value)}
                  placeholder="New objective title..."
                  className="px-2 py-1 rounded bg-[#15151c] border border-white/10 text-[11px] w-56"
                />
                <select
                  value={newQuestKind}
                  onChange={(e) => setNewQuestKind(e.target.value as QuestObjectiveKind)}
                  className="px-2 py-1 rounded bg-[#15151c] border border-white/10 text-[11px]"
                >
                  <option value="Reach">Reach</option>
                  <option value="Collect">Collect</option>
                  <option value="Kill">Kill</option>
                  <option value="Talk">Talk</option>
                  <option value="Custom">Custom</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddQuestNode}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px]"
                >
                  <Plus className="w-3 h-3" /> Add Step
                </button>
              </div>
              <span className={`text-[11px] font-mono ${questValidation.valid ? 'text-emerald-400' : 'text-amber-300'}`}>
                {questValidation.valid ? 'Graph Valid' : `Orphans: ${questValidation.orphanNodeIds.length} · Cycles: ${questValidation.cycleNodeIds.length}`}
              </span>
            </div>

            <div className="space-y-1.5">
              {questNodes.map((n, idx) => (
                <div key={n.id} className="flex items-center justify-between gap-2 p-2.5 rounded border border-white/10 bg-[#131319]">
                  <div className="min-w-0">
                    <div className="text-zinc-100 font-medium">
                      {idx + 1}. {n.title}
                    </div>
                    <div className="text-[10px] text-zinc-400 font-mono tabular-nums">
                      {n.kind} · {n.currentCount}/{n.requiredCount} · +{n.rewardXp} XP · {n.status}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={n.status !== 'Active'}
                      onClick={() => setQuestNodes((prev) => advanceQuestObjective(prev, n.id, 1))}
                      className="px-2 py-0.5 rounded bg-emerald-700/60 hover:bg-emerald-600 disabled:opacity-40 text-white text-[10px]"
                    >
                      +1 Progress
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuestNodes((prev) => prev.filter((item) => item.id !== n.id))}
                      className="text-zinc-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 6. PHYSICS, SKY & AUTO QUALITY TIER (#02, #03, #04, #31, #35, #83) */}
        {view === 'physics' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded border border-white/10 bg-[#131319] space-y-2">
              <div className="font-medium text-white flex items-center gap-1.5">
                <Wind className="w-3.5 h-3.5 text-sky-400" /> Force Field Solver
              </div>
              <select
                value={fieldKind}
                onChange={(e) => setFieldKind(e.target.value as ForceFieldKind)}
                className="w-full px-2 py-1 rounded bg-[#15151c] border border-white/10 text-[11px]"
              >
                <option value="Vortex">Vortex / Tornado</option>
                <option value="Wind">Directional Wind</option>
                <option value="Explosion">Radial Explosion</option>
                <option value="Magnet">Magnet Pull</option>
                <option value="BlackHole">Black Hole</option>
              </select>
              <label className="block text-[10px] text-zinc-400">
                Radius: {fieldRadius}m
                <input type="range" min={2} max={40} value={fieldRadius} onChange={(e) => setFieldRadius(Number(e.target.value))} className="w-full accent-sky-500" />
              </label>
              <label className="block text-[10px] text-zinc-400">
                Strength: {fieldStrength}N
                <input type="range" min={1} max={100} value={fieldStrength} onChange={(e) => setFieldStrength(Number(e.target.value))} className="w-full accent-sky-500" />
              </label>
              <div className="text-[10px] font-mono tabular-nums text-sky-300">
                Sample Impulse @ [3,0.5,2]: [{sampleForce.map((n) => n.toFixed(2)).join(', ')}]
              </div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#131319] space-y-2">
              <div className="font-medium text-white">Atmosphere & Buoyancy</div>
              <label className="block text-[10px] text-zinc-400">
                Time of Day: {skyHour.toFixed(1)}h
                <input
                  type="range"
                  min={0}
                  max={24}
                  step={0.1}
                  value={skyHour}
                  onChange={(e) => {
                    const h = Number(e.target.value);
                    setSkyHour(h);
                    onUpdateEnvironment((prev) => ({ ...prev, timeOfDayHours: h }));
                  }}
                  className="w-full accent-amber-500"
                />
              </label>
              <label className="block text-[10px] text-zinc-400">
                Water Level: {waterLevel.toFixed(1)}m · Wave: {waveHeight.toFixed(2)}m
                <input type="range" min={-3} max={3} step={0.1} value={waterLevel} onChange={(e) => setWaterLevel(Number(e.target.value))} className="w-full accent-cyan-500" />
              </label>
              <div className="text-[10px] font-mono tabular-nums text-cyan-300">
                Submerged: {(sampleBuoy.submergedRatio * 100).toFixed(0)}% · Lift: {sampleBuoy.netForceY.toFixed(2)}N
              </div>
            </div>

            <div className="p-3 rounded border border-white/10 bg-[#131319] space-y-1.5">
              <div className="font-medium text-white">Auto Hardware Quality Tier</div>
              <div className="text-emerald-400 font-semibold text-xs">{hwTier.tier}</div>
              <div className="text-[10px] text-zinc-400 break-words">{hwTier.gpuRenderer}</div>
              <div className="text-[10px] font-mono tabular-nums text-zinc-300 pt-1 space-y-0.5">
                <div>Pixel Ratio Cap: {hwTier.recommendedPixelRatio}x</div>
                <div>Grass Budget: {hwTier.grassInstanceCount} blades</div>
                <div>Shadows: {hwTier.recommendedShadows ? 'Enabled' : 'Disabled (Software GL)'}</div>
                <div>Post-Processing: {hwTier.postProcessing ? 'Enabled' : 'Bypassed'}</div>
              </div>
            </div>
          </div>
        )}

        {/* 7. AI MULTIMODAL STUDIO (#11, #12, #13, #17, #19) */}
        {view === 'ai' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-2.5">
              <div className="p-2.5 rounded border border-white/10 bg-[#131319] space-y-1.5">
                <div className="font-medium text-white">AI Atmosphere & Sky Mood</div>
                <div className="flex gap-1.5">
                  <input value={aiMoodPrompt} onChange={(e) => setAiMoodPrompt(e.target.value)} className="flex-1 px-2 py-1 rounded bg-[#181820] border border-white/10 text-[11px]" />
                  <button type="button" disabled={aiBusy !== null} onClick={() => void runAtmosphereAi()} className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px] whitespace-nowrap">
                    {aiBusy === 'atmosphere' ? 'Working...' : 'Apply Sky'}
                  </button>
                </div>
              </div>

              <div className="p-2.5 rounded border border-white/10 bg-[#131319] space-y-1.5">
                <div className="font-medium text-white">AI Adaptive Music Blueprint (4-Stem)</div>
                <div className="flex gap-1.5">
                  <input value={aiMusicPrompt} onChange={(e) => setAiMusicPrompt(e.target.value)} className="flex-1 px-2 py-1 rounded bg-[#181820] border border-white/10 text-[11px]" />
                  <button type="button" disabled={aiBusy !== null} onClick={() => void runMusicPlanAi()} className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px] whitespace-nowrap">
                    {aiBusy === 'music' ? 'Working...' : 'Plan Score'}
                  </button>
                </div>
              </div>

              <div className="p-2.5 rounded border border-white/10 bg-[#131319] space-y-1.5">
                <div className="font-medium text-white flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-sky-400" /> AI NPC Voice Acting (TTS)
                </div>
                <textarea rows={2} value={aiVoiceText} onChange={(e) => setAiVoiceText(e.target.value)} className="w-full px-2 py-1 rounded bg-[#181820] border border-white/10 text-[11px]" />
                <div className="flex items-center justify-between gap-2">
                  <select value={aiVoiceName} onChange={(e) => setAiVoiceName(e.target.value)} className="px-2 py-1 rounded bg-[#181820] border border-white/10 text-[11px]">
                    <option value="Kore">Kore</option>
                    <option value="Puck">Puck</option>
                    <option value="Charon">Charon</option>
                    <option value="Fenrir">Fenrir</option>
                    <option value="Zephyr">Zephyr</option>
                  </select>
                  <button type="button" disabled={aiBusy !== null} onClick={() => void runVoiceTts()} className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px]">
                    {aiBusy === 'voice' ? 'Generating...' : 'Synthesize WAV'}
                  </button>
                </div>
                {ttsAudioUrl && <audio controls src={ttsAudioUrl} className="w-full h-8 mt-1" />}
              </div>

              <div className="flex gap-2">
                <input ref={sketchInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleSketchUpload(f); }} />
                <button type="button" disabled={aiBusy !== null} onClick={() => sketchInputRef.current?.click()} className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]">
                  <Wand2 className="w-3.5 h-3.5" /> Sketch to Blockout
                </button>
                <button type="button" disabled={aiBusy !== null} onClick={() => void runQaRubric()} className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]">
                  <Flag className="w-3.5 h-3.5" /> Run QA Rubric
                </button>
              </div>
            </div>

            <div className="p-2.5 rounded border border-white/10 bg-[#131319] flex flex-col gap-2">
              <div className="font-medium text-white">AI Studio Output</div>
              {qaAnswers && (
                <div className="text-[10px] font-mono text-emerald-300 bg-black/30 p-2 rounded">
                  Decisions API Score Loaded
                </div>
              )}
              <pre className="flex-1 min-h-[160px] max-h-[260px] overflow-auto text-[10px] font-mono text-zinc-300 bg-[#0b0b10] p-2 rounded border border-white/5 whitespace-pre-wrap">
                {aiOutput || 'Run any AI Studio tool to inspect structured atmosphere, music stems, sketch blockouts, or QA rubric evaluations.'}
              </pre>
            </div>
          </div>
        )}

        {/* 8. SPATIAL REVIEW PINS (#54), SURFACE NORMAL SNAP (#95) & KEYMAPS (#93) */}
        {view === 'collab' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded border border-white/10 bg-[#131319] space-y-2.5">
              <div className="font-medium text-white flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sky-400" /> Spatial XYZ Review Pins
              </div>
              <div className="flex gap-1.5">
                <select value={pinCat} onChange={(e) => setPinCat(e.target.value as SpatialReviewPin['category'])} className="px-2 py-1 rounded bg-[#181820] border border-white/10 text-[11px]">
                  <option value="Lighting">Lighting</option>
                  <option value="Collision">Collision</option>
                  <option value="Art">Art</option>
                  <option value="Gameplay">Gameplay</option>
                  <option value="Audio">Audio</option>
                </select>
                <input value={pinNote} onChange={(e) => setPinNote(e.target.value)} placeholder="Feedback note at selected XYZ..." className="flex-1 px-2 py-1 rounded bg-[#181820] border border-white/10 text-[11px]" />
                <button type="button" onClick={handleDropPin} className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px]">
                  Pin
                </button>
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {pins.length === 0 ? (
                  <p className="text-[10px] text-zinc-500">No pins yet. Select an entity and drop a review pin.</p>
                ) : (
                  pins.map((p) => (
                    <div key={p.id} className="flex items-center justify-between px-2 py-1.5 rounded bg-[#0d0d12] border border-white/5 text-[10px]">
                      <div className="min-w-0">
                        <div className="text-zinc-100 truncate">{p.category}: {p.note}</div>
                        <div className="font-mono tabular-nums text-zinc-500">[{p.position.map((v) => v.toFixed(1)).join(', ')}] · {p.status}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPins((prev) => prev.map((it) => it.id === p.id ? { ...it, status: it.status === 'Open' ? 'Resolved' : 'Open' } : it))}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 ml-2 shrink-0"
                      >
                        {p.status === 'Open' ? 'Resolve' : 'Reopen'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="p-3 rounded border border-white/10 bg-[#131319] space-y-2">
                <div className="font-medium text-white flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-sky-400" /> Keymap Profile Presets
                </div>
                <div className="flex flex-wrap gap-1">
                  {(Object.keys(KEYMAP_PROFILES) as KeymapProfileId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setKeymap(id);
                        if (id !== 'Godot') {
                          onUpdateWorkspaceSettings?.({ keymapProfile: id });
                        }
                        notify('ok', `Switched keymap preset to ${KEYMAP_PROFILES[id].label}.`);
                      }}
                      className={`px-2 py-1 rounded text-[10px] ${keymap === id ? 'bg-sky-600 text-white' : 'bg-zinc-800 text-zinc-300'}`}
                    >
                      {KEYMAP_PROFILES[id].label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1 text-[10px] font-mono text-zinc-300 pt-1">
                  <div>Orbit: {KEYMAP_PROFILES[keymap].orbit}</div>
                  <div>Pan: {KEYMAP_PROFILES[keymap].pan}</div>
                  <div>Move: {KEYMAP_PROFILES[keymap].move}</div>
                  <div>Rotate: {KEYMAP_PROFILES[keymap].rotate}</div>
                  <div>Scale: {KEYMAP_PROFILES[keymap].scale}</div>
                  <div>Play: {KEYMAP_PROFILES[keymap].play}</div>
                </div>
              </div>

              <div className="p-3 rounded border border-white/10 bg-[#131319] space-y-1.5">
                <div className="font-medium text-white">Slope Normal Alignment Snap</div>
                <div className="grid grid-cols-3 gap-2 text-[10px]">
                  {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                    <label key={axis} className="text-zinc-400">
                      N.{axis}: {slopeNormal[i].toFixed(2)}
                      <input
                        type="range"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={slopeNormal[i]}
                        onChange={(e) => {
                          const next: Vec3 = [...slopeNormal];
                          next[i] = Number(e.target.value);
                          setSlopeNormal(next);
                        }}
                        className="w-full accent-sky-500"
                      />
                    </label>
                  ))}
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-sky-300">
                  <span>Euler: [{alignedEuler.join(', ')}]°</span>
                  <button
                    type="button"
                    disabled={!selectedEntity}
                    onClick={() => {
                      if (!selectedEntity) return;
                      onUpdateScene((prev) => ({
                        ...prev,
                        entities: prev.entities.map((e) =>
                          e.id === selectedEntity.id
                            ? { ...e, transform: { ...e.transform, rotation: alignedEuler } }
                            : e,
                        ),
                      }), 'Align to slope normal');
                      notify('ok', `Aligned "${selectedEntity.name}" to slope normal.`);
                    }}
                    className="px-2 py-0.5 rounded bg-sky-600/80 hover:bg-sky-500 disabled:opacity-40 text-white"
                  >
                    Apply to Selected
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
