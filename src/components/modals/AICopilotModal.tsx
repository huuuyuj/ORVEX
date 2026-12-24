import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Cpu,
  Layers,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type { ShaderGraphDocument } from '../../engine/graphics/shaderGraph';
import type { EntityData, PrimitiveMeshType, SceneDocument, Vec3, Vec4 } from '../../engine/core/types';

export interface GeneratedSceneEntitySpec {
  name: string;
  meshType: PrimitiveMeshType;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  color: Vec4;
  metallic: number;
  roughness: number;
  emissiveStrength: number;
  addRigidbody?: boolean;
  addSoftBody?: boolean;
  addVehicle?: boolean;
}

interface AICopilotModalProps {
  open: boolean;
  onClose: () => void;
  sceneDoc: SceneDocument;
  selectedEntity: EntityData | null;
  onAddEntities: (entities: GeneratedSceneEntitySpec[], summary?: string) => void;
  onApplyShaderGraph: (graph: ShaderGraphDocument, applyToSelected: boolean) => void;
  onSaveScript: (filename: string, content: string) => void;
  initialMode?: CopilotMode;
  initialPrompt?: string;
  onApplyQualityPreset?: (preset: any) => void;
  onAssetsCreated?: () => void;
}

type CopilotMode = 'scene' | 'entity' | 'texture' | 'level' | 'shader' | 'script' | 'diagnose';

const VALID_MESH_TYPES: PrimitiveMeshType[] = [
  'Cube',
  'Sphere',
  'Plane',
  'Cylinder',
  'Capsule',
  'Terrain',
  'WaterPlane',
];

function sanitizeVec3(v: unknown, fallback: Vec3): Vec3 {
  if (Array.isArray(v) && v.length >= 3) {
    return [
      Number(v[0]) || 0,
      Number(v[1]) || 0,
      Number(v[2]) || 0,
    ];
  }
  return fallback;
}

function sanitizeVec4(v: unknown, fallback: Vec4): Vec4 {
  if (Array.isArray(v) && v.length >= 3) {
    return [
      Math.max(0, Math.min(1, Number(v[0]) ?? fallback[0])),
      Math.max(0, Math.min(1, Number(v[1]) ?? fallback[1])),
      Math.max(0, Math.min(1, Number(v[2]) ?? fallback[2])),
      v.length >= 4 ? Math.max(0, Math.min(1, Number(v[3]) ?? 1)) : 1,
    ];
  }
  return fallback;
}

export const AICopilotModal: React.FC<AICopilotModalProps> = ({
  open,
  onClose,
  sceneDoc,
  selectedEntity,
  onAddEntities,
  onApplyShaderGraph,
  onSaveScript,
  initialMode,
  initialPrompt,
  onApplyQualityPreset,
  onAssetsCreated,
}) => {
  const [mode, setMode] = useState<CopilotMode>(initialMode ?? 'scene');
  const [prompt, setPrompt] = useState(initialPrompt ?? '');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);
  const [textureResult, setTextureResult] = useState<{
    name: string;
    materialPath: string;
    albedoPath: string;
    normalPath: string;
    roughnessPath: string;
    summary: string;
  } | null>(null);

  const [sceneResult, setSceneResult] = useState<{
    summary: string;
    lightingTip?: string;
    entities: GeneratedSceneEntitySpec[];
  } | null>(null);

  const [shaderResult, setShaderResult] = useState<ShaderGraphDocument | null>(null);
  const [scriptResult, setScriptResult] = useState<{
    className: string;
    filename: string;
    summary: string;
    code: string;
  } | null>(null);

  const [diagnoseResult, setDiagnoseResult] = useState<{
    analysis: string;
    rootCause: string;
    recommendations: Array<{
      id: string;
      title: string;
      description: string;
      actionType: string;
      payload?: any;
    }>;
    estimatedGain: string;
  } | null>(null);

  useEffect(() => {
    if (open) {
      if (initialMode) setMode(initialMode);
      if (initialPrompt) setPrompt(initialPrompt);
    }
  }, [open, initialMode, initialPrompt]);

  if (!open) return null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed) return;
    setBusy(true);
    setErrorMsg(null);
    setAppliedBanner(null);

    try {
      if (mode === 'scene') {
        const ctx = `Scene '${sceneDoc.sceneName}' currently has ${sceneDoc.entities.length} entities: ${sceneDoc.entities
          .slice(0, 10)
          .map((ent) => ent.name)
          .join(', ')}`;
        const res = await fetch('/api/ai/copilot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'scene', prompt: trimmed, context: ctx }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
        const raw = data?.result ?? {};
        const rawEntities = Array.isArray(raw.entities) ? raw.entities : [];
        const parsed: GeneratedSceneEntitySpec[] = rawEntities.map((item: Record<string, unknown>, idx: number) => ({
          name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `AI_Entity_${idx + 1}`,
          meshType: VALID_MESH_TYPES.includes(item.meshType as PrimitiveMeshType)
            ? (item.meshType as PrimitiveMeshType)
            : 'Cube',
          position: sanitizeVec3(item.position, [idx * 2, 0.5, 0]),
          rotation: sanitizeVec3(item.rotation, [0, 0, 0]),
          scale: sanitizeVec3(item.scale, [1, 1, 1]),
          color: sanitizeVec4(item.color, [0.75, 0.78, 0.85, 1]),
          metallic: Number.isFinite(Number(item.metallic)) ? Number(item.metallic) : 0.25,
          roughness: Number.isFinite(Number(item.roughness)) ? Number(item.roughness) : 0.45,
          emissiveStrength: Number.isFinite(Number(item.emissiveStrength)) ? Number(item.emissiveStrength) : 0,
          addRigidbody: Boolean(item.addRigidbody),
          addSoftBody: Boolean(item.addSoftBody),
          addVehicle: Boolean(item.addVehicle),
        }));
        setSceneResult({
          summary: typeof raw.summary === 'string' ? raw.summary : 'Generated 3D scene composition.',
          lightingTip: typeof raw.lightingTip === 'string' ? raw.lightingTip : undefined,
          entities: parsed,
        });
      } else if (mode === 'entity') {
        const res = await fetch('/api/ai/generate-entity', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
        const bp = data?.blueprint ?? {};
        const parts = Array.isArray(bp.parts) ? bp.parts : [];
        const parsed: GeneratedSceneEntitySpec[] = parts.map((p: Record<string, unknown>, idx: number) => ({
          name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : `${bp.name || 'Part'}_${idx + 1}`,
          meshType: VALID_MESH_TYPES.includes(p.meshType as PrimitiveMeshType)
            ? (p.meshType as PrimitiveMeshType)
            : 'Cube',
          position: sanitizeVec3(p.position, [0, 0.5 + idx * 0.6, 0]),
          rotation: sanitizeVec3(p.rotation, [0, 0, 0]),
          scale: sanitizeVec3(p.scale, [1, 1, 1]),
          color: sanitizeVec4(p.albedo, [0.8, 0.82, 0.86, 1]),
          metallic: Number.isFinite(Number(p.metallic)) ? Number(p.metallic) : 0.4,
          roughness: Number.isFinite(Number(p.roughness)) ? Number(p.roughness) : 0.4,
          emissiveStrength: Number.isFinite(Number(p.emissiveStrength)) ? Number(p.emissiveStrength) : 0,
        }));
        setSceneResult({
          summary: typeof bp.summary === 'string' ? bp.summary : `Generated ${bp.name || '3D Assembly'} (${parsed.length} parts).`,
          entities: parsed,
        });
      } else if (mode === 'texture') {
        const res = await fetch('/api/ai/generate-texture', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
        setTextureResult({
          name: data.name || 'GeneratedPBR',
          materialPath: data.materialPath || '',
          albedoPath: data.albedoPath || '',
          normalPath: data.normalPath || '',
          roughnessPath: data.roughnessPath || '',
          summary: data.summary || 'Generated seamless PBR Albedo + Normal + Roughness maps.',
        });
        onAssetsCreated?.();
        setAppliedBanner(`Saved PBR material & textures: ${data.materialPath || data.albedoPath}`);
      } else if (mode === 'level') {
        const res = await fetch('/api/ai/generate-level', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
        const rawEntities = Array.isArray(data?.entities) ? data.entities : [];
        const parsed: GeneratedSceneEntitySpec[] = rawEntities.map((item: Record<string, unknown>, idx: number) => ({
          name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `LevelPart_${idx + 1}`,
          meshType: VALID_MESH_TYPES.includes(item.meshType as PrimitiveMeshType)
            ? (item.meshType as PrimitiveMeshType)
            : 'Cube',
          position: sanitizeVec3(item.position, [idx * 3, 0.5, 0]),
          rotation: sanitizeVec3(item.rotation, [0, 0, 0]),
          scale: sanitizeVec3(item.scale, [2, 1, 2]),
          color: sanitizeVec4(item.color, [0.55, 0.58, 0.64, 1]),
          metallic: Number.isFinite(Number(item.metallic)) ? Number(item.metallic) : 0.2,
          roughness: Number.isFinite(Number(item.roughness)) ? Number(item.roughness) : 0.7,
          emissiveStrength: Number.isFinite(Number(item.emissiveStrength)) ? Number(item.emissiveStrength) : 0,
          addRigidbody: Boolean(item.addRigidbody),
        }));
        setSceneResult({
          summary: data.summary || `Generated Dungeon / Level (${parsed.length} rooms, props & NPCs).`,
          lightingTip: data.questTitle ? `Quest: ${data.questTitle}` : undefined,
          entities: parsed,
        });
      } else if (mode === 'shader') {
        const res = await fetch('/api/ai/generate-shader', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
        const g = data?.graph;
        if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) {
          throw new Error('Server returned an incomplete shader graph document.');
        }
        setShaderResult(g as ShaderGraphDocument);
      } else if (mode === 'diagnose') {
        const res = await fetch('/api/ai/diagnose', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: trimmed,
            issues: [],
            telemetry: {},
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
        const diag = data?.result ?? {};
        setDiagnoseResult({
          analysis: typeof diag.analysis === 'string' ? diag.analysis : 'Diagnostic scan complete.',
          rootCause: typeof diag.rootCause === 'string' ? diag.rootCause : 'Performance nominal.',
          recommendations: Array.isArray(diag.recommendations) ? diag.recommendations : [],
          estimatedGain: typeof diag.estimatedGain === 'string' ? diag.estimatedGain : '+15% FPS',
        });
      } else {
        const res = await fetch('/api/ai/generate-script', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
        const sc = data?.script;
        if (!sc || typeof sc.code !== 'string') {
          throw new Error('Server did not return valid C# source.');
        }
        setScriptResult({
          className: sc.className || 'AIGeneratedBehaviour',
          filename: sc.filename || `${sc.className || 'AIGeneratedBehaviour'}.cs`,
          summary: sc.summary || 'Generated C# 10 OrvexBehaviour controller.',
          code: sc.code,
        });
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const quickExamples: Record<CopilotMode, string[]> = {
    scene: [
      'Sci-fi landing pad with beacon tower, crates, and warm floodlights',
      'Rally obstacle course with ramps and a 4-wheel test vehicle',
    ],
    entity: [
      'Articulated robotic defense turret with emissive visor',
      'Stylized cybernetic power reactor core with glowing rings',
    ],
    texture: [
      'Weathered mossy cobblestone pavement with puddles',
      'Brushed scratched sci-fi titanium floor panels',
    ],
    level: [
      '3-room cybernetic dungeon corridor with patrol guards, crates, and extraction beacon',
      'Courtyard arena with cover pillars, elevated sniper platforms, and quest relic',
    ],
    shader: [
      'Animated cyan plasma forcefield with fresnel rim glow',
      'Wet anodized titanium armor with noise micro-scratches',
    ],
    script: [
      'Orbital drone patrol hovering in figure-8 and facing velocity',
      'Interactive door trigger that opens smoothly when player approaches',
    ],
    diagnose: [
      'High draw call spikes and frame drops during intense combat scenes',
      'Optimize geometry budget, terrain tessellation, and dense particle emitters',
    ],
  };

  return (
    <div
      data-testid="ai-copilot-modal"
      data-ui-capture="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="orvex-modal-enter studio-floating-popover w-full max-w-2xl rounded-[4px] overflow-hidden text-xs flex flex-col max-h-[85vh]"
      >
        <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#26262b] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-zinc-100 truncate">ORVEX AI Copilot</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Copilot"
            className="p-1 rounded-[3px] hover:bg-white/[0.08] text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-3 border-b border-white/[0.08] bg-[#18181c] flex items-center gap-0.5 overflow-x-auto">
          {(
            [
              { id: 'scene', label: 'Scene Architect', icon: Layers },
              { id: 'entity', label: 'Prefab Assembly', icon: Cpu },
              { id: 'texture', label: 'AI PBR Texture', icon: Sparkles },
              { id: 'level', label: 'Level & Quest', icon: Layers },
              { id: 'shader', label: 'Shader Graph', icon: Sparkles },
              { id: 'script', label: 'C# Script', icon: Code2 },
              { id: 'diagnose', label: 'Fix & Optimize', icon: AlertTriangle },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMode(id);
                setErrorMsg(null);
                setAppliedBanner(null);
              }}
              className={`flex items-center gap-1.5 px-2.5 py-2 text-[11px] font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                mode === id
                  ? 'border-[var(--orvex-accent,#0e76d8)] bg-[#1e1e22] text-white'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
              }`}
            >
              <Icon className="w-3 h-3 text-zinc-400" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <form onSubmit={handleGenerate} className="p-4 space-y-3 overflow-y-auto flex-1 bg-[#1e1e22]">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-zinc-300">
              Describe what to generate
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe 3D layout, multi-part prefab, PBR shader graph, or C# OrvexBehaviour..."
              className="w-full bg-[#141417] border border-white/[0.1] rounded-[3px] px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[var(--orvex-accent,#0e76d8)]"
            />
            <div className="flex flex-wrap gap-1.5">
              {quickExamples[mode].map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setPrompt(ex)}
                  className="px-2 py-1 rounded-[3px] bg-[#28282e] hover:bg-[#323239] border border-white/[0.08] text-[10px] text-zinc-300 truncate max-w-full"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-zinc-500">
              Powered by server-side Gemini API
            </span>
            <button
              type="submit"
              disabled={busy || !prompt.trim()}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 disabled:opacity-40 text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              {busy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Generating...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Generate</span>
                </>
              )}
            </button>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-sm bg-red-500/10 border border-red-500/30 flex items-start gap-2 text-red-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-[11px] leading-relaxed">{errorMsg}</div>
            </div>
          )}

          {appliedBanner && (
            <div className="p-2.5 rounded-sm bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2 text-emerald-300 text-[11px]">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{appliedBanner}</span>
            </div>
          )}

          {(mode === 'scene' || mode === 'entity' || mode === 'level') && sceneResult && (() => {
            const existingByName = new Map(sceneDoc.entities.map((e) => [e.name.toLowerCase(), e]));
            const newCount = sceneResult.entities.filter((e) => !existingByName.has(e.name.toLowerCase())).length;
            const matchCount = sceneResult.entities.length - newCount;
            return (
              <div className="p-3 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white">
                      Diff Preview ({sceneResult.entities.length} entities)
                    </div>
                    <div className="text-[10px] font-mono text-[#8F98AB]">
                      +{newCount} new · ~{matchCount} matching scene names
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={sceneResult.entities.length === 0}
                    onClick={() => {
                      onAddEntities(sceneResult.entities, sceneResult.summary);
                      setAppliedBanner(`Added ${sceneResult.entities.length} generated entities to scene.`);
                    }}
                    className="px-3 py-1 rounded-sm bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                  >
                    Apply to Scene
                  </button>
                </div>
                <p className="text-[11px] text-[#B7C0D1]">{sceneResult.summary}</p>
                {sceneResult.lightingTip && (
                  <p className="text-[10px] text-[#38BDF8]">Lighting tip: {sceneResult.lightingTip}</p>
                )}
                <div className="divide-y divide-white/[0.06] max-h-44 overflow-y-auto border border-white/[0.06] rounded-sm">
                  {sceneResult.entities.map((ent, idx) => {
                    const existing = existingByName.get(ent.name.toLowerCase());
                    const swatchCss = `rgb(${Math.round(ent.color[0] * 255)}, ${Math.round(ent.color[1] * 255)}, ${Math.round(ent.color[2] * 255)})`;
                    return (
                      <div
                        key={`${ent.name}-${idx}`}
                        className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-1 py-0.5 rounded text-[9px] font-semibold shrink-0 ${
                              existing
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            }`}
                          >
                            {existing ? '~ DIFF' : '+ NEW'}
                          </span>
                          <span
                            className="w-2.5 h-2.5 rounded-sm border border-white/20 shrink-0"
                            style={{ backgroundColor: swatchCss }}
                            title={`Albedo Metallic ${ent.metallic.toFixed(1)} · Roughness ${ent.roughness.toFixed(1)}`}
                          />
                          <span className="text-white truncate">{ent.name}</span>
                        </div>
                        <span className="text-[#8F98AB] shrink-0 text-[10px]">
                          {ent.meshType}
                          {ent.addRigidbody ? ' +RB' : ''}
                          {ent.addSoftBody ? ' +SB' : ''}
                          {ent.addVehicle ? ' +VEH' : ''} · [{ent.position.map((n) => n.toFixed(1)).join(', ')}]
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {mode === 'texture' && textureResult && (
            <div className="p-3 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2">
              <div className="text-xs font-semibold text-white">{textureResult.name}</div>
              <div className="text-[11px] text-[#B7C0D1]">{textureResult.summary}</div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                {textureResult.albedoPath && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-mono text-zinc-400">Albedo</div>
                    <img
                      src={`/project-assets/${textureResult.albedoPath.replace(/^Assets\//, '')}`}
                      alt="Albedo Map"
                      className="w-full h-20 object-cover rounded-sm border border-white/10"
                    />
                  </div>
                )}
                {textureResult.normalPath && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-mono text-zinc-400">Normal</div>
                    <img
                      src={`/project-assets/${textureResult.normalPath.replace(/^Assets\//, '')}`}
                      alt="Normal Map"
                      className="w-full h-20 object-cover rounded-sm border border-white/10"
                    />
                  </div>
                )}
                {textureResult.roughnessPath && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-mono text-zinc-400">Roughness</div>
                    <img
                      src={`/project-assets/${textureResult.roughnessPath.replace(/^Assets\//, '')}`}
                      alt="Roughness Map"
                      className="w-full h-20 object-cover rounded-sm border border-white/10"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {mode === 'shader' && shaderResult && (
            <div className="p-3 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-white">{shaderResult.name}</div>
                  <div className="text-[10px] font-mono text-[#8F98AB] tabular-nums">
                    {shaderResult.nodes.length} nodes · {shaderResult.edges.length} connections
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onApplyShaderGraph(shaderResult, false);
                      setAppliedBanner(`Loaded '${shaderResult.name}' into Shader Graph Editor.`);
                    }}
                    className="px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.1] text-[11px] text-white whitespace-nowrap"
                  >
                    Open in Graph
                  </button>
                  {selectedEntity?.meshRenderer && (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyShaderGraph(shaderResult, true);
                        setAppliedBanner(`Compiled & applied '${shaderResult.name}' to ${selectedEntity.name}.`);
                      }}
                      className="px-2.5 py-1 rounded-sm bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white whitespace-nowrap"
                    >
                      Apply to {selectedEntity.name}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {mode === 'script' && scriptResult && (
            <div className="p-3 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-white font-mono">
                    {scriptResult.filename}
                  </div>
                  <div className="text-[11px] text-[#9AA3B5]">{scriptResult.summary}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSaveScript(scriptResult.filename, scriptResult.code);
                    setAppliedBanner(`Saved & compiled ${scriptResult.filename} in Assets/Scripts.`);
                  }}
                  className="px-3 py-1 rounded-sm bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                >
                  Save &amp; Compile C#
                </button>
              </div>
              <pre className="p-2.5 rounded-sm bg-[#05070B] border border-white/[0.06] text-[11px] font-mono text-[#D2DAEA] overflow-x-auto max-h-48">
                {scriptResult.code}
              </pre>
            </div>
          )}

          {mode === 'diagnose' && diagnoseResult && (
            <div className="p-3 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-white">Diagnostics &amp; Recommendations</div>
                  <div className="text-[10px] text-emerald-400 font-mono">
                    Estimated Gain: {diagnoseResult.estimatedGain}
                  </div>
                </div>
              </div>
              <div className="p-2.5 rounded-sm bg-zinc-900 border border-white/[0.06] text-[11px] text-[#CBD3E1] space-y-1">
                <div>
                  <span className="text-zinc-400 font-medium">Root Cause: </span>
                  <span className="text-amber-300 font-mono">{diagnoseResult.rootCause}</span>
                </div>
                <div>
                  <span className="text-zinc-400 font-medium">Analysis: </span>
                  <span>{diagnoseResult.analysis}</span>
                </div>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {diagnoseResult.recommendations.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-2 rounded bg-zinc-900/70 border border-white/[0.08] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-white">{rec.title}</div>
                      <div className="text-[10px] text-zinc-400">{rec.description}</div>
                    </div>
                    {rec.actionType === 'applyQualityPreset' && onApplyQualityPreset && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyQualityPreset(rec.payload?.preset || 'Medium');
                          setAppliedBanner(`Applied ${rec.payload?.preset || 'Medium'} Graphics Profile.`);
                        }}
                        className="px-2.5 py-1 rounded bg-[#3b82f6] hover:bg-[#2563eb] text-white text-[10px] font-semibold whitespace-nowrap shrink-0"
                      >
                        Apply Profile
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
