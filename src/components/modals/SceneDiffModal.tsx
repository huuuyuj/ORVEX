import React, { useMemo, useState } from 'react';
import { Check, GitCompare, X } from 'lucide-react';
import type { EntityData, SceneDocument } from '../../engine/core/types';

interface SceneDiffEntry {
  entityId: string;
  name: string;
  status: 'Added' | 'Removed' | 'Modified';
  summary: string;
  localEntity?: EntityData;
  incomingEntity?: EntityData;
}

interface SceneDiffModalProps {
  open: boolean;
  onClose: () => void;
  localScene: SceneDocument;
  baselineScene: SceneDocument | null;
  baselineLabel?: string;
  onApplyMergedScene: (merged: SceneDocument) => void;
}

export const SceneDiffModal: React.FC<SceneDiffModalProps> = ({
  open,
  onClose,
  localScene,
  baselineScene,
  baselineLabel = 'Last Saved Disk Scene',
  onApplyMergedScene,
}) => {
  const [decisions, setDecisions] = useState<Record<string, 'local' | 'incoming'>>({});

  const diffs = useMemo<SceneDiffEntry[]>(() => {
    if (!baselineScene) return [];
    const localMap = new Map(localScene.entities.map((e) => [e.id, e]));
    const baseMap = new Map(baselineScene.entities.map((e) => [e.id, e]));
    const allIds = new Set([...localMap.keys(), ...baseMap.keys()]);
    const list: SceneDiffEntry[] = [];

    for (const id of allIds) {
      const loc = localMap.get(id);
      const inc = baseMap.get(id);
      if (loc && !inc) {
        list.push({
          entityId: id,
          name: loc.name,
          status: 'Added',
          summary: `New entity in working scene [${loc.transform.position.map((n) => n.toFixed(1)).join(', ')}]`,
          localEntity: loc,
        });
      } else if (!loc && inc) {
        list.push({
          entityId: id,
          name: inc.name,
          status: 'Removed',
          summary: `Present in ${baselineLabel}, deleted locally`,
          incomingEntity: inc,
        });
      } else if (loc && inc) {
        const changes: string[] = [];
        if (loc.name !== inc.name) changes.push(`name: ${inc.name} -> ${loc.name}`);
        if (JSON.stringify(loc.transform) !== JSON.stringify(inc.transform)) changes.push('Transform');
        if (JSON.stringify(loc.meshRenderer) !== JSON.stringify(inc.meshRenderer)) changes.push('MeshRenderer');
        if (JSON.stringify(loc.script) !== JSON.stringify(inc.script)) changes.push('Script');
        if (loc.active !== inc.active) changes.push('Active');
        if (changes.length === 0 && JSON.stringify(loc) !== JSON.stringify(inc)) {
          changes.push('Components');
        }
        if (changes.length > 0) {
          list.push({
            entityId: id,
            name: loc.name,
            status: 'Modified',
            summary: `Changed: ${changes.join(', ')}`,
            localEntity: loc,
            incomingEntity: inc,
          });
        }
      }
    }
    return list;
  }, [localScene, baselineScene, baselineLabel]);

  if (!open) return null;

  const handleApplyMerge = () => {
    if (!baselineScene) {
      onClose();
      return;
    }
    const localMap = new Map(localScene.entities.map((e) => [e.id, e]));
    const baseMap = new Map(baselineScene.entities.map((e) => [e.id, e]));
    const diffIds = new Set(diffs.map((d) => d.entityId));
    const mergedEntities: EntityData[] = [];

    for (const ent of localScene.entities) {
      if (!diffIds.has(ent.id)) {
        mergedEntities.push(ent);
      }
    }
    for (const d of diffs) {
      const choice = decisions[d.entityId] ?? 'local';
      const chosen = choice === 'local' ? localMap.get(d.entityId) : baseMap.get(d.entityId);
      if (chosen) mergedEntities.push(JSON.parse(JSON.stringify(chosen)) as EntityData);
    }

    onApplyMergedScene({
      ...localScene,
      entities: mergedEntities,
    });
    onClose();
  };

  return (
    <div
      data-testid="scene-diff-modal"
      data-ui-capture="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="orvex-modal-enter studio-floating-popover w-full max-w-2xl rounded-[4px] overflow-hidden text-xs flex flex-col max-h-[82vh]"
      >
        <div className="px-4 py-2.5 bg-[#26262b] border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <GitCompare className="w-4 h-4 text-zinc-400" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-zinc-100">Visual Scene Diff &amp; Merge</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Scene Diff Modal"
            className="p-1 rounded-[3px] hover:bg-white/[0.08] text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 flex-1 overflow-y-auto space-y-2.5 bg-[#1e1e22]">
          <div className="text-[11px] font-mono text-zinc-400">
            Comparing working scene ({localScene.entities.length} entities) against {baselineLabel} (
            {baselineScene?.entities.length ?? 0} entities)
          </div>

          {diffs.length === 0 ? (
            <div className="p-6 text-center text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-[3px]">
              Working scene matches {baselineLabel} cleanly with 0 differences.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-[3px] bg-[#141417]">
              {diffs.map((d) => {
                const choice = decisions[d.entityId] ?? 'local';
                return (
                  <div key={d.entityId} className="p-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] font-mono font-semibold ${
                            d.status === 'Added'
                              ? 'text-emerald-400'
                              : d.status === 'Removed'
                              ? 'text-red-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {d.status.toUpperCase()}
                        </span>
                        <span className="text-white font-medium truncate">{d.name}</span>
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400 truncate">{d.summary}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setDecisions((p) => ({ ...p, [d.entityId]: 'local' }))}
                        className={`px-2 py-1 rounded text-[10px] font-mono ${
                          choice === 'local'
                            ? 'bg-sky-600 text-white'
                            : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                        }`}
                      >
                        Keep Local
                      </button>
                      <button
                        type="button"
                        onClick={() => setDecisions((p) => ({ ...p, [d.entityId]: 'incoming' }))}
                        className={`px-2 py-1 rounded text-[10px] font-mono ${
                          choice === 'incoming'
                            ? 'bg-amber-600 text-white'
                            : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                        }`}
                      >
                        Use {baselineLabel.split(' ')[0]}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 bg-[#161619] border-t border-white/[0.08] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-[3px] bg-[#28282e] hover:bg-[#323239] border border-white/[0.09] text-zinc-200"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={diffs.length === 0}
            onClick={handleApplyMerge}
            className="flex items-center gap-1.5 px-3 py-1 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 disabled:opacity-40 text-white font-semibold"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Apply Merge ({diffs.length})</span>
          </button>
        </div>
      </div>
    </div>
  );
};
