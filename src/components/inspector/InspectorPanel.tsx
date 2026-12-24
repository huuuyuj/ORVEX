import React, { useMemo, useState } from 'react';
import { Code2, Lock, Package, Search, Sliders, Sun, Unlock, X } from 'lucide-react';
import { sharedEngineCore } from '../../engine/core/coreEngine';
import { useEntitySelector, useEnvironmentSelector, useSelectionSelector } from '../../engine/editor/editorStore';
import { createDefaultComponent, sanitizeEntityData } from '../../engine/scene/sceneOps';
import {
  AlignAxis,
  BatchEntityPatch,
  DEFAULT_ENGINE_LAYERS,
  alignEntities,
  applyBatchEntityPatch,
  computeMixedValue,
  distributeEntities,
} from '../../engine/systems/packs/studioWave1';
import { ComponentKey, EntityData, EnvironmentSettings, Vec4 } from '../../engine/core/types';
import {
  ADDABLE_COMPONENT_CANDIDATES,
  COMPONENT_INSPECTOR_REGISTRY,
  COMPONENT_KEY_ORDER,
} from './ComponentInspectorRegistry';
import { EnvironmentInspector } from './EnvironmentInspector';
import {
  ComponentInspectorContext,
  InspectorPanelProps,
  hexToRgbFloat,
  rgbFloatToHex,
} from './InspectorShared';
import { ScriptTabInspector } from './ScriptTabInspector';
import { TransformInspector } from './TransformAndMeshInspector';

export type { InspectorPanelProps };

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  entity: entityProp,
  allEntities,
  environment: environmentProp,
  isCoreMode: isCoreModeProp,
  runtimeTimeOfDayHours,
  readOnly,
  width,
  activeTab,
  onChangeTab,
  scripts,
  selectedScriptName,
  csharpRuntime,
  assetEntries = [],
  jumpToScriptLine,
  onOpenTimeline,
  onOpenLightingDebugger,
  onOpenCSharpWorkspace,
  onSelectScriptName,
  onSaveAndCompileScript,
  onUpdateEntity,
  onReparentEntity,
  onUpdateEnvironment,
  terrainBrush,
  onChangeTerrainBrush,
  onRevertPrefab,
  prefabOverrides,
  onApplyPrefabOverride,
  onRevertPrefabOverride,
  onCreatePrefabVariant,
  onBakeNavMesh,
  onBakeVoxelGi,
  onBakeLightmaps,
  onSpawnUiTemplate,
  selectedIds: selectedIdsProp,
  inspectorLockedEntityId = null,
  onToggleInspectorLock,
  onBatchTransformOffset,
  onUpdateScene,
  onToggleSolo,
  isSoloActive = false,
  className = '',
}) => {
  const { selectedId: storeSelectedId, selectedIds: storeSelectedIds } = useSelectionSelector();
  const effectiveSelectedIds = selectedIdsProp ?? storeSelectedIds;
  const targetEntityId = inspectorLockedEntityId ?? entityProp?.id ?? storeSelectedId ?? null;
  const storeEntity = useEntitySelector(targetEntityId);
  const storeEnv = useEnvironmentSelector();

  // Prefer locked entity or live prop when provided in controlled tests
  const lockedFallback = inspectorLockedEntityId
    ? allEntities.find((e) => e.id === inspectorLockedEntityId) ?? null
    : null;
  const entity =
    lockedFallback ??
    (storeEntity && entityProp && storeEntity.id === entityProp.id ? storeEntity : entityProp ?? storeEntity);
  const environment = storeEnv ?? environmentProp;

  const isCoreMode = isCoreModeProp ?? environment.renderMode === '3DCore';
  const [addKey, setAddKey] = useState<ComponentKey | ''>('');
  const [detailsQuery, setDetailsQuery] = useState('');

  const commitEntity = (next: EntityData) => {
    onUpdateEntity(sanitizeEntityData(next));
  };

  const commitEnv = (
    patchOrUpdater:
      | Partial<EnvironmentSettings>
      | ((prev: EnvironmentSettings) => EnvironmentSettings),
  ) => {
    onUpdateEnvironment(patchOrUpdater);
  };

  const modelAssets = useMemo(() => assetEntries.filter((a) => a.category === 'Model3D'), [assetEntries]);
  const textureAssets = useMemo(() => assetEntries.filter((a) => a.category === 'Texture'), [assetEntries]);
  const hdriAssets = useMemo(
    () => assetEntries.filter((a) => a.category === 'HDRI' || /\.(hdr|exr)$/i.test(a.path)),
    [assetEntries],
  );
  const videoAssets = useMemo(() => assetEntries.filter((a) => a.category === 'Video'), [assetEntries]);
  const audioAssets = useMemo(() => assetEntries.filter((a) => a.category === 'Audio'), [assetEntries]);

  const availableToAdd = entity ? ADDABLE_COMPONENT_CANDIDATES.filter((item) => !entity[item.key]) : [];

  const handleAddComponent = (key: ComponentKey) => {
    if (!entity) return;
    const patch = createDefaultComponent(key);
    commitEntity({ ...entity, ...patch });
    setAddKey('');
  };

  const removeComponent = (key: ComponentKey) => {
    if (!entity) return;
    const copy = { ...entity };
    delete copy[key];
    commitEntity(copy);
  };

  const inspectorCtx: ComponentInspectorContext | null = entity
    ? {
        entity,
        allEntities,
        readOnly,
        commitEntity: (next) => commitEntity(next),
        removeComponent,
        modelAssets,
        textureAssets,
        videoAssets,
        audioAssets,
        scripts,
        selectedScriptName,
        csharpRuntime,
        terrainBrush,
        onChangeTerrainBrush,
        onOpenTimeline,
        onOpenCSharpWorkspace,
        onSelectScriptName,
        onChangeTab,
        onBakeNavMesh,
        onBakeLightmaps,
        onSpawnUiTemplate,
      }
    : null;

  return (
    <aside
      data-testid="inspector-panel"
      data-ui-capture="true"
      onPointerDown={(e) => e.stopPropagation()}
      style={width ? { width: `${width}px` } : undefined}
      className={`w-80 shrink-0 bg-[#1e1e22] border-l border-white/[0.08] flex flex-col min-h-0 overflow-hidden ${className}`}
    >
      {/* UE5-style 28px Details Panel Header with Underline Tabs */}
      <div className="h-7 px-1 border-b border-white/[0.08] flex items-center gap-0.5 select-none bg-[#26262b] shrink-0">
        <button
          type="button"
          onClick={() => onChangeTab('entity')}
          style={
            activeTab === 'entity'
              ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
              : undefined
          }
          className={`flex-1 h-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'entity'
              ? 'text-white bg-white/[0.04]'
              : 'text-zinc-400 hover:text-zinc-100 border-transparent'
          }`}
        >
          <Sliders className="w-3 h-3 text-zinc-400" aria-hidden="true" />
          <span>Details</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeTab('environment')}
          style={
            activeTab === 'environment'
              ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
              : undefined
          }
          className={`flex-1 h-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'environment'
              ? 'text-white bg-white/[0.04]'
              : 'text-zinc-400 hover:text-zinc-100 border-transparent'
          }`}
        >
          <Sun className="w-3 h-3 text-zinc-400" aria-hidden="true" />
          <span>World</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeTab('script')}
          style={
            activeTab === 'script'
              ? { borderBottomColor: 'var(--orvex-accent, #0e76d8)' }
              : undefined
          }
          className={`flex-1 h-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'script'
              ? 'text-white bg-white/[0.04]'
              : 'text-zinc-400 hover:text-zinc-100 border-transparent'
          }`}
        >
          <Code2 className="w-3 h-3 text-zinc-400" aria-hidden="true" />
          <span>C#</span>
        </button>
      </div>

      {activeTab === 'entity' && entity && (
        <div className="px-2 py-1.5 bg-[#1b1b1f] border-b border-white/[0.06] shrink-0">
          <div className="flex items-center gap-1.5 h-6 px-2 rounded-[3px] bg-[#141417] border border-white/[0.09] focus-within:border-[var(--orvex-accent,#0e76d8)] transition-colors">
            <Search className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={detailsQuery}
              onChange={(e) => setDetailsQuery(e.target.value)}
              placeholder="Search Details..."
              aria-label="Search Details"
              className="w-full bg-transparent text-[11px] text-[#ececef] placeholder-zinc-500 focus:outline-none min-w-0"
            />
            {detailsQuery && (
              <button
                type="button"
                aria-label="Clear details search"
                onClick={() => setDetailsQuery('')}
                className="text-zinc-500 hover:text-white shrink-0"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {activeTab === 'script' ? (
        <ScriptTabInspector
          readOnly={readOnly}
          scripts={scripts}
          selectedScriptName={selectedScriptName}
          csharpRuntime={csharpRuntime}
          jumpToScriptLine={jumpToScriptLine}
          onSelectScriptName={onSelectScriptName}
          onSaveAndCompileScript={onSaveAndCompileScript}
        />
      ) : activeTab === 'environment' ? (
        <EnvironmentInspector
          environment={environment}
          isCoreMode={isCoreMode}
          runtimeTimeOfDayHours={runtimeTimeOfDayHours}
          readOnly={readOnly}
          hdriAssets={hdriAssets}
          commitEnv={commitEnv}
          onOpenLightingDebugger={onOpenLightingDebugger}
          onBakeVoxelGi={onBakeVoxelGi}
          onBakeLightmaps={onBakeLightmaps}
        />
      ) : !entity || !inspectorCtx ? (
        <div className="p-4 text-xs text-[#8b93a5]">
          Select an entity in Scene Hierarchy or click an object in the 3D Viewport to inspect and edit components.
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto divide-y divide-white/8">
          {/* Multi-Selection Batch Inspector (#12) */}
          {effectiveSelectedIds.length > 1 && (() => {
            const batchEntities = allEntities.filter((e) => effectiveSelectedIds.includes(e.id));
            const mrEntities = batchEntities.filter((e) => Boolean(e.meshRenderer));
            const activeMix = computeMixedValue(batchEntities.map((e) => e.active));
            const lockMix = computeMixedValue(batchEntities.map((e) => Boolean(e.lockedInViewport)));
            const tagMix = computeMixedValue(batchEntities.map((e) => e.tag));
            const layerMix = computeMixedValue(batchEntities.map((e) => e.layerIndex ?? 0));
            const castMix = computeMixedValue(mrEntities.map((e) => Boolean(e.meshRenderer?.castShadows)));
            const recvMix = computeMixedValue(mrEntities.map((e) => Boolean(e.meshRenderer?.receiveShadows)));
            const metMix = computeMixedValue(mrEntities.map((e) => e.meshRenderer?.metallic ?? 0));
            const roughMix = computeMixedValue(mrEntities.map((e) => e.meshRenderer?.roughness ?? 0.5));
            const albedoHexMix = computeMixedValue(
              mrEntities.map((e) => {
                const c = e.meshRenderer?.albedoColor ?? [1, 1, 1, 1];
                return rgbFloatToHex([c[0], c[1], c[2]]);
              }),
            );
            const commitBatch = (patch: BatchEntityPatch, label: string) => {
              if (readOnly || !onUpdateScene) return;
              onUpdateScene(
                (prev) => ({
                  ...prev,
                  entities: applyBatchEntityPatch(prev.entities, effectiveSelectedIds, patch),
                }),
                `Batch ${label} (${effectiveSelectedIds.length})`,
              );
            };
            const commitVecAxis = (
              field: 'position' | 'rotation' | 'scale',
              axis: 0 | 1 | 2,
              raw: string,
            ) => {
              const num = Number(raw);
              if (!Number.isFinite(num)) return;
              commitBatch({ [field]: { [axis]: num } }, `${field}.${['X', 'Y', 'Z'][axis]}`);
            };
            return (
              <section
                data-testid="multi-select-batch-inspector"
                className="p-2.5 bg-sky-500/10 border-b border-sky-500/25 space-y-2 text-[11px]"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-semibold text-sky-300 tabular-nums">
                    Multi-Edit ({effectiveSelectedIds.length} selected)
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {onToggleSolo && (
                      <button
                        type="button"
                        onClick={onToggleSolo}
                        className={`px-1.5 py-0.5 rounded border text-[10px] whitespace-nowrap shrink-0 ${
                          isSoloActive
                            ? 'bg-amber-600/30 border-amber-400/60 text-amber-200'
                            : 'bg-zinc-900 border-white/10 text-zinc-200 hover:bg-zinc-800'
                        }`}
                      >
                        {isSoloActive ? 'Exit Solo' : 'Solo'}
                      </button>
                    )}
                    {onBatchTransformOffset && !readOnly && (
                      <>
                        {(['X', 'Y', 'Z'] as const).map((ax, i) => (
                          <button
                            key={ax}
                            type="button"
                            onClick={() =>
                              onBatchTransformOffset(
                                i === 0 ? [1, 0, 0] : i === 1 ? [0, 1, 0] : [0, 0, 1],
                              )
                            }
                            className="px-1 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-[10px] font-mono text-zinc-200"
                          >
                            +1{ax}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </div>

                {onUpdateScene && (
                  <>
                    <div className="flex items-center gap-3 text-[10px] text-zinc-200">
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          disabled={readOnly}
                          checked={!activeMix.mixed && Boolean(activeMix.value)}
                          onChange={(e) => commitBatch({ active: e.target.checked }, 'active')}
                        />
                        <span>Active{activeMix.mixed ? ' (—)' : ''}</span>
                      </label>
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          disabled={readOnly}
                          checked={!lockMix.mixed && Boolean(lockMix.value)}
                          onChange={(e) => commitBatch({ lockedInViewport: e.target.checked }, 'lock')}
                        />
                        <span>Locked{lockMix.mixed ? ' (—)' : ''}</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        disabled={readOnly}
                        aria-label="Batch Tag"
                        placeholder={tagMix.mixed ? 'Tag: —' : 'Tag'}
                        defaultValue={tagMix.mixed ? '' : tagMix.value ?? ''}
                        onBlur={(e) => {
                          if (e.target.value !== '' || !tagMix.mixed) {
                            commitBatch({ tag: e.target.value }, 'tag');
                          }
                        }}
                        className="bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 text-[10px] text-white"
                      />
                      <select
                        aria-label="Batch Layer"
                        disabled={readOnly}
                        value={layerMix.mixed ? '' : String(layerMix.value ?? 0)}
                        onChange={(e) => {
                          if (e.target.value !== '') {
                            commitBatch({ layerIndex: Number(e.target.value) }, 'layer');
                          }
                        }}
                        className="bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 text-[10px] text-white"
                      >
                        {layerMix.mixed && <option value="">Layer: —</option>}
                        {DEFAULT_ENGINE_LAYERS.map((l) => (
                          <option key={l.index} value={String(l.index)}>
                            {l.index}: {l.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {(['position', 'rotation', 'scale'] as const).map((field) => (
                      <div key={field} className="grid grid-cols-4 gap-1 items-center">
                        <span className="text-[10px] text-zinc-400 capitalize">{field.slice(0, 3)}</span>
                        {([0, 1, 2] as const).map((axis) => {
                          const mix = computeMixedValue(
                            batchEntities.map((e) => Number(e.transform[field][axis].toFixed(3))),
                          );
                          return (
                            <input
                              key={`${field}-${axis}-${effectiveSelectedIds.join(',')}`}
                              type="number"
                              step={field === 'rotation' ? 1 : 0.1}
                              disabled={readOnly}
                              aria-label={`Batch ${field} ${['X', 'Y', 'Z'][axis]}`}
                              placeholder={mix.mixed ? '—' : ''}
                              defaultValue={mix.mixed ? '' : String(mix.value ?? '')}
                              onBlur={(e) => {
                                if (e.target.value !== '') commitVecAxis(field, axis, e.target.value);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && e.currentTarget.value !== '') {
                                  commitVecAxis(field, axis, e.currentTarget.value);
                                }
                              }}
                              className="bg-zinc-950 border border-white/10 rounded px-1 py-0.5 text-[10px] font-mono tabular-nums text-white"
                            />
                          );
                        })}
                      </div>
                    ))}

                    {mrEntities.length > 0 && (
                      <div className="pt-1.5 border-t border-white/10 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] text-zinc-300">
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              disabled={readOnly}
                              checked={!castMix.mixed && Boolean(castMix.value)}
                              onChange={(e) => commitBatch({ castShadows: e.target.checked }, 'castShadows')}
                            />
                            <span>Cast{castMix.mixed ? ' (—)' : ''}</span>
                          </label>
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              disabled={readOnly}
                              checked={!recvMix.mixed && Boolean(recvMix.value)}
                              onChange={(e) => commitBatch({ receiveShadows: e.target.checked }, 'receiveShadows')}
                            />
                            <span>Recv{recvMix.mixed ? ' (—)' : ''}</span>
                          </label>
                          <input
                            type="color"
                            disabled={readOnly}
                            aria-label="Batch Albedo Color"
                            value={albedoHexMix.mixed ? '#808080' : albedoHexMix.value ?? '#ffffff'}
                            onChange={(e) => {
                              const [r, g, b] = hexToRgbFloat(e.target.value);
                              commitBatch({ albedoColor: [r, g, b, 1] as Vec4 }, 'albedo');
                            }}
                            className="w-6 h-4 bg-transparent border border-white/10 rounded cursor-pointer"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={1}
                            step={0.05}
                            disabled={readOnly}
                            aria-label="Batch Metallic"
                            placeholder={metMix.mixed ? 'Metal: —' : 'Metal'}
                            defaultValue={metMix.mixed ? '' : String(metMix.value ?? 0)}
                            onBlur={(e) => {
                              if (e.target.value !== '') commitBatch({ metallic: Number(e.target.value) }, 'metallic');
                            }}
                            className="bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums"
                          />
                          <input
                            type="number"
                            min={0}
                            max={1}
                            step={0.05}
                            disabled={readOnly}
                            aria-label="Batch Roughness"
                            placeholder={roughMix.mixed ? 'Rough: —' : 'Rough'}
                            defaultValue={roughMix.mixed ? '' : String(roughMix.value ?? 0.5)}
                            onBlur={(e) => {
                              if (e.target.value !== '') commitBatch({ roughness: Number(e.target.value) }, 'roughness');
                            }}
                            className="bg-zinc-950 border border-white/10 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1 pt-1">
                      {([0, 1, 2] as AlignAxis[]).map((ax) => (
                        <button
                          key={`align-${ax}`}
                          type="button"
                          disabled={readOnly}
                          onClick={() =>
                            onUpdateScene(
                              (prev) => ({
                                ...prev,
                                entities: alignEntities(prev.entities, effectiveSelectedIds, ax, 'center'),
                              }),
                              `Align Center ${['X', 'Y', 'Z'][ax]}`,
                            )
                          }
                          className="px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-[9px] font-mono"
                        >
                          Align {['X', 'Y', 'Z'][ax]}
                        </button>
                      ))}
                      {effectiveSelectedIds.length >= 3 &&
                        ([0, 1, 2] as AlignAxis[]).map((ax) => (
                          <button
                            key={`dist-${ax}`}
                            type="button"
                            disabled={readOnly}
                            onClick={() =>
                              onUpdateScene(
                                (prev) => ({
                                  ...prev,
                                  entities: distributeEntities(prev.entities, effectiveSelectedIds, ax),
                                }),
                                `Distribute ${['X', 'Y', 'Z'][ax]}`,
                              )
                            }
                            className="px-1.5 py-0.5 rounded bg-sky-700/40 hover:bg-sky-600/50 border border-sky-500/40 text-[9px] font-mono text-sky-100"
                          >
                            Dist {['X', 'Y', 'Z'][ax]}
                          </button>
                        ))}
                    </div>
                  </>
                )}
              </section>
            );
          })()}

          {/* Entity Header */}
          <section className="p-3 space-y-2.5">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                aria-label="Entity Active"
                disabled={readOnly}
                checked={entity.active}
                onChange={(e) => commitEntity({ ...entity, active: e.target.checked })}
                className="accent-[var(--orvex-accent,#3b82f6)]"
              />
              <input
                type="text"
                aria-label="Entity Name"
                disabled={readOnly}
                value={entity.name}
                onChange={(e) => commitEntity({ ...entity, name: e.target.value })}
                className="flex-1 bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-medium text-white focus:outline-none focus:border-[#3b82f6]"
              />
              {onToggleInspectorLock && (
                <button
                  type="button"
                  title={inspectorLockedEntityId ? 'Unlock Inspector Target' : 'Lock Inspector to Current Entity'}
                  aria-label="Toggle Inspector Lock"
                  onClick={() =>
                    onToggleInspectorLock(inspectorLockedEntityId ? null : entity.id)
                  }
                  className={`p-1.5 rounded border transition-colors shrink-0 ${
                    inspectorLockedEntityId
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                      : 'bg-[#09090b] border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  {inspectorLockedEntityId ? (
                    <Lock className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <Unlock className="w-3 h-3" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Tag</span>
                <input
                  type="text"
                  disabled={readOnly}
                  value={entity.tag}
                  onChange={(e) => commitEntity({ ...entity, tag: e.target.value })}
                  className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs text-white focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Parent</span>
                <select
                  disabled={readOnly}
                  aria-label="Parent Entity"
                  value={entity.parentId ?? ''}
                  onChange={(e) => onReparentEntity(entity.id, e.target.value || null)}
                  className="w-full bg-[#09090b] border border-white/10 rounded-sm px-2 py-1 text-xs text-white focus:outline-none"
                >
                  <option value="">None (Root)</option>
                  {allEntities
                    .filter((candidate) => candidate.id !== entity.id)
                    .map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            {entity.prefabRef && (
              <div
                data-testid="prefab-instance-banner"
                className="space-y-1.5 px-2 py-1.5 rounded-sm bg-[#27272a] border border-[#38BDF8]/30 text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Package className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
                    <span className="text-[#E6EBF5] font-mono truncate">
                      {entity.prefabRef.variantOfGuid ? 'Variant: ' : 'Prefab: '}
                      {entity.prefabRef.prefabName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {onCreatePrefabVariant && (
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => onCreatePrefabVariant(entity.id)}
                        title="Create Prefab Variant from current overrides"
                        className="px-1.5 py-0.5 rounded-sm bg-[#18181b] hover:bg-white/10 border border-white/10 text-[10px] text-emerald-300 disabled:opacity-40"
                      >
                        +Variant
                      </button>
                    )}
                    {onRevertPrefab && (
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => onRevertPrefab(entity.id)}
                        className="px-2 py-0.5 rounded-sm bg-[#18181b] hover:bg-white/10 border border-white/10 text-[10px] text-[#38BDF8] disabled:opacity-40"
                      >
                        Revert All
                      </button>
                    )}
                  </div>
                </div>
                {prefabOverrides && prefabOverrides.length > 0 && (
                  <div
                    data-testid="prefab-overrides-list"
                    className="space-y-1 pt-1 border-t border-white/10 max-h-28 overflow-y-auto"
                  >
                    <div className="text-[10px] text-sky-300/80 font-mono">
                      Overrides ({prefabOverrides.length})
                    </div>
                    {prefabOverrides.map((ov, idx) => (
                      <div
                        key={`${ov.targetSourceEntityId}:${ov.path}:${idx}`}
                        className="flex items-center justify-between gap-1.5 bg-zinc-950/70 px-1.5 py-0.5 rounded-sm text-[10px]"
                      >
                        <span className="font-mono text-zinc-300 truncate" title={ov.path}>
                          {ov.path}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {onApplyPrefabOverride && (
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => onApplyPrefabOverride(entity.id, ov)}
                              className="px-1.5 py-0.5 rounded-sm bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-500/30 text-emerald-300 disabled:opacity-40"
                            >
                              Apply
                            </button>
                          )}
                          {onRevertPrefabOverride && (
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => onRevertPrefabOverride(entity.id, ov)}
                              className="px-1.5 py-0.5 rounded-sm bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-amber-300 disabled:opacity-40"
                            >
                              Revert
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/[0.05]">
              <label className="space-y-1">
                <span className="block text-[11px] text-[#9aa3b5]">Streaming Group</span>
                <input
                  type="text"
                  disabled={readOnly}
                  placeholder="Default"
                  value={entity.streamingGroup ?? ''}
                  onChange={(e) => commitEntity({ ...entity, streamingGroup: e.target.value })}
                  className="w-full bg-[#09090b] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-[#cfd5e0] pt-5">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={Boolean(entity.alwaysLoaded)}
                  onChange={(e) => commitEntity({ ...entity, alwaysLoaded: e.target.checked })}
                  className="accent-[var(--orvex-accent,#3b82f6)]"
                />
                <span>Always Loaded</span>
              </label>
            </div>

            {(() => {
              const issues = sharedEngineCore.components.validateEntity(entity);
              if (issues.length === 0) return null;
              return (
                <div
                  data-testid="inspector-dep-warnings"
                  className="px-2 py-1.5 rounded bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-200 space-y-0.5"
                >
                  {issues.map((iss, idx) => (
                    <div key={idx}>
                      {iss.componentKey}: {iss.message} ({iss.severity})
                    </div>
                  ))}
                </div>
              );
            })()}
          </section>

          {(!detailsQuery.trim() || 'transform position rotation scale'.includes(detailsQuery.trim().toLowerCase())) && (
            <TransformInspector {...inspectorCtx} />
          )}

          {COMPONENT_KEY_ORDER.map((compKey) => {
            if (!entity[compKey]) return null;
            const q = detailsQuery.trim().toLowerCase();
            if (q && !compKey.toLowerCase().includes(q)) return null;
            const CompInspector = COMPONENT_INSPECTOR_REGISTRY[compKey];
            return <CompInspector key={compKey} {...inspectorCtx} />;
          })}

          {availableToAdd.length > 0 && (
            <section className="p-2.5 bg-[#1a1a1e]">
              <div className="flex gap-1.5">
                <select
                  disabled={readOnly}
                  aria-label="Add Component"
                  value={addKey}
                  onChange={(e) => setAddKey(e.target.value as ComponentKey | '')}
                  className="flex-1 h-[26px] bg-[#141417] border border-white/[0.09] rounded-[3px] px-2 text-[11px] text-[#ececef]"
                >
                  <option value="">Add component...</option>
                  {availableToAdd.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={readOnly || !addKey}
                  onClick={() => addKey && handleAddComponent(addKey)}
                  style={{ backgroundColor: 'var(--orvex-accent, #0e76d8)' }}
                  className="px-3 h-[26px] rounded-[3px] hover:brightness-110 disabled:opacity-35 text-[11px] font-semibold text-white whitespace-nowrap transition-all"
                >
                  + Add
                </button>
              </div>
            </section>
          )}
        </div>
      )}
    </aside>
  );
};
