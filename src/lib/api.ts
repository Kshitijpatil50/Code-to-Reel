import type {
  AskDirectorResponse,
  FilmLengthPreset,
  FilmPayload,
  IngestResult,
  PublicAppConfig,
  SceneAudioClip,
  Screenplay,
  ScreenplayValidationReport,
} from '../../shared/types.ts';
import { ReelError } from './ingest.ts';

export async function fetchPublicConfig(): Promise<PublicAppConfig | null> {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) return null;
    return (await res.json()) as PublicAppConfig;
  } catch {
    return null;
  }
}

export async function checkFilmCache(
  owner: string,
  repo: string,
  sha: string,
  lengthPreset?: FilmLengthPreset,
): Promise<FilmPayload | null> {
  try {
    const query =
      lengthPreset && lengthPreset !== 'standard'
        ? `?preset=${encodeURIComponent(lengthPreset)}`
        : '';
    const res = await fetch(
      `/api/film-cache/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(sha)}${query}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { found: boolean; film?: FilmPayload };
    return data.found && data.film ? data.film : null;
  } catch {
    return null;
  }
}

export function prepareFilmCachePayload(film: FilmPayload): FilmPayload {
  const lightClips: Record<string, SceneAudioClip> = {};
  for (const [sceneId, clip] of Object.entries(film.audioClips)) {
    lightClips[sceneId] = {
      sceneId: clip.sceneId,
      ...(clip.audioUrl ? { audioUrl: clip.audioUrl } : {}),
      mimeType: clip.mimeType,
      durationSeconds: clip.durationSeconds,
    };
  }
  return {
    ...film,
    audioClips: lightClips,
  };
}

export async function persistFilmCache(film: FilmPayload): Promise<void> {
  try {
    await fetch('/api/film-cache', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(prepareFilmCachePayload(film)),
    });
  } catch {
    // Non-fatal
  }
}

export async function requestScreenplay(
  ingest: IngestResult,
  lengthPreset: FilmLengthPreset = 'standard',
): Promise<
  | { cacheHit: true; cacheKey: string; film: FilmPayload }
  | {
      cacheHit: false;
      cacheKey: string;
      screenplay: Screenplay;
      validation: ScreenplayValidationReport;
    }
> {
  const res = await fetch('/api/screenplay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      meta: ingest.meta,
      treePaths: ingest.treePaths,
      commits: ingest.commits,
      edges: ingest.edges,
      stats: ingest.stats,
      packedFiles: ingest.packedFiles.map((f) => ({
        path: f.path,
        totalLines: f.totalLines,
        packedLines: f.packedLines,
        truncated: f.truncated,
        lines: f.lines,
      })),
      packedContext: ingest.packedContext,
      lengthPreset,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    errorKind?: string;
    error?: string;
    details?: string;
    retryAfterSeconds?: number;
    cacheHit?: boolean;
    cacheKey?: string;
    film?: FilmPayload;
    screenplay?: Screenplay;
    validation?: ScreenplayValidationReport;
  };

  if (!res.ok) {
    if (res.status === 429 || data.errorKind === 'quota_exhausted') {
      throw new ReelError({
        kind: 'quota_exhausted',
        title: 'Model quota or rate limit reached',
        message: data.error || 'The screenplay service hit its quota or rate limit.',
        nextStep: data.retryAfterSeconds
          ? `Wait about ${Math.ceil(data.retryAfterSeconds / 60)} minute(s), or watch the pre-generated example reels.`
          : 'Try again later, or watch any of the pre-generated example reels instantly.',
        details: data.details,
      });
    }
    throw new ReelError({
      kind: 'server',
      title: 'Could not write screenplay',
      message: data.error || 'The screenplay server returned an unexpected error.',
      nextStep: 'Try generating again, or inspect the repository manifest to verify what was read.',
      details: data.details,
    });
  }

  if (data.cacheHit && data.film && data.cacheKey) {
    return { cacheHit: true, cacheKey: data.cacheKey, film: data.film };
  }

  if (!data.screenplay || !data.validation || !data.cacheKey) {
    throw new ReelError({
      kind: 'server',
      title: 'Incomplete screenplay response',
      message: 'The server returned a screenplay missing required scene data.',
      nextStep: 'Try again in a moment.',
    });
  }

  return {
    cacheHit: false,
    cacheKey: data.cacheKey,
    screenplay: data.screenplay,
    validation: data.validation,
  };
}

export async function requestSpeechClip(
  cacheKey: string,
  sceneId: string,
  text: string,
): Promise<{
  clip: SceneAudioClip;
  provider?: 'gnani' | 'gemini';
  voiceLabel?: string;
  quotaExhausted?: boolean;
}> {
  const res = await fetch('/api/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cacheKey, sceneId, text }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    clip?: SceneAudioClip;
    provider?: 'gnani' | 'gemini';
    voiceLabel?: string;
    errorKind?: string;
    error?: string;
  };

  if (!res.ok || !data.clip) {
    const err = new Error(data.error || 'Speech generation failed') as Error & {
      quotaExhausted?: boolean;
    };
    err.quotaExhausted = res.status === 429 || data.errorKind === 'quota_exhausted';
    throw err;
  }

  return {
    clip: data.clip,
    provider: data.provider,
    voiceLabel: data.voiceLabel,
  };
}

export async function askDirector(input: {
  question: string;
  meta: FilmPayload['meta'];
  treePaths: string[];
  packedContext: string;
}): Promise<AskDirectorResponse> {
  const res = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<AskDirectorResponse> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not reach the director right now.');
  }
  if (typeof data.answer !== 'string' || !Array.isArray(data.citedPaths)) {
    throw new Error('The director returned an unexpected response. Please try again.');
  }
  return {
    answer: data.answer,
    citedPaths: data.citedPaths.filter((p): p is string => typeof p === 'string'),
    answeredByCode: Boolean(data.answeredByCode),
  };
}
