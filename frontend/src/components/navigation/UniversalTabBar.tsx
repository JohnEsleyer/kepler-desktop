import React from 'react';
import { TabItem } from '../../types/vault';
import { BookOpen, X, Home, PanelLeft, Layers, Search, Settings } from 'lucide-react';

interface UniversalTabBarProps {
  tabs: TabItem[];
  activeTabId: string | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string, e: React.MouseEvent) => void;
  onCloseAllTabs: () => void;
  onHomeClick: () => void;
  onToggleSidebar: () => void;
  onOpenCommandPalette?: () => void;
  onOpenWorkspaceSettings?: () => void;
  isSidebarOpen: boolean;
}

export const UniversalTabBar: React.FC<UniversalTabBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onCloseAllTabs,
  onHomeClick,
  onToggleSidebar,
  onOpenCommandPalette,
  onOpenWorkspaceSettings,
  isSidebarOpen,
}) => {
  return (
    <div className="flex h-10 w-full select-none items-center justify-between border-b border-slate-800/80 bg-[#050811] px-2">
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        <button
          onClick={onToggleSidebar}
          className={`shrink-0 rounded-lg p-1.5 transition ${
            isSidebarOpen
              ? 'bg-indigo-950/40 text-indigo-400'
              : 'text-slate-400 hover:bg-slate-800 hover:text-white'
          }`}
          title="Toggle Workspaces Panel"
        >
          <PanelLeft size={15} />
        </button>

        <button
          onClick={onHomeClick}
          className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
            activeTabId === null
              ? 'border border-indigo-500/20 bg-indigo-600/20 text-indigo-200'
              : 'text-slate-400 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <Home size={14} />
          <span>Bookshelf</span>
        </button>

        <div className="mx-1 h-4 w-[1px] shrink-0 bg-slate-800" />

        {/* Tabs list */}
        <div className="flex flex-1 items-center gap-1 overflow-x-auto scrollbar-none">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => onSelectTab(tab.id)}
                className={`group flex max-w-[200px] shrink-0 cursor-pointer items-center gap-2 rounded-lg px-3 py-1 text-xs font-medium transition ${
                  isActive
                    ? 'border border-slate-700 bg-slate-800/90 text-white shadow-sm'
                    : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-300'
                }`}
                title={`${tab.title} — ${tab.workspacePath}`}
              >
                <BookOpen size={13} className={isActive ? 'text-indigo-400' : 'text-slate-500'} />
                <span className="truncate">{tab.title}</span>
                <button
                  onClick={(e) => onCloseTab(tab.id, e)}
                  className="rounded p-0.5 text-slate-500 opacity-60 transition hover:bg-slate-700 hover:text-white hover:opacity-100"
                  title="Close tab"
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-1 ml-2">
        {tabs.length > 0 && (
          <button
            onClick={onCloseAllTabs}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-800/80 bg-slate-900/60 px-2 py-1 text-[11px] font-medium text-slate-400 transition hover:border-rose-900/40 hover:bg-rose-950/30 hover:text-rose-300"
            title="Clear all open tabs"
          >
            <Layers size={12} className="opacity-70" />
            <span>Clear Tabs</span>
          </button>
        )}

        {onOpenCommandPalette && (
          <button
            onClick={onOpenCommandPalette}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-800/80 bg-slate-900/60 px-2 py-1 text-[11px] font-medium text-slate-400 transition hover:border-indigo-500/40 hover:bg-slate-800 hover:text-white"
            title="Search Root Workspaces & Notebooks (Ctrl+Shift+P)"
          >
            <Search size={12} />
            <span className="hidden font-mono text-[10px] text-slate-500 sm:inline">Ctrl+Shift+P</span>
          </button>
        )}

        {onOpenWorkspaceSettings && (
          <button
            onClick={onOpenWorkspaceSettings}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            title="Workspace Settings & Subpages Integrity"
          >
            <Settings size={14} />
          </button>
        )}
      </div>
    </div>
  );
};
