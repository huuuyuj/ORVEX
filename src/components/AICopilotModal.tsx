import React, { useState } from 'react';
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
import type { ShaderGraphDocument } from '../engine/shaderGraph';
import type { EntityData, PrimitiveMeshType, SceneDocument, Vec3, Vec4 } from '../engine/types';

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
}

type CopilotMode = 'scene' | 'entity' | 'shader' | 'script';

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
}) => {
  const [mode, setMode] = useState<CopilotMode>('scene');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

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
    shader: [
      'Animated cyan plasma forcefield with fresnel rim glow',
      'Wet anodized titanium armor with noise micro-scratches',
    ],
    script: [
      'Orbital drone patrol hovering in figure-8 and facing velocity',
      'Interactive door trigger that opens smoothly when player approaches',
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
        className="w-full max-w-2xl rounded-sm bg-[#18181b] border border-white/[0.12] shadow-2xl overflow-hidden text-xs flex flex-col max-h-[85vh]"
      >
        <div className="px-4 py-3 border-b border-white/[0.08] bg-[#09090b] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-[#3b82f6] shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white truncate">ORVEX AI Copilot</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Copilot"
            className="p-1 rounded-sm hover:bg-white/10 text-[#8F98AB] hover:text-white"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 pt-3 pb-2 border-b border-white/[0.08] bg-[#18181b] flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'scene', label: 'Scene Architect', icon: Layers },
              { id: 'entity', label: 'Prefab Assembly', icon: Cpu },
              { id: 'shader', label: 'Shader Graph', icon: Sparkles },
              { id: 'script', label: 'C# Script', icon: Code2 },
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
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                mode === id
                  ? 'bg-[#27272a] text-white border border-white/[0.14]'
                  : 'text-[#8F98AB] hover:text-white border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5 text-[#3b82f6]" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <form onSubmit={handleGenerate} className="p-4 space-y-3 overflow-y-auto flex-1">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-[#9AA3B5]">
              Describe what to generate
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe 3D layout, multi-part prefab, PBR shader graph, or C# OrvexBehaviour..."
              className="w-full bg-[#09090b] border border-white/[0.12] rounded-sm px-3 py-2 text-xs text-white placeholder-[#596275] focus:outline-none focus:border-[#3b82f6]"
            />
            <div className="flex flex-wrap gap-1.5">
              {quickExamples[mode].map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setPrompt(ex)}
                  className="px-2 py-1 rounded-sm bg-[#27272a] hover:bg-[#27272a] border border-white/[0.08] text-[10px] text-[#AEB7C8] truncate max-w-full"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-[#7F889A]">
              Powered by server-side Gemini API
            </span>
            <button
              type="submit"
              disabled={busy || !prompt.trim()}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-xs font-semibold text-white whitespace-nowrap shrink-0"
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

          {(mode === 'scene' || mode === 'entity') && sceneResult && (
            <div className="p-3 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-white">
                  Preview ({sceneResult.entities.length} entities)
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
                {sceneResult.entities.map((ent, idx) => (
                  <div
                    key={`${ent.name}-${idx}`}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
                  >
                    <span className="text-white truncate">{ent.name}</span>
                    <span className="text-[#8F98AB] shrink-0">
                      {ent.meshType} · [{ent.position.map((n) => n.toFixed(1)).join(', ')}]
                    </span>
                  </div>
                ))}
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
                    className="px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#27272a] border border-white/[0.1] text-[11px] text-white whitespace-nowrap"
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
        </form>
      </div>
    </div>
  );
};
