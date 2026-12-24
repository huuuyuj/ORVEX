import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bookmark,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Code2,
  Copy,
  GitBranch,
  KeyRound,
  Pause,
  Play,
  Plus,
  Repeat,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  buildMotionMatchingDatabase,
  computeBlendTree1DWeights,
  computeBlendTree2DWeights,
  evaluateAnimatorStateMachineStep,
  evaluateProceduralGait,
  generateHumanoidRagdoll,
  queryMotionMatching,
  retargetClip,
  sampleEntityKeyframes,
  solveFootIKForCharacter,
  solveFullBodyIK,
} from '../../engine/animation/animation';
import { quantizeSteppedTime } from '../../engine/animation/animationStudioWave1';
import { generateAnimationCSharpScript } from '../../engine/animation/animationCSharpGen';
import { evaluateNlaMixerTracks, parseBvhMotionClip } from '../../engine/systems/packs/engineSystems80';
import { createDefaultComponent, sanitizeEntityData } from '../../engine/scene/sceneOps';
import {
  AnimationCurveMode,
  AnimationEventMarker,
  AnimationLayerDef,
  AnimatorParameterDef,
  AnimatorStateNode,
  AnimatorTransition,
  BlendTree1DEntry,
  BlendTree2DEntry,
  BlendTreeMode,
  EntityData,
  EntityKeyframe,
  NlaClipTrackDef,
  SceneCameraCut,
  SequencerTrackItem,
  SequencerTrackType,
  Vec3,
} from '../../engine/core/types';
import { CanvasEdge, CanvasNode, NodeGraphCanvas } from '../graphs/NodeGraphCanvas';
import { AnimationGraphEditor } from './AnimationGraphEditor';
import { PoseLibraryPanel } from './PoseLibraryPanel';
import {
  PoseSnapshot,
  STANDARD_FPS_OPTIONS,
  SteppedPreviewInterval,
  formatSmpteTimecode,
  snapTimeToFrame,
} from '../../engine/animation/animationStudioWave1';

export type CameraSequencerCut = SceneCameraCut;

interface AnimationTimelineProps {
  entity: EntityData | null;
  allEntities: EntityData[];
  readOnly: boolean;
  scrubTime: number;
  onChangeScrubTime: (timeSec: number) => void;
  onUpdateEntity: (updated: EntityData) => void;
  onPreviewEntity?: (updated: EntityData) => void;
  autoKeyEnabled?: boolean;
  onToggleAutoKey?: () => void;
  timelineFps?: number;
  onChangeTimelineFps?: (fps: number) => void;
  loopIn?: number;
  loopOut?: number;
  onChangeLoopRange?: (inSec: number, outSec: number) => void;
  steppedInterval?: SteppedPreviewInterval;
  onChangeSteppedInterval?: (interval: SteppedPreviewInterval) => void;
  onCaptureEntityBones?: (entityId: string) => Record<string, Vec3> | undefined;
  cameraCuts?: CameraSequencerCut[];
  onChangeCameraCuts?: (cuts: CameraSequencerCut[]) => void;
  showOnionSkin?: boolean;
  onToggleOnionSkin?: () => void;
  onGenerateCSharpScript?: (payload: {
    filename: string;
    className: string;
    content: string;
    attachToEntityId: string;
  }) => void;
}

type TimelineViewMode = 'dopesheet' | 'graph' | 'poses' | 'statemachine' | 'blendtree' | 'rigging';

const DEFAULT_TIMELINE_DURATION = 5.0;

function rgbToHex(rgb: Vec3): string {
  const byte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${byte(rgb[0])}${byte(rgb[1])}${byte(rgb[2])}`;
}

function hexToRgb(hex: string): Vec3 {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [1, 1, 1];
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

export const AnimationTimeline: React.FC<AnimationTimelineProps> = ({
  entity,
  allEntities,
  readOnly,
  scrubTime,
  onChangeScrubTime,
  onUpdateEntity,
  onPreviewEntity,
  autoKeyEnabled = false,
  onToggleAutoKey,
  timelineFps = 30,
  onChangeTimelineFps,
  loopIn = 0,
  loopOut = DEFAULT_TIMELINE_DURATION,
  onChangeLoopRange,
  steppedInterval = 1,
  onChangeSteppedInterval,
  onCaptureEntityBones,
  cameraCuts = [],
  onChangeCameraCuts,
  showOnionSkin = true,
  onToggleOnionSkin,
  onGenerateCSharpScript,
}) => {
  const [viewMode, setViewMode] = useState<TimelineViewMode>('dopesheet');
  const [scrubPlaying, setScrubPlaying] = useState(false);
  const [loopClip, setLoopClip] = useState(true);
  const [draggingLoopHandle, setDraggingLoopHandle] = useState<'in' | 'out' | null>(null);
  const [csFeedback, setCsFeedback] = useState<string | null>(null);
  const [showChannels, setShowChannels] = useState(false);
  const [showCurveEditor, setShowCurveEditor] = useState(true);
  const [gaitPhase, setGaitPhase] = useState(0.5);
  const [retargetScale, setRetargetScale] = useState(1.25);
  const [ikReachTarget, setIkReachTarget] = useState<Vec3>([0.8, 1.4, 0.7]);
  const [draggingKeyTime, setDraggingKeyTime] = useState<number | null>(null);
  const [draftKeyframes, setDraftKeyframes] = useState<EntityKeyframe[] | null>(null);
  const draftKeyframesRef = useRef<EntityKeyframe[] | null>(null);
  draftKeyframesRef.current = draftKeyframes;
  const [selectedKeyTimes, setSelectedKeyTimes] = useState<number[]>([]);
  const [batchScaleTime, setBatchScaleTime] = useState(1.25);

  // Animator State Machine editing state
  const [selectedStateNodeId, setSelectedStateNodeId] = useState<string | null>(null);
  const [newStateName, setNewStateName] = useState('Attack');
  const [newParamName, setNewParamName] = useState('AttackTrigger');
  const [newParamType, setNewParamType] = useState<AnimatorParameterDef['type']>('trigger');
  const [newEventName, setNewEventName] = useState('Footstep');
  const [newEventSound, setNewEventSound] =
    useState<NonNullable<AnimationEventMarker['soundEffect']>>('footstep');
  const [newSeqType, setNewSeqType] = useState<SequencerTrackType>('CameraDolly');
  const [newSeqLabel, setNewSeqLabel] = useState('DollyShot');
  const [newLayerName, setNewLayerName] = useState('UpperBody');
  const [newLayerMask, setNewLayerMask] = useState('Spine,Chest,LeftArm,RightArm');
  const [draggingBlend2D, setDraggingBlend2D] = useState(false);
  const blendPadRef = useRef<HTMLDivElement | null>(null);
  const bvhInputRef = useRef<HTMLInputElement | null>(null);

  const laneTrackRef = useRef<HTMLDivElement | null>(null);
  const trackBarRef = useRef<HTMLDivElement | null>(null);
  const rulerTrackRef = useRef<HTMLDivElement | null>(null);
  const [scrubbingRuler, setScrubbingRuler] = useState(false);
  const [statePosDraft, setStatePosDraft] = useState<Record<string, { x: number; y: number }> | null>(null);
  const statePosDraftRef = useRef<Record<string, { x: number; y: number }> | null>(null);
  statePosDraftRef.current = statePosDraft;
  const scrubTimeRef = useRef(scrubTime);
  scrubTimeRef.current = scrubTime;

  const speedRef = useRef(entity?.animator?.speed ?? 1);
  speedRef.current = entity?.animator?.speed ?? 1;

  const onChangeScrubTimeRef = useRef(onChangeScrubTime);
  onChangeScrubTimeRef.current = onChangeScrubTime;

  const timelineDuration = useMemo(() => {
    let maxT = DEFAULT_TIMELINE_DURATION;
    const animObj = entity?.animator;
    if (animObj) {
      for (const k of animObj.keyframes ?? []) if (k.time > maxT) maxT = k.time;
      for (const ev of animObj.events ?? []) if (ev.time > maxT) maxT = ev.time;
      for (const tr of animObj.sequencerTracks ?? []) if (tr.timeSec > maxT) maxT = tr.timeSec;
      for (const st of animObj.nlaTracks ?? []) {
        const end = st.startTime + st.duration;
        if (end > maxT) maxT = end;
      }
    }
    return Math.min(60, maxT > DEFAULT_TIMELINE_DURATION ? Math.ceil(maxT) : DEFAULT_TIMELINE_DURATION);
  }, [entity?.animator]);

  const timelineDurationRef = useRef(timelineDuration);
  timelineDurationRef.current = timelineDuration;

  const safeLoopIn = Math.max(0, Math.min(timelineDuration - 0.1, loopIn));
  const safeLoopOut = Math.max(safeLoopIn + 0.1, Math.min(timelineDuration, loopOut));
  const loopInRef = useRef(safeLoopIn);
  const loopOutRef = useRef(safeLoopOut);
  loopInRef.current = safeLoopIn;
  loopOutRef.current = safeLoopOut;

  const steppedIntervalRef = useRef(steppedInterval);
  steppedIntervalRef.current = steppedInterval;
  const timelineFpsRef = useRef(timelineFps);
  timelineFpsRef.current = timelineFps;
  const statesRef = useRef<AnimatorStateNode[]>([]);

  useEffect(() => {
    setScrubPlaying(false);
  }, [entity?.id]);

  useEffect(() => {
    if (!scrubPlaying || readOnly) return;
    let last = performance.now();
    let raf = 0;
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const inT = loopInRef.current;
      const outT = loopOutRef.current;
      const span = Math.max(0.05, outT - inT);
      const rawNext = scrubTimeRef.current + dt * speedRef.current;
      if (!loopClip && rawNext >= outT) {
        scrubTimeRef.current = outT;
        onChangeScrubTimeRef.current(outT);
        setScrubPlaying(false);
        return;
      }
      const next = rawNext < inT || rawNext >= outT ? inT + (((rawNext - inT) % span) + span) % span : rawNext;
      scrubTimeRef.current = next;
      const displayTime =
        steppedIntervalRef.current > 1
          ? quantizeSteppedTime(next, timelineFpsRef.current, steppedIntervalRef.current)
          : next;
      onChangeScrubTimeRef.current(displayTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [scrubPlaying, loopClip, readOnly]);

  useEffect(() => {
    if (!draggingLoopHandle || readOnly || !onChangeLoopRange) return;
    const onMove = (ev: PointerEvent) => {
      const rect = (trackBarRef.current ?? rulerTrackRef.current)?.getBoundingClientRect();
      if (!rect || rect.width <= 1) return;
      const dur = timelineDurationRef.current;
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const t = snapTimeToFrame(ratio * dur, timelineFps, dur);
      if (draggingLoopHandle === 'in') {
        onChangeLoopRange(Math.min(t, loopOutRef.current - 0.1), loopOutRef.current);
      } else {
        onChangeLoopRange(loopInRef.current, Math.max(t, loopInRef.current + 0.1));
      }
    };
    const onUp = () => setDraggingLoopHandle(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingLoopHandle, readOnly, onChangeLoopRange, timelineFps]);

  // Pointer-capture smooth scrubbing along Sequencer Time Ruler
  useEffect(() => {
    if (!scrubbingRuler || readOnly) return;
    const onMove = (ev: PointerEvent) => {
      const rect = rulerTrackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 1) return;
      const dur = timelineDurationRef.current;
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const t = ev.shiftKey
        ? Number((ratio * dur).toFixed(3))
        : snapTimeToFrame(ratio * dur, timelineFps, dur);
      onChangeScrubTimeRef.current(t);
    };
    const onUp = () => setScrubbingRuler(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [scrubbingRuler, readOnly, timelineFps]);

  // Smooth draft-preview drag support for diamond keyframes (commit once on pointerup)
  useEffect(() => {
    if (draggingKeyTime === null || !entity?.animator || readOnly) return;
    let activeOriginalTime = draggingKeyTime;
    const entitySnap = entity;

    const onMove = (ev: PointerEvent) => {
      const rect = (trackBarRef.current ?? rulerTrackRef.current)?.getBoundingClientRect();
      if (!rect || rect.width <= 1) return;
      const dur = timelineDurationRef.current;
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const snapped = ev.shiftKey
        ? Number((ratio * dur).toFixed(3))
        : snapTimeToFrame(ratio * dur, timelineFps, dur);
      const existing = draftKeyframesRef.current ?? entitySnap.animator!.keyframes ?? [];
      if (existing.some((k) => Math.abs(k.time - activeOriginalTime) >= 0.01 && Math.abs(k.time - snapped) < 0.03)) {
        return;
      }
      const updated = existing
        .map((k) => (Math.abs(k.time - activeOriginalTime) < 0.01 ? { ...k, time: snapped } : k))
        .sort((a, b) => a.time - b.time);
      activeOriginalTime = snapped;
      draftKeyframesRef.current = updated;
      setDraftKeyframes(updated);
      onChangeScrubTimeRef.current(snapped);
      const patched = sanitizeEntityData({
        ...entitySnap,
        animator: { ...entitySnap.animator!, keyframes: updated },
      });
      if (onPreviewEntity) onPreviewEntity(patched);
    };
    const onUp = () => {
      const finalKeys = draftKeyframesRef.current;
      draftKeyframesRef.current = null;
      setDraftKeyframes(null);
      setDraggingKeyTime(null);
      if (finalKeys) {
        onUpdateEntity(
          sanitizeEntityData({
            ...entitySnap,
            animator: { ...entitySnap.animator!, keyframes: finalKeys },
          }),
        );
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingKeyTime, entity, readOnly, timelineFps, onPreviewEntity, onUpdateEntity]);

  const keyframes = draftKeyframes ?? entity?.animator?.keyframes ?? [];
  const curveMode: AnimationCurveMode = entity?.animator?.curveMode ?? 'Smooth';

  const curveSvg = useMemo(() => {
    const W = 480;
    const H = 72;
    if (keyframes.length < 2) {
      return { W, H, posYPath: '', posYArea: '', rotYPath: '' };
    }
    const sorted = [...keyframes].sort((a, b) => a.time - b.time);
    const sampleCount = 96;
    const sampled = Array.from({ length: sampleCount + 1 }, (_, i) => {
      const t = (timelineDuration * i) / sampleCount;
      const s = sampleEntityKeyframes(sorted, t, curveMode, false);
      return {
        t,
        y: s?.position[1] ?? sorted[0].position[1],
        ry: s?.rotation[1] ?? sorted[0].rotation[1],
      };
    });
    const ys = sampled.map((s) => s.y);
    const minY = Math.min(...ys, 0);
    const maxY = Math.max(...ys, 2);
    const spanY = Math.max(0.5, maxY - minY);

    let posYPath = '';
    let rotYPath = '';
    for (let i = 0; i <= sampleCount; i++) {
      const pt = sampled[i];
      const x = (pt.t / timelineDuration) * W;
      const py = H - ((pt.y - minY) / spanY) * (H - 14) - 7;
      const ryNorm = ((((pt.ry + 180) % 360) + 360) % 360) / 360;
      const ry = H - ryNorm * (H - 14) - 7;
      posYPath += i === 0 ? `M ${x.toFixed(1)} ${py.toFixed(1)}` : ` L ${x.toFixed(1)} ${py.toFixed(1)}`;
      rotYPath += i === 0 ? `M ${x.toFixed(1)} ${ry.toFixed(1)}` : ` L ${x.toFixed(1)} ${ry.toFixed(1)}`;
    }
    const posYArea = `${posYPath} L ${W} ${H} L 0 ${H} Z`;
    return { W, H, posYPath, posYArea, rotYPath };
  }, [keyframes, curveMode, timelineDuration]);

  const fbikPreview = useMemo(() => {
    const rootPos = entity?.transform.position ?? [0, 0, 0];
    const leftTarget: Vec3 = [ikReachTarget[0] - 0.14, ikReachTarget[1], ikReachTarget[2]];
    const rightTarget: Vec3 = [ikReachTarget[0] + 0.14, ikReachTarget[1], ikReachTarget[2]];
    return solveFullBodyIK(rootPos, leftTarget, rightTarget, 0.92);
  }, [entity?.transform.position, ikReachTarget]);

  const gaitPreview = useMemo(() => evaluateProceduralGait(gaitPhase * 2, 1.0), [gaitPhase]);

  if (!entity) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-[#7c8598]">
        Select an entity to author animation keyframes, State Machine transitions, Full-Body IK, and Camera Sequencer cuts.
      </div>
    );
  }

  const anim = entity.animator;
  if (!anim) {
    return (
      <div className="h-full flex items-center justify-between px-4 py-3 bg-[#18181b] rounded-sm border border-white/[0.08]">
        <div className="text-xs text-[#9aa3b5]">
          Entity <span className="text-white font-medium">{entity.name}</span> does not have an Animator component yet.
        </div>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => {
            const patch = createDefaultComponent('animator');
            onUpdateEntity(sanitizeEntityData({ ...entity, ...patch }));
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-xs font-semibold text-white whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Add Animator</span>
        </button>
      </div>
    );
  }

  const blendTreeMode: BlendTreeMode = anim.blendTreeMode ?? 'Blend1D';
  const hasLight = Boolean(entity.pointLight || entity.spotLight || entity.directionalLight);
  const hasMesh = Boolean(entity.meshRenderer);
  const cameraEntities = allEntities.filter((e) => e.camera?.enabled);

  const states: AnimatorStateNode[] = anim.states ?? [
    { id: 'st_idle', name: 'Idle', clipName: 'Idle_Breathing', speed: 1, loop: true, x: 240, y: 40, isDefault: true },
    { id: 'st_walk', name: 'Walk', clipName: 'Walk_Cycle', speed: 1.1, loop: true, x: 460, y: 40 },
    { id: 'st_run', name: 'Run', clipName: 'Run_Sprint', speed: 1.35, loop: true, x: 680, y: 40 },
    { id: 'st_jump', name: 'Jump', clipName: 'Jump_Apex', speed: 1.0, loop: false, x: 460, y: 180 },
  ];
  statesRef.current = states;
  const transitions: AnimatorTransition[] = anim.transitions ?? [];
  const paramDefs: AnimatorParameterDef[] = anim.parameterDefs ?? [
    { name: 'Speed', type: 'float', defaultValue: 0 },
    { name: 'IsGrounded', type: 'bool', defaultValue: true },
  ];
  const paramsMap: Record<string, number | boolean> = anim.parameters ?? { Speed: 0, IsGrounded: true };
  const events: AnimationEventMarker[] = anim.events ?? [];
  const sequencerTracks: SequencerTrackItem[] = anim.sequencerTracks ?? [];
  const layers: AnimationLayerDef[] = anim.layers ?? [];
  const morphNames: string[] = anim.morphTargetNames ?? [];
  const morphWeights: Record<string, number> = anim.morphTargetWeights ?? {};

  const currentLightIntensity =
    entity.pointLight?.intensity ??
    entity.spotLight?.intensity ??
    entity.directionalLight?.intensity ??
    1.5;
  const currentMaterialRgb: Vec3 = entity.meshRenderer
    ? [
        entity.meshRenderer.albedoColor[0],
        entity.meshRenderer.albedoColor[1],
        entity.meshRenderer.albedoColor[2],
      ]
    : [1, 1, 1];
  const currentEmissiveStrength = entity.meshRenderer?.emissiveStrength ?? 0;

  const activeKeyframe = keyframes.find((k) => Math.abs(k.time - scrubTime) <= 0.04) ?? null;

  const commitAnim = (patch: Partial<NonNullable<EntityData['animator']>>) => {
    onUpdateEntity(
      sanitizeEntityData({
        ...entity,
        animator: { ...anim, ...patch },
      }),
    );
  };

  const upsertKeyframeAtPlayhead = (extra?: Partial<EntityKeyframe>) => {
    const roundedTime = snapTimeToFrame(scrubTime, timelineFps, timelineDuration);
    const existing = keyframes.find((k) => Math.abs(k.time - roundedTime) <= 0.02);
    const entry: EntityKeyframe = {
      time: roundedTime,
      position: [...entity.transform.position] as Vec3,
      rotation: [...entity.transform.rotation] as Vec3,
      scale: [...entity.transform.scale] as Vec3,
      curveMode,
      ...(existing?.lightIntensity !== undefined ? { lightIntensity: existing.lightIntensity } : {}),
      ...(existing?.materialColor !== undefined ? { materialColor: existing.materialColor } : {}),
      ...(existing?.emissiveStrength !== undefined
        ? { emissiveStrength: existing.emissiveStrength }
        : {}),
      ...extra,
    };
    if (hasLight && entry.lightIntensity === undefined && extra === undefined) {
      entry.lightIntensity = currentLightIntensity;
    }
    if (hasMesh && entry.materialColor === undefined && extra === undefined) {
      entry.materialColor = currentMaterialRgb;
    }
    if (hasMesh && entry.emissiveStrength === undefined && extra === undefined) {
      entry.emissiveStrength = currentEmissiveStrength;
    }
    const filtered = keyframes.filter((k) => Math.abs(k.time - roundedTime) > 0.02);
    const next = [...filtered, entry].sort((a, b) => a.time - b.time);
    commitAnim({ keyframes: next });
  };

  const handleBatchScaleSelectedKeys = () => {
    const targetTimes = selectedKeyTimes.length > 0 ? selectedKeyTimes : keyframes.map((k) => k.time);
    const next = keyframes
      .map((k) =>
        targetTimes.some((t) => Math.abs(t - k.time) < 0.02)
          ? {
              ...k,
              time: Math.max(0, Math.min(60, Number((k.time * batchScaleTime).toFixed(3)))),
            }
          : k,
      )
      .sort((a, b) => a.time - b.time);
    setSelectedKeyTimes([]);
    commitAnim({ keyframes: next });
    setCsFeedback(`Scaled key timings x${batchScaleTime.toFixed(2)}`);
    setTimeout(() => setCsFeedback(null), 1800);
  };

  const handleAddEventAtPlayhead = () => {
    const marker: AnimationEventMarker = {
      id: `ev_${Date.now().toString(36)}`,
      time: Number(scrubTime.toFixed(2)),
      eventName: newEventName.trim() || 'AnimEvent',
      soundEffect: newEventSound,
    };
    commitAnim({ events: [...events, marker].sort((a, b) => a.time - b.time) });
  };

  const handleRemoveAtTime = (targetTime: number) => {
    const next = keyframes.filter((k) => Math.abs(k.time - targetTime) > 0.02);
    commitAnim({ keyframes: next });
  };

  const handleRemoveNearest = () => {
    if (keyframes.length === 0) return;
    let nearestIdx = -1;
    let nearestDist = 0.15;
    for (let i = 0; i < keyframes.length; i++) {
      const dist = Math.abs(keyframes[i].time - scrubTime);
      if (dist <= nearestDist) {
        nearestDist = dist;
        nearestIdx = i;
      }
    }
    if (nearestIdx < 0) return;
    const next = keyframes.filter((_, i) => i !== nearestIdx);
    commitAnim({ keyframes: next });
  };

  const handleRetargetMotion = () => {
    if (keyframes.length === 0) return;
    const retargetedClip = retargetClip(
      {
        name: entity.name,
        duration: timelineDuration,
        loop: loopClip,
        keyframes: keyframes.map((k) => ({
          time: k.time,
          position: k.position,
          rotation: k.rotation,
          scale: k.scale,
          lightIntensity: k.lightIntensity,
          materialColor: k.materialColor,
          emissiveStrength: k.emissiveStrength,
        })),
      },
      1.0,
      retargetScale,
    );
    const nextKeys: EntityKeyframe[] = retargetedClip.keyframes.map((k, idx) => ({
      time: k.time,
      position: k.position,
      rotation: k.rotation,
      scale: k.scale,
      curveMode: keyframes[idx]?.curveMode ?? curveMode,
      ...(k.lightIntensity !== undefined ? { lightIntensity: k.lightIntensity } : {}),
      ...(k.materialColor !== undefined ? { materialColor: k.materialColor } : {}),
      ...(k.emissiveStrength !== undefined ? { emissiveStrength: k.emissiveStrength } : {}),
    }));
    commitAnim({ keyframes: nextKeys });
    setCsFeedback(`Retargeted ${nextKeys.length} keys (${retargetScale.toFixed(2)}x)`);
    setTimeout(() => setCsFeedback(null), 2000);
  };

  const handleImportBvhFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readOnly) return;
    const text = await file.text();
    const parsed = parseBvhMotionClip(text, 1.75, Math.max(timelineDuration, 10));
    if (parsed.keyframes.length === 0) {
      setCsFeedback('Invalid .bvh (no motion frames)');
      setTimeout(() => setCsFeedback(null), 2200);
      return;
    }
    const baseClip = file.name.replace(/\.[^.]+$/, '');
    const existingClips = anim.clipNames ?? ['Idle', 'Walk', 'Run'];
    const mergedClips = existingClips.includes(baseClip) ? existingClips : [...existingClips, baseClip];
    commitAnim({
      keyframes: parsed.keyframes,
      clipNames: mergedClips,
      activeSkeletalClip: baseClip,
      retargetSourceSkeletonScale: parsed.sourceHeight / 1.75,
    });
    setCsFeedback(`Imported ${parsed.keyframes.length} BVH keys (${parsed.joints.length} joints)`);
    setTimeout(() => setCsFeedback(null), 2600);
  };

  const handleGenerateAndAttachCSharp = () => {
    const generated = generateAnimationCSharpScript(entity.name, keyframes, {
      loop: loopClip,
      defaultSpeed: anim.speed || 1,
      clipName: `${entity.name}_${anim.currentState || 'Track'}`,
    });
    if (onGenerateCSharpScript) {
      onGenerateCSharpScript({
        filename: generated.filename,
        className: generated.className,
        content: generated.source,
        attachToEntityId: entity.id,
      });
      setCsFeedback(`Compiled & attached ${generated.filename}`);
    } else {
      navigator.clipboard?.writeText(generated.source).catch(() => {});
      setCsFeedback(`Generated ${generated.filename}`);
    }
    setTimeout(() => setCsFeedback(null), 2600);
  };

  const handleCopyCSharp = () => {
    const generated = generateAnimationCSharpScript(entity.name, keyframes, {
      loop: loopClip,
      defaultSpeed: anim.speed || 1,
      clipName: `${entity.name}_${anim.currentState || 'Track'}`,
    });
    navigator.clipboard?.writeText(generated.source).then(
      () => setCsFeedback(`Copied ${generated.filename}`),
      () => setCsFeedback(`Prepared ${generated.filename}`),
    );
    setTimeout(() => setCsFeedback(null), 2200);
  };

  // Animator State Machine Graph Nodes & Edges
  const smCanvasNodes: CanvasNode[] = [
    {
      id: '__entry__',
      title: 'Entry',
      x: 24,
      y: 40,
      lockedDelete: true,
      accent: '#10B981',
      inputs: [],
      outputs: [{ id: 'out', label: 'Start' }],
    },
    {
      id: '__any__',
      title: 'AnyState',
      x: 24,
      y: 165,
      lockedDelete: true,
      accent: '#38BDF8',
      inputs: [],
      outputs: [{ id: 'out', label: 'Any' }],
    },
    ...states.map((st, idx) => ({
      id: st.id ?? `st_${st.name}`,
      title: `${st.name}${anim.currentState === st.name ? ' (ACTIVE)' : ''}`,
      x: statePosDraft?.[st.id ?? `st_${st.name}`]?.x ?? st.x ?? 240 + (idx % 3) * 210,
      y: statePosDraft?.[st.id ?? `st_${st.name}`]?.y ?? st.y ?? 40 + Math.floor(idx / 3) * 140,
      lockedDelete: st.isDefault,
      accent: anim.currentState === st.name ? '#f59e0b' : '#3b82f6',
      inputs: [{ id: 'in', label: st.clipName }],
      outputs: [{ id: 'out', label: `${st.speed.toFixed(1)}x` }],
    })),
  ];

  const smNodeIdForState = (stateName: string) => {
    if (stateName === 'AnyState' || stateName === '*') return '__any__';
    const found = states.find((s) => s.name === stateName);
    return found ? found.id ?? `st_${found.name}` : `st_${stateName}`;
  };

  const defaultState = states.find((s) => s.isDefault) ?? states[0];
  const smCanvasEdges: CanvasEdge[] = [
    ...(defaultState
      ? [
          {
            id: '__edge_entry__',
            fromNodeId: '__entry__',
            fromPort: 'out',
            toNodeId: smNodeIdForState(defaultState.name),
            toPort: 'in',
            color: '#10B981',
          },
        ]
      : []),
    ...transitions.map((tr, i) => ({
      id: tr.id ?? `tr_${i}`,
      fromNodeId: smNodeIdForState(tr.fromState),
      fromPort: 'out',
      toNodeId: smNodeIdForState(tr.toState),
      toPort: 'in',
      color: tr.fromState === anim.currentState ? '#f59e0b' : '#3b82f6',
    })),
  ];

  const handleTestParamChange = (paramName: string, nextVal: number | boolean) => {
    const draftAnim = structuredClone(anim);
    if (!draftAnim.parameters) draftAnim.parameters = {};
    draftAnim.parameters[paramName] = nextVal;
    const stepRes = evaluateAnimatorStateMachineStep(draftAnim, 0.016);
    commitAnim({
      parameters: draftAnim.parameters,
      currentState: draftAnim.currentState,
      previousState: draftAnim.previousState,
      crossFadeDuration: draftAnim.crossFadeDuration,
      crossFadeElapsed: draftAnim.crossFadeElapsed,
      activeSkeletalClip: draftAnim.activeSkeletalClip,
      speed: draftAnim.speed,
    });
    if (stepRes.transitioned) {
      setCsFeedback(`Transition: ${stepRes.fromState} → ${stepRes.toState}`);
      setTimeout(() => setCsFeedback(null), 2000);
    }
  };

  const trackLanes = [
    { label: 'Transform', color: '#3b82f6', keys: keyframes },
    ...(hasLight || keyframes.some((k) => typeof k.lightIntensity === 'number')
      ? [{ label: 'Light Int.', color: '#FBBF24', keys: keyframes.filter((k) => typeof k.lightIntensity === 'number') }]
      : []),
    ...(hasMesh || keyframes.some((k) => Array.isArray(k.materialColor))
      ? [
          { label: 'Albedo', color: '#38BDF8', keys: keyframes.filter((k) => Array.isArray(k.materialColor)) },
          { label: 'Emissive', color: '#A78BFA', keys: keyframes.filter((k) => typeof k.emissiveStrength === 'number') },
        ]
      : []),
  ];

  return (
    <div data-testid="animation-timeline" className="h-full flex flex-col gap-2 text-xs overflow-y-auto">
      {/* Top Timeline Mode & Transport Controls */}
      <div className="rounded-[3px] bg-[#1e1e22] border border-white/[0.08] overflow-hidden">
        {/* Top Row: Underline Sub-View Tabs + State Indicator */}
        <div className="flex items-center justify-between gap-2 px-2.5 h-8 bg-[#26262b] border-b border-white/[0.07] overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-0.5 h-full">
            <button
              type="button"
              data-testid="anim-tab-dopesheet"
              onClick={() => setViewMode('dopesheet')}
              className={`h-full px-2.5 text-[10.5px] font-medium whitespace-nowrap border-b-2 transition-colors ${
                viewMode === 'dopesheet'
                  ? 'border-[var(--orvex-accent,#0e76d8)] text-[#ececf0]'
                  : 'border-transparent text-[#8a8a93] hover:text-[#d4d4d8]'
              }`}
            >
              Dope Sheet
            </button>
            <button
              type="button"
              data-testid="anim-tab-graph"
              onClick={() => setViewMode('graph')}
              className={`flex items-center gap-1 h-full px-2.5 text-[10.5px] font-medium whitespace-nowrap border-b-2 transition-colors ${
                viewMode === 'graph'
                  ? 'border-[var(--orvex-accent,#0e76d8)] text-[#ececf0]'
                  : 'border-transparent text-[#8a8a93] hover:text-[#d4d4d8]'
              }`}
            >
              <Activity className="w-3 h-3" aria-hidden="true" />
              <span>Graph Editor</span>
            </button>
            <button
              type="button"
              data-testid="anim-tab-poses"
              onClick={() => setViewMode('poses')}
              className={`flex items-center gap-1 h-full px-2.5 text-[10.5px] font-medium whitespace-nowrap border-b-2 transition-colors ${
                viewMode === 'poses'
                  ? 'border-[var(--orvex-accent,#0e76d8)] text-[#ececf0]'
                  : 'border-transparent text-[#8a8a93] hover:text-[#d4d4d8]'
              }`}
            >
              <Bookmark className="w-3 h-3" aria-hidden="true" />
              <span>Poses</span>
            </button>
            <button
              type="button"
              data-testid="anim-tab-statemachine"
              onClick={() => setViewMode('statemachine')}
              className={`flex items-center gap-1 h-full px-2.5 text-[10.5px] font-medium whitespace-nowrap border-b-2 transition-colors ${
                viewMode === 'statemachine'
                  ? 'border-[var(--orvex-accent,#0e76d8)] text-[#ececf0]'
                  : 'border-transparent text-[#8a8a93] hover:text-[#d4d4d8]'
              }`}
            >
              <GitBranch className="w-3 h-3" aria-hidden="true" />
              <span>State Machine ({states.length})</span>
            </button>
            <button
              type="button"
              data-testid="anim-tab-blendtree"
              onClick={() => setViewMode('blendtree')}
              className={`flex items-center gap-1 h-full px-2.5 text-[10.5px] font-medium whitespace-nowrap border-b-2 transition-colors ${
                viewMode === 'blendtree'
                  ? 'border-[var(--orvex-accent,#0e76d8)] text-[#ececf0]'
                  : 'border-transparent text-[#8a8a93] hover:text-[#d4d4d8]'
              }`}
            >
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              <span>Blend &amp; Motion</span>
            </button>
            <button
              type="button"
              data-testid="anim-tab-rigging"
              onClick={() => setViewMode('rigging')}
              className={`flex items-center gap-1 h-full px-2.5 text-[10.5px] font-medium whitespace-nowrap border-b-2 transition-colors ${
                viewMode === 'rigging'
                  ? 'border-[var(--orvex-accent,#0e76d8)] text-[#ececf0]'
                  : 'border-transparent text-[#8a8a93] hover:text-[#d4d4d8]'
              }`}
            >
              <Camera className="w-3 h-3" aria-hidden="true" />
              <span>IK, Retarget &amp; Cam</span>
            </button>
          </div>
          <div className="flex items-center gap-2 shrink-0 text-[10px] font-mono">
            <span className="text-[#8a8a93]">State:</span>
            <span className="text-[#38bdf8]">{anim.currentState}</span>
          </div>
        </div>

        {/* Transport & Options Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-[#1e1e22]">
          <div className="flex flex-wrap items-center gap-1">
            {/* Transport Group */}
            <div className="flex items-center bg-[#141417] border border-white/[0.08] rounded-[3px] overflow-hidden">
              <button
                type="button"
                disabled={readOnly}
                aria-label="Step back 1 frame"
                title={`Step -1 frame (${timelineFps} FPS)`}
                onClick={() =>
                  onChangeScrubTime(
                    snapTimeToFrame(Math.max(0, scrubTime - 1 / timelineFps), timelineFps, timelineDuration),
                  )
                }
                className="p-1.5 hover:bg-[#28282e] text-[#a1a1aa] hover:text-white disabled:opacity-40 transition-colors"
              >
                <ChevronLeft className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setScrubPlaying((p) => !p)}
                className={`flex items-center gap-1 px-2.5 py-1 text-[10.5px] font-semibold border-x border-white/[0.08] disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors ${
                  scrubPlaying
                    ? 'bg-[var(--orvex-play,#22a559)]/20 text-emerald-300'
                    : 'hover:bg-[#28282e] text-[#ececf0]'
                }`}
              >
                {scrubPlaying ? <Pause className="w-3 h-3" aria-hidden="true" /> : <Play className="w-3 h-3" aria-hidden="true" />}
                <span>{scrubPlaying ? 'Pause' : 'Preview'}</span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                aria-label="Step forward 1 frame"
                title={`Step +1 frame (${timelineFps} FPS)`}
                onClick={() =>
                  onChangeScrubTime(
                    snapTimeToFrame(
                      Math.min(timelineDuration, scrubTime + 1 / timelineFps),
                      timelineFps,
                      timelineDuration,
                    ),
                  )
                }
                className="p-1.5 hover:bg-[#28282e] text-[#a1a1aa] hover:text-white disabled:opacity-40 transition-colors"
              >
                <ChevronRight className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>

            {onToggleAutoKey && (
              <button
                type="button"
                disabled={readOnly}
                data-testid="toggle-auto-key-btn"
                aria-pressed={autoKeyEnabled}
                onClick={onToggleAutoKey}
                title="Auto-Key: record keyframe automatically on transform commit"
                className={`flex items-center gap-1 px-2 py-1 rounded-[3px] border text-[10.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  autoKeyEnabled
                    ? 'bg-red-600/20 border-red-500/60 text-red-300'
                    : 'bg-[#28282e] border-white/[0.08] text-[#a1a1aa] hover:text-white'
                }`}
              >
                <Circle
                  className="w-2.5 h-2.5"
                  fill={autoKeyEnabled ? '#ef4444' : 'none'}
                  aria-hidden="true"
                />
                <span>Auto-Key</span>
              </button>
            )}
            <button
              type="button"
              disabled={readOnly}
              aria-pressed={loopClip}
              onClick={() => setLoopClip((l) => !l)}
              title="Toggle timeline loop inside In/Out work area"
              className={`flex items-center gap-1 px-1.5 py-1 rounded-[3px] border text-[10.5px] whitespace-nowrap shrink-0 transition-colors ${
                loopClip
                  ? 'bg-[#28282e] border-[#f59e0b]/40 text-[#fbbf24]'
                  : 'bg-[#28282e] border-white/[0.08] text-[#8a8a93] hover:text-[#ececf0]'
              }`}
            >
              <Repeat className="w-3 h-3" aria-hidden="true" />
              <span>Loop</span>
            </button>
            <span
              data-testid="smpte-timecode"
              title={`SMPTE Timecode (${timelineFps} FPS) · ${scrubTime.toFixed(2)}s / ${timelineDuration.toFixed(1)}s`}
              className="font-mono tabular-nums text-[11px] font-semibold text-[#f59e0b] bg-[#141417] border border-white/[0.08] rounded-[3px] px-2 py-0.5 whitespace-nowrap shrink-0"
            >
              {formatSmpteTimecode(scrubTime, timelineFps)}
            </span>
            <select
              aria-label="Timeline FPS"
              disabled={readOnly || !onChangeTimelineFps}
              value={timelineFps}
              onChange={(e) => {
                const nextFps = Number(e.target.value);
                onChangeTimelineFps?.(nextFps);
                commitAnim({ fps: nextFps });
              }}
              className="bg-[#141417] border border-white/[0.08] rounded-[3px] px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-[#d4d4d8]"
            >
              {STANDARD_FPS_OPTIONS.map((f) => (
                <option key={f} value={f}>
                  {f} fps
                </option>
              ))}
            </select>
            <select
              aria-label="Stepped Blocking Preview"
              disabled={readOnly || !onChangeSteppedInterval}
              value={steppedInterval}
              onChange={(e) => {
                const nextStep = Number(e.target.value) as SteppedPreviewInterval;
                onChangeSteppedInterval?.(nextStep);
                commitAnim({ steppedInterval: nextStep });
              }}
              title="Non-destructive blocking preview (1s smooth, 2s every 2 frames, 3s every 3 frames)"
              className="bg-[#141417] border border-white/[0.08] rounded-[3px] px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-[#d4d4d8]"
            >
              <option value={1}>1s</option>
              <option value={2}>2s</option>
              <option value={3}>3s</option>
            </select>
            <button
              type="button"
              disabled={readOnly}
              data-testid="add-keyframe-btn"
              onClick={() => upsertKeyframeAtPlayhead()}
              className="flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 disabled:opacity-40 text-[10.5px] font-semibold text-white whitespace-nowrap shrink-0 transition"
            >
              <KeyRound className="w-3 h-3" aria-hidden="true" />
              <span>+ Keyframe</span>
            </button>
            <button
              type="button"
              disabled={readOnly || keyframes.length === 0}
              onClick={handleRemoveNearest}
              className="p-1.5 rounded-[3px] bg-[#28282e] hover:bg-red-950/60 border border-white/[0.08] text-[#8a8a93] hover:text-red-300 disabled:opacity-35 transition-colors"
              title="Remove keyframe near playhead"
              aria-label="Remove keyframe near playhead"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
            </button>
            {(hasLight || hasMesh) && viewMode === 'dopesheet' && (
              <button
                type="button"
                onClick={() => setShowChannels((v) => !v)}
                aria-pressed={showChannels}
                className={`flex items-center gap-1 px-2 py-1 rounded-[3px] border text-[10.5px] whitespace-nowrap shrink-0 transition-colors ${
                  showChannels ? 'bg-[#323239] border-[#38BDF8]/40 text-[#38BDF8]' : 'bg-[#28282e] border-white/[0.08] text-[#a1a1aa] hover:text-white'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                <span>Channels</span>
              </button>
            )}
            {viewMode === 'dopesheet' && (
              <>
                <button
                  type="button"
                  onClick={() => setShowCurveEditor((v) => !v)}
                  className={`px-2 py-1 rounded-[3px] border text-[10.5px] whitespace-nowrap shrink-0 transition-colors ${
                    showCurveEditor ? 'bg-[#323239] border-[#0e76d8]/50 text-[#ececf0]' : 'bg-[#28282e] border-white/[0.08] text-[#a1a1aa] hover:text-white'
                  }`}
                >
                  Curves
                </button>
                {onToggleOnionSkin && (
                  <button
                    type="button"
                    data-testid="toggle-onion-skin-btn"
                    aria-pressed={showOnionSkin}
                    onClick={onToggleOnionSkin}
                    className={`px-2 py-1 rounded-[3px] border text-[10.5px] whitespace-nowrap shrink-0 transition-colors ${
                      showOnionSkin ? 'bg-[#323239] border-[#f59e0b]/45 text-[#fbbf24]' : 'bg-[#28282e] border-white/[0.08] text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    Onion Skin
                  </button>
                )}
                <input
                  ref={bvhInputRef}
                  type="file"
                  accept=".bvh,.txt"
                  onChange={handleImportBvhFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={readOnly}
                  data-testid="import-bvh-btn"
                  onClick={() => bvhInputRef.current?.click()}
                  className="px-2 py-1 rounded-[3px] bg-[#28282e] hover:bg-[#323239] border border-white/[0.08] disabled:opacity-40 text-[10.5px] text-[#38bdf8] whitespace-nowrap shrink-0 transition-colors"
                >
                  Import .bvh
                </button>
              </>
            )}
            <button
              type="button"
              disabled={readOnly}
              data-testid="generate-attach-csharp-btn"
              onClick={handleGenerateAndAttachCSharp}
              className="flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[#132620] hover:bg-[#19332a] border border-emerald-500/35 disabled:opacity-40 text-[10.5px] font-mono text-emerald-300 whitespace-nowrap shrink-0 transition-colors"
            >
              <Code2 className="w-3 h-3" aria-hidden="true" />
              <span>Attach C# Track</span>
            </button>
            <button
              type="button"
              disabled={keyframes.length === 0}
              data-testid="copy-csharp-track-btn"
              onClick={handleCopyCSharp}
              className="flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[#28282e] hover:bg-[#323239] border border-white/[0.08] disabled:opacity-40 text-[10.5px] text-[#d4d4d8] whitespace-nowrap shrink-0 transition-colors"
            >
              <Copy className="w-3 h-3" aria-hidden="true" />
              <span>Copy C#</span>
            </button>
            {csFeedback && (
              <span
                data-testid="timeline-csharp-feedback"
                className="flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono text-emerald-300"
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>{csFeedback}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="flex items-center gap-1 text-[10.5px] text-[#8a8a93]">
              <span>Curve</span>
              <select
                disabled={readOnly}
                aria-label="Timeline Curve Mode"
                value={curveMode}
                onChange={(e) => commitAnim({ curveMode: e.target.value as AnimationCurveMode })}
                className="bg-[#141417] border border-white/[0.08] rounded-[3px] px-1.5 py-0.5 text-[10.5px] text-[#ececf0]"
              >
                <option value="Linear">Linear</option>
                <option value="Smooth">Smooth</option>
                <option value="Bezier">Bezier</option>
                <option value="Step">Step</option>
              </select>
            </label>
            <label className="flex items-center gap-1 text-[10.5px] text-[#8a8a93]">
              <span>Blend</span>
              <select
                disabled={readOnly}
                aria-label="Blend Tree Mode"
                value={blendTreeMode}
                onChange={(e) => commitAnim({ blendTreeMode: e.target.value as BlendTreeMode })}
                className="bg-[#141417] border border-white/[0.08] rounded-[3px] px-1.5 py-0.5 text-[10.5px] text-[#ececf0]"
              >
                <option value="Single">Single</option>
                <option value="Blend1D">1D Blend</option>
                <option value="Blend2D">2D Blend</option>
              </select>
            </label>
            <label className="flex items-center gap-1 text-[10.5px] text-[#8a8a93] whitespace-nowrap">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={Boolean(anim.showSkeleton)}
                onChange={(e) => commitAnim({ showSkeleton: e.target.checked })}
                className="accent-[#0e76d8]"
              />
              <span>Skeleton</span>
            </label>
          </div>
        </div>
      </div>

      {/* VIEW: INTERACTIVE F-CURVE GRAPH EDITOR (#01) */}
      {viewMode === 'graph' && (
        <AnimationGraphEditor
          keyframes={keyframes}
          duration={timelineDuration}
          fps={timelineFps}
          scrubTime={scrubTime}
          loopIn={safeLoopIn}
          loopOut={safeLoopOut}
          curveMode={curveMode}
          readOnly={readOnly}
          onChangeScrubTime={onChangeScrubTime}
          onPreviewKeyframes={(next) => {
            const patched = sanitizeEntityData({ ...entity, animator: { ...anim, keyframes: next } });
            if (onPreviewEntity) onPreviewEntity(patched);
            else onUpdateEntity(patched);
          }}
          onCommitKeyframes={(next) => commitAnim({ keyframes: next })}
          onInsertKeyframe={() => upsertKeyframeAtPlayhead()}
        />
      )}

      {/* VIEW: POSE LIBRARY & MIRROR POSE (#23, #24) */}
      {viewMode === 'poses' && (
        <PoseLibraryPanel
          entity={entity}
          readOnly={readOnly}
          onCaptureCurrentPose={(): PoseSnapshot => ({
            position: [...entity.transform.position] as Vec3,
            rotation: [...entity.transform.rotation] as Vec3,
            scale: [...entity.transform.scale] as Vec3,
            boneRotations: onCaptureEntityBones?.(entity.id) ?? anim.bonePoseOverrides,
          })}
          onApplyPose={(pose, commit) => {
            const patched = sanitizeEntityData({
              ...entity,
              transform: {
                position: [...pose.position] as Vec3,
                rotation: [...pose.rotation] as Vec3,
                scale: [...pose.scale] as Vec3,
              },
              animator: {
                ...anim,
                ...(pose.boneRotations ? { bonePoseOverrides: pose.boneRotations } : {}),
              },
            });
            if (commit || !onPreviewEntity) onUpdateEntity(patched);
            else onPreviewEntity(patched);
          }}
        />
      )}

      {/* VIEW 1: DOPE SHEET + ANIMATION EVENTS + BEZIER CURVES */}
      {viewMode === 'dopesheet' && (
        <>
          {showChannels && (hasLight || hasMesh) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 px-2.5 py-2 rounded-sm bg-[#18181b] border border-white/[0.08]">
              {hasLight && (
                <label className="flex items-center justify-between gap-2 text-[11px] text-[#cfd5e0]">
                  <span className="text-[#9aa3b5] whitespace-nowrap">Key Light Intensity</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step={0.25}
                    disabled={readOnly}
                    value={activeKeyframe?.lightIntensity ?? currentLightIntensity}
                    onChange={(e) =>
                      upsertKeyframeAtPlayhead({
                        lightIntensity: Math.max(0, parseFloat(e.target.value) || 0),
                      })
                    }
                    className="w-20 bg-[#09090b] border border-white/[0.08] rounded-sm px-2 py-0.5 font-mono tabular-nums text-white"
                  />
                </label>
              )}
              {hasMesh && (
                <>
                  <label className="flex items-center justify-between gap-2 text-[11px] text-[#cfd5e0]">
                    <span className="text-[#9aa3b5] whitespace-nowrap">Key Albedo Color</span>
                    <input
                      type="color"
                      disabled={readOnly}
                      value={rgbToHex(activeKeyframe?.materialColor ?? currentMaterialRgb)}
                      onChange={(e) =>
                        upsertKeyframeAtPlayhead({
                          materialColor: hexToRgb(e.target.value),
                        })
                      }
                      className="w-10 h-6 bg-transparent border border-white/10 rounded-sm cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-[11px] text-[#cfd5e0]">
                    <span className="text-[#9aa3b5] whitespace-nowrap">Key Emissive</span>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.1}
                      disabled={readOnly}
                      value={activeKeyframe?.emissiveStrength ?? currentEmissiveStrength}
                      onChange={(e) =>
                        upsertKeyframeAtPlayhead({
                          emissiveStrength: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      className="w-20 bg-[#09090b] border border-white/[0.08] rounded-sm px-2 py-0.5 font-mono tabular-nums text-white"
                    />
                  </label>
                </>
              )}
            </div>
          )}

          <div className="relative px-3 py-2 rounded-[3px] bg-[#141417] border border-white/[0.08] space-y-1.5">
            {/* UE5 / Unity Sequencer Time Ruler + Draggable Playhead Needle */}
            <div className="flex items-center gap-2">
              <span className="w-16 text-[9.5px] font-mono tabular-nums text-[#8a8a93] shrink-0">
                F{Math.round(scrubTime * timelineFps)}
              </span>
              <div
                ref={rulerTrackRef}
                onPointerDown={(e) => {
                  if (readOnly) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                  const t = e.shiftKey
                    ? Number((ratio * timelineDuration).toFixed(3))
                    : snapTimeToFrame(ratio * timelineDuration, timelineFps, timelineDuration);
                  onChangeScrubTime(t);
                  setScrubbingRuler(true);
                }}
                className="relative flex-1 h-7 bg-[#1b1b1f] border border-white/[0.08] rounded-[2px] cursor-ew-resize select-none overflow-hidden"
              >
                {/* Ruler Ticks */}
                {(() => {
                  const majorStep = timelineDuration > 24 ? 5 : timelineDuration > 10 ? 2 : 1;
                  const subDiv = majorStep === 1 ? 2 : 1;
                  const totalTicks = Math.floor((timelineDuration * subDiv) / majorStep) + 1;
                  return Array.from({ length: totalTicks }).map((_, idx) => {
                    const sec = (idx * majorStep) / subDiv;
                    const pct = (sec / timelineDuration) * 100;
                    const isMajor = idx % subDiv === 0;
                    return (
                      <div
                        key={idx}
                        style={{ left: `${pct}%` }}
                        className="absolute top-0 bottom-0 pointer-events-none"
                      >
                        {isMajor && sec < timelineDuration && (
                          <span className="absolute top-0.5 left-1 text-[9px] font-mono tabular-nums text-[#a1a1aa] whitespace-nowrap leading-none">
                            {sec.toFixed(0)}s
                          </span>
                        )}
                        <div
                          className={
                            isMajor
                              ? 'absolute bottom-0 w-px h-2.5 bg-white/30'
                              : 'absolute bottom-0 w-px h-1.5 bg-white/15'
                          }
                        />
                      </div>
                    );
                  });
                })()}
                {/* Playhead Cap */}
                <div
                  style={{ left: `${(scrubTime / timelineDuration) * 100}%` }}
                  className="absolute top-0 bottom-0 -translate-x-1/2 flex flex-col items-center pointer-events-none z-20"
                >
                  <div className="w-2.5 h-3 bg-[#f59e0b] rounded-b-[2px] shadow-sm" />
                  <div className="w-[1.5px] flex-1 bg-[#f59e0b]" />
                </div>
                {/* Accessible keyboard range input layered cleanly */}
                <input
                  type="range"
                  min={0}
                  max={timelineDuration}
                  step={Number((1 / Math.max(12, timelineFps)).toFixed(4))}
                  disabled={readOnly}
                  aria-label="Timeline Scrubber"
                  value={scrubTime}
                  onChange={(e) => onChangeScrubTime(parseFloat(e.target.value))}
                  className="sr-only"
                />
              </div>
            </div>

            {/* In/Out Work Area Loop Bar (#06) */}
            {onChangeLoopRange && (
              <div className="flex items-center gap-2">
                <span className="w-16 text-[9px] font-mono tabular-nums text-[#38bdf8] shrink-0 truncate">
                  {safeLoopIn.toFixed(1)}–{safeLoopOut.toFixed(1)}s
                </span>
                <div className="relative flex-1 h-2.5 bg-[#1b1b1f] rounded-[2px] border border-white/[0.06]">
                  <div
                    style={{
                      left: `${(safeLoopIn / timelineDuration) * 100}%`,
                      width: `${((safeLoopOut - safeLoopIn) / timelineDuration) * 100}%`,
                    }}
                    className="absolute inset-y-0 bg-[#0e76d8]/30 border-x border-[#0e76d8]"
                  />
                  <button
                    type="button"
                    aria-label="Work area start (In)"
                    title={`Loop In: ${safeLoopIn.toFixed(2)}s (drag)`}
                    disabled={readOnly}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDraggingLoopHandle('in');
                    }}
                    style={{ left: `${(safeLoopIn / timelineDuration) * 100}%` }}
                    className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-3.5 rounded-[1px] bg-[#0e76d8] hover:brightness-125 cursor-ew-resize"
                  />
                  <button
                    type="button"
                    aria-label="Work area end (Out)"
                    title={`Loop Out: ${safeLoopOut.toFixed(2)}s (drag)`}
                    disabled={readOnly}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDraggingLoopHandle('out');
                    }}
                    style={{ left: `${(safeLoopOut / timelineDuration) * 100}%` }}
                    className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-3.5 rounded-[1px] bg-[#0e76d8] hover:brightness-125 cursor-ew-resize"
                  />
                </div>
              </div>
            )}

            <div ref={laneTrackRef} className="relative space-y-1">
              {/* Vertical Playhead Needle spanning all Dope Sheet lanes */}
              <div
                className="absolute top-0 bottom-0 left-[72px] right-0 pointer-events-none z-10 overflow-hidden"
              >
                <div
                  style={{ left: `${(scrubTime / timelineDuration) * 100}%` }}
                  className="absolute top-0 bottom-0 w-[1.5px] -translate-x-1/2 bg-[#f59e0b]/85"
                />
              </div>

              {trackLanes.map((lane, laneIdx) => (
                <div key={lane.label} className="flex items-center gap-2">
                  <span className="w-16 text-[10px] font-mono text-[#8a8a93] shrink-0 truncate">
                    {lane.label}
                  </span>
                  <div
                    ref={laneIdx === 0 ? trackBarRef : undefined}
                    className="relative flex-1 h-4 bg-[#222227] rounded-[2px] border border-white/[0.06]"
                  >
                    {lane.keys.map((kf) => {
                      const pct = Math.max(0, Math.min(100, (kf.time / timelineDuration) * 100));
                      const isSel = selectedKeyTimes.some((t) => Math.abs(t - kf.time) < 0.02);
                      return (
                        <button
                          key={`${lane.label}-${kf.time}`}
                          type="button"
                          aria-label={`Jump to ${lane.label} keyframe ${kf.time.toFixed(2)}s`}
                          title={`${lane.label} @ ${kf.time.toFixed(2)}s (Shift+Click multi-select, Drag horizontally to retime)`}
                          onPointerDown={(e) => {
                            if (readOnly || lane.label !== 'Transform') return;
                            if (e.shiftKey) return;
                            e.preventDefault();
                            setDraggingKeyTime(kf.time);
                          }}
                          onClick={(e) => {
                            if (e.shiftKey) {
                              setSelectedKeyTimes((prev) =>
                                prev.some((t) => Math.abs(t - kf.time) < 0.02)
                                  ? prev.filter((t) => Math.abs(t - kf.time) >= 0.02)
                                  : [...prev, kf.time],
                              );
                            } else {
                              onChangeScrubTime(kf.time);
                            }
                          }}
                          style={{
                            left: `${pct}%`,
                            backgroundColor: isSel ? '#f59e0b' : lane.color,
                          }}
                          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45 border border-white/85 hover:scale-125 transition-transform duration-100 cursor-ew-resize z-20"
                        />
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Animation Event Marker Lane */}
              <div className="flex items-center gap-2">
                <span className="w-16 text-[10px] font-mono text-emerald-400 shrink-0 truncate">
                  Events ({events.length})
                </span>
                <div className="relative flex-1 h-4 bg-[#141c19] rounded-[2px] border border-emerald-500/20">
                  {events.map((ev) => {
                    const pct = Math.max(0, Math.min(100, (ev.time / timelineDuration) * 100));
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => onChangeScrubTime(ev.time)}
                        title={`Event "${ev.eventName}" (${ev.soundEffect ?? 'none'}) @ ${ev.time.toFixed(2)}s`}
                        style={{ left: `${pct}%` }}
                        className="absolute top-0.5 -translate-x-1/2 w-2 h-3 bg-emerald-400 border border-white/80 rounded-t-[2px] z-20"
                      />
                    );
                  })}
                </div>
              </div>

              {/* Cinematic Sequencer Multi-Track Lane */}
              <div className="flex items-center gap-2">
                <span className="w-16 text-[10px] font-mono text-amber-300 shrink-0 truncate">
                  Sequencer ({sequencerTracks.length})
                </span>
                <div className="relative flex-1 h-4 bg-[#1b1710] rounded-[2px] border border-amber-500/20">
                  {sequencerTracks.map((tr) => {
                    const pct = Math.max(0, Math.min(100, (tr.timeSec / timelineDuration) * 100));
                    const color =
                      tr.type === 'CameraDolly'
                        ? '#F59E0B'
                        : tr.type === 'Audio'
                        ? '#38BDF8'
                        : tr.type === 'Particle'
                        ? '#F472B6'
                        : '#34D399';
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => onChangeScrubTime(tr.timeSec)}
                        title={`${tr.type}: "${tr.label}" @ ${tr.timeSec.toFixed(2)}s`}
                        style={{ left: `${pct}%`, backgroundColor: color }}
                        className="absolute top-0.5 -translate-x-1/2 w-2.5 h-3 border border-white/80 rounded-[2px] z-20"
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            {showCurveEditor && keyframes.length >= 2 && (
              <div className="pt-1.5 border-t border-white/[0.06] space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono text-[#8a8a93]">
                  <span>Motion Curves ({curveMode} · Live Spline)</span>
                  <div className="flex items-center gap-3">
                    <span className="text-[#0e76d8]">Pos.Y</span>
                    <span className="text-[#38bdf8]">Rot.Y</span>
                  </div>
                </div>
                <svg
                  viewBox={`0 0 ${curveSvg.W} ${curveSvg.H}`}
                  preserveAspectRatio="none"
                  className="w-full h-[76px] bg-[#18181c] rounded-[2px] border border-white/[0.06]"
                >
                  <line x1={0} y1={curveSvg.H * 0.25} x2={curveSvg.W} y2={curveSvg.H * 0.25} stroke="rgba(255,255,255,0.04)" strokeWidth={1} />
                  <line x1={0} y1={curveSvg.H * 0.5} x2={curveSvg.W} y2={curveSvg.H * 0.5} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
                  <line x1={0} y1={curveSvg.H * 0.75} x2={curveSvg.W} y2={curveSvg.H * 0.75} stroke="rgba(255,255,255,0.04)" strokeWidth={1} />
                  {curveSvg.posYArea && (
                    <path d={curveSvg.posYArea} fill="#0e76d8" fillOpacity={0.12} stroke="none" />
                  )}
                  {curveSvg.posYPath && (
                    <path d={curveSvg.posYPath} fill="none" stroke="#0e76d8" strokeWidth={1.8} strokeLinecap="round" />
                  )}
                  {curveSvg.rotYPath && (
                    <path d={curveSvg.rotYPath} fill="none" stroke="#38bdf8" strokeWidth={1.3} strokeDasharray="3 2" />
                  )}
                  <line
                    x1={(scrubTime / timelineDuration) * curveSvg.W}
                    y1={0}
                    x2={(scrubTime / timelineDuration) * curveSvg.W}
                    y2={curveSvg.H}
                    stroke="#f59e0b"
                    strokeWidth={1.2}
                  />
                </svg>
              </div>
            )}

            {/* Batch Timing Scale + Add Event Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="text"
                  value={newEventName}
                  onChange={(e) => setNewEventName(e.target.value)}
                  placeholder="Event Name"
                  className="w-24 bg-[#18181b] border border-white/10 rounded-sm px-1.5 py-0.5 text-[10px] font-mono text-white"
                />
                <select
                  aria-label="Event SFX"
                  value={newEventSound}
                  onChange={(e) =>
                    setNewEventSound(e.target.value as NonNullable<AnimationEventMarker['soundEffect']>)
                  }
                  className="bg-[#18181b] border border-white/10 rounded-sm px-1.5 py-0.5 text-[10px] text-white"
                >
                  <option value="footstep">SFX: Footstep</option>
                  <option value="impact">SFX: Impact</option>
                  <option value="whoosh">SFX: Whoosh</option>
                  <option value="click">SFX: Click</option>
                  <option value="none">No SFX</option>
                </select>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={handleAddEventAtPlayhead}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-emerald-600/80 hover:bg-emerald-500 text-white text-[10px] font-semibold"
                >
                  <Volume2 className="w-2.5 h-2.5" aria-hidden="true" />
                  <span>+ Event @ {scrubTime.toFixed(1)}s</span>
                </button>
              </div>

              {keyframes.length > 0 && (
                <div className="flex items-center gap-1.5 text-[10px]">
                  <span className="text-[#8b93a5]">Scale Time:</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0.2}
                    max={4}
                    value={batchScaleTime}
                    onChange={(e) => setBatchScaleTime(parseFloat(e.target.value) || 1)}
                    className="w-14 bg-[#18181b] border border-white/10 rounded-sm px-1.5 py-0.5 font-mono text-white"
                  />
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={handleBatchScaleSelectedKeys}
                    className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 text-[#cbd3e1]"
                  >
                    Apply {selectedKeyTimes.length > 0 ? `(${selectedKeyTimes.length})` : 'All'}
                  </button>
                </div>
              )}

              {/* Sequencer Track Add Strip */}
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <select
                  aria-label="Sequencer Track Type"
                  value={newSeqType}
                  onChange={(e) => setNewSeqType(e.target.value as SequencerTrackType)}
                  className="bg-[#18181b] border border-white/10 rounded-sm px-1.5 py-0.5 text-white"
                >
                  <option value="CameraDolly">Camera Dolly</option>
                  <option value="Audio">Audio Track</option>
                  <option value="Particle">Particle Burst</option>
                  <option value="Event">Event Signal</option>
                </select>
                <input
                  type="text"
                  value={newSeqLabel}
                  onChange={(e) => setNewSeqLabel(e.target.value)}
                  placeholder="Track Label"
                  className="w-24 bg-[#18181b] border border-white/10 rounded-sm px-1.5 py-0.5 font-mono text-white"
                />
                <button
                  type="button"
                  disabled={readOnly}
                  data-testid="add-sequencer-track-btn"
                  onClick={() => {
                    const item: SequencerTrackItem = {
                      id: `seq_${Date.now().toString(36)}`,
                      type: newSeqType,
                      timeSec: Number(scrubTime.toFixed(2)),
                      label: newSeqLabel.trim() || newSeqType,
                      curveMode,
                      ...(newSeqType === 'CameraDolly'
                        ? {
                            position: [...entity.transform.position] as Vec3,
                            lookAt: [0, 0.5, 0] as Vec3,
                            fov: 55,
                          }
                        : {}),
                    };
                    commitAnim({
                      sequencerTracks: [...sequencerTracks, item].sort((a, b) => a.timeSec - b.timeSec),
                    });
                  }}
                  className="px-2 py-0.5 rounded-sm bg-amber-600/80 hover:bg-amber-500 text-white font-semibold"
                >
                  + Seq @ {scrubTime.toFixed(1)}s
                </button>
              </div>
            </div>

            {keyframes.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="text-[10px] text-[#7c8598]">Keys:</span>
                {keyframes.map((kf) => (
                  <span
                    key={`chip-${kf.time}`}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-[#27272a] border border-white/[0.08] font-mono tabular-nums text-[10px] text-[#d7dce5]"
                  >
                    <button
                      type="button"
                      onClick={() => onChangeScrubTime(kf.time)}
                      className="hover:text-[#f59e0b]"
                    >
                      {kf.time.toFixed(2)}s
                    </button>
                    {!readOnly && (
                      <button
                        type="button"
                        aria-label={`Delete keyframe ${kf.time.toFixed(2)}s`}
                        onClick={() => handleRemoveAtTime(kf.time)}
                        className="text-[#6c7589] hover:text-red-400"
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* VIEW 2: VISUAL ANIMATOR STATE MACHINE GRAPH */}
      {viewMode === 'statemachine' && (
        <div className="flex-1 min-h-[210px] grid grid-cols-1 lg:grid-cols-12 gap-2">
          <div className="lg:col-span-8 flex flex-col rounded-sm border border-white/[0.08] bg-[#09090b] overflow-hidden min-h-[195px]">
            <div className="px-2.5 py-1 border-b border-white/[0.08] bg-[#18181b] flex items-center justify-between gap-2 text-[10px]">
              <span className="font-semibold text-white">
                State Machine Graph · Active: <span className="text-[#f59e0b]">{anim.currentState}</span>
                {anim.previousState ? ` (Crossfade from ${anim.previousState})` : ''}
              </span>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={newStateName}
                  onChange={(e) => setNewStateName(e.target.value)}
                  placeholder="New State"
                  className="w-24 bg-[#09090b] border border-white/10 rounded-sm px-1.5 py-0.5 font-mono text-white"
                />
                {selectedStateNodeId &&
                  states.some((s) => (s.id ?? `st_${s.name}`) === selectedStateNodeId) && (
                    <button
                      type="button"
                      disabled={readOnly}
                      data-testid="sm-set-active-state-btn"
                      onClick={() => {
                        const found = states.find((s) => (s.id ?? `st_${s.name}`) === selectedStateNodeId);
                        if (!found) return;
                        commitAnim({
                          previousState: anim.currentState,
                          currentState: found.name,
                          activeSkeletalClip: found.clipName,
                          speed: found.speed,
                        });
                      }}
                      className="px-2 py-0.5 rounded-sm bg-amber-600/80 hover:bg-amber-500 text-white font-semibold"
                    >
                      Set Active
                    </button>
                  )}
                <button
                  type="button"
                  disabled={readOnly || !newStateName.trim()}
                  onClick={() => {
                    const name = newStateName.trim();
                    if (states.some((s) => s.name === name)) return;
                    const created: AnimatorStateNode = {
                      id: `st_${Date.now().toString(36)}`,
                      name,
                      clipName: `${name}_Clip`,
                      speed: 1.0,
                      loop: true,
                      x: 240 + (states.length % 3) * 200,
                      y: 45 + Math.floor(states.length / 3) * 130,
                    };
                    commitAnim({ states: [...states, created] });
                  }}
                  className="px-2 py-0.5 rounded-sm bg-[#3b82f6] text-white font-semibold"
                >
                  + State
                </button>
              </div>
            </div>

            <NodeGraphCanvas
              nodes={smCanvasNodes}
              edges={smCanvasEdges}
              selectedNodeId={selectedStateNodeId}
              zoom={0.92}
              onSelectNode={(id) => setSelectedStateNodeId(id)}
              onDragStart={() => {
                setStatePosDraft({});
              }}
              onMoveNode={(id, x, y) => {
                setStatePosDraft((prev) => ({ ...(prev ?? {}), [id]: { x, y } }));
              }}
              onDragEnd={() => {
                const draft = statePosDraftRef.current;
                setStatePosDraft(null);
                if (!draft || Object.keys(draft).length === 0) return;
                commitAnim({
                  states: statesRef.current.map((s) => {
                    const sid = s.id ?? `st_${s.name}`;
                    const pos = draft[sid];
                    return pos ? { ...s, x: pos.x, y: pos.y } : s;
                  }),
                });
              }}
              onDeleteNode={(id) => {
                const target = states.find((s) => (s.id ?? `st_${s.name}`) === id);
                if (!target || target.isDefault) return;
                commitAnim({
                  states: states.filter((s) => s.name !== target.name),
                  transitions: transitions.filter(
                    (t) => t.fromState !== target.name && t.toState !== target.name,
                  ),
                });
              }}
              onConnectPorts={(fromNodeId, _fp, toNodeId) => {
                const fromName =
                  fromNodeId === '__any__'
                    ? 'AnyState'
                    : fromNodeId === '__entry__'
                    ? null
                    : states.find((s) => (s.id ?? `st_${s.name}`) === fromNodeId)?.name ?? null;
                const toName = states.find((s) => (s.id ?? `st_${s.name}`) === toNodeId)?.name ?? null;
                if (!fromName || !toName || fromName === toName) return;
                const defaultParam = paramDefs[0]?.name ?? 'Speed';
                const tr: AnimatorTransition = {
                  id: `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                  fromState: fromName,
                  toState: toName,
                  conditionParam: defaultParam,
                  operator: paramDefs[0]?.type === 'trigger' ? 'trigger' : '>',
                  threshold: 0.1,
                  duration: 0.2,
                  hasExitTime: false,
                  exitTime: 0.85,
                };
                commitAnim({ transitions: [...transitions, tr] });
              }}
              onDisconnectEdge={(edgeId) => {
                if (edgeId === '__edge_entry__') return;
                commitAnim({
                  transitions: transitions.filter((t, idx) => (t.id ?? `tr_${idx}`) !== edgeId),
                });
              }}
            />
          </div>

          {/* Live Parameters & Transitions Inspector */}
          <div className="lg:col-span-4 p-2.5 rounded-sm bg-[#18181b] border border-white/[0.08] space-y-2 overflow-y-auto">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white">Live Parameters</span>
              <span className="text-[9px] font-mono text-[#8b93a5]">Crossfade {(anim.crossFadeDuration ?? 0.2).toFixed(2)}s</span>
            </div>

            <div className="space-y-1">
              {paramDefs.map((p) => {
                const val = paramsMap[p.name] ?? p.defaultValue;
                return (
                  <div
                    key={p.name}
                    className="flex items-center justify-between gap-2 bg-[#09090b] px-2 py-1 rounded-sm border border-white/[0.06] text-[10px]"
                  >
                    <span className="font-mono text-[#CFD5E0] truncate">
                      {p.name} <span className="text-[#6B7280]">({p.type})</span>
                    </span>
                    {p.type === 'trigger' ? (
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => handleTestParamChange(p.name, true)}
                        className="px-2 py-0.5 rounded-sm bg-[#3b82f6] text-white font-semibold"
                      >
                        Fire
                      </button>
                    ) : p.type === 'bool' ? (
                      <input
                        type="checkbox"
                        checked={Boolean(val)}
                        onChange={(e) => handleTestParamChange(p.name, e.target.checked)}
                      />
                    ) : (
                      <input
                        type="number"
                        step={p.type === 'int' ? 1 : 0.2}
                        value={typeof val === 'number' ? val : 0}
                        onChange={(e) => handleTestParamChange(p.name, parseFloat(e.target.value) || 0)}
                        className="w-16 bg-[#18181b] border border-white/10 rounded-sm px-1.5 py-0.5 font-mono text-white text-right"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-1 pt-1 border-t border-white/[0.06]">
              <input
                type="text"
                value={newParamName}
                onChange={(e) => setNewParamName(e.target.value)}
                className="flex-1 min-w-0 bg-[#09090b] border border-white/10 rounded-sm px-1.5 py-0.5 text-[10px] font-mono text-white"
              />
              <select
                value={newParamType}
                onChange={(e) => setNewParamType(e.target.value as AnimatorParameterDef['type'])}
                className="bg-[#09090b] border border-white/10 rounded-sm px-1 py-0.5 text-[10px] text-white"
              >
                <option value="float">float</option>
                <option value="int">int</option>
                <option value="bool">bool</option>
                <option value="trigger">trigger</option>
              </select>
              <button
                type="button"
                disabled={readOnly || !newParamName.trim()}
                onClick={() => {
                  const name = newParamName.trim();
                  if (paramDefs.some((d) => d.name === name)) return;
                  const defVal = newParamType === 'bool' || newParamType === 'trigger' ? false : 0;
                  commitAnim({
                    parameterDefs: [...paramDefs, { name, type: newParamType, defaultValue: defVal }],
                    parameters: { ...paramsMap, [name]: defVal },
                  });
                }}
                className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] text-white text-[10px]"
              >
                +Param
              </button>
            </div>

            <div className="pt-1 border-t border-white/[0.06] space-y-1">
              <div className="text-[10px] font-semibold text-[#9aa3b5]">Transitions ({transitions.length})</div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {transitions.map((tr, idx) => (
                  <div key={tr.id ?? idx} className="bg-[#09090b] p-1.5 rounded-sm border border-white/[0.06] space-y-1 text-[9px] font-mono">
                    <div className="flex items-center justify-between text-[#38BDF8]">
                      <span>{tr.fromState} → {tr.toState}</span>
                      <button
                        type="button"
                        onClick={() =>
                          commitAnim({ transitions: transitions.filter((_, i) => i !== idx) })
                        }
                        className="text-red-400"
                      >
                        ×
                      </button>
                    </div>
                    {(() => {
                      const paramDef = paramDefs.find((d) => d.name === tr.conditionParam);
                      const isBool = paramDef?.type === 'bool';
                      const isTrigger = paramDef?.type === 'trigger' || tr.operator === 'trigger';
                      return (
                        <div className="flex items-center gap-1">
                          <select
                            value={tr.conditionParam}
                            onChange={(e) => {
                              const nextDef = paramDefs.find((d) => d.name === e.target.value);
                              commitAnim({
                                transitions: transitions.map((t, i) =>
                                  i === idx
                                    ? {
                                        ...t,
                                        conditionParam: e.target.value,
                                        operator:
                                          nextDef?.type === 'trigger'
                                            ? 'trigger'
                                            : nextDef?.type === 'bool'
                                            ? '=='
                                            : t.operator === 'trigger'
                                            ? '>'
                                            : t.operator,
                                        threshold: nextDef?.type === 'bool' ? 1 : t.threshold,
                                      }
                                    : t,
                                ),
                              });
                            }}
                            className="flex-1 bg-[#18181b] border border-white/10 rounded-sm px-1 text-white"
                          >
                            {paramDefs.map((d) => (
                              <option key={d.name} value={d.name}>{d.name}</option>
                            ))}
                          </select>
                          {!isTrigger && (
                            <select
                              value={tr.operator}
                              onChange={(e) =>
                                commitAnim({
                                  transitions: transitions.map((t, i) =>
                                    i === idx
                                      ? { ...t, operator: e.target.value as AnimatorTransition['operator'] }
                                      : t,
                                  ),
                                })
                              }
                              className="bg-[#18181b] border border-white/10 rounded-sm px-1 text-white"
                            >
                              {isBool ? (
                                <>
                                  <option value="==">==</option>
                                  <option value="!=">!=</option>
                                </>
                              ) : (
                                <>
                                  <option value=">">&gt;</option>
                                  <option value="<">&lt;</option>
                                  <option value="==">==</option>
                                  <option value="!=">!=</option>
                                  <option value="trigger">trig</option>
                                </>
                              )}
                            </select>
                          )}
                          {isTrigger ? (
                            <span className="px-1 py-0.5 rounded-sm bg-blue-500/20 text-blue-300">
                              On Fire
                            </span>
                          ) : isBool ? (
                            <select
                              value={tr.threshold >= 0.5 ? 'true' : 'false'}
                              onChange={(e) =>
                                commitAnim({
                                  transitions: transitions.map((t, i) =>
                                    i === idx ? { ...t, threshold: e.target.value === 'true' ? 1 : 0 } : t,
                                  ),
                                })
                              }
                              className="bg-[#18181b] border border-white/10 rounded-sm px-1 text-white"
                            >
                              <option value="true">true</option>
                              <option value="false">false</option>
                            </select>
                          ) : (
                            <input
                              type="number"
                              step={0.1}
                              value={tr.threshold}
                              onChange={(e) =>
                                commitAnim({
                                  transitions: transitions.map((t, i) =>
                                    i === idx ? { ...t, threshold: parseFloat(e.target.value) || 0 } : t,
                                  ),
                                })
                              }
                              className="w-11 bg-[#18181b] border border-white/10 rounded-sm px-1 text-white"
                            />
                          )}
                        </div>
                      );
                    })()}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2.5: INTERACTIVE BLEND TREE 1D/2D CANVAS & MOTION MATCHING */}
      {viewMode === 'blendtree' && (() => {
        const default1D: BlendTree1DEntry[] = anim.blendTree1D?.length
          ? anim.blendTree1D
          : [
              { clipName: anim.clipNames?.[0] ?? 'Idle', threshold: 0 },
              { clipName: anim.clipNames?.[1] ?? 'Walk', threshold: 0.45 },
              { clipName: anim.clipNames?.[2] ?? 'Run', threshold: 1.0 },
            ];
        const default2D: BlendTree2DEntry[] = anim.blendTree2D?.length
          ? anim.blendTree2D
          : [
              { clipName: anim.clipNames?.[0] ?? 'Idle', position: [0, 0] },
              { clipName: anim.clipNames?.[1] ?? 'Walk', position: [0, 0.5] },
              { clipName: anim.clipNames?.[2] ?? 'Run', position: [0, 1.0] },
              { clipName: 'StrafeLeft', position: [-0.85, 0.1] },
              { clipName: 'StrafeRight', position: [0.85, 0.1] },
              { clipName: 'Backpedal', position: [0, -0.7] },
            ];
        const px = Math.max(-1, Math.min(1, anim.blendParamX ?? 0));
        const py = Math.max(-1, Math.min(1, anim.blendParamY ?? 0));
        const liveWeights =
          blendTreeMode === 'Blend1D'
            ? computeBlendTree1DWeights(default1D, px)
            : blendTreeMode === 'Blend2D'
            ? computeBlendTree2DWeights(default2D, px, py)
            : [{ clipName: anim.activeSkeletalClip ?? anim.currentState, weight: 1 }];
        const mmDb = buildMotionMatchingDatabase(anim.clipNames);
        const mmProbe = queryMotionMatching(
          mmDb,
          [px * 3.5, 0, py * 6.2],
          px * 65,
          anim.motionMatchingActivePoseClip ?? anim.activeSkeletalClip ?? anim.currentState,
          scrubTime,
          anim.motionMatchingTrajectoryWeight ?? 1.0,
          anim.motionMatchingPoseWeight ?? 0.65,
          anim.motionMatchingInertializeSec ?? 0.22,
        );

        const update2DFromClientPos = (clientX: number, clientY: number) => {
          const rect = blendPadRef.current?.getBoundingClientRect();
          if (!rect || rect.width <= 1 || rect.height <= 1) return;
          const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
          const ny = Math.max(-1, Math.min(1, 1 - ((clientY - rect.top) / rect.height) * 2));
          commitAnim({
            blendTreeMode: 'Blend2D',
            blendParamX: Number(nx.toFixed(2)),
            blendParamY: Number(ny.toFixed(2)),
          });
        };

        return (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2 p-2 rounded-sm bg-[#18181b] border border-white/[0.08]">
            {/* 2D Blend Space XY Canvas */}
            <div className="md:col-span-5 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold uppercase tracking-wider text-[#9AA3B5]">
                  Blend Space ({blendTreeMode})
                </span>
                <span className="font-mono tabular-nums text-[#38BDF8]">
                  X {px.toFixed(2)} · Y {py.toFixed(2)}
                </span>
              </div>
              <div
                ref={blendPadRef}
                data-testid="blend-2d-canvas"
                onPointerDown={(e) => {
                  if (readOnly) return;
                  setDraggingBlend2D(true);
                  (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                  update2DFromClientPos(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (!draggingBlend2D || readOnly) return;
                  update2DFromClientPos(e.clientX, e.clientY);
                }}
                onPointerUp={() => setDraggingBlend2D(false)}
                className="relative w-full h-40 bg-[#09090b] border border-white/[0.1] rounded-sm cursor-crosshair select-none overflow-hidden"
              >
                <div className="absolute inset-x-0 top-1/2 h-px bg-white/[0.08]" />
                <div className="absolute inset-y-0 left-1/2 w-px bg-white/[0.08]" />
                {default2D.map((node) => {
                  const leftPct = ((node.position[0] + 1) * 0.5) * 100;
                  const topPct = ((1 - node.position[1]) * 0.5) * 100;
                  const w = liveWeights.find((lw) => lw.clipName === node.clipName)?.weight ?? 0;
                  return (
                    <div
                      key={`${node.clipName}-${node.position[0]}-${node.position[1]}`}
                      style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center"
                    >
                      <div
                        style={{ opacity: Math.max(0.35, Math.min(1, 0.35 + w * 0.65)) }}
                        className="w-2.5 h-2.5 bg-[#38BDF8] border border-white/80 rounded-[2px]"
                      />
                      <span className="text-[9px] font-mono text-[#cbd3e1] whitespace-nowrap mt-0.5">
                        {node.clipName} ({Math.round(w * 100)}%)
                      </span>
                    </div>
                  );
                })}
                <div
                  style={{
                    left: `${((px + 1) * 0.5) * 100}%`,
                    top: `${((1 - py) * 0.5) * 100}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 border-2 border-[#f59e0b] bg-[#f59e0b]/40 rounded-[2px] pointer-events-none"
                />
              </div>
            </div>

            {/* Live Blend Weights & Entries */}
            <div className="md:col-span-3 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold uppercase tracking-wider text-[#9AA3B5]">
                  Active Blend Weights
                </span>
                {!anim.blendTree2D?.length && (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      commitAnim({
                        blendTreeMode: 'Blend2D',
                        blendTree1D: default1D,
                        blendTree2D: default2D,
                      })
                    }
                    className="px-1.5 py-0.5 rounded-[2px] bg-[#27272a] hover:bg-[#3f3f46] text-[9px] text-[#38BDF8]"
                  >
                    Save Defaults
                  </button>
                )}
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto bg-[#09090b] p-1.5 rounded-sm border border-white/[0.06]">
                {liveWeights.map((lw) => (
                  <div key={lw.clipName} className="space-y-0.5 text-[10px] font-mono">
                    <div className="flex justify-between text-[#d7dce5]">
                      <span className="truncate">{lw.clipName}</span>
                      <span className="tabular-nums text-[#38BDF8]">{(lw.weight * 100).toFixed(0)}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-[#27272a] rounded-[1px] overflow-hidden">
                      <div
                        style={{ width: `${Math.round(lw.weight * 100)}%` }}
                        className="h-full bg-[#38BDF8]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Motion Matching Trajectory & Inertialization */}
            <div className="md:col-span-4 flex flex-col gap-1.5 bg-[#09090b] p-2 rounded-sm border border-white/[0.06]">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA3B5]">
                  Motion Matching
                </span>
                <label className="flex items-center gap-1 text-[10px] text-emerald-300">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(anim.motionMatchingEnabled)}
                    onChange={(e) => commitAnim({ motionMatchingEnabled: e.target.checked })}
                  />
                  <span>Enabled</span>
                </label>
              </div>
              <label className="flex items-center gap-1.5 text-[10px] text-[#9AA3B5]">
                <span className="w-16 shrink-0">Traj Wt</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  disabled={readOnly}
                  value={anim.motionMatchingTrajectoryWeight ?? 1.0}
                  onChange={(e) => commitAnim({ motionMatchingTrajectoryWeight: parseFloat(e.target.value) })}
                  className="flex-1"
                />
                <span className="font-mono tabular-nums text-white w-8 text-right">
                  {(anim.motionMatchingTrajectoryWeight ?? 1.0).toFixed(2)}
                </span>
              </label>
              <label className="flex items-center gap-1.5 text-[10px] text-[#9AA3B5]">
                <span className="w-16 shrink-0">Pose Wt</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  disabled={readOnly}
                  value={anim.motionMatchingPoseWeight ?? 0.65}
                  onChange={(e) => commitAnim({ motionMatchingPoseWeight: parseFloat(e.target.value) })}
                  className="flex-1"
                />
                <span className="font-mono tabular-nums text-white w-8 text-right">
                  {(anim.motionMatchingPoseWeight ?? 0.65).toFixed(2)}
                </span>
              </label>
              <label className="flex items-center gap-1.5 text-[10px] text-[#9AA3B5]">
                <span className="w-16 shrink-0">Inertialize</span>
                <input
                  type="range"
                  min={0.05}
                  max={0.5}
                  step={0.01}
                  disabled={readOnly}
                  value={anim.motionMatchingInertializeSec ?? 0.22}
                  onChange={(e) => commitAnim({ motionMatchingInertializeSec: parseFloat(e.target.value) })}
                  className="flex-1"
                />
                <span className="font-mono tabular-nums text-white w-8 text-right">
                  {(anim.motionMatchingInertializeSec ?? 0.22).toFixed(2)}s
                </span>
              </label>
              <div className="mt-auto pt-1 border-t border-white/[0.06] flex items-center justify-between text-[10px] font-mono tabular-nums">
                <span className="text-[#8b93a5]">
                  Match: <span className="text-[#f59e0b]">{anim.motionMatchingActivePoseClip ?? mmProbe.clipName}</span>
                </span>
                <span className="text-[#38BDF8]">
                  Cost {(anim.motionMatchingActiveCost ?? mmProbe.cost).toFixed(2)} · {mmDb.poses.length} poses
                </span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW 3: FULL-BODY IK, ADDITIVE LAYER, ROOT MOTION & CAMERA SEQUENCER */}
      {viewMode === 'rigging' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 p-2 rounded-sm bg-[#18181b] border border-white/[0.08]">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA3B5]">
                Full-Body IK &amp; Root Motion
              </span>
              <label className="flex items-center gap-1 text-[10px] text-[#38BDF8]">
                <input
                  type="checkbox"
                  checked={Boolean(anim.rootMotion)}
                  onChange={(e) => commitAnim({ rootMotion: e.target.checked })}
                />
                <span>Root Motion</span>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                <input
                  key={axis}
                  type="number"
                  step={0.1}
                  value={ikReachTarget[idx]}
                  onChange={(e) => {
                    const next: Vec3 = [...ikReachTarget];
                    next[idx] = parseFloat(e.target.value) || 0;
                    setIkReachTarget(next);
                  }}
                  aria-label={`IK Target ${axis}`}
                  className="bg-[#09090b] border border-white/10 rounded-sm px-1.5 py-0.5 text-[10px] font-mono text-white"
                />
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-[10px] text-[#9AA3B5]">
              <span>Gait</span>
              <input
                type="range"
                min={0}
                max={3.14}
                step={0.05}
                value={gaitPhase}
                onChange={(e) => setGaitPhase(parseFloat(e.target.value))}
                className="flex-1"
              />
            </label>
            <div className="text-[10px] font-mono tabular-nums text-[#8B93A5]">
              Hips Y {fbikPreview.pelvisPos[1].toFixed(2)} · Pelvis Bob {gaitPreview.pelvisBobY.toFixed(3)}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA3B5]">
                Additive &amp; Humanoid Retargeting
              </span>
              <label className="flex items-center gap-1 text-[10px] text-emerald-300">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={Boolean(anim.retargetingEnabled)}
                  onChange={(e) => commitAnim({ retargetingEnabled: e.target.checked })}
                />
                <span>Retarget</span>
              </label>
            </div>
            <label className="flex items-center gap-1.5 text-[10px] text-[#9AA3B5]">
              <span>Additive Wt</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={anim.additiveWeight ?? 0.35}
                onChange={(e) => commitAnim({ additiveWeight: parseFloat(e.target.value) })}
                className="flex-1"
              />
              <span className="font-mono text-white">{(anim.additiveWeight ?? 0.35).toFixed(2)}</span>
            </label>
            <label className="flex items-center gap-1.5 text-[10px] text-[#9AA3B5]">
              <span>Src Skel Scale</span>
              <input
                type="range"
                min={0.4}
                max={2.2}
                step={0.05}
                disabled={readOnly}
                value={anim.retargetSourceSkeletonScale ?? 1.0}
                onChange={(e) => commitAnim({ retargetSourceSkeletonScale: parseFloat(e.target.value) })}
                className="flex-1"
              />
              <span className="font-mono text-white">{(anim.retargetSourceSkeletonScale ?? 1.0).toFixed(2)}x</span>
            </label>
            <div className="grid grid-cols-2 gap-1 text-[9px]">
              {(['Hips', 'Head', 'RightUpperArm', 'LeftFoot'] as const).map((slot) => (
                <input
                  key={slot}
                  type="text"
                  disabled={readOnly}
                  placeholder={`${slot} alias`}
                  value={anim.retargetBoneMap?.[slot] ?? ''}
                  onChange={(e) =>
                    commitAnim({
                      retargetBoneMap: { ...(anim.retargetBoneMap ?? {}), [slot]: e.target.value },
                    })
                  }
                  className="bg-[#09090b] border border-white/10 rounded-sm px-1.5 py-0.5 font-mono text-white"
                />
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0.25}
                max={4}
                step={0.05}
                value={retargetScale}
                onChange={(e) => setRetargetScale(parseFloat(e.target.value) || 1)}
                className="w-20 bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-[10px] font-mono text-white"
              />
              <button
                type="button"
                disabled={readOnly || keyframes.length === 0}
                onClick={handleRetargetMotion}
                className="px-2 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 text-[10px] text-white disabled:opacity-40"
              >
                Scale Retarget
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA3B5]">
                Camera Sequencer ({cameraCuts.length})
              </span>
              {onChangeCameraCuts && cameraEntities.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeCameraCuts([
                      ...cameraCuts,
                      {
                        timeSec: Number(scrubTime.toFixed(2)),
                        cameraEntityId: cameraEntities[0].id,
                        fov: cameraEntities[0].camera?.fov ?? 55,
                      },
                    ].sort((a, b) => a.timeSec - b.timeSec))
                  }
                  className="px-1.5 py-0.5 rounded-sm bg-[#3b82f6] text-white text-[10px] font-semibold"
                >
                  + Cut @ {scrubTime.toFixed(1)}s
                </button>
              )}
            </div>
            <div className="space-y-1 max-h-14 overflow-y-auto">
              {cameraCuts.map((cut, idx) => (
                <div key={idx} className="flex items-center justify-between gap-1 text-[10px] font-mono bg-[#09090b] px-1.5 py-0.5 rounded-sm">
                  <span className="text-[#38BDF8]">{cut.timeSec.toFixed(2)}s</span>
                  <span className="truncate text-[#CBD3E1]">
                    {allEntities.find((e) => e.id === cut.cameraEntityId)?.name ?? cut.cameraEntityId}
                  </span>
                  {onChangeCameraCuts && (
                    <button
                      type="button"
                      onClick={() => onChangeCameraCuts(cameraCuts.filter((_, i) => i !== idx))}
                      className="text-red-400"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Animation Layers, Avatar Masks, Foot/Hand IK, Morph Shapes & Active Ragdoll */}
          <div className="md:col-span-3 grid grid-cols-1 md:grid-cols-3 gap-2 pt-2 border-t border-white/[0.06]">
            {/* Animation Layers & Avatar Masks */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA3B5]">
                  Layers &amp; Avatar Masks ({layers.length})
                </span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const layer: AnimationLayerDef = {
                      id: `layer_${Date.now().toString(36)}`,
                      name: newLayerName.trim() || `Layer_${layers.length + 1}`,
                      enabled: true,
                      weight: 0.8,
                      blendMode: 'Override',
                      avatarMaskBones: newLayerMask.split(',').map((s) => s.trim()).filter(Boolean),
                      clipName: anim.activeSkeletalClip ?? 'Attack',
                      speed: 1,
                    };
                    commitAnim({ layers: [...layers, layer] });
                  }}
                  className="px-1.5 py-0.5 rounded-sm bg-[#3b82f6] text-white text-[10px] font-semibold"
                >
                  + Layer
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <input
                  type="text"
                  value={newLayerName}
                  onChange={(e) => setNewLayerName(e.target.value)}
                  placeholder="Layer Name"
                  className="bg-[#09090b] border border-white/10 rounded-sm px-1.5 py-0.5 text-[10px] font-mono text-white"
                />
                <input
                  type="text"
                  value={newLayerMask}
                  onChange={(e) => setNewLayerMask(e.target.value)}
                  placeholder="Spine,Chest,LeftArm"
                  className="bg-[#09090b] border border-white/10 rounded-sm px-1.5 py-0.5 text-[10px] font-mono text-white"
                />
              </div>
              <div className="space-y-1 max-h-20 overflow-y-auto">
                {layers.map((ly) => (
                  <div key={ly.id} className="flex items-center gap-1 bg-[#09090b] px-1.5 py-0.5 rounded-sm text-[10px]">
                    <span className="font-mono text-white truncate max-w-[70px]">{ly.name}</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={ly.weight}
                      onChange={(e) =>
                        commitAnim({
                          layers: layers.map((x) =>
                            x.id === ly.id ? { ...x, weight: parseFloat(e.target.value) } : x,
                          ),
                        })
                      }
                      className="flex-1"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        commitAnim({
                          layers: layers.map((x) =>
                            x.id === ly.id
                              ? { ...x, blendMode: x.blendMode === 'Override' ? 'Additive' : 'Override' }
                              : x,
                          ),
                        })
                      }
                      className="px-1 bg-[#27272a] text-[#38BDF8] rounded-sm text-[9px]"
                    >
                      {ly.blendMode}
                    </button>
                    <button
                      type="button"
                      onClick={() => commitAnim({ layers: layers.filter((x) => x.id !== ly.id) })}
                      className="text-red-400"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Foot IK, Hand IK & Morph Targets */}
            <div className="space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA3B5]">
                Foot/Hand IK &amp; Blend Shapes
              </span>
              <div className="flex flex-wrap items-center gap-2 text-[10px] text-[#CBD3E1]">
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(anim.footIkEnabled)}
                    onChange={(e) => commitAnim({ footIkEnabled: e.target.checked })}
                  />
                  <span>Foot IK</span>
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(anim.handIkEnabled)}
                    onChange={(e) => commitAnim({ handIkEnabled: e.target.checked })}
                  />
                  <span>Hand IK</span>
                </label>
                <select
                  disabled={readOnly || !anim.handIkEnabled}
                  aria-label="Hand IK Target"
                  value={anim.handIkTargetEntityId ?? ''}
                  onChange={(e) => commitAnim({ handIkTargetEntityId: e.target.value || null })}
                  className="bg-[#09090b] border border-white/10 rounded-sm px-1 py-0.5 text-[9px] text-white max-w-[95px]"
                >
                  <option value="">Hand Target...</option>
                  {allEntities
                    .filter((e) => e.id !== entity.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
                <span className="font-mono text-[9px] text-[#38BDF8]">
                  Pelvis Δ {solveFootIKForCharacter(entity.transform.position, entity.transform.rotation[1]).pelvisOffsetY.toFixed(2)}m
                </span>
              </div>
              {morphNames.length > 0 ? (
                <div className="space-y-1 max-h-16 overflow-y-auto">
                  {morphNames.map((mName) => (
                    <label key={mName} className="flex items-center gap-1.5 text-[10px] text-[#9AA3B5]">
                      <span className="truncate max-w-[80px] font-mono">{mName}</span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={morphWeights[mName] ?? 0}
                        onChange={(e) =>
                          commitAnim({
                            morphTargetWeights: {
                              ...morphWeights,
                              [mName]: parseFloat(e.target.value),
                            },
                          })
                        }
                        className="flex-1"
                      />
                    </label>
                  ))}
                </div>
              ) : (
                <div className="text-[10px] text-[#6B7280] font-mono">
                  Bones: {anim.skeletonBones?.length ?? 0} · Morphs: 0 (Load GLB w/ BlendShapes)
                </div>
              )}
            </div>

            {/* Active Ragdoll Generator */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA3B5]">
                  Ragdoll &amp; Active PD ({anim.ragdoll?.bones.length ?? 0} joints)
                </span>
                <button
                  type="button"
                  disabled={readOnly}
                  data-testid="generate-ragdoll-btn"
                  onClick={() => commitAnim({ ragdoll: generateHumanoidRagdoll(entity, anim.skeletonBones) })}
                  className="px-2 py-0.5 rounded-sm bg-emerald-600/80 hover:bg-emerald-500 text-white text-[10px] font-semibold"
                >
                  Generate Ragdoll
                </button>
              </div>
              {anim.ragdoll && (
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-[#CBD3E1]">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={anim.ragdoll.activeRagdoll}
                      onChange={(e) =>
                        commitAnim({
                          ragdoll: { ...anim.ragdoll!, activeRagdoll: e.target.checked },
                        })
                      }
                    />
                    <span>Active PD</span>
                  </label>
                  <label className="flex items-center gap-1">
                    <span>Stiff</span>
                    <input
                      type="number"
                      min={10}
                      max={600}
                      step={10}
                      value={anim.ragdoll.stiffness}
                      onChange={(e) =>
                        commitAnim({
                          ragdoll: { ...anim.ragdoll!, stiffness: parseFloat(e.target.value) || 180 },
                        })
                      }
                      className="w-12 bg-[#09090b] border border-white/10 rounded-sm px-1 font-mono text-white"
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    <span>KO Imp</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      step={1}
                      value={anim.ragdoll.knockoutImpulseThreshold}
                      onChange={(e) =>
                        commitAnim({
                          ragdoll: {
                            ...anim.ragdoll!,
                            knockoutImpulseThreshold: parseFloat(e.target.value) || 12,
                          },
                        })
                      }
                      className="w-11 bg-[#09090b] border border-white/10 rounded-sm px-1 font-mono text-white"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* NLA Multi-Track Animation Mixer */}
            <div className="md:col-span-3 pt-2 border-t border-white/[0.06] space-y-1.5">
              {(() => {
                const nlaList: NlaClipTrackDef[] = anim.nlaTracks ?? [];
                const nlaEval = evaluateNlaMixerTracks(
                  nlaList.map((t, idx) => ({
                    name: t.clipName || t.name,
                    startTime: t.startTime,
                    duration: t.duration,
                    weight: t.weight,
                    value: idx + 1,
                  })),
                  scrubTime,
                );
                return (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA3B5]">
                        NLA Multi-Track Mixer ({nlaList.length}) · Active: {nlaEval.activeTracks.join(', ') || 'None'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => bvhInputRef.current?.click()}
                          className="px-2 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 text-[10px] text-[#38BDF8]"
                        >
                          Import .bvh
                        </button>
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => {
                            const clipChoice =
                              (anim.clipNames ?? ['Idle', 'Walk', 'Run'])[nlaList.length % (anim.clipNames?.length || 3)] ??
                              'Walk';
                            const nextStrip: NlaClipTrackDef = {
                              id: `nla_${Date.now().toString(36)}`,
                              name: `Strip_${nlaList.length + 1}`,
                              clipName: clipChoice,
                              startTime: Number(scrubTime.toFixed(2)),
                              duration: 1.5,
                              weight: 1.0,
                            };
                            commitAnim({ nlaTracks: [...nlaList, nextStrip] });
                          }}
                          className="px-2 py-0.5 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] text-white text-[10px] font-semibold"
                        >
                          + NLA Strip @ {scrubTime.toFixed(1)}s
                        </button>
                      </div>
                    </div>
                    {nlaList.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-24 overflow-y-auto">
                        {nlaList.map((strip) => (
                          <div key={strip.id} className="flex items-center gap-1.5 bg-[#09090b] px-2 py-1 rounded-sm border border-white/[0.06] text-[10px]">
                            <span className="font-mono text-[#38BDF8] shrink-0">{strip.clipName}</span>
                            <input
                              type="number"
                              step={0.1}
                              min={0}
                              max={timelineDuration}
                              aria-label={`${strip.name} Start`}
                              value={strip.startTime}
                              disabled={readOnly}
                              onChange={(e) =>
                                commitAnim({
                                  nlaTracks: nlaList.map((s) =>
                                    s.id === strip.id ? { ...s, startTime: parseFloat(e.target.value) || 0 } : s,
                                  ),
                                })
                              }
                              className="w-11 bg-[#18181b] border border-white/10 rounded-sm px-1 font-mono text-white"
                            />
                            <input
                              type="number"
                              step={0.1}
                              min={0.1}
                              max={5}
                              aria-label={`${strip.name} Duration`}
                              value={strip.duration}
                              disabled={readOnly}
                              onChange={(e) =>
                                commitAnim({
                                  nlaTracks: nlaList.map((s) =>
                                    s.id === strip.id ? { ...s, duration: Math.max(0.1, parseFloat(e.target.value) || 1) } : s,
                                  ),
                                })
                              }
                              className="w-11 bg-[#18181b] border border-white/10 rounded-sm px-1 font-mono text-white"
                            />
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.05}
                              value={strip.weight}
                              disabled={readOnly}
                              onChange={(e) =>
                                commitAnim({
                                  nlaTracks: nlaList.map((s) =>
                                    s.id === strip.id ? { ...s, weight: parseFloat(e.target.value) } : s,
                                  ),
                                })
                              }
                              className="flex-1"
                            />
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => commitAnim({ nlaTracks: nlaList.filter((s) => s.id !== strip.id) })}
                              className="text-red-400"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Blend Tree & IK Quick Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 px-1">
        <label className="flex items-center gap-1.5 text-[11px] text-[#9aa3b5]">
          <span className="shrink-0">Param X</span>
          <input
            type="range"
            min={-1}
            max={1}
            step={0.05}
            disabled={readOnly}
            value={anim.blendParamX ?? 0}
            onChange={(e) => commitAnim({ blendParamX: parseFloat(e.target.value) })}
            className="w-full"
          />
          <span className="font-mono tabular-nums text-white w-8 text-right">
            {(anim.blendParamX ?? 0).toFixed(1)}
          </span>
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-[#9aa3b5]">
          <span className="shrink-0">Param Y</span>
          <input
            type="range"
            min={-1}
            max={1}
            step={0.05}
            disabled={readOnly || blendTreeMode !== 'Blend2D'}
            value={anim.blendParamY ?? 0}
            onChange={(e) => commitAnim({ blendParamY: parseFloat(e.target.value) })}
            className="w-full"
          />
          <span className="font-mono tabular-nums text-white w-8 text-right">
            {(anim.blendParamY ?? 0).toFixed(1)}
          </span>
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-[#9aa3b5]">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(anim.ikEnabled)}
            onChange={(e) => commitAnim({ ikEnabled: e.target.checked })}
          />
          <span className="whitespace-nowrap">LookAt IK</span>
          <select
            disabled={readOnly || !anim.ikEnabled}
            value={anim.ikTargetEntityId ?? ''}
            onChange={(e) => commitAnim({ ikTargetEntityId: e.target.value || null })}
            className="flex-1 bg-[#09090b] border border-white/[0.08] rounded-sm px-1 py-0.5 text-[11px] text-white min-w-0"
          >
            <option value="">Target...</option>
            {allEntities
              .filter((e) => e.id !== entity.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-[#9aa3b5] whitespace-nowrap">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(anim.springMotionEnabled)}
            onChange={(e) => commitAnim({ springMotionEnabled: e.target.checked })}
          />
          <span>Spring Inertia ({keyframes.length} keys)</span>
        </label>
      </div>
    </div>
  );
};
