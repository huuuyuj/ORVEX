import React from 'react';
import { Trash2 } from 'lucide-react';
import { BufferedNumberInput, ComponentInspectorContext } from './InspectorShared';
import type { GreyboxComponent, ReflectionProbeMode, SplineKind } from '../../engine/core/types';

export const ReflectionProbeInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  const rp = entity.reflectionProbe;
  if (!rp) return null;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={rp.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, reflectionProbe: { ...rp, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Reflection Probe</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove ReflectionProbe"
          onClick={() => removeComponent('reflectionProbe')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Mode</span>
          <select
            disabled={readOnly}
            value={rp.mode}
            onChange={(e) =>
              commitEntity({
                ...entity,
                reflectionProbe: { ...rp, mode: e.target.value as ReflectionProbeMode },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="LocalCubemap">Local Cubemap</option>
            <option value="PlanarMirror">Planar Mirror</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Intensity</span>
          <BufferedNumberInput
            disabled={readOnly}
            value={rp.intensity}
            step={0.1}
            min={0}
            max={4}
            decimals={2}
            onCommit={(intensity) =>
              commitEntity({ ...entity, reflectionProbe: { ...rp, intensity } })
            }
          />
        </label>
      </div>
      <div className="space-y-1">
        <span className="block text-[10px] text-[#9aa3b5]">Box Size (X / Y / Z)</span>
        <div className="grid grid-cols-3 gap-1">
          {[0, 1, 2].map((i) => (
            <BufferedNumberInput
              key={i}
              disabled={readOnly}
              value={rp.boxSize[i]}
              min={1}
              max={100}
              decimals={1}
              onCommit={(v) => {
                const next: [number, number, number] = [...rp.boxSize];
                next[i] = v;
                commitEntity({ ...entity, reflectionProbe: { ...rp, boxSize: next } });
              }}
            />
          ))}
        </div>
      </div>
    </section>
  );
};

export const FogVolumeInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  const fv = entity.fogVolume;
  if (!fv) return null;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={fv.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, fogVolume: { ...fv, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Froxel Fog Volume</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove FogVolume"
          onClick={() => removeComponent('fogVolume')}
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
            value={fv.shape}
            onChange={(e) =>
              commitEntity({
                ...entity,
                fogVolume: { ...fv, shape: e.target.value as 'Box' | 'Sphere' },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Box">Box</option>
            <option value="Sphere">Sphere</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Density</span>
          <BufferedNumberInput
            disabled={readOnly}
            value={fv.density}
            step={0.02}
            min={0}
            max={2}
            decimals={2}
            onCommit={(density) => commitEntity({ ...entity, fogVolume: { ...fv, density } })}
          />
        </label>
      </div>
      <div className="space-y-1">
        <span className="block text-[10px] text-[#9aa3b5]">Volume Size</span>
        <div className="grid grid-cols-3 gap-1">
          {[0, 1, 2].map((i) => (
            <BufferedNumberInput
              key={i}
              disabled={readOnly}
              value={fv.size[i]}
              min={0.5}
              max={120}
              decimals={1}
              onCommit={(v) => {
                const next: [number, number, number] = [...fv.size];
                next[i] = v;
                commitEntity({ ...entity, fogVolume: { ...fv, size: next } });
              }}
            />
          ))}
        </div>
      </div>
    </section>
  );
};

export const SplineInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  const sp = entity.spline;
  if (!sp) return null;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={sp.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, spline: { ...sp, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Spline Path</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Spline"
          onClick={() => removeComponent('spline')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Kind</span>
          <select
            disabled={readOnly}
            value={sp.kind}
            onChange={(e) =>
              commitEntity({
                ...entity,
                spline: { ...sp, kind: e.target.value as SplineKind },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Road">Road</option>
            <option value="Fence">Fence</option>
            <option value="River">River</option>
            <option value="Pipe">Pipe</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Width (m)</span>
          <BufferedNumberInput
            disabled={readOnly}
            value={sp.width}
            step={0.2}
            min={0.2}
            max={24}
            decimals={2}
            onCommit={(width) => commitEntity({ ...entity, spline: { ...sp, width } })}
          />
        </label>
      </div>
      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-[11px] font-mono tabular-nums text-zinc-300">
          {sp.controlPoints.length} Control Points
        </span>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => {
            const last = sp.controlPoints[sp.controlPoints.length - 1] ?? {
              position: [0, 0, 0] as [number, number, number],
              handleIn: [-1, 0, 0] as [number, number, number],
              handleOut: [1, 0, 0] as [number, number, number],
            };
            const nextPt = {
              position: [last.position[0] + 4, last.position[1], last.position[2] + 2] as [number, number, number],
              handleIn: [last.position[0] + 2.5, last.position[1], last.position[2] + 1] as [number, number, number],
              handleOut: [last.position[0] + 5.5, last.position[1], last.position[2] + 3] as [number, number, number],
            };
            commitEntity({
              ...entity,
              spline: { ...sp, controlPoints: [...sp.controlPoints, nextPt] },
            });
          }}
          className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/30 text-sky-300 text-[10px] font-medium"
        >
          + Extend Point
        </button>
      </div>
    </section>
  );
};

export const GreyboxInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  const gb = entity.greybox;
  if (!gb) return null;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={gb.enabled}
            onChange={(e) => commitEntity({ ...entity, greybox: { ...gb, enabled: e.target.checked } })}
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Greybox Blockout</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Greybox"
          onClick={() => removeComponent('greybox')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Boolean Op</span>
          <select
            disabled={readOnly}
            value={gb.booleanOp}
            onChange={(e) =>
              commitEntity({
                ...entity,
                greybox: { ...gb, booleanOp: e.target.value as GreyboxComponent['booleanOp'] },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Union">Union</option>
            <option value="Subtract">Subtract</option>
            <option value="Intersect">Intersect</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Extrude Depth</span>
          <BufferedNumberInput
            disabled={readOnly}
            value={gb.faceExtrudeDepth}
            step={0.1}
            min={-2}
            max={8}
            decimals={2}
            onCommit={(faceExtrudeDepth) =>
              commitEntity({ ...entity, greybox: { ...gb, faceExtrudeDepth } })
            }
          />
        </label>
      </div>
    </section>
  );
};

export const RopeVerletInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  allEntities,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  const rp = entity.ropeVerlet;
  if (!rp) return null;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={rp.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, ropeVerlet: { ...rp, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Verlet Rope / Cable</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove RopeVerlet"
          onClick={() => removeComponent('ropeVerlet')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <label className="block space-y-1">
        <span className="block text-[10px] text-[#9aa3b5]">End Anchor Entity</span>
        <select
          disabled={readOnly}
          value={rp.endEntityId ?? ''}
          onChange={(e) =>
            commitEntity({
              ...entity,
              ropeVerlet: { ...rp, endEntityId: e.target.value || null },
            })
          }
          className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
        >
          <option value="">World End Offset</option>
          {allEntities
            .filter((o) => o.id !== entity.id)
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Slack (m)</span>
          <BufferedNumberInput
            disabled={readOnly}
            value={rp.slack}
            step={0.05}
            min={0}
            max={3}
            decimals={2}
            onCommit={(slack) => commitEntity({ ...entity, ropeVerlet: { ...rp, slack } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Segments</span>
          <BufferedNumberInput
            disabled={readOnly}
            value={rp.segmentCount}
            step={1}
            min={4}
            max={40}
            decimals={0}
            onCommit={(v) =>
              commitEntity({ ...entity, ropeVerlet: { ...rp, segmentCount: Math.round(v) } })
            }
          />
        </label>
      </div>
    </section>
  );
};

export const CombatActorInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  const ca = entity.combatActor;
  if (!ca) return null;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={ca.enabled}
            onChange={(e) => commitEntity({ ...entity, combatActor: { ...ca, enabled: e.target.checked } })}
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Combat Actor & Combo Chain</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove CombatActor"
          onClick={() => removeComponent('combatActor')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Faction ID</span>
          <input
            type="text"
            disabled={readOnly}
            value={ca.factionId}
            onChange={(e) => commitEntity({ ...entity, combatActor: { ...ca, factionId: e.target.value } })}
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Input Buffer (ms)</span>
          <BufferedNumberInput
            disabled={readOnly}
            value={ca.inputBufferWindowMs}
            step={10}
            min={50}
            max={400}
            decimals={0}
            onCommit={(inputBufferWindowMs) =>
              commitEntity({ ...entity, combatActor: { ...ca, inputBufferWindowMs } })
            }
          />
        </label>
      </div>
      <div className="text-[11px] font-mono tabular-nums text-[#9aa3b5]">
        Combo Steps: {ca.comboChain.length} · Active Statuses: {ca.activeStatuses?.length ?? 0}
      </div>
    </section>
  );
};

export const DialogueGraphInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  const dg = entity.dialogueGraph;
  if (!dg) return null;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={dg.enabled}
            onChange={(e) => commitEntity({ ...entity, dialogueGraph: { ...dg, enabled: e.target.checked } })}
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Branching Dialogue Graph</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove DialogueGraph"
          onClick={() => removeComponent('dialogueGraph')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="text-[11px] font-mono tabular-nums text-[#9aa3b5]">
        Start Node: {dg.startNodeId} · Total Nodes: {dg.nodes.length}
      </div>
    </section>
  );
};

export const WindZoneInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  const wz = entity.windZone;
  if (!wz) return null;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={wz.enabled}
            onChange={(e) => commitEntity({ ...entity, windZone: { ...wz, enabled: e.target.checked } })}
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Foliage Wind Zone</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove WindZone"
          onClick={() => removeComponent('windZone')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Mode</span>
          <select
            disabled={readOnly}
            value={wz.mode}
            onChange={(e) =>
              commitEntity({
                ...entity,
                windZone: { ...wz, mode: e.target.value as 'Directional' | 'Spherical' },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Directional">Directional</option>
            <option value="Spherical">Spherical</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Strength</span>
          <BufferedNumberInput
            disabled={readOnly}
            value={wz.strength}
            step={0.5}
            min={0}
            max={25}
            decimals={1}
            onCommit={(strength) => commitEntity({ ...entity, windZone: { ...wz, strength } })}
          />
        </label>
      </div>
    </section>
  );
};

export const SmartObjectInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  const so = entity.smartObject;
  if (!so) return null;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={so.enabled}
            onChange={(e) => commitEntity({ ...entity, smartObject: { ...so, enabled: e.target.checked } })}
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Smart Object AI Slot</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove SmartObject"
          onClick={() => removeComponent('smartObject')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Type</span>
          <select
            disabled={readOnly}
            value={so.interactionType}
            onChange={(e) =>
              commitEntity({
                ...entity,
                smartObject: {
                  ...so,
                  interactionType: e.target.value as 'Bench' | 'Forge' | 'HealStation' | 'PatrolPost' | 'Campfire',
                },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Campfire">Campfire</option>
            <option value="Bench">Bench</option>
            <option value="Forge">Forge</option>
            <option value="HealStation">HealStation</option>
            <option value="PatrolPost">PatrolPost</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Max Slots</span>
          <BufferedNumberInput
            disabled={readOnly}
            value={so.maxSlots}
            step={1}
            min={1}
            max={12}
            decimals={0}
            onCommit={(v) => commitEntity({ ...entity, smartObject: { ...so, maxSlots: Math.round(v) } })}
          />
        </label>
      </div>
    </section>
  );
};

