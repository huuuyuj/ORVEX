import React from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { kelvinToRgb } from '../../engine/graphics/environment';
import { createDefaultComponent } from '../../engine/scene/sceneOps';
import {
  BufferedNumberInput,
  ComponentInspectorContext,
  hexToRgbFloat,
  rgbFloatToHex,
} from './InspectorShared';

export const CameraInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  allEntities,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.camera) return null;
  const cam = entity.camera;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={cam.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, camera: { ...cam, enabled: e.target.checked } }, 'camera')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Camera</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove Camera"
          onClick={() => removeComponent('camera')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
        <input
          type="checkbox"
          disabled={readOnly}
          checked={cam.primary}
          onChange={(e) =>
            commitEntity({ ...entity, camera: { ...cam, primary: e.target.checked } }, 'camera')
          }
          className="accent-[var(--orvex-accent,#3b82f6)]"
        />
        <span>Primary Runtime Camera</span>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">FOV</span>
          <BufferedNumberInput
            min={20}
            max={120}
            step={1}
            decimals={1}
            disabled={readOnly}
            ariaLabel="Camera FOV"
            value={cam.fov}
            onCommit={(fov) =>
              commitEntity({ ...entity, camera: { ...cam, fov } }, 'camera')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Follow Target</span>
          <select
            disabled={readOnly}
            value={cam.followTargetId ?? ''}
            onChange={(e) =>
              commitEntity(
                { ...entity, camera: { ...cam, followTargetId: e.target.value || null } },
                'camera',
              )
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-1.5 py-1 text-xs text-white"
          >
            <option value="">None (Static)</option>
            {allEntities
              .filter((c) => c.id !== entity.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
      </div>
    </section>
  );
};

export const DirectionalLightInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.directionalLight) return null;
  const dl = entity.directionalLight;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={dl.enabled}
            onChange={(e) =>
              commitEntity(
                { ...entity, directionalLight: { ...dl, enabled: e.target.checked } },
                'directionalLight',
              )
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>DirectionalLight</span>
        </label>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={readOnly}
            title="Reset DirectionalLight"
            onClick={() =>
              commitEntity(
                {
                  ...entity,
                  directionalLight: createDefaultComponent('directionalLight').directionalLight,
                },
                'directionalLight',
              )
            }
            className="p-1 text-[#8b93a5] hover:text-white disabled:opacity-40"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={readOnly}
            aria-label="Remove DirectionalLight"
            onClick={() => removeComponent('directionalLight')}
            className="p-1 text-[#8b93a5] hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
        <input
          type="checkbox"
          disabled={readOnly}
          aria-label="DirectionalLight Use Kelvin"
          checked={Boolean(dl.useKelvin)}
          onChange={(e) => {
            const useKelvin = e.target.checked;
            const kelvin = dl.kelvin ?? 5800;
            commitEntity(
              {
                ...entity,
                directionalLight: {
                  ...dl,
                  useKelvin,
                  kelvin,
                  color: useKelvin ? kelvinToRgb(kelvin) : dl.color,
                },
              },
              'directionalLight',
            );
          }}
          className="accent-[var(--orvex-accent,#3b82f6)]"
        />
        <span>Use Color Temperature (Kelvin)</span>
      </label>

      {dl.useKelvin && (
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[#9aa3b5]">
            <span>Temperature</span>
            <span className="font-mono tabular-nums">{Math.round(dl.kelvin ?? 5800)} K</span>
          </div>
          <input
            type="range"
            min={1800}
            max={12000}
            step={100}
            disabled={readOnly}
            aria-label="DirectionalLight Kelvin"
            value={dl.kelvin ?? 5800}
            onChange={(e) => {
              const kelvin = parseFloat(e.target.value);
              commitEntity(
                {
                  ...entity,
                  directionalLight: { ...dl, kelvin, color: kelvinToRgb(kelvin) },
                },
                'directionalLight',
              );
            }}
            className="w-full"
          />
        </label>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Color</span>
          <input
            type="color"
            disabled={readOnly}
            value={rgbFloatToHex(dl.color)}
            onChange={(e) =>
              commitEntity(
                {
                  ...entity,
                  directionalLight: { ...dl, useKelvin: false, color: hexToRgbFloat(e.target.value) },
                },
                'directionalLight',
              )
            }
            className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Intensity</span>
          <BufferedNumberInput
            step={0.1}
            min={0}
            max={12}
            decimals={2}
            disabled={readOnly}
            value={dl.intensity}
            onCommit={(intensity) =>
              commitEntity({ ...entity, directionalLight: { ...dl, intensity } }, 'directionalLight')
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2 items-center">
        <label className="flex items-center gap-1.5 text-xs text-[#cfd5e0]">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={dl.castShadows}
            onChange={(e) =>
              commitEntity(
                { ...entity, directionalLight: { ...dl, castShadows: e.target.checked } },
                'directionalLight',
              )
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Cast Shadows</span>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Softness</span>
          <BufferedNumberInput
            step={0.05}
            min={0}
            max={1}
            decimals={2}
            disabled={readOnly}
            value={dl.shadowSoftness ?? 0.16}
            onCommit={(shadowSoftness) =>
              commitEntity(
                { ...entity, directionalLight: { ...dl, shadowSoftness } },
                'directionalLight',
              )
            }
          />
        </label>
      </div>
    </section>
  );
};

export const PointLightInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.pointLight) return null;
  const pl = entity.pointLight;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={pl.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, pointLight: { ...pl, enabled: e.target.checked } }, 'pointLight')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>PointLight</span>
        </label>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={readOnly}
            title="Reset PointLight"
            onClick={() =>
              commitEntity(
                { ...entity, pointLight: createDefaultComponent('pointLight').pointLight },
                'pointLight',
              )
            }
            className="p-1 text-[#8b93a5] hover:text-white disabled:opacity-40"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={readOnly}
            aria-label="Remove PointLight"
            onClick={() => removeComponent('pointLight')}
            className="p-1 text-[#8b93a5] hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
        <input
          type="checkbox"
          disabled={readOnly}
          aria-label="PointLight Use Kelvin"
          checked={Boolean(pl.useKelvin)}
          onChange={(e) => {
            const useKelvin = e.target.checked;
            const kelvin = pl.kelvin ?? 4200;
            commitEntity(
              {
                ...entity,
                pointLight: {
                  ...pl,
                  useKelvin,
                  kelvin,
                  color: useKelvin ? kelvinToRgb(kelvin) : pl.color,
                },
              },
              'pointLight',
            );
          }}
          className="accent-[var(--orvex-accent,#3b82f6)]"
        />
        <span>Use Color Temperature (Kelvin)</span>
      </label>

      {pl.useKelvin && (
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[#9aa3b5]">
            <span>Temperature</span>
            <span className="font-mono tabular-nums">{Math.round(pl.kelvin ?? 4200)} K</span>
          </div>
          <input
            type="range"
            min={1800}
            max={12000}
            step={100}
            disabled={readOnly}
            aria-label="PointLight Kelvin"
            value={pl.kelvin ?? 4200}
            onChange={(e) => {
              const kelvin = parseFloat(e.target.value);
              commitEntity(
                { ...entity, pointLight: { ...pl, kelvin, color: kelvinToRgb(kelvin) } },
                'pointLight',
              );
            }}
            className="w-full"
          />
        </label>
      )}

      <div className="grid grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Color</span>
          <input
            type="color"
            disabled={readOnly}
            value={rgbFloatToHex(pl.color)}
            onChange={(e) =>
              commitEntity(
                {
                  ...entity,
                  pointLight: { ...pl, useKelvin: false, color: hexToRgbFloat(e.target.value) },
                },
                'pointLight',
              )
            }
            className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Intensity</span>
          <BufferedNumberInput
            step={0.2}
            min={0}
            max={60}
            decimals={2}
            disabled={readOnly}
            value={pl.intensity}
            onCommit={(intensity) =>
              commitEntity({ ...entity, pointLight: { ...pl, intensity } }, 'pointLight')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Range</span>
          <BufferedNumberInput
            step={0.5}
            min={0.5}
            max={120}
            decimals={1}
            disabled={readOnly}
            value={pl.range}
            onCommit={(range) =>
              commitEntity({ ...entity, pointLight: { ...pl, range } }, 'pointLight')
            }
          />
        </label>
      </div>
    </section>
  );
};

export const SpotLightInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.spotLight) return null;
  const sl = entity.spotLight;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={sl.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, spotLight: { ...sl, enabled: e.target.checked } }, 'spotLight')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>SpotLight</span>
        </label>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={readOnly}
            title="Reset SpotLight"
            onClick={() =>
              commitEntity(
                { ...entity, spotLight: createDefaultComponent('spotLight').spotLight },
                'spotLight',
              )
            }
            className="p-1 text-[#8b93a5] hover:text-white disabled:opacity-40"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={readOnly}
            aria-label="Remove SpotLight"
            onClick={() => removeComponent('spotLight')}
            className="p-1 text-[#8b93a5] hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-[#cfd5e0]">
        <input
          type="checkbox"
          disabled={readOnly}
          aria-label="SpotLight Use Kelvin"
          checked={Boolean(sl.useKelvin)}
          onChange={(e) => {
            const useKelvin = e.target.checked;
            const kelvin = sl.kelvin ?? 4800;
            commitEntity(
              {
                ...entity,
                spotLight: {
                  ...sl,
                  useKelvin,
                  kelvin,
                  color: useKelvin ? kelvinToRgb(kelvin) : sl.color,
                },
              },
              'spotLight',
            );
          }}
          className="accent-[var(--orvex-accent,#3b82f6)]"
        />
        <span>Use Color Temperature (Kelvin)</span>
      </label>

      {sl.useKelvin && (
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[#9aa3b5]">
            <span>Temperature</span>
            <span className="font-mono tabular-nums">{Math.round(sl.kelvin ?? 4800)} K</span>
          </div>
          <input
            type="range"
            min={1800}
            max={12000}
            step={100}
            disabled={readOnly}
            aria-label="SpotLight Kelvin"
            value={sl.kelvin ?? 4800}
            onChange={(e) => {
              const kelvin = parseFloat(e.target.value);
              commitEntity(
                { ...entity, spotLight: { ...sl, kelvin, color: kelvinToRgb(kelvin) } },
                'spotLight',
              );
            }}
            className="w-full"
          />
        </label>
      )}

      <div className="grid grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Color</span>
          <input
            type="color"
            disabled={readOnly}
            value={rgbFloatToHex(sl.color)}
            onChange={(e) =>
              commitEntity(
                {
                  ...entity,
                  spotLight: { ...sl, useKelvin: false, color: hexToRgbFloat(e.target.value) },
                },
                'spotLight',
              )
            }
            className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Intensity</span>
          <BufferedNumberInput
            step={0.2}
            min={0}
            max={80}
            decimals={2}
            disabled={readOnly}
            value={sl.intensity}
            onCommit={(intensity) =>
              commitEntity({ ...entity, spotLight: { ...sl, intensity } }, 'spotLight')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Range</span>
          <BufferedNumberInput
            step={0.5}
            min={0.5}
            max={120}
            decimals={1}
            disabled={readOnly}
            value={sl.range}
            onCommit={(range) =>
              commitEntity({ ...entity, spotLight: { ...sl, range } }, 'spotLight')
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Inner Cone (°)</span>
          <BufferedNumberInput
            step={1}
            min={1}
            max={80}
            decimals={0}
            disabled={readOnly}
            value={sl.innerConeDeg}
            onCommit={(innerConeDeg) =>
              commitEntity({ ...entity, spotLight: { ...sl, innerConeDeg } }, 'spotLight')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Outer Cone (°)</span>
          <BufferedNumberInput
            step={1}
            min={2}
            max={88}
            decimals={0}
            disabled={readOnly}
            value={sl.outerConeDeg}
            onCommit={(outerConeDeg) =>
              commitEntity({ ...entity, spotLight: { ...sl, outerConeDeg } }, 'spotLight')
            }
          />
        </label>
      </div>

      <div className="flex items-center gap-4 text-xs text-[#cfd5e0]">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={sl.castShadows}
            onChange={(e) =>
              commitEntity({ ...entity, spotLight: { ...sl, castShadows: e.target.checked } }, 'spotLight')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Cast Shadows</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={Boolean(sl.staticShadow)}
            onChange={(e) =>
              commitEntity(
                { ...entity, spotLight: { ...sl, staticShadow: e.target.checked } },
                'spotLight',
              )
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Static Cache</span>
        </label>
      </div>
    </section>
  );
};

export const LightProbeInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
}) => {
  if (!entity.lightProbe) return null;
  const lp = entity.lightProbe;
  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={lp.enabled}
            onChange={(e) =>
              commitEntity({ ...entity, lightProbe: { ...lp, enabled: e.target.checked } }, 'lightProbe')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>LightProbe (SH GI)</span>
        </label>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={readOnly}
            title="Reset LightProbe"
            onClick={() =>
              commitEntity(
                { ...entity, lightProbe: createDefaultComponent('lightProbe').lightProbe },
                'lightProbe',
              )
            }
            className="p-1 text-[#8b93a5] hover:text-white disabled:opacity-40"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={readOnly}
            aria-label="Remove LightProbe"
            onClick={() => removeComponent('lightProbe')}
            className="p-1 text-[#8b93a5] hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">GI Intensity</span>
          <BufferedNumberInput
            step={0.1}
            min={0}
            max={5}
            decimals={2}
            disabled={readOnly}
            value={lp.intensity}
            onCommit={(intensity) =>
              commitEntity({ ...entity, lightProbe: { ...lp, intensity } }, 'lightProbe')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Influence Range</span>
          <BufferedNumberInput
            step={1}
            min={1}
            max={120}
            decimals={1}
            disabled={readOnly}
            value={lp.range}
            onCommit={(range) =>
              commitEntity({ ...entity, lightProbe: { ...lp, range } }, 'lightProbe')
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Sky GI Tint</span>
          <input
            type="color"
            disabled={readOnly}
            value={rgbFloatToHex(lp.skyTint)}
            onChange={(e) =>
              commitEntity(
                { ...entity, lightProbe: { ...lp, skyTint: hexToRgbFloat(e.target.value) } },
                'lightProbe',
              )
            }
            className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Ground Bounce</span>
          <input
            type="color"
            disabled={readOnly}
            value={rgbFloatToHex(lp.groundTint)}
            onChange={(e) =>
              commitEntity(
                { ...entity, lightProbe: { ...lp, groundTint: hexToRgbFloat(e.target.value) } },
                'lightProbe',
              )
            }
            className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
          />
        </label>
      </div>
    </section>
  );
};
