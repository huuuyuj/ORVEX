import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  Eye,
  EyeOff,
  Flame,
  Flashlight,
  Globe,
  Layers,
  Lightbulb,
  Mountain,
  Package,
  Plus,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import { EntityCreationPreset } from '../engine/sceneOps';
import { CollaboratorPeer, EntityData } from '../engine/types';

interface HierarchyPanelProps {
  entities: EntityData[];
  selectedId: string | null;
  selectedIds?: string[];
  remotePeers?: CollaboratorPeer[];
  localClientId?: string;
  readOnly: boolean;
  width?: number;
  className?: string;
  onSelect: (id: string | null, additive?: boolean) => void;
  onCreate: (preset: EntityCreationPreset, parentId?: string | null) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onToggleActive?: (id: string, active: boolean) => void;
  onSavePrefab?: (id: string) => void;
}

const CREATE_GROUPS: Array<{
  title: string;
  items: Array<{ preset: EntityCreationPreset; label: string }>;
}> = [
  {
    title: 'Primitives',
    items: [
      { preset: 'Plane', label: 'Plane' },
      { preset: 'Cube', label: 'Cube' },
      { preset: 'Sphere', label: 'Sphere' },
      { preset: 'Capsule', label: 'Capsule' },
      { preset: 'Cylinder', label: 'Cylinder' },
    ],
  },
  {
    title: 'World & FX',
    items: [
      { preset: 'Terrain', label: 'Terrain' },
      { preset: 'WaterPlane', label: 'Ocean Water' },
      { preset: 'ClothBanner', label: 'Cloth Banner' },
      { preset: 'SoftBody', label: 'Soft Body Mesh' },
      { preset: 'Vehicle', label: '4-Wheel Vehicle' },
      { preset: 'Decal', label: 'Projected Decal' },
      { preset: 'ParticleSystem', label: 'Particle System' },
      { preset: 'ReverbZone', label: 'Audio Reverb Zone' },
      { preset: 'NavAgent', label: 'NavMesh Agent' },
    ],
  },
  {
    title: 'UI & HUD',
    items: [
      { preset: 'UICanvas', label: 'HUD Canvas' },
      { preset: 'UIButton', label: 'UI Button' },
      { preset: 'UIText', label: 'UI Text' },
      { preset: 'UIProgressBar', label: 'UI Progress Bar' },
    ],
  },
  {
    title: 'Gameplay & AI',
    items: [
      { preset: 'GuardNPC', label: 'Guard NPC (AI)' },
      { preset: 'HealthPickup', label: 'Health Pickup' },
      { preset: 'ChestTrigger', label: 'Chest Interactable' },
    ],
  },
  {
    title: 'Lighting & Scene',
    items: [
      { preset: 'PointLight', label: 'Point Light' },
      { preset: 'SpotLight', label: 'Spot Light' },
      { preset: 'LightProbe', label: 'Light Probe (GI)' },
      { preset: 'DirectionalLight', label: 'Directional Sun' },
      { preset: 'Camera', label: 'Camera' },
      { preset: 'Empty', label: 'Empty Entity' },
    ],
  },
];

interface FlatRow {
  entity: EntityData;
  depth: number;
  hasChildren: boolean;
  isCollapsed: boolean;
}

const ROW_HEIGHT = 28;
const OVERSCAN = 8;

export const HierarchyPanel: React.FC<HierarchyPanelProps> = ({
  entities,
  selectedId,
  selectedIds = [],
  remotePeers = [],
  localClientId,
  readOnly,
  width,
  className = '',
  onSelect,
  onCreate,
  onDuplicate,
  onDelete,
  onToggleActive,
  onSavePrefab,
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [filterText, setFilterText] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(480);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportH(Math.max(120, entry.contentRect.height));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const peersByEntityId = useMemo(() => {
    const map = new Map<string, CollaboratorPeer[]>();
    for (const peer of remotePeers) {
      if (!peer.selectedEntityId || peer.clientId === localClientId) continue;
      const list = map.get(peer.selectedEntityId);
      if (list) list.push(peer);
      else map.set(peer.selectedEntityId, [peer]);
    }
    return map;
  }, [remotePeers, localClientId]);

  const toggleExpand = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const getEntityIcon = (entity: EntityData) => {
    if (entity.prefabRef) return <Package className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />;
    if (entity.uiCanvas || entity.uiElement) return <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />;
    if (entity.navMeshAgent) return <Compass className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />;
    if (entity.camera) return <Camera className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />;
    if (entity.directionalLight) return <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />;
    if (entity.spotLight) return <Flashlight className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />;
    if (entity.pointLight) return <Lightbulb className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />;
    if (entity.lightProbe) return <Globe className="w-3.5 h-3.5 text-indigo-400 shrink-0" aria-hidden="true" />;
    if (entity.particleEmitter) return <Flame className="w-3.5 h-3.5 text-orange-400 shrink-0" aria-hidden="true" />;
    if (entity.audioReverbZone) return <AudioWaveform className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />;
    if (entity.meshRenderer?.meshType === 'WaterPlane') {
      return <Waves className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />;
    }
    if (entity.meshRenderer?.meshType === 'Terrain') {
      return <Mountain className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />;
    }
    if (entity.meshRenderer?.meshType === 'ClothBanner') {
      return <Wind className="w-3.5 h-3.5 text-violet-400 shrink-0" aria-hidden="true" />;
    }
    if (!entity.meshRenderer) {
      return <Sparkles className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />;
    }
    return <Box className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--orvex-accent, #3b82f6)' }} aria-hidden="true" />;
  };

  const normalizedFilter = filterText.trim().toLowerCase();

  const flatRows = useMemo<FlatRow[]>(() => {
    if (normalizedFilter) {
      return entities
        .filter((e) => e.name.toLowerCase().includes(normalizedFilter))
        .map((entity) => ({
          entity,
          depth: 0,
          hasChildren: false,
          isCollapsed: false,
        }));
    }

    const byParent = new Map<string | null, EntityData[]>();
    const idSet = new Set(entities.map((e) => e.id));
    for (const ent of entities) {
      const key = ent.parentId && idSet.has(ent.parentId) ? ent.parentId : null;
      const list = byParent.get(key);
      if (list) list.push(ent);
      else byParent.set(key, [ent]);
    }

    const out: FlatRow[] = [];
    const visited = new Set<string>();
    const walk = (parentId: string | null, depth: number) => {
      const children = byParent.get(parentId);
      if (!children) return;
      for (const ent of children) {
        if (visited.has(ent.id)) continue;
        visited.add(ent.id);
        const hasChildren = (byParent.get(ent.id)?.length ?? 0) > 0;
        const isCollapsed = Boolean(collapsed[ent.id]);
        out.push({ entity: ent, depth, hasChildren, isCollapsed });
        if (hasChildren && !isCollapsed) {
          walk(ent.id, depth + 1);
        }
      }
    };
    walk(null, 0);
    return out;
  }, [entities, normalizedFilter, collapsed]);

  const useVirtualization = flatRows.length > 40;
  const startIdx = useVirtualization
    ? Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
    : 0;
  const endIdx = useVirtualization
    ? Math.min(flatRows.length, Math.ceil((scrollTop + viewportH) / ROW_HEIGHT) + OVERSCAN)
    : flatRows.length;
  const visibleRows = flatRows.slice(startIdx, endIdx);
  const topPad = useVirtualization ? startIdx * ROW_HEIGHT : 0;
  const bottomPad = useVirtualization ? Math.max(0, (flatRows.length - endIdx) * ROW_HEIGHT) : 0;

  return (
    <aside
      data-testid="hierarchy-panel"
      data-ui-capture="true"
      onPointerDown={(e) => e.stopPropagation()}
      style={width ? { width: `${width}px` } : undefined}
      className={`w-60 shrink-0 unity-glass-panel rounded-lg flex flex-col min-h-0 select-none overflow-hidden ${className}`}
    >
      {/* Unity-style Hierarchy Header */}
      <div className="px-3 py-2 border-b border-zinc-800/80 bg-zinc-950/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <h2 className="text-xs font-semibold text-zinc-100 truncate">Hierarchy</h2>
          <span className="text-[11px] font-mono tabular-nums text-zinc-500">
            {entities.length}
          </span>
        </div>

        <div className="relative shrink-0" ref={menuRef} data-ui-capture="true">
          <button
            type="button"
            disabled={readOnly}
            aria-label="Create Entity Menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
            style={{ backgroundColor: 'var(--orvex-accent, #3b82f6)' }}
            className="flex items-center gap-1 px-2 py-0.5 rounded hover:brightness-110 disabled:opacity-40 text-[11px] font-semibold text-white transition-all whitespace-nowrap shrink-0"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>Create</span>
            <ChevronDown className="w-3 h-3 opacity-80" aria-hidden="true" />
          </button>

          {menuOpen && !readOnly && (
            <div className="absolute right-0 top-full mt-1 w-48 rounded-md bg-zinc-900 border border-zinc-700/80 shadow-2xl py-1.5 z-50 max-h-96 overflow-y-auto">
              {CREATE_GROUPS.map((group, gi) => (
                <div key={group.title} className={gi > 0 ? 'mt-1 pt-1 border-t border-zinc-800' : ''}>
                  <div className="px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    {group.title}
                  </div>
                  {group.items.map((item) => (
                    <button
                      key={item.preset}
                      type="button"
                      onClick={() => {
                        onCreate(item.preset);
                        setMenuOpen(false);
                      }}
                      className="w-full px-2.5 py-1 text-left text-xs text-zinc-200 hover:bg-zinc-800 hover:text-white flex items-center justify-between"
                    >
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Filter & Quick Spawn Row */}
      <div className="p-2 space-y-1.5 border-b border-zinc-800/80 shrink-0">
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-zinc-950/90 border border-zinc-800 focus-within:border-blue-500/70">
          <Search className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
          <input
            type="text"
            placeholder="Search hierarchy..."
            aria-label="Filter entities"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="w-full bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none min-w-0"
          />
          {filterText && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => setFilterText('')}
              className="text-zinc-500 hover:text-white shrink-0"
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { preset: 'Plane', label: 'Plane' },
              { preset: 'Cube', label: 'Cube' },
              { preset: 'Terrain', label: 'Terrain' },
              { preset: 'ParticleSystem', label: 'VFX' },
            ] as Array<{ preset: EntityCreationPreset; label: string }>
          ).map((item) => (
            <button
              key={item.preset}
              type="button"
              disabled={readOnly}
              title={`Add ${item.label}`}
              onClick={() => onCreate(item.preset)}
              className="px-1 py-1 text-[11px] font-medium rounded bg-zinc-950/80 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-zinc-300 hover:text-white text-center whitespace-nowrap transition-colors"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Virtualized Scene Tree */}
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 overflow-y-auto py-1"
        onClick={(e) => {
          if (e.target === e.currentTarget) onSelect(null);
        }}
      >
        {flatRows.length === 0 ? (
          <div className="px-3 py-6 text-center space-y-1.5">
            <p className="text-xs text-zinc-500">No matching entities</p>
            {filterText && (
              <button
                type="button"
                onClick={() => setFilterText('')}
                className="text-[11px] hover:underline"
                style={{ color: 'var(--orvex-accent, #3b82f6)' }}
              >
                Clear filter
              </button>
            )}
          </div>
        ) : (
          <div>
            {topPad > 0 && <div style={{ height: `${topPad}px` }} aria-hidden="true" />}
            {visibleRows.map(({ entity, depth, hasChildren, isCollapsed }) => {
              const isSelected = selectedId === entity.id || selectedIds.includes(entity.id);
              const entityPeers = peersByEntityId.get(entity.id) ?? [];
              return (
                <div
                  key={entity.id}
                  style={{
                    paddingLeft: `${8 + depth * 14}px`,
                    height: `${ROW_HEIGHT}px`,
                    backgroundColor: isSelected
                      ? 'color-mix(in srgb, var(--orvex-accent, #3b82f6) 22%, transparent)'
                      : undefined,
                  }}
                  className={`group flex items-center justify-between pr-1.5 text-xs transition-colors ${
                    isSelected
                      ? 'text-white font-medium'
                      : 'text-zinc-300 hover:bg-zinc-800/60'
                  }`}
                >
                  <div className="flex items-center gap-1 min-w-0 flex-1">
                    {hasChildren ? (
                      <button
                        type="button"
                        aria-label={`Toggle children of ${entity.name}`}
                        onClick={(e) => toggleExpand(entity.id, e)}
                        className="p-0.5 text-zinc-500 hover:text-white shrink-0"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3 h-3" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <span className="w-3.5 shrink-0" />
                    )}

                    <button
                      type="button"
                      onClick={(e) => onSelect(entity.id, e.shiftKey || e.ctrlKey || e.metaKey)}
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left py-1 truncate"
                    >
                      {getEntityIcon(entity)}
                      <span
                        className={`truncate ${
                          entity.prefabRef ? 'text-sky-300' : ''
                        } ${entity.active ? '' : 'opacity-45 line-through'}`}
                      >
                        {entity.name}
                      </span>
                    </button>

                    {entityPeers.length > 0 && (
                      <div className="flex items-center gap-0.5 shrink-0 mr-1">
                        {entityPeers.slice(0, 3).map((peer) => (
                          <span
                            key={peer.clientId}
                            title={`Selected by ${peer.displayName}`}
                            className="w-4 h-4 rounded-sm text-[9px] font-bold text-zinc-950 flex items-center justify-center shrink-0"
                            style={{ backgroundColor: peer.color }}
                          >
                            {peer.displayName.slice(0, 1).toUpperCase()}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {!readOnly && (
                    <div
                      className={`flex items-center gap-0.5 shrink-0 ${
                        isSelected || !entity.active
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                      }`}
                    >
                      {onToggleActive && (
                        <button
                          type="button"
                          title={entity.active ? 'Hide / Deactivate' : 'Show / Activate'}
                          aria-label={entity.active ? `Deactivate ${entity.name}` : `Activate ${entity.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleActive(entity.id, !entity.active);
                          }}
                          className={`p-1 rounded hover:bg-zinc-700/60 ${
                            entity.active ? 'text-zinc-400 hover:text-white' : 'text-amber-400'
                          }`}
                        >
                          {entity.active ? (
                            <Eye className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <EyeOff className="w-3 h-3" aria-hidden="true" />
                          )}
                        </button>
                      )}
                      {onSavePrefab && (
                        <button
                          type="button"
                          title="Save as .orvexprefab"
                          aria-label={`Save ${entity.name} as Prefab`}
                          onClick={() => onSavePrefab(entity.id)}
                          className="p-1 rounded hover:bg-zinc-700/60 text-zinc-400 hover:text-sky-400"
                        >
                          <Package className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        title="Add child entity"
                        aria-label={`Add child to ${entity.name}`}
                        onClick={() => onCreate('Empty', entity.id)}
                        className="p-1 rounded hover:bg-zinc-700/60 text-zinc-400 hover:text-white"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        title="Duplicate entity"
                        aria-label={`Duplicate ${entity.name}`}
                        onClick={() => onDuplicate(entity.id)}
                        className="p-1 rounded hover:bg-zinc-700/60 text-zinc-400 hover:text-white"
                      >
                        <Copy className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        title="Delete entity"
                        aria-label={`Delete ${entity.name}`}
                        onClick={() => onDelete(entity.id)}
                        className="p-1 rounded hover:bg-red-500/20 text-zinc-400 hover:text-red-400"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {bottomPad > 0 && <div style={{ height: `${bottomPad}px` }} aria-hidden="true" />}
          </div>
        )}
      </div>
    </aside>
  );
};
