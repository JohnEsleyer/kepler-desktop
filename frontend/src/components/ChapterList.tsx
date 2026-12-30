import React, { useEffect, useMemo, useState } from 'react';
import { BookVolume, Chapter } from '../types/vault';
import {
  FileText,
  Trash2,
  GripVertical,
  ChevronUp,
  ChevronDown,
  MoreHorizontal,
  Plus,
  Pencil,
  FolderInput,
} from 'lucide-react';
import { SearchInput } from './ui/CustomUI';

export interface VolumeChapterItem {
  chapter: Chapter;
  globalIndex: number;
  volumeIndex: number;
}

interface ChapterListProps {
  allChapters: Chapter[];
  volumeChapters: VolumeChapterItem[];
  volumes: BookVolume[];
  activeVolume: BookVolume;
  volumeCounts: Record<number, number>;
  activeGlobalIndex: number;
  onSelectVolume: (volumeNumber: number) => void;
  onCreateVolume: () => void;
  onRenameVolume: (volume: BookVolume) => void;
  onDeleteVolume: (volume: BookVolume) => void;
  onCreateChapterInVolume: (volumeNumber: number) => void;
  onMoveChapterToVolume: (fileName: string, targetVolume: number) => void;
  onSelect: (globalIndex: number) => void;
  onDelete: (fileName: string) => void;
  onReorder: (newGlobalChapters: Chapter[]) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  otherVolumeMatch?: { volume: BookVolume; count: number } | null;
}

export const ChapterList: React.FC<ChapterListProps> = ({
  allChapters,
  volumeChapters,
  volumes,
  activeVolume,
  volumeCounts,
  activeGlobalIndex,
  onSelectVolume,
  onCreateVolume,
  onRenameVolume,
  onDeleteVolume,
  onCreateChapterInVolume,
  onMoveChapterToVolume,
  onSelect,
  onDelete,
  onReorder,
  searchQuery,
  onSearchChange,
  otherVolumeMatch,
}) => {
  const [draggedGlobalIdx, setDraggedGlobalIdx] = useState<number | null>(null);
  const [targetGlobalIdx, setTargetGlobalIdx] = useState<number | null>(null);
  const [volMenuPos, setVolMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [chapterMenu, setChapterMenu] = useState<{
    fileName: string;
    top: number;
    left: number;
  } | null>(null);

  const isSearching = searchQuery.trim().length > 0;

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return volumeChapters;
    return volumeChapters.filter((item) =>
      item.chapter.title.toLowerCase().includes(q)
    );
  }, [volumeChapters, searchQuery]);

  // Close menus on escape or resize.
  useEffect(() => {
    if (!volMenuPos && !chapterMenu) return;
    const close = () => {
      setVolMenuPos(null);
      setChapterMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
    };
  }, [volMenuPos, chapterMenu]);

  const openMenuAtButton = (
    e: React.MouseEvent<HTMLButtonElement>,
    width: number,
    estHeight: number
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    const top =
      rect.bottom + estHeight + 8 > window.innerHeight
        ? Math.max(8, rect.top - estHeight - 4)
        : rect.bottom + 4;
    return { top, left };
  };

  const handleDragStart = (e: React.DragEvent, globalIdx: number) => {
    setDraggedGlobalIdx(globalIdx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(globalIdx));
  };

  const handleDragOver = (e: React.DragEvent, globalIdx: number) => {
    if (isSearching) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedGlobalIdx === null || draggedGlobalIdx === globalIdx) return;
    setTargetGlobalIdx(globalIdx);
  };

  const handleDrop = (e: React.DragEvent, dropGlobalIdx: number) => {
    if (isSearching) return;
    e.preventDefault();
    if (draggedGlobalIdx === null || draggedGlobalIdx === dropGlobalIdx) {
      setDraggedGlobalIdx(null);
      setTargetGlobalIdx(null);
      return;
    }

    const reordered = [...allChapters];
    const [moved] = reordered.splice(draggedGlobalIdx, 1);
    reordered.splice(dropGlobalIdx, 0, moved);

    setDraggedGlobalIdx(null);
    setTargetGlobalIdx(null);
    onReorder(reordered);
  };

  const swapGlobalIndices = (
    e: React.MouseEvent,
    fromGlobalIdx: number,
    toGlobalIdx: number
  ) => {
    e.stopPropagation();
    if (
      fromGlobalIdx < 0 ||
      toGlobalIdx < 0 ||
      fromGlobalIdx >= allChapters.length ||
      toGlobalIdx >= allChapters.length ||
      fromGlobalIdx === toGlobalIdx
    ) {
      return;
    }
    const reordered = [...allChapters];
    [reordered[fromGlobalIdx], reordered[toGlobalIdx]] = [
      reordered[toGlobalIdx],
      reordered[fromGlobalIdx],
    ];
    onReorder(reordered);
  };

  const otherVolumes = volumes.filter((v) => v.number !== activeVolume.number);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Volume Switcher Strip */}
      <div className="flex items-center gap-1 border-b border-slate-800/60 bg-[#060913] px-2 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto scrollbar-none">
          {volumes.map((vol) => {
            const isActive = vol.number === activeVolume.number;
            const count = volumeCounts[vol.number] ?? 0;
            return (
              <button
                key={vol.number}
                type="button"
                onClick={() => onSelectVolume(vol.number)}
                title={`${vol.title} (${count})`}
                className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  isActive
                    ? 'border-indigo-500/50 bg-indigo-600/25 text-indigo-100 shadow-sm'
                    : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <span className="max-w-[96px] truncate">{vol.title}</span>
                <span
                  className={`rounded px-1 py-0 font-mono text-[9px] ${
                    isActive
                      ? 'bg-indigo-500/30 text-indigo-200'
                      : 'bg-black/40 text-slate-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={onCreateVolume}
            className="flex shrink-0 items-center gap-0.5 rounded-lg border border-dashed border-slate-700 bg-slate-900/40 px-2 py-1 text-[10px] font-semibold text-slate-400 transition hover:border-indigo-500/50 hover:bg-indigo-600/15 hover:text-indigo-200"
            title="Create New Volume"
          >
            <Plus size={11} />
            <span>Vol</span>
          </button>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (volMenuPos) {
              setVolMenuPos(null);
            } else {
              setChapterMenu(null);
              setVolMenuPos(openMenuAtButton(e, 184, 128));
            }
          }}
          className="shrink-0 rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          title="Volume Options"
        >
          <MoreHorizontal size={14} />
        </button>
      </div>

      {/* Chapter Title Search Bar */}
      <div className="border-b border-slate-800/50 px-2 py-2">
        <SearchInput
          value={searchQuery}
          onChange={onSearchChange}
          placeholder="Search chapters..."
          className="w-full"
        />
      </div>

      {/* Chapters List */}
      <div
        className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2"
        onScroll={() => {
          if (chapterMenu) setChapterMenu(null);
        }}
      >
        {volumeChapters.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-3 py-10 text-center">
            <p className="text-xs font-semibold text-slate-400">
              No chapters in {activeVolume.title}
            </p>
            <button
              type="button"
              onClick={() => onCreateChapterInVolume(activeVolume.number)}
              className="mt-3 flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-600/20 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-200 transition hover:bg-indigo-600/35 hover:text-white"
            >
              <Plus size={12} /> Add Chapter
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-3 py-8 text-center">
            <p className="text-xs font-semibold text-slate-400">No matching chapters</p>
            <div className="mt-2.5 flex flex-col items-center gap-1.5">
              {otherVolumeMatch && (
                <button
                  type="button"
                  onClick={() => onSelectVolume(otherVolumeMatch.volume.number)}
                  className="rounded-lg border border-indigo-500/40 bg-indigo-600/20 px-2.5 py-1 text-[11px] font-medium text-indigo-200 transition hover:bg-indigo-600/35 hover:text-white"
                >
                  {otherVolumeMatch.count} match{otherVolumeMatch.count === 1 ? '' : 'es'} in{' '}
                  {otherVolumeMatch.volume.title}
                </button>
              )}
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-slate-700 hover:text-white"
              >
                Clear search
              </button>
            </div>
          </div>
        ) : (
          <>
            {filteredItems.map((item) => {
              const { chapter: ch, globalIndex, volumeIndex } = item;
              const isDragging = draggedGlobalIdx === globalIndex;
              const isTarget = targetGlobalIdx === globalIndex;
              const isActive = activeGlobalIndex === globalIndex;
              const prevSibling = volumeIndex > 0 ? volumeChapters[volumeIndex - 1] : null;
              const nextSibling =
                volumeIndex < volumeChapters.length - 1
                  ? volumeChapters[volumeIndex + 1]
                  : null;

              return (
                <div
                  key={ch.id}
                  onDragOver={(e) => handleDragOver(e, globalIndex)}
                  onDrop={(e) => handleDrop(e, globalIndex)}
                  onClick={() => onSelect(globalIndex)}
                  className={`group relative flex cursor-pointer select-none items-center justify-between rounded-xl px-2 py-2 text-xs font-medium transition ${
                    isActive
                      ? 'border border-indigo-500/30 bg-indigo-600/20 text-indigo-200 shadow-sm'
                      : 'border border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                  } ${isDragging ? 'border-dashed border-indigo-500 opacity-30' : ''} ${
                    isTarget ? 'border-t-2 border-t-indigo-400 bg-indigo-950/40' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5 truncate">
                    {!isSearching && (
                      <span
                        draggable
                        onDragStart={(e) => {
                          e.stopPropagation();
                          handleDragStart(e, globalIndex);
                        }}
                        onDragEnd={() => {
                          setDraggedGlobalIdx(null);
                          setTargetGlobalIdx(null);
                        }}
                        className="shrink-0 cursor-grab p-0.5 text-slate-500 transition hover:text-indigo-300 active:cursor-grabbing"
                        title="Drag up or down to reorder"
                      >
                        <GripVertical size={14} />
                      </span>
                    )}
                    <span
                      className={`w-4 shrink-0 text-right font-mono text-[10px] font-semibold ${
                        isActive ? 'text-indigo-400' : 'text-slate-500'
                      }`}
                    >
                      {String(volumeIndex + 1).padStart(2, '0')}
                    </span>
                    <FileText
                      size={14}
                      className={
                        isActive ? 'shrink-0 text-indigo-400' : 'shrink-0 text-slate-500'
                      }
                    />
                    <span className="truncate">{ch.title}</span>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                    {!isSearching && (
                      <>
                        <button
                          type="button"
                          disabled={!prevSibling}
                          onClick={(e) =>
                            prevSibling &&
                            swapGlobalIndices(e, globalIndex, prevSibling.globalIndex)
                          }
                          className="p-1 text-slate-400 transition hover:text-white disabled:opacity-20 disabled:hover:text-slate-400"
                          title="Move Up"
                        >
                          <ChevronUp size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={!nextSibling}
                          onClick={(e) =>
                            nextSibling &&
                            swapGlobalIndices(e, globalIndex, nextSibling.globalIndex)
                          }
                          className="p-1 text-slate-400 transition hover:text-white disabled:opacity-20 disabled:hover:text-slate-400"
                          title="Move Down"
                        >
                          <ChevronDown size={13} />
                        </button>
                      </>
                    )}
                    {volumes.length > 1 ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setVolMenuPos(null);
                          if (chapterMenu?.fileName === ch.fileName) {
                            setChapterMenu(null);
                          } else {
                            const estHeight = otherVolumes.length * 32 + 52;
                            const pos = openMenuAtButton(e, 196, estHeight);
                            setChapterMenu({ fileName: ch.fileName, ...pos });
                          }
                        }}
                        className="p-1 text-slate-400 transition hover:text-white"
                        title="Chapter options"
                      >
                        <MoreHorizontal size={13} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete(ch.fileName);
                        }}
                        className="p-1 text-slate-500 transition hover:text-rose-400"
                        title="Delete chapter"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {isSearching && otherVolumeMatch && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => onSelectVolume(otherVolumeMatch.volume.number)}
                  className="rounded-lg border border-indigo-500/30 bg-indigo-950/30 px-2.5 py-1 text-[10px] font-medium text-indigo-300 transition hover:border-indigo-400/50 hover:bg-indigo-600/20 hover:text-white"
                >
                  Also {otherVolumeMatch.count} match{otherVolumeMatch.count === 1 ? '' : 'es'} in{' '}
                  {otherVolumeMatch.volume.title}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Volume Options Menu (fixed so sidebar overflow never clips it) */}
      {volMenuPos && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setVolMenuPos(null)} />
          <div
            style={{ top: `${volMenuPos.top}px`, left: `${volMenuPos.left}px` }}
            className="fixed z-50 w-48 overflow-hidden rounded-xl border border-slate-700 bg-[#0b0f19] p-1 shadow-2xl shadow-black/80"
          >
            <button
              type="button"
              onClick={() => {
                setVolMenuPos(null);
                onCreateVolume();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 transition hover:bg-slate-800 hover:text-white"
            >
              <Plus size={13} className="text-indigo-400" />
              <span>New Volume</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setVolMenuPos(null);
                onRenameVolume(activeVolume);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 transition hover:bg-slate-800 hover:text-white"
            >
              <Pencil size={13} className="text-slate-400" />
              <span className="truncate">Rename {activeVolume.title}</span>
            </button>
            {volumes.length > 1 && (
              <>
                <div className="my-1 border-t border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    setVolMenuPos(null);
                    onDeleteVolume(activeVolume);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-rose-300 transition hover:bg-rose-950/50 hover:text-rose-200"
                >
                  <Trash2 size={13} />
                  <span className="truncate">Delete {activeVolume.title}</span>
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* Chapter Row Options Menu (Move to Volume + Delete) */}
      {chapterMenu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setChapterMenu(null)} />
          <div
            style={{ top: `${chapterMenu.top}px`, left: `${chapterMenu.left}px` }}
            className="fixed z-50 w-52 overflow-hidden rounded-xl border border-slate-700 bg-[#0b0f19] p-1 shadow-2xl shadow-black/80"
          >
            {otherVolumes.map((vol) => (
              <button
                key={vol.number}
                type="button"
                onClick={() => {
                  const targetFile = chapterMenu.fileName;
                  setChapterMenu(null);
                  onMoveChapterToVolume(targetFile, vol.number);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 transition hover:bg-indigo-600/20 hover:text-indigo-100"
              >
                <FolderInput size={13} className="shrink-0 text-indigo-400" />
                <span className="truncate">Move to {vol.title}</span>
              </button>
            ))}
            <div className="my-1 border-t border-slate-800" />
            <button
              type="button"
              onClick={() => {
                const targetFile = chapterMenu.fileName;
                setChapterMenu(null);
                onDelete(targetFile);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-rose-300 transition hover:bg-rose-950/50 hover:text-rose-200"
            >
              <Trash2 size={13} />
              <span>Delete Chapter</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};
