import React from 'react';
import { Trash2 } from 'lucide-react';
import { buildAutoLodGroupComponent, buildBasePrimitiveGeometry } from '../../engine/graphics/meshLod';
import {
  BufferedNumberInput,
  ComponentInspectorContext,
  hexToRgbFloat,
  rgbFloatToHex,
} from './InspectorShared';

export const SoftBodyInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.softBody) return null;
  const sb = entity.softBody;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={sb.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, softBody: { ...sb, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>SoftBody Volume</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove SoftBody"
          onClick={() => removeComponent('softBody')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Stiffness</span>
          <BufferedNumberInput
            step={0.05}
            min={0.05}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={sb.stiffness}
            onCommit={(stiffness) => commitEntity({ ...entity, softBody: { ...sb, stiffness } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Pressure</span>
          <BufferedNumberInput
            step={0.1}
            min={0.1}
            max={5}
            decimals={2}
            disabled={readOnly}
            value={sb.pressure}
            onCommit={(pressure) => commitEntity({ ...entity, softBody: { ...sb, pressure } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Damping</span>
          <BufferedNumberInput
            step={0.02}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={sb.damping}
            onCommit={(damping) => commitEntity({ ...entity, softBody: { ...sb, damping } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Volume Keep</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={sb.volumeConservation}
            onCommit={(volumeConservation) =>
              commitEntity({ ...entity, softBody: { ...sb, volumeConservation } })
            }
          />
        </label>
      </div>
    </section>
  );
};

export const VehicleInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.vehicle) return null;
  const v = entity.vehicle;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={v.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, vehicle: { ...v, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Vehicle 4-Wheel Dynamics</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Vehicle"
          onClick={() => removeComponent('vehicle')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Engine Force</span>
          <BufferedNumberInput
            step={100}
            min={100}
            max={20000}
            decimals={0}
            disabled={readOnly}
            value={v.engineForce}
            onCommit={(engineForce) => commitEntity({ ...entity, vehicle: { ...v, engineForce } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Max Steer (°)</span>
          <BufferedNumberInput
            step={2}
            min={5}
            max={60}
            decimals={0}
            disabled={readOnly}
            value={v.maxSteerDeg}
            onCommit={(maxSteerDeg) => commitEntity({ ...entity, vehicle: { ...v, maxSteerDeg } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Suspension Stiff</span>
          <BufferedNumberInput
            step={2}
            min={5}
            max={200}
            decimals={1}
            disabled={readOnly}
            value={v.suspensionStiffness}
            onCommit={(suspensionStiffness) =>
              commitEntity({ ...entity, vehicle: { ...v, suspensionStiffness } })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Gear Ratio</span>
          <BufferedNumberInput
            step={0.2}
            min={0.5}
            max={10}
            decimals={2}
            disabled={readOnly}
            value={v.gearRatio}
            onCommit={(gearRatio) => commitEntity({ ...entity, vehicle: { ...v, gearRatio } })}
          />
        </label>
      </div>
    </section>
  );
};

export const DecalInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.decal) return null;
  const decal = entity.decal;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={decal.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, decal: { ...decal, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Projected Decal</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Decal"
          onClick={() => removeComponent('decal')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Tint</span>
          <input
            type="color"
            disabled={readOnly}
            value={rgbFloatToHex([decal.tint[0], decal.tint[1], decal.tint[2]])}
            onChange={(e) => {
              const [r, g, b] = hexToRgbFloat(e.target.value);
              commitEntity({ ...entity, decal: { ...decal, tint: [r, g, b, decal.opacity] } });
            }}
            className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Opacity</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={decal.opacity}
            onCommit={(opacity) => commitEntity({ ...entity, decal: { ...decal, opacity } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Depth</span>
          <BufferedNumberInput
            step={0.05}
            min={0.05}
            max={5}
            decimals={2}
            disabled={readOnly}
            value={decal.projectionDepth}
            onCommit={(projectionDepth) =>
              commitEntity({ ...entity, decal: { ...decal, projectionDepth } })
            }
          />
        </label>
      </div>
    </section>
  );
};

export const LodGroupInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.lodGroup) return null;
  const lg = entity.lodGroup;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={lg.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, lodGroup: { ...lg, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>LOD Group ({lg.levels.length} levels)</span>
        </label>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="generate-auto-lod-btn"
            disabled={readOnly}
            onClick={() => {
              const geom = buildBasePrimitiveGeometry(entity.meshRenderer?.meshType ?? 'Sphere');
              const generated = buildAutoLodGroupComponent(geom, [1, 0.5, 0.22], [18, 42, 95]);
              geom.dispose();
              commitEntity({ ...entity, lodGroup: generated });
            }}
            className="px-2 py-0.5 rounded bg-[#3b82f6]/20 hover:bg-[#3b82f6]/30 border border-[#3b82f6]/40 text-[10px] font-semibold text-sky-200 whitespace-nowrap"
          >
            Generate Auto-LOD
          </button>
          <button
            type="button"
            disabled={readOnly}
            aria-label="Remove LODGroup"
            onClick={() => removeComponent('lodGroup')}
            className="p-1 text-[#8b93a5] hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      {lg.sourceTriangleCount ? (
        <div className="text-[10px] font-mono text-emerald-300">
          Auto-LOD Pipeline · Base {lg.sourceTriangleCount} tris
        </div>
      ) : null}
      <div className="space-y-1 text-[10px] font-mono tabular-nums text-[#9AA3B5]">
        {lg.levels.map((lvl, idx) => (
          <div key={idx} className="flex justify-between">
            <span>LOD {idx}</span>
            <span>
              &le; {lvl.maxDistance}m · {(lvl.triangleRatio * 100).toFixed(0)}%
              {lvl.triangleCount
                ? ` (${lvl.triangleCount} tris / ${lvl.vertexCount ?? 0}v)`
                : ''}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
};

export const PostProcessVolumeInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.postProcessVolume) return null;
  const pp = entity.postProcessVolume;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={pp.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, postProcessVolume: { ...pp, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Post-Process Volume</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove PostProcessVolume"
          onClick={() => removeComponent('postProcessVolume')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        <label className="flex items-center gap-1.5 text-[#cfd5e0]">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={pp.isGlobal}
            onChange={(e) =>
              commitEntity({ ...entity, postProcessVolume: { ...pp, isGlobal: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Global Volume</span>
        </label>
        <select
          disabled={readOnly || pp.isGlobal}
          value={pp.shape}
          onChange={(e) =>
            commitEntity({
              ...entity,
              postProcessVolume: { ...pp, shape: e.target.value as 'Box' | 'Sphere' },
            })
          }
          className="bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
        >
          <option value="Box">Box Bounds</option>
          <option value="Sphere">Sphere Bounds</option>
        </select>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Priority</span>
          <BufferedNumberInput
            step={1}
            min={-10}
            max={50}
            decimals={0}
            disabled={readOnly}
            value={pp.priority}
            onCommit={(priority) =>
              commitEntity({ ...entity, postProcessVolume: { ...pp, priority: Math.round(priority) } })
            }
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Weight</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={pp.weight}
            onCommit={(weight) => commitEntity({ ...entity, postProcessVolume: { ...pp, weight } })}
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Blend Dist</span>
          <BufferedNumberInput
            step={0.5}
            min={0}
            max={25}
            decimals={1}
            disabled={readOnly}
            value={pp.blendDistance}
            onCommit={(blendDistance) =>
              commitEntity({ ...entity, postProcessVolume: { ...pp, blendDistance } })
            }
          />
        </label>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Bloom Int</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={3}
            decimals={2}
            disabled={readOnly}
            value={pp.bloomIntensity ?? 0.65}
            onCommit={(bloomIntensity) =>
              commitEntity({ ...entity, postProcessVolume: { ...pp, bloomIntensity } })
            }
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Saturation</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={2}
            decimals={2}
            disabled={readOnly}
            value={pp.colorSaturation ?? 1.15}
            onCommit={(colorSaturation) =>
              commitEntity({ ...entity, postProcessVolume: { ...pp, colorSaturation } })
            }
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Temp</span>
          <BufferedNumberInput
            step={0.05}
            min={-1}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={pp.colorTemperature ?? 0.12}
            onCommit={(colorTemperature) =>
              commitEntity({ ...entity, postProcessVolume: { ...pp, colorTemperature } })
            }
          />
        </label>
      </div>
    </section>
  );
};

export const FluidEmitterInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.fluidEmitter) return null;
  const fl = entity.fluidEmitter;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={fl.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, fluidEmitter: { ...fl, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>SPH Fluid Emitter (3D)</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove FluidEmitter"
          onClick={() => removeComponent('fluidEmitter')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Max Part</span>
          <BufferedNumberInput
            step={16}
            min={16}
            max={300}
            decimals={0}
            disabled={readOnly}
            value={fl.maxParticles}
            onCommit={(maxParticles) =>
              commitEntity({
                ...entity,
                fluidEmitter: { ...fl, maxParticles: Math.round(maxParticles) },
              })
            }
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Rate / s</span>
          <BufferedNumberInput
            step={5}
            min={1}
            max={120}
            decimals={0}
            disabled={readOnly}
            value={fl.emissionRate}
            onCommit={(emissionRate) =>
              commitEntity({ ...entity, fluidEmitter: { ...fl, emissionRate } })
            }
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Viscosity</span>
          <BufferedNumberInput
            step={0.02}
            min={0.01}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={fl.viscosity}
            onCommit={(viscosity) =>
              commitEntity({ ...entity, fluidEmitter: { ...fl, viscosity } })
            }
          />
        </label>
      </div>
    </section>
  );
};

export const HitboxInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.hitbox) return null;
  const hb = entity.hitbox;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={hb.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, hitbox: { ...hb, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>
            Combat {hb.role} ({hb.shape})
          </span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Hitbox"
          onClick={() => removeComponent('hitbox')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <select
          disabled={readOnly}
          value={hb.role}
          onChange={(e) =>
            commitEntity({
              ...entity,
              hitbox: { ...hb, role: e.target.value as 'Hitbox' | 'Hurtbox' },
            })
          }
          className="bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
        >
          <option value="Hitbox">Hitbox (Attacker)</option>
          <option value="Hurtbox">Hurtbox (Target)</option>
        </select>
        <select
          disabled={readOnly}
          value={hb.shape}
          onChange={(e) =>
            commitEntity({
              ...entity,
              hitbox: { ...hb, shape: e.target.value as 'Sphere' | 'Box' | 'Capsule' },
            })
          }
          className="bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
        >
          <option value="Sphere">Sphere</option>
          <option value="Box">Box</option>
          <option value="Capsule">Capsule</option>
        </select>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Team</span>
          <BufferedNumberInput
            step={1}
            min={0}
            max={8}
            decimals={0}
            disabled={readOnly}
            value={hb.teamId}
            onCommit={(teamId) =>
              commitEntity({ ...entity, hitbox: { ...hb, teamId: Math.round(teamId) } })
            }
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Damage</span>
          <BufferedNumberInput
            step={5}
            min={0}
            max={500}
            decimals={0}
            disabled={readOnly}
            value={hb.damage}
            onCommit={(damage) => commitEntity({ ...entity, hitbox: { ...hb, damage } })}
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Radius</span>
          <BufferedNumberInput
            step={0.1}
            min={0.1}
            max={10}
            decimals={2}
            disabled={readOnly}
            value={hb.radius}
            onCommit={(radius) => commitEntity({ ...entity, hitbox: { ...hb, radius } })}
          />
        </label>
      </div>
    </section>
  );
};

export const NetReplicationInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.netReplication) return null;
  const nr = entity.netReplication;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={nr.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, netReplication: { ...nr, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Net Replication (#{nr.netId})</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove NetReplication"
          onClick={() => removeComponent('netReplication')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <select
          disabled={readOnly}
          value={nr.ownerPeerId}
          onChange={(e) =>
            commitEntity({ ...entity, netReplication: { ...nr, ownerPeerId: e.target.value } })
          }
          className="bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
        >
          <option value="local-player">local-player</option>
          <option value="server">server</option>
          <option value="remote-peer">remote-peer</option>
        </select>
        <label className="flex items-center gap-1.5 text-[11px] text-[#cfd5e0]">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={nr.clientPredicted}
            onChange={(e) =>
              commitEntity({
                ...entity,
                netReplication: { ...nr, clientPredicted: e.target.checked },
              })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Prediction</span>
        </label>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Net ID</span>
          <BufferedNumberInput
            step={1}
            min={1}
            max={99999}
            decimals={0}
            disabled={readOnly}
            value={nr.netId}
            onCommit={(netId) =>
              commitEntity({ ...entity, netReplication: { ...nr, netId: Math.round(netId) } })
            }
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Relevancy (m)</span>
          <BufferedNumberInput
            step={2}
            min={4}
            max={250}
            decimals={0}
            disabled={readOnly}
            value={nr.relevancyRadius}
            onCommit={(relevancyRadius) =>
              commitEntity({ ...entity, netReplication: { ...nr, relevancyRadius } })
            }
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] text-[#9aa3b5]">Rate (Hz)</span>
          <BufferedNumberInput
            step={5}
            min={1}
            max={60}
            decimals={0}
            disabled={readOnly}
            value={nr.updateRateHz}
            onCommit={(updateRateHz) =>
              commitEntity({ ...entity, netReplication: { ...nr, updateRateHz } })
            }
          />
        </label>
      </div>
    </section>
  );
};

export const ScriptInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
  scripts,
  csharpRuntime,
  onSelectScriptName,
  onOpenCSharpWorkspace,
  onChangeTab,
}) => {
  if (!entity.script) return null;
  const sc = entity.script;
  const compiledNames = Array.from(
    new Set([
      ...csharpRuntime.getCompiledClassNames(),
      ...scripts.map((s) => s.className),
      'HeroController',
      'OrbitCameraRig',
      'BuoyantCrate',
      'TriggerBeacon',
      'SpinCube',
      'OrbitLight',
      'BouncePhysics',
      'PlayerMover',
    ]),
  );
  const serializedFields = csharpRuntime.getSerializedFields(sc.className);
  const overrides = sc.serializedValues ?? {};

  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white">C# Script Behaviour</span>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Script"
          onClick={() => removeComponent('script')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <select
          disabled={readOnly}
          aria-label="Script Class"
          value={sc.className}
          onChange={(e) => commitEntity({ ...entity, script: { ...sc, className: e.target.value } })}
          className="flex-1 bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
        >
          {compiledNames.map((cls) => (
            <option key={cls} value={cls}>
              {cls}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            const match = scripts.find((s) => s.className === sc.className);
            if (match) onSelectScriptName(match.filename);
            if (onOpenCSharpWorkspace) {
              onOpenCSharpWorkspace(match?.filename);
            } else {
              onChangeTab('script');
            }
          }}
          className="px-2 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.07] text-[11px] text-[#cfd5e0] whitespace-nowrap"
        >
          Open in C# IDE
        </button>
      </div>

      {serializedFields.length > 0 && (
        <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#8f98ab]">
            Serialized Fields
          </div>
          {serializedFields.map((field) => {
            const currentVal = Object.prototype.hasOwnProperty.call(overrides, field.name)
              ? overrides[field.name]
              : field.defaultValue;
            const updateOverride = (val: number | string | boolean) =>
              commitEntity({
                ...entity,
                script: {
                  ...sc,
                  serializedValues: { ...(sc.serializedValues ?? {}), [field.name]: val },
                },
              });

            if (field.fieldType === 'bool') {
              return (
                <label
                  key={field.name}
                  className="flex items-center justify-between text-xs text-[#cfd5e0]"
                >
                  <span className="font-mono text-[11px]">{field.name}</span>
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(currentVal)}
                    onChange={(e) => updateOverride(e.target.checked)}
                    className="accent-[var(--orvex-accent,#3b82f6)]"
                  />
                </label>
              );
            }
            if (field.fieldType === 'string') {
              return (
                <label key={field.name} className="block space-y-0.5">
                  <span className="block font-mono text-[10px] text-[#9aa3b5]">{field.name}</span>
                  <input
                    type="text"
                    disabled={readOnly}
                    value={String(currentVal ?? '')}
                    onChange={(e) => updateOverride(e.target.value)}
                    className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                  />
                </label>
              );
            }
            return (
              <label key={field.name} className="block space-y-0.5">
                <span className="block font-mono text-[10px] text-[#9aa3b5]">{field.name}</span>
                <BufferedNumberInput
                  step={field.fieldType === 'int' ? 1 : 0.1}
                  decimals={field.fieldType === 'int' ? 0 : 2}
                  disabled={readOnly}
                  ariaLabel={`Field ${field.name}`}
                  value={Number(currentVal ?? 0)}
                  onCommit={(num) => updateOverride(field.fieldType === 'int' ? Math.round(num) : num)}
                />
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
};

export const HealthInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.health) return null;
  const h = entity.health;
  return (
    <section className="p-3 space-y-2.5" data-testid="inspector-section-health">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={h.enabled}
            onChange={(e) => commitEntity({ ...entity, health: { ...h, enabled: e.target.checked } })}
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Health</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Health"
          onClick={() => removeComponent('health')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Current HP</span>
          <BufferedNumberInput
            step={5}
            min={0}
            max={h.maxHp}
            disabled={readOnly}
            value={h.currentHp}
            onCommit={(currentHp) => commitEntity({ ...entity, health: { ...h, currentHp } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Max HP</span>
          <BufferedNumberInput
            step={10}
            min={1}
            max={10000}
            disabled={readOnly}
            value={h.maxHp}
            onCommit={(maxHp) =>
              commitEntity({
                ...entity,
                health: { ...h, maxHp, currentHp: Math.min(h.currentHp, maxHp) },
              })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Armor</span>
          <BufferedNumberInput
            step={1}
            min={0}
            max={500}
            disabled={readOnly}
            value={h.armor}
            onCommit={(armor) => commitEntity({ ...entity, health: { ...h, armor } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Team</span>
          <select
            disabled={readOnly}
            value={h.teamId}
            onChange={(e) =>
              commitEntity({
                ...entity,
                health: { ...h, teamId: parseInt(e.target.value, 10) || 0 },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value={0}>Player (0)</option>
            <option value={1}>Enemy (1)</option>
            <option value={2}>Neutral (2)</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">On Death</span>
          <select
            disabled={readOnly}
            value={h.onDeathAction}
            onChange={(e) =>
              commitEntity({
                ...entity,
                health: { ...h, onDeathAction: e.target.value as 'Deactivate' | 'Destroy' | 'Respawn' },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Deactivate">Deactivate</option>
            <option value="Destroy">Destroy</option>
            <option value="Respawn">Respawn</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Regen/s</span>
          <BufferedNumberInput
            step={0.5}
            min={0}
            max={100}
            decimals={1}
            disabled={readOnly}
            value={h.regenPerSec}
            onCommit={(regenPerSec) => commitEntity({ ...entity, health: { ...h, regenPerSec } })}
          />
        </label>
      </div>
    </section>
  );
};

export const InventoryInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.inventory) return null;
  const inv = entity.inventory;
  return (
    <section className="p-3 space-y-2" data-testid="inspector-section-inventory">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={inv.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, inventory: { ...inv, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>
            Inventory ({inv.items.length}/{inv.capacity})
          </span>
        </label>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={readOnly}
            onClick={() =>
              commitEntity({
                ...entity,
                inventory: {
                  ...inv,
                  items: [
                    ...inv.items,
                    {
                      id: `item_${Date.now().toString(36)}`,
                      name: 'MedKit',
                      qty: 1,
                      stackMax: 5,
                      kind: 'Consumable',
                    },
                  ],
                },
              })
            }
            className="px-1.5 py-0.5 rounded bg-[#27272a] hover:bg-[#3f3f46] text-[10px] text-white"
          >
            + Item
          </button>
          <button
            type="button"
            disabled={readOnly}
            aria-label="Remove Inventory"
            onClick={() => removeComponent('inventory')}
            className="p-1 text-[#8b93a5] hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      {inv.items.map((item, idx) => (
        <div
          key={`${item.id}-${idx}`}
          className="flex items-center gap-1.5 text-[11px] bg-[#09090b] border border-white/10 rounded px-2 py-1"
        >
          <input
            type="text"
            disabled={readOnly}
            value={item.name}
            onChange={(e) => {
              const next = [...inv.items];
              next[idx] = { ...item, name: e.target.value };
              commitEntity({ ...entity, inventory: { ...inv, items: next } });
            }}
            className="flex-1 bg-transparent text-white min-w-0 focus:outline-none"
          />
          <span className="font-mono text-zinc-400">x{item.qty}</span>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              const next = inv.items.filter((_, j) => j !== idx);
              commitEntity({ ...entity, inventory: { ...inv, items: next } });
            }}
            className="text-zinc-500 hover:text-red-400"
          >
            ×
          </button>
        </div>
      ))}
    </section>
  );
};

export const InteractableInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.interactable) return null;
  const it = entity.interactable;
  return (
    <section className="p-3 space-y-2.5" data-testid="inspector-section-interactable">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={it.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, interactable: { ...it, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Interactable</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Interactable"
          onClick={() => removeComponent('interactable')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Action Kind</span>
          <select
            disabled={readOnly}
            value={it.kind}
            onChange={(e) =>
              commitEntity({
                ...entity,
                interactable: {
                  ...it,
                  kind: e.target.value as
                    | 'Pickup'
                    | 'Door'
                    | 'Dialogue'
                    | 'TriggerScene'
                    | 'Heal'
                    | 'Checkpoint',
                },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Pickup">Pickup</option>
            <option value="Heal">Heal</option>
            <option value="Dialogue">Dialogue</option>
            <option value="Door">Door</option>
            <option value="Checkpoint">Checkpoint</option>
            <option value="TriggerScene">TriggerScene</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Radius (m)</span>
          <BufferedNumberInput
            step={0.5}
            min={0.5}
            max={25}
            decimals={1}
            disabled={readOnly}
            value={it.range}
            onCommit={(range) => commitEntity({ ...entity, interactable: { ...it, range } })}
          />
        </label>
      </div>
      <label className="block space-y-1">
        <span className="block text-[11px] text-[#9aa3b5]">Prompt Text</span>
        <input
          type="text"
          disabled={readOnly}
          value={it.promptText}
          onChange={(e) =>
            commitEntity({ ...entity, interactable: { ...it, promptText: e.target.value } })
          }
          className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
        />
      </label>
      {it.kind === 'Dialogue' && (
        <label className="block space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Dialogue Text</span>
          <input
            type="text"
            disabled={readOnly}
            value={it.dialogueText ?? ''}
            onChange={(e) =>
              commitEntity({ ...entity, interactable: { ...it, dialogueText: e.target.value } })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          />
        </label>
      )}
      {it.kind === 'Heal' && (
        <label className="block space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Heal Amount</span>
          <BufferedNumberInput
            step={5}
            min={1}
            max={1000}
            disabled={readOnly}
            value={it.healAmount ?? 25}
            onCommit={(healAmount) =>
              commitEntity({ ...entity, interactable: { ...it, healAmount } })
            }
          />
        </label>
      )}
    </section>
  );
};

export const AiBrainInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.aiBrain) return null;
  const ai = entity.aiBrain;
  return (
    <section className="p-3 space-y-2.5" data-testid="inspector-section-aibrain">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={ai.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, aiBrain: { ...ai, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>AI Brain ({ai.alertState ?? 'Idle'})</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove AI Brain"
          onClick={() => removeComponent('aiBrain')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Behavior FSM</span>
          <select
            disabled={readOnly}
            value={ai.behaviorMode}
            onChange={(e) =>
              commitEntity({
                ...entity,
                aiBrain: {
                  ...ai,
                  behaviorMode: e.target.value as 'Patrol' | 'Guard' | 'ChaseAndAttack' | 'Flee',
                },
              })
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Guard">Guard</option>
            <option value="Patrol">Patrol</option>
            <option value="ChaseAndAttack">ChaseAndAttack</option>
            <option value="Flee">Flee</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Sight Range</span>
          <BufferedNumberInput
            step={1}
            min={1}
            max={100}
            disabled={readOnly}
            value={ai.sightRange}
            onCommit={(sightRange) => commitEntity({ ...entity, aiBrain: { ...ai, sightRange } })}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Attack Dmg</span>
          <BufferedNumberInput
            step={2}
            min={0}
            max={500}
            disabled={readOnly}
            value={ai.attackDamage}
            onCommit={(attackDamage) =>
              commitEntity({ ...entity, aiBrain: { ...ai, attackDamage } })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Sight FOV (deg)</span>
          <BufferedNumberInput
            step={5}
            min={20}
            max={360}
            disabled={readOnly}
            value={ai.sightFovDeg}
            onCommit={(sightFovDeg) =>
              commitEntity({ ...entity, aiBrain: { ...ai, sightFovDeg } })
            }
          />
        </label>
      </div>

      <div
        data-testid="ai-bt-debugger"
        className="rounded bg-[#09090b] border border-white/[0.08] p-2 space-y-1.5"
      >
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-semibold uppercase tracking-wider text-[#9aa3b5]">
            Behavior Tree &amp; Blackboard Live
          </span>
          <span className="font-mono text-[#38BDF8]">
            {Object.keys(ai.lastBtTrace ?? {}).length} nodes traced
          </span>
        </div>
        {ai.lastBtTrace && Object.keys(ai.lastBtTrace).length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {Object.entries(ai.lastBtTrace).map(([nodeId, status]) => (
              <span
                key={nodeId}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                  status === 'Success'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : status === 'Running'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                    : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                }`}
              >
                {nodeId}: {status}
              </span>
            ))}
          </div>
        ) : (
          <div className="text-[10px] text-[#7c8699]">
            Enter Play Mode to observe live node statuses (Running / Success / Failure).
          </div>
        )}
        {ai.blackboard && Object.keys(ai.blackboard).length > 0 && (
          <div className="pt-1 border-t border-white/[0.06] grid grid-cols-2 gap-1 text-[10px] font-mono text-[#cfd5e0]">
            {Object.entries(ai.blackboard).map(([k, v]) => (
              <div key={k} className="truncate">
                <span className="text-[#9aa3b5]">{k}:</span> {String(v)}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export const VisualScriptInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.visualScript) return null;
  const vs = entity.visualScript;
  return (
    <section className="p-3 space-y-2" data-testid="inspector-section-visualscript">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={vs.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, visualScript: { ...vs, enabled: e.target.checked } })
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Visual Script ({vs.graphName})</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Visual Script"
          onClick={() => removeComponent('visualScript')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="text-[11px] font-mono text-[#9aa3b5]">
        Graph attached · Edit nodes in Bottom Dock → Visual Script
      </div>
    </section>
  );
};
