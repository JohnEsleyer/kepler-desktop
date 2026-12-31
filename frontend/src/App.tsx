import React, { useEffect, useMemo, useRef, useState } from 'react';
import { VaultAPI, LocalSyncAPI, IncomingTransferState } from './services/vaultBridge';
import { Book, RootBookEntry, RootSearchEntry, VaultScanResult, TabItem } from './types/vault';
import { Bookshelf } from './components/Bookshelf';
import { Workspace, WorkspaceNavigateRequest } from './components/Workspace';
import { WorkspaceSidebar } from './components/navigation/WorkspaceSidebar';
import { UniversalTabBar } from './components/navigation/UniversalTabBar';
import { BookSettingsModal } from './components/modals/BookSettingsModal';
import { WorkspaceSettingsModal } from './components/modals/WorkspaceSettingsModal';
import { ActivityLogsPage } from './components/ActivityLogsPage';
import { DialogProvider, useDialog } from './components/ui/CustomUI';
import { DeviceTransferModal } from './components/modals/DeviceTransferModal';
import { IncomingTransferModal } from './components/modals/IncomingTransferModal';
import { CommandPaletteModal } from './components/modals/CommandPaletteModal';
import { Events } from '@wailsio/runtime';

const TABS_STORAGE_KEY = 'kepler:open_tabs';
const ACTIVE_TAB_STORAGE_KEY = 'kepler:active_tab_id';

function loadPersistedTabs(): TabItem[] {
  try {
    const raw = localStorage.getItem(TABS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is TabItem =>
        Boolean(t) &&
        typeof t.id === 'string' &&
        typeof t.bookId === 'string' &&
        typeof t.bookPath === 'string' &&
        typeof t.title === 'string' &&
        typeof t.workspacePath === 'string'
    );
  } catch {
    return [];
  }
}

function loadPersistedActiveTabId(initialTabs: TabItem[]): string | null {
  try {
    const saved = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    if (saved && initialTabs.some((t) => t.id === saved)) {
      return saved;
    }
  } catch {}
  return null;
}

function AppContent() {
  const { showAlert, showConfirm, showPrompt } = useDialog();
  const [scanResult, setScanResult] = useState<VaultScanResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  // Sidebar & Universal Tabs
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [tabs, setTabs] = useState<TabItem[]>(() => loadPersistedTabs());
  const [activeTabId, setActiveTabId] = useState<string | null>(() =>
    loadPersistedActiveTabId(tabs)
  );
  const isInitialLoadRef = useRef(true);

  useEffect(() => {
    try {
      localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(tabs));
    } catch {}
  }, [tabs]);

  useEffect(() => {
    try {
      if (activeTabId) {
        localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTabId);
      } else {
        localStorage.removeItem(ACTIVE_TAB_STORAGE_KEY);
      }
    } catch {}
  }, [activeTabId]);

  // Keep opened books around so tabs remain usable while another workspace is
  // active in the sidebar.
  const [bookCache, setBookCache] = useState<Record<string, Book>>({});

  // Book Settings Modal & Global Workspace Settings Modal
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isWorkspaceSettingsOpen, setIsWorkspaceSettingsOpen] = useState<boolean>(false);
  const [isTransferOpen, setIsTransferOpen] = useState<boolean>(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState<boolean>(false);
  const [incomingTransfer, setIncomingTransfer] = useState<IncomingTransferState | null>(null);
  const [workspaceNavRequest, setWorkspaceNavRequest] = useState<WorkspaceNavigateRequest | null>(null);

  // Global Ctrl+Shift+P / Cmd+Shift+P shortcut for root workspace/notebook search palette.
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        e.stopPropagation();
        setIsPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown, true);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown, true);
  }, []);

  useEffect(() => {
    const off = Events.On('sync:incoming', (event: any) => {
      const payload = (Array.isArray(event?.data) ? event.data[0] : event?.data) as IncomingTransferState | undefined;
      if (!payload || !payload.id) return;
      setIncomingTransfer(payload);
      if (payload.phase === 'done') {
        void loadVault();
      }
    });
    return () => {
      if (typeof off === 'function') off();
    };
  }, []);
  const [isActivityLogsOpen, setIsActivityLogsOpen] = useState<boolean>(false);

  const mergeBooksIntoCache = (books: Book[]) => {
    setBookCache((prev) => {
      const next = { ...prev };
      for (const book of books) next[book.path] = book;
      return next;
    });
  };

  const loadVault = async () => {
    try {
      setLoading(true);
      let res = await VaultAPI.scanVault();
      const scanForPrune = res;
      const validWsPaths = new Set((res.workspaces || []).map((w) => w.path));

      // Prune tabs whose workspace was removed or whose book in the active
      // workspace was deleted.
      setTabs((prev) => {
        const cleaned = prev.filter((t) => {
          if (t.workspacePath && !validWsPaths.has(t.workspacePath)) return false;
          if (t.workspacePath === scanForPrune.vaultPath) {
            return scanForPrune.books.some((b) => b.path === t.bookPath);
          }
          return true;
        });
        setActiveTabId((cur) => {
          if (cur && !cleaned.some((t) => t.id === cur)) {
            return cleaned.length > 0 ? cleaned[0].id : null;
          }
          return cur;
        });
        return cleaned;
      });

      // On startup only, if the persisted active tab belongs to another valid
      // workspace, switch to that workspace before rendering it.
      if (isInitialLoadRef.current) {
        isInitialLoadRef.current = false;
        const currentTabs = tabs;
        const targetActiveId = activeTabId;
        const activeRestored = currentTabs.find((t) => t.id === targetActiveId);
        if (
          activeRestored &&
          activeRestored.workspacePath &&
          activeRestored.workspacePath !== res.vaultPath &&
          validWsPaths.has(activeRestored.workspacePath)
        ) {
          res = await VaultAPI.switchWorkspace(activeRestored.workspacePath);
        }
      }

      setScanResult(res);
      mergeBooksIntoCache(res.books);
    } catch (err) {
      console.error('Failed to scan vault:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVault();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Refresh when another device pushes state to us or when a workspace is opened externally.
  const loadVaultRef = useRef(loadVault);
  loadVaultRef.current = loadVault;
  useEffect(() => {
    let offRefreshed: (() => void) | undefined;
    let offOpened: (() => void) | undefined;
    try {
      offRefreshed = Events.On('vault:refreshed', () => {
        loadVaultRef.current();
      });
      offOpened = Events.On('workspace:opened', () => {
        loadVaultRef.current();
      });
    } catch {}
    return () => {
      try { offRefreshed?.(); } catch {}
      try { offOpened?.(); } catch {}
    };
  }, []);

  const handleSwitchWorkspace = async (path: string) => {
    // Instantly navigate back to the main screen (books list)
    setActiveTabId(null);
    setIsActivityLogsOpen(false);
    if (scanResult?.vaultPath === path) return;
    try {
      setLoading(true);
      const res = await VaultAPI.switchWorkspace(path);
      setScanResult(res);
      mergeBooksIntoCache(res.books);
    } catch (e) {
      showAlert('Error', `Could not switch workspace: ${e}`);
    } finally {
      setLoading(false);
    }
  };

  const handleCloseWorkspace = async (path: string) => {
    const ok = await showConfirm({
      title: 'Close Workspace',
      message: `Remove "${path}" from your workspaces sidebar? Files will remain on disk.`,
      confirmText: 'Remove',
      isDanger: false,
    });
    if (!ok) return;

    try {
      const res = await VaultAPI.closeWorkspace(path);
      setScanResult(res);
      mergeBooksIntoCache(res.books);

      // Remove any tabs belonging to this closed workspace.
      setTabs((prev) => {
        const remaining = prev.filter((t) => t.workspacePath !== path);
        setActiveTabId((current) => {
          if (current && !remaining.some((t) => t.id === current)) {
            return remaining.length > 0 ? remaining[0].id : null;
          }
          return current;
        });
        return remaining;
      });
    } catch (e) {
      showAlert('Error', `${e}`);
    }
  };

  const handleDeleteWorkspace = async (path: string) => {
    const ok = await showConfirm({
      title: 'Delete Entire Workspace',
      message: `PERMANENTLY DELETE "${path}" and all notebooks inside from your disk? This action CANNOT be undone.`,
      confirmText: 'Delete Permanently',
      isDanger: true,
    });
    if (!ok) return;

    try {
      setLoading(true);
      const res = await VaultAPI.deleteWorkspace(path);
      setScanResult(res);
      mergeBooksIntoCache(res.books);

      setTabs((prev) => {
        const remaining = prev.filter((t) => t.workspacePath !== path);
        setActiveTabId((current) => {
          if (current && !remaining.some((t) => t.id === current)) {
            return remaining.length > 0 ? remaining[0].id : null;
          }
          return current;
        });
        return remaining;
      });
    } catch (e) {
      showAlert('Delete Workspace Failed', `${e}`);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenFolder = async () => {
    try {
      const dir = await VaultAPI.chooseRootFolder();
      if (dir) {
        setActiveTabId(null);
        await loadVault();
      }
    } catch (e) {
      showAlert('Error', `${e}`);
    }
  };

  const handleCreateWorkspace = async () => {
    if (!scanResult?.rootPath) {
      showAlert('Root Directory Required', 'Select a root directory before creating workspaces.');
      return;
    }
    const name = await showPrompt({
      title: 'New Workspace',
      message: `Create a new workspace folder inside "${scanResult.rootName || scanResult.rootPath}".`,
      placeholder: 'Workspace name...',
      confirmText: 'Create',
    });
    if (!name || !name.trim()) return;
    try {
      setLoading(true);
      const res = await VaultAPI.createWorkspace(name.trim());
      setActiveTabId(null);
      setScanResult(res);
      mergeBooksIntoCache(res.books);
    } catch (e) {
      showAlert('Create Workspace Failed', `${e}`);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectRoot = async () => {
    await handleOpenFolder();
  };

  const handleOpenBook = (book: Book, workspacePathOverride?: string) => {
    const workspacePath = workspacePathOverride ?? scanResult?.vaultPath ?? '';
    const existing = tabs.find(
      (t) => t.bookId === book.meta.id && t.bookPath === book.path
    );
    const openedAt = Date.now();
    const updatedBook: Book = { ...book, meta: { ...book.meta, lastOpenedAt: openedAt } };
    book.meta.lastOpenedAt = openedAt;
    setBookCache((prev) => ({ ...prev, [book.path]: updatedBook }));
    // Record last-opened in book.json for Recently Opened sorting.
    VaultAPI.touchBookOpened(book.path).catch((e) => console.warn('Failed to record opened time:', e));
    setScanResult((prev) =>
      prev
        ? {
            ...prev,
            books: prev.books.map((b) => (b.path === book.path ? updatedBook : b)),
          }
        : prev
    );

    if (existing) {
      // Queue/MRU order: move the most recently opened tab to the leftmost position.
      setTabs((prev) => {
        const current = prev.find((t) => t.id === existing.id) || existing;
        return [
          { ...current, title: book.meta.title, lastOpenedAt: openedAt },
          ...prev.filter((t) => t.id !== existing.id),
        ];
      });
      setActiveTabId(existing.id);
      return;
    }

    const lastChapterIndex = Math.max(0, (book.chapters?.length || 1) - 1);
    const newTab: TabItem = {
      id: `tab-${book.meta.id}-${Date.now()}`,
      workspacePath,
      bookId: book.meta.id,
      bookPath: book.path,
      title: book.meta.title,
      activeChapterIndex: lastChapterIndex,
      lastOpenedAt: openedAt,
    };
    setTabs((prev) => [newTab, ...prev]);
    setActiveTabId(newTab.id);
  };

  const handleOpenBookFromPalette = async (entry: RootBookEntry) => {
    setIsActivityLogsOpen(false);
    try {
      let targetBooks = scanResult?.books || [];
      if (!scanResult || scanResult.vaultPath !== entry.workspacePath) {
        setLoading(true);
        const res = await VaultAPI.switchWorkspace(entry.workspacePath);
        setScanResult(res);
        mergeBooksIntoCache(res.books);
        targetBooks = res.books;
      }
      const matched =
        targetBooks.find((b) => b.path === entry.bookPath) ||
        targetBooks.find((b) => b.meta.id === entry.id) ||
        bookCache[entry.bookPath];
      if (matched) {
        handleOpenBook(matched, entry.workspacePath);
      } else {
        showAlert('Notebook Not Found', `Could not open "${entry.title}" inside "${entry.workspaceName}".`);
      }
    } catch (e) {
      showAlert('Error', `Could not open notebook: ${e}`);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenEntryFromPalette = async (entry: RootSearchEntry) => {
    setIsActivityLogsOpen(false);
    try {
      let targetBooks = scanResult?.books || [];
      if (!scanResult || scanResult.vaultPath !== entry.workspacePath) {
        setLoading(true);
        const res = await VaultAPI.switchWorkspace(entry.workspacePath);
        setScanResult(res);
        mergeBooksIntoCache(res.books);
        targetBooks = res.books;
      }
      const matched =
        targetBooks.find((b) => b.path === entry.bookPath) ||
        targetBooks.find((b) => b.meta.id === entry.bookId) ||
        bookCache[entry.bookPath];
      if (!matched) {
        showAlert('Item Not Found', `Could not open "${entry.title}" inside "${entry.bookTitle}".`);
        return;
      }

      const resolvedChIdx =
        entry.itemKind === 'chapter'
          ? (() => {
              const byId = matched.chapters.findIndex((c) => c.id === entry.id);
              if (byId !== -1) return byId;
              const byFile = matched.chapters.findIndex((c) => c.fileName === entry.fileName);
              if (byFile !== -1) return byFile;
              return Math.max(0, Math.min(entry.chapterIndex, Math.max(0, matched.chapters.length - 1)));
            })()
          : Math.max(0, (matched.chapters?.length || 1) - 1);

      const openedAt = Date.now();
      const updatedBook: Book = { ...matched, meta: { ...matched.meta, lastOpenedAt: openedAt } };
      matched.meta.lastOpenedAt = openedAt;
      setBookCache((prev) => ({ ...prev, [matched.path]: updatedBook }));
      VaultAPI.touchBookOpened(matched.path).catch(() => {});

      const existing = tabs.find(
        (t) => t.bookId === matched.meta.id && t.bookPath === matched.path
      );
      if (existing) {
        setTabs((prev) => {
          const cur = prev.find((t) => t.id === existing.id) || existing;
          return [
            {
              ...cur,
              title: matched.meta.title,
              activeChapterIndex:
                entry.itemKind === 'chapter' ? resolvedChIdx : cur.activeChapterIndex,
              lastOpenedAt: openedAt,
            },
            ...prev.filter((t) => t.id !== existing.id),
          ];
        });
        setActiveTabId(existing.id);
      } else {
        const newTab: TabItem = {
          id: `tab-${matched.meta.id}-${openedAt}`,
          workspacePath: entry.workspacePath,
          bookId: matched.meta.id,
          bookPath: matched.path,
          title: matched.meta.title,
          activeChapterIndex: resolvedChIdx,
          lastOpenedAt: openedAt,
        };
        setTabs((prev) => [newTab, ...prev]);
        setActiveTabId(newTab.id);
      }

      setWorkspaceNavRequest({
        id: openedAt,
        bookPath: matched.path,
        chapterIndex: entry.itemKind === 'chapter' ? resolvedChIdx : undefined,
        subpageId: entry.itemKind === 'subpage' ? entry.id : null,
      });
    } catch (e) {
      showAlert('Error', `Could not open item: ${e}`);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectTab = async (tabId: string) => {
    setIsActivityLogsOpen(false);
    const tab = tabs.find((t) => t.id === tabId);
    const now = Date.now();
    // Move the selected tab to the front (left) so tabs stay ordered by most recently opened.
    setTabs((prev) => {
      const target = prev.find((t) => t.id === tabId);
      if (!target) return prev;
      return [{ ...target, lastOpenedAt: now }, ...prev.filter((t) => t.id !== tabId)];
    });
    if (tab && scanResult && tab.workspacePath && tab.workspacePath !== scanResult.vaultPath) {
      try {
        const res = await VaultAPI.switchWorkspace(tab.workspacePath);
        setScanResult(res);
        mergeBooksIntoCache(res.books);
      } catch (e) {
        console.error('Failed to switch workspace for tab:', e);
      }
    }
    setActiveTabId(tabId);
  };

  const handleCloseTab = (tabId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextTabs = tabs.filter((t) => t.id !== tabId);
    setTabs(nextTabs);
    if (activeTabId === tabId) {
      setActiveTabId(nextTabs.length > 0 ? nextTabs[0].id : null);
    }
  };

  const handleClearAllTabs = () => {
    setTabs([]);
    setActiveTabId(null);
  };

  const handleSaveBookSettings = async (data: {
    title: string;
    description: string;
    tags: string[];
    coverPreset: string;
    showTitleOnCover: boolean;
    coverImage: string | null;
  }) => {
    try {
      if (editingBook) {
        const updatedMeta = {
          ...editingBook.meta,
          title: data.title,
          description: data.description,
          tags: data.tags,
          coverPreset: data.coverPreset,
          showTitleOnCover: data.showTitleOnCover,
          coverImage: data.coverImage,
        };
        await VaultAPI.updateBookMeta(editingBook.path, updatedMeta);
        setTabs((prev) =>
          prev.map((t) =>
            t.bookPath === editingBook.path ? { ...t, title: data.title } : t
          )
        );
      } else {
        await VaultAPI.createBook(
          data.title,
          data.description,
          data.tags.join(','),
          data.coverPreset,
          data.showTitleOnCover,
          data.coverImage || ''
        );
      }
      await loadVault();
    } catch (e) {
      showAlert('Save Failed', `${e}`);
    } finally {
      setEditingBook(null);
      setIsSettingsOpen(false);
    }
  };

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || null,
    [tabs, activeTabId]
  );
  const activeBook = useMemo(() => {
    if (!activeTab) return null;
    const fromCurrentWorkspace = scanResult?.books.find(
      (b) => b.meta.id === activeTab.bookId && b.path === activeTab.bookPath
    );
    return fromCurrentWorkspace || bookCache[activeTab.bookPath] || null;
  }, [activeTab, scanResult, bookCache]);

  if (loading && !scanResult) {
    return (
      <div className="flex h-screen w-screen flex-col bg-[#030712]">
        <div className="h-10 w-full border-b border-slate-800/80 bg-[#050811] animate-pulse" />
        <div className="flex flex-1">
          <div className="w-64 border-r border-slate-800/80 bg-[#060913] animate-pulse" />
          <div className="flex-1">
            <div className="h-14 border-b border-slate-800/80 bg-[#070b14] animate-pulse" />
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 p-8">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="animate-pulse rounded-2xl bg-slate-900/40" style={{ aspectRatio: '1 / 1.48' }} />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#030712] text-slate-100">
      {/* Universal Tab Bar on top with Global Workspace Settings Button */}
      <UniversalTabBar
        tabs={tabs}
        activeTabId={activeTabId}
        onSelectTab={handleSelectTab}
        onCloseTab={handleCloseTab}
        onCloseAllTabs={handleClearAllTabs}
        onHomeClick={() => {
          setIsActivityLogsOpen(false);
          setActiveTabId(null);
        }}
        onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        onOpenCommandPalette={() => setIsPaletteOpen(true)}
        onOpenWorkspaceSettings={() => setIsWorkspaceSettingsOpen(true)}
        isSidebarOpen={isSidebarOpen}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Workspace Panel */}
        <WorkspaceSidebar
          workspaces={scanResult?.workspaces || []}
          activeWorkspace={scanResult?.activeWorkspace || ''}
          rootPath={scanResult?.rootPath || ''}
          rootName={scanResult?.rootName || ''}
          onSelect={(path) => {
            setActiveTabId(null);
            handleSwitchWorkspace(path);
          }}
          onCloseWorkspace={handleCloseWorkspace}
          onDeleteWorkspace={handleDeleteWorkspace}
          onCreateWorkspace={handleCreateWorkspace}
          onChooseRoot={handleSelectRoot}
          isOpen={isSidebarOpen}
        />

        {/* Content Area: Active Book Workspace or Bookshelf with smooth fade transition */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {isActivityLogsOpen ? (
            <ActivityLogsPage onBack={() => setIsActivityLogsOpen(false)} />
          ) : activeBook ? (
            <div className="flex h-full w-full flex-col animate-fade-in">
              <Workspace
                key={activeBook.meta.id}
                book={activeBook}
                rootName={scanResult?.rootName || 'Root'}
                workspaceName={
                  scanResult?.workspaces.find((workspace) => workspace.path === activeTab?.workspacePath)?.name ||
                  activeTab?.workspacePath.split(/[\\/]/).filter(Boolean).pop() || 'Workspace'
                }
                initialChapterIndex={activeTab?.activeChapterIndex ?? 0}
                onChapterChange={(index) => {
                  if (!activeTab) return;
                  setTabs((prev) =>
                    prev.map((t) => (t.id === activeTab.id ? { ...t, activeChapterIndex: index } : t))
                  );
                }}
                navigateRequest={workspaceNavRequest}
                onNavigateRequestHandled={() => setWorkspaceNavRequest(null)}
                onBack={() => setActiveTabId(null)}
                onRefresh={loadVault}
              />
            </div>
          ) : (
            <Bookshelf
              vaultPath={scanResult?.vaultPath || ''}
              activeWorkspaceName={
                scanResult?.workspaces.find((w) => w.path === scanResult?.activeWorkspace)?.name || ''
              }
              rootPath={scanResult?.rootPath || ''}
              rootName={scanResult?.rootName || ''}
              books={scanResult?.books || []}
              tags={scanResult?.tags || []}
              isLoading={loading}
              onOpenBook={handleOpenBook}
              onEditBook={(book) => {
                setEditingBook(book);
                setIsSettingsOpen(true);
              }}
              onRefresh={loadVault}
              onChangeVault={handleOpenFolder}
              onSelectRoot={handleSelectRoot}
              onCreateBook={() => {
                if (!scanResult?.vaultPath) {
                  showAlert('Workspace Required', 'Create or select a workspace under your root directory before creating a notebook.');
                  return;
                }
                setEditingBook(null);
                setIsSettingsOpen(true);
              }}
              onExportZip={async () => {
                try {
                  const target = await VaultAPI.exportVaultZip();
                  showAlert('Export Succeeded', `Archive exported to:\n${target}`);
                } catch (e) {
                  showAlert('Export Failed', `${e}`);
                }
              }}
            />
          )}
        </div>
      </div>

      {loading && scanResult && (
        <div className="pointer-events-none fixed bottom-3 right-3 z-50 flex items-center gap-2 rounded-full border border-slate-700 bg-[#070b14]/90 px-3 py-1.5 text-[11px] text-slate-400 shadow-lg backdrop-blur">
          <div className="h-3 w-3 animate-spin rounded-full border border-slate-600 border-t-indigo-400" />
          Refreshing
        </div>
      )}

      {/* Book Settings Modal (Cover Upload, Title Toggle) */}
      <BookSettingsModal
        isOpen={isSettingsOpen}
        initialMeta={editingBook?.meta}
        bookPath={editingBook?.path}
        onClose={() => {
          setIsSettingsOpen(false);
          setEditingBook(null);
        }}
        onDelete={async () => {
          if (!editingBook) return;
          try {
            await VaultAPI.deleteBook(editingBook.path);
            setTabs((prev) => prev.filter((t) => t.bookPath !== editingBook.path));
            if (activeTab?.bookPath === editingBook.path) {
              setActiveTabId(null);
            }
            await loadVault();
          } catch (e) {
            showAlert('Delete Failed', `${e}`);
          }
        }}
        onSave={handleSaveBookSettings}
      />

      {/* Universal Workspace-wide Settings Modal */}
      <WorkspaceSettingsModal
        isOpen={isWorkspaceSettingsOpen}
        workspacePath={scanResult?.vaultPath || ''}
        rootName={scanResult?.rootName || ''}
        onClose={() => setIsWorkspaceSettingsOpen(false)}
        onRefreshWorkspace={loadVault}
        onOpenTransfer={() => {
          setIsWorkspaceSettingsOpen(false);
          setIsTransferOpen(true);
        }}
        onOpenActivityLogs={() => setIsActivityLogsOpen(true)}
      />

      <DeviceTransferModal
        isOpen={isTransferOpen}
        rootName={scanResult?.rootName || ''}
        onClose={() => setIsTransferOpen(false)}
        onTransferComplete={loadVault}
      />

      <IncomingTransferModal
        state={incomingTransfer}
        onAccept={(id) => { void LocalSyncAPI.acceptIncomingTransfer(id); }}
        onRefuse={(id) => { void LocalSyncAPI.refuseIncomingTransfer(id); }}
        onDismiss={() => setIncomingTransfer(null)}
      />

      <CommandPaletteModal
        isOpen={isPaletteOpen}
        rootPath={scanResult?.rootPath || ''}
        rootName={scanResult?.rootName || ''}
        workspaces={scanResult?.workspaces || []}
        activeWorkspace={scanResult?.activeWorkspace || ''}
        onClose={() => setIsPaletteOpen(false)}
        onSelectWorkspace={handleSwitchWorkspace}
        onSelectNotebook={handleOpenBookFromPalette}
        onSelectEntry={handleOpenEntryFromPalette}
      />
    </div>
  );
}

export default function App() {
  return (
    <DialogProvider>
      <AppContent />
    </DialogProvider>
  );
}
