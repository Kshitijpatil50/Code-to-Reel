import type { FilmLengthPreset, FilmPayload } from '../../shared/types.ts';
import { normalizeRepoPath } from './sceneLookup.ts';

export interface ParsedDeepLink {
  exampleId?: string;
  repoFullName?: string;
  chapter?: number; // 1-based chapter index
  timeSeconds?: number;
  cut?: FilmLengthPreset;
}

const EXAMPLE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const REPO_FULL_NAME_RE = /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i;
const COMMIT_SHA_RE = /^[a-f0-9]{7,40}$/i;

function isSafeRepoFullName(value: string): boolean {
  if (!REPO_FULL_NAME_RE.test(value)) return false;
  const parts = value.split('/');
  if (parts.length !== 2) return false;
  return parts.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
}

export function parseDeepLinkParams(search: string): ParsedDeepLink {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const result: ParsedDeepLink = {};

  const rawExample = params.get('example')?.trim();
  if (rawExample && EXAMPLE_ID_RE.test(rawExample)) {
    result.exampleId = rawExample.toLowerCase();
  }

  const rawRepo = params.get('repo')?.trim();
  if (rawRepo && isSafeRepoFullName(rawRepo)) {
    result.repoFullName = rawRepo;
  }

  const rawCh = params.get('ch')?.trim();
  if (rawCh && /^\d+$/.test(rawCh)) {
    const ch = Number.parseInt(rawCh, 10);
    if (Number.isFinite(ch) && ch >= 1 && ch <= 100) {
      result.chapter = ch;
    }
  }

  const rawT = params.get('t')?.trim();
  if (rawT && /^\d+(?:\.\d+)?$/.test(rawT)) {
    const t = Number.parseFloat(rawT);
    if (Number.isFinite(t) && t >= 0 && t <= 3600) {
      result.timeSeconds = Math.round(t);
    }
  }

  const rawCut = params.get('cut')?.trim();
  if (rawCut === 'brief' || rawCut === 'standard' || rawCut === 'deep') {
    result.cut = rawCut;
  }

  return result;
}

export function buildFilmShareUrl(input: {
  origin: string;
  pathname: string;
  film: FilmPayload;
  exampleId?: string;
  chapterIndex: number;
  timeSeconds: number;
}): string {
  const params = new URLSearchParams();
  if (input.exampleId && EXAMPLE_ID_RE.test(input.exampleId)) {
    params.set('example', input.exampleId.toLowerCase());
  } else {
    params.set('repo', `${input.film.meta.owner}/${input.film.meta.repo}`);
    if (input.film.lengthPreset && input.film.lengthPreset !== 'standard') {
      params.set('cut', input.film.lengthPreset);
    }
  }

  const safeChapter = Math.max(1, Math.floor(input.chapterIndex) + 1);
  params.set('ch', String(safeChapter));

  const safeTime = Math.max(0, Math.floor(input.timeSeconds));
  if (safeTime > 0) {
    params.set('t', String(safeTime));
  }

  const base = `${input.origin}${input.pathname}`;
  return `${base}?${params.toString()}`;
}

export function buildGitHubFileLineUrl(input: {
  owner: string;
  repo: string;
  commitSha: string;
  filePath: string;
  startLine?: number;
  endLine?: number;
}): string | null {
  const owner = input.owner.trim();
  const repo = input.repo.trim();
  const sha = input.commitSha.trim();
  if (!owner || !repo || !COMMIT_SHA_RE.test(sha)) return null;

  const normPath = normalizeRepoPath(input.filePath);
  if (!normPath || normPath.split('/').some((seg) => seg === '..' || seg === '.')) return null;

  const encodedPath = normPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');

  let hash = '';
  if (typeof input.startLine === 'number' && Number.isFinite(input.startLine) && input.startLine >= 1) {
    const start = Math.floor(input.startLine);
    if (typeof input.endLine === 'number' && Number.isFinite(input.endLine) && input.endLine >= start) {
      const end = Math.floor(input.endLine);
      hash = end > start ? `#L${start}-L${end}` : `#L${start}`;
    } else {
      hash = `#L${start}`;
    }
  }

  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${encodeURIComponent(sha)}/${encodedPath}${hash}`;
}
