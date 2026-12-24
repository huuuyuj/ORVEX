import React from 'react';
import { Sparkles, Trash2 } from 'lucide-react';
import {
  BodyType,
  ColliderShape,
  JointType,
  ParticleBlendMode,
  ParticleEmitterShape,
} from '../../engine/core/types';
import {
  BufferedNumberInput,
  ComponentInspectorContext,
  hexToRgbFloat,
  rgbFloatToHex,
} from './InspectorShared';

export const RigidbodyInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.rigidbody) return null;
  const rb = entity.rigidbody;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={rb.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, rigidbody: { ...rb, enabled: e.target.checked } }, 'rigidbody')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Rigidbody</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Rigidbody"
          onClick={() => removeComponent('rigidbody')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Body</span>
          <select
            disabled={readOnly}
            value={rb.bodyType}
            onChange={(e) =>
              commitEntity(
                { ...entity, rigidbody: { ...rb, bodyType: e.target.value as BodyType } },
                'rigidbody',
              )
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-1.5 py-1 text-xs text-white"
          >
            <option value="Static">Static</option>
            <option value="Dynamic">Dynamic</option>
            <option value="Kinematic">Kinematic</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Mass</span>
          <BufferedNumberInput
            step={0.1}
            min={0.01}
            max={10000}
            decimals={2}
            disabled={readOnly}
            ariaLabel="Mass"
            value={rb.mass}
            onCommit={(mass) => commitEntity({ ...entity, rigidbody: { ...rb, mass } }, 'rigidbody')}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Drag</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={50}
            decimals={2}
            disabled={readOnly}
            ariaLabel="Drag"
            value={rb.drag}
            onCommit={(drag) => commitEntity({ ...entity, rigidbody: { ...rb, drag } }, 'rigidbody')}
          />
        </label>
      </div>
      <div className="flex items-center gap-4 text-xs text-[#cfd5e0]">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={rb.useGravity}
            onChange={(e) =>
              commitEntity({ ...entity, rigidbody: { ...rb, useGravity: e.target.checked } }, 'rigidbody')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Gravity</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(rb.useBuoyancy)}
            onChange={(e) =>
              commitEntity({ ...entity, rigidbody: { ...rb, useBuoyancy: e.target.checked } }, 'rigidbody')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Buoyancy</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(rb.destructible)}
            onChange={(e) =>
              commitEntity(
                {
                  ...entity,
                  rigidbody: {
                    ...rb,
                    destructible: e.target.checked,
                    fractureShardCount: rb.fractureShardCount ?? 8,
                    fractureImpulseThreshold: rb.fractureImpulseThreshold ?? 12,
                  },
                },
                'rigidbody',
              )
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Destructible</span>
        </label>
      </div>
      {rb.destructible && (
        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/[0.06]">
          <label className="space-y-1">
            <span className="block text-[10px] text-[#9aa3b5]">Voronoi Shards</span>
            <BufferedNumberInput
              step={1}
              min={3}
              max={24}
              decimals={0}
              disabled={readOnly}
              value={rb.fractureShardCount ?? 8}
              onCommit={(fractureShardCount) =>
                commitEntity({ ...entity, rigidbody: { ...rb, fractureShardCount } }, 'rigidbody')
              }
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] text-[#9aa3b5]">Break Impulse</span>
            <BufferedNumberInput
              step={1}
              min={2}
              max={100}
              decimals={1}
              disabled={readOnly}
              value={rb.fractureImpulseThreshold ?? 12}
              onCommit={(fractureImpulseThreshold) =>
                commitEntity({ ...entity, rigidbody: { ...rb, fractureImpulseThreshold } }, 'rigidbody')
              }
            />
          </label>
        </div>
      )}
    </section>
  );
};

export const ColliderInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.collider) return null;
  const col = entity.collider;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white">Collider</span>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Collider"
          onClick={() => removeComponent('collider')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2 items-end">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Shape</span>
          <select
            disabled={readOnly}
            value={col.shape}
            onChange={(e) =>
              commitEntity(
                { ...entity, collider: { ...col, shape: e.target.value as ColliderShape } },
                'collider',
              )
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-1.5 py-1 text-xs text-white"
          >
            <option value="Box">Box</option>
            <option value="Sphere">Sphere</option>
            <option value="Capsule">Capsule</option>
            <option value="Mesh">Mesh</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Bounce</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            title="Bounciness / Restitution"
            value={col.material?.restitution ?? 0.35}
            onCommit={(restitution) =>
              commitEntity(
                {
                  ...entity,
                  collider: {
                    ...col,
                    material: {
                      dynamicFriction: col.material?.dynamicFriction ?? 0.45,
                      staticFriction: col.material?.staticFriction ?? 0.55,
                      restitution,
                    },
                  },
                },
                'collider',
              )
            }
          />
        </label>
        <label className="flex items-center gap-1.5 pb-1 text-xs text-[#cfd5e0]">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={col.isTrigger}
            onChange={(e) =>
              commitEntity({ ...entity, collider: { ...col, isTrigger: e.target.checked } }, 'collider')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Trigger</span>
        </label>
      </div>
    </section>
  );
};

export const JointInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  allEntities,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.joint) return null;
  const j = entity.joint;
  const axis = j.axis ?? [0, 1, 0];
  return (
    <section className="p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white">Joint</span>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => removeComponent('joint')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Type</span>
          <select
            disabled={readOnly}
            value={j.jointType}
            onChange={(e) =>
              commitEntity({ ...entity, joint: { ...j, jointType: e.target.value as JointType } }, 'joint')
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Distance">Distance</option>
            <option value="Spring">Spring</option>
            <option value="Hinge">Hinge</option>
            <option value="Fixed">Fixed</option>
            <option value="BallSocket">BallSocket</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Connected</span>
          <select
            disabled={readOnly}
            value={j.connectedEntityId ?? ''}
            onChange={(e) =>
              commitEntity(
                { ...entity, joint: { ...j, connectedEntityId: e.target.value || null } },
                'joint',
              )
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="">World Anchor</option>
            {allEntities
              .filter((other) => other.id !== entity.id)
              .map((other) => (
                <option key={other.id} value={other.id}>
                  {other.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Rest Len</span>
          <BufferedNumberInput
            step={0.2}
            min={0.1}
            max={50}
            decimals={2}
            disabled={readOnly}
            value={j.restLength}
            onCommit={(restLength) => commitEntity({ ...entity, joint: { ...j, restLength } }, 'joint')}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Stiffness</span>
          <BufferedNumberInput
            step={5}
            min={0}
            max={500}
            decimals={1}
            disabled={readOnly}
            value={j.stiffness}
            onCommit={(stiffness) => commitEntity({ ...entity, joint: { ...j, stiffness } }, 'joint')}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Break Force</span>
          <BufferedNumberInput
            step={5}
            min={0}
            max={10000}
            decimals={1}
            disabled={readOnly}
            value={j.breakForce ?? 0}
            onCommit={(breakForce) => commitEntity({ ...entity, joint: { ...j, breakForce } }, 'joint')}
          />
        </label>
      </div>
      {j.jointType === 'Hinge' && (
        <div className="pt-1.5 border-t border-white/[0.06] space-y-2">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] text-[#9aa3b5] uppercase tracking-wider">Hinge Axis &amp; Limits</span>
            <div className="flex items-center gap-1">
              {([
                ['X', [1, 0, 0]],
                ['Y', [0, 1, 0]],
                ['Z', [0, 0, 1]],
              ] as const).map(([label, vec]) => {
                const active = Math.abs(axis[0] - vec[0]) < 0.1 && Math.abs(axis[1] - vec[1]) < 0.1 && Math.abs(axis[2] - vec[2]) < 0.1;
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      commitEntity({ ...entity, joint: { ...j, axis: [...vec] } }, 'joint')
                    }
                    className={`px-1.5 py-0.5 text-[10px] rounded border ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-[#09090b] border-white/10 text-[#9aa3b5] hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="space-y-0.5">
              <span className="block text-[10px] text-[#9aa3b5]">Min Angle °</span>
              <BufferedNumberInput
                step={5}
                min={-180}
                max={0}
                decimals={0}
                disabled={readOnly}
                value={j.minAngleDeg ?? -90}
                onCommit={(minAngleDeg) =>
                  commitEntity({ ...entity, joint: { ...j, minAngleDeg } }, 'joint')
                }
              />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] text-[#9aa3b5]">Max Angle °</span>
              <BufferedNumberInput
                step={5}
                min={0}
                max={180}
                decimals={0}
                disabled={readOnly}
                value={j.maxAngleDeg ?? 90}
                onCommit={(maxAngleDeg) =>
                  commitEntity({ ...entity, joint: { ...j, maxAngleDeg } }, 'joint')
                }
              />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] text-[#9aa3b5]">Motor Vel (rad/s)</span>
              <BufferedNumberInput
                step={0.5}
                min={-30}
                max={30}
                decimals={1}
                disabled={readOnly}
                value={j.motorTargetVelocity ?? 0}
                onCommit={(motorTargetVelocity) =>
                  commitEntity({ ...entity, joint: { ...j, motorTargetVelocity } }, 'joint')
                }
              />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] text-[#9aa3b5]">Motor Force</span>
              <BufferedNumberInput
                step={5}
                min={0}
                max={500}
                decimals={0}
                disabled={readOnly}
                value={j.motorMaxForce ?? 25}
                onCommit={(motorMaxForce) =>
                  commitEntity({ ...entity, joint: { ...j, motorMaxForce } }, 'joint')
                }
              />
            </label>
          </div>
        </div>
      )}
    </section>
  );
};

export const ClothInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.cloth) return null;
  const c = entity.cloth;
  return (
    <section className="p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white">Cloth Simulation</span>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => removeComponent('cloth')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Wind Scale</span>
          <BufferedNumberInput
            step={0.1}
            min={0}
            max={4}
            decimals={2}
            disabled={readOnly}
            value={c.windScale}
            onCommit={(windScale) => commitEntity({ ...entity, cloth: { ...c, windScale } }, 'cloth')}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Stiffness</span>
          <BufferedNumberInput
            step={0.05}
            min={0.1}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={c.stiffness}
            onCommit={(stiffness) => commitEntity({ ...entity, cloth: { ...c, stiffness } }, 'cloth')}
          />
        </label>
      </div>
    </section>
  );
};

export const ParticleEmitterInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  allEntities,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.particleEmitter) return null;
  const pe = entity.particleEmitter;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#FB923C]" aria-hidden="true" />
          <span>ParticleEmitter</span>
        </span>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove ParticleEmitter"
          onClick={() => removeComponent('particleEmitter')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Emitter Shape</span>
          <select
            disabled={readOnly}
            value={pe.shape ?? 'Cone'}
            onChange={(e) =>
              commitEntity(
                { ...entity, particleEmitter: { ...pe, shape: e.target.value as ParticleEmitterShape } },
                'particleEmitter',
              )
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
          >
            <option value="Cone">Cone</option>
            <option value="Sphere">Sphere</option>
            <option value="Box">Box</option>
            <option value="Mesh">Mesh Surface</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Blend Mode</span>
          <select
            disabled={readOnly}
            value={pe.blendMode ?? 'Additive'}
            onChange={(e) =>
              commitEntity(
                { ...entity, particleEmitter: { ...pe, blendMode: e.target.value as ParticleBlendMode } },
                'particleEmitter',
              )
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
          >
            <option value="Additive">Additive (Glow)</option>
            <option value="Normal">Normal (Alpha)</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Rate /s</span>
          <BufferedNumberInput
            step={2}
            min={0}
            max={500}
            decimals={0}
            disabled={readOnly}
            value={pe.emissionRate}
            onCommit={(emissionRate) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, emissionRate } }, 'particleEmitter')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Burst</span>
          <BufferedNumberInput
            step={5}
            min={0}
            max={500}
            decimals={0}
            disabled={readOnly}
            value={pe.burstCount ?? 0}
            onCommit={(burstCount) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, burstCount } }, 'particleEmitter')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Max Count</span>
          <BufferedNumberInput
            step={10}
            min={10}
            max={2000}
            decimals={0}
            disabled={readOnly}
            value={pe.maxParticles}
            onCommit={(maxParticles) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, maxParticles } }, 'particleEmitter')
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Speed</span>
          <BufferedNumberInput
            step={0.2}
            min={0}
            max={50}
            decimals={2}
            disabled={readOnly}
            value={pe.startSpeed}
            onCommit={(startSpeed) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, startSpeed } }, 'particleEmitter')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Lifetime (s)</span>
          <BufferedNumberInput
            step={0.1}
            min={0.1}
            max={15}
            decimals={2}
            disabled={readOnly}
            value={pe.lifetime}
            onCommit={(lifetime) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, lifetime } }, 'particleEmitter')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Spread °</span>
          <BufferedNumberInput
            step={5}
            min={0}
            max={180}
            decimals={0}
            disabled={readOnly}
            value={pe.spreadDeg ?? 28}
            onCommit={(spreadDeg) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, spreadDeg } }, 'particleEmitter')
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Start Size</span>
          <BufferedNumberInput
            step={0.02}
            min={0.01}
            max={5}
            decimals={2}
            disabled={readOnly}
            value={pe.startSize}
            onCommit={(startSize) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, startSize } }, 'particleEmitter')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">End Size</span>
          <BufferedNumberInput
            step={0.02}
            min={0}
            max={5}
            decimals={2}
            disabled={readOnly}
            value={pe.endSize ?? 0.03}
            onCommit={(endSize) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, endSize } }, 'particleEmitter')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Gravity</span>
          <BufferedNumberInput
            step={0.1}
            min={-5}
            max={5}
            decimals={2}
            disabled={readOnly}
            value={pe.gravityScale}
            onCommit={(gravityScale) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, gravityScale } }, 'particleEmitter')
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex items-center justify-between gap-2 bg-[#09090b] border border-white/[0.08] rounded-sm px-2 py-1">
          <span className="text-[11px] text-[#9aa3b5]">Start Color</span>
          <input
            type="color"
            disabled={readOnly}
            value={rgbFloatToHex([pe.startColor[0], pe.startColor[1], pe.startColor[2]])}
            onChange={(e) => {
              const [r, g, b] = hexToRgbFloat(e.target.value);
              commitEntity(
                {
                  ...entity,
                  particleEmitter: { ...pe, startColor: [r, g, b, pe.startColor[3] ?? 1] },
                },
                'particleEmitter',
              );
            }}
            className="w-6 h-5 bg-transparent border-0 cursor-pointer"
          />
        </label>
        <label className="flex items-center justify-between gap-2 bg-[#09090b] border border-white/[0.08] rounded-sm px-2 py-1">
          <span className="text-[11px] text-[#9aa3b5]">End Color</span>
          <input
            type="color"
            disabled={readOnly}
            value={rgbFloatToHex([
              (pe.endColor ?? pe.startColor)[0],
              (pe.endColor ?? pe.startColor)[1],
              (pe.endColor ?? pe.startColor)[2],
            ])}
            onChange={(e) => {
              const [r, g, b] = hexToRgbFloat(e.target.value);
              const prevEnd = pe.endColor ?? [r, g, b, 0];
              commitEntity(
                {
                  ...entity,
                  particleEmitter: { ...pe, endColor: [r, g, b, prevEnd[3] ?? 0] },
                },
                'particleEmitter',
              );
            }}
            className="w-6 h-5 bg-transparent border-0 cursor-pointer"
          />
        </label>
      </div>

      <div className="flex items-center gap-4 text-xs text-[#cfd5e0]">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={pe.playing !== false}
            onChange={(e) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, playing: e.target.checked } }, 'particleEmitter')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Playing</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={pe.loop !== false}
            onChange={(e) =>
              commitEntity({ ...entity, particleEmitter: { ...pe, loop: e.target.checked } }, 'particleEmitter')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Loop</span>
        </label>
      </div>

      <div className="pt-2 border-t border-white/[0.06] space-y-2">
        <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#9aa3b5]">
          VFX Turbulence, Collisions &amp; Trails
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          <label className="space-y-0.5">
            <span className="block text-[10px] text-[#9aa3b5]">Turbulence</span>
            <BufferedNumberInput
              step={0.1}
              min={0}
              max={15}
              decimals={2}
              disabled={readOnly}
              value={pe.turbulenceStrength ?? 0}
              onCommit={(turbulenceStrength) =>
                commitEntity({ ...entity, particleEmitter: { ...pe, turbulenceStrength } }, 'particleEmitter')
              }
            />
          </label>
          <label className="space-y-0.5">
            <span className="block text-[10px] text-[#9aa3b5]">Turb. Freq</span>
            <BufferedNumberInput
              step={0.1}
              min={0.1}
              max={10}
              decimals={2}
              disabled={readOnly}
              value={pe.turbulenceFrequency ?? 1.2}
              onCommit={(turbulenceFrequency) =>
                commitEntity({ ...entity, particleEmitter: { ...pe, turbulenceFrequency } }, 'particleEmitter')
              }
            />
          </label>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-[#cfd5e0]">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={Boolean(pe.collisionEnabled)}
              onChange={(e) =>
                commitEntity(
                  {
                    ...entity,
                    particleEmitter: {
                      ...pe,
                      collisionEnabled: e.target.checked,
                      collisionBounce: pe.collisionBounce ?? 0.45,
                    },
                  },
                  'particleEmitter',
                )
              }
              className="accent-[var(--orvex-accent,#3b82f6)]"
            />
            <span>World Collision</span>
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={Boolean(pe.trailEnabled)}
              onChange={(e) =>
                commitEntity(
                  {
                    ...entity,
                    particleEmitter: {
                      ...pe,
                      trailEnabled: e.target.checked,
                      trailLength: pe.trailLength ?? 8,
                    },
                  },
                  'particleEmitter',
                )
              }
              className="accent-[var(--orvex-accent,#3b82f6)]"
            />
            <span>Trails</span>
          </label>
        </div>
        <label className="block space-y-1">
          <span className="block text-[10px] text-[#9aa3b5]">Death Sub-Emitter</span>
          <select
            disabled={readOnly}
            value={pe.subEmitterOnDeathEntityId ?? ''}
            onChange={(e) =>
              commitEntity(
                {
                  ...entity,
                  particleEmitter: { ...pe, subEmitterOnDeathEntityId: e.target.value || null },
                },
                'particleEmitter',
              )
            }
            className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white"
          >
            <option value="">None</option>
            {allEntities
              .filter((other) => other.id !== entity.id && other.particleEmitter)
              .map((other) => (
                <option key={other.id} value={other.id}>
                  {other.name}
                </option>
              ))}
          </select>
        </label>
      </div>
    </section>
  );
};
