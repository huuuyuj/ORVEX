import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Download,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type { SceneDocument } from '../../engine/core/types';

interface CloudSnapshotMeta {
  id: string;
  label: string;
  projectName: string;
  sceneName: string;
  entityCount: number;
  createdAt: string;
  sizeBytes?: number;
}

interface StorePackageItem {
  id: string;
  name: string;
  category: string;
  author: string;
  version: string;
  sizeKb: number;
  description: string;
  filename: string;
  subfolder: string;
}

interface CloudStoreModalProps {
  open: boolean;
  onClose: () => void;
  sceneDoc: SceneDocument;
  activeSceneFilename: string;
  readOnly: boolean;
  onRestoreScene: (scene: SceneDocument, sceneName: string, label: string) => void;
  onAssetsInstalled: () => void;
  onLog: (level: 'INFO' | 'WARN' | 'ERROR', category: string, message: string) => void;
}

export const CloudStoreModal: React.FC<CloudStoreModalProps> = ({
  open,
  onClose,
  sceneDoc,
  activeSceneFilename,
  readOnly,
  onRestoreScene,
  onAssetsInstalled,
  onLog,
}) => {
  const [tab, setTab] = useState<'vault' | 'store'>('vault');
  const [snapshots, setSnapshots] = useState<CloudSnapshotMeta[]>([]);
  const [snapshotLabel, setSnapshotLabel] = useState('Milestone Checkpoint');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [saveSlot, setSaveSlot] = useState('slot1');
  const [playerStateDraft, setPlayerStateDraft] = useState(
    '{\n  "checkpoint": "OrbitalDock_A",\n  "score": 420,\n  "shield": 100\n}',
  );
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  const [catalog, setCatalog] = useState<StorePackageItem[]>([]);
  const [storeQuery, setStoreQuery] = useState('');
  const [storeCategory, setStoreCategory] = useState('All');
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installedIds, setInstalledIds] = useState<Record<string, boolean>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const fetchVault = useCallback(async () => {
    try {
      const res = await fetch('/api/cloud/vault');
      const data = await res.json();
      if (res.ok && Array.isArray(data?.snapshots)) {
        setSnapshots(data.snapshots);
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchCatalog = useCallback(async () => {
    try {
      const res = await fetch('/api/store/catalog');
      const data = await res.json();
      if (res.ok && Array.isArray(data?.items)) {
        setCatalog(data.items);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setStatusMessage(null);
    void fetchVault();
    void fetchCatalog();
  }, [open, fetchVault, fetchCatalog]);

  if (!open) return null;

  const handleDeleteSnapshot = async (id: string) => {
    setVaultBusy(true);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/cloud/vault/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setStatusMessage(data?.error || 'Failed to delete snapshot.');
        return;
      }
      setConfirmDeleteId(null);
      setSnapshots((prev) => prev.filter((s) => s.id !== id));
      onLog('INFO', 'CloudVault', `Deleted cloud snapshot ${id}`);
    } catch {
      setStatusMessage('Network error deleting snapshot.');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleSaveSnapshot = async () => {
    setVaultBusy(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/cloud/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: snapshotLabel.trim() || 'Cloud Snapshot',
          sceneName: activeSceneFilename,
          scene: sceneDoc,
        }),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setStatusMessage(`Saved snapshot '${data.snapshot.label}' to Cloud Vault.`);
        onLog('INFO', 'CloudVault', `Saved snapshot '${data.snapshot.label}'`);
        await fetchVault();
      } else {
        setStatusMessage(data?.error || 'Failed to save snapshot.');
      }
    } catch (err) {
      setStatusMessage((err as Error).message);
    } finally {
      setVaultBusy(false);
    }
  };

  const handleRestore = async (id: string) => {
    if (readOnly) return;
    setVaultBusy(true);
    try {
      const res = await fetch('/api/cloud/vault/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (res.ok && data?.scene) {
        onRestoreScene(data.scene, data.sceneName || activeSceneFilename, data.label || id);
        setStatusMessage(`Restored '${data.label || id}' into active editor.`);
      } else {
        setStatusMessage(data?.error || 'Restore failed.');
      }
    } finally {
      setVaultBusy(false);
    }
  };

  const handleSyncPlayerSave = async () => {
    try {
      const parsed = JSON.parse(playerStateDraft);
      const res = await fetch('/api/cloud/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot: saveSlot, state: parsed }),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setSaveStatus(`Synced ${saveSlot} at ${new Date(data.savedAt).toLocaleTimeString()}`);
      }
    } catch (err) {
      setSaveStatus(`Invalid JSON or sync error: ${(err as Error).message}`);
    }
  };

  const handleLoadPlayerSave = async () => {
    try {
      const res = await fetch(`/api/cloud/save?slot=${encodeURIComponent(saveSlot)}`);
      const data = await res.json();
      if (res.ok && data?.exists && data.state) {
        setPlayerStateDraft(JSON.stringify(data.state.playerState ?? data.state, null, 2));
        setSaveStatus(`Loaded ${saveSlot} from Cloud Save.`);
      } else {
        setSaveStatus(`No cloud save exists yet for ${saveSlot}.`);
      }
    } catch {
      setSaveStatus('Failed to load cloud save.');
    }
  };

  const handleInstallPackage = async (pkg: StorePackageItem) => {
    setInstallingId(pkg.id);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/store/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: pkg.id }),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setInstalledIds((prev) => ({ ...prev, [pkg.id]: true }));
        setStatusMessage(`Installed '${pkg.name}' -> ${data.assetPath}`);
        onLog('INFO', 'AssetStore', `Installed ${pkg.name} (${data.assetPath})`);
        onAssetsInstalled();
      } else {
        setStatusMessage(data?.error || 'Install failed.');
      }
    } finally {
      setInstallingId(null);
    }
  };

  const filteredCatalog = catalog.filter((item) => {
    if (storeCategory !== 'All' && item.category !== storeCategory) return false;
    const q = storeQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    );
  });

  return (
    <div
      data-testid="cloud-store-modal"
      data-ui-capture="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="orvex-modal-enter studio-floating-popover w-full max-w-3xl rounded-[4px] overflow-hidden text-xs flex flex-col max-h-[85vh]"
      >
        <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#26262b] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-zinc-400" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-zinc-100">Cloud Vault &amp; Asset Store</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Cloud and Store"
            className="p-1 rounded-[3px] hover:bg-white/[0.08] text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-3 border-b border-white/[0.08] bg-[#18181c] flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setTab('vault')}
            className={`flex items-center gap-1.5 px-3 py-2 text-[11px] font-medium whitespace-nowrap border-b-2 transition-colors ${
              tab === 'vault'
                ? 'border-[var(--orvex-accent,#0e76d8)] bg-[#1e1e22] text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
            }`}
          >
            <Cloud className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
            <span>Cloud Vault &amp; Saves</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('store')}
            className={`flex items-center gap-1.5 px-3 py-2 text-[11px] font-medium whitespace-nowrap border-b-2 transition-colors ${
              tab === 'store'
                ? 'border-[var(--orvex-accent,#0e76d8)] bg-[#1e1e22] text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
            <span>Asset Store ({catalog.length})</span>
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1 bg-[#1e1e22]">
          {statusMessage && (
            <div className="px-3 py-2 rounded-sm bg-[#27272a] border border-[#38BDF8]/30 text-[11px] text-[#CBEAFB]">
              {statusMessage}
            </div>
          )}

          {tab === 'vault' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {/* Snapshots */}
              <div className="p-3 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Scene Snapshots</span>
                  <button
                    type="button"
                    onClick={() => void fetchVault()}
                    className="p-1 text-[#8F98AB] hover:text-white"
                    title="Refresh Snapshots"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={snapshotLabel}
                    onChange={(e) => setSnapshotLabel(e.target.value)}
                    placeholder="Checkpoint label"
                    className="flex-1 bg-[#18181b] border border-white/[0.12] rounded-sm px-2.5 py-1.5 text-xs text-white min-w-0"
                  />
                  <button
                    type="button"
                    disabled={vaultBusy}
                    onClick={() => void handleSaveSnapshot()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#09090b] font-semibold text-[11px] whitespace-nowrap shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Save Snapshot</span>
                  </button>
                </div>

                <div className="space-y-1.5 max-h-60 overflow-y-auto">
                  {snapshots.length === 0 ? (
                    <div className="py-6 text-center text-[11px] text-[#788296]">
                      No cloud snapshots yet. Create one above to version your scene.
                    </div>
                  ) : (
                    snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="p-2 rounded-sm bg-[#18181b] border border-white/[0.08] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-white truncate">
                            {snap.label}
                          </div>
                          <div className="text-[10px] font-mono tabular-nums text-[#8F98AB] truncate">
                            {snap.sceneName} · {snap.entityCount} entities ·{' '}
                            {new Date(snap.createdAt).toLocaleTimeString()}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={readOnly || vaultBusy}
                            onClick={() => void handleRestore(snap.id)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.1] disabled:opacity-40 text-[11px] text-white whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
                            <span>Restore</span>
                          </button>
                          {confirmDeleteId === snap.id ? (
                            <button
                              type="button"
                              disabled={readOnly || vaultBusy}
                              onClick={() => void handleDeleteSnapshot(snap.id)}
                              className="px-2 py-1 rounded-sm bg-red-600 hover:bg-red-500 text-[10px] font-semibold text-white whitespace-nowrap shrink-0"
                            >
                              Confirm
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={readOnly || vaultBusy}
                              aria-label={`Delete snapshot ${snap.label}`}
                              onClick={() => setConfirmDeleteId(snap.id)}
                              className="p-1.5 rounded-sm bg-[#27272a] hover:bg-red-950/70 border border-white/[0.1] disabled:opacity-40 text-zinc-400 hover:text-red-300"
                              title="Delete snapshot"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Player State Save Sync */}
              <div className="p-3 rounded-sm bg-[#09090b] border border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Player Cloud Save Sync</span>
                  <select
                    value={saveSlot}
                    onChange={(e) => setSaveSlot(e.target.value)}
                    className="bg-[#18181b] border border-white/[0.12] rounded-sm px-2 py-1 text-[11px] font-mono text-white"
                  >
                    <option value="slot1">slot1</option>
                    <option value="slot2">slot2</option>
                    <option value="slot3">slot3</option>
                  </select>
                </div>

                <textarea
                  rows={7}
                  value={playerStateDraft}
                  onChange={(e) => setPlayerStateDraft(e.target.value)}
                  className="w-full bg-[#18181b] border border-white/[0.1] rounded-sm p-2 text-[11px] font-mono text-[#D5DCE9] focus:outline-none focus:border-[#38BDF8]"
                />

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono text-[#8F98AB] truncate">
                    {saveStatus ?? 'Test persistent player save JSON'}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleLoadPlayerSave()}
                      className="px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.1] text-[11px] text-[#CBD3E1]"
                    >
                      Load Slot
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSyncPlayerSave()}
                      className="px-2.5 py-1 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] text-[11px] font-semibold text-white"
                    >
                      Sync Save
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search
                    className="w-3.5 h-3.5 text-[#7F889A] absolute left-2.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={storeQuery}
                    onChange={(e) => setStoreQuery(e.target.value)}
                    placeholder="Search prefabs, scripts, materials..."
                    className="w-full bg-[#09090b] border border-white/[0.12] rounded-sm pl-8 pr-3 py-1.5 text-xs text-white"
                  />
                </div>
                <div className="flex items-center gap-1">
                  {(['All', 'Prefab', 'Script', 'Material'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setStoreCategory(cat)}
                      className={`px-2.5 py-1 rounded-sm text-[11px] font-medium ${
                        storeCategory === cat
                          ? 'bg-[#3b82f6] text-white'
                          : 'bg-[#27272a] text-[#9AA3B5] hover:text-white'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {filteredCatalog.map((item) => {
                  const installed = Boolean(installedIds[item.id]);
                  const busy = installingId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-sm bg-[#09090b] border border-white/[0.08] flex flex-col justify-between gap-2"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">
                            {item.name}
                          </span>
                          <Package className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-[#8F98AB]">
                          {item.category} · {item.author} · v{item.version} · {item.sizeKb} KB
                        </div>
                        <p className="text-[11px] text-[#AEB7C8] leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                        <span className="text-[10px] font-mono text-[#7C8598] truncate">
                          Assets/{item.subfolder}/{item.filename}
                        </span>
                        <button
                          type="button"
                          disabled={busy || readOnly}
                          onClick={() => void handleInstallPackage(item)}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-sm text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            installed
                              ? 'bg-emerald-600/20 border border-emerald-500/40 text-emerald-300'
                              : 'bg-[#3b82f6] hover:bg-[#2563eb] text-white disabled:opacity-40'
                          }`}
                        >
                          {busy ? (
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          ) : installed ? (
                            <Check className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <Download className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>{installed ? 'Installed' : 'Install'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
