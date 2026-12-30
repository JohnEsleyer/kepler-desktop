export interface TagStyle {
  /** Vibrant pill style for inline tags (e.g. Command Palette, tag lists). */
  badge: string;
  /** High-contrast vibrant pill style for tags overlaid on book cover art. */
  cardBadge: string;
  /** Inactive filter chip style in the Bookshelf tag bar. */
  chip: string;
  /** Active filter chip style in the Bookshelf tag bar. */
  chipActive: string;
  /** Tag icon color accent. */
  icon: string;
  /** Modal row border/tint when selected. */
  modalRowActive: string;
}

const TAG_PALETTES: TagStyle[] = [
  {
    badge: 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200',
    cardBadge: 'border-cyan-400/75 bg-cyan-950/80 text-cyan-100 shadow-sm shadow-cyan-950/50',
    chip: 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200 hover:border-cyan-300/80 hover:bg-cyan-500/25',
    chipActive: 'border-cyan-300 bg-cyan-500/35 text-white shadow-sm shadow-cyan-500/35 ring-1 ring-cyan-300/40',
    icon: 'text-cyan-300',
    modalRowActive: 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100',
  },
  {
    badge: 'border-violet-400/60 bg-violet-500/20 text-violet-200',
    cardBadge: 'border-violet-400/75 bg-violet-950/80 text-violet-100 shadow-sm shadow-violet-950/50',
    chip: 'border-violet-400/45 bg-violet-500/15 text-violet-200 hover:border-violet-300/80 hover:bg-violet-500/25',
    chipActive: 'border-violet-300 bg-violet-500/35 text-white shadow-sm shadow-violet-500/35 ring-1 ring-violet-300/40',
    icon: 'text-violet-300',
    modalRowActive: 'border-violet-400/60 bg-violet-500/20 text-violet-100',
  },
  {
    badge: 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200',
    cardBadge: 'border-emerald-400/75 bg-emerald-950/80 text-emerald-100 shadow-sm shadow-emerald-950/50',
    chip: 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:border-emerald-300/80 hover:bg-emerald-500/25',
    chipActive: 'border-emerald-300 bg-emerald-500/35 text-white shadow-sm shadow-emerald-500/35 ring-1 ring-emerald-300/40',
    icon: 'text-emerald-300',
    modalRowActive: 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100',
  },
  {
    badge: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
    cardBadge: 'border-amber-400/75 bg-amber-950/80 text-amber-100 shadow-sm shadow-amber-950/50',
    chip: 'border-amber-400/45 bg-amber-500/15 text-amber-200 hover:border-amber-300/80 hover:bg-amber-500/25',
    chipActive: 'border-amber-300 bg-amber-500/35 text-white shadow-sm shadow-amber-500/35 ring-1 ring-amber-300/40',
    icon: 'text-amber-300',
    modalRowActive: 'border-amber-400/60 bg-amber-500/20 text-amber-100',
  },
  {
    badge: 'border-rose-400/60 bg-rose-500/20 text-rose-200',
    cardBadge: 'border-rose-400/75 bg-rose-950/80 text-rose-100 shadow-sm shadow-rose-950/50',
    chip: 'border-rose-400/45 bg-rose-500/15 text-rose-200 hover:border-rose-300/80 hover:bg-rose-500/25',
    chipActive: 'border-rose-300 bg-rose-500/35 text-white shadow-sm shadow-rose-500/35 ring-1 ring-rose-300/40',
    icon: 'text-rose-300',
    modalRowActive: 'border-rose-400/60 bg-rose-500/20 text-rose-100',
  },
  {
    badge: 'border-sky-400/60 bg-sky-500/20 text-sky-200',
    cardBadge: 'border-sky-400/75 bg-sky-950/80 text-sky-100 shadow-sm shadow-sky-950/50',
    chip: 'border-sky-400/45 bg-sky-500/15 text-sky-200 hover:border-sky-300/80 hover:bg-sky-500/25',
    chipActive: 'border-sky-300 bg-sky-500/35 text-white shadow-sm shadow-sky-500/35 ring-1 ring-sky-300/40',
    icon: 'text-sky-300',
    modalRowActive: 'border-sky-400/60 bg-sky-500/20 text-sky-100',
  },
  {
    badge: 'border-fuchsia-400/60 bg-fuchsia-500/20 text-fuchsia-200',
    cardBadge: 'border-fuchsia-400/75 bg-fuchsia-950/80 text-fuchsia-100 shadow-sm shadow-fuchsia-950/50',
    chip: 'border-fuchsia-400/45 bg-fuchsia-500/15 text-fuchsia-200 hover:border-fuchsia-300/80 hover:bg-fuchsia-500/25',
    chipActive: 'border-fuchsia-300 bg-fuchsia-500/35 text-white shadow-sm shadow-fuchsia-500/35 ring-1 ring-fuchsia-300/40',
    icon: 'text-fuchsia-300',
    modalRowActive: 'border-fuchsia-400/60 bg-fuchsia-500/20 text-fuchsia-100',
  },
  {
    badge: 'border-orange-400/60 bg-orange-500/20 text-orange-200',
    cardBadge: 'border-orange-400/75 bg-orange-950/80 text-orange-100 shadow-sm shadow-orange-950/50',
    chip: 'border-orange-400/45 bg-orange-500/15 text-orange-200 hover:border-orange-300/80 hover:bg-orange-500/25',
    chipActive: 'border-orange-300 bg-orange-500/35 text-white shadow-sm shadow-orange-500/35 ring-1 ring-orange-300/40',
    icon: 'text-orange-300',
    modalRowActive: 'border-orange-400/60 bg-orange-500/20 text-orange-100',
  },
  {
    badge: 'border-teal-400/60 bg-teal-500/20 text-teal-200',
    cardBadge: 'border-teal-400/75 bg-teal-950/80 text-teal-100 shadow-sm shadow-teal-950/50',
    chip: 'border-teal-400/45 bg-teal-500/15 text-teal-200 hover:border-teal-300/80 hover:bg-teal-500/25',
    chipActive: 'border-teal-300 bg-teal-500/35 text-white shadow-sm shadow-teal-500/35 ring-1 ring-teal-300/40',
    icon: 'text-teal-300',
    modalRowActive: 'border-teal-400/60 bg-teal-500/20 text-teal-100',
  },
  {
    badge: 'border-lime-400/60 bg-lime-500/20 text-lime-200',
    cardBadge: 'border-lime-400/75 bg-lime-950/80 text-lime-100 shadow-sm shadow-lime-950/50',
    chip: 'border-lime-400/45 bg-lime-500/15 text-lime-200 hover:border-lime-300/80 hover:bg-lime-500/25',
    chipActive: 'border-lime-300 bg-lime-500/35 text-white shadow-sm shadow-lime-500/35 ring-1 ring-lime-300/40',
    icon: 'text-lime-300',
    modalRowActive: 'border-lime-400/60 bg-lime-500/20 text-lime-100',
  },
];

export function getTagStyle(tag: string): TagStyle {
  const normalized = (tag || '').trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const idx = (hash >>> 0) % TAG_PALETTES.length;
  return TAG_PALETTES[idx];
}
