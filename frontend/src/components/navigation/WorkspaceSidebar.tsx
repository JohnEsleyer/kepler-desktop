import React, { useMemo, useState } from 'react';
import { WorkspaceEntry } from '../../types/vault';
import { Folder, FolderPlus, Layers, Trash2, Home } from 'lucide-react';
import { SearchInput } from '../ui/CustomUI';

interface WorkspaceSidebarProps {
  workspaces: WorkspaceEntry[];
  activeWorkspace: string;
  rootPath?: string;
  rootName?: string;
  onSelect: (path: string) => void;
  onCloseWorkspace: (path: string) => void;
  onDeleteWorkspace?: (path: string) => void;
  onCreateWorkspace: () => void;
  onChooseRoot: () => void;
  isOpen: boolean;
}

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  workspaces,
  activeWorkspace,
  onSelect,
  rootPath = '',
  rootName = '',
  onDeleteWorkspace,
  onCreateWorkspace,
  onChooseRoot,
  isOpen,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredWorkspaces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter((ws) => ws.name.toLowerCase().includes(q));
  }, [workspaces, searchQuery]);

  if (!isOpen) return null;

  return (
    <aside className="flex w-64 shrink-0 select-none flex-col border-r border-slate-800/80 bg-[#060913]">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-slate-800/70 p-3.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
            <Layers size={14} className="text-indigo-400" />
            <span>Workspaces</span>
          </div>
          <button
            onClick={onCreateWorkspace}
            disabled={!rootPath}
            className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
            title={rootPath ? 'Create Workspace under Root' : 'Select a root directory first'}
          >
            <FolderPlus size={15} />
          </button>
        </div>

        {/* Root directory summary */}
        <div className="border-b border-slate-800/60 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Home size={12} className="shrink-0 text-slate-500" />
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-slate-300">
                  {rootName || 'Root not selected'}
                </p>
                <p className="truncate font-mono text-[9px] text-slate-600" title={rootPath}>
                  {rootPath || 'Choose a root folder to begin'}
                </p>
              </div>
            </div>
            <button
              onClick={onChooseRoot}
              className="shrink-0 rounded-md border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 transition hover:bg-slate-700 hover:text-white"
              title="Choose Root Directory"
            >
              {rootPath ? 'Change' : 'Choose'}
            </button>
          </div>
        </div>

        {/* Workspace search */}
        <div className="border-b border-slate-800/60 px-2.5 py-2">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search workspaces..."
            className="w-full"
          />
        </div>

        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {filteredWorkspaces.map((ws) => {
            const isActive = ws.path === activeWorkspace;
            return (
              <div
                key={ws.path}
                onClick={() => onSelect(ws.path)}
                className={`group flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs transition ${
                  isActive
                    ? 'border border-indigo-500/30 bg-indigo-600/20 text-indigo-200'
                    : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                }`}
                title={ws.path}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Folder size={14} className={isActive ? 'text-indigo-400' : 'text-slate-500'} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-200">{ws.name}</p>
                    <p className="truncate font-mono text-[10px] text-slate-500">
                      {ws.bookCount} notebook{ws.bookCount === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                    {ws.bookCount}
                  </span>
                  {onDeleteWorkspace && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteWorkspace(ws.path);
                      }}
                      className="p-1 text-slate-500 opacity-0 transition hover:text-rose-400 group-hover:opacity-100"
                      title="Permanently Delete Workspace from Disk"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {workspaces.length > 0 && filteredWorkspaces.length === 0 && (
            <div className="flex flex-col items-center justify-center px-3 py-6 text-center">
              <p className="text-xs font-semibold text-slate-400">No matching workspaces</p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-2 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-indigo-300 transition hover:bg-slate-700 hover:text-indigo-200"
              >
                Clear search
              </button>
            </div>
          )}

          {workspaces.length === 0 && (
            <div className="flex flex-col items-center justify-center px-3 py-8 text-center">
              <FolderPlus size={24} className="mb-2 text-slate-600" />
              {rootPath ? (
                <>
                  <p className="text-xs font-semibold text-slate-400">No workspaces yet</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                    Create a workspace folder or add one to the root.
                  </p>
                  <button
                    onClick={onCreateWorkspace}
                    className="mt-3 flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
                  >
                    <FolderPlus size={12} /> Create Workspace
                  </button>
                </>
              ) : (
                <>
                  <p className="text-xs font-semibold text-slate-400">Root directory required</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                    Select a root directory first. Its subfolders become your workspaces automatically.
                  </p>
                  <button
                    onClick={onChooseRoot}
                    className="mt-3 flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/20 px-2.5 py-1 text-xs font-medium text-indigo-200 transition hover:bg-indigo-600/30"
                  >
                    <Home size={12} /> Choose Root Directory
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
