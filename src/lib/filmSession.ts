import type { AskDirectorResponse } from '../../shared/types.ts';

export const FILM_SESSIONS_STORAGE_KEY = 'reel:film-sessions:v1';
export const MAX_SAVED_SESSIONS = 20;
export const MAX_ASK_HISTORY_PER_FILM = 25;
export const MAX_FLAGGED_GOTCHAS_PER_FILM = 20;

export interface SavedAskEntry {
  q: string;
  a: AskDirectorResponse;
  askedAt: string;
}

export interface FilmSessionData {
  askHistory: SavedAskEntry[];
  resumeTimeSeconds: number;
  resumeChapterIndex: number;
  flaggedGotchas: string[];
  updatedAt: string;
}

export type FilmSessionsMap = Record<string, FilmSessionData>;

export function emptyFilmSession(): FilmSessionData {
  return {
    askHistory: [],
    resumeTimeSeconds: 0,
    resumeChapterIndex: 0,
    flaggedGotchas: [],
    updatedAt: new Date(0).toISOString(),
  };
}

function sanitizeAskEntry(raw: unknown): SavedAskEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.q !== 'string' || !rec.q.trim()) return null;
  if (!rec.a || typeof rec.a !== 'object') return null;
  const aRec = rec.a as Record<string, unknown>;
  if (typeof aRec.answer !== 'string' || !aRec.answer.trim()) return null;

  const citedPaths = Array.isArray(aRec.citedPaths)
    ? aRec.citedPaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 20)
    : [];

  return {
    q: rec.q.slice(0, 500),
    a: {
      answer: aRec.answer.slice(0, 4000),
      citedPaths,
      answeredByCode: typeof aRec.answeredByCode === 'boolean' ? aRec.answeredByCode : true,
    },
    askedAt: typeof rec.askedAt === 'string' ? rec.askedAt : new Date(0).toISOString(),
  };
}

export function sanitizeFilmSessions(raw: unknown): FilmSessionsMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, FilmSessionData]> = [];

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || typeof key !== 'string' || key.length > 200) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const rec = value as Record<string, unknown>;

    const askHistory = Array.isArray(rec.askHistory)
      ? rec.askHistory
          .map(sanitizeAskEntry)
          .filter((e): e is SavedAskEntry => e !== null)
          .slice(0, MAX_ASK_HISTORY_PER_FILM)
      : [];

    const resumeTimeSeconds =
      typeof rec.resumeTimeSeconds === 'number' && Number.isFinite(rec.resumeTimeSeconds) && rec.resumeTimeSeconds >= 0
        ? rec.resumeTimeSeconds
        : 0;

    const resumeChapterIndex =
      typeof rec.resumeChapterIndex === 'number' && Number.isFinite(rec.resumeChapterIndex) && rec.resumeChapterIndex >= 0
        ? Math.floor(rec.resumeChapterIndex)
        : 0;

    const flaggedGotchas = Array.isArray(rec.flaggedGotchas)
      ? Array.from(
          new Set(
            rec.flaggedGotchas
              .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
              .map((g) => g.slice(0, 200)),
          ),
        ).slice(0, MAX_FLAGGED_GOTCHAS_PER_FILM)
      : [];

    const updatedAt = typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date(0).toISOString();

    entries.push([
      key,
      {
        askHistory,
        resumeTimeSeconds,
        resumeChapterIndex,
        flaggedGotchas,
        updatedAt,
      },
    ]);
  }

  // Keep only the most recently updated sessions
  entries.sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt));
  return Object.fromEntries(entries.slice(0, MAX_SAVED_SESSIONS));
}

function readAllSessions(): FilmSessionsMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(FILM_SESSIONS_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeFilmSessions(JSON.parse(raw));
  } catch {
    return {};
  }
}

function writeAllSessions(map: FilmSessionsMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FILM_SESSIONS_STORAGE_KEY, JSON.stringify(sanitizeFilmSessions(map)));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function upsertSessionAskEntry(
  session: FilmSessionData,
  entry: SavedAskEntry,
): FilmSessionData {
  return {
    ...session,
    askHistory: [entry, ...session.askHistory].slice(0, MAX_ASK_HISTORY_PER_FILM),
    updatedAt: entry.askedAt,
  };
}

export function toggleSessionGotcha(
  session: FilmSessionData,
  title: string,
  nowIso = new Date().toISOString(),
): FilmSessionData {
  const exists = session.flaggedGotchas.includes(title);
  const next = exists
    ? session.flaggedGotchas.filter((item) => item !== title)
    : [title, ...session.flaggedGotchas].slice(0, MAX_FLAGGED_GOTCHAS_PER_FILM);
  return {
    ...session,
    flaggedGotchas: next,
    updatedAt: nowIso,
  };
}

export function updateSessionResumePoint(
  session: FilmSessionData,
  timeSeconds: number,
  chapterIndex: number,
  nowIso = new Date().toISOString(),
): FilmSessionData {
  return {
    ...session,
    resumeTimeSeconds: Math.max(0, Number(timeSeconds.toFixed(1))),
    resumeChapterIndex: Math.max(0, Math.floor(chapterIndex)),
    updatedAt: nowIso,
  };
}

export function loadFilmSession(cacheKey: string): FilmSessionData {
  const all = readAllSessions();
  return all[cacheKey] ?? emptyFilmSession();
}

export function saveFilmAskEntry(cacheKey: string, entry: SavedAskEntry): FilmSessionData {
  const all = readAllSessions();
  const next = upsertSessionAskEntry(all[cacheKey] ?? emptyFilmSession(), entry);
  all[cacheKey] = next;
  writeAllSessions(all);
  return next;
}

export function clearFilmAskHistory(cacheKey: string): FilmSessionData {
  const all = readAllSessions();
  const current = all[cacheKey] ?? emptyFilmSession();
  const next: FilmSessionData = {
    ...current,
    askHistory: [],
    updatedAt: new Date().toISOString(),
  };
  all[cacheKey] = next;
  writeAllSessions(all);
  return next;
}

export function saveFilmResumePoint(
  cacheKey: string,
  timeSeconds: number,
  chapterIndex: number,
): void {
  if (!cacheKey) return;
  const all = readAllSessions();
  all[cacheKey] = updateSessionResumePoint(
    all[cacheKey] ?? emptyFilmSession(),
    timeSeconds,
    chapterIndex,
  );
  writeAllSessions(all);
}

export function saveFilmToggleGotcha(cacheKey: string, title: string): FilmSessionData {
  const all = readAllSessions();
  const next = toggleSessionGotcha(all[cacheKey] ?? emptyFilmSession(), title);
  all[cacheKey] = next;
  writeAllSessions(all);
  return next;
}
