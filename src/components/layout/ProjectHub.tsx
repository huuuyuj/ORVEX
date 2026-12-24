import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Box,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Cpu,
  Folder,
  FolderOpen,
  FolderPlus,
  Grid2x2,
  HardDrive,
  HelpCircle,
  Layers,
  List,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { resolveProjectRenderMode } from '../../engine/graphics/environment';
import { formatBytesCompact } from '../../engine/systems/packs/studioWave1';
import { ProjectHubEntry, ProjectRenderMode, ProjectTemplate } from '../../engine/core/types';

interface ProjectHubProps {
  onOpenProject: (project: ProjectHubEntry) => void;
  activeProjectRoot?: string | null;
  onResumeActiveEditor?: () => void;
}

interface CloudVaultSnapshotMeta {
  id: string;
  label: string;
  projectName: string;
  sceneName: string;
  entityCount: number;
  createdAt: string;
  sizeBytes?: number;
}

type HubSection = 'all' | 'pinned' | 'cloud' | 'installs' | 'templates';
type HubSortBy = 'lastOpened' | 'name' | 'created';
type HubHealthFilter = 'all' | 'healthy' | 'missing';
type HubViewLayout = 'list' | 'grid';

const TEMPLATE_META: Array<{
  id: ProjectRenderMode;
  title: string;
  subtitle: string;
  spec: string;
  badge: string;
  icon: typeof Box;
  accentHex: string;
}> = [
  {
    id: '3DCore',
    title: '3D Core',
    subtitle: 'Clean empty scene with Standard Forward LDR lighting. Graphics & shadows default to Medium (Low / Medium only, no UDR/HDR).',
    spec: 'Standard LDR · Medium Cap',
    badge: 'Low / Medium',
    icon: Box,
    accentHex: '#3b82f6',
  },
  {
    id: '3DHDR',
    title: '3D HDR',
    subtitle: 'Full 16-bit UDR/HDR pipeline with natural high-contrast daylight, razor-sharp sun shadows, AgX tone mapping, SSAO, SSR & High/Ultra tiers.',
    spec: 'UDR HDR · High / Ultra',
    badge: 'Full Graphics',
    icon: Sun,
    accentHex: '#f59e0b',
  },
];

const ENGINE_INSTALLS = [
  {
    version: 'ORVEX 2026.1.4f1 LTS',
    tag: 'Recommended · Active',
    platform: 'WebGL2 + C++20 Native Core',
    modules: ['3D HDR / UDR Renderer', '3D Core Forward LDR', '.NET 10 C# Runtime', 'Rapier3D Physics WASM'],
    path: '/ORVEX/Runtime/2026.1.4f1',
    active: true,
  },
  {
    version: 'ORVEX 2025.3.12f1',
    tag: 'Archived Baseline',
    platform: 'WebGL2 Standard Forward',
    modules: ['Standard Forward PBR', 'C# VM Legacy', 'Deterministic Fallback Physics'],
    path: '/ORVEX/Runtime/2025.3.12f1',
    active: false,
  },
];

const ProjectThumbnailPreview: React.FC<{
  template: ProjectTemplate;
  renderMode?: ProjectRenderMode;
  missing: boolean;
}> = ({ template, renderMode, missing }) => {
  const mode = resolveProjectRenderMode(renderMode ?? template);

  if (missing) {
    return (
      <div className="relative h-24 w-full bg-zinc-950 border-b border-zinc-800 overflow-hidden flex items-center justify-center">
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgba(239,68,68,0.45) 1px, transparent 0)',
            backgroundSize: '16px 16px',
          }}
        />
        <AlertTriangle className="w-7 h-7 text-red-400/70" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="relative h-24 w-full bg-zinc-950 border-b border-zinc-800 overflow-hidden">
      <svg
        viewBox="0 0 360 110"
        className="w-full h-full object-cover"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`grad-${mode}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={mode === '3DHDR' ? '#1e1b18' : '#11141d'} />
            <stop offset="100%" stopColor="#09090b" />
          </linearGradient>
        </defs>
        <rect width="360" height="110" fill={`url(#grad-${mode})`} />
        <g stroke="rgba(255,255,255,0.07)" strokeWidth="1">
          <line x1="0" y1="68" x2="360" y2="68" />
          <line x1="180" y1="68" x2="20" y2="110" />
          <line x1="180" y1="68" x2="95" y2="110" />
          <line x1="180" y1="68" x2="180" y2="110" />
          <line x1="180" y1="68" x2="265" y2="110" />
          <line x1="180" y1="68" x2="340" y2="110" />
          <line x1="0" y1="82" x2="360" y2="82" />
          <line x1="0" y1="96" x2="360" y2="96" />
        </g>
        {mode === '3DHDR' ? (
          <g>
            <circle cx="270" cy="34" r="18" fill="rgba(245,158,11,0.18)" stroke="rgba(245,158,11,0.55)" strokeWidth="1.2" />
            <polygon points="110,74 150,48 190,74 150,88" fill="rgba(245,158,11,0.12)" stroke="rgba(251,191,36,0.5)" strokeWidth="1.2" />
          </g>
        ) : (
          <g>
            <polygon points="180,28 214,46 180,64 146,46" fill="rgba(59,130,246,0.14)" stroke="rgba(59,130,246,0.65)" strokeWidth="1.3" />
            <polygon points="146,46 180,64 180,86 146,68" fill="rgba(59,130,246,0.08)" stroke="rgba(59,130,246,0.45)" strokeWidth="1.1" />
            <polygon points="214,46 180,64 180,86 214,68" fill="rgba(59,130,246,0.05)" stroke="rgba(59,130,246,0.35)" strokeWidth="1.1" />
          </g>
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-zinc-900 via-transparent to-transparent" />
    </div>
  );
};

export const ProjectHub: React.FC<ProjectHubProps> = ({
  onOpenProject,
  activeProjectRoot,
  onResumeActiveEditor,
}) => {
  const [projects, setProjects] = useState<ProjectHubEntry[]>([]);
  const [cloudSnapshots, setCloudSnapshots] = useState<CloudVaultSnapshotMeta[]>([]);
  const [cloudReachable, setCloudReachable] = useState<boolean>(true);
  const [defaultDir, setDefaultDir] = useState<string>('');
  const [dirDraft, setDirDraft] = useState<string>('');
  const [editingDir, setEditingDir] = useState(false);
  const [section, setSection] = useState<HubSection>('all');
  const [sortBy, setSortBy] = useState<HubSortBy>('lastOpened');
  const [healthFilter, setHealthFilter] = useState<HubHealthFilter>('all');
  const [viewLayout, setViewLayout] = useState<HubViewLayout>('grid');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [newName, setNewName] = useState('My3DGame');
  const [newTemplate, setNewTemplate] = useState<ProjectRenderMode>('3DHDR');
  const [creating, setCreating] = useState(false);

  const [openFolderOpen, setOpenFolderOpen] = useState(false);
  const [openFolderPath, setOpenFolderPath] = useState('');

  const [relocateTarget, setRelocateTarget] = useState<ProjectHubEntry | null>(null);
  const [relocatePath, setRelocatePath] = useState('');

  const [removeTarget, setRemoveTarget] = useState<ProjectHubEntry | null>(null);
  const [deleteDisk, setDeleteDisk] = useState(false);

  const [backupTarget, setBackupTarget] = useState<ProjectHubEntry | null>(null);
  const [backupList, setBackupList] = useState<
    Array<{
      name: string;
      createdAt: string;
      fileCount: number;
      sceneCount: number;
      sizeBytes: number;
      isPreRestoreSafety: boolean;
    }>
  >([]);
  const [backupLoading, setBackupLoading] = useState(false);
  const [confirmRestoreBackup, setConfirmRestoreBackup] = useState<string | null>(null);
  const [confirmDeleteBackup, setConfirmDeleteBackup] = useState<string | null>(null);

  const nextAvailableProjectName = useCallback(
    (base = 'My3DGame') => {
      const existing = new Set(projects.map((p) => p.name.trim().toLowerCase()));
      if (!existing.has(base.toLowerCase())) return base;
      let idx = 2;
      while (existing.has(`${base}_${idx}`.toLowerCase())) {
        idx += 1;
      }
      return `${base}_${idx}`;
    },
    [projects],
  );

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const [hubRes, vaultRes] = await Promise.allSettled([
        fetch('/api/hub/projects'),
        fetch('/api/cloud/vault'),
      ]);

      if (hubRes.status === 'fulfilled') {
        const data = await hubRes.value.json();
        if (Array.isArray(data?.projects)) {
          setProjects(data.projects);
        }
        if (typeof data?.defaultProjectsDir === 'string') {
          setDefaultDir(data.defaultProjectsDir);
          setDirDraft(data.defaultProjectsDir);
        }
        setStatusError(null);
      } else {
        setStatusError('Unable to reach ORVEX backend hub service.');
      }

      if (vaultRes.status === 'fulfilled' && vaultRes.value.ok) {
        const vaultData = await vaultRes.value.json();
        if (Array.isArray(vaultData?.snapshots)) {
          setCloudSnapshots(vaultData.snapshots);
        }
        setCloudReachable(true);
      } else {
        setCloudReachable(false);
      }
    } catch {
      setStatusError('Unable to reach ORVEX backend hub service.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const snapshotsByProjectName = useMemo(() => {
    const map = new Map<string, CloudVaultSnapshotMeta[]>();
    for (const snap of cloudSnapshots) {
      const key = (snap.projectName || '').toLowerCase();
      const list = map.get(key);
      if (list) list.push(snap);
      else map.set(key, [snap]);
    }
    return map;
  }, [cloudSnapshots]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects
      .filter((p) => {
        if (section === 'pinned' && !p.pinned) return false;
        const isMissing = p.existsOnDisk === false;
        if (healthFilter === 'healthy' && isMissing) return false;
        if (healthFilter === 'missing' && !isMissing) return false;
        if (q && !p.name.toLowerCase().includes(q) && !p.projectPath.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'created') {
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        return new Date(b.lastOpenedAt).getTime() - new Date(a.lastOpenedAt).getTime();
      });
  }, [projects, section, healthFilter, sortBy, search]);

  const handleOpen = async (entry: ProjectHubEntry) => {
    setStatusError(null);
    try {
      const res = await fetch('/api/hub/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: entry.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusError(data?.error || 'Could not open project.');
        loadProjects();
        return;
      }
      onOpenProject(data.project);
    } catch {
      setStatusError('Failed to open selected project.');
    }
  };

  const openBackupBrowser = async (entry: ProjectHubEntry) => {
    setBackupTarget(entry);
    setConfirmRestoreBackup(null);
    setConfirmDeleteBackup(null);
    setBackupLoading(true);
    try {
      const res = await fetch(`/api/hub/projects/${encodeURIComponent(entry.id)}/backups`);
      const data = await res.json();
      setBackupList(res.ok && Array.isArray(data?.backups) ? data.backups : []);
    } catch {
      setBackupList([]);
      setStatusError('Failed to load project backups.');
    } finally {
      setBackupLoading(false);
    }
  };

  const handleRestoreProjectBackup = async (backupName: string) => {
    if (!backupTarget) return;
    setStatusError(null);
    try {
      const res = await fetch(
        `/api/hub/projects/${encodeURIComponent(backupTarget.id)}/backups/restore`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ backupName }),
        },
      );
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setStatusError(data?.error || 'Restore failed.');
        return;
      }
      setStatusSuccess(`Restored ${backupName} (safety snapshot: ${data.safetyBackupName})`);
      setConfirmRestoreBackup(null);
      await openBackupBrowser(backupTarget);
    } catch {
      setStatusError('Network error restoring backup.');
    }
  };

  const handleDeleteProjectBackup = async (backupName: string) => {
    if (!backupTarget) return;
    setStatusError(null);
    try {
      const res = await fetch(
        `/api/hub/projects/${encodeURIComponent(backupTarget.id)}/backups/${encodeURIComponent(backupName)}`,
        { method: 'DELETE' },
      );
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setStatusError(data?.error || 'Failed to delete backup.');
        return;
      }
      setConfirmDeleteBackup(null);
      setBackupList((prev) => prev.filter((b) => b.name !== backupName));
    } catch {
      setStatusError('Network error deleting backup.');
    }
  };

  const handleBackup = async (entry: ProjectHubEntry) => {
    setStatusError(null);
    try {
      const res = await fetch(`/api/hub/projects/${encodeURIComponent(entry.id)}/backup`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setStatusError(data?.error || 'Backup failed.');
        return;
      }
      setStatusSuccess(`Snapshot archived to ${data.backupPath}`);
      setTimeout(() => setStatusSuccess(null), 4000);
    } catch {
      setStatusError('Network error creating project backup.');
    }
  };

  const handleOpenByPath = async () => {
    if (!openFolderPath.trim()) return;
    setStatusError(null);
    try {
      const res = await fetch('/api/hub/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath: openFolderPath.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusError(data?.error || 'Project folder invalid or missing .orvexproj');
        return;
      }
      setOpenFolderOpen(false);
      setOpenFolderPath('');
      onOpenProject(data.project);
    } catch {
      setStatusError('Failed to open folder from disk.');
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setCreating(true);
    setStatusError(null);
    try {
      const res = await fetch('/api/hub/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          template: newTemplate,
          renderMode: newTemplate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusError(data?.error || 'Failed to scaffold project.');
        setCreating(false);
        return;
      }
      setWizardOpen(false);
      setCreating(false);
      onOpenProject(data.project);
    } catch {
      setStatusError('Network error creating project.');
      setCreating(false);
    }
  };

  const handleTogglePin = async (entry: ProjectHubEntry) => {
    try {
      await fetch(`/api/hub/projects/${encodeURIComponent(entry.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pinned: !entry.pinned }),
      });
      loadProjects();
    } catch {
      // ignore
    }
  };

  const handleSaveDefaultDir = async () => {
    if (!dirDraft.trim()) return;
    try {
      const res = await fetch('/api/hub/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultProjectsDir: dirDraft.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusError(data?.error || 'Invalid directory path.');
        return;
      }
      setDefaultDir(data.defaultProjectsDir);
      setEditingDir(false);
      setStatusError(null);
    } catch {
      setStatusError('Could not save default projects directory.');
    }
  };

  const handleRelocateConfirm = async () => {
    if (!relocateTarget || !relocatePath.trim()) return;
    try {
      const res = await fetch(`/api/hub/projects/${encodeURIComponent(relocateTarget.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relocatePath: relocatePath.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusError(data?.error || 'Relocate target invalid.');
        return;
      }
      setRelocateTarget(null);
      setRelocatePath('');
      loadProjects();
    } catch {
      setStatusError('Relocate request failed.');
    }
  };

  const handleRemoveConfirm = async () => {
    if (!removeTarget) return;
    try {
      const res = await fetch(
        `/api/hub/projects/${encodeURIComponent(removeTarget.id)}?deleteFromDisk=${deleteDisk ? 'true' : 'false'}`,
        { method: 'DELETE' },
      );
      const data = await res.json();
      if (!res.ok) {
        setStatusError(data?.error || 'Could not remove project.');
      }
    } catch {
      setStatusError('Remove project failed.');
    } finally {
      setRemoveTarget(null);
      setDeleteDisk(false);
      loadProjects();
    }
  };

  const healthyCount = projects.filter((p) => p.existsOnDisk !== false).length;
  const pinnedCount = projects.filter((p) => p.pinned).length;

  const sectionTitle =
    section === 'all'
      ? 'Projects'
      : section === 'pinned'
      ? 'Pinned Projects'
      : section === 'cloud'
      ? 'Cloud Sync Vault'
      : section === 'installs'
      ? 'Engine Installs'
      : 'Starter Templates';

  return (
    <div
      data-testid="project-hub"
      data-ui-capture="true"
      className="h-screen w-screen bg-[#141417] text-[#ececef] flex overflow-hidden select-none"
    >
      {/* Left UE5/Unity Project Browser Navigation Rail */}
      <aside className="w-56 shrink-0 bg-[#18181c] border-r border-white/[0.08] flex flex-col justify-between">
        <div className="p-3.5 space-y-5">
          {/* Brand Lockup */}
          <div className="flex items-center gap-2.5 px-1.5">
            <div
              className="w-7 h-7 rounded-[4px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--orvex-accent, #0e76d8) 20%, transparent)',
              }}
            >
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4"
                style={{ color: 'var(--orvex-accent, #0e76d8)' }}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2 20 6.5v11L12 22 4 17.5v-11Z" />
                <path d="M12 22V12m0 0 8-5.5M12 12 4 6.5" />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-bold tracking-[0.04em] text-[#ececef] leading-none">
                ORVEX
              </div>
              <div className="text-[10px] font-mono tabular-nums text-zinc-500 mt-1">
                Project Browser
              </div>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-0.5" aria-label="Hub sections">
            {(
              [
                { id: 'all', label: 'Projects', count: projects.length, icon: Layers },
                { id: 'pinned', label: 'Pinned', count: pinnedCount, icon: Pin },
                { id: 'cloud', label: 'Cloud Sync', count: cloudSnapshots.length, icon: Cloud },
                { id: 'installs', label: 'Installs', count: ENGINE_INSTALLS.length, icon: HardDrive },
                { id: 'templates', label: 'Templates', count: TEMPLATE_META.length, icon: Box },
              ] as const
            ).map((navItem) => {
              const Icon = navItem.icon;
              const active = section === navItem.id;
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => setSection(navItem.id)}
                  className={`w-full flex items-center justify-between px-2.5 h-[30px] rounded-[4px] text-[12px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#2a2a30] text-white'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-zinc-500'}`}
                      aria-hidden="true"
                    />
                    <span>{navItem.label}</span>
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-zinc-500">
                    {navItem.count}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Disk Health Filter (visible on project views) */}
          {(section === 'all' || section === 'pinned') && (
            <div className="pt-4 border-t border-zinc-800/80 space-y-2">
              <div className="px-3 text-[11px] font-medium text-zinc-500">
                Disk Availability
              </div>
              <div className="space-y-0.5">
                {(
                  [
                    { id: 'all', label: 'All Projects' },
                    { id: 'healthy', label: 'Ready on Disk' },
                    { id: 'missing', label: 'Missing / Relocate' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setHealthFilter(item.id)}
                    className={`w-full text-left px-3 py-1.5 rounded-md text-xs transition-colors ${
                      healthFilter === item.id
                        ? 'bg-zinc-900 text-zinc-100 font-medium'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Workspace Settings & Cloud Indicator */}
        <div className="p-3 border-t border-white/[0.08] space-y-1.5 bg-[#151518]">
          <div className="px-2 py-1 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 text-zinc-400">
              {cloudReachable ? (
                <Cloud className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
              )}
              <span>Cloud Vault</span>
            </span>
            <span className={`font-mono text-[10px] ${cloudReachable ? 'text-[#22a559]' : 'text-zinc-500'}`}>
              {cloudReachable ? 'Online' : 'Offline'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setEditingDir((v) => !v)}
            className="w-full flex items-center gap-2 px-2.5 h-[28px] rounded-[4px] bg-[#222227] hover:bg-[#2c2c32] border border-white/[0.07] text-[11px] text-zinc-300 hover:text-white transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
            <span>Projects Location</span>
          </button>

          <button
            type="button"
            data-testid="hub-guide-btn"
            onClick={() => setGuideOpen(true)}
            className="w-full flex items-center gap-2 px-2.5 h-[28px] rounded-[4px] bg-[#222227] hover:bg-[#2c2c32] border border-white/[0.07] text-[11px] text-zinc-300 hover:text-white transition-colors"
          >
            <HelpCircle className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
            <span>Engine Controls</span>
          </button>
        </div>
      </aside>

      {/* Main UE5/Unity Hub Content Area */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#1c1c20]">
        {/* Top Action Header */}
        <header className="h-12 px-5 border-b border-white/[0.08] bg-[#222227] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-baseline gap-3 min-w-0">
            <h1 className="text-[14px] font-semibold tracking-tight text-[#ececef] whitespace-nowrap">
              {sectionTitle}
            </h1>
            <span className="hidden sm:inline text-[11px] text-zinc-500 font-mono tabular-nums truncate">
              {healthyCount}/{projects.length} ready · {cloudSnapshots.length} cloud snapshots
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onResumeActiveEditor && activeProjectRoot && (
              <button
                type="button"
                onClick={onResumeActiveEditor}
                className="px-3 h-[28px] rounded-[4px] bg-[#2c2c33] hover:bg-[#35353d] border border-white/[0.1] text-[11px] font-medium text-zinc-100 whitespace-nowrap shrink-0 transition-colors"
              >
                Resume Editor
              </button>
            )}
            <button
              type="button"
              onClick={loadProjects}
              title="Refresh Hub & Cloud Status"
              aria-label="Refresh projects"
              className="w-[28px] h-[28px] flex items-center justify-center rounded-[4px] bg-[#2c2c33] hover:bg-[#35353d] border border-white/[0.08] text-zinc-300 hover:text-white transition-colors shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="hub-open-folder-btn"
              onClick={() => setOpenFolderOpen(true)}
              className="flex items-center gap-1.5 px-3 h-[28px] rounded-[4px] bg-[#2c2c33] hover:bg-[#35353d] border border-white/[0.08] text-[11px] font-medium text-zinc-100 whitespace-nowrap shrink-0 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
              <span>Add from Disk</span>
            </button>
            <button
              type="button"
              data-testid="hub-new-project-btn"
              onClick={() => {
                setNewName(nextAvailableProjectName('My3DGame'));
                setWizardOpen(true);
              }}
              style={{ backgroundColor: 'var(--orvex-accent, #0e76d8)' }}
              className="flex items-center gap-1.5 px-3.5 h-[28px] rounded-[4px] hover:brightness-110 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 transition-all"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Project</span>
            </button>
          </div>
        </header>

        {editingDir && (
          <div className="px-6 py-3 bg-zinc-900 border-b border-zinc-800 flex items-center gap-2 text-xs shrink-0">
            <span className="text-zinc-400 whitespace-nowrap">Default Projects Folder:</span>
            <input
              type="text"
              value={dirDraft}
              onChange={(e) => setDirDraft(e.target.value)}
              className="flex-1 bg-zinc-950 border border-zinc-700 rounded-md px-3 py-1.5 font-mono text-xs text-white focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              onClick={handleSaveDefaultDir}
              className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 font-semibold text-white"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setDirDraft(defaultDir);
                setEditingDir(false);
              }}
              className="px-3 py-1.5 rounded-md bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white"
            >
              Cancel
            </button>
          </div>
        )}

        {statusError && (
          <div className="mx-6 mt-4 px-3.5 py-2.5 rounded-md bg-red-950/50 border border-red-500/35 text-xs text-red-200 flex items-center justify-between shrink-0">
            <span>{statusError}</span>
            <button type="button" onClick={() => setStatusError(null)} aria-label="Dismiss error">
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {statusSuccess && (
          <div
            data-testid="hub-status-success"
            className="mx-6 mt-4 px-3.5 py-2.5 rounded-md bg-emerald-950/50 border border-emerald-500/35 text-xs text-emerald-200 flex items-center justify-between shrink-0"
          >
            <span>{statusSuccess}</span>
            <button type="button" onClick={() => setStatusSuccess(null)} aria-label="Dismiss notice">
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Section Content */}
        {section === 'templates' ? (
          <main className="flex-1 overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-zinc-400">
                Choose a pre-configured rendering and gameplay architecture for your new ORVEX project.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {TEMPLATE_META.map((tpl) => {
                const Icon = tpl.icon;
                return (
                  <div
                    key={tpl.id}
                    className="rounded-[4px] bg-[#1e1e22] border border-white/[0.08] hover:border-white/[0.2] overflow-hidden flex flex-col justify-between transition-colors"
                  >
                    <ProjectThumbnailPreview template={tpl.id} renderMode={tpl.id} missing={false} />
                    <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-[3px] bg-[#141417] border border-white/[0.08] flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4 text-zinc-300" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-zinc-100">{tpl.title}</span>
                            <span className="text-[11px] font-mono text-zinc-400">· {tpl.spec}</span>
                          </div>
                          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                            {tpl.subtitle}
                          </p>
                        </div>
                      </div>
                      <div className="flex justify-end pt-2 border-t border-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => {
                            setNewTemplate(tpl.id);
                            setNewName(nextAvailableProjectName(`ORVEX_${tpl.id}`));
                            setWizardOpen(true);
                          }}
                          className="px-3.5 py-1.5 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 text-xs font-semibold text-white transition-all"
                        >
                          Create in {tpl.title}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </main>
        ) : section === 'cloud' ? (
          <main className="flex-1 overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-zinc-400">
                Scene checkpoints synced to ORVEX Cloud Vault across your active projects.
              </p>
              <span className={`text-xs font-mono ${cloudReachable ? 'text-[#22a559]' : 'text-zinc-400'}`}>
                {cloudReachable ? 'Cloud Vault Connected' : 'Local Mode'}
              </span>
            </div>

            {cloudSnapshots.length === 0 ? (
              <div className="py-16 border border-dashed border-white/[0.1] rounded-[4px] bg-[#1a1a1f] text-center space-y-2">
                <Cloud className="w-8 h-8 text-zinc-600 mx-auto" aria-hidden="true" />
                <p className="text-xs text-zinc-400">
                  No cloud snapshots archived yet. Open a project and save a checkpoint from Cloud &amp; Store.
                </p>
              </div>
            ) : (
              <div className="border border-white/[0.08] rounded-[4px] bg-[#1e1e22] divide-y divide-white/[0.06]">
                {cloudSnapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#22a559] shrink-0" aria-hidden="true" />
                        <span className="text-sm font-semibold text-zinc-100 truncate">
                          {snap.label}
                        </span>
                        <span className="text-xs text-zinc-400 font-mono">
                          · {snap.projectName} / {snap.sceneName}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-zinc-500 pl-5">
                        {snap.entityCount} entities · Synced {new Date(snap.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <span className="text-xs font-mono text-[#22a559] shrink-0">
                      Synced
                    </span>
                  </div>
                ))}
              </div>
            )}
          </main>
        ) : section === 'installs' ? (
          <main className="flex-1 overflow-y-auto p-6 space-y-4">
            <p className="text-xs text-zinc-400">
              Installed ORVEX editor runtimes and build target toolchains.
            </p>
            <div className="space-y-3">
              {ENGINE_INSTALLS.map((inst) => (
                <div
                  key={inst.version}
                  className="p-4 rounded-[4px] bg-[#1e1e22] border border-white/[0.08] flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <Cpu className="w-4 h-4 text-zinc-300" aria-hidden="true" />
                        <span className="text-sm font-bold text-zinc-100">{inst.version}</span>
                        <span
                          className={`text-[11px] font-mono ${
                            inst.active ? 'text-[#22a559]' : 'text-zinc-500'
                          }`}
                        >
                          · {inst.tag}
                        </span>
                      </div>
                      <div className="text-xs text-zinc-400 mt-1">
                        {inst.platform} · <span className="font-mono text-zinc-500">{inst.path}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-white/[0.06] text-[11px] font-mono text-zinc-400">
                    {inst.modules.map((mod, idx) => (
                      <React.Fragment key={mod}>
                        {idx > 0 && <span className="text-zinc-700">·</span>}
                        <span className="text-zinc-300">{mod}</span>
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </main>
        ) : (
          <main className="flex-1 flex flex-col min-h-0">
            {/* Search, Sort, Filter & View Mode Toolbar */}
            <div className="px-6 py-2.5 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3 shrink-0 bg-[#1a1a1f]">
              <div className="relative flex-1 max-w-md min-w-[220px]">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Search projects"
                  placeholder="Search projects by name or folder path..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full h-[28px] bg-[#141417] border border-white/[0.09] rounded-[3px] pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-[var(--orvex-accent,#0e76d8)]"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  aria-label="Sort projects"
                  data-testid="hub-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as HubSortBy)}
                  className="h-[28px] bg-[#141417] border border-white/[0.09] rounded-[3px] px-2.5 text-xs text-zinc-300 focus:outline-none focus:border-[var(--orvex-accent,#0e76d8)]"
                >
                  <option value="lastOpened">Sort: Last Modified</option>
                  <option value="name">Sort: Name (A-Z)</option>
                  <option value="created">Sort: Created Date</option>
                </select>
                <select
                  aria-label="Filter project status"
                  data-testid="hub-status-select"
                  value={healthFilter}
                  onChange={(e) => setHealthFilter(e.target.value as HubHealthFilter)}
                  className="h-[28px] bg-[#141417] border border-white/[0.09] rounded-[3px] px-2.5 text-xs text-zinc-300 focus:outline-none focus:border-[var(--orvex-accent,#0e76d8)]"
                >
                  <option value="all">Status: All</option>
                  <option value="healthy">Status: Healthy</option>
                  <option value="missing">Status: Missing</option>
                </select>
                <div className="flex items-center h-[28px] bg-[#141417] border border-white/[0.09] rounded-[3px] p-0.5">
                  <button
                    type="button"
                    aria-label="Grid view"
                    onClick={() => setViewLayout('grid')}
                    className={`p-1 rounded-[2px] transition-colors ${
                      viewLayout === 'grid' ? 'bg-white/[0.12] text-white' : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    <Grid2x2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="List view"
                    onClick={() => setViewLayout('list')}
                    className={`p-1 rounded-[2px] transition-colors ${
                      viewLayout === 'list' ? 'bg-white/[0.12] text-white' : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {/* Recent Projects Grid / List */}
            <div className="flex-1 overflow-y-auto p-6">
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs font-medium text-zinc-400">
                  {filteredProjects.length} {filteredProjects.length === 1 ? 'project' : 'projects'}
                </span>
                <span className="text-[11px] font-mono text-zinc-500 truncate max-w-md">
                  {defaultDir}
                </span>
              </div>

              {loading ? (
                <div className="py-16 text-center text-xs text-zinc-400">
                  Scanning workspace projects and cloud vault status...
                </div>
              ) : filteredProjects.length === 0 ? (
                <div className="py-16 border border-dashed border-white/[0.1] rounded-[4px] text-center space-y-3 bg-[#1a1a1f]">
                  <p className="text-xs text-zinc-400">No matching projects found.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setNewName(nextAvailableProjectName('My3DGame'));
                      setWizardOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 text-xs font-semibold text-white"
                  >
                    <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Create First Project</span>
                  </button>
                </div>
              ) : viewLayout === 'grid' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredProjects.map((proj) => {
                    const missing = proj.existsOnDisk === false;
                    const snaps = snapshotsByProjectName.get(proj.name.toLowerCase()) ?? [];
                    const cloudSynced = snaps.length > 0;

                    return (
                      <div
                        key={proj.id}
                        data-testid={`hub-project-row-${proj.name}`}
                        className="group rounded-[4px] bg-[#1e1e22] border border-white/[0.08] hover:border-white/[0.22] overflow-hidden flex flex-col justify-between transition-colors"
                      >
                        <div>
                          <div className="relative">
                            <ProjectThumbnailPreview
                              template={proj.template}
                              renderMode={proj.renderMode}
                              missing={missing}
                            />
                            {/* Top-right pin & cloud sync status indicator */}
                            <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                              <button
                                type="button"
                                title={proj.pinned ? 'Unpin project' : 'Pin project'}
                                aria-label={proj.pinned ? `Unpin ${proj.name}` : `Pin ${proj.name}`}
                                onClick={() => handleTogglePin(proj)}
                                className={`p-1.5 rounded-md border transition-colors ${
                                  proj.pinned
                                    ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                                    : 'bg-zinc-950/75 border-zinc-700/70 text-zinc-400 hover:text-white'
                                }`}
                              >
                                {proj.pinned ? (
                                  <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                            </div>

                            {/* Bottom-left Cloud Sync status overlay */}
                            <div className="absolute bottom-2 left-3 flex items-center gap-1.5 text-[11px] font-medium">
                              {missing ? (
                                <span className="flex items-center gap-1 text-red-400">
                                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                  <span>Missing on Disk</span>
                                </span>
                              ) : cloudSynced ? (
                                <span className="flex items-center gap-1 text-emerald-400">
                                  <Cloud className="w-3 h-3" aria-hidden="true" />
                                  <span>Synced to Cloud · {snaps.length}</span>
                                </span>
                              ) : (
                                <span className="flex items-center gap-1 text-zinc-400">
                                  <Cloud className="w-3 h-3 text-sky-400" aria-hidden="true" />
                                  <span>Cloud Ready · Local</span>
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="p-4 space-y-2">
                            <div className="flex items-baseline justify-between gap-2">
                              <h2 className="text-sm font-semibold text-zinc-100 truncate">
                                {proj.name}
                              </h2>
                              <span className="text-[11px] font-mono text-zinc-400 shrink-0">
                                2026.1 · {proj.targetFramework || 'net10.0'}
                              </span>
                            </div>

                            <div className="text-[11px] font-mono text-zinc-500 truncate" title={proj.projectPath}>
                              {proj.projectPath}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums text-zinc-400 pt-1">
                              <span
                                className={
                                  resolveProjectRenderMode(proj.renderMode ?? proj.template) === '3DHDR'
                                    ? 'text-amber-300'
                                    : 'text-sky-300'
                                }
                              >
                                {resolveProjectRenderMode(proj.renderMode ?? proj.template) === '3DHDR'
                                  ? '3D HDR'
                                  : '3D Core'}
                              </span>
                              <span>·</span>
                              <span>{new Date(proj.lastOpenedAt).toLocaleDateString()}</span>
                              {!missing && typeof proj.sceneCount === 'number' && (
                                <>
                                  <span>·</span>
                                  <span className="text-zinc-300">
                                    {proj.sceneCount} scenes · {proj.scriptCount ?? 0} C# · {proj.assetCount ?? 0} assets
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="px-4 py-2 bg-[#161619] border-t border-white/[0.06] flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            {!missing && (
                              <>
                                <button
                                  type="button"
                                  title="Backup project snapshot to ORVEX/Backups"
                                  aria-label={`Backup ${proj.name}`}
                                  data-testid={`hub-backup-${proj.name}`}
                                  onClick={() => handleBackup(proj)}
                                  className="flex items-center gap-1 px-2 py-1 rounded-[3px] hover:bg-white/[0.08] text-[11px] text-zinc-400 hover:text-white transition-colors"
                                >
                                  <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Backup</span>
                                </button>
                                <button
                                  type="button"
                                  title="Browse & restore saved backups"
                                  aria-label={`Restore backups for ${proj.name}`}
                                  onClick={() => void openBackupBrowser(proj)}
                                  className="p-1.5 rounded-[3px] hover:bg-white/[0.08] text-zinc-400 hover:text-white transition-colors"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              title="Remove from Hub"
                              aria-label={`Remove ${proj.name} from Hub`}
                              onClick={() => {
                                setRemoveTarget(proj);
                                setDeleteDisk(false);
                              }}
                              className="p-1.5 rounded-[3px] hover:bg-red-950/60 text-zinc-500 hover:text-red-300 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>

                          {missing ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRelocateTarget(proj);
                                setRelocatePath(proj.projectPath);
                              }}
                              className="px-3 py-1 rounded-[3px] bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-medium text-amber-200 transition-colors"
                            >
                              Relocate
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-testid={`hub-open-${proj.name}`}
                              onClick={() => handleOpen(proj)}
                              className="px-4 py-1 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 text-xs font-semibold text-white transition-all"
                            >
                              Open
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-[4px] bg-[#1e1e22] overflow-hidden">
                  {filteredProjects.map((proj) => {
                    const missing = proj.existsOnDisk === false;
                    const snaps = snapshotsByProjectName.get(proj.name.toLowerCase()) ?? [];
                    const cloudSynced = snaps.length > 0;
                    return (
                      <div
                        key={proj.id}
                        data-testid={`hub-project-row-${proj.name}`}
                        className="group flex items-center justify-between gap-4 px-4 py-3 hover:bg-white/[0.04] transition-colors"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Folder className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
                            <span className="text-sm font-semibold text-zinc-100 truncate">
                              {proj.name}
                            </span>
                            <span className="text-[11px] font-mono text-zinc-400 shrink-0">
                              2026.1 · {proj.targetFramework || 'net10.0'}
                            </span>
                            <span
                              className={`text-[11px] font-mono shrink-0 ${
                                resolveProjectRenderMode(proj.renderMode ?? proj.template) === '3DHDR'
                                  ? 'text-amber-300'
                                  : 'text-sky-300'
                              }`}
                            >
                              {resolveProjectRenderMode(proj.renderMode ?? proj.template) === '3DHDR'
                                ? '3D HDR'
                                : '3D Core'}
                            </span>
                            {proj.pinned && (
                              <span className="text-[11px] font-mono text-amber-400 shrink-0">
                                · Pinned
                              </span>
                            )}
                            {missing ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-red-400 shrink-0">
                                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                <span>Missing</span>
                              </span>
                            ) : cloudSynced ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#22a559] shrink-0">
                                <Cloud className="w-3 h-3" aria-hidden="true" />
                                <span>Synced</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400 shrink-0">
                                <Cloud className="w-3 h-3" aria-hidden="true" />
                                <span>Cloud Ready</span>
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-zinc-500 pl-6 truncate">
                            <span className="truncate">{proj.projectPath}</span>
                            <span>·</span>
                            <span className="shrink-0">
                              {new Date(proj.lastOpenedAt).toLocaleDateString()}
                            </span>
                            {!missing && typeof proj.sceneCount === 'number' && (
                              <>
                                <span>·</span>
                                <span className="text-zinc-300">
                                  {proj.sceneCount} scenes · {proj.scriptCount ?? 0} C# · {proj.assetCount ?? 0} assets
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            title={proj.pinned ? 'Unpin project' : 'Pin project'}
                            aria-label={proj.pinned ? `Unpin ${proj.name}` : `Pin ${proj.name}`}
                            onClick={() => handleTogglePin(proj)}
                            className="p-1.5 rounded-[3px] bg-[#141417] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-400 hover:text-white"
                          >
                            {proj.pinned ? (
                              <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                          {!missing && (
                            <>
                              <button
                                type="button"
                                title="Backup project snapshot to ORVEX/Backups"
                                aria-label={`Backup ${proj.name}`}
                                data-testid={`hub-backup-${proj.name}`}
                                onClick={() => handleBackup(proj)}
                                className="p-1.5 rounded-[3px] bg-[#141417] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-400 hover:text-white"
                              >
                                <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                title="Browse & restore saved backups"
                                aria-label={`Restore backups for ${proj.name}`}
                                onClick={() => void openBackupBrowser(proj)}
                                className="p-1.5 rounded-[3px] bg-[#141417] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-400 hover:text-white"
                              >
                                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                          {missing ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRelocateTarget(proj);
                                setRelocatePath(proj.projectPath);
                              }}
                              className="px-3 py-1 rounded-[3px] bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-xs font-medium text-amber-200"
                            >
                              Relocate
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-testid={`hub-open-${proj.name}`}
                              onClick={() => handleOpen(proj)}
                              className="px-4 py-1 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 text-xs font-semibold text-white"
                            >
                              Open
                            </button>
                          )}
                          <button
                            type="button"
                            title="Remove from Hub"
                            aria-label={`Remove ${proj.name} from Hub`}
                            onClick={() => {
                              setRemoveTarget(proj);
                              setDeleteDisk(false);
                            }}
                            className="p-1.5 rounded-[3px] bg-[#141417] hover:bg-red-950/60 border border-white/[0.08] text-zinc-400 hover:text-red-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </main>
        )}
      </div>

      {/* Quick Guide Modal */}
      {guideOpen && (
        <div
          data-testid="hub-guide-modal"
          className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="orvex-modal-enter studio-floating-popover w-full max-w-lg rounded-[4px] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-white/[0.08] flex items-center justify-between bg-[#26262b]">
              <h2 className="text-xs font-semibold text-zinc-100">ORVEX Controls &amp; Capabilities</h2>
              <button type="button" onClick={() => setGuideOpen(false)} aria-label="Close Guide">
                <X className="w-4 h-4 text-zinc-400 hover:text-white" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 divide-y divide-white/[0.06] text-xs text-zinc-300 bg-[#1e1e22]">
              <div className="pb-3 space-y-1">
                <div className="font-semibold text-white">Viewport Camera &amp; Gizmos</div>
                <p>Orbit: LMB drag · Pan: Middle/Alt drag · Fly: Hold RMB + WASD/QE · Focus: F · Gizmos: Q/W/E/R.</p>
              </div>
              <div className="py-3 space-y-1">
                <div className="font-semibold text-white">Rendering, Shadows &amp; Terrain</div>
                <p>Linear HalfFloat16 HDR with OutputPass AgX tone mapping, texel-snapped Crisp CSM shadows, 4-layer terrain splatmaps &amp; instanced foliage scatter.</p>
              </div>
              <div className="pt-3 space-y-1">
                <div className="font-semibold text-white">Physics, Prefabs, HUD &amp; NavMesh</div>
                <p>Rapier3D WASM physics + Physics.Raycast, .orvexprefab save/drop instantiation, A* NavMesh baking, Screen-Space HUD Canvas, and WebSocket LiveSync.</p>
              </div>
            </div>
            <div className="px-4 py-2.5 bg-[#161619] border-t border-white/[0.08] flex justify-end">
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="px-4 py-1 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 text-xs font-semibold text-white"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Project Wizard Modal */}
      {wizardOpen && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateProject}
            className="orvex-modal-enter studio-floating-popover w-full max-w-xl rounded-[4px] overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-white/[0.08] flex items-center justify-between bg-[#26262b]">
              <h2 className="text-xs font-semibold text-zinc-100">Create New ORVEX Project</h2>
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                className="text-zinc-400 hover:text-white"
                aria-label="Close Wizard"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4 bg-[#1e1e22]">
              <label className="block space-y-1.5">
                <span className="block text-xs font-medium text-zinc-300">Project Name</span>
                <input
                  type="text"
                  required
                  autoFocus
                  aria-label="New Project Name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
                <span className="block text-[11px] font-mono text-zinc-500 truncate">
                  {defaultDir}/{newName.trim().replace(/[^a-zA-Z0-9_.-]/g, '_') || 'OrvexProject'}
                </span>
              </label>

              <div className="space-y-2">
                <span className="block text-xs font-medium text-zinc-300">Render Mode</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {TEMPLATE_META.map((tpl) => {
                    const Icon = tpl.icon;
                    const active = newTemplate === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        data-testid={`template-${tpl.id}`}
                        onClick={() => setNewTemplate(tpl.id)}
                        className={`text-left p-3.5 rounded-lg border flex items-start gap-3 transition-colors ${
                          active
                            ? 'bg-zinc-800 border-blue-500 shadow-sm'
                            : 'bg-zinc-950/75 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        <Icon className="w-5 h-5 mt-0.5 shrink-0" style={{ color: tpl.accentHex }} aria-hidden="true" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-white truncate">{tpl.title}</span>
                            {active && <Check className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="font-mono text-[10px] text-zinc-300">{tpl.spec}</span>
                          </div>
                          <p className="text-[11px] text-zinc-400 mt-1.5 leading-relaxed">
                            {tpl.subtitle}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-4 py-2.5 bg-[#161619] border-t border-white/[0.08] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                className="px-3.5 py-1 rounded-[3px] bg-[#28282e] border border-white/[0.09] text-xs font-medium text-zinc-200 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || !newName.trim()}
                data-testid="wizard-create-submit"
                className="px-4 py-1 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 disabled:opacity-40 text-xs font-semibold text-white"
              >
                {creating ? 'Creating...' : 'Create & Open Project'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Open Folder Modal */}
      {openFolderOpen && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="orvex-modal-enter studio-floating-popover w-full max-w-md rounded-[4px] bg-[#1e1e22] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Open Existing Project Folder</h2>
              <button type="button" onClick={() => setOpenFolderOpen(false)} aria-label="Close Open Folder">
                <X className="w-4 h-4 text-zinc-400 hover:text-white" aria-hidden="true" />
              </button>
            </div>
            <input
              type="text"
              placeholder={`${defaultDir}/MyProject`}
              value={openFolderPath}
              onChange={(e) => setOpenFolderPath(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpenFolderOpen(false)}
                className="px-3.5 py-1.5 rounded-md bg-zinc-800 text-xs text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleOpenByPath}
                className="px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
              >
                Open Project
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Relocate Missing Project Modal */}
      {relocateTarget && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="orvex-modal-enter studio-floating-popover w-full max-w-md rounded-[4px] bg-[#1e1e22] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">
              Relocate &ldquo;{relocateTarget.name}&rdquo;
            </h2>
            <input
              type="text"
              value={relocatePath}
              onChange={(e) => setRelocatePath(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-3 py-2 font-mono text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRelocateTarget(null)}
                className="px-3.5 py-1.5 rounded-md bg-zinc-800 text-xs text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRelocateConfirm}
                className="px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
              >
                Update Path
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remove / Delete Project Modal */}
      {removeTarget && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="orvex-modal-enter studio-floating-popover w-full max-w-md rounded-[4px] bg-[#1e1e22] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">
              Remove &ldquo;{removeTarget.name}&rdquo; from Hub?
            </h2>
            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={deleteDisk}
                onChange={(e) => setDeleteDisk(e.target.checked)}
              />
              <span>Also delete project folder from disk (permanent)</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRemoveTarget(null)}
                className="px-3.5 py-1.5 rounded-md bg-zinc-800 text-xs text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRemoveConfirm}
                className="px-4 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-xs font-semibold text-white"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Project Backup Browser Modal (#48) */}
      {backupTarget && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="orvex-modal-enter studio-floating-popover w-full max-w-lg rounded-[4px] bg-[#1e1e22] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Backups · {backupTarget.name}
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Restoring automatically creates a pre-restore safety snapshot first.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close backups"
                onClick={() => setBackupTarget(null)}
                className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1.5">
              {backupLoading ? (
                <p className="text-xs text-zinc-400 py-4 text-center">Loading backups...</p>
              ) : backupList.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">
                  No backups saved for this project yet.
                </p>
              ) : (
                backupList.map((bk) => (
                  <div
                    key={bk.name}
                    className="p-2.5 rounded bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono text-zinc-100 truncate">
                        {bk.name}
                        {bk.isPreRestoreSafety && (
                          <span className="text-[10px] text-amber-300 ml-1.5">· Safety</span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-zinc-400">
                        {new Date(bk.createdAt).toLocaleString()} · {bk.sceneCount} scenes ·{' '}
                        {bk.fileCount} files · {formatBytesCompact(bk.sizeBytes)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {confirmRestoreBackup === bk.name ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleRestoreProjectBackup(bk.name)}
                            className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-semibold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRestoreBackup(null)}
                            className="px-2 py-1 rounded bg-zinc-800 text-[10px] text-zinc-300"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRestoreBackup(bk.name)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-100"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restore
                        </button>
                      )}
                      {confirmDeleteBackup === bk.name ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteProjectBackup(bk.name)}
                          className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-semibold"
                        >
                          Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete backup ${bk.name}`}
                          onClick={() => setConfirmDeleteBackup(bk.name)}
                          className="p-1.5 rounded text-zinc-500 hover:text-red-300 hover:bg-red-950/50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setBackupTarget(null)}
                className="px-3.5 py-1.5 rounded-md bg-zinc-800 text-xs text-zinc-200 hover:bg-zinc-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
