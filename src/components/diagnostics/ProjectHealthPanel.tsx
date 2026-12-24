import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Info,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { CSharpRuntime } from '../../engine/scripting/csharpRuntime';
import { ProjectHealthIssue, analyzeProjectHealth } from '../../engine/editor/projectHealth';
import { AssetEntry, SceneDocument, ScriptAssetFile } from '../../engine/core/types';

interface ProjectHealthPanelProps {
  scene: SceneDocument;
  assetsList: AssetEntry[];
  scripts: ScriptAssetFile[];
  csharpRuntime: CSharpRuntime;
  readOnly: boolean;
  onLocateEntity: (entityId: string) => void;
  onLocateScript: (filename: string) => void;
  onApplyFix: (issue: ProjectHealthIssue) => void;
}

export const ProjectHealthPanel: React.FC<ProjectHealthPanelProps> = ({
  scene,
  assetsList,
  scripts,
  csharpRuntime,
  readOnly,
  onLocateEntity,
  onLocateScript,
  onApplyFix,
}) => {
  const [scanTick, setScanTick] = useState(0);

  const report = useMemo(() => {
    void scanTick;
    return analyzeProjectHealth(scene, assetsList, scripts, csharpRuntime);
  }, [scene, assetsList, scripts, csharpRuntime, scanTick]);

  return (
    <div data-testid="project-health-panel" className="h-full overflow-y-auto p-2.5 bg-[#09090b] text-xs space-y-2.5">
      <div className="flex items-center justify-between gap-3 p-2 rounded bg-[#18181b] border border-white/[0.08]">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <ShieldCheck
              className={`w-4 h-4 ${
                report.score >= 85
                  ? 'text-emerald-400'
                  : report.score >= 60
                    ? 'text-amber-400'
                    : 'text-red-400'
              }`}
              aria-hidden="true"
            />
            <span className="font-semibold text-white">Health Score: {report.score}%</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-[#9aa3b5]">
            <span className="text-red-400">Critical: {report.criticalCount}</span>
            <span>·</span>
            <span className="text-orange-400">Errors: {report.errorCount}</span>
            <span>·</span>
            <span className="text-amber-400">Warnings: {report.warningCount}</span>
            <span>·</span>
            <span className="text-sky-400">Info: {report.infoCount}</span>
          </div>
        </div>

        <button
          type="button"
          data-testid="recheck-health-btn"
          onClick={() => setScanTick((t) => t + 1)}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 text-[11px] font-medium text-white"
        >
          <RefreshCw className="w-3 h-3 text-[#38bdf8]" aria-hidden="true" />
          <span>Recheck</span>
        </button>
      </div>

      {report.issues.length === 0 ? (
        <div className="p-3 rounded bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-2 text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>All scene entities, cameras, PBR materials, assets, and C# scripts passed validation cleanly.</span>
        </div>
      ) : (
        <div className="space-y-1.5">
          {report.issues.map((issue) => (
            <div
              key={issue.id}
              className={`p-2 rounded border flex items-center justify-between gap-3 ${
                issue.severity === 'Critical' || issue.severity === 'Error'
                  ? 'bg-red-500/[0.07] border-red-500/25'
                  : issue.severity === 'Warning'
                    ? 'bg-amber-500/[0.07] border-amber-500/25'
                    : 'bg-sky-500/[0.06] border-sky-500/20'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {issue.severity === 'Critical' || issue.severity === 'Error' ? (
                  <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                ) : issue.severity === 'Warning' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono uppercase text-[#8f98ab]">
                      [{issue.category}]
                    </span>
                    <span className="text-[11px] font-semibold text-white truncate">
                      {issue.title}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9aa3b5] truncate">{issue.detail}</div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {(issue.entityId || issue.scriptFilename) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (issue.scriptFilename) onLocateScript(issue.scriptFilename);
                      else if (issue.entityId) onLocateEntity(issue.entityId);
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded bg-[#27272a] hover:bg-[#3f3f46] border border-white/10 text-[10px] text-[#cfd5e0]"
                  >
                    <Crosshair className="w-3 h-3 text-[#38bdf8]" aria-hidden="true" />
                    <span>Locate</span>
                  </button>
                )}
                {issue.fixable && (
                  <button
                    type="button"
                    data-testid={`fix-health-${issue.id}`}
                    disabled={readOnly}
                    onClick={() => onApplyFix(issue)}
                    className="flex items-center gap-1 px-2 py-1 rounded bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-[10px] font-semibold text-white"
                  >
                    <Wrench className="w-3 h-3" aria-hidden="true" />
                    <span>Fix</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
