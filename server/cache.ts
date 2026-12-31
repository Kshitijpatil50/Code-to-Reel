import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AskDirectorResponse,
  FilmLengthPreset,
  FilmPayload,
  SceneAudioClip,
  Screenplay,
  ScreenplayValidationReport,
} from '../shared/types.ts';
import { SERVER_CONFIG } from './config.ts';

export interface CachedScreenplayEntry {
  screenplay: Screenplay;
  validation: ScreenplayValidationReport;
}

const filmMemory = new Map<string, FilmPayload>();
const audioMemory = new Map<string, SceneAudioClip>();
const screenplayMemory = new Map<string, CachedScreenplayEntry>();
const askMemory = new Map<string, AskDirectorResponse>();

const MAX_CACHED_SCREENPLAYS = 100;
const MAX_CACHED_ASK_RESPONSES = 200;

function lruGet<V>(map: Map<string, V>, key: string): V | undefined {
  const val = map.get(key);
  if (val === undefined) return undefined;
  map.delete(key);
  map.set(key, val);
  return val;
}

function lruSet<V>(map: Map<string, V>, key: string, value: V, maxEntries: number): void {
  if (map.has(key)) map.delete(key);
  while (map.size >= maxEntries) {
    const firstKey = map.keys().next().value;
    if (!firstKey) break;
    map.delete(firstKey);
  }
  map.set(key, value);
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function buildFilmCacheKey(
  owner: string,
  repo: string,
  commitSha: string,
  lengthPreset?: FilmLengthPreset,
): string {
  const safeOwner = owner.toLowerCase().replace(/[^a-z0-9._-]/g, '_').slice(0, 80);
  const safeRepo = repo.toLowerCase().replace(/[^a-z0-9._-]/g, '_').slice(0, 80);
  const safeSha = commitSha.toLowerCase().replace(/[^a-f0-9]/g, '').slice(0, 40) || 'head';
  const presetSuffix = lengthPreset && lengthPreset !== 'standard' ? `__${lengthPreset}` : '';
  return `${safeOwner}__${safeRepo}__${safeSha}${presetSuffix}`;
}

export function buildAudioClipHash(text: string, voice: string): string {
  const normalizedText = text.trim().replace(/\s+/g, ' ');
  return crypto.createHash('sha256').update(`${voice}\n${normalizedText}`).digest('hex').slice(0, 24);
}

export function buildAskCacheKey(
  fullName: string,
  commitSha: string,
  question: string,
  packedContext = '',
): string {
  const normalizedRepo = fullName.trim().toLowerCase();
  const normalizedSha = commitSha.trim().toLowerCase().slice(0, 40);
  const normalizedQuestion = question.trim().toLowerCase().replace(/\s+/g, ' ');
  const contextHash = packedContext
    ? crypto.createHash('sha256').update(packedContext).digest('hex').slice(0, 12)
    : 'none';
  return crypto
    .createHash('sha256')
    .update(`${normalizedRepo}\n${normalizedSha}\n${contextHash}\n${normalizedQuestion}`)
    .digest('hex')
    .slice(0, 32);
}

export function getCachedScreenplay(cacheKey: string): CachedScreenplayEntry | null {
  return lruGet(screenplayMemory, cacheKey) ?? null;
}

export function saveCachedScreenplay(
  cacheKey: string,
  screenplay: Screenplay,
  validation: ScreenplayValidationReport,
): void {
  lruSet(screenplayMemory, cacheKey, { screenplay, validation }, MAX_CACHED_SCREENPLAYS);
}

export function getCachedAskResponse(askCacheKey: string): AskDirectorResponse | null {
  return lruGet(askMemory, askCacheKey) ?? null;
}

export function saveCachedAskResponse(askCacheKey: string, response: AskDirectorResponse): void {
  lruSet(askMemory, askCacheKey, response, MAX_CACHED_ASK_RESPONSES);
}

function safeResolve(baseDir: string, filename: string): string | null {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, filename);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    return null;
  }
  return resolved;
}

export function getCachedFilm(cacheKey: string): FilmPayload | null {
  const mem = filmMemory.get(cacheKey);
  if (mem) return mem;

  const filmsDir = path.join(SERVER_CONFIG.cache.dir, 'films');
  const filePath = safeResolve(filmsDir, `${cacheKey}.json`);
  if (!filePath || !fs.existsSync(filePath)) return null;

  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as FilmPayload;
    filmMemory.set(cacheKey, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedFilm(film: FilmPayload): void {
  const key = buildFilmCacheKey(
    film.meta.owner,
    film.meta.repo,
    film.meta.commitSha,
    film.lengthPreset,
  );
  if (filmMemory.size >= SERVER_CONFIG.cache.maxCachedFilms) {
    const firstKey = filmMemory.keys().next().value;
    if (firstKey) filmMemory.delete(firstKey);
  }
  const normalized: FilmPayload = { ...film, cacheKey: key };
  filmMemory.set(key, normalized);

  try {
    const filmsDir = path.join(SERVER_CONFIG.cache.dir, 'films');
    ensureDir(filmsDir);
    const filePath = safeResolve(filmsDir, `${key}.json`);
    if (filePath) {
      fs.writeFileSync(filePath, JSON.stringify(normalized), 'utf-8');
    }
  } catch {
    // Cache write failures are non-fatal
  }
}

export function getCachedAudioClip(clipHash: string): SceneAudioClip | null {
  const mem = audioMemory.get(clipHash);
  if (mem) return mem;

  const audioDir = path.join(SERVER_CONFIG.cache.dir, 'audio');
  const filePath = safeResolve(audioDir, `${clipHash}.json`);
  if (!filePath || !fs.existsSync(filePath)) return null;

  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as SceneAudioClip;
    audioMemory.set(clipHash, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedAudioClip(clipHash: string, clip: SceneAudioClip): void {
  if (audioMemory.size >= SERVER_CONFIG.cache.maxCachedClips) {
    const firstKey = audioMemory.keys().next().value;
    if (firstKey) audioMemory.delete(firstKey);
  }
  audioMemory.set(clipHash, clip);

  try {
    const audioDir = path.join(SERVER_CONFIG.cache.dir, 'audio');
    ensureDir(audioDir);
    const filePath = safeResolve(audioDir, `${clipHash}.json`);
    if (filePath) {
      fs.writeFileSync(filePath, JSON.stringify(clip), 'utf-8');
    }
  } catch {
    // Cache write failures are non-fatal
  }
}
