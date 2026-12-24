import React from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { CollapsibleRibbon } from '../layout/StudioPrimitives';
import {
  MATERIAL_PRESETS,
  applyMaterialPresetToMeshRenderer,
  findMaterialPreset,
} from '../../engine/graphics/materialPresets';
import {
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  TERRAIN_SPLAT_LAYER_NAMES,
  TerrainBrushMode,
  TerrainSplatLayer,
  createInitialTerrainExtraSplatmap,
  createInitialTerrainHeightmap,
  createInitialTerrainHoles,
  createInitialTerrainSplatmap,
} from '../../engine/world/terrainBrush';
import { FoliageKind, PrimitiveMeshType, Vec4 } from '../../engine/core/types';
import {
  BufferedNumberInput,
  ComponentInspectorContext,
  Vec3Input,
  hexToRgbFloat,
  rgbFloatToHex,
} from './InspectorShared';

export const TransformInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
}) => (
  <CollapsibleRibbon
    title="Transform"
    defaultOpen
    trailing={
      <button
        type="button"
        disabled={readOnly}
        title="Reset Transform"
        onClick={() =>
          commitEntity({
            ...entity,
            transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
          })
        }
        className="w-5 h-5 flex items-center justify-center rounded-[3px] hover:bg-white/[0.1] text-zinc-400 hover:text-white disabled:opacity-35 transition-colors"
      >
        <RotateCcw className="w-3 h-3" aria-hidden="true" />
      </button>
    }
  >
    <Vec3Input
      label="Location"
      value={entity.transform.position}
      disabled={readOnly}
      step={0.1}
      onChange={(position) =>
        commitEntity({ ...entity, transform: { ...entity.transform, position } })
      }
    />
    <Vec3Input
      label="Rotation"
      value={entity.transform.rotation}
      disabled={readOnly}
      step={1}
      onChange={(rotation) =>
        commitEntity({ ...entity, transform: { ...entity.transform, rotation } })
      }
    />
    <Vec3Input
      label="Scale"
      value={entity.transform.scale}
      disabled={readOnly}
      step={0.1}
      min={0.01}
      onChange={(scale) =>
        commitEntity({ ...entity, transform: { ...entity.transform, scale } })
      }
    />
  </CollapsibleRibbon>
);

export const MeshRendererInspector: React.FC<ComponentInspectorContext> = ({
  entity,
  readOnly,
  commitEntity,
  removeComponent,
  modelAssets,
  textureAssets,
  videoAssets,
  terrainBrush,
  onChangeTerrainBrush,
}) => {
  if (!entity.meshRenderer) return null;
  const mr = entity.meshRenderer;

  return (
    <section className="p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={mr.enabled}
            onChange={(e) =>
              commitEntity({
                ...entity,
                meshRenderer: { ...mr, enabled: e.target.checked },
              }, 'meshRenderer')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>MeshRenderer</span>
        </label>
        <button
          type="button"
          disabled={readOnly}
          aria-label="Remove MeshRenderer"
          onClick={() => removeComponent('meshRenderer')}
          className="p-1 text-[#8b93a5] hover:text-red-400"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Primitive</span>
          <select
            disabled={readOnly}
            aria-label="Mesh Type"
            value={mr.meshType}
            onChange={(e) =>
              commitEntity({
                ...entity,
                meshRenderer: {
                  ...mr,
                  meshType: e.target.value as PrimitiveMeshType,
                },
              }, 'meshRenderer')
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="Cube">Cube</option>
            <option value="Sphere">Sphere</option>
            <option value="Plane">Plane</option>
            <option value="Cylinder">Cylinder</option>
            <option value="Capsule">Capsule</option>
            <option value="Terrain">Terrain</option>
            <option value="WaterPlane">WaterPlane</option>
            <option value="ClothBanner">ClothBanner</option>
            <option value="ImportedMesh">ImportedMesh</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Albedo Color</span>
          <input
            type="color"
            disabled={readOnly}
            aria-label="Albedo Color"
            value={rgbFloatToHex([mr.albedoColor[0], mr.albedoColor[1], mr.albedoColor[2]])}
            onChange={(e) => {
              const [r, g, b] = hexToRgbFloat(e.target.value);
              const nextColor: Vec4 = [r, g, b, mr.albedoColor[3]];
              commitEntity({
                ...entity,
                meshRenderer: { ...mr, albedoColor: nextColor },
              }, 'meshRenderer');
            }}
            className="w-full h-7 bg-[#09090b] border border-white/10 rounded cursor-pointer"
          />
        </label>
      </div>

      {/* Curated PBR Material Library */}
      <div className="rounded border border-white/[0.07] bg-[#18181b] p-2 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[#cbd3e1]">Material Library</span>
          {mr.materialPresetId && (
            <span className="text-[10px] font-mono text-[#3b82f6] truncate">
              {findMaterialPreset(mr.materialPresetId)?.name}
            </span>
          )}
        </div>
        <select
          disabled={readOnly}
          aria-label="Material Preset"
          data-testid="material-preset-select"
          value={mr.materialPresetId ?? ''}
          onChange={(e) => {
            const nextId = e.target.value;
            if (!nextId) {
              commitEntity({
                ...entity,
                meshRenderer: { ...mr, materialPresetId: undefined },
              }, 'meshRenderer');
              return;
            }
            const preset = findMaterialPreset(nextId);
            if (preset) {
              commitEntity({
                ...entity,
                meshRenderer: applyMaterialPresetToMeshRenderer(mr, preset.id),
              }, 'meshRenderer');
            }
          }}
          className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white"
        >
          <option value="">Custom Material</option>
          {MATERIAL_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.category})
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-1 pt-0.5">
          {MATERIAL_PRESETS.map((preset) => {
            const active = mr.materialPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={readOnly}
                title={`${preset.name} (${preset.category})`}
                data-testid={`mat-swatch-${preset.id}`}
                onClick={() =>
                  commitEntity({
                    ...entity,
                    meshRenderer: applyMaterialPresetToMeshRenderer(mr, preset.id),
                  }, 'meshRenderer')
                }
                className={`w-5 h-5 rounded border transition-transform ${
                  active ? 'border-white scale-110' : 'border-white/20 hover:scale-105'
                }`}
                style={{
                  background: `radial-gradient(circle at 30% 28%, rgba(255,255,255,0.45) 0%, ${rgbFloatToHex([preset.albedoColor[0], preset.albedoColor[1], preset.albedoColor[2]])} 62%, #09090b 100%)`,
                }}
              />
            );
          })}
        </div>
      </div>

      {mr.shaderGraph && (
        <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#3b82f6]/10 border border-[#3b82f6]/30 text-[11px]">
          <span className="text-[#ffd6c2] truncate">
            Live Shader: {mr.shaderGraph.name}
          </span>
          <button
            type="button"
            disabled={readOnly}
            onClick={() =>
              commitEntity({
                ...entity,
                meshRenderer: {
                  ...mr,
                  shaderGraph: undefined,
                  shaderGraphName: undefined,
                },
              }, 'meshRenderer')
            }
            className="text-[10px] text-[#3b82f6] hover:text-white underline shrink-0"
          >
            Detach
          </button>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Metallic</span>
          <BufferedNumberInput
            min={0}
            max={1}
            step={0.05}
            decimals={2}
            disabled={readOnly}
            ariaLabel="Metallic"
            value={mr.metallic}
            onCommit={(metallic) =>
              commitEntity({
                ...entity,
                meshRenderer: { ...mr, metallic },
              }, 'meshRenderer')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Roughness</span>
          <BufferedNumberInput
            min={0.08}
            max={1}
            step={0.05}
            decimals={2}
            disabled={readOnly}
            ariaLabel="Roughness"
            value={mr.roughness}
            onCommit={(roughness) =>
              commitEntity({
                ...entity,
                meshRenderer: { ...mr, roughness },
              }, 'meshRenderer')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Clearcoat</span>
          <BufferedNumberInput
            min={0}
            max={1}
            step={0.05}
            decimals={2}
            disabled={readOnly}
            ariaLabel="Clearcoat"
            value={mr.clearcoat ?? 0}
            onCommit={(clearcoat) =>
              commitEntity({
                ...entity,
                meshRenderer: { ...mr, clearcoat },
              }, 'meshRenderer')
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Normal Str</span>
          <BufferedNumberInput
            min={0}
            max={2.5}
            step={0.1}
            decimals={2}
            disabled={readOnly}
            ariaLabel="Normal Strength"
            value={mr.normalStrength ?? 1.0}
            onCommit={(normalStrength) =>
              commitEntity({
                ...entity,
                meshRenderer: { ...mr, normalStrength },
              }, 'meshRenderer')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Tile U</span>
          <BufferedNumberInput
            min={0.25}
            max={16}
            step={0.5}
            decimals={2}
            disabled={readOnly}
            ariaLabel="Tile U"
            value={mr.textureTiling?.[0] ?? 1}
            onCommit={(tx) =>
              commitEntity({
                ...entity,
                meshRenderer: {
                  ...mr,
                  textureTiling: [tx, mr.textureTiling?.[1] ?? 1],
                },
              }, 'meshRenderer')
            }
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">Tile V</span>
          <BufferedNumberInput
            min={0.25}
            max={16}
            step={0.5}
            decimals={2}
            disabled={readOnly}
            ariaLabel="Tile V"
            value={mr.textureTiling?.[1] ?? 1}
            onCommit={(ty) =>
              commitEntity({
                ...entity,
                meshRenderer: {
                  ...mr,
                  textureTiling: [mr.textureTiling?.[0] ?? 1, ty],
                },
              }, 'meshRenderer')
            }
          />
        </label>
      </div>

      <div className="flex items-center gap-4 text-xs text-[#cfd5e0]">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={mr.castShadows}
            onChange={(e) =>
              commitEntity({
                ...entity,
                meshRenderer: { ...mr, castShadows: e.target.checked },
              }, 'meshRenderer')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Cast Shadows</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={mr.receiveShadows}
            onChange={(e) =>
              commitEntity({
                ...entity,
                meshRenderer: { ...mr, receiveShadows: e.target.checked },
              }, 'meshRenderer')
            }
            className="accent-[var(--orvex-accent,#3b82f6)]"
          />
          <span>Receive Shadows</span>
        </label>
      </div>

      {mr.meshType === 'ImportedMesh' && (
        <label className="block space-y-1">
          <span className="block text-[11px] text-[#9aa3b5]">3D Model Asset</span>
          <select
            disabled={readOnly}
            value={mr.meshAssetPath ?? ''}
            onChange={(e) =>
              commitEntity({
                ...entity,
                meshRenderer: {
                  ...mr,
                  meshAssetPath: e.target.value,
                },
              }, 'meshRenderer')
            }
            className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
          >
            <option value="">-- Select 3D Asset --</option>
            {modelAssets.map((a) => (
              <option key={a.path} value={a.path}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {mr.meshType === 'Terrain' && terrainBrush && onChangeTerrainBrush && (
        <div
          data-testid="terrain-sculpt-panel"
          className="rounded-sm border border-white/[0.08] bg-[#09090b] p-2.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
              <input
                type="checkbox"
                disabled={readOnly}
                data-testid="terrain-sculpt-toggle"
                checked={terrainBrush.enabled}
                onChange={(e) => onChangeTerrainBrush({ enabled: e.target.checked })}
                className="accent-[var(--orvex-accent,#3b82f6)]"
              />
              <span>Terrain Brush Tools</span>
            </label>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => {
                const freshH = createInitialTerrainHeightmap(TERRAIN_SEG_X, TERRAIN_SEG_Z);
                commitEntity({
                  ...entity,
                  meshRenderer: {
                    ...mr,
                    heightmapData: freshH,
                    heightmapWidth: TERRAIN_SEG_X + 1,
                    heightmapDepth: TERRAIN_SEG_Z + 1,
                    splatmapWeights: createInitialTerrainSplatmap(
                      freshH,
                      TERRAIN_SEG_X,
                      TERRAIN_SEG_Z,
                    ),
                    splatmapWeightsExtra: createInitialTerrainExtraSplatmap(
                      TERRAIN_SEG_X,
                      TERRAIN_SEG_Z,
                    ),
                    terrainHoles: createInitialTerrainHoles(
                      TERRAIN_SEG_X,
                      TERRAIN_SEG_Z,
                    ),
                    foliageInstances: [],
                  },
                }, 'meshRenderer');
              }}
              className="px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-white/10 border border-white/[0.08] text-[10px] text-[#cbd3e1]"
            >
              Reset Terrain
            </button>
          </div>

          <div className="space-y-1">
            <span className="block text-[9px] uppercase tracking-wider text-[#64748B]">
              Height Sculpt &amp; Erosion
            </span>
            <div className="grid grid-cols-3 gap-1">
              {(['Raise', 'Lower', 'Smooth', 'Flatten', 'Noise', 'Erosion'] as TerrainBrushMode[]).map(
                (mode) => (
                  <button
                    key={mode}
                    type="button"
                    disabled={readOnly}
                    onClick={() => onChangeTerrainBrush({ enabled: true, mode })}
                    className={`px-1 py-1 rounded-sm text-[10px] font-medium border ${
                      terrainBrush.mode === mode
                        ? 'bg-[#3b82f6] text-white border-transparent'
                        : 'bg-[#27272a] text-[#9aa3b5] border-white/[0.08] hover:text-white'
                    }`}
                  >
                    {mode}
                  </button>
                ),
              )}
            </div>
          </div>

          <div className="space-y-1">
            <span className="block text-[9px] uppercase tracking-wider text-[#64748B]">
              Splatmap, Holes, Biome &amp; Roads
            </span>
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { mode: 'PaintSplat', label: 'Splat' },
                  { mode: 'PaintHole', label: 'Carve Hole' },
                  { mode: 'FillHole', label: 'Fill Hole' },
                  { mode: 'SplineRoad', label: 'Road Stamp' },
                  { mode: 'ScatterFoliage', label: '+ Foliage' },
                  { mode: 'BiomeScatter', label: 'Biome Auto' },
                  { mode: 'EraseFoliage', label: '- Foliage' },
                ] as const
              ).map((item) => (
                <button
                  key={item.mode}
                  type="button"
                  disabled={readOnly}
                  onClick={() => onChangeTerrainBrush({ enabled: true, mode: item.mode })}
                  className={`px-1 py-1 rounded-sm text-[10px] font-medium border ${
                    terrainBrush.mode === item.mode
                      ? 'bg-[#38BDF8] text-[#09090b] font-semibold border-transparent'
                      : 'bg-[#27272a] text-[#9aa3b5] border-white/[0.08] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {terrainBrush.mode === 'PaintSplat' && (
            <div className="grid grid-cols-4 gap-1">
              {TERRAIN_SPLAT_LAYER_NAMES.map((label, idx) => {
                const layer = idx as TerrainSplatLayer;
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={readOnly}
                    onClick={() => onChangeTerrainBrush({ splatLayer: layer })}
                    className={`px-1 py-1 rounded-sm text-[10px] border ${
                      terrainBrush.splatLayer === layer
                        ? 'bg-[#27272a] text-[#38BDF8] border-[#38BDF8]/60'
                        : 'bg-[#18181b] text-[#94A3B8] border-white/[0.08]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {(terrainBrush.mode === 'ScatterFoliage' ||
            terrainBrush.mode === 'EraseFoliage') && (
            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5">
                <span className="block text-[10px] text-[#8b93a5]">Foliage Kind</span>
                <select
                  disabled={readOnly}
                  value={terrainBrush.foliageKind}
                  onChange={(e) =>
                    onChangeTerrainBrush({ foliageKind: e.target.value as FoliageKind })
                  }
                  className="w-full bg-[#27272a] border border-white/10 rounded-sm px-1.5 py-1 text-[10px] text-white"
                >
                  <option value="PineTree">Pine Tree</option>
                  <option value="GrassTuft">Grass Tuft</option>
                  <option value="Boulder">Boulder</option>
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="block text-[10px] text-[#8b93a5]">
                  Density ({mr.foliageInstances?.length ?? 0} inst)
                </span>
                <BufferedNumberInput
                  step={1}
                  min={1}
                  max={12}
                  decimals={0}
                  disabled={readOnly}
                  value={terrainBrush.foliageDensity}
                  onCommit={(foliageDensity) => onChangeTerrainBrush({ foliageDensity })}
                />
              </label>
            </div>
          )}

          <div className="grid grid-cols-3 gap-1.5">
            <label className="space-y-0.5">
              <span className="block text-[10px] text-[#8b93a5]">Radius</span>
              <BufferedNumberInput
                step={0.02}
                min={0.04}
                max={0.45}
                decimals={2}
                disabled={readOnly}
                value={terrainBrush.radius}
                onCommit={(radius) => onChangeTerrainBrush({ radius })}
              />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] text-[#8b93a5]">Strength</span>
              <BufferedNumberInput
                step={0.05}
                min={0.05}
                max={2.0}
                decimals={2}
                disabled={readOnly}
                value={terrainBrush.strength}
                onCommit={(strength) => onChangeTerrainBrush({ strength })}
              />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] text-[#8b93a5]">Flatten Y</span>
              <BufferedNumberInput
                step={0.1}
                min={-1}
                max={5}
                decimals={2}
                disabled={readOnly || terrainBrush.mode !== 'Flatten'}
                value={terrainBrush.flattenHeight}
                onCommit={(flattenHeight) => onChangeTerrainBrush({ flattenHeight })}
              />
            </label>
          </div>
        </div>
      )}

      {(textureAssets.length > 0 || videoAssets.length > 0) && (
        <details className="rounded border border-white/[0.06] bg-[#18181b] p-2 space-y-2">
          <summary className="cursor-pointer text-[11px] font-medium text-[#cbd3e1]">
            PBR Texture & Video Maps
          </summary>
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            {(
              [
                { key: 'albedoTexturePath', label: 'Albedo Map', list: textureAssets },
                { key: 'normalMapPath', label: 'Normal Map', list: textureAssets },
                { key: 'roughnessMapPath', label: 'Roughness Map', list: textureAssets },
                { key: 'metallicMapPath', label: 'Metallic Map', list: textureAssets },
                { key: 'aoMapPath', label: 'AO Map', list: textureAssets },
                { key: 'emissiveMapPath', label: 'Emissive Map', list: textureAssets },
                { key: 'videoTexturePath', label: 'Video Map', list: videoAssets },
              ] as const
            ).map((slot) => (
              <label key={slot.key} className="space-y-0.5">
                <span className="block text-[10px] text-[#8b93a5]">{slot.label}</span>
                <select
                  disabled={readOnly}
                  value={(mr[slot.key] as string | undefined) ?? ''}
                  onChange={(e) =>
                    commitEntity({
                      ...entity,
                      meshRenderer: {
                        ...mr,
                        [slot.key]: e.target.value || undefined,
                      },
                    }, 'meshRenderer')
                  }
                  className="w-full bg-[#09090b] border border-white/10 rounded px-1.5 py-1 text-[10px] font-mono text-white"
                >
                  <option value="">None</option>
                  {slot.list.map((a) => (
                    <option key={a.path} value={a.path}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </details>
      )}
    </section>
  );
};
