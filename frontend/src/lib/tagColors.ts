import { PageTag, RootSearchEntry } from '../types/vault';

export interface TagColorTheme {
  id: string;
  label: string;
  swatch: string;
  border: string;
  bg: string;
  bgActive: string;
  text: string;
  chip: string;
  ring: string;
  dot: string;
}

export const TAG_COLOR_THEMES: TagColorTheme[] = [
  {
    id: 'indigo',
    label: 'Indigo',
    swatch: 'bg-indigo-500',
    border: 'border-indigo-500/45',
    bg: 'bg-indigo-500/10',
    bgActive: 'bg-indigo-500/20',
    text: 'text-indigo-200',
    chip: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200',
    ring: 'ring-indigo-400',
    dot: 'bg-indigo-400',
  },
  {
    id: 'cyan',
    label: 'Cyan',
    swatch: 'bg-cyan-500',
    border: 'border-cyan-500/45',
    bg: 'bg-cyan-500/10',
    bgActive: 'bg-cyan-500/20',
    text: 'text-cyan-200',
    chip: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200',
    ring: 'ring-cyan-400',
    dot: 'bg-cyan-400',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    swatch: 'bg-emerald-500',
    border: 'border-emerald-500/45',
    bg: 'bg-emerald-500/10',
    bgActive: 'bg-emerald-500/20',
    text: 'text-emerald-200',
    chip: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
    ring: 'ring-emerald-400',
    dot: 'bg-emerald-400',
  },
  {
    id: 'amber',
    label: 'Amber',
    swatch: 'bg-amber-500',
    border: 'border-amber-500/45',
    bg: 'bg-amber-500/10',
    bgActive: 'bg-amber-500/20',
    text: 'text-amber-200',
    chip: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
    ring: 'ring-amber-400',
    dot: 'bg-amber-400',
  },
  {
    id: 'rose',
    label: 'Rose',
    swatch: 'bg-rose-500',
    border: 'border-rose-500/45',
    bg: 'bg-rose-500/10',
    bgActive: 'bg-rose-500/20',
    text: 'text-rose-200',
    chip: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
    ring: 'ring-rose-400',
    dot: 'bg-rose-400',
  },
  {
    id: 'violet',
    label: 'Violet',
    swatch: 'bg-violet-500',
    border: 'border-violet-500/45',
    bg: 'bg-violet-500/10',
    bgActive: 'bg-violet-500/20',
    text: 'text-violet-200',
    chip: 'border-violet-400/40 bg-violet-500/15 text-violet-200',
    ring: 'ring-violet-400',
    dot: 'bg-violet-400',
  },
  {
    id: 'sky',
    label: 'Sky',
    swatch: 'bg-sky-500',
    border: 'border-sky-500/45',
    bg: 'bg-sky-500/10',
    bgActive: 'bg-sky-500/20',
    text: 'text-sky-200',
    chip: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
    ring: 'ring-sky-400',
    dot: 'bg-sky-400',
  },
  {
    id: 'orange',
    label: 'Orange',
    swatch: 'bg-orange-500',
    border: 'border-orange-500/45',
    bg: 'bg-orange-500/10',
    bgActive: 'bg-orange-500/20',
    text: 'text-orange-200',
    chip: 'border-orange-400/40 bg-orange-500/15 text-orange-200',
    ring: 'ring-orange-400',
    dot: 'bg-orange-400',
  },
  {
    id: 'teal',
    label: 'Teal',
    swatch: 'bg-teal-500',
    border: 'border-teal-500/45',
    bg: 'bg-teal-500/10',
    bgActive: 'bg-teal-500/20',
    text: 'text-teal-200',
    chip: 'border-teal-400/40 bg-teal-500/15 text-teal-200',
    ring: 'ring-teal-400',
    dot: 'bg-teal-400',
  },
  {
    id: 'pink',
    label: 'Pink',
    swatch: 'bg-pink-500',
    border: 'border-pink-500/45',
    bg: 'bg-pink-500/10',
    bgActive: 'bg-pink-500/20',
    text: 'text-pink-200',
    chip: 'border-pink-400/40 bg-pink-500/15 text-pink-200',
    ring: 'ring-pink-400',
    dot: 'bg-pink-400',
  },
  {
    id: 'lime',
    label: 'Lime',
    swatch: 'bg-lime-500',
    border: 'border-lime-500/45',
    bg: 'bg-lime-500/10',
    bgActive: 'bg-lime-500/20',
    text: 'text-lime-200',
    chip: 'border-lime-400/40 bg-lime-500/15 text-lime-200',
    ring: 'ring-lime-400',
    dot: 'bg-lime-400',
  },
  {
    id: 'slate',
    label: 'Slate',
    swatch: 'bg-slate-400',
    border: 'border-slate-500/45',
    bg: 'bg-slate-500/10',
    bgActive: 'bg-slate-500/20',
    text: 'text-slate-200',
    chip: 'border-slate-400/40 bg-slate-500/15 text-slate-200',
    ring: 'ring-slate-300',
    dot: 'bg-slate-400',
  },
];

export function getTagColorTheme(colorId?: string): TagColorTheme {
  const key = (colorId || '').trim().toLowerCase();
  return TAG_COLOR_THEMES.find((t) => t.id === key) || TAG_COLOR_THEMES[0];
}

export interface EmojiCategory {
  id: string;
  label: string;
  emojis: string[];
}

export const TAG_EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'science',
    label: 'Science',
    emojis: ['🪐', '🚀', '🛰️', '⚛️', '🔬', '🧪', '🧬', '🔭', '🌌', '⚡', '🧲', '📐', '📊', '📈', '💡', '🧠', '🌍', '🌙', '☀️', '🌊'],
  },
  {
    id: 'code',
    label: 'Tech',
    emojis: ['💻', '🖥️', '⌨️', '🔧', '⚙️', '🛠️', '🧩', '🗄️', '🔐', '🔑', '📡', '🔌', '🤖', '📦', '🐛', '🔥', '⏱️', '📋', '🔗', '🗂️'],
  },
  {
    id: 'study',
    label: 'Study',
    emojis: ['📚', '📖', '📝', '✏️', '📌', '🔖', '🎯', '🏆', '💎', '⭐', '✨', '🎓', '🗂️', '🧭', '🗺️', '📅', '✅', '❓', '❗', '💬'],
  },
  {
    id: 'symbols',
    label: 'Symbols',
    emojis: ['❤️', '💜', '💙', '💚', '💛', '🧡', '🖤', '🤍', '🔺', '🔷', '🔶', '⭕', '♾️', '➡️', '⬅️', '🔄', '⚠️', '🚩', '🔔', '🎉'],
  },
  {
    id: 'nature',
    label: 'Nature',
    emojis: ['🌱', '🌿', '🍀', '🌳', '🌸', '🌻', '🌹', '🍃', '🌈', '❄️', '🌧️', '☀️', '🌙', '⭐', '🔥', '💧', '🌋', '🏔️', '🌊', '🌵'],
  },
];

export interface ParsedQuickSwitchQuery {
  ids: string[];
  keywords: string[];
  sentences: string[];
  remainder: string;
  isQueryMode: boolean;
}

export function parseQuickSwitchQuery(raw: string): ParsedQuickSwitchQuery {
  const ids: string[] = [];
  const keywords: string[] = [];
  const sentences: string[] = [];

  // 1. Extract quoted sentence tags (supports unclosed trailing quote while typing).
  let working = raw.replace(/"([^"]*)"?/g, (_, phrase: string) => {
    const clean = phrase.trim();
    if (clean) sentences.push(clean.toLowerCase());
    return ' ';
  });

  // 2. Extract @id tokens.
  working = working.replace(/@([a-zA-Z0-9_\-]+)/g, (_, idTok: string) => {
    const clean = idTok.trim().toLowerCase();
    if (clean) ids.push(clean);
    return ' ';
  });

  // 3. Extract #keyword tokens (supports "#a, #b" or "#a #b").
  working = working.replace(/#([a-zA-Z0-9_\-]+)/g, (_, kwTok: string) => {
    const clean = kwTok.trim().toLowerCase();
    if (clean) keywords.push(clean);
    return ' ';
  });

  const remainder = working.replace(/[,]+/g, ' ').replace(/\s+/g, ' ').trim();
  const isQueryMode =
    ids.length > 0 ||
    keywords.length > 0 ||
    sentences.length > 0 ||
    raw.includes('@') ||
    raw.includes('#') ||
    raw.includes('"');

  return {
    ids: Array.from(new Set(ids)),
    keywords: Array.from(new Set(keywords)),
    sentences: Array.from(new Set(sentences)),
    remainder,
    isQueryMode,
  };
}

function tokenizeWords(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function sentenceCloseness(queryPhrase: string, targetSentence: string): number {
  const q = queryPhrase.trim().toLowerCase();
  const t = targetSentence.trim().toLowerCase();
  if (!q || !t) return 0;
  if (t === q) return 1000;
  if (t.includes(q)) return 750 - Math.min(200, t.length - q.length);

  const qTokens = tokenizeWords(q);
  const tTokens = tokenizeWords(t);
  if (qTokens.length === 0 || tTokens.length === 0) return 0;

  let matched = 0;
  let partial = 0;
  for (const qt of qTokens) {
    if (tTokens.includes(qt)) {
      matched++;
    } else if (tTokens.some((tt) => tt.startsWith(qt) || (qt.length >= 4 && tt.includes(qt)))) {
      partial++;
    }
  }

  const coverage = (matched + partial * 0.6) / qTokens.length;
  if (coverage <= 0) return 0;

  const precision = (matched + partial * 0.5) / tTokens.length;
  return 180 + coverage * 360 + precision * 120;
}

export interface RankedSearchMatch {
  entry: RootSearchEntry;
  score: number;
  displayTag: PageTag | null;
  matchedKeywords: string[];
  bestSentence: string | null;
  matchedId: boolean;
}

export function scoreEntryForQuery(
  entry: RootSearchEntry,
  parsed: ParsedQuickSwitchQuery
): RankedSearchMatch | null {
  const tags = entry.tags || [];
  let score = 0;
  let matchedId = false;
  const matchedKeywords = new Set<string>();
  let bestSentence: string | null = null;
  let bestSentenceScore = 0;
  let bestTag: PageTag | null = tags[0] || null;
  let bestTagScore = -1;

  // @id matching
  if (parsed.ids.length > 0) {
    const shortLower = (entry.shortId || '').toLowerCase();
    const idLower = (entry.id || '').toLowerCase();
    const fileLower = (entry.fileName || '').toLowerCase();
    let allIdsOk = true;
    for (const qid of parsed.ids) {
      if (shortLower === qid || idLower === qid) {
        score += 1200;
        matchedId = true;
      } else if (shortLower.startsWith(qid) || idLower.startsWith(qid)) {
        score += 900;
        matchedId = true;
      } else if (shortLower.includes(qid) || idLower.includes(qid) || fileLower.includes(qid)) {
        score += 650;
        matchedId = true;
      } else {
        allIdsOk = false;
      }
    }
    if (!allIdsOk) return null;
  }

  // #keyword matching
  if (parsed.keywords.length > 0) {
    if (tags.length === 0) return null;
    let kwHits = 0;
    for (const qkw of parsed.keywords) {
      let bestForKw = 0;
      for (const tag of tags) {
        let tagKwScore = 0;
        for (const kw of tag.keywords || []) {
          const kl = kw.toLowerCase();
          if (kl === qkw) {
            tagKwScore = Math.max(tagKwScore, 420);
            matchedKeywords.add(kw);
          } else if (kl.startsWith(qkw)) {
            tagKwScore = Math.max(tagKwScore, 280);
            matchedKeywords.add(kw);
          } else if (kl.includes(qkw)) {
            tagKwScore = Math.max(tagKwScore, 180);
            matchedKeywords.add(kw);
          }
        }
        if (tagKwScore > bestTagScore) {
          bestTagScore = tagKwScore;
          bestTag = tag;
        }
        if (tagKwScore > bestForKw) bestForKw = tagKwScore;
      }
      if (bestForKw > 0) {
        kwHits++;
        score += bestForKw;
      }
    }
    if (kwHits === 0) return null;
    // Strong bonus when ALL searched keywords match.
    if (kwHits === parsed.keywords.length) {
      score += 200;
    }
  }

  // "sentence" matching (and fallback to keyword relatedness if sentences exist)
  if (parsed.sentences.length > 0) {
    let sentScoreTotal = 0;
    for (const qSent of parsed.sentences) {
      let bestForPhrase = 0;
      for (const tag of tags) {
        for (const s of tag.sentences || []) {
          const cs = sentenceCloseness(qSent, s);
          if (cs > bestForPhrase) {
            bestForPhrase = cs;
          }
          if (cs > bestSentenceScore) {
            bestSentenceScore = cs;
            bestSentence = s;
            if (cs >= bestTagScore) {
              bestTagScore = cs;
              bestTag = tag;
            }
          }
        }
      }
      // Also allow matching chapter/subpage title gently if sentence tags don't match strongly.
      if (bestForPhrase === 0) {
        const titleCs = sentenceCloseness(qSent, entry.title) * 0.65;
        if (titleCs > 0) {
          bestForPhrase = titleCs;
          if (!bestSentence) bestSentence = entry.title;
        }
      }
      sentScoreTotal += bestForPhrase;
    }
    if (sentScoreTotal <= 0 && parsed.keywords.length === 0) return null;
    score += sentScoreTotal;
  } else if (parsed.keywords.length > 0 && bestTag) {
    // When searching only by #keywords, surface the first sentence tag as context.
    if (bestTag.sentences && bestTag.sentences.length > 0) {
      bestSentence = bestTag.sentences[0];
    }
  }

  // Plain remainder text matching (when combined or plain search).
  if (parsed.remainder) {
    const r = parsed.remainder.toLowerCase();
    const titleLower = (entry.title || '').toLowerCase();
    const shortLower = (entry.shortId || '').toLowerCase();
    let remHit = false;

    if (titleLower === r) {
      score += 600;
      remHit = true;
    } else if (titleLower.startsWith(r)) {
      score += 420;
      remHit = true;
    } else if (titleLower.includes(r)) {
      score += 280;
      remHit = true;
    }
    if (shortLower.includes(r)) {
      score += 180;
      remHit = true;
    }

    for (const tag of tags) {
      for (const kw of tag.keywords || []) {
        if (kw.toLowerCase().includes(r)) {
          score += 260;
          matchedKeywords.add(kw);
          if (260 > bestTagScore) {
            bestTagScore = 260;
            bestTag = tag;
          }
          remHit = true;
        }
      }
      for (const s of tag.sentences || []) {
        const cs = sentenceCloseness(r, s);
        if (cs > 0) {
          score += cs;
          if (cs > bestSentenceScore) {
            bestSentenceScore = cs;
            bestSentence = s;
            if (cs >= bestTagScore) {
              bestTagScore = cs;
              bestTag = tag;
            }
          }
          remHit = true;
        }
      }
    }

    if (!remHit && !parsed.isQueryMode) return null;
    if (!remHit && parsed.ids.length === 0 && parsed.keywords.length === 0 && parsed.sentences.length === 0) {
      return null;
    }
  }

  if (score <= 0) return null;

  return {
    entry,
    score,
    displayTag: bestTag,
    matchedKeywords: Array.from(matchedKeywords),
    bestSentence,
    matchedId,
  };
}
