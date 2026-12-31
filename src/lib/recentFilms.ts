import type { AudioMode, FilmLengthPreset, FilmPayload } from '../../shared/types.ts';
import { buildTimelineMap } from './timeline.ts';

export const RECENT_FILMS_STORAGE_KEY = 'reel:recent-films:v1';
export const MAX_RECENT_FILMS = 6;

export interface RecentFilmEntry {
  cacheKey: string;
  owner: string;
  repo: string;
  fullName: string;
  commitSha: string;
  title: string;
  logline: string;
  sceneCount: number;
  durationSeconds: number;
  language: string;
  audioMode: AudioMode;
  lengthPreset?: FilmLengthPreset;
  watchedAt: string;
  isExample?: boolean;
  exampleFileUrl?: string;
}

function isValidPreset(value: unknown): value is FilmLengthPreset {
  return value === 'brief' || value === 'standard' || value === 'deep';
}

function isSafeRelativeExampleUrl(value: unknown): value is string {
  return typeof value === 'string' && /^\/examples\/[a-zA-Z0-9._-]+\.json$/.test(value);
}

/**
 * Validate and normalize persisted recent film entries from localStorage.
 */
export function sanitizeRecentFilms(raw: unknown): RecentFilmEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: RecentFilmEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const cacheKey = typeof obj.cacheKey === 'string' ? obj.cacheKey.trim() : '';
    const owner = typeof obj.owner === 'string' ? obj.owner.trim() : '';
    const repo = typeof obj.repo === 'string' ? obj.repo.trim() : '';
    const fullName = typeof obj.fullName === 'string' ? obj.fullName.trim() : '';
    const commitSha = typeof obj.commitSha === 'string' ? obj.commitSha.trim() : '';
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    const logline = typeof obj.logline === 'string' ? obj.logline.trim() : '';
    const sceneCount = typeof obj.sceneCount === 'number' && Number.isFinite(obj.sceneCount) ? obj.sceneCount : 0;
    const durationSeconds =
      typeof obj.durationSeconds === 'number' && Number.isFinite(obj.durationSeconds)
        ? Math.max(0, obj.durationSeconds)
        : 0;
    const language = typeof obj.language === 'string' && obj.language.trim() ? obj.language.trim() : 'Code';
    const audioMode: AudioMode = obj.audioMode === 'gemini' ? 'gemini' : 'webspeech';
    const watchedAt =
      typeof obj.watchedAt === 'string' && obj.watchedAt.trim()
        ? obj.watchedAt
        : new Date(0).toISOString();

    if (!cacheKey || !owner || !repo || !fullName || !commitSha || !title || sceneCount <= 0) {
      continue;
    }
    if (seen.has(cacheKey)) continue;
    seen.add(cacheKey);

    const entry: RecentFilmEntry = {
      cacheKey,
      owner,
      repo,
      fullName,
      commitSha,
      title,
      logline,
      sceneCount: Math.round(sceneCount),
      durationSeconds: Math.round(durationSeconds),
      language,
      audioMode,
      watchedAt,
    };

    if (isValidPreset(obj.lengthPreset)) {
      entry.lengthPreset = obj.lengthPreset;
    }
    if (obj.isExample === true && isSafeRelativeExampleUrl(obj.exampleFileUrl)) {
      entry.isExample = true;
      entry.exampleFileUrl = obj.exampleFileUrl;
    }

    valid.push(entry);
    if (valid.length >= MAX_RECENT_FILMS) break;
  }

  return valid;
}

export function buildRecentFilmEntry(
  film: FilmPayload,
  options?: { exampleFileUrl?: string; now?: Date },
): RecentFilmEntry {
  const timeline = buildTimelineMap(film.screenplay.scenes, film.audioClips, film.audioMode);
  const topLanguage = film.stats.languages[0]?.language ?? 'Code';
  const entry: RecentFilmEntry = {
    cacheKey: film.cacheKey,
    owner: film.meta.owner,
    repo: film.meta.repo,
    fullName: film.meta.fullName,
    commitSha: film.meta.commitSha,
    title: film.screenplay.title,
    logline: film.screenplay.logline,
    sceneCount: film.screenplay.scenes.length,
    durationSeconds: Math.round(timeline.totalDuration),
    language: topLanguage,
    audioMode: film.audioMode,
    watchedAt: (options?.now ?? new Date()).toISOString(),
  };

  if (film.lengthPreset) {
    entry.lengthPreset = film.lengthPreset;
  }
  if (options?.exampleFileUrl && isSafeRelativeExampleUrl(options.exampleFileUrl)) {
    entry.isExample = true;
    entry.exampleFileUrl = options.exampleFileUrl;
  }

  return entry;
}

export function upsertRecentFilmList(
  existing: ReadonlyArray<RecentFilmEntry>,
  entry: RecentFilmEntry,
): RecentFilmEntry[] {
  const filtered = existing.filter((item) => item.cacheKey !== entry.cacheKey);
  return [entry, ...filtered].slice(0, MAX_RECENT_FILMS);
}

export function removeRecentFilmFromList(
  existing: ReadonlyArray<RecentFilmEntry>,
  cacheKey: string,
): RecentFilmEntry[] {
  return existing.filter((item) => item.cacheKey !== cacheKey);
}

function saveRecentFilms(entries: RecentFilmEntry[]): void {
  try {
    localStorage.setItem(RECENT_FILMS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota or private-browsing failures
  }
}

export function loadRecentFilms(): RecentFilmEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_FILMS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeRecentFilms(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function recordRecentFilm(
  existing: ReadonlyArray<RecentFilmEntry>,
  film: FilmPayload,
  options?: { exampleFileUrl?: string },
): RecentFilmEntry[] {
  const entry = buildRecentFilmEntry(film, options);
  const next = upsertRecentFilmList(existing, entry);
  saveRecentFilms(next);
  return next;
}

export function removeRecentFilm(
  existing: ReadonlyArray<RecentFilmEntry>,
  cacheKey: string,
): RecentFilmEntry[] {
  const next = removeRecentFilmFromList(existing, cacheKey);
  saveRecentFilms(next);
  return next;
}

export function clearRecentFilms(): RecentFilmEntry[] {
  try {
    localStorage.removeItem(RECENT_FILMS_STORAGE_KEY);
  } catch {
    // Ignore
  }
  return [];
}
