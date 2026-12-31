import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CornerDownLeft,
  FileText,
  Folder,
  Hash,
  Loader2,
  MessageSquareQuote,
  Search,
  Tag,
  X,
} from 'lucide-react';
import { RootBookEntry, RootSearchEntry, WorkspaceEntry } from '../../types/vault';
import { VaultAPI } from '../../services/vaultBridge';
import { getTagStyle } from '../../theme/tagTheme';
import {
  getTagColorTheme,
  parseQuickSwitchQuery,
  RankedSearchMatch,
  scoreEntryForQuery,
} from '../../lib/tagColors';

interface CommandPaletteModalProps {
  isOpen: boolean;
  rootPath: string;
  rootName: string;
  workspaces: WorkspaceEntry[];
  activeWorkspace: string;
  onClose: () => void;
  onSelectWorkspace: (workspacePath: string) => void;
  onSelectNotebook: (entry: RootBookEntry) => void;
  onSelectEntry?: (entry: RootSearchEntry) => void;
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

type PaletteItem =
  | { kind: 'workspace'; ws: WorkspaceEntry }
  | { kind: 'notebook'; book: RootBookEntry }
  | { kind: 'entry'; match: RankedSearchMatch };

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  rootPath,
  rootName,
  workspaces,
  activeWorkspace,
  onClose,
  onSelectWorkspace,
  onSelectNotebook,
  onSelectEntry,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [notebooks, setNotebooks] = useState<RootBookEntry[]>([]);
  const [searchEntries, setSearchEntries] = useState<RootSearchEntry[]>([]);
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
      Promise.all([
        VaultAPI.listRootNotebooks().catch(() => [] as RootBookEntry[]),
        VaultAPI.listRootSearchEntries().catch(() => [] as RootSearchEntry[]),
      ])
        .then(([books, entries]) => {
          setNotebooks(books || []);
          setSearchEntries(entries || []);
        })
        .finally(() => setLoadingIndex(false));
    } else {
      setNotebooks([]);
      setSearchEntries([]);
    }

    return () => window.clearTimeout(focusTimer);
  }, [isOpen, rootPath]);

  const parsedQuery = useMemo(() => parseQuickSwitchQuery(query), [query]);
  const isTagOrIdMode = parsedQuery.isQueryMode;

  const slashIdx = query.indexOf('/');
  const isNotebookMode = !isTagOrIdMode && slashIdx !== -1;
  const wsQuery = isNotebookMode ? query.slice(0, slashIdx).trim() : query.trim();
  const bookQuery = isNotebookMode ? query.slice(slashIdx + 1).trim() : '';

  const rankedWorkspaces = useMemo(() => {
    if (isTagOrIdMode || isNotebookMode) return [];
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
  }, [workspaces, wsQuery, activeWorkspace, isTagOrIdMode, isNotebookMode]);

  const scopedWorkspace = useMemo(() => {
    if (!isNotebookMode) return null;
    if (!wsQuery) {
      return workspaces.find((w) => w.path === activeWorkspace) || workspaces[0] || null;
    }
    const exact = workspaces.find((w) => w.name.toLowerCase() === wsQuery.toLowerCase());
    return exact || workspaces.find((w) => fuzzyScore(wsQuery, w.name) !== null) || null;
  }, [isNotebookMode, wsQuery, workspaces, activeWorkspace]);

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

  const rankedEntries = useMemo<RankedSearchMatch[]>(() => {
    if (isNotebookMode) return [];
    const trimmed = query.trim();
    if (!trimmed) return [];

    // Bare "@", "#", or '"' shows tagged items (or all items for "@") right away.
    const bareTriggerOnly =
      isTagOrIdMode &&
      parsedQuery.ids.length === 0 &&
      parsedQuery.keywords.length === 0 &&
      parsedQuery.sentences.length === 0 &&
      !parsedQuery.remainder;

    if (bareTriggerOnly) {
      const wantsAll = query.includes('@');
      return searchEntries
        .filter((e) => wantsAll || (e.tags && e.tags.length > 0))
        .slice(0, 40)
        .map((entry) => ({
          entry,
          score: entry.tags && entry.tags.length > 0 ? 10 : 1,
          displayTag: entry.tags && entry.tags.length > 0 ? entry.tags[0] : null,
          matchedKeywords: [],
          bestSentence: entry.tags?.[0]?.sentences?.[0] || null,
          matchedId: false,
        }));
    }

    const matches: RankedSearchMatch[] = [];
    for (const entry of searchEntries) {
      const m = scoreEntryForQuery(entry, parsedQuery);
      if (m) matches.push(m);
    }
    matches.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title));
    return matches.slice(0, 50);
  }, [isNotebookMode, isTagOrIdMode, parsedQuery, query, searchEntries]);

  const flatItems = useMemo<PaletteItem[]>(() => {
    if (isNotebookMode) {
      return rankedNotebooks.map((book) => ({ kind: 'notebook', book }));
    }
    if (isTagOrIdMode) {
      return rankedEntries.map((match) => ({ kind: 'entry', match }));
    }
    return [
      ...rankedWorkspaces.map((ws) => ({ kind: 'workspace' as const, ws })),
      ...rankedEntries.map((match) => ({ kind: 'entry' as const, match })),
    ];
  }, [isNotebookMode, isTagOrIdMode, rankedNotebooks, rankedWorkspaces, rankedEntries]);

  const resultCount = flatItems.length;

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

  const insertTokenPrefix = (token: string) => {
    const next = query ? `${query.trimEnd()} ${token}` : token;
    setQuery(next);
    setSelectedIndex(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(next.length, next.length);
    });
  };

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

  const activateItem = (item: PaletteItem) => {
    if (item.kind === 'workspace') {
      onSelectWorkspace(item.ws.path);
      onClose();
    } else if (item.kind === 'notebook') {
      onSelectNotebook(item.book);
      onClose();
    } else {
      onSelectEntry?.(item.match.entry);
      onClose();
    }
  };

  const handleConfirmSelection = () => {
    const item = flatItems[selectedIndex];
    if (item) activateItem(item);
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
    if (e.key === 'Tab' && !isNotebookMode && !isTagOrIdMode) {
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
      !isTagOrIdMode &&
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

  const renderEntryRow = (match: RankedSearchMatch, idx: number) => {
    const isSelected = idx === selectedIndex;
    const { entry, displayTag, matchedKeywords, bestSentence } = match;
    const theme = getTagColorTheme(displayTag?.color);
    const hasCustomTag = Boolean(displayTag);
    const relativeLoc =
      entry.itemKind === 'subpage'
        ? `${entry.workspaceName} / ${entry.bookTitle} / Subpage`
        : `${entry.workspaceName} / ${entry.bookTitle} / ${entry.volumeTitle}`;

    const keywordsToShow =
      matchedKeywords.length > 0
        ? matchedKeywords
        : (displayTag?.keywords || []).slice(0, 4);

    return (
      <div
        key={`${entry.bookId}-${entry.id}-${entry.itemKind}`}
        data-palette-idx={idx}
        onMouseEnter={() => setSelectedIndex(idx)}
        onClick={() => activateItem({ kind: 'entry', match })}
        className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-xs transition ${
          isSelected
            ? `${hasCustomTag ? theme.border : 'border-indigo-500/45'} ${hasCustomTag ? theme.bgActive : 'bg-indigo-600/20'} text-white`
            : `${hasCustomTag ? `${theme.border} ${theme.bg}` : 'border-transparent'} text-slate-200 hover:bg-slate-800/60`
        }`}
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-base ${
              hasCustomTag ? `${theme.border} ${theme.bgActive}` : 'border-slate-700/80 bg-slate-900 text-slate-400'
            }`}
          >
            {displayTag?.emoji ? (
              <span>{displayTag.emoji}</span>
            ) : entry.itemKind === 'subpage' ? (
              <FileText size={14} className={hasCustomTag ? theme.text : 'text-cyan-400'} />
            ) : (
              <BookOpen size={14} className={hasCustomTag ? theme.text : 'text-indigo-400'} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate font-semibold text-white">{entry.title}</span>
              <span
                className={`shrink-0 rounded px-1 py-0 font-mono text-[9px] font-bold uppercase ${
                  entry.itemKind === 'subpage'
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : 'bg-indigo-500/15 text-indigo-300'
                }`}
              >
                {entry.itemKind === 'subpage' ? 'Page' : 'Ch'}
              </span>
              <span className="shrink-0 rounded bg-black/40 px-1.5 py-0 font-mono text-[9px] text-slate-400">
                @{entry.shortId}
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
              {relativeLoc}
            </p>
            {(keywordsToShow.length > 0 || bestSentence) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {keywordsToShow.slice(0, 4).map((kw) => (
                  <span
                    key={kw}
                    className={`rounded-full border px-1.5 py-0 text-[9px] font-medium ${theme.chip}`}
                  >
                    #{kw}
                  </span>
                ))}
                {bestSentence && (
                  <span className="truncate text-[10px] italic text-slate-300">
                    &ldquo;{bestSentence}&rdquo;
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        {isSelected && (
          <CornerDownLeft size={13} className={`shrink-0 ${hasCustomTag ? theme.text : 'text-indigo-300'}`} />
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[150] flex items-start justify-center bg-black/60 px-4 pt-[11vh] backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-700/80 bg-[#070b14]/95 shadow-2xl shadow-indigo-950/60">
        {/* Search Bar */}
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
                ? 'Search workspaces, #keyword, "sentence", @id, or ws/book…'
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

        {/* Query Syntax Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 bg-[#050811] px-4 py-1.5 text-[10px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => insertTokenPrefix('#')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-indigo-300 transition hover:border-indigo-500/40 hover:bg-slate-800"
            >
              <Hash size={10} /> keyword
            </button>
            <button
              type="button"
              onClick={() => insertTokenPrefix('"')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-emerald-300 transition hover:border-emerald-500/40 hover:bg-slate-800"
            >
              <MessageSquareQuote size={10} /> &quot;sentence&quot;
            </button>
            <button
              type="button"
              onClick={() => insertTokenPrefix('@')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-amber-300 transition hover:border-amber-500/40 hover:bg-slate-800"
            >
              @id
            </button>
          </div>
          {isTagOrIdMode && (
            <span className="font-mono text-indigo-300">
              Query mode · {rankedEntries.length} match{rankedEntries.length === 1 ? '' : 'es'}
            </span>
          )}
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
        <div ref={listRef} className="max-h-[54vh] overflow-y-auto p-2">
          {!rootPath ? (
            <div className="px-4 py-10 text-center text-xs text-slate-400">
              Select a root directory first to search workspaces, notebooks, chapters, and tags.
            </div>
          ) : isTagOrIdMode ? (
            rankedEntries.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                No chapters or subpages match <span className="font-mono text-slate-300">{query}</span>.
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="px-2.5 pb-1 pt-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Chapters & Subpages ({rankedEntries.length})
                </div>
                {rankedEntries.map((m, idx) => renderEntryRow(m, idx))}
              </div>
            )
          ) : isNotebookMode ? (
            !scopedWorkspace ? (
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
                      onClick={() => activateItem({ kind: 'notebook', book })}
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
                            <span>{book.chapterCount} ch</span>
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
            )
          ) : rankedWorkspaces.length === 0 && rankedEntries.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              No workspaces, chapters, or subpages match &ldquo;{wsQuery}&rdquo;.
            </div>
          ) : (
            <div className="space-y-3">
              {rankedWorkspaces.length > 0 && (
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
                        onClick={() => activateItem({ kind: 'workspace', ws })}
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
              )}

              {rankedEntries.length > 0 && (
                <div className="space-y-1.5">
                  <div className="px-2.5 pb-1 pt-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Chapters & Subpages ({rankedEntries.length})
                  </div>
                  {rankedEntries.map((m, i) => renderEntryRow(m, rankedWorkspaces.length + i))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-[#050811] px-4 py-2 text-[10px] text-slate-500">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[9px] text-slate-400">
                ↑↓
              </kbd>{' '}
              Navigate
            </span>
            {!isNotebookMode && !isTagOrIdMode && (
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
          <span className="font-mono text-slate-600">
            {rootName ? `${rootName} · ` : ''}Ctrl+Shift+P
          </span>
        </div>
      </div>
    </div>
  );
};
