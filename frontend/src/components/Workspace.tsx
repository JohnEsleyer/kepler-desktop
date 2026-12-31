import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Book, BookVolume, Chapter, ChapterViewMode, PageTag } from '../types/vault';
import { LexicalMarkdownEditor } from '../editor/LexicalEditor';
import { VaultAPI } from '../services/vaultBridge';
import { ChapterList, VolumeChapterItem } from './ChapterList';
import { TagsScreen } from './TagsScreen';
import {
  extractStableChapterId,
  fallbackVolumeAfterDelete,
  nextVolumeNumber,
  normalizeVolumes,
  resolveChapterVolume,
} from '../lib/volumes';
import { QuestionsPane } from './QuestionsPane';
import { VisualViewer } from './VisualViewer';
import { useDialog } from './ui/CustomUI';
import {
  ArrowLeft,
  HelpCircle,
  Eye,
  Plus,
  BookOpen,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Check,
  Columns2,
  Maximize2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Folder,
  FileText,
  Home,
  Layers,
  Tag,
} from 'lucide-react';

export interface WorkspaceNavigateRequest {
  id: number;
  bookPath: string;
  chapterIndex?: number;
  subpageId?: string | null;
}

interface WorkspaceProps {
  book: Book;
  rootName?: string;
  workspaceName: string;
  onBack: () => void;
  onRefresh: () => void;
  initialChapterIndex?: number;
  onChapterChange?: (index: number) => void;
  navigateRequest?: WorkspaceNavigateRequest | null;
  onNavigateRequestHandled?: () => void;
}

// Derives the chapter title from the first non-empty line of the note,
// ignoring markdown formatting such as #, ##, bold, italics and inline code.
function extractFirstLineTitle(markdown: string, fallbackName: string, idx: number): string {
  for (let line of markdown.split('\n')) {
    line = line.trim();
    if (!line || line.startsWith('---')) continue;
    line = line.replace(/^#+\s*/, '');
    line = line.replace(/^(\*\*|__|\*|_|`)/, '').replace(/(\*\*|__|\*|_|`)$/, '');
    line = line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    line = line.trim();
    if (line) return line;
  }
  const clean = fallbackName
    .replace(/\.md$/i, '')
    .replace(/^[0-9._\-\s]+/, '')
    .replace(/_/g, ' ')
    .trim();
  return clean || `Chapter ${idx + 1}`;
}

export const Workspace: React.FC<WorkspaceProps> = ({
  book,
  rootName = 'Root',
  workspaceName,
  onBack,
  onRefresh,
  initialChapterIndex = 0,
  onChapterChange,
  navigateRequest,
  onNavigateRequestHandled,
}) => {
  const { showPrompt, showConfirm, showAlert } = useDialog();
  const [activeChapterIndex, setActiveChapterIndex] = useState<number>(initialChapterIndex);
  const [isChaptersOpen, setIsChaptersOpen] = useState<boolean>(true);
  // Tree navigation stack for subpages
  const [subpageStack, setSubpageStack] = useState<Array<{ id: string; title: string; content: string }>>([]);
  const activeSubpage = subpageStack.length > 0 ? subpageStack[subpageStack.length - 1] : null;
  const activeSubpageId = activeSubpage ? activeSubpage.id : null;

  // If the initial chapter has no visual companion, keep the drawer closed.
  const [rightDrawerMode, setRightDrawerMode] = useState<'none' | 'questions' | 'visual'>(() => {
    const hasInitialVisual = book.visuals.some((v) => v.assignedChapter === initialChapterIndex + 1);
    return hasInitialVisual ? 'visual' : 'none';
  });

  // Per-chapter view mode: editor only, split editor + companion, or full companion.
  const getDefaultViewForChapter = (ch?: Chapter): ChapterViewMode => {
    if (!ch) return 'split';
    const saved = book.meta.chapterDefaultViews?.[ch.fileName];
    if (saved === 'editor_full' || saved === 'split' || saved === 'companion_full') return saved;
    return 'split';
  };
  const [viewMode, setViewMode] = useState<ChapterViewMode>(() =>
    getDefaultViewForChapter(book.chapters[initialChapterIndex])
  );
  const [defaultSavedFlash, setDefaultSavedFlash] = useState<boolean>(false);

  // Draggable drawer width state (expand / minimize)
  const [drawerWidth, setDrawerWidth] = useState<number>(420);
  const [isDraggingDrawer, setIsDraggingDrawer] = useState<boolean>(false);

  // Live title overrides derived from the first line of each chapter note.
  const [chapterTitles, setChapterTitles] = useState<Record<string, string>>({});

  // Notebook Volumes state (sidebar drawer volume + chapter search query).
  const [drawerVolume, setDrawerVolume] = useState<number>(() => {
    const vols = normalizeVolumes(book.meta.volumes, book.meta.chapterVolumes, book.chapters);
    const initialCh = book.chapters[initialChapterIndex];
    return resolveChapterVolume(initialCh, vols, book.meta.chapterVolumes);
  });
  const [chapterSearch, setChapterSearch] = useState<string>('');
  const pendingSelectFileRef = useRef<string | null>(null);

  // Expandable root-relative location breadcrumb & Tags screen state.
  const [isPathExpanded, setIsPathExpanded] = useState<boolean>(false);
  const [pathCopiedFlash, setPathCopiedFlash] = useState<boolean>(false);
  const [isTagsScreenOpen, setIsTagsScreenOpen] = useState<boolean>(false);
  const [activeItemTags, setActiveItemTags] = useState<PageTag[]>([]);

  // Handle dragging left and right to expand or minimize the side panel
  useEffect(() => {
    if (!isDraggingDrawer) return;

    const handleMouseMove = (e: MouseEvent) => {
      const newWidth = window.innerWidth - e.clientX;
      const minWidth = 260;
      const maxWidth = Math.max(minWidth, Math.min(window.innerWidth - 280, 1100));

      if (newWidth <= minWidth) {
        setDrawerWidth(minWidth);
      } else if (newWidth >= maxWidth) {
        setDrawerWidth(maxWidth);
      } else {
        setDrawerWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsDraggingDrawer(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingDrawer]);

  useEffect(() => {
    if (activeChapterIndex >= book.chapters.length) {
      setActiveChapterIndex(Math.max(0, book.chapters.length - 1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.chapters.length]);

  const activeChapter: Chapter | undefined = book.chapters[activeChapterIndex];

  const volumes = useMemo(
    () => normalizeVolumes(book.meta.volumes, book.meta.chapterVolumes, book.chapters),
    [book.meta.volumes, book.meta.chapterVolumes, book.chapters]
  );

  // Keep drawerVolume pointing at an existing volume if volumes changed externally.
  // Uses a functional update so selecting a just-created volume is not reset
  // before the async refresh delivers the updated volumes list.
  useEffect(() => {
    setDrawerVolume((current) => {
      if (volumes.some((v) => v.number === current)) return current;
      const activeVol = resolveChapterVolume(activeChapter, volumes, book.meta.chapterVolumes);
      return volumes.some((v) => v.number === activeVol) ? activeVol : volumes[0].number;
    });
  }, [volumes, activeChapter, book.meta.chapterVolumes]);

  // Select newly created chapter once refresh delivers it.
  useEffect(() => {
    const targetFile = pendingSelectFileRef.current;
    if (!targetFile) return;
    const foundIdx = book.chapters.findIndex((c) => c.fileName === targetFile);
    if (foundIdx !== -1) {
      pendingSelectFileRef.current = null;
      const createdCh = book.chapters[foundIdx];
      const nextView = getDefaultViewForChapter(createdCh);
      setActiveChapterIndex(foundIdx);
      onChapterChange?.(foundIdx);
      setViewMode(nextView);
      const hasVisual = book.visuals.some((v) => v.assignedChapter === foundIdx + 1);
      setRightDrawerMode(nextView === 'companion_full' || hasVisual ? 'visual' : 'none');
      setDrawerVolume(resolveChapterVolume(createdCh, volumes, book.meta.chapterVolumes));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.chapters, book.meta.chapterVolumes, volumes]);
// Handle Subpage navigation & Creation triggers with auto-navigation and tree nesting
  useEffect(() => {
    const handleOpenSubpage = async (e: Event) => {
      const customEvent = e as CustomEvent<{ subpageId: string; title?: string }>;
      const spId = customEvent.detail.subpageId;
      try {
        const sp = await VaultAPI.getSubpage(book.path, spId);
        setSubpageStack((prev) => [...prev, { id: sp.id, title: sp.title, content: sp.content }]);
      } catch (err) {
        console.error('Failed to load subpage:', err);
      }
    };

    const handleCreateSubpage = async () => {
      const title = await showPrompt({
        title: 'New Subpage (/page)',
        message: 'Enter title for this child Notion-style page:',
        placeholder: 'Page title...',
        confirmText: 'Create & Open',
      });
      if (!title || !title.trim()) return;

      try {
        const cleanTitle = title.trim();
        const sp = await VaultAPI.createSubpage(book.path, cleanTitle);
        const refLink = `[${cleanTitle}](kepler-page://${sp.id})`;
        const parentSubpage = subpageStack.length > 0 ? subpageStack[subpageStack.length - 1] : null;
        const parentChapter = activeChapter;

        // 1. Synchronously insert the PageNode into the active Lexical editor
        //    and capture the serialized parent markdown before unmounting it.
        let insertedMarkdown: string | null = null;
        window.dispatchEvent(
          new CustomEvent('kepler:insert-page-node', {
            detail: {
              subpageId: sp.id,
              title: cleanTitle,
              onInserted: (md: string) => {
                insertedMarkdown = md;
              },
            },
          })
        );

        // 2. Persist the parent reference BEFORE navigating so the new subpage
        //    is never orphaned even if the editor was in raw mode or blurred.
        const ensureRef = (raw: string): string => {
          if (raw.includes(`kepler-page://${sp.id}`)) return raw;
          const base = raw.trimEnd();
          return base ? `${base}\n\n${refLink}\n` : `${refLink}\n`;
        };

        if (parentSubpage) {
          const finalParentMd = ensureRef(insertedMarkdown ?? parentSubpage.content ?? '');
          parentSubpage.content = finalParentMd;
          await VaultAPI.saveSubpage(book.path, parentSubpage.id, finalParentMd);
          setSubpageStack((prev) => [
            ...prev.map((item) =>
              item.id === parentSubpage.id ? { ...item, content: finalParentMd } : item
            ),
            { id: sp.id, title: sp.title, content: sp.content },
          ]);
        } else if (parentChapter) {
          const finalParentMd = ensureRef(insertedMarkdown ?? parentChapter.content ?? '');
          parentChapter.content = finalParentMd;
          await VaultAPI.saveChapter(book.path, parentChapter.fileName, finalParentMd);
          setSubpageStack((prev) => [...prev, { id: sp.id, title: sp.title, content: sp.content }]);
        } else {
          setSubpageStack((prev) => [...prev, { id: sp.id, title: sp.title, content: sp.content }]);
        }

        onRefresh();
      } catch (err) {
        console.error('Failed to create subpage:', err);
      }
    };

    window.addEventListener('kepler:open-subpage', handleOpenSubpage);
    window.addEventListener('kepler:create-subpage-trigger', handleCreateSubpage);
    return () => {
      window.removeEventListener('kepler:open-subpage', handleOpenSubpage);
      window.removeEventListener('kepler:create-subpage-trigger', handleCreateSubpage);
    };
  }, [book.path, activeChapter, activeSubpage]);

  // Visual companions are strictly per chapter and optional.

  // Visual companions are strictly per chapter and optional.
  // Matched strictly by chapter position (1-based: activeChapterIndex + 1).
  const matchedVisual = book.visuals.find((v) => v.assignedChapter === activeChapterIndex + 1);

  // Switching to a chapter without a visual companion turns the drawer off.
  // Deliberately does not depend on rightDrawerMode, so the user can still
  // manually open the drawer to create a companion for such a chapter.
  useEffect(() => {
    const hasVisual = book.visuals.some((v) => v.assignedChapter === activeChapterIndex + 1);
    if (!hasVisual) {
      setRightDrawerMode((prev) => (prev === 'visual' ? 'none' : prev));
    }
  }, [activeChapterIndex, book.visuals]);

  const selectChapter = (index: number) => {
    setIsTagsScreenOpen(false);
    setActiveChapterIndex(index);
    onChapterChange?.(index);
    const nextChapter = book.chapters[index];
    const nextView = getDefaultViewForChapter(nextChapter);
    setViewMode(nextView);
    const hasVisual = book.visuals.some((v) => v.assignedChapter === index + 1);
    setRightDrawerMode(nextView === 'companion_full' || hasVisual ? 'visual' : 'none');
  };

  // Handle direct jump requests from Quick Switch (even when this book tab is already active).
  useEffect(() => {
    if (!navigateRequest || navigateRequest.bookPath !== book.path) return;
    if (typeof navigateRequest.chapterIndex === 'number' && navigateRequest.chapterIndex >= 0) {
      const safeIdx = Math.min(navigateRequest.chapterIndex, Math.max(0, book.chapters.length - 1));
      setActiveChapterIndex(safeIdx);
      onChapterChange?.(safeIdx);
      const nextCh = book.chapters[safeIdx];
      if (nextCh) {
        const nextView = getDefaultViewForChapter(nextCh);
        setViewMode(nextView);
        const hasVisual = book.visuals.some((v) => v.assignedChapter === safeIdx + 1);
        setRightDrawerMode(nextView === 'companion_full' || hasVisual ? 'visual' : 'none');
        setDrawerVolume(resolveChapterVolume(nextCh, volumes, book.meta.chapterVolumes));
      }
      setSubpageStack([]);
      setIsTagsScreenOpen(false);
    }
    if (navigateRequest.subpageId) {
      const spId = navigateRequest.subpageId;
      setIsTagsScreenOpen(false);
      VaultAPI.getSubpage(book.path, spId)
        .then((sp) => {
          setSubpageStack([{ id: sp.id, title: sp.title, content: sp.content }]);
        })
        .catch((err) => console.error('Failed to load subpage from Quick Switch:', err));
    }
    onNavigateRequestHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigateRequest?.id]);

  const persistDefaultView = async (fileName: string, mode: ChapterViewMode): Promise<string | null> => {
    try {
      await VaultAPI.setChapterDefaultView(book.path, fileName, mode);
      book.meta.chapterDefaultViews = {
        ...(book.meta.chapterDefaultViews || {}),
        [fileName]: mode,
      };
      return null;
    } catch (e) {
      console.error('Failed to save chapter default view:', e);
      return e instanceof Error ? e.message : String(e ?? 'Unknown error');
    }
  };

  const handleSetViewMode = (mode: ChapterViewMode) => {
    setViewMode(mode);
    if (mode === 'companion_full' || (mode === 'split' && matchedVisual)) {
      setRightDrawerMode('visual');
    }
    // Persist the chosen view as this chapter's default immediately.
    if (activeChapter) {
      void persistDefaultView(activeChapter.fileName, mode);
    }
  };

  const handleSaveDefaultView = async () => {
    if (!activeChapter) return;
    const error = await persistDefaultView(activeChapter.fileName, viewMode);
    if (!error) {
      setDefaultSavedFlash(true);
      window.setTimeout(() => setDefaultSavedFlash(false), 2200);
    } else {
      await showAlert(
        'Save Failed',
        `Could not save this chapter's default view.\n\n${error}\n\nMake sure the notebook folder is writable and try again.`
      );
    }
  };

  const handleSaveNotes = async (targetFileName: string, updatedMarkdown: string) => {
    if (!targetFileName) return;

    // Detect subpage either via activeSubpage stack or targetFileName starting with "page-"
    const isSubpageTarget = targetFileName.startsWith('page-') || (activeSubpageId === targetFileName);
    if (isSubpageTarget) {
      try {
        if (activeSubpage && activeSubpage.id === targetFileName) {
          activeSubpage.content = updatedMarkdown;
        }
        setSubpageStack((prev) =>
          prev.map((item) => (item.id === targetFileName ? { ...item, content: updatedMarkdown } : item))
        );
        await VaultAPI.saveSubpage(book.path, targetFileName, updatedMarkdown);
      } catch (err) {
        console.error('Failed to save subpage:', err);
      }
      return;
    }

    try {
      const targetCh = book.chapters.find((c) => c.fileName === targetFileName);
      const derivedTitle = extractFirstLineTitle(
        updatedMarkdown,
        targetFileName,
        targetCh ? targetCh.position : activeChapterIndex
      );

      if (targetCh) {
        targetCh.content = updatedMarkdown;
        if (derivedTitle && derivedTitle !== targetCh.title) {
          targetCh.title = derivedTitle;
        }
      }

      setChapterTitles((prev) =>
        prev[targetFileName] === derivedTitle
          ? prev
          : { ...prev, [targetFileName]: derivedTitle }
      );

      await VaultAPI.saveChapter(book.path, targetFileName, updatedMarkdown);
    } catch (err) {
      console.error('Failed to save chapter:', err);
    }
  };

  const handleReorderChapters = async (reordered: Chapter[]) => {
    const currentActiveChapter = book.chapters[activeChapterIndex];
    const currentActiveId = currentActiveChapter ? currentActiveChapter.id : null;

    let newActiveIdx = activeChapterIndex;
    if (currentActiveId) {
      const foundIdx = reordered.findIndex((c) => c.id === currentActiveId);
      if (foundIdx !== -1) {
        newActiveIdx = foundIdx;
      }
    }

    // Update in-memory state first to prevent stale closure writes
    book.chapters = reordered;
    setActiveChapterIndex(newActiveIdx);
    onChapterChange?.(newActiveIdx);

    try {
      const fileNames = reordered.map((c) => c.fileName);
      await VaultAPI.reorderChapters(book.path, fileNames);
      onRefresh();
    } catch (e) {
      console.error('Failed to reorder chapters:', e);
    }
  };

  const chaptersWithLiveTitles = useMemo(
    () =>
      book.chapters.map((ch) => {
        const liveTitle = chapterTitles[ch.fileName];
        return liveTitle && liveTitle !== ch.title ? { ...ch, title: liveTitle } : ch;
      }),
    [book.chapters, chapterTitles]
  );

  const volumeCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const v of volumes) counts[v.number] = 0;
    for (const ch of chaptersWithLiveTitles) {
      const volNum = resolveChapterVolume(ch, volumes, book.meta.chapterVolumes);
      counts[volNum] = (counts[volNum] || 0) + 1;
    }
    return counts;
  }, [chaptersWithLiveTitles, volumes, book.meta.chapterVolumes]);

  const activeDrawerVolume: BookVolume = useMemo(
    () => volumes.find((v) => v.number === drawerVolume) || volumes[0],
    [volumes, drawerVolume]
  );

  const volumeChapters: VolumeChapterItem[] = useMemo(() => {
    const list: VolumeChapterItem[] = [];
    let volIdx = 0;
    for (let gIdx = 0; gIdx < chaptersWithLiveTitles.length; gIdx++) {
      const ch = chaptersWithLiveTitles[gIdx];
      const volNum = resolveChapterVolume(ch, volumes, book.meta.chapterVolumes);
      if (volNum === activeDrawerVolume.number) {
        list.push({ chapter: ch, globalIndex: gIdx, volumeIndex: volIdx });
        volIdx++;
      }
    }
    return list;
  }, [chaptersWithLiveTitles, volumes, book.meta.chapterVolumes, activeDrawerVolume.number]);

  const otherVolumeMatch = useMemo(() => {
    const q = chapterSearch.trim().toLowerCase();
    if (!q) return null;
    for (const vol of volumes) {
      if (vol.number === activeDrawerVolume.number) continue;
      let count = 0;
      for (const ch of chaptersWithLiveTitles) {
        const volNum = resolveChapterVolume(ch, volumes, book.meta.chapterVolumes);
        if (volNum === vol.number && ch.title.toLowerCase().includes(q)) {
          count++;
        }
      }
      if (count > 0) return { volume: vol, count };
    }
    return null;
  }, [chapterSearch, volumes, activeDrawerVolume.number, chaptersWithLiveTitles, book.meta.chapterVolumes]);

  const activeChapterVolumeNum = resolveChapterVolume(
    activeChapter,
    volumes,
    book.meta.chapterVolumes
  );
  const activeChapterVolumeTitle =
    volumes.find((v) => v.number === activeChapterVolumeNum)?.title ||
    `Volume ${activeChapterVolumeNum}`;
  const activeChapterPerVolumeNumber = useMemo(() => {
    if (!activeChapter) return activeChapterIndex + 1;
    let count = 0;
    for (let i = 0; i <= activeChapterIndex && i < chaptersWithLiveTitles.length; i++) {
      const volNum = resolveChapterVolume(
        chaptersWithLiveTitles[i],
        volumes,
        book.meta.chapterVolumes
      );
      if (volNum === activeChapterVolumeNum) count++;
    }
    return count || 1;
  }, [
    activeChapter,
    activeChapterIndex,
    chaptersWithLiveTitles,
    volumes,
    book.meta.chapterVolumes,
    activeChapterVolumeNum,
  ]);

  const activeChapterTitle = activeChapter
    ? chapterTitles[activeChapter.fileName] || activeChapter.title
    : `Chapter ${activeChapterIndex + 1}`;

  const activeItemId = activeSubpage ? activeSubpage.id : (activeChapter?.id || '');
  const activeItemShortId = activeSubpage
    ? activeSubpage.id
    : activeChapter
      ? extractStableChapterId(activeChapter.fileName) || activeChapter.id
      : '';

  const fullBreadcrumbParts = useMemo(() => {
    type BreadcrumbPart = {
      label: string;
      kind: 'root' | 'workspace' | 'book' | 'volume' | 'chapter' | 'subpage';
    };
    const parts: BreadcrumbPart[] = [
      { label: rootName || 'Root', kind: 'root' as const },
      { label: workspaceName, kind: 'workspace' as const },
      { label: book.meta.title, kind: 'book' as const },
    ];
    if (volumes.length > 1 && activeChapter) {
      parts.push({ label: activeChapterVolumeTitle, kind: 'volume' as const });
    }
    if (activeChapter) {
      parts.push({
        label: volumes.length > 1
          ? `${activeChapterPerVolumeNumber}. ${activeChapterTitle}`
          : `${activeChapterIndex + 1}. ${activeChapterTitle}`,
        kind: 'chapter' as const,
      });
    }
    for (const sp of subpageStack) {
      parts.push({ label: sp.title, kind: 'subpage' as const });
    }
    return parts;
  }, [
    rootName,
    workspaceName,
    book.meta.title,
    volumes.length,
    activeChapter,
    activeChapterVolumeTitle,
    activeChapterPerVolumeNumber,
    activeChapterIndex,
    activeChapterTitle,
    subpageStack,
  ]);

  const fullBreadcrumbText = useMemo(
    () => fullBreadcrumbParts.map((p) => p.label).join(' / '),
    [fullBreadcrumbParts]
  );

  // Load tags for whichever chapter or subpage is currently active.
  useEffect(() => {
    if (!activeItemId) {
      setActiveItemTags([]);
      return;
    }
    let cancelled = false;
    VaultAPI.getItemTags(book.path, activeItemId)
      .then((items) => {
        if (!cancelled) setActiveItemTags(items || []);
      })
      .catch(() => {
        if (!cancelled) setActiveItemTags([]);
      });
    return () => {
      cancelled = true;
    };
  }, [book.path, activeItemId]);

  const handleSaveItemTag = async (tag: PageTag) => {
    const saved = await VaultAPI.saveItemTag(tag);
    setActiveItemTags((prev) => {
      const idx = prev.findIndex((t) => t.id === saved.id);
      if (idx === -1) return [...prev, saved];
      const next = [...prev];
      next[idx] = saved;
      return next;
    });
  };

  const handleDeleteItemTag = async (tagId: string) => {
    await VaultAPI.deleteItemTag(tagId);
    setActiveItemTags((prev) => prev.filter((t) => t.id !== tagId));
  };

  const handleCreateChapter = async (targetVolume?: number) => {
    const volNum = targetVolume ?? activeDrawerVolume.number;
    const volTitle =
      volumes.find((v) => v.number === volNum)?.title || `Volume ${volNum}`;
    const title = await showPrompt({
      title: volumes.length > 1 ? `New Chapter (${volTitle})` : 'New Chapter',
      message:
        volumes.length > 1
          ? `Create a chapter inside "${volTitle}".`
          : 'Give the chapter a descriptive title.',
      placeholder: 'Chapter title...',
      confirmText: 'Create',
    });
    if (!title || !title.trim()) return;
    const createdFileName = await VaultAPI.createChapter(book.path, title.trim(), volNum);
    if (createdFileName) {
      pendingSelectFileRef.current = createdFileName;
    }
    setDrawerVolume(volNum);
    onRefresh();
  };

  const handleCreateVolume = async () => {
    const defaultNum = nextVolumeNumber(volumes);
    const title = await showPrompt({
      title: 'New Volume',
      message: `Enter a name for the new volume (leave blank for "Volume ${defaultNum}").`,
      placeholder: `Volume ${defaultNum}`,
      confirmText: 'Create Volume',
    });
    if (title === null) return;
    try {
      const created = await VaultAPI.createVolume(
        book.path,
        title.trim() || `Volume ${defaultNum}`
      );
      if (created?.number) {
        setDrawerVolume(created.number);
      }
      onRefresh();
    } catch (e) {
      showAlert('Create Volume Failed', `${e}`);
    }
  };

  const handleRenameVolume = async (vol: BookVolume) => {
    const nextTitle = await showPrompt({
      title: 'Rename Volume',
      message: `Enter a new name for "${vol.title}".`,
      defaultValue: vol.title,
      placeholder: 'Volume title...',
      confirmText: 'Rename',
    });
    if (nextTitle === null || !nextTitle.trim() || nextTitle.trim() === vol.title) return;
    try {
      await VaultAPI.renameVolume(book.path, vol.number, nextTitle.trim());
      onRefresh();
    } catch (e) {
      showAlert('Rename Volume Failed', `${e}`);
    }
  };

  const handleDeleteVolume = async (vol: BookVolume) => {
    const fallbackNum = fallbackVolumeAfterDelete(volumes, vol.number);
    if (fallbackNum === null) return;
    const fallbackVol = volumes.find((v) => v.number === fallbackNum);
    const count = volumeCounts[vol.number] || 0;
    const ok = await showConfirm({
      title: 'Delete Volume',
      message:
        count > 0
          ? `Delete "${vol.title}"?\n\nIts ${count} chapter${count === 1 ? '' : 's'} will be moved to "${fallbackVol?.title || `Volume ${fallbackNum}`}". No chapter files will be deleted.`
          : `Delete empty volume "${vol.title}"?`,
      confirmText: 'Delete Volume',
      isDanger: true,
    });
    if (!ok) return;
    try {
      const actualFallback = await VaultAPI.deleteVolume(book.path, vol.number);
      setDrawerVolume(actualFallback);
      onRefresh();
    } catch (e) {
      showAlert('Delete Volume Failed', `${e}`);
    }
  };

  const handleMoveChapterToVolume = async (fileName: string, targetVolume: number) => {
    try {
      await VaultAPI.moveChapterToVolume(book.path, fileName, targetVolume);
      onRefresh();
    } catch (e) {
      showAlert('Move Chapter Failed', `${e}`);
    }
  };

  const handleDeleteChapter = async (fileName: string) => {
    const ok = await showConfirm({
      title: 'Delete Chapter',
      message: `Are you sure you want to delete ${fileName}? This cannot be undone.`,
      confirmText: 'Delete',
      isDanger: true,
    });
    if (!ok) return;

    // Shift active index away BEFORE deleting so no stale editor saves to this file
    const deletedIdx = book.chapters.findIndex((c) => c.fileName === fileName);
    if (deletedIdx !== -1) {
      if (activeChapterIndex === deletedIdx) {
        const nextIdx = Math.max(0, deletedIdx - 1);
        setActiveChapterIndex(nextIdx);
        onChapterChange?.(nextIdx);
      } else if (activeChapterIndex > deletedIdx) {
        const nextIdx = activeChapterIndex - 1;
        setActiveChapterIndex(nextIdx);
        onChapterChange?.(nextIdx);
      }
    }

    await VaultAPI.deleteChapter(book.path, fileName);
    onRefresh();
  };

  const handleCreateVisualForChapter = async () => {
    const chNumber = activeChapterIndex + 1;
    const chTitle = activeChapter ? activeChapter.title : `Chapter_${chNumber}`;
    const safeTitle = chTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const fileName = `${String(chNumber).padStart(2, '0')}_${safeTitle}.html`;

    const starterHtml = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      body {
        margin: 0;
        background: #030712;
        color: #f8fafc;
        display: flex;
        align-items: center;
        justify-content: center;
        height: 100vh;
        font-family: sans-serif;
      }
      canvas {
        background: #0b0f19;
        border: 1px solid #1e293b;
        border-radius: 12px;
      }
    </style>
  </head>
  <body>
    <canvas id="canvas" width="400" height="400"></canvas>
    <script>
      const c = document.getElementById('canvas');
      const ctx = c.getContext('2d');
      let t = 0;
      function render() {
        ctx.clearRect(0, 0, 400, 400);
        ctx.strokeStyle = '#6366f1';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(200, 200, 70 + Math.sin(t) * 20, 0, Math.PI * 2);
        ctx.stroke();
        t += 0.04;
        requestAnimationFrame(render);
      }
      render();
    </script>
  </body>
</html>`;

    await VaultAPI.saveVisual(book.path, fileName, starterHtml);
    setRightDrawerMode('visual');
    onRefresh();
  };

  const handleDeleteVisual = async (fileName: string) => {
    const ok = await showConfirm({
      title: 'Remove Visual Companion',
      message: `Delete visual companion "${fileName}" for this chapter?`,
      confirmText: 'Delete',
      isDanger: true,
    });
    if (!ok) return;
    await VaultAPI.deleteVisual(book.path, fileName);
    onRefresh();
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[#030712] text-slate-100">
      {/* Top Header Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-slate-800 bg-[#070b14] px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            onClick={onBack}
            className="flex shrink-0 items-center gap-1.5 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <ArrowLeft size={16} />
            <span className="text-xs font-semibold">Bookshelf</span>
          </button>
          <div className="h-4 w-[1px] shrink-0 bg-slate-800" />
          <button
            type="button"
            onClick={() => setIsPathExpanded((v) => !v)}
            title={isPathExpanded ? 'Collapse location path' : 'Expand full note location relative to root'}
            className={`group flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1 text-left transition ${
              isPathExpanded
                ? 'border-indigo-500/45 bg-indigo-950/30 text-indigo-100'
                : 'border-slate-800/80 bg-[#050811] text-slate-300 hover:border-slate-700 hover:bg-slate-900/70'
            }`}
          >
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1 font-mono text-[10px] leading-tight text-slate-400">
                <span className="shrink-0 text-indigo-400">{rootName || 'Root'}</span>
                <span className="text-slate-600">/</span>
                <span className="truncate">{workspaceName}</span>
                <span className="text-slate-600">/</span>
                <span className="truncate text-slate-300">{book.meta.title}</span>
                {volumes.length > 1 && activeChapter && (
                  <>
                    <span className="text-slate-600">/</span>
                    <span className="shrink-0 text-slate-400">{activeChapterVolumeTitle}</span>
                  </>
                )}
              </div>
              <div className="flex min-w-0 items-center gap-1.5 text-xs font-bold leading-tight text-white">
                <span className="truncate">
                  {activeSubpage
                    ? `${activeChapterTitle} / ${activeSubpage.title}`
                    : activeChapter
                      ? volumes.length > 1
                        ? `${activeChapterPerVolumeNumber}. ${activeChapterTitle}`
                        : `${activeChapterIndex + 1}. ${activeChapterTitle}`
                      : book.meta.title}
                </span>
                {activeItemShortId && (
                  <span className="hidden shrink-0 rounded bg-slate-800/80 px-1 py-0 font-mono text-[9px] font-medium text-slate-400 xl:inline">
                    @{activeItemShortId}
                  </span>
                )}
              </div>
            </div>
            {isPathExpanded ? (
              <ChevronUp size={13} className="shrink-0 text-indigo-300" />
            ) : (
              <ChevronDown size={13} className="shrink-0 text-slate-500 group-hover:text-slate-300" />
            )}
          </button>
        </div>

        {/* View toggles */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center rounded-lg border border-slate-800 bg-[#060913] p-0.5">
            {([
              { id: 'editor_full' as ChapterViewMode, label: 'Editor', icon: <BookOpen size={12} />, title: 'Editor Full' },
              { id: 'split' as ChapterViewMode, label: 'Split', icon: <Columns2 size={12} />, title: 'Split View' },
              { id: 'companion_full' as ChapterViewMode, label: 'Companion', icon: <Maximize2 size={12} />, title: 'Full Companion (HTML view)' },
            ]).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => handleSetViewMode(m.id)}
                title={m.title}
                className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  viewMode === m.id
                    ? 'bg-indigo-600/30 text-indigo-200 shadow-sm'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {m.icon}
                <span className="hidden lg:inline">{m.label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleSaveDefaultView}
            disabled={!activeChapter}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition disabled:opacity-40 ${
              defaultSavedFlash
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-[#060913] text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
            title="Save current view as default for this chapter"
          >
            {defaultSavedFlash ? <Check size={12} /> : <Pin size={12} />}
            <span>{defaultSavedFlash ? 'Default Saved' : 'Pin default'}</span>
          </button>

          <button
            onClick={() => setIsChaptersOpen(!isChaptersOpen)}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              isChaptersOpen
                ? 'border border-indigo-500/30 bg-indigo-600/30 text-indigo-300'
                : 'text-slate-400 hover:bg-slate-800'
            }`}
            title={isChaptersOpen ? 'Collapse Chapters' : 'Show Chapters'}
          >
            <BookOpen size={14} /> Chapters ({book.chapters.length})
          </button>

          <button
            onClick={() => setRightDrawerMode(rightDrawerMode === 'visual' ? 'none' : 'visual')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              rightDrawerMode === 'visual'
                ? 'border border-indigo-500/30 bg-indigo-600/30 text-indigo-300'
                : 'text-slate-400 hover:bg-slate-800'
            }`}
            title="Toggle Visual Companion for Chapter"
          >
            <Eye size={14} />
            <span>Companion</span>
            {matchedVisual ? (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-sm" />
            ) : (
              <span className="text-[10px] text-slate-500">None</span>
            )}
          </button>

          <button
            onClick={() => setRightDrawerMode(rightDrawerMode === 'questions' ? 'none' : 'questions')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              rightDrawerMode === 'questions'
                ? 'border border-indigo-500/30 bg-indigo-600/30 text-indigo-300'
                : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            <HelpCircle size={14} /> Questions ({book.questions.length})
          </button>
        </div>
      </header>

      {/* Expandable Exact Location Bar */}
      {isPathExpanded && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-indigo-500/20 bg-[#050811] px-4 py-2 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {fullBreadcrumbParts.map((part, idx) => {
              const isLast = idx === fullBreadcrumbParts.length - 1;
              return (
                <React.Fragment key={`${part.kind}-${idx}`}>
                  {idx > 0 && <ChevronRight size={12} className="shrink-0 text-slate-600" />}
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                      isLast
                        ? 'border-indigo-500/40 bg-indigo-600/20 font-semibold text-indigo-100'
                        : 'border-slate-800 bg-slate-900/70 text-slate-300'
                    }`}
                  >
                    {part.kind === 'root' && <Home size={11} className="text-indigo-400" />}
                    {part.kind === 'workspace' && <Folder size={11} className="text-sky-400" />}
                    {part.kind === 'book' && <BookOpen size={11} className="text-violet-400" />}
                    {part.kind === 'volume' && <Layers size={11} className="text-emerald-400" />}
                    {(part.kind === 'chapter' || part.kind === 'subpage') && (
                      <FileText size={11} className={part.kind === 'subpage' ? 'text-cyan-400' : 'text-amber-400'} />
                    )}
                    <span className="max-w-[260px] truncate">{part.label}</span>
                  </span>
                </React.Fragment>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {activeItemShortId && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(`@${activeItemShortId}`);
                }}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-slate-300 transition hover:border-indigo-500/40 hover:text-indigo-200"
                title="Copy Quick Switch ID"
              >
                @{activeItemShortId}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(fullBreadcrumbText);
                setPathCopiedFlash(true);
                window.setTimeout(() => setPathCopiedFlash(false), 1600);
              }}
              className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 transition hover:border-indigo-500/40 hover:text-white"
            >
              {pathCopiedFlash ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
              <span>{pathCopiedFlash ? 'Copied' : 'Copy path'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Multi-Pane Content Area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Column: Chapters Drawer (Open) */}
        {isChaptersOpen ? (
          <div className="flex w-64 shrink-0 flex-col justify-between border-r border-slate-800/80 bg-[#070b14] transition-all">
            <div className="flex items-center justify-between border-b border-slate-800/50 p-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Chapters</span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleCreateChapter(activeDrawerVolume.number)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  title={`Add Chapter to ${activeDrawerVolume.title}`}
                >
                  <Plus size={15} />
                </button>
                <button
                  onClick={() => setIsChaptersOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  title="Collapse Chapters Sidebar"
                >
                  <PanelLeftClose size={15} />
                </button>
              </div>
            </div>
            <ChapterList
              allChapters={chaptersWithLiveTitles}
              volumeChapters={volumeChapters}
              volumes={volumes}
              activeVolume={activeDrawerVolume}
              volumeCounts={volumeCounts}
              activeGlobalIndex={activeChapterIndex}
              onSelectVolume={setDrawerVolume}
              onCreateVolume={handleCreateVolume}
              onRenameVolume={handleRenameVolume}
              onDeleteVolume={handleDeleteVolume}
              onCreateChapterInVolume={(volNum) => handleCreateChapter(volNum)}
              onMoveChapterToVolume={handleMoveChapterToVolume}
              onSelect={(idx) => {
                setSubpageStack([]);
                selectChapter(idx);
              }}
              onDelete={handleDeleteChapter}
              onReorder={handleReorderChapters}
              searchQuery={chapterSearch}
              onSearchChange={setChapterSearch}
              otherVolumeMatch={otherVolumeMatch}
            />
          </div>
        ) : (
          /* Collapsed mini-dock (Desktop Only): displays just the count number instead of 'Chapters (1)' */
          <div className="flex w-10 shrink-0 flex-col items-center border-r border-slate-800/80 bg-[#060913] py-2">
            <button
              onClick={() => setIsChaptersOpen(true)}
              className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              title="Expand Chapters Sidebar"
            >
              <PanelLeftOpen size={16} />
            </button>
            <button
              onClick={() => setIsChaptersOpen(true)}
              className="mt-3 flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 font-mono text-xs font-bold text-slate-300 transition hover:border-indigo-500/50 hover:bg-indigo-600/20 hover:text-indigo-200"
              title={`Show Chapters (${book.chapters.length})`}
            >
              {book.chapters.length}
            </button>
          </div>
        )}

        {/* Center: Lexical Markdown Editor (handles Chapters or Notion Subpages with Tree Back Navigation) */}
        {viewMode !== 'companion_full' && (
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {activeSubpage ? (
            <div className="flex flex-col h-full">
              {/* Notion-Style Breadcrumb & Back Navigation Header */}
              <div className="flex items-center justify-between border-b border-slate-800 bg-[#060913] px-5 py-2 text-xs">
                <div className="flex items-center gap-2 truncate">
                  <button
                    onClick={() => setSubpageStack((prev) => prev.slice(0, -1))}
                    className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800 px-2.5 py-1 font-semibold text-indigo-300 hover:bg-slate-700 hover:text-white transition"
                    title="Go back up the page tree"
                  >
                    <ArrowLeft size={13} />
                    <span>Back</span>
                  </button>

                  <div className="h-3.5 w-[1px] bg-slate-800 mx-1" />

                  <button
                    onClick={() => setSubpageStack([])}
                    className="truncate font-medium text-slate-400 hover:text-indigo-300 transition"
                  >
                    {activeChapterTitle}
                  </button>

                  {subpageStack.map((item, idx) => {
                    const isCurrent = idx === subpageStack.length - 1;
                    return (
                      <React.Fragment key={item.id}>
                        <span className="text-slate-600">/</span>
                        {isCurrent ? (
                          <span className="truncate font-semibold text-slate-200">{item.title}</span>
                        ) : (
                          <button
                            onClick={() => setSubpageStack((prev) => prev.slice(0, idx + 1))}
                            className="truncate font-medium text-slate-400 hover:text-indigo-300 transition"
                          >
                            {item.title}
                          </button>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>

              {isTagsScreenOpen ? (
                <TagsScreen
                  bookId={book.path}
                  itemId={activeSubpage.id}
                  shortId={activeItemShortId}
                  itemKind="subpage"
                  itemTitle={activeSubpage.title}
                  breadcrumbPath={fullBreadcrumbText}
                  tags={activeItemTags}
                  onSaveTag={handleSaveItemTag}
                  onDeleteTag={handleDeleteItemTag}
                  onBack={() => setIsTagsScreenOpen(false)}
                />
              ) : (
                <LexicalMarkdownEditor
                  key={`subpage-${activeSubpage.id}`}
                  chapterTitle={activeSubpage.title}
                  fileName={activeSubpage.id}
                  nodeId={activeItemShortId}
                  initialContent={activeSubpage.content}
                  onSave={handleSaveNotes}
                />
              )}
            </div>
          ) : activeChapter ? (
            isTagsScreenOpen ? (
              <TagsScreen
                bookId={book.path}
                itemId={activeChapter.id}
                shortId={activeItemShortId}
                itemKind="chapter"
                itemTitle={activeChapterTitle}
                breadcrumbPath={fullBreadcrumbText}
                tags={activeItemTags}
                onSaveTag={handleSaveItemTag}
                onDeleteTag={handleDeleteItemTag}
                onBack={() => setIsTagsScreenOpen(false)}
              />
            ) : (
              <LexicalMarkdownEditor
                key={activeChapter.fileName}
                chapterTitle={activeChapterTitle}
                fileName={activeChapter.fileName}
                nodeId={activeItemShortId}
                initialContent={activeChapter.content}
                onSave={handleSaveNotes}
              />
            )
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-500">
              No chapter selected or book is empty.
            </div>
          )}
        </div>
        )}

        {/* Right Drawer: Companion Visual Simulation or Review Questions */}
        {viewMode !== 'companion_full' && rightDrawerMode === 'visual' && (
          <div
            style={{ width: `${drawerWidth}px` }}
            className="relative flex shrink-0 flex-col border-l border-slate-800 bg-[#070b14]"
          >
            {/* Draggable resize handle */}
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                setIsDraggingDrawer(true);
              }}
              onDoubleClick={() => setDrawerWidth(420)}
              className="group absolute -left-1.5 top-0 bottom-0 z-30 w-3 cursor-col-resize select-none"
              title="Drag to resize panel (Double-click to reset)"
            >
              <div
                className={`h-full w-0.5 mx-auto transition-colors duration-150 ${
                  isDraggingDrawer
                    ? 'bg-indigo-500'
                    : 'bg-transparent group-hover:bg-indigo-500/70'
                }`}
              />
            </div>

            <VisualViewer
              chapterNumber={activeChapterIndex + 1}
              chapterTitle={activeChapterTitle}
              visual={matchedVisual}
              onCreateVisual={handleCreateVisualForChapter}
              onDeleteVisual={handleDeleteVisual}
              onSaveVisual={async (fileName, content) => {
                await VaultAPI.saveVisual(book.path, fileName, content);
                onRefresh();
              }}
            />
          </div>
        )}
        {viewMode !== 'companion_full' && rightDrawerMode === 'questions' && (
          <div
            style={{ width: `${drawerWidth}px` }}
            className="relative flex shrink-0 flex-col border-l border-slate-800 bg-[#070b14]"
          >
            {/* Draggable resize handle */}
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                setIsDraggingDrawer(true);
              }}
              onDoubleClick={() => setDrawerWidth(420)}
              className="group absolute -left-1.5 top-0 bottom-0 z-30 w-3 cursor-col-resize select-none"
              title="Drag to resize panel (Double-click to reset)"
            >
              <div
                className={`h-full w-0.5 mx-auto transition-colors duration-150 ${
                  isDraggingDrawer
                    ? 'bg-indigo-500'
                    : 'bg-transparent group-hover:bg-indigo-500/70'
                }`}
              />
            </div>

            <QuestionsPane bookPath={book.path} questions={book.questions} onRefresh={onRefresh} />
          </div>
        )}
        {viewMode === 'companion_full' && (
          <div className="relative flex min-w-0 flex-1 flex-col border-l border-slate-800 bg-[#070b14]">
            <VisualViewer
              chapterNumber={activeChapterIndex + 1}
              chapterTitle={activeChapterTitle}
              visual={matchedVisual}
              onCreateVisual={handleCreateVisualForChapter}
              onDeleteVisual={handleDeleteVisual}
              onSaveVisual={async (fileName, content) => {
                await VaultAPI.saveVisual(book.path, fileName, content);
                onRefresh();
              }}
            />
          </div>
        )}
      </div>

      {/* Workspace Bottom Navigation Bar (Chapters | Tags) */}
      <nav className="flex h-11 shrink-0 items-center justify-center gap-2 border-t border-slate-800/80 bg-[#070b14] px-4">
        <button
          type="button"
          onClick={() => setIsChaptersOpen((v) => !v)}
          className={`flex items-center gap-2 rounded-xl border px-4 py-1.5 text-xs font-semibold transition ${
            isChaptersOpen
              ? 'border-indigo-500/40 bg-indigo-600/20 text-indigo-200'
              : 'border-transparent text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
          }`}
        >
          <BookOpen size={14} />
          <span>Chapters</span>
        </button>
        <button
          type="button"
          disabled={!activeItemId}
          onClick={() => setIsTagsScreenOpen((v) => !v)}
          className={`flex items-center gap-2 rounded-xl border px-4 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
            isTagsScreenOpen
              ? 'border-indigo-500/45 bg-indigo-600/25 text-indigo-100 shadow-sm'
              : 'border-transparent text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
          }`}
          title="Manage Quick Switch tags, emoji icon, and color theme for this chapter or subpage"
        >
          <Tag size={14} />
          <span>Tags</span>
          {activeItemTags.length > 0 && (
            <span className="rounded-full bg-indigo-500/30 px-1.5 py-0 font-mono text-[10px] text-indigo-200">
              {activeItemTags.length}
            </span>
          )}
        </button>
      </nav>

      {/* Full-screen mouse capture guard to prevent iframe from trapping drag events */}
      {isDraggingDrawer && (
        <div className="fixed inset-0 z-50 cursor-col-resize select-none" />
      )}
    </div>
  );
};
