import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CornerDownLeft, Folder, Loader2, Search, Tag, X } from 'lucide-react';
import { RootBookEntry, WorkspaceEntry } from '../../types/vault';
import { VaultAPI } from '../../services/vaultBridge';
import { getTagStyle } from '../../theme/tagTheme';

interface CommandPaletteModalProps {
  isOpen: boolean;
  rootPath: string;
  rootName: string;
  workspaces: WorkspaceEntry[];
  activeWorkspace: string;
  onClose: () => void;
  onSelectWorkspace: (workspacePath: string) => void;
  onSelectNotebook: (entry: RootBookEntry) => void;
}

/**
 * Computes a fuzzy relevance score for `query` against `target`.
 * Returns null when `query` is not a subsequence of `target`.
 */
function fuzzyScore(query: string, target: string): number | null {
  const q = query.trim().toLowerCase();
  const t = target.toLowerCase();
  if (!q) return 0;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - (t.length - q.length);

  const subIdx = t.indexOf(q);
  if (subIdx !== -1) {
    const boundaryBonus = subIdx === 0 || /[\s_\-/]/.test(t[subIdx - 1]) ? 120 : 0;
    return 500 + boundaryBonus - subIdx;
  }

  let qi = 0;
  let score = 100;
  let lastMatch = -2;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      if (ti === lastMatch + 1) score += 25;
      if (ti === 0 || /[\s_\-/]/.test(t[ti - 1])) score += 15;
      lastMatch = ti;
      qi++;
    }
  }
  return qi === q.length ? score - (t.length - q.length) * 0.2 : null;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  rootPath,
  rootName,
  workspaces,
  activeWorkspace,
  onClose,
  onSelectWorkspace,
  onSelectNotebook,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [notebooks, setNotebooks] = useState<RootBookEntry[]>([]);
  const [loadingIndex, setLoadingIndex] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);

    if (rootPath) {
      setLoadingIndex(true);
      VaultAPI.listRootNotebooks()
        .then((items) => setNotebooks(items || []))
        .catch(() => setNotebooks([]))
        .finally(() => setLoadingIndex(false));
    } else {
      setNotebooks([]);
    }

    return () => window.clearTimeout(focusTimer);
  }, [isOpen, rootPath]);

  const slashIdx = query.indexOf('/');
  const isNotebookMode = slashIdx !== -1;
  const wsQuery = isNotebookMode ? query.slice(0, slashIdx).trim() : query.trim();
  const bookQuery = isNotebookMode ? query.slice(slashIdx + 1).trim() : '';

  const rankedWorkspaces = useMemo(() => {
    if (!wsQuery) {
      return [...workspaces].sort((a, b) => {
        if (a.path === activeWorkspace) return -1;
        if (b.path === activeWorkspace) return 1;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      });
    }
    return workspaces
      .map((ws) => ({ ws, score: fuzzyScore(wsQuery, ws.name) }))
      .filter((item): item is { ws: WorkspaceEntry; score: number } => item.score !== null)
      .sort((a, b) => b.score - a.score || a.ws.name.localeCompare(b.ws.name))
      .map((item) => item.ws);
  }, [workspaces, wsQuery, activeWorkspace]);

  const scopedWorkspace = useMemo(() => {
    if (!isNotebookMode) return null;
    if (!wsQuery) {
      return workspaces.find((w) => w.path === activeWorkspace) || workspaces[0] || null;
    }
    const exact = workspaces.find((w) => w.name.toLowerCase() === wsQuery.toLowerCase());
    return exact || rankedWorkspaces[0] || null;
  }, [isNotebookMode, wsQuery, workspaces, activeWorkspace, rankedWorkspaces]);

  const rankedNotebooks = useMemo(() => {
    if (!isNotebookMode || !scopedWorkspace) return [];
    const inWorkspace = notebooks.filter((b) => b.workspacePath === scopedWorkspace.path);
    if (!bookQuery) return inWorkspace;
    return inWorkspace
      .map((book) => {
        const titleScore = fuzzyScore(bookQuery, book.title);
        const tagScores = (book.tags || [])
          .map((t) => fuzzyScore(bookQuery, t))
          .filter((s): s is number => s !== null);
        const descScore = fuzzyScore(bookQuery, book.description || '');
        const bestTag = tagScores.length > 0 ? Math.max(...tagScores) - 120 : null;
        const bestDesc = descScore !== null ? descScore - 220 : null;
        const candidates = [titleScore, bestTag, bestDesc].filter((s): s is number => s !== null);
        if (candidates.length === 0) return null;
        return { book, score: Math.max(...candidates) };
      })
      .filter((item): item is { book: RootBookEntry; score: number } => item !== null)
      .sort((a, b) => b.score - a.score || a.book.title.localeCompare(b.book.title))
      .map((item) => item.book);
  }, [isNotebookMode, scopedWorkspace, notebooks, bookQuery]);

  const resultCount = isNotebookMode ? rankedNotebooks.length : rankedWorkspaces.length;

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(`[data-palette-idx="${selectedIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!isOpen) return null;

const autocompleteWorkspace = (ws: WorkspaceEntry) => {
const next = ws.name;
setQuery(next);
setSelectedIndex(0);
requestAnimationFrame(() => {
inputRef.current?.focus();
inputRef.current?.setSelectionRange(next.length, next.length);
});
};
const completeWorkspace = (ws: WorkspaceEntry) => {
setQuery(ws.name + '/');
setSelectedIndex(0);
inputRef.current?.focus();
};

  const handleConfirmSelection = () => {
    if (isNotebookMode) {
      const target = rankedNotebooks[selectedIndex];
      if (target) {
        onSelectNotebook(target);
        onClose();
      }
      return;
    }
    const targetWs = rankedWorkspaces[selectedIndex];
    if (targetWs) {
      onSelectWorkspace(targetWs.path);
      onClose();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (resultCount > 0) setSelectedIndex((prev) => (prev + 1) % resultCount);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (resultCount > 0) setSelectedIndex((prev) => (prev - 1 + resultCount) % resultCount);
      return;
    }
if (e.key === 'Tab' && !isNotebookMode) {
const targetWs = rankedWorkspaces[selectedIndex];
if (targetWs) {
e.preventDefault();
autocompleteWorkspace(targetWs);
}
return;
}
    if (
      e.key === 'ArrowRight' &&
      !isNotebookMode &&
      inputRef.current?.selectionStart === query.length
    ) {
      const targetWs = rankedWorkspaces[selectedIndex];
      if (targetWs) {
        e.preventDefault();
        completeWorkspace(targetWs);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      handleConfirmSelection();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[150] flex items-start justify-center bg-black/60 px-4 pt-[13vh] backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-700/80 bg-[#070b14]/95 shadow-2xl shadow-indigo-950/60">
        {/* Long Search Bar */}
        <div className="flex items-center gap-3 border-b border-slate-800/90 px-4 py-3.5">
          <Search size={18} className="shrink-0 text-indigo-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              rootPath
                ? `Search workspaces in ${rootName || 'root'}… add "/" to filter notebooks`
                : 'Select a root directory first…'
            }
            className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder-slate-500 outline-none"
          />
          {loadingIndex && <Loader2 size={14} className="shrink-0 animate-spin text-indigo-400" />}
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="rounded-md p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
              title="Clear"
            >
              <X size={14} />
            </button>
          )}
          <kbd className="hidden shrink-0 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-block">
            ESC
          </kbd>
        </div>

        {/* Scope Banner when "/" is entered */}
        {isNotebookMode && (
          <div className="flex items-center justify-between border-b border-slate-800/70 bg-indigo-950/30 px-4 py-2 text-[11px]">
            {scopedWorkspace ? (
              <div className="flex min-w-0 items-center gap-2 text-indigo-200">
                <Folder size={13} className="shrink-0 text-indigo-400" />
                <span className="truncate">
                  Showing notebooks inside{' '}
                  <span className="font-mono font-bold text-white">{scopedWorkspace.name}</span> only
                </span>
              </div>
            ) : (
              <span className="text-rose-300">No workspace matches &ldquo;{wsQuery}&rdquo;</span>
            )}
            <button
              type="button"
              onClick={() => {
                setQuery(wsQuery);
                inputRef.current?.focus();
              }}
              className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-indigo-300 transition hover:bg-indigo-500/20 hover:text-white"
            >
              Back to workspaces
            </button>
          </div>
        )}

        {/* Results */}
        <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-2">
          {!rootPath ? (
            <div className="px-4 py-10 text-center text-xs text-slate-400">
              Select a root directory first to search workspaces and notebooks.
            </div>
          ) : !isNotebookMode ? (
            rankedWorkspaces.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                No workspaces match &ldquo;{wsQuery}&rdquo;.
              </div>
            ) : (
              <div className="space-y-1">
                <div className="px-2.5 pb-1 pt-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Workspaces ({rankedWorkspaces.length})
                </div>
                {rankedWorkspaces.map((ws, idx) => {
                  const isSelected = idx === selectedIndex;
                  const isActive = ws.path === activeWorkspace;
                  return (
                    <div
                      key={ws.path}
                      data-palette-idx={idx}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => {
                        onSelectWorkspace(ws.path);
                        onClose();
                      }}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-xs transition ${
                        isSelected
                          ? 'border border-indigo-500/40 bg-indigo-600/20 text-white'
                          : 'border border-transparent text-slate-300 hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Folder
                          size={15}
                          className={isSelected ? 'shrink-0 text-indigo-300' : 'shrink-0 text-slate-500'}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-semibold">{ws.name}</span>
                            {isActive && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-300">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="truncate font-mono text-[10px] text-slate-500">
                            {ws.bookCount} notebook{ws.bookCount === 1 ? '' : 's'}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            completeWorkspace(ws);
                          }}
                          className="rounded-md border border-slate-700/80 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-indigo-300 transition hover:border-indigo-500/50 hover:bg-indigo-600/25 hover:text-white"
                          title={`Search notebooks inside ${ws.name}`}
                        >
                          {ws.name}/
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : !scopedWorkspace ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              No workspace matched &ldquo;{wsQuery}&rdquo;. Remove the slash to browse all workspaces.
            </div>
          ) : rankedNotebooks.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              {bookQuery
                ? `No notebooks inside "${scopedWorkspace.name}" match "${bookQuery}".`
                : `No notebooks inside "${scopedWorkspace.name}".`}
            </div>
          ) : (
            <div className="space-y-1">
              <div className="px-2.5 pb-1 pt-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {scopedWorkspace.name} / Notebooks ({rankedNotebooks.length})
              </div>
              {rankedNotebooks.map((book, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <div
                    key={book.bookPath}
                    data-palette-idx={idx}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => {
                      onSelectNotebook(book);
                      onClose();
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-xs transition ${
                      isSelected
                        ? 'border border-indigo-500/40 bg-indigo-600/20 text-white'
                        : 'border border-transparent text-slate-300 hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <BookOpen
                        size={15}
                        className={isSelected ? 'shrink-0 text-indigo-300' : 'shrink-0 text-slate-500'}
                      />
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{book.title}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                          <span className="font-mono text-indigo-300/80">{book.workspaceName}</span>
                          <span>·</span>
                          <span>
                            {book.chapterCount} ch
                          </span>
                          {(book.tags || []).slice(0, 3).map((tag) => {
                            const style = getTagStyle(tag);
                            return (
                              <span
                                key={tag}
                                className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9px] font-medium ${style.badge}`}
                              >
                                <Tag size={8} className={style.icon} />
                                {tag}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    {isSelected && <CornerDownLeft size={13} className="shrink-0 text-indigo-300" />}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-[#050811] px-4 py-2 text-[10px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[9px] text-slate-400">
                ↑↓
              </kbd>{' '}
              Navigate
            </span>
{!isNotebookMode && (
<span>
<kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[9px] text-slate-400">
Tab
</kbd>{' '}
Autocomplete
</span>
)}
            <span>
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[9px] text-slate-400">
                ↵
              </kbd>{' '}
              Open
            </span>
          </div>
          <span className="font-mono text-slate-600">Ctrl+Shift+P</span>
        </div>
      </div>
    </div>
  );
};
