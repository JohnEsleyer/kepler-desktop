import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Coffee,
  Dog,
  Flag,
  Lightbulb,
  Plane,
  Search,
  Shapes,
  Smile,
  Trophy,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import emojiGroups from 'unicode-emoji-json/data-by-group.json';

/**
 * Complete Unicode emoji set, grouped and ordered by the official Unicode
 * emoji-test.txt ordering (via unicode-emoji-json). Category chrome uses
 * Lucide icons; emojis themselves only appear as selectable content.
 */
const GROUP_ICONS: Record<string, LucideIcon> = {
  smileys_emotion: Smile,
  people_body: Users,
  animals_nature: Dog,
  food_drink: Coffee,
  travel_places: Plane,
  activities: Trophy,
  objects: Lightbulb,
  symbols: Shapes,
  flags: Flag,
};

const EMOJI_GROUPS = emojiGroups;

interface EmojiPickerProps {
  isOpen: boolean;
  anchorRect: DOMRect | null;
  onSelect: (emoji: string) => void;
  onClear?: () => void;
  onClose: () => void;
}

const POPOVER_WIDTH = 356;
const POPOVER_HEIGHT = 440;

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  isOpen,
  anchorRect,
  onSelect,
  onClear,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState(0);
  const popRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Array<HTMLElement | null>>([]);
  const headerRefs = useRef<Array<HTMLDivElement | null>>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollLockRef = useRef(false);

  const normalizedQuery = query.trim().toLowerCase().replace(/^:+|:+$/g, '');

  const filteredGroups = useMemo(() => {
    if (!normalizedQuery) return EMOJI_GROUPS;
    return EMOJI_GROUPS.map((group) => ({
      ...group,
      emojis: group.emojis.filter(
        (e) =>
          e.name.toLowerCase().includes(normalizedQuery) ||
          e.slug.includes(normalizedQuery.replace(/\s+/g, '_'))
      ),
    })).filter((group) => group.emojis.length > 0);
  }, [normalizedQuery]);

  const totalResults = useMemo(
    () => filteredGroups.reduce((sum, g) => sum + g.emojis.length, 0),
    [filteredGroups]
  );

  // Reset the picker each time it opens.
  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveGroup(0);
    requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      searchRef.current?.focus({ preventScroll: true });
    });
  }, [isOpen]);

  // Outside click / Escape handling.
  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  const updateActiveFromScroll = useCallback(() => {
    if (scrollLockRef.current) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const probe = scroller.scrollTop + 16;
    let current = 0;
    headerRefs.current.forEach((header, idx) => {
      if (header && header.offsetTop - scroller.offsetTop <= probe) current = idx;
    });
    setActiveGroup(current);
  }, []);

  const jumpToGroup = (idx: number) => {
    setActiveGroup(idx);
    if (normalizedQuery) {
      // Clearing search re-renders every section; scroll after React commits.
      setQuery('');
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const scroller = scrollRef.current;
          const section = sectionRefs.current[idx];
          if (scroller && section) {
            scroller.scrollTo({ top: Math.max(0, section.offsetTop - scroller.offsetTop - 4), behavior: 'smooth' });
          }
        });
      });
      return;
    }
    const scroller = scrollRef.current;
    const section = sectionRefs.current[idx];
    if (scroller && section) {
      scroller.scrollTo({ top: Math.max(0, section.offsetTop - scroller.offsetTop - 4), behavior: 'smooth' });
    }
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    scrollLockRef.current = true;
    const timer = window.setTimeout(() => {
      scrollLockRef.current = false;
    }, 400);
    return () => window.clearTimeout(timer);
  }, [isOpen, activeGroup]);

  if (!isOpen || !anchorRect) return null;

  const viewportH = window.innerHeight;
  const viewportW = window.innerWidth;
  const height = Math.min(POPOVER_HEIGHT, viewportH - 20);
  const left = Math.max(10, Math.min(anchorRect.left, viewportW - POPOVER_WIDTH - 10));
  const fitsBelow = anchorRect.bottom + 8 + height <= viewportH - 6;
  const top = fitsBelow
    ? anchorRect.bottom + 8
    : Math.max(10, Math.min(anchorRect.top - height - 8, viewportH - height - 10));

  const choose = (emoji: string) => {
    onSelect(emoji);
    onClose();
  };

  return (
    <div
      ref={popRef}
      style={{ top, left, width: POPOVER_WIDTH, height }}
      className="animate-modal-pop fixed z-[300] flex flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#070b14]/98 shadow-2xl shadow-black/80 backdrop-blur-xl"
    >
      {/* Search + close */}
      <div className="flex shrink-0 items-center gap-1.5 border-b border-slate-800 p-2.5">
        <div className="relative flex-1">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search emoji"
            aria-label="Search emoji"
            className="w-full rounded-lg border border-slate-800 bg-[#0b0f19] py-1.5 pl-8 pr-7 text-xs text-white outline-none transition placeholder:text-slate-500 focus:border-indigo-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 transition hover:text-white"
              title="Clear search"
            >
              <X size={12} />
            </button>
          )}
        </div>
        {onClear && (
          <button
            type="button"
            onClick={() => {
              onClear();
              onClose();
            }}
            className="shrink-0 rounded-lg px-2 py-1.5 text-[11px] font-medium text-rose-300 transition hover:bg-rose-950/50"
          >
            Remove
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          title="Close emoji picker"
        >
          <X size={14} />
        </button>
      </div>

      {/* Category tabs (Lucide icons only) */}
      {!normalizedQuery && (
        <div className="flex shrink-0 items-center justify-between gap-0.5 border-b border-slate-800 px-2 py-1.5">
          {EMOJI_GROUPS.map((group, idx) => {
            const Icon = GROUP_ICONS[group.slug] || Shapes;
            const active = activeGroup === idx;
            return (
              <button
                key={group.slug}
                type="button"
                onClick={() => jumpToGroup(idx)}
                title={group.name}
                aria-label={group.name}
                aria-pressed={active}
                className={`flex h-7 flex-1 items-center justify-center rounded-lg transition ${
                  active
                    ? 'bg-indigo-600/25 text-indigo-200'
                    : 'text-slate-500 hover:bg-slate-800/70 hover:text-slate-200'
                }`}
              >
                <Icon size={15} />
              </button>
            );
          })}
        </div>
      )}

      {/* Emoji grid, in conventional Unicode order */}
      <div
        ref={scrollRef}
        onScroll={updateActiveFromScroll}
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
      >
        {totalResults === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-slate-500">
            <Search size={18} />
            <p className="text-xs">No emoji found</p>
          </div>
        ) : (
          filteredGroups.map((group) => {
            const realIdx = EMOJI_GROUPS.findIndex((g) => g.slug === group.slug);
            return (
              <section
                key={group.slug}
                ref={(el) => {
                  sectionRefs.current[realIdx] = el;
                }}
                aria-label={group.name}
              >
                <div
                  ref={(el) => {
                    headerRefs.current[realIdx] = el;
                  }}
                  className="sticky top-0 z-10 -mx-2 bg-[#070b14]/95 px-3 pb-1 pt-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 backdrop-blur-sm"
                >
                  {group.name}
                </div>
                <div className="grid grid-cols-8 gap-0.5">
                  {group.emojis.map((entry) => (
                    <button
                      key={entry.emoji}
                      type="button"
                      title={entry.name}
                      aria-label={entry.name}
                      onClick={() => choose(entry.emoji)}
                      className="font-emoji flex h-9 w-full items-center justify-center rounded-lg text-[19px] leading-none transition duration-100 hover:scale-110 hover:bg-indigo-600/25 active:scale-95"
                    >
                      {entry.emoji}
                    </button>
                  ))}
                </div>
              </section>
            );
          })
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between border-t border-slate-800 bg-[#050811] px-3 py-1.5 text-[10px] text-slate-500">
        <span>
          {normalizedQuery
            ? `${totalResults} result${totalResults === 1 ? '' : 's'}`
            : `${EMOJI_GROUPS.reduce((sum, g) => sum + g.emojis.length, 0)} emojis`}
        </span>
        <span>{normalizedQuery ? 'Search results' : EMOJI_GROUPS[activeGroup]?.name}</span>
      </div>
    </div>
  );
};
