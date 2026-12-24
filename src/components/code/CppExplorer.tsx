import React, { useEffect, useState } from 'react';
import { Check, Copy, FileCode2 } from 'lucide-react';

interface CppFileMeta {
  path: string;
  size: number;
}

export const CppExplorer: React.FC = () => {
  const [files, setFiles] = useState<CppFileMeta[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('CMakeLists.txt');
  const [content, setContent] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/cpp-files')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.files)) {
          setFiles(data.files);
          if (data.files.some((f: CppFileMeta) => f.path === 'CMakeLists.txt')) {
            setSelectedPath('CMakeLists.txt');
          } else if (data.files.length > 0) {
            setSelectedPath(data.files[0].path);
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedPath) return;
    fetch(`/api/cpp-file?path=${encodeURIComponent(selectedPath)}`)
      .then((res) => res.json())
      .then((data) => {
        if (typeof data.content === 'string') {
          setContent(data.content);
        }
      })
      .catch(() => {});
  }, [selectedPath]);

  const handleCopy = () => {
    navigator.clipboard?.writeText(content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="flex-1 flex min-h-0 bg-[#09090b]">
      <aside className="w-80 shrink-0 border-r border-white/[0.08] bg-[#18181b] flex flex-col min-h-0">
        <div className="px-3 py-2 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-xs font-semibold text-white">C++20 / CMake Workspace</h2>
          <span className="text-[11px] font-mono tabular-nums text-[#64748B]">{files.length} files</span>
        </div>
        <div className="flex-1 overflow-y-auto py-1">
          {files.map((file) => {
            const active = file.path === selectedPath;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full px-3 py-1.5 flex items-center justify-between text-left text-xs transition-colors ${
                  active
                    ? 'bg-[#27272a] text-white'
                    : 'text-[#cbd3e1] hover:bg-white/[0.04]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0 truncate font-mono text-[11px]">
                  <FileCode2
                    className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#3b82f6]' : 'text-[#64748B]'}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{file.path}</span>
                </span>
                <span className="text-[10px] font-mono tabular-nums text-[#64748B] shrink-0 ml-2">
                  {(file.size / 1024).toFixed(1)}k
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#09090b]">
        <div className="h-9 px-4 border-b border-white/[0.08] bg-[#18181b] flex items-center justify-between">
          <span className="text-xs font-mono text-[#E6EBF5] truncate">{selectedPath}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#27272a] hover:bg-white/10 border border-white/[0.08] text-[11px] text-[#E6EBF5] whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy Source</span>
              </>
            )}
          </button>
        </div>
        <div className="flex-1 overflow-auto p-4">
          <pre className="text-xs font-mono text-[#d7dce5] leading-relaxed whitespace-pre">
            {content}
          </pre>
        </div>
      </main>
    </div>
  );
};
