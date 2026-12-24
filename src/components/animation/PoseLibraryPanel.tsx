import React, { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, FlipHorizontal2, Trash2 } from 'lucide-react';
import {
  PoseLibraryEntry,
  PoseSnapshot,
  blendPoses,
  loadPoseLibrary,
  mirrorPose,
  savePoseLibrary,
} from '../../engine/animation/animationStudioWave1';
import type { EntityData, Vec3 } from '../../engine/core/types';

interface PoseLibraryPanelProps {
  entity: EntityData;
  readOnly: boolean;
  onCaptureCurrentPose: () => PoseSnapshot;
  onApplyPose: (pose: PoseSnapshot, commit: boolean) => void;
}

export const PoseLibraryPanel: React.FC<PoseLibraryPanelProps> = ({
  entity,
  readOnly,
  onCaptureCurrentPose,
  onApplyPose,
}) => {
  const scopeKey = `${entity.id}`;
  const [poses, setPoses] = useState<PoseLibraryEntry[]>(() => loadPoseLibrary(scopeKey));
  const [poseName, setPoseName] = useState('');
  const [activeBlendId, setActiveBlendId] = useState<string | null>(null);
  const [blendPct, setBlendPct] = useState<number>(100);
  const basePoseRef = useRef<PoseSnapshot | null>(null);

  useEffect(() => {
    setPoses(loadPoseLibrary(scopeKey));
    setActiveBlendId(null);
    basePoseRef.current = null;
  }, [scopeKey]);

  const persist = (next: PoseLibraryEntry[]) => {
    setPoses(next);
    savePoseLibrary(scopeKey, next);
  };

  const handleSavePose = () => {
    if (readOnly) return;
    const snap = onCaptureCurrentPose();
    const label = poseName.trim() || `Pose ${poses.length + 1}`;
    const entry: PoseLibraryEntry = {
      id: `pose_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: label,
      createdAt: Date.now(),
      position: [...snap.position] as Vec3,
      rotation: [...snap.rotation] as Vec3,
      scale: [...snap.scale] as Vec3,
      ...(snap.boneRotations ? { boneRotations: { ...snap.boneRotations } } : {}),
    };
    persist([entry, ...poses]);
    setPoseName('');
  };

  const handleMirrorCurrent = () => {
    if (readOnly) return;
    const snap = onCaptureCurrentPose();
    onApplyPose(mirrorPose(snap), true);
  };

  const handleDelete = (id: string) => {
    persist(poses.filter((p) => p.id !== id));
    if (activeBlendId === id) {
      setActiveBlendId(null);
      basePoseRef.current = null;
    }
  };

  const handleBlendStart = (entry: PoseLibraryEntry) => {
    if (readOnly) return;
    basePoseRef.current = onCaptureCurrentPose();
    setActiveBlendId(entry.id);
    setBlendPct(0);
  };

  const handleBlendChange = (entry: PoseLibraryEntry, nextPct: number) => {
    if (readOnly) return;
    const base = basePoseRef.current ?? onCaptureCurrentPose();
    if (!basePoseRef.current) basePoseRef.current = base;
    setActiveBlendId(entry.id);
    setBlendPct(nextPct);
    onApplyPose(blendPoses(base, entry, nextPct / 100), false);
  };

  const handleBlendEnd = (entry: PoseLibraryEntry) => {
    if (readOnly || !basePoseRef.current) return;
    const blended = blendPoses(basePoseRef.current, entry, blendPct / 100);
    basePoseRef.current = null;
    onApplyPose(blended, true);
  };

  const boneCount = entity.animator?.skeletonBones?.length ?? 0;

  return (
    <div
      data-testid="pose-library-panel"
      className="flex flex-1 min-h-[168px] gap-3 rounded-sm bg-[#09090b] border border-white/[0.08] p-2.5 text-[11px]"
    >
      {/* Capture & Mirror Controls */}
      <div className="w-56 shrink-0 flex flex-col gap-2 border-r border-white/[0.08] pr-3">
        <div className="text-zinc-300 font-medium">Save &amp; Mirror Pose</div>
        <div className="text-[10px] text-zinc-400">
          {entity.name} · {boneCount > 0 ? `${boneCount} rig bones` : 'Transform only'}
        </div>
        <input
          type="text"
          disabled={readOnly}
          value={poseName}
          onChange={(e) => setPoseName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSavePose();
          }}
          placeholder={`Pose ${poses.length + 1}`}
          className="w-full px-2 py-1 rounded-sm bg-[#18181b] border border-white/[0.1] text-zinc-100 placeholder:text-zinc-500 text-[11px]"
        />
        <button
          type="button"
          disabled={readOnly}
          data-testid="save-pose-btn"
          onClick={handleSavePose}
          className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-white font-medium whitespace-nowrap"
        >
          <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Save Current Pose</span>
        </button>
        <button
          type="button"
          disabled={readOnly}
          data-testid="mirror-pose-btn"
          onClick={handleMirrorCurrent}
          className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-[#18181b] hover:bg-[#27272a] border border-white/[0.1] disabled:opacity-40 text-zinc-200 font-medium whitespace-nowrap"
          title="Flip pose across X axis (swaps _L/_R bones when rigged)"
        >
          <FlipHorizontal2 className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
          <span>Mirror Pose L/R</span>
        </button>
      </div>

      {/* Saved Pose Cards */}
      <div className="flex-1 min-w-0 overflow-y-auto">
        {poses.length === 0 ? (
          <div className="h-full flex items-center justify-center text-zinc-500 text-[11px]">
            No saved poses for this entity yet. Adjust the pose and click Save Current Pose.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {poses.map((entry) => {
              const savedBones = entry.boneRotations ? Object.keys(entry.boneRotations).length : 0;
              const isBlending = activeBlendId === entry.id;
              return (
                <div
                  key={entry.id}
                  className="flex flex-col gap-1.5 p-2 rounded-sm bg-[#18181b] border border-white/[0.08]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-zinc-100 truncate">{entry.name}</span>
                    <button
                      type="button"
                      disabled={readOnly}
                      aria-label={`Delete pose ${entry.name}`}
                      onClick={() => handleDelete(entry.id)}
                      className="p-0.5 text-zinc-500 hover:text-red-400 disabled:opacity-40"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="font-mono tabular-nums text-[9px] text-zinc-400 truncate">
                    Pos ({entry.position.map((v) => v.toFixed(1)).join(', ')})
                    {savedBones > 0 ? ` · ${savedBones} bones` : ''}
                  </div>
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => onApplyPose(entry, true)}
                      className="px-2 py-0.5 rounded-[2px] bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-zinc-100 text-[10px] font-medium whitespace-nowrap"
                    >
                      Apply
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      disabled={readOnly}
                      aria-label={`Blend ${entry.name}`}
                      value={isBlending ? blendPct : 0}
                      onPointerDown={() => handleBlendStart(entry)}
                      onChange={(e) => handleBlendChange(entry, Number(e.target.value))}
                      onPointerUp={() => handleBlendEnd(entry)}
                      className="flex-1 min-w-0"
                    />
                    <span className="w-7 text-right font-mono tabular-nums text-[9px] text-zinc-400">
                      {isBlending ? `${blendPct}%` : '0%'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
