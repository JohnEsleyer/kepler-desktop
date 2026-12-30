import { BookVolume, Chapter } from '../types/vault';

const STABLE_CH_RE = /^(?:0*\d+_)?(ch-[a-zA-Z0-9]+)(?:_|$)/;

/**
 * Extracts a reorder-stable chapter identifier matching the Go backend helper.
 * e.g. "02_ch-e5f6_Orbital_Transfers.md" -> "ch-e5f6".
 */
export function extractStableChapterId(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '');
  const match = STABLE_CH_RE.exec(base);
  return match && match[1] ? match[1] : base;
}

/**
 * Pure normalization mirroring services.NormalizeVolumes:
 * 1. Deduplicate rawVolumes by number >= 1.
 * 2. Fill blank titles with "Volume <number>".
 * 3. Auto-create missing volumes referenced in chapterVolumes (or chapter.volume).
 * 4. Insert Volume 1 ONLY if the resulting list is empty.
 * 5. Sort ascending by number.
 */
export function normalizeVolumes(
  rawVolumes?: BookVolume[],
  chapterVolumes?: Record<string, number>,
  chapters?: Chapter[]
): BookVolume[] {
  const byNumber = new Map<number, BookVolume>();

  if (Array.isArray(rawVolumes)) {
    for (const v of rawVolumes) {
      const num = Math.trunc(Number(v?.number));
      if (!Number.isFinite(num) || num < 1) continue;
      if (byNumber.has(num)) continue;
      const title = (v?.title || '').trim() || `Volume ${num}`;
      byNumber.set(num, { number: num, title });
    }
  }

  if (chapterVolumes) {
    for (const rawNum of Object.values(chapterVolumes)) {
      const num = Math.trunc(Number(rawNum));
      if (!Number.isFinite(num) || num < 1) continue;
      if (!byNumber.has(num)) {
        byNumber.set(num, { number: num, title: `Volume ${num}` });
      }
    }
  }

  if (Array.isArray(chapters)) {
    for (const ch of chapters) {
      const num = Math.trunc(Number(ch?.volume));
      if (!Number.isFinite(num) || num < 1) continue;
      if (!byNumber.has(num)) {
        byNumber.set(num, { number: num, title: `Volume ${num}` });
      }
    }
  }

  if (byNumber.size === 0) {
    byNumber.set(1, { number: 1, title: 'Volume 1' });
  }

  return Array.from(byNumber.values()).sort((a, b) => a.number - b.number);
}

export function resolveChapterVolume(
  chapter: Chapter | undefined,
  volumes: BookVolume[],
  chapterVolumes?: Record<string, number>
): number {
  const defaultVol = volumes.length > 0 ? volumes[0].number : 1;
  if (!chapter) return defaultVol;

  const direct = Math.trunc(Number(chapter.volume));
  if (Number.isFinite(direct) && direct >= 1) {
    return direct;
  }

  if (chapterVolumes) {
    const base = chapter.fileName.replace(/\.[^.]+$/, '');
    const stable = extractStableChapterId(chapter.fileName);
    const candidates = [stable, chapter.id, base, chapter.fileName];
    for (const key of candidates) {
      const val = Math.trunc(Number(chapterVolumes[key]));
      if (Number.isFinite(val) && val >= 1) {
        return val;
      }
    }
  }

  return defaultVol;
}

export function nextVolumeNumber(volumes: BookVolume[]): number {
  if (volumes.length === 0) return 1;
  let max = 0;
  for (const v of volumes) {
    if (v.number > max) max = v.number;
  }
  return max + 1;
}

/**
 * Mirrors services.FallbackVolumeAfterDelete:
 * Prefers largest remaining volume number < deleted; otherwise first remaining.
 * Returns null if fewer than 2 volumes exist.
 */
export function fallbackVolumeAfterDelete(
  volumes: BookVolume[],
  deleted: number
): number | null {
  const remaining = volumes
    .filter((v) => v.number !== deleted)
    .sort((a, b) => a.number - b.number);
  if (remaining.length === 0) return null;

  let bestSmaller: number | null = null;
  for (const v of remaining) {
    if (v.number < deleted) {
      bestSmaller = v.number;
    }
  }
  return bestSmaller !== null ? bestSmaller : remaining[0].number;
}
