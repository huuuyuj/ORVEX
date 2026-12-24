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
  Lock,
  Mountain,
  Package,
  Plus,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import { EntityCreationPreset } from '../../engine/scene/sceneOps';
import { matchesHierarchyQuery } from '../../engine/systems/packs/studioWave1';
import { CollaboratorPeer, EntityData } from '../../engine/core/types';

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
  onToggleLocked?: (id: string, locked: boolean) => void;
  onSavePrefab?: (id: string) => void;
  isolatedEntityId?: string | null;
  isolatedIds?: string[];
  onToggleIsolate?: (id: string | null) => void;
  onToggleSoloSelection?: () => void;
  layerVisibilityMask?: number;
  onToggleLayerBit?: (bit: number) => void;
  onSetEntityColor?: (id: string, color: string | undefined) => void;
}

const HIERARCHY_LAYER_NAMES = [
  'Default',
  'Environment',
  'Characters',
  'VFX',
  'Lighting',
  'Audio',
  'UI',
  'Collision',
];

const FOLDER_COLOR_PALETTE = [
  undefined,
  '#38bdf8',
  '#10b981',
  '#f59e0b',
  '#f43f5e',
  '#a855f7',
] as const;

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
      { preset: 'SplineRoad', label: 'Spline Road/Path' },
      { preset: 'GreyboxBlock', label: 'Greybox Blockout' },
      { preset: 'VerletRope', label: 'Verlet Rope / Cable' },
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
      { preset: 'ReflectionProbe', label: 'Reflection Probe' },
      { preset: 'FogVolume', label: 'Froxel Fog Volume' },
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

const ROW_HEIGHT = 24;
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
  onToggleLocked,
  onSavePrefab,
  isolatedEntityId = null,
  isolatedIds = [],
  onToggleIsolate,
  onToggleSoloSelection,
  layerVisibilityMask = -1,
  onToggleLayerBit,
  onSetEntityColor,
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [filterText, setFilterText] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);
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
        .filter((e) => matchesHierarchyQuery(e, filterText))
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
  }, [entities, normalizedFilter, filterText, collapsed]);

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
      className={`w-60 shrink-0 bg-[#1e1e22] border-r border-white/[0.08] flex flex-col min-h-0 select-none overflow-hidden ${className}`}
    >
      {/* UE5-style World Outliner Header */}
      <div className="h-7 px-2.5 border-b border-white/[0.08] bg-[#26262b] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <h2 className="text-[11px] font-semibold tracking-[0.01em] text-[#ececef] truncate">
            World Outliner
          </h2>
          <span className="text-[10px] font-mono tabular-nums text-zinc-500">
            {entities.length}
          </span>
          {onToggleSoloSelection && (isolatedIds.length > 0 || selectedIds.length > 0 || Boolean(selectedId)) && (
            <button
              type="button"
              onClick={onToggleSoloSelection}
              title={isolatedIds.length > 0 ? 'Exit Solo Selection' : 'Solo Selected Entities'}
              className={`px-1.5 py-0.5 rounded border text-[10px] font-mono whitespace-nowrap shrink-0 ${
                isolatedIds.length > 0
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
              }`}
            >
              {isolatedIds.length > 0 ? `Solo ${isolatedIds.length}` : 'Solo'}
            </button>
          )}
          {isolatedEntityId && onToggleIsolate && (
            <button
              type="button"
              onClick={() => onToggleIsolate(null)}
              title="Exit Isolated View (Shift+H)"
              className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-mono text-amber-300 whitespace-nowrap"
            >
              Iso
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onToggleLayerBit && (
            <div className="relative">
              <button
                type="button"
                title="Layer Visibility Matrix"
                aria-label="Layer Visibility Matrix"
                onClick={() => setLayerMenuOpen((o) => !o)}
                className={`p-1 rounded border text-[11px] transition-colors ${
                  layerMenuOpen || (layerVisibilityMask & 0xff) !== 0xff
                    ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                <Layers className="w-3 h-3" aria-hidden="true" />
              </button>
              {layerMenuOpen && (
                <div className="absolute right-0 top-full mt-1 w-44 rounded-md bg-zinc-900 border border-zinc-700/80 shadow-2xl p-2 z-50 space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 pb-1 border-b border-zinc-800">
                    Layer Visibility
                  </div>
                  {HIERARCHY_LAYER_NAMES.map((lname, bit) => {
                    const visible = ((layerVisibilityMask >> bit) & 1) === 1;
                    return (
                      <label
                        key={lname}
                        className="flex items-center justify-between text-[11px] text-zinc-200 cursor-pointer py-0.5"
                      >
                        <span>{lname}</span>
                        <input
                          type="checkbox"
                          checked={visible}
                          onChange={() => onToggleLayerBit(bit)}
                          className="accent-sky-500"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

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
      </div>

      {/* Filter & Quick Spawn Row */}
      <div className="p-2 space-y-1.5 border-b border-white/[0.06] bg-[#1b1b1f] shrink-0">
        <div className="flex items-center gap-1.5 h-6 px-2 rounded-[3px] bg-[#141417] border border-white/[0.09] focus-within:border-[var(--orvex-accent,#0e76d8)] transition-colors">
          <Search className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
          <input
            type="text"
            placeholder="Search actors or c: t: l:"
            aria-label="Filter entities"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="w-full bg-transparent text-[11px] text-[#ececef] placeholder-zinc-500 focus:outline-none min-w-0"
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
              className="h-[22px] px-1 text-[10px] font-medium rounded-[3px] bg-[#25252a] hover:bg-[#303036] border border-white/[0.06] disabled:opacity-35 text-zinc-300 hover:text-white text-center whitespace-nowrap transition-colors"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Outliner Column Header */}
      <div className="h-[20px] px-2.5 bg-[#18181c] border-b border-white/[0.06] flex items-center justify-between text-[10px] font-medium text-zinc-500 shrink-0 select-none">
        <span>Item Label</span>
        <span>Actions</span>
      </div>

      {/* Virtualized Scene Tree */}
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 overflow-y-auto py-0.5 bg-[#1a1a1e]"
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

                    {onSetEntityColor && (
                      <button
                        type="button"
                        title="Cycle Hierarchy Folder Color Tag"
                        onClick={(e) => {
                          e.stopPropagation();
                          const idx = FOLDER_COLOR_PALETTE.indexOf(
                            entity.folderColor as (typeof FOLDER_COLOR_PALETTE)[number],
                          );
                          const next =
                            FOLDER_COLOR_PALETTE[(idx + 1) % FOLDER_COLOR_PALETTE.length];
                          onSetEntityColor(entity.id, next);
                        }}
                        className="w-2 h-2 rounded-full shrink-0 border border-white/20 hover:scale-125 transition-transform"
                        style={{
                          backgroundColor: entity.folderColor ?? 'transparent',
                        }}
                      />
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
                        } ${entity.active ? '' : 'opacity-45 line-through'} ${
                          isolatedEntityId === entity.id ? 'text-amber-300 font-semibold' : ''
                        }`}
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
                        isSelected || !entity.active || entity.lockedInViewport
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                      }`}
                    >
                      {onToggleLocked && (
                        <button
                          type="button"
                          title={entity.lockedInViewport ? 'Unlock viewport picking' : 'Lock viewport picking'}
                          aria-label={entity.lockedInViewport ? `Unlock ${entity.name}` : `Lock ${entity.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleLocked(entity.id, !entity.lockedInViewport);
                          }}
                          className={`p-1 rounded hover:bg-zinc-700/60 ${
                            entity.lockedInViewport ? 'text-amber-400' : 'text-zinc-500 hover:text-white'
                          }`}
                        >
                          {entity.lockedInViewport ? (
                            <Lock className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <Unlock className="w-3 h-3" aria-hidden="true" />
                          )}
                        </button>
                      )}
                      {onToggleIsolate && (
                        <button
                          type="button"
                          title={isolatedEntityId === entity.id ? 'Exit Isolate (Shift+H)' : 'Isolate Entity (Shift+H)'}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleIsolate(isolatedEntityId === entity.id ? null : entity.id);
                          }}
                          className={`px-1 py-0.5 rounded text-[9px] font-mono ${
                            isolatedEntityId === entity.id
                              ? 'bg-amber-500/25 text-amber-300'
                              : 'text-zinc-500 hover:bg-zinc-700/60 hover:text-white'
                          }`}
                        >
                          I
                        </button>
                      )}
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

      {/* Outliner Summary Footer */}
      <div className="h-[22px] px-2.5 border-t border-white/[0.06] bg-[#161619] flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-500 shrink-0 select-none">
        <span>{flatRows.length} actors</span>
        <span>
          {selectedIds.length > 0 ? `${selectedIds.length} selected` : selectedId ? '1 selected' : 'None'}
        </span>
      </div>
    </aside>
  );
};
