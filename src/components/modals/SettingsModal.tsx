import React, { useState } from 'react';
import { Search, Settings, X } from 'lucide-react';
import { CameraNavigationSettings } from '../../engine/scene/cameraNav';
import {
  AntiAliasingMode,
  EnvironmentSettings,
  LightingMode,
  ToneMappingMode,
  WorkspaceSettings,
} from '../../engine/core/types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  isCoreMode?: boolean;
  workspaceSettings: WorkspaceSettings;
  onUpdateWorkspaceSettings: (patch: Partial<WorkspaceSettings>) => void;
  navSettings: CameraNavigationSettings;
  onUpdateNavSettings: (patch: Partial<CameraNavigationSettings>) => void;
  environment: EnvironmentSettings;
  onUpdateEnvironment: (patch: Partial<EnvironmentSettings>) => void;
  onChangeLightingMode: (mode: LightingMode) => void;
}

type SettingsCategory = 'all' | 'camera' | 'rendering' | 'appearance' | 'editor';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  isCoreMode: isCoreModeProp,
  workspaceSettings,
  onUpdateWorkspaceSettings,
  navSettings,
  onUpdateNavSettings,
  environment,
  onUpdateEnvironment,
  onChangeLightingMode,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<SettingsCategory>('all');

  if (!open) return null;

  const isCoreMode = isCoreModeProp ?? environment.renderMode === '3DCore';
  const q = query.trim().toLowerCase();
  const matches = (cat: Exclude<SettingsCategory, 'all'>, keywords: string) => {
    if (category !== 'all' && category !== cat) return false;
    if (!q) return true;
    return keywords.toLowerCase().includes(q);
  };

  const pp = environment.postProcess;

  return (
    <div
      data-testid="settings-modal"
      data-ui-capture="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="orvex-modal-enter studio-floating-popover w-full max-w-3xl max-h-[85vh] rounded-[4px] flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#26262b] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-zinc-400" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-zinc-100">ORVEX Editor Preferences</h2>
          </div>
          <div className="flex items-center gap-2 flex-1 max-w-xs">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                placeholder="Search settings..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full h-[24px] pl-8 pr-2.5 rounded-[3px] bg-[#141417] border border-white/[0.1] text-[11px] text-white placeholder-zinc-500 focus:outline-none focus:border-[var(--orvex-accent,#0e76d8)]"
              />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-[3px] hover:bg-white/[0.08] text-zinc-400 hover:text-white"
              aria-label="Close Settings"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 min-h-0 bg-[#1e1e22]">
          <nav className="w-44 border-r border-white/[0.07] bg-[#18181c] p-2 space-y-0.5 shrink-0">
            {(
              [
                { id: 'all', label: 'All Settings' },
                { id: 'camera', label: 'Camera & WASD Fly' },
                { id: 'rendering', label: isCoreMode ? 'Rendering & Shadows' : 'Rendering & HDR' },
                { id: 'appearance', label: 'Appearance & UI' },
                { id: 'editor', label: 'Snapping & Auto-Save' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setCategory(item.id)}
                className={`w-full text-left px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium transition-colors ${
                  category === item.id
                    ? 'bg-[var(--orvex-accent,#0e76d8)] text-white'
                    : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {matches('camera', 'camera wasd fly move speed sprint mouse sensitivity smoothing invert y') && (
              <section className="space-y-2.5">
                <h3 className="text-[11px] font-semibold text-zinc-300">
                  Camera Navigation (WASD Fly &amp; Look)
                </h3>
                <div className="grid grid-cols-2 gap-3 p-3 rounded-[4px] bg-[#141417] border border-white/[0.08]">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#cfd5e0]">
                      <span>WASD Fly Speed</span>
                      <span className="font-mono">{navSettings.moveSpeed.toFixed(1)} m/s</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={30}
                      step={0.5}
                      value={navSettings.moveSpeed}
                      onChange={(e) => onUpdateNavSettings({ moveSpeed: parseFloat(e.target.value) })}
                      className="w-full accent-[#3b82f6]"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#cfd5e0]">
                      <span>Shift Sprint Multiplier</span>
                      <span className="font-mono">{navSettings.sprintMultiplier.toFixed(1)}x</span>
                    </div>
                    <input
                      type="range"
                      min={1.2}
                      max={5}
                      step={0.1}
                      value={navSettings.sprintMultiplier}
                      onChange={(e) =>
                        onUpdateNavSettings({ sprintMultiplier: parseFloat(e.target.value) })
                      }
                      className="w-full accent-[#3b82f6]"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#cfd5e0]">
                      <span>Mouse Look Sensitivity</span>
                      <span className="font-mono">{navSettings.mouseSensitivity.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={2.5}
                      step={0.05}
                      value={navSettings.mouseSensitivity}
                      onChange={(e) =>
                        onUpdateNavSettings({ mouseSensitivity: parseFloat(e.target.value) })
                      }
                      className="w-full accent-[#3b82f6]"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-[#cfd5e0] pt-3">
                    <input
                      type="checkbox"
                      checked={navSettings.invertY}
                      onChange={(e) => onUpdateNavSettings({ invertY: e.target.checked })}
                      className="accent-[#3b82f6]"
                    />
                    <span>Invert Y Look Axis</span>
                  </label>
                </div>
              </section>
            )}

            {matches('rendering', 'rendering hdr standard auto exposure sharpness render scale aa anti aliasing tone mapping shadows') && (
              <section className="space-y-2.5">
                <h3 className="text-[11px] font-semibold text-zinc-300">
                  {isCoreMode ? 'Rendering & Anti-Aliasing (3D Core)' : 'Rendering, HDR & Anti-Aliasing'}
                </h3>
                <div className="grid grid-cols-2 gap-3 p-3 rounded-[4px] bg-[#141417] border border-white/[0.08]">
                  {!isCoreMode && (
                    <label className="space-y-1">
                      <span className="block text-[11px] text-[#cfd5e0]">Lighting Pipeline Mode</span>
                      <select
                        value={pp.lightingMode ?? 'AdvancedHDR'}
                        onChange={(e) => onChangeLightingMode(e.target.value as LightingMode)}
                        className="w-full bg-[#18181b] border border-white/10 rounded px-2 py-1 text-white"
                      >
                        <option value="Standard">Standard (Fast Forward)</option>
                        <option value="AdvancedHDR">Advanced HDR (16-bit PBR + GI)</option>
                      </select>
                    </label>
                  )}
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[#cfd5e0]">Anti-Aliasing</span>
                    <select
                      value={isCoreMode && (pp.antiAliasing === 'SMAA' || pp.antiAliasing === 'TAA') ? 'FXAA' : (pp.antiAliasing ?? 'FXAA')}
                      onChange={(e) =>
                        onUpdateEnvironment({
                          qualityPreset: isCoreMode ? 'Medium' : 'Custom',
                          postProcess: {
                            ...pp,
                            antiAliasing: e.target.value as AntiAliasingMode,
                          },
                        })
                      }
                      className="w-full bg-[#18181b] border border-white/10 rounded px-2 py-1 text-white"
                    >
                      <option value="Off">Off</option>
                      <option value="FXAA">FXAA</option>
                      {!isCoreMode && <option value="SMAA">SMAA</option>}
                      {!isCoreMode && <option value="TAA">TAA (Soft Accumulation)</option>}
                    </select>
                  </label>
                  {!isCoreMode && (
                    <label className="space-y-1">
                      <span className="block text-[11px] text-[#cfd5e0]">Tone Mapping</span>
                      <select
                        value={pp.toneMappingMode}
                        onChange={(e) =>
                          onUpdateEnvironment({
                            postProcess: { ...pp, toneMappingMode: e.target.value as ToneMappingMode },
                          })
                        }
                        className="w-full bg-[#18181b] border border-white/10 rounded px-2 py-1 text-white"
                      >
                        <option value="AgX">AgX Cinematic</option>
                        <option value="ACES">ACES Filmic</option>
                        <option value="Neutral">Khronos Neutral</option>
                      </select>
                    </label>
                  )}
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#cfd5e0]">
                      <span>Render Scale</span>
                      <span className="font-mono">{Math.round((pp.renderScale ?? 1) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.0}
                      step={0.05}
                      value={pp.renderScale ?? 1.0}
                      onChange={(e) =>
                        onUpdateEnvironment({
                          qualityPreset: isCoreMode ? 'Medium' : 'Custom',
                          postProcess: { ...pp, renderScale: parseFloat(e.target.value) },
                        })
                      }
                      className="w-full accent-[#3b82f6]"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#cfd5e0]">
                      <span>Image Sharpness</span>
                      <span className="font-mono">{Math.round((pp.sharpness ?? 0.22) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={isCoreMode ? 0.35 : 1}
                      step={0.05}
                      value={pp.sharpness ?? 0.14}
                      onChange={(e) =>
                        onUpdateEnvironment({
                          qualityPreset: isCoreMode ? 'Medium' : 'Custom',
                          postProcess: { ...pp, sharpness: parseFloat(e.target.value) },
                        })
                      }
                      className="w-full accent-[#3b82f6]"
                    />
                  </label>
                  {!isCoreMode && (
                    <label className="flex items-center gap-2 text-[#cfd5e0] pt-4">
                      <input
                        type="checkbox"
                        checked={Boolean(pp.autoExposure)}
                        onChange={(e) =>
                          onUpdateEnvironment({
                            postProcess: { ...pp, autoExposure: e.target.checked },
                          })
                        }
                        className="accent-[#3b82f6]"
                      />
                      <span>Adaptive Auto-Exposure</span>
                    </label>
                  )}
                </div>
              </section>
            )}

            {matches('appearance', 'appearance theme accent font scale reduced motion') && (
              <section className="space-y-2.5">
                <h3 className="text-[11px] font-semibold text-zinc-300">
                  Appearance &amp; Accessibility
                </h3>
                <div className="grid grid-cols-2 gap-3 p-3 rounded-[4px] bg-[#141417] border border-white/[0.08]">
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[#cfd5e0]">UI Font Scale</span>
                    <select
                      value={workspaceSettings.fontScale}
                      onChange={(e) =>
                        onUpdateWorkspaceSettings({ fontScale: e.target.value as 'sm' | 'md' | 'lg' })
                      }
                      className="w-full bg-[#18181b] border border-white/10 rounded px-2 py-1 text-white"
                    >
                      <option value="sm">Compact (SM)</option>
                      <option value="md">Standard (MD)</option>
                      <option value="lg">Comfortable (LG)</option>
                    </select>
                  </label>
                  <label className="flex items-center gap-2 text-[#cfd5e0] pt-4">
                    <input
                      type="checkbox"
                      checked={Boolean(workspaceSettings.reducedMotion)}
                      onChange={(e) =>
                        onUpdateWorkspaceSettings({ reducedMotion: e.target.checked })
                      }
                      className="accent-[#3b82f6]"
                    />
                    <span>Reduced Motion Transitions</span>
                  </label>
                </div>
              </section>
            )}

            {matches('editor', 'snap grid gizmo translate rotate scale autosave recovery') && (
              <section className="space-y-2.5">
                <h3 className="text-[11px] font-semibold text-zinc-300">
                  Gizmo Snapping &amp; Auto-Save Recovery
                </h3>
                <div className="grid grid-cols-2 gap-3 p-3 rounded-[4px] bg-[#141417] border border-white/[0.08]">
                  <label className="flex items-center gap-2 text-[#cfd5e0]">
                    <input
                      type="checkbox"
                      checked={Boolean(workspaceSettings.snapEnabled)}
                      onChange={(e) =>
                        onUpdateWorkspaceSettings({ snapEnabled: e.target.checked })
                      }
                      className="accent-[#3b82f6]"
                    />
                    <span>Enable Gizmo Grid Snapping</span>
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[#cfd5e0]">Translation Step (m)</span>
                    <input
                      type="number"
                      step={0.25}
                      min={0.05}
                      max={10}
                      value={workspaceSettings.translationSnap ?? 0.5}
                      onChange={(e) =>
                        onUpdateWorkspaceSettings({
                          translationSnap: Math.max(0.05, parseFloat(e.target.value) || 0.5),
                        })
                      }
                      className="w-full bg-[#18181b] border border-white/10 rounded px-2 py-1 text-white font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[#cfd5e0]">Rotation Step (deg)</span>
                    <input
                      type="number"
                      step={5}
                      min={1}
                      max={90}
                      value={workspaceSettings.rotationSnapDeg ?? 15}
                      onChange={(e) =>
                        onUpdateWorkspaceSettings({
                          rotationSnapDeg: Math.max(1, parseFloat(e.target.value) || 15),
                        })
                      }
                      className="w-full bg-[#18181b] border border-white/10 rounded px-2 py-1 text-white font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[#cfd5e0]">Auto-Save Interval (sec)</span>
                    <input
                      type="number"
                      step={5}
                      min={5}
                      max={300}
                      value={workspaceSettings.autoSaveIntervalSec ?? 15}
                      onChange={(e) =>
                        onUpdateWorkspaceSettings({
                          autoSaveIntervalSec: Math.max(5, parseInt(e.target.value, 10) || 15),
                        })
                      }
                      className="w-full bg-[#18181b] border border-white/10 rounded px-2 py-1 text-white font-mono"
                    />
                  </label>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
