import React, { useEffect, useRef } from 'react';
import { AudioWaveform, Layout, Navigation, Play, Plus, Trash2, Volume2 } from 'lucide-react';
import { AUDIO_MIXER_GROUPS, OrvexAudioRuntime, REVERB_PRESET_DEFAULTS } from '../../engine/audio/audio';
import { createUiAnimationPreset } from '../../engine/scene/uiLayout';
import {
  AnimationCurveMode,
  AudioMixerGroup,
  BlendTreeMode,
  ReverbPreset,
  UIAnchorPreset,
  UIAnimationTrigger,
  UICanvasBillboardMode,
  UICanvasRenderMode,
  UICanvasScaleMode,
  UIEasingKind,
  UIElementKind,
  UILayoutAlignment,
} from '../../engine/core/types';
import {
  BufferedNumberInput,
  ComponentInspectorContext,
  Vec3Input,
  hexToRgbFloat,
  rgbFloatToHex,
} from './InspectorShared';

export const AnimatorInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  allEntities,
  readOnly,
  commitEntity,
  removeComponent,
  onOpenTimeline,
}) => {
  if (!entity.animator) return null;
  const anim = entity.animator;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white">Animator ({anim.currentState})</span>
        <div className="flex items-center gap-1">
          {onOpenTimeline && (
            <button
              type="button"
              onClick={onOpenTimeline}
              className="px-1.5 py-0.5 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-[#cfd5e0]"
            >
              Timeline
            </button>
          )}
          <button
            type="button"
            disabled={readOnly}
            onClick={() => removeComponent('animator')}
            className="p-1 text-[#8b93a5] hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Curve Mode</span>
          <select
            disabled={readOnly}
            value={anim.curveMode ?? 'Smooth'}
            onChange={(e) =>
              commitEntity({
                ...entity,
                animator: { ...anim, curveMode: e.target.value as AnimationCurveMode },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Linear">Linear</option>
            <option value="Smooth">Smooth</option>
            <option value="Bezier">Bezier</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Blend Tree</span>
          <select
            disabled={readOnly}
            value={anim.blendTreeMode ?? 'Blend1D'}
            onChange={(e) =>
              commitEntity({
                ...entity,
                animator: { ...anim, blendTreeMode: e.target.value as BlendTreeMode },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Single">Single</option>
            <option value="Blend1D">Blend 1D</option>
            <option value="Blend2D">Blend 2D</option>
          </select>
        </label>
      </div>

      <label className="block space-y-1">
        <div className="flex justify-between text-[11px] text-[#9aa3b5]">
          <span>Blend Weight</span>
          <span className="font-mono tabular-nums">{anim.blendWeight.toFixed(2)}</span>
        </div>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          disabled={readOnly}
          value={anim.blendWeight}
          onChange={(e) =>
            commitEntity({
              ...entity,
              animator: { ...anim, blendWeight: parseFloat(e.target.value) },
            })
          }
          className="w-full accent-[var(--orvex-accent,#3b82f6)]"
        />
      </label>

      <div className="grid grid-cols-3 gap-1.5 text-[11px] text-[#cfd5e0]">
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(anim.showSkeleton)}
            onChange={(e) =>
              commitEntity({ ...entity, animator: { ...anim, showSkeleton: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Skeleton</span>
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(anim.ikEnabled)}
            onChange={(e) =>
              commitEntity({ ...entity, animator: { ...anim, ikEnabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Look-At IK</span>
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(anim.springMotionEnabled)}
            onChange={(e) =>
              commitEntity({
                ...entity,
                animator: { ...anim, springMotionEnabled: e.target.checked },
              })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Spring</span>
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(anim.rootMotion)}
            onChange={(e) =>
              commitEntity({ ...entity, animator: { ...anim, rootMotion: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Root Motion</span>
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(anim.retargetingEnabled)}
            onChange={(e) =>
              commitEntity({
                ...entity,
                animator: { ...anim, retargetingEnabled: e.target.checked },
              })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Retarget</span>
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(anim.footIkEnabled)}
            onChange={(e) =>
              commitEntity({ ...entity, animator: { ...anim, footIkEnabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Foot IK</span>
        </label>
      </div>

      {anim.ikEnabled && (
        <label className="block space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">IK Target</span>
          <select
            disabled={readOnly}
            value={anim.ikTargetEntityId ?? ''}
            onChange={(e) =>
              commitEntity({
                ...entity,
                animator: { ...anim, ikTargetEntityId: e.target.value || null },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
          >
            <option value="">None</option>
            {allEntities
              .filter((c) => c.id !== entity.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
      )}

      <div className="rounded-sm border border-white/[0.08] bg-[#09090b] p-2 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            IK Chains ({anim.ikChains?.length ?? 0})
          </span>
          <div className="flex items-center gap-1">
            {(['TwoBone', 'FABRIK'] as const).map((solver) => (
              <button
                key={solver}
                type="button"
                disabled={readOnly}
                onClick={() => {
                  const existing = anim.ikChains ?? [];
                  commitEntity({
                    ...entity,
                    animator: {
                      ...anim,
                      ikChains: [
                        ...existing,
                        {
                          id: `ik_${Date.now().toString(36)}_${existing.length}`,
                          name: solver === 'TwoBone' ? 'RightArmIK' : 'SpineReachFABRIK',
                          enabled: true,
                          solver,
                          boneNames:
                            solver === 'TwoBone'
                              ? ['RightUpperArm', 'RightLowerArm', 'RightHand']
                              : ['Hips', 'Spine', 'Chest', 'Neck', 'Head'],
                          targetEntityId: null,
                          weight: 0.85,
                          maxIterations: solver === 'FABRIK' ? 12 : undefined,
                        },
                      ],
                    },
                  });
                }}
                className="px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-white/10 border border-white/10 text-[9px] text-[#38BDF8]"
              >
                + {solver}
              </button>
            ))}
          </div>
        </div>
        {(anim.ikChains ?? []).map((chain, idx) => (
          <div key={chain.id} className="p-1.5 rounded-sm bg-[#18181b] border border-white/[0.06] space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-mono text-white truncate">
                {chain.name} ({chain.solver})
              </span>
              <button
                type="button"
                disabled={readOnly}
                onClick={() =>
                  commitEntity({
                    ...entity,
                    animator: {
                      ...anim,
                      ikChains: (anim.ikChains ?? []).filter((_, i) => i !== idx),
                    },
                  })
                }
                className="text-[#8b93a5] hover:text-red-400 text-xs"
              >
                ×
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <select
                aria-label={`IK Chain ${chain.name} Target`}
                disabled={readOnly}
                value={chain.targetEntityId ?? ''}
                onChange={(e) => {
                  const next = [...(anim.ikChains ?? [])];
                  next[idx] = { ...chain, targetEntityId: e.target.value || null };
                  commitEntity({ ...entity, animator: { ...anim, ikChains: next } });
                }}
                className="bg-[#09090b] border border-white/10 rounded-sm px-1 py-0.5 text-[10px] text-white"
              >
                <option value="">Target Entity...</option>
                {allEntities
                  .filter((c) => c.id !== entity.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
              <input
                type="text"
                disabled={readOnly}
                aria-label={`IK Chain ${chain.name} Bones`}
                value={chain.boneNames.join(',')}
                onChange={(e) => {
                  const next = [...(anim.ikChains ?? [])];
                  next[idx] = {
                    ...chain,
                    boneNames: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                  };
                  commitEntity({ ...entity, animator: { ...anim, ikChains: next } });
                }}
                className="bg-[#09090b] border border-white/10 rounded-sm px-1 py-0.5 text-[10px] font-mono text-white"
              />
            </div>
            <label className="flex items-center gap-1.5 text-[9px] text-[#9aa3b5]">
              <span>Weight</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                disabled={readOnly}
                value={chain.weight}
                onChange={(e) => {
                  const next = [...(anim.ikChains ?? [])];
                  next[idx] = { ...chain, weight: parseFloat(e.target.value) };
                  commitEntity({ ...entity, animator: { ...anim, ikChains: next } });
                }}
                className="flex-1 accent-sky-400"
              />
              <span className="font-mono w-7 text-right">{chain.weight.toFixed(2)}</span>
            </label>
          </div>
        ))}
      </div>

      <div className="rounded-sm border border-white/[0.08] bg-[#09090b] p-2 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            State Machine ({anim.states?.length ?? 3} States)
          </span>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              const curStates = anim.states ?? [
                { name: 'Idle', clipName: 'Idle', speed: 1, loop: true },
                { name: 'Walk', clipName: 'Walk', speed: 1.1, loop: true },
                { name: 'Run', clipName: 'Run', speed: 1.4, loop: true },
              ];
              const curTransitions = anim.transitions ?? [];
              commitEntity({
                ...entity,
                animator: {
                  ...anim,
                  states: curStates,
                  transitions: [
                    ...curTransitions,
                    {
                      fromState: curStates[0]?.name ?? 'Idle',
                      toState: curStates[1]?.name ?? 'Walk',
                      conditionParam: 'speed',
                      operator: '>',
                      threshold: 0.25,
                      duration: 0.2,
                    },
                  ],
                },
              });
            }}
            className="px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-white/10 border border-white/10 text-[10px] text-[#38BDF8]"
          >
            + Transition
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <label className="space-y-0.5">
            <span className="block text-[10px] text-[#8b93a5]">Current State</span>
            <select
              disabled={readOnly}
              value={anim.currentState}
              onChange={(e) =>
                commitEntity({
                  ...entity,
                  animator: { ...anim, currentState: e.target.value },
                })
              }
              className="w-full bg-[#27272a] border border-white/10 rounded-sm px-1.5 py-1 text-[10px] font-mono text-white"
            >
              {(anim.states?.map((s) => s.name) ?? anim.clipNames ?? ['Idle', 'Walk', 'Run']).map(
                (st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ),
              )}
            </select>
          </label>
          <label className="space-y-0.5">
            <span className="block text-[10px] text-[#8b93a5]">Crossfade (s)</span>
            <BufferedNumberInput
              step={0.05}
              min={0}
              max={2}
              decimals={2}
              disabled={readOnly}
              value={anim.crossFadeDuration ?? 0.2}
              onCommit={(crossFadeDuration) =>
                commitEntity({ ...entity, animator: { ...anim, crossFadeDuration } })
              }
            />
          </label>
        </div>
        {(anim.transitions?.length ?? 0) > 0 && (
          <div className="space-y-1 max-h-24 overflow-y-auto pt-1 border-t border-white/[0.06]">
            {anim.transitions!.map((tr, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between text-[10px] font-mono text-[#cbd5e1] bg-[#27272a] px-1.5 py-0.5 rounded-sm"
              >
                <span className="truncate">
                  {tr.fromState} → {tr.toState} ({tr.conditionParam} {tr.operator} {tr.threshold})
                </span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    commitEntity({
                      ...entity,
                      animator: {
                        ...anim,
                        transitions: anim.transitions!.filter((_, i) => i !== idx),
                      },
                    })
                  }
                  className="text-[#64748B] hover:text-red-400 ml-1"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export const CharacterControllerInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.characterController) return null;
  const cc = entity.characterController;
  return (
    <section className="p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white">CharacterController</span>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => removeComponent('characterController')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Move Speed</span>
          <BufferedNumberInput
            step={0.5}
            min={0.5}
            max={40}
            decimals={1}
            disabled={readOnly}
            value={cc.moveSpeed}
            onCommit={(moveSpeed) =>
              commitEntity({ ...entity, characterController: { ...cc, moveSpeed } })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Jump Force</span>
          <BufferedNumberInput
            step={0.5}
            min={1}
            max={40}
            decimals={1}
            disabled={readOnly}
            value={cc.jumpForce}
            onCommit={(jumpForce) =>
              commitEntity({ ...entity, characterController: { ...cc, jumpForce } })
            }
          />
        </label>
      </div>
    </section>
  );
};

export const AudioSourceInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
  audioAssets,
}) => {
  const audioPreviewRef = useRef<OrvexAudioRuntime | null>(null);
  useEffect(() => {
    return () => {
      audioPreviewRef.current?.stop();
      audioPreviewRef.current = null;
    };
  }, []);

  if (!entity.audioSource) return null;
  const src = entity.audioSource;

  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white flex items-center gap-1.5">
          <Volume2 className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
          <span>AudioSource</span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (!audioPreviewRef.current) {
                audioPreviewRef.current = new OrvexAudioRuntime();
              }
              audioPreviewRef.current.previewClip(src.clipPath, src.volume, src.pitch);
            }}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#27272a] border border-white/[0.08] text-[10px] text-[#38BDF8]"
          >
            <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            disabled={readOnly}
            aria-label="Remove AudioSource"
            onClick={() => removeComponent('audioSource')}
            className="p-1 text-[#8b93a5] hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <label className="block space-y-1">
        <span className="block text-[11px] text-[#9aa3b5]">Audio Clip</span>
        <select
          disabled={readOnly}
          value={src.clipPath}
          onChange={(e) =>
            commitEntity({ ...entity, audioSource: { ...src, clipPath: e.target.value } })
          }
          className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs font-mono text-white"
        >
          <option value="ProceduralWind">ProceduralWind</option>
          <option value="ProceduralOcean">ProceduralOcean</option>
          <option value="ProceduralChime">ProceduralChime</option>
          {audioAssets.map((a) => (
            <option key={a.path} value={a.path}>
              {a.name}
            </option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Volume</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={src.volume}
            onCommit={(volume) => commitEntity({ ...entity, audioSource: { ...src, volume } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Pitch</span>
          <BufferedNumberInput
            step={0.1}
            min={0.25}
            max={3}
            decimals={2}
            disabled={readOnly}
            value={src.pitch}
            onCommit={(pitch) => commitEntity({ ...entity, audioSource: { ...src, pitch } })}
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Min Dist (m)</span>
          <BufferedNumberInput
            step={0.5}
            min={0.1}
            max={100}
            decimals={1}
            disabled={readOnly}
            value={src.minDistance ?? 1.5}
            onCommit={(minDistance) =>
              commitEntity({ ...entity, audioSource: { ...src, minDistance } })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Max Dist (m)</span>
          <BufferedNumberInput
            step={1}
            min={1}
            max={250}
            decimals={1}
            disabled={readOnly}
            value={src.maxDistance ?? 28}
            onCommit={(maxDistance) =>
              commitEntity({ ...entity, audioSource: { ...src, maxDistance } })
            }
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs text-[#cfd5e0]">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={src.playOnAwake !== false}
            onChange={(e) =>
              commitEntity({ ...entity, audioSource: { ...src, playOnAwake: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Awake</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={src.loop}
            onChange={(e) =>
              commitEntity({ ...entity, audioSource: { ...src, loop: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Loop</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(src.spatial3D)}
            onChange={(e) =>
              commitEntity({ ...entity, audioSource: { ...src, spatial3D: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Spatial 3D</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={src.occlusionEnabled !== false}
            onChange={(e) =>
              commitEntity({
                ...entity,
                audioSource: { ...src, occlusionEnabled: e.target.checked },
              })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Occlusion</span>
        </label>
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] text-[#8f98ab]">Mixer Bus</span>
        <select
          disabled={readOnly}
          value={src.mixerGroup ?? 'SFX'}
          onChange={(e) =>
            commitEntity({
              ...entity,
              audioSource: { ...src, mixerGroup: e.target.value as AudioMixerGroup },
            })
          }
          className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
        >
          {AUDIO_MIXER_GROUPS.map((group) => (
            <option key={group} value={group}>
              {group}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
};

export const AudioReverbZoneInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.audioReverbZone) return null;
  const zone = entity.audioReverbZone;
  return (
    <section data-testid="audio-reverb-zone-section" className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white flex items-center gap-1.5">
          <AudioWaveform className="w-3.5 h-3.5 text-[#34D399]" aria-hidden="true" />
          <span>AudioReverbZone</span>
        </span>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove AudioReverbZone"
          onClick={() => removeComponent('audioReverbZone')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <label className="block space-y-1">
        <span className="block text-[11px] text-[#9aa3b5]">Acoustic Preset</span>
        <select
          disabled={readOnly}
          value={zone.preset}
          onChange={(e) => {
            const preset = e.target.value as ReverbPreset;
            const presetCfg = REVERB_PRESET_DEFAULTS[preset];
            commitEntity({
              ...entity,
              audioReverbZone: {
                ...zone,
                preset,
                decaySeconds: presetCfg?.decaySeconds ?? zone.decaySeconds,
                wetLevel: presetCfg?.wetLevel ?? zone.wetLevel,
              },
            });
          }}
          className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
        >
          <option value="SmallRoom">Small Room</option>
          <option value="Hallway">Hallway</option>
          <option value="Cave">Cave</option>
          <option value="Cathedral">Cathedral</option>
          <option value="Outdoor">Outdoor</option>
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Min Radius (m)</span>
          <BufferedNumberInput
            step={0.5}
            min={0.5}
            max={100}
            decimals={1}
            disabled={readOnly}
            value={zone.minDistance}
            onCommit={(minDistance) =>
              commitEntity({ ...entity, audioReverbZone: { ...zone, minDistance } })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Max Radius (m)</span>
          <BufferedNumberInput
            step={1}
            min={1}
            max={150}
            decimals={1}
            disabled={readOnly}
            value={zone.maxDistance}
            onCommit={(maxDistance) =>
              commitEntity({ ...entity, audioReverbZone: { ...zone, maxDistance } })
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Wet Mix</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={zone.wetLevel}
            onCommit={(wetLevel) =>
              commitEntity({ ...entity, audioReverbZone: { ...zone, wetLevel } })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Decay (s)</span>
          <BufferedNumberInput
            step={0.2}
            min={0.1}
            max={8}
            decimals={2}
            disabled={readOnly}
            value={zone.decaySeconds}
            onCommit={(decaySeconds) =>
              commitEntity({ ...entity, audioReverbZone: { ...zone, decaySeconds } })
            }
          />
        </label>
      </div>

      <label className="flex items-center gap-1.5 text-xs text-[#cfd5e0]">
        <input
          type="checkbox"
          disabled={readOnly}
          checked={zone.enabled !== false}
          onChange={(e) =>
            commitEntity({ ...entity, audioReverbZone: { ...zone, enabled: e.target.checked } })
          }
          className="accent-[var(--orvex-accent,#3b82f6)]"
        />
        <span>Zone Active</span>
      </label>
    </section>
  );
};

export const VideoPlayerInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
  videoAssets,
}) => {
  if (!entity.videoPlayer) return null;
  const vp = entity.videoPlayer;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white">VideoPlayer</span>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove VideoPlayer"
          onClick={() => removeComponent('videoPlayer')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <label className="block space-y-1">
        <span className="block text-[11px] text-[#9aa3b5]">Video Asset (.mp4/.webm)</span>
        <select
          disabled={readOnly}
          value={vp.videoPath}
          onChange={(e) =>
            commitEntity({ ...entity, videoPlayer: { ...vp, videoPath: e.target.value } })
          }
          className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
        >
          <option value="">-- Select Video Asset --</option>
          {videoAssets.map((v) => (
            <option key={v.path} value={v.path}>
              {v.name}
            </option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Volume</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={vp.volume}
            onCommit={(volume) => commitEntity({ ...entity, videoPlayer: { ...vp, volume } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Speed</span>
          <BufferedNumberInput
            step={0.1}
            min={0.1}
            max={4}
            decimals={2}
            disabled={readOnly}
            value={vp.playbackSpeed}
            onCommit={(playbackSpeed) =>
              commitEntity({ ...entity, videoPlayer: { ...vp, playbackSpeed } })
            }
          />
        </label>
      </div>

      <div className="flex items-center gap-3 text-xs text-[#cfd5e0]">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={vp.loop}
            onChange={(e) =>
              commitEntity({ ...entity, videoPlayer: { ...vp, loop: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Loop</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={vp.muted}
            onChange={(e) =>
              commitEntity({ ...entity, videoPlayer: { ...vp, muted: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Muted</span>
        </label>
      </div>
    </section>
  );
};

export const NavMeshAgentInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
  onBakeNavMesh,
}) => {
  if (!entity.navMeshAgent) return null;
  const nav = entity.navMeshAgent;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Navigation className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
          <span className="text-xs font-semibold text-white">NavMesh Agent</span>
        </div>
        <div className="flex items-center gap-1">
          {onBakeNavMesh && (
            <button
              type="button"
              disabled={readOnly}
              data-testid="bake-navmesh-btn"
              onClick={onBakeNavMesh}
              className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-white/10 border border-[#38BDF8]/40 text-[10px] font-medium text-[#38BDF8] disabled:opacity-40"
            >
              Bake NavMesh
            </button>
          )}
          <button
            type="button"
            disabled={readOnly}
            aria-label="Remove NavMeshAgent"
            onClick={() => removeComponent('navMeshAgent')}
            className="p-1 text-[#8b93a5] hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Speed</span>
          <BufferedNumberInput
            step={0.2}
            min={0.1}
            max={25}
            decimals={2}
            disabled={readOnly}
            value={nav.speed}
            onCommit={(speed) => commitEntity({ ...entity, navMeshAgent: { ...nav, speed } })}
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Turn °/s</span>
          <BufferedNumberInput
            step={15}
            min={15}
            max={720}
            decimals={0}
            disabled={readOnly}
            value={nav.angularSpeed}
            onCommit={(angularSpeed) =>
              commitEntity({ ...entity, navMeshAgent: { ...nav, angularSpeed } })
            }
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Stop Dist</span>
          <BufferedNumberInput
            step={0.1}
            min={0.05}
            max={10}
            decimals={2}
            disabled={readOnly}
            value={nav.stoppingDistance}
            onCommit={(stoppingDistance) =>
              commitEntity({ ...entity, navMeshAgent: { ...nav, stoppingDistance } })
            }
          />
        </label>
      </div>

      <Vec3Input
        label="Destination"
        value={nav.destination ?? [0, 0, 0]}
        disabled={readOnly}
        step={0.5}
        onChange={(destination) =>
          commitEntity({ ...entity, navMeshAgent: { ...nav, destination } })
        }
      />

      <div className="grid grid-cols-2 gap-2 pt-1">
        <label className="flex items-center gap-1.5 text-xs text-[#cfd5e0]">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={nav.avoidanceEnabled !== false}
            onChange={(e) =>
              commitEntity({
                ...entity,
                navMeshAgent: { ...nav, avoidanceEnabled: e.target.checked },
              })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>RVO Avoidance</span>
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Avoid Radius</span>
          <BufferedNumberInput
            step={0.1}
            min={0.2}
            max={5}
            decimals={2}
            disabled={readOnly}
            value={nav.avoidanceRadius ?? 0.6}
            onCommit={(avoidanceRadius) =>
              commitEntity({ ...entity, navMeshAgent: { ...nav, avoidanceRadius } })
            }
          />
        </label>
      </div>
    </section>
  );
};

export const NavObstacleInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.navObstacle) return null;
  const obs = entity.navObstacle;
  return (
    <section className="p-3 space-y-2.5" data-testid="inspector-section-navobstacle">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Navigation className="w-3.5 h-3.5 text-[#f59e0b]" aria-hidden="true" />
          <span className="text-xs font-semibold text-white">NavMesh Obstacle</span>
        </div>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove NavObstacle"
          onClick={() => removeComponent('navObstacle')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Shape</span>
          <select
            disabled={readOnly}
            value={obs.shape}
            onChange={(e) =>
              commitEntity({
                ...entity,
                navObstacle: { ...obs, shape: e.target.value as 'Box' | 'Cylinder' },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Box">Box</option>
            <option value="Cylinder">Cylinder</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Radius (Cylinder)</span>
          <BufferedNumberInput
            step={0.1}
            min={0.2}
            max={20}
            decimals={2}
            disabled={readOnly}
            value={obs.radius}
            onCommit={(radius) => commitEntity({ ...entity, navObstacle: { ...obs, radius } })}
          />
        </label>
      </div>
      <Vec3Input
        label="Carve Box Size"
        value={obs.size}
        disabled={readOnly}
        step={0.1}
        min={0.2}
        onChange={(size) => commitEntity({ ...entity, navObstacle: { ...obs, size } })}
      />
    </section>
  );
};

export const UICanvasInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
  onSpawnUiTemplate,
}) => {
  if (!entity.uiCanvas) return null;
  const canvas = entity.uiCanvas;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Layout className="w-3.5 h-3.5 text-[#3b82f6]" aria-hidden="true" />
          <span className="text-xs font-semibold text-white">UI Canvas (HUD)</span>
        </div>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove UICanvas"
          onClick={() => removeComponent('uiCanvas')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Render Mode</span>
          <select
            aria-label="Canvas Render Mode"
            disabled={readOnly}
            value={canvas.renderMode}
            onChange={(e) =>
              commitEntity({
                ...entity,
                uiCanvas: { ...canvas, renderMode: e.target.value as UICanvasRenderMode },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
          >
            <option value="ScreenSpaceOverlay">Screen Overlay</option>
            <option value="WorldSpace">World Space</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Scale Mode</span>
          <select
            aria-label="Canvas Scale Mode"
            disabled={readOnly}
            value={canvas.scaleMode ?? 'ScaleWithScreenSize'}
            onChange={(e) =>
              commitEntity({
                ...entity,
                uiCanvas: { ...canvas, scaleMode: e.target.value as UICanvasScaleMode },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
          >
            <option value="ScaleWithScreenSize">Scale With Screen</option>
            <option value="ConstantPixelSize">Constant Pixel</option>
          </select>
        </label>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Ref Width</span>
          <BufferedNumberInput
            ariaLabel="Reference Resolution Width"
            step={64}
            min={320}
            max={3840}
            decimals={0}
            disabled={readOnly}
            value={canvas.referenceResolution?.[0] ?? 1280}
            onCommit={(rw) =>
              commitEntity({
                ...entity,
                uiCanvas: {
                  ...canvas,
                  referenceResolution: [rw, canvas.referenceResolution?.[1] ?? 720],
                },
              })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Ref Height</span>
          <BufferedNumberInput
            ariaLabel="Reference Resolution Height"
            step={32}
            min={240}
            max={2160}
            decimals={0}
            disabled={readOnly}
            value={canvas.referenceResolution?.[1] ?? 720}
            onCommit={(rh) =>
              commitEntity({
                ...entity,
                uiCanvas: {
                  ...canvas,
                  referenceResolution: [canvas.referenceResolution?.[0] ?? 1280, rh],
                },
              })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Sort Order</span>
          <BufferedNumberInput
            ariaLabel="Canvas Sort Order"
            step={1}
            min={-100}
            max={100}
            decimals={0}
            disabled={readOnly}
            value={canvas.sortOrder}
            onCommit={(sortOrder) =>
              commitEntity({ ...entity, uiCanvas: { ...canvas, sortOrder: Math.round(sortOrder) } })
            }
          />
        </label>
      </div>
      {canvas.renderMode === 'WorldSpace' && (
        <div className="space-y-2 pt-1 border-t border-white/[0.06]">
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">Billboard Mode</span>
              <select
                aria-label="World Canvas Billboard Mode"
                disabled={readOnly}
                value={canvas.billboardMode ?? 'FaceCamera'}
                onChange={(e) =>
                  commitEntity({
                    ...entity,
                    uiCanvas: {
                      ...canvas,
                      billboardMode: e.target.value as UICanvasBillboardMode,
                    },
                  })
                }
                className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
              >
                <option value="FaceCamera">Face Camera</option>
                <option value="YAxisOnly">Y-Axis Only</option>
                <option value="Fixed3D">Fixed 3D</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">World UI Scale</span>
              <BufferedNumberInput
                ariaLabel="World Space UI Scale"
                step={0.1}
                min={0.2}
                max={5}
                decimals={2}
                disabled={readOnly}
                value={canvas.worldScale ?? 1}
                onCommit={(worldScale) =>
                  commitEntity({ ...entity, uiCanvas: { ...canvas, worldScale } })
                }
              />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">World W</span>
              <BufferedNumberInput
                ariaLabel="World Space Width"
                step={0.25}
                min={0.5}
                max={20}
                decimals={2}
                disabled={readOnly}
                value={canvas.worldSize?.[0] ?? 4}
                onCommit={(ww) =>
                  commitEntity({
                    ...entity,
                    uiCanvas: {
                      ...canvas,
                      worldSize: [ww, canvas.worldSize?.[1] ?? 2.25],
                    },
                  })
                }
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">World H</span>
              <BufferedNumberInput
                ariaLabel="World Space Height"
                step={0.25}
                min={0.5}
                max={20}
                decimals={2}
                disabled={readOnly}
                value={canvas.worldSize?.[1] ?? 2.25}
                onCommit={(wh) =>
                  commitEntity({
                    ...entity,
                    uiCanvas: {
                      ...canvas,
                      worldSize: [canvas.worldSize?.[0] ?? 4, wh],
                    },
                  })
                }
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">Interact Dist</span>
              <BufferedNumberInput
                ariaLabel="World Space Interact Distance"
                step={1}
                min={1}
                max={100}
                decimals={1}
                disabled={readOnly}
                value={canvas.maxInteractDistance ?? 18}
                onCommit={(maxInteractDistance) =>
                  commitEntity({ ...entity, uiCanvas: { ...canvas, maxInteractDistance } })
                }
              />
            </label>
          </div>
        </div>
      )}
      {onSpawnUiTemplate && (
        <div className="space-y-1 pt-1 border-t border-white/[0.06]">
          <span className="block text-[10px] text-[#9aa3b5]">1-Click HUD Kits</span>
          <div className="grid grid-cols-2 gap-1">
            {(
              [
                { id: 'ActionRPG', label: 'Action RPG' },
                { id: 'SciFiShooter', label: 'Sci-Fi Visor' },
                { id: 'MinimalTimer', label: 'Match Timer' },
                { id: 'DialogueOverlay', label: 'Dialogue Box' },
              ] as const
            ).map((kit) => (
              <button
                key={kit.id}
                type="button"
                disabled={readOnly}
                onClick={() => onSpawnUiTemplate(kit.id)}
                className="px-2 py-1 rounded-sm bg-[#18181b] hover:bg-[#27272a] border border-white/10 text-[10px] text-[#E6EBF5] text-left disabled:opacity-40"
              >
                + {kit.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export const UIElementInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.uiElement) return null;
  const el = entity.uiElement;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Layout className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
          <span className="text-xs font-semibold text-white">UI Element</span>
        </div>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove UIElement"
          onClick={() => removeComponent('uiElement')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Widget Kind</span>
          <select
            aria-label="UI Widget Kind"
            disabled={readOnly}
            value={el.kind}
            onChange={(e) =>
              commitEntity({
                ...entity,
                uiElement: { ...el, kind: e.target.value as UIElementKind },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
          >
            <option value="Panel">Panel</option>
            <option value="FlexContainer">FlexContainer</option>
            <option value="GridContainer">GridContainer</option>
            <option value="NinePatch">NinePatch</option>
            <option value="Text">Text</option>
            <option value="RichText">RichText</option>
            <option value="Image">Image</option>
            <option value="Button">Button</option>
            <option value="Slider">Slider</option>
            <option value="Checkbox">Checkbox</option>
            <option value="TextInput">TextInput</option>
            <option value="ProgressBar">ProgressBar</option>
            <option value="RadialProgress">RadialProgress</option>
            <option value="DialogueBox">DialogueBox</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Anchor</span>
          <select
            aria-label="UI Anchor Preset"
            disabled={readOnly}
            value={el.anchor}
            onChange={(e) =>
              commitEntity({
                ...entity,
                uiElement: { ...el, anchor: e.target.value as UIAnchorPreset },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
          >
            <option value="TopLeft">TopLeft</option>
            <option value="TopCenter">TopCenter</option>
            <option value="TopRight">TopRight</option>
            <option value="CenterLeft">CenterLeft</option>
            <option value="Center">Center</option>
            <option value="CenterRight">CenterRight</option>
            <option value="BottomLeft">BottomLeft</option>
            <option value="BottomCenter">BottomCenter</option>
            <option value="BottomRight">BottomRight</option>
            <option value="Stretch">Stretch</option>
          </select>
        </label>
      </div>

      <div className="space-y-1">
        <span className="block text-[10px] text-[#9aa3b5]">Anchor Grid</span>
        <div className="flex items-stretch gap-1.5">
          <div className="grid grid-cols-3 gap-1 flex-1 bg-[#09090b] p-1 rounded-sm border border-white/10">
            {(
              [
                'TopLeft',
                'TopCenter',
                'TopRight',
                'CenterLeft',
                'Center',
                'CenterRight',
                'BottomLeft',
                'BottomCenter',
                'BottomRight',
              ] as UIAnchorPreset[]
            ).map((preset) => {
              const active = el.anchor === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={readOnly}
                  aria-label={`Anchor ${preset}`}
                  title={preset}
                  onClick={() => commitEntity({ ...entity, uiElement: { ...el, anchor: preset } })}
                  className={`h-5 rounded-[2px] text-[9px] font-mono border transition-colors ${
                    active
                      ? 'bg-[#38BDF8] text-[#09090b] border-[#38BDF8] font-bold'
                      : 'bg-[#18181b] text-[#8b93a5] border-white/[0.06] hover:text-white'
                  }`}
                >
                  {preset.replace(/[a-z]/g, '')}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={readOnly}
            aria-label="Anchor Stretch"
            onClick={() => commitEntity({ ...entity, uiElement: { ...el, anchor: 'Stretch' } })}
            className={`px-2 rounded-sm text-[10px] font-mono border ${
              el.anchor === 'Stretch'
                ? 'bg-[#38BDF8] text-[#09090b] border-[#38BDF8] font-bold'
                : 'bg-[#09090b] text-[#9aa3b5] border-white/10 hover:text-white'
            }`}
          >
            Stretch
          </button>
        </div>
      </div>

      {el.kind === 'DialogueBox' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[10px] text-[#9aa3b5]">Speaker Name</span>
            <input
              type="text"
              disabled={readOnly}
              value={el.speakerName ?? ''}
              onChange={(e) =>
                commitEntity({ ...entity, uiElement: { ...el, speakerName: e.target.value } })
              }
              className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] text-[#9aa3b5]">Typewriter (ch/s)</span>
            <BufferedNumberInput
              step={4}
              min={5}
              max={120}
              decimals={0}
              disabled={readOnly}
              value={el.typewriterSpeed ?? 36}
              onCommit={(typewriterSpeed) =>
                commitEntity({ ...entity, uiElement: { ...el, typewriterSpeed } })
              }
            />
          </label>
        </div>
      )}

      <label className="block space-y-1">
        <span className="block text-[10px] text-[#9aa3b5]">Label / Text</span>
        <input
          type="text"
          aria-label="UI Label Text"
          disabled={readOnly}
          value={el.text}
          onChange={(e) => commitEntity({ ...entity, uiElement: { ...el, text: e.target.value } })}
          className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
        />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Offset X</span>
          <BufferedNumberInput
            ariaLabel="UI Offset X"
            step={4}
            decimals={0}
            disabled={readOnly}
            value={el.offset[0]}
            onCommit={(ox) =>
              commitEntity({ ...entity, uiElement: { ...el, offset: [ox, el.offset[1]] } })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Offset Y</span>
          <BufferedNumberInput
            ariaLabel="UI Offset Y"
            step={4}
            decimals={0}
            disabled={readOnly}
            value={el.offset[1]}
            onCommit={(oy) =>
              commitEntity({ ...entity, uiElement: { ...el, offset: [el.offset[0], oy] } })
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Width</span>
          <BufferedNumberInput
            ariaLabel="UI Width"
            step={8}
            min={16}
            decimals={0}
            disabled={readOnly}
            value={el.size[0]}
            onCommit={(w) =>
              commitEntity({ ...entity, uiElement: { ...el, size: [w, el.size[1]] } })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Height</span>
          <BufferedNumberInput
            ariaLabel="UI Height"
            step={4}
            min={12}
            decimals={0}
            disabled={readOnly}
            value={el.size[1]}
            onCommit={(h) =>
              commitEntity({ ...entity, uiElement: { ...el, size: [el.size[0], h] } })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Progress</span>
          <BufferedNumberInput
            ariaLabel="UI Progress"
            step={0.05}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={el.progress}
            onCommit={(progress) => commitEntity({ ...entity, uiElement: { ...el, progress } })}
          />
        </label>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Font Size</span>
          <BufferedNumberInput
            ariaLabel="UI Font Size"
            step={1}
            min={8}
            max={72}
            decimals={0}
            disabled={readOnly}
            value={el.fontSize}
            onCommit={(fontSize) => commitEntity({ ...entity, uiElement: { ...el, fontSize } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Radius</span>
          <BufferedNumberInput
            ariaLabel="UI Border Radius"
            step={2}
            min={0}
            max={48}
            decimals={0}
            disabled={readOnly}
            value={el.borderRadius ?? 6}
            onCommit={(borderRadius) =>
              commitEntity({ ...entity, uiElement: { ...el, borderRadius } })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Opacity</span>
          <BufferedNumberInput
            ariaLabel="UI Opacity"
            step={0.05}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={el.opacity ?? 1}
            onCommit={(opacity) => commitEntity({ ...entity, uiElement: { ...el, opacity } })}
          />
        </label>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Text Color</span>
          <input
            type="color"
            aria-label="UI Text Color"
            disabled={readOnly}
            value={rgbFloatToHex([el.color[0], el.color[1], el.color[2]])}
            onChange={(e) => {
              const [r, g, b] = hexToRgbFloat(e.target.value);
              commitEntity({
                ...entity,
                uiElement: { ...el, color: [r, g, b, el.color[3] ?? 1] },
              });
            }}
            className="w-full h-7 bg-[#09090b] border border-white/10 rounded-sm cursor-pointer"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">BG Color</span>
          <input
            type="color"
            aria-label="UI Background Color"
            disabled={readOnly}
            value={rgbFloatToHex([el.bgColor[0], el.bgColor[1], el.bgColor[2]])}
            onChange={(e) => {
              const [r, g, b] = hexToRgbFloat(e.target.value);
              commitEntity({
                ...entity,
                uiElement: { ...el, bgColor: [r, g, b, el.bgColor[3] ?? 0.85] },
              });
            }}
            className="w-full h-7 bg-[#09090b] border border-white/10 rounded-sm cursor-pointer"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Z-Index</span>
          <BufferedNumberInput
            ariaLabel="UI Z Index"
            step={1}
            min={-50}
            max={500}
            decimals={0}
            disabled={readOnly}
            value={el.zIndex ?? 0}
            onCommit={(zIndex) =>
              commitEntity({ ...entity, uiElement: { ...el, zIndex: Math.round(zIndex) } })
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Rotation °</span>
          <BufferedNumberInput
            ariaLabel="UI Rotation Degrees"
            step={5}
            min={-360}
            max={360}
            decimals={0}
            disabled={readOnly}
            value={el.rotationDeg ?? 0}
            onCommit={(rotationDeg) => commitEntity({ ...entity, uiElement: { ...el, rotationDeg } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Scale X</span>
          <BufferedNumberInput
            ariaLabel="UI Scale X"
            step={0.05}
            min={0.1}
            max={4}
            decimals={2}
            disabled={readOnly}
            value={el.scale?.[0] ?? 1}
            onCommit={(sx) =>
              commitEntity({
                ...entity,
                uiElement: { ...el, scale: [sx, el.scale?.[1] ?? 1] },
              })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Scale Y</span>
          <BufferedNumberInput
            ariaLabel="UI Scale Y"
            step={0.05}
            min={0.1}
            max={4}
            decimals={2}
            disabled={readOnly}
            value={el.scale?.[1] ?? 1}
            onCommit={(sy) =>
              commitEntity({
                ...entity,
                uiElement: { ...el, scale: [el.scale?.[0] ?? 1, sy] },
              })
            }
          />
        </label>
      </div>

      {(el.kind === 'FlexContainer' || el.kind === 'GridContainer') && (
        <div className="space-y-2 pt-1.5 border-t border-white/[0.06]">
          <span className="block text-[10px] font-semibold text-[#9aa3b5]">Layout Group</span>
          <div className="grid grid-cols-2 gap-2">
            {el.kind === 'FlexContainer' ? (
              <label className="space-y-1">
                <span className="block text-[10px] text-[#9aa3b5]">Direction</span>
                <select
                  aria-label="Layout Direction"
                  disabled={readOnly}
                  value={el.layoutDirection ?? 'Row'}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      uiElement: { ...el, layoutDirection: e.target.value as 'Row' | 'Column' },
                    })
                  }
                  className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
                >
                  <option value="Row">Row (Horizontal)</option>
                  <option value="Column">Column (Vertical)</option>
                </select>
              </label>
            ) : (
              <label className="space-y-1">
                <span className="block text-[10px] text-[#9aa3b5]">Grid Columns</span>
                <BufferedNumberInput
                  ariaLabel="Grid Columns"
                  step={1}
                  min={1}
                  max={12}
                  decimals={0}
                  disabled={readOnly}
                  value={el.gridColumns ?? 2}
                  onCommit={(cols) =>
                    commitEntity({
                      ...entity,
                      uiElement: { ...el, gridColumns: Math.max(1, Math.round(cols)) },
                    })
                  }
                />
              </label>
            )}
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">Alignment</span>
              <select
                aria-label="Layout Alignment"
                disabled={readOnly}
                value={el.layoutAlignment ?? 'Start'}
                onChange={(e) =>
                  commitEntity({
                    ...entity,
                    uiElement: { ...el, layoutAlignment: e.target.value as UILayoutAlignment },
                  })
                }
                className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
              >
                <option value="Start">Start</option>
                <option value="Center">Center</option>
                <option value="End">End</option>
                <option value="SpaceBetween">SpaceBetween</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-3 gap-1.5 items-end">
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">Spacing / Gap</span>
              <BufferedNumberInput
                ariaLabel="Layout Gap"
                step={2}
                min={0}
                max={120}
                decimals={0}
                disabled={readOnly}
                value={el.layoutGap ?? 6}
                onCommit={(layoutGap) =>
                  commitEntity({ ...entity, uiElement: { ...el, layoutGap } })
                }
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-[#9aa3b5]">Padding</span>
              <BufferedNumberInput
                ariaLabel="Layout Padding"
                step={2}
                min={0}
                max={120}
                decimals={0}
                disabled={readOnly}
                value={el.layoutPadding?.[0] ?? 8}
                onCommit={(p) =>
                  commitEntity({
                    ...entity,
                    uiElement: { ...el, layoutPadding: [p, p, p, p] },
                  })
                }
              />
            </label>
            <label className="flex items-center gap-1.5 h-7 px-2 bg-[#09090b] border border-white/10 rounded-sm cursor-pointer">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={Boolean(el.childForceExpand)}
                onChange={(e) =>
                  commitEntity({
                    ...entity,
                    uiElement: { ...el, childForceExpand: e.target.checked },
                  })
                }
                className="accent-sky-400"
              />
              <span className="text-[10px] text-[#cfd5e0]">Expand</span>
            </label>
          </div>
        </div>
      )}

      {el.kind === 'Slider' && (
        <div className="space-y-1.5 pt-1.5 border-t border-white/[0.06]">
          <span className="block text-[10px] font-semibold text-[#9aa3b5]">Slider Range</span>
          <div className="grid grid-cols-4 gap-1">
            <label className="space-y-1">
              <span className="block text-[9px] text-[#8b93a5]">Min</span>
              <BufferedNumberInput
                ariaLabel="Slider Min"
                step={1}
                decimals={2}
                disabled={readOnly}
                value={el.sliderMin ?? 0}
                onCommit={(sliderMin) => commitEntity({ ...entity, uiElement: { ...el, sliderMin } })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[9px] text-[#8b93a5]">Max</span>
              <BufferedNumberInput
                ariaLabel="Slider Max"
                step={1}
                decimals={2}
                disabled={readOnly}
                value={el.sliderMax ?? 1}
                onCommit={(sliderMax) => commitEntity({ ...entity, uiElement: { ...el, sliderMax } })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[9px] text-[#8b93a5]">Step</span>
              <BufferedNumberInput
                ariaLabel="Slider Step"
                step={0.05}
                min={0.001}
                decimals={2}
                disabled={readOnly}
                value={el.sliderStep ?? 0.05}
                onCommit={(sliderStep) => commitEntity({ ...entity, uiElement: { ...el, sliderStep } })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[9px] text-[#8b93a5]">Value</span>
              <BufferedNumberInput
                ariaLabel="Slider Value"
                step={el.sliderStep ?? 0.05}
                min={el.sliderMin ?? 0}
                max={el.sliderMax ?? 1}
                decimals={2}
                disabled={readOnly}
                value={el.sliderValue ?? el.progress}
                onCommit={(sliderValue) => {
                  const min = el.sliderMin ?? 0;
                  const max = Math.max(min + 1e-4, el.sliderMax ?? 1);
                  commitEntity({
                    ...entity,
                    uiElement: {
                      ...el,
                      sliderValue,
                      progress: Math.max(0, Math.min(1, (sliderValue - min) / (max - min))),
                    },
                  });
                }}
              />
            </label>
          </div>
        </div>
      )}

      {(el.kind === 'Image' || el.kind === 'NinePatch') && (
        <label className="block space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Image Asset Path</span>
          <input
            type="text"
            disabled={readOnly}
            placeholder="Assets/Textures/icon.png"
            value={el.imageAssetPath ?? ''}
            onChange={(e) =>
              commitEntity({
                ...entity,
                uiElement: { ...el, imageAssetPath: e.target.value },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs font-mono text-white"
          />
        </label>
      )}

      {el.kind === 'Button' && (
        <label className="block space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">OnClick C# Method</span>
          <input
            type="text"
            disabled={readOnly}
            placeholder="OnActionClicked"
            value={el.onClickScriptMethod ?? ''}
            onChange={(e) =>
              commitEntity({
                ...entity,
                uiElement: { ...el, interactive: true, onClickScriptMethod: e.target.value },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs font-mono text-white"
          />
        </label>
      )}

      {(el.kind === 'Slider' || el.kind === 'Checkbox' || el.kind === 'TextInput') && (
        <label className="block space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">OnValueChanged C# Method</span>
          <input
            type="text"
            disabled={readOnly}
            placeholder="OnVolumeChanged"
            value={el.onValueChangedScriptMethod ?? ''}
            onChange={(e) =>
              commitEntity({
                ...entity,
                uiElement: { ...el, interactive: true, onValueChangedScriptMethod: e.target.value },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs font-mono text-white"
          />
        </label>
      )}

      <div className="space-y-1.5 pt-1.5 border-t border-white/[0.06]">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold text-[#9aa3b5]">UI Animations</span>
          <div className="flex items-center gap-1">
            {(['FadeIn', 'SlideUpIn', 'PulseScale', 'BouncePop'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={readOnly}
                title={`Add ${preset} tween preset`}
                onClick={() => {
                  const nextClip = createUiAnimationPreset(
                    preset,
                    `clip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                  );
                  const existing = el.animations ?? [];
                  commitEntity({
                    ...entity,
                    uiElement: {
                      ...el,
                      animations: [...existing, nextClip],
                    },
                  });
                }}
                className="px-1.5 py-0.5 rounded-sm bg-[#18181b] hover:bg-[#27272a] border border-white/10 text-[9px] text-[#E6EBF5] flex items-center gap-0.5"
              >
                <Plus className="w-2.5 h-2.5 text-sky-400" aria-hidden="true" />
                {preset.replace('SlideUpIn', 'Slide').replace('PulseScale', 'Pulse').replace('BouncePop', 'Pop')}
              </button>
            ))}
          </div>
        </div>

        {(el.animations ?? []).map((clip, idx) => (
          <div
            key={clip.id}
            className="p-2 rounded-sm bg-[#09090b] border border-white/10 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-1.5">
              <input
                type="text"
                disabled={readOnly}
                value={clip.name}
                onChange={(e) => {
                  const next = [...(el.animations ?? [])];
                  next[idx] = { ...clip, name: e.target.value };
                  commitEntity({ ...entity, uiElement: { ...el, animations: next } });
                }}
                className="flex-1 min-w-0 bg-[#18181b] border border-white/10 rounded-sm px-1.5 py-0.5 text-[11px] font-mono text-white"
              />
              <button
                type="button"
                disabled={readOnly}
                title="Preview UI Animation"
                onClick={() =>
                  commitEntity({
                    ...entity,
                    uiElement: {
                      ...el,
                      activeAnimationName: clip.name,
                      activeAnimationElapsed: 0,
                      activeAnimationPlaying: true,
                    },
                  })
                }
                className="px-1.5 py-0.5 rounded-sm bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-[10px] text-sky-300 flex items-center gap-0.5"
              >
                <Play className="w-2.5 h-2.5" aria-hidden="true" />
                Test
              </button>
              <button
                type="button"
                disabled={readOnly}
                aria-label={`Delete animation ${clip.name}`}
                onClick={() => {
                  const next = (el.animations ?? []).filter((_, i) => i !== idx);
                  commitEntity({ ...entity, uiElement: { ...el, animations: next } });
                }}
                className="p-0.5 text-[#8b93a5] hover:text-red-400"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              <select
                aria-label="Animation Trigger"
                disabled={readOnly}
                value={clip.trigger}
                onChange={(e) => {
                  const next = [...(el.animations ?? [])];
                  next[idx] = { ...clip, trigger: e.target.value as UIAnimationTrigger };
                  commitEntity({ ...entity, uiElement: { ...el, animations: next } });
                }}
                className="bg-[#18181b] border border-white/10 rounded-sm px-1 py-0.5 text-[10px] text-white"
              >
                <option value="OnMount">OnMount</option>
                <option value="OnHover">OnHover</option>
                <option value="OnClick">OnClick</option>
                <option value="OnShow">OnShow</option>
                <option value="OnHide">OnHide</option>
                <option value="Manual">Manual</option>
              </select>
              <BufferedNumberInput
                ariaLabel="Animation Duration"
                step={0.05}
                min={0.05}
                max={10}
                decimals={2}
                disabled={readOnly}
                value={clip.durationSec}
                onCommit={(durationSec) => {
                  const next = [...(el.animations ?? [])];
                  const nextTracks = clip.tracks.map((tr) => ({
                    ...tr,
                    keyframes: tr.keyframes.map((kf, ki) =>
                      ki === tr.keyframes.length - 1 ? { ...kf, timeSec: durationSec } : kf,
                    ),
                  }));
                  next[idx] = { ...clip, durationSec, tracks: nextTracks };
                  commitEntity({ ...entity, uiElement: { ...el, animations: next } });
                }}
              />
              <select
                aria-label="Animation Easing"
                disabled={readOnly}
                value={clip.tracks[0]?.keyframes.at(-1)?.easing ?? 'EaseOut'}
                onChange={(e) => {
                  const easing = e.target.value as UIEasingKind;
                  const next = [...(el.animations ?? [])];
                  const nextTracks = clip.tracks.map((tr) => ({
                    ...tr,
                    keyframes: tr.keyframes.map((kf, ki) =>
                      ki === tr.keyframes.length - 1 ? { ...kf, easing } : kf,
                    ),
                  }));
                  next[idx] = { ...clip, tracks: nextTracks };
                  commitEntity({ ...entity, uiElement: { ...el, animations: next } });
                }}
                className="bg-[#18181b] border border-white/10 rounded-sm px-1 py-0.5 text-[10px] text-white"
              >
                <option value="EaseOut">EaseOut</option>
                <option value="EaseIn">EaseIn</option>
                <option value="EaseInOut">EaseInOut</option>
                <option value="Spring">Spring</option>
                <option value="Bounce">Bounce</option>
                <option value="Linear">Linear</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-[10px] text-[#9aa3b5]">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={clip.loop}
                onChange={(e) => {
                  const next = [...(el.animations ?? [])];
                  next[idx] = { ...clip, loop: e.target.checked };
                  commitEntity({ ...entity, uiElement: { ...el, animations: next } });
                }}
                className="accent-sky-400"
              />
              <span>Loop</span>
              <input
                type="checkbox"
                disabled={readOnly}
                checked={Boolean(clip.pingPong)}
                onChange={(e) => {
                  const next = [...(el.animations ?? [])];
                  next[idx] = { ...clip, pingPong: e.target.checked };
                  commitEntity({ ...entity, uiElement: { ...el, animations: next } });
                }}
                className="accent-sky-400 ml-2"
              />
              <span>PingPong</span>
            </label>
          </div>
        ))}
      </div>
    </section>
  );
};
