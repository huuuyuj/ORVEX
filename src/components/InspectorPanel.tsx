import React, { useMemo, useState } from 'react';
import { Code2, Package, Sliders, Sun } from 'lucide-react';
import { sharedEngineCore } from '../engine/coreEngine';
import { useEntitySelector, useEnvironmentSelector, useSelectionSelector } from '../engine/editorStore';
import { createDefaultComponent, sanitizeEntityData } from '../engine/sceneOps';
import { ComponentKey, EntityData, EnvironmentSettings } from '../engine/types';
import {
  ADDABLE_COMPONENT_CANDIDATES,
  COMPONENT_INSPECTOR_REGISTRY,
  COMPONENT_KEY_ORDER,
} from './inspector/ComponentInspectorRegistry';
import { EnvironmentInspector } from './inspector/EnvironmentInspector';
import { ComponentInspectorContext, InspectorPanelProps } from './inspector/InspectorShared';
import { ScriptTabInspector } from './inspector/ScriptTabInspector';
import { TransformInspector } from './inspector/TransformAndMeshInspector';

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
  className = '',
}) => {
  const { selectedId: storeSelectedId } = useSelectionSelector();
  const targetEntityId = entityProp?.id ?? storeSelectedId ?? null;
  const storeEntity = useEntitySelector(targetEntityId);
  const storeEnv = useEnvironmentSelector();

  // Prefer live prop when provided in controlled tests, or granular store entity when synced
  const entity = storeEntity && entityProp && storeEntity.id === entityProp.id ? storeEntity : entityProp ?? storeEntity;
  const environment = storeEnv ?? environmentProp;

  const isCoreMode = isCoreModeProp ?? environment.renderMode === '3DCore';
  const [addKey, setAddKey] = useState<ComponentKey | ''>('');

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
      className={`w-80 shrink-0 unity-glass-panel rounded-lg flex flex-col min-h-0 overflow-hidden shadow-2xl ${className}`}
    >
      <div className="px-2.5 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2 select-none bg-zinc-950/60">
        <div className="w-full grid grid-cols-3 gap-0.5 bg-zinc-950/80 p-0.5 rounded-md border border-zinc-800">
          <button
            type="button"
            onClick={() => onChangeTab('entity')}
            className={`flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded transition-colors ${
              activeTab === 'entity'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Sliders className="w-3 h-3 text-blue-400" aria-hidden="true" />
            <span>Inspector</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('environment')}
            className={`flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded transition-colors ${
              activeTab === 'environment'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Sun className="w-3 h-3 text-amber-400" aria-hidden="true" />
            <span>World</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('script')}
            className={`flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded transition-colors ${
              activeTab === 'script'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Code2 className="w-3 h-3 text-emerald-400" aria-hidden="true" />
            <span>C#</span>
          </button>
        </div>
      </div>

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

          <TransformInspector {...inspectorCtx} />

          {COMPONENT_KEY_ORDER.map((compKey) => {
            if (!entity[compKey]) return null;
            const CompInspector = COMPONENT_INSPECTOR_REGISTRY[compKey];
            return <CompInspector key={compKey} {...inspectorCtx} />;
          })}

          {availableToAdd.length > 0 && (
            <section className="p-3">
              <div className="flex gap-1.5">
                <select
                  disabled={readOnly}
                  aria-label="Add Component"
                  value={addKey}
                  onChange={(e) => setAddKey(e.target.value as ComponentKey | '')}
                  className="flex-1 bg-[#09090b] border border-white/10 rounded px-2 py-1.5 text-xs text-white"
                >
                  <option value="">Select component...</option>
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
                  className="px-3 py-1.5 rounded bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-xs font-medium text-white whitespace-nowrap"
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
