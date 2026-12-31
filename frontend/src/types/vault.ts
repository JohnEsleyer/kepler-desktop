export interface BookVolume {
  number: number;
  title: string;
}

export interface BookMeta {
  id: string;
  title: string;
  description: string;
  coverPreset: string;
  coverImage?: string | null;
  showTitleOnCover: boolean;
  tags: string[];
  isPinned: boolean;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt?: number;
  chapterDefaultViews?: Record<string, string>;
  volumes?: BookVolume[];
  chapterVolumes?: Record<string, number>;
}

export interface Chapter {
  id: string;
  bookId: string;
  fileName: string;
  title: string;
  content: string;
  position: number;
  volume?: number;
}

export interface Subpage {
  id: string;
  bookId: string;
  fileName: string;
  title: string;
  content: string;
}

export interface Question {
  id: string;
  title: string;
  answer: string;
  position: number;
}

export interface Visual {
  fileName: string;
  title: string;
  kind: 'html' | 'json';
  assignedChapter: number;
  content: string;
}

export interface Book {
  meta: BookMeta;
  path: string;
  chapters: Chapter[];
  subpages?: Subpage[];
  questions: Question[];
  visuals: Visual[];
}

export interface WorkspaceEntry {
  path: string;
  name: string;
  bookCount: number;
}

export type ChapterViewMode = 'editor_full' | 'split' | 'companion_full';

export interface RootBookEntry {
  id: string;
  title: string;
  description: string;
  tags: string[];
  workspaceName: string;
  workspacePath: string;
  bookPath: string;
  chapterCount: number;
}

export interface VaultScanResult {
  vaultPath: string;
  rootPath: string;
  rootName: string;
  books: Book[];
  tags: string[];
  workspaces: WorkspaceEntry[];
  activeWorkspace: string;
}

export interface PageTag {
  id: string;
  bookId: string;
  itemId: string;
  itemKind: 'chapter' | 'subpage';
  emoji: string;
  color: string;
  keywords: string[];
  sentences: string[];
  updatedAt: number;
}

export interface RootSearchEntry {
  id: string;
  shortId: string;
  itemKind: 'chapter' | 'subpage';
  title: string;
  fileName: string;
  chapterIndex: number;
  workspaceName: string;
  workspacePath: string;
  bookId: string;
  bookPath: string;
  bookTitle: string;
  volumeNumber: number;
  volumeTitle: string;
  tags: PageTag[];
}

export interface TabItem {
  id: string;
  workspacePath: string;
  bookId: string;
  bookPath: string;
  title: string;
  activeChapterIndex: number;
  lastOpenedAt?: number;
}
