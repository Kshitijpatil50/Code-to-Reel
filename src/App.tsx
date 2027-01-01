import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppError,
  ExampleSummary,
  FilmLengthPreset,
  FilmPayload,
  IngestResult,
  PublicAppConfig,
  SceneAudioClip,
} from '../shared/types';
import {
  checkFilmCache,
  fetchPublicConfig,
  persistFilmCache,
  requestScreenplay,
  requestSpeechClip,
} from './lib/api';
import { parseDeepLinkParams, type ParsedDeepLink } from './lib/deepLink';
import { ingestGitHubRepo, ReelError } from './lib/ingest';
import {
  clearRecentFilms,
  loadRecentFilms,
  recordRecentFilm,
  removeRecentFilm,
  type RecentFilmEntry,
} from './lib/recentFilms';
import { ClapperLoader } from './components/ClapperLoader';
import { ErrorSlate } from './components/ErrorSlate';
import { ManifestDrawer } from './components/ManifestDrawer';
import { SlateHome } from './components/SlateHome';

const Player = lazy(() =>
  import('./components/Player').then((m) => ({ default: m.Player })),
);

type AppView = 'home' | 'loading' | 'player' | 'error';

export default function App() {
  const [view, setView] = useState<AppView>('home');
  const [config, setConfig] = useState<PublicAppConfig | null>(null);
  const [examples, setExamples] = useState<ExampleSummary[]>([]);
  // Optional GitHub token kept strictly in React memory (never persisted or sent to our server)
  const [githubToken, setGithubToken] = useState('');
  const [lengthPreset, setLengthPreset] = useState<FilmLengthPreset>('brief');
  const [recentFilms, setRecentFilms] = useState<RecentFilmEntry[]>(() => loadRecentFilms());

  const [activeFilm, setActiveFilm] = useState<FilmPayload | null>(null);
  const [activeExampleId, setActiveExampleId] = useState<string | undefined>(undefined);
  const [playerDeepLink, setPlayerDeepLink] = useState<{
    chapter?: number;
    timeSeconds?: number;
  }>({});
  const [initialRepoUrl, setInitialRepoUrl] = useState('');
  const [inspectResult, setInspectResult] = useState<IngestResult | null>(null);
  const [lastSubmittedUrl, setLastSubmittedUrl] = useState<string>('');
  const [errorState, setErrorState] = useState<AppError | null>(null);

  const [loadingState, setLoadingState] = useState<{
    repoLabel: string;
    phaseLabel: string;
    detail?: string;
    completed?: number;
    total?: number;
    commitSha?: string;
  }>({
    repoLabel: '',
    phaseLabel: 'Preparing slate',
  });

  const abortFlagRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastIngestRef = useRef<IngestResult | null>(null);
  const initialDeepLinkRef = useRef<ParsedDeepLink | null>(null);
  const deepLinkConsumedRef = useRef(false);

  if (initialDeepLinkRef.current === null && typeof window !== 'undefined') {
    initialDeepLinkRef.current = parseDeepLinkParams(window.location.search);
  }

  useEffect(() => {
    const link = initialDeepLinkRef.current;
    if (link?.cut) {
      setLengthPreset(link.cut);
    }
    if (!link?.exampleId && link?.repoFullName) {
      setInitialRepoUrl(`https://github.com/${link.repoFullName}`);
    }

    fetchPublicConfig().then((cfg) => {
      if (!cfg) return;
      setConfig(cfg);
      setExamples(cfg.examples);
    });
  }, []);

  useEffect(() => {
    if (!inspectResult) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInspectResult(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectResult]);

  const handleCancel = useCallback(() => {
    abortFlagRef.current += 1;
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    setView('home');
  }, []);

  const buildFilmFromIngest = useCallback(
    async (ingest: IngestResult, runId: number, presetOverride?: FilmLengthPreset) => {
      const targetPreset = presetOverride ?? lengthPreset;
      lastIngestRef.current = ingest;

      activeAbortRef.current?.abort();
      const runController = new AbortController();
      activeAbortRef.current = runController;

      setLoadingState({
        repoLabel: ingest.meta.fullName,
        phaseLabel: 'Checking film archive',
        commitSha: ingest.meta.commitSha,
      });

      // 1. Check server cache by repo + commit SHA + preset first (works even if daily cap reached)
      const cached = await checkFilmCache(
        ingest.meta.owner,
        ingest.meta.repo,
        ingest.meta.commitSha,
        targetPreset,
        runController.signal,
      );
      if (abortFlagRef.current !== runId) return;
      if (cached) {
        const film = { ...cached, packedContext: ingest.packedContext };
        setRecentFilms((prev) => recordRecentFilm(prev, film));
        setActiveExampleId(undefined);
        setPlayerDeepLink({});
        setActiveFilm(film);
        setView('player');
        return;
      }

      // 2. Stage 2: Write screenplay & validate in code (+ single repair pass on server)
      setLoadingState({
        repoLabel: ingest.meta.fullName,
        phaseLabel: `Writing ${targetPreset} screenplay`,
        detail: `Packed ${ingest.packedFiles.length} key files (${ingest.stats.totalLinesPacked.toLocaleString()} lines)`,
        commitSha: ingest.meta.commitSha,
      });

      const scriptRes = await requestScreenplay(ingest, targetPreset, runController.signal);
      if (abortFlagRef.current !== runId) return;

      if (scriptRes.cacheHit) {
        const film = { ...scriptRes.film, packedContext: ingest.packedContext };
        setRecentFilms((prev) => recordRecentFilm(prev, film));
        setActiveExampleId(undefined);
        setPlayerDeepLink({});
        setActiveFilm(film);
        setView('player');
        return;
      }

      const { screenplay, validation, cacheKey } = scriptRes;

      // 3. Stage 4: Record narration clips with bounded concurrency (2) matching server queue.
      // If any clip fails or times out, abort siblings and switch the WHOLE film to Web Speech (never mix voices).
      const clips: Record<string, SceneAudioClip> = {};
      let audioMode: 'gemini' | 'webspeech' = 'gemini';
      let speechVoiceLabel: string | undefined;
      let completedCount = 0;
      let nextIndex = 0;
      const speechController = new AbortController();
      const onRunAbort = () => speechController.abort();
      runController.signal.addEventListener('abort', onRunAbort, { once: true });

      const workerCount = Math.min(2, screenplay.scenes.length);
      try {
        setLoadingState({
          repoLabel: ingest.meta.fullName,
          phaseLabel: `Recording narration 1 of ${screenplay.scenes.length}`,
          detail: screenplay.scenes[0]?.chapterTitle,
          completed: 0,
          total: screenplay.scenes.length,
          commitSha: ingest.meta.commitSha,
        });

        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (nextIndex < screenplay.scenes.length) {
              if (abortFlagRef.current !== runId || audioMode !== 'gemini' || speechController.signal.aborted) {
                return;
              }
              const idx = nextIndex++;
              const scene = screenplay.scenes[idx];
              try {
                const speech = await requestSpeechClip(
                  cacheKey,
                  scene.id,
                  scene.narration,
                  speechController.signal,
                );
                if (abortFlagRef.current !== runId || audioMode !== 'gemini') return;
                clips[scene.id] = speech.clip;
                if (speech.voiceLabel) speechVoiceLabel = speech.voiceLabel;
                completedCount += 1;
                setLoadingState({
                  repoLabel: ingest.meta.fullName,
                  phaseLabel:
                    completedCount < screenplay.scenes.length
                      ? `Recording narration ${completedCount + 1} of ${screenplay.scenes.length}`
                      : `Finalizing ${screenplay.scenes.length} narration clips`,
                  detail: scene.chapterTitle,
                  completed: completedCount,
                  total: screenplay.scenes.length,
                  commitSha: ingest.meta.commitSha,
                });
              } catch {
                // Switch the entire film to Web Speech API so voices are never mixed
                audioMode = 'webspeech';
                speechController.abort();
                return;
              }
            }
          }),
        );
      } finally {
        runController.signal.removeEventListener('abort', onRunAbort);
        if (activeAbortRef.current === runController) {
          activeAbortRef.current = null;
        }
      }

      if (abortFlagRef.current !== runId) return;

      const film: FilmPayload = {
        version: 1,
        cacheKey,
        generatedAt: new Date().toISOString(),
        audioMode,
        voiceLabel:
          audioMode === 'gemini'
            ? (speechVoiceLabel ??
              config?.models.voiceLabel ??
              `${config?.models.voice ?? 'Charon'} (studio)`)
            : 'Browser Web Speech',
        lengthPreset: targetPreset,
        meta: ingest.meta,
        stats: ingest.stats,
        edges: ingest.edges,
        commits: ingest.commits,
        manifest: ingest.manifest,
        treePaths: ingest.treePaths,
        screenplay,
        validation,
        audioClips: audioMode === 'gemini' ? clips : {},
        packedContext: ingest.packedContext,
      };

      // Persist completed film in server cache by repo + commit SHA
      persistFilmCache(film);
      // Refresh remaining daily counter
      fetchPublicConfig().then((cfg) => {
        if (cfg) setConfig(cfg);
      });

      setRecentFilms((prev) => recordRecentFilm(prev, film));
      setActiveExampleId(undefined);
      setPlayerDeepLink({});
      setActiveFilm(film);
      setView('player');
    },
    [config?.models.voice, config?.models.voiceLabel, lengthPreset],
  );

  const handleSubmitRepo = useCallback(
    async (rawUrl: string, inspectOnly: boolean, presetOverride?: FilmLengthPreset) => {
      const runId = ++abortFlagRef.current;
      setLastSubmittedUrl(rawUrl);
      setErrorState(null);
      setView('loading');
      setLoadingState({
        repoLabel: rawUrl.trim() || 'repository',
        phaseLabel: 'Reading repository',
      });

      try {
        const ingest = await ingestGitHubRepo(rawUrl, {
          token: githubToken,
          onProgress: (p) => {
            if (abortFlagRef.current !== runId) return;
            setLoadingState({
              repoLabel: rawUrl.replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\.git$/i, ''),
              phaseLabel: p.label,
              completed: p.current,
              total: p.total,
            });
          },
        });

        if (abortFlagRef.current !== runId) return;

        if (inspectOnly) {
          setInspectResult(ingest);
          setView('home');
          return;
        }

        await buildFilmFromIngest(ingest, runId, presetOverride);
      } catch (err) {
        if (abortFlagRef.current !== runId) return;
        if (err instanceof ReelError) {
          setErrorState(err.appError);
        } else {
          setErrorState({
            kind: 'network',
            title: 'Something interrupted the take',
            message: err instanceof Error ? err.message : 'An unexpected error occurred.',
            nextStep: 'Check your connection and try again, or watch one of the example reels.',
          });
        }
        setView('error');
      }
    },
    [buildFilmFromIngest, githubToken],
  );

  const handlePlayExample = useCallback(
    async (example: ExampleSummary, deepLink?: { chapter?: number; timeSeconds?: number }) => {
      const runId = ++abortFlagRef.current;
      setErrorState(null);
      setView('loading');
      setLoadingState({
        repoLabel: example.fullName,
        phaseLabel: 'Loading screening copy',
        detail: example.title,
      });

      try {
        const res = await fetch(example.fileUrl);
        if (!res.ok) throw new Error('Example film file could not be loaded.');
        const film = (await res.json()) as FilmPayload;
        if (abortFlagRef.current !== runId) return;
        lastIngestRef.current = null;
        setRecentFilms((prev) => recordRecentFilm(prev, film, { exampleFileUrl: example.fileUrl }));
        setActiveExampleId(example.id);
        setPlayerDeepLink(deepLink ?? {});
        setActiveFilm(film);
        setView('player');
      } catch (err) {
        if (abortFlagRef.current !== runId) return;
        setErrorState({
          kind: 'server',
          title: 'Example reel unavailable',
          message: err instanceof Error ? err.message : 'Could not load this pre-generated film.',
          nextStep: 'Return to the slate and try another example or paste a GitHub URL.',
        });
        setView('error');
      }
    },
    [],
  );

  // Auto-open pre-generated example when ?example=<id> deep link is present
  useEffect(() => {
    if (deepLinkConsumedRef.current || examples.length === 0) return;
    const link = initialDeepLinkRef.current;
    if (!link?.exampleId) return;
    const match = examples.find((ex) => ex.id.toLowerCase() === link.exampleId);
    if (match) {
      deepLinkConsumedRef.current = true;
      handlePlayExample(match, {
        chapter: link.chapter,
        timeSeconds: link.timeSeconds,
      });
    }
  }, [examples, handlePlayExample]);

  const handleOpenRecentFilm = useCallback(async (entry: RecentFilmEntry) => {
    const runId = ++abortFlagRef.current;
    setErrorState(null);
    setView('loading');
    setLoadingState({
      repoLabel: entry.fullName,
      phaseLabel: entry.isExample ? 'Loading screening copy' : 'Opening archived reel',
      detail: entry.title,
      commitSha: entry.commitSha,
    });

    try {
      let film: FilmPayload | null = null;
      let matchedExampleId: string | undefined;
      if (entry.isExample && entry.exampleFileUrl) {
        const res = await fetch(entry.exampleFileUrl);
        if (!res.ok) throw new Error('Example film file could not be loaded.');
        film = (await res.json()) as FilmPayload;
        matchedExampleId = examples.find((ex) => ex.fileUrl === entry.exampleFileUrl)?.id;
      } else {
        film = await checkFilmCache(entry.owner, entry.repo, entry.commitSha, entry.lengthPreset);
      }

      if (abortFlagRef.current !== runId) return;
      if (!film) {
        setErrorState({
          kind: 'server',
          title: 'Archived reel unavailable',
          message: `The cached screening copy for ${entry.fullName} is no longer on the server.`,
          nextStep: `Paste https://github.com/${entry.fullName} on the slate to generate a fresh cut.`,
        });
        setView('error');
        return;
      }

      lastIngestRef.current = null;
      setRecentFilms((prev) =>
        recordRecentFilm(prev, film, entry.exampleFileUrl ? { exampleFileUrl: entry.exampleFileUrl } : undefined),
      );
      setActiveExampleId(matchedExampleId);
      setPlayerDeepLink({});
      setActiveFilm(film);
      setView('player');
    } catch (err) {
      if (abortFlagRef.current !== runId) return;
      setErrorState({
        kind: 'server',
        title: 'Could not reopen reel',
        message: err instanceof Error ? err.message : 'Unexpected error loading recent film.',
        nextStep: 'Return to the slate and try again.',
      });
      setView('error');
    }
  }, [examples]);

  const handleSwitchCutLength = useCallback(
    async (nextPreset: FilmLengthPreset) => {
      if (!activeFilm) return;
      setLengthPreset(nextPreset);
      const cachedIngest = lastIngestRef.current;
      if (
        cachedIngest &&
        cachedIngest.meta.fullName.toLowerCase() === activeFilm.meta.fullName.toLowerCase()
      ) {
        const runId = ++abortFlagRef.current;
        setErrorState(null);
        setView('loading');
        try {
          await buildFilmFromIngest(cachedIngest, runId, nextPreset);
        } catch (err) {
          if (abortFlagRef.current !== runId) return;
          setErrorState(
            err instanceof ReelError
              ? err.appError
              : {
                  kind: 'server',
                  title: 'Could not switch cut length',
                  message: err instanceof Error ? err.message : 'Unexpected error generating new cut.',
                  nextStep: 'Return to the slate and try again.',
                },
          );
          setView('error');
        }
        return;
      }

      // Check server cache first using the commit SHA we already have (0 GitHub API calls)
      const cacheCheckRunId = ++abortFlagRef.current;
      const cachedCut = await checkFilmCache(
        activeFilm.meta.owner,
        activeFilm.meta.repo,
        activeFilm.meta.commitSha,
        nextPreset,
      );
      if (abortFlagRef.current !== cacheCheckRunId) return;
      if (cachedCut) {
        const film = {
          ...cachedCut,
          packedContext: cachedCut.packedContext ?? activeFilm.packedContext,
        };
        setRecentFilms((prev) => recordRecentFilm(prev, film));
        setActiveExampleId(undefined);
        setPlayerDeepLink({});
        setActiveFilm(film);
        setView('player');
        return;
      }

      const targetUrl = activeFilm.meta.requestedBranch
        ? `${activeFilm.meta.htmlUrl}/tree/${encodeURIComponent(activeFilm.meta.requestedBranch)}`
        : activeFilm.meta.htmlUrl;
      await handleSubmitRepo(targetUrl, false, nextPreset);
    },
    [activeFilm, buildFilmFromIngest, handleSubmitRepo],
  );

  return (
    <div className="relative min-h-screen w-full paper-charcoal text-[#f3ecdc] overflow-x-hidden">
      {/* Subtle tactile newsprint grain */}
      <div className="pointer-events-none fixed inset-0 z-40 film-grain" aria-hidden="true" />

      {view === 'home' && (
        <SlateHome
          examples={examples}
          recentFilms={recentFilms}
          config={config}
          token={githubToken}
          lengthPreset={lengthPreset}
          initialRepoUrl={initialRepoUrl}
          onLengthPresetChange={setLengthPreset}
          onTokenChange={setGithubToken}
          onSubmitRepo={(url, inspectOnly) => handleSubmitRepo(url, inspectOnly)}
          onPlayExample={(ex) => handlePlayExample(ex)}
          onOpenRecentFilm={handleOpenRecentFilm}
          onRemoveRecentFilm={(cacheKey) => setRecentFilms((prev) => removeRecentFilm(prev, cacheKey))}
          onClearRecentFilms={() => setRecentFilms(clearRecentFilms())}
        />
      )}

      {view === 'loading' && (
        <ClapperLoader
          repoLabel={loadingState.repoLabel}
          phaseLabel={loadingState.phaseLabel}
          detail={loadingState.detail}
          completed={loadingState.completed}
          total={loadingState.total}
          commitSha={loadingState.commitSha}
          onCancel={handleCancel}
        />
      )}

      {view === 'player' && activeFilm && (
        <Suspense
          fallback={
            <div className="flex min-h-screen w-full items-center justify-center paper-charcoal text-[#f3ecdc]">
              <p className="font-mono text-xs uppercase tracking-[0.2em] opacity-70">
                Loading screening room...
              </p>
            </div>
          }
        >
          <Player
            film={activeFilm}
            exampleId={activeExampleId}
            initialChapter={playerDeepLink.chapter}
            initialTimeSeconds={playerDeepLink.timeSeconds}
            onSwitchCutLength={handleSwitchCutLength}
            onExit={() => {
              setView('home');
              setActiveFilm(null);
              setActiveExampleId(undefined);
              setPlayerDeepLink({});
            }}
          />
        </Suspense>
      )}

      {view === 'error' && errorState && (
        <ErrorSlate
          error={errorState}
          examples={examples}
          onBackHome={() => setView('home')}
          onRetry={lastSubmittedUrl ? () => handleSubmitRepo(lastSubmittedUrl, false) : undefined}
          onPlayExample={(ex) => handlePlayExample(ex)}
        />
      )}

      {inspectResult && (
        <ManifestDrawer
          meta={inspectResult.meta}
          stats={inspectResult.stats}
          manifest={inspectResult.manifest}
          edges={inspectResult.edges}
          warnings={inspectResult.warnings}
          onClose={() => setInspectResult(null)}
          onGenerateFilm={() => {
            const ingest = inspectResult;
            setInspectResult(null);
            const runId = ++abortFlagRef.current;
            setLastSubmittedUrl(ingest.meta.htmlUrl);
            setErrorState(null);
            setLoadingState({
              repoLabel: ingest.meta.fullName,
              phaseLabel: 'Checking film archive',
              commitSha: ingest.meta.commitSha,
            });
            setView('loading');
            buildFilmFromIngest(ingest, runId).catch((err) => {
              if (abortFlagRef.current !== runId) return;
              setErrorState(
                err instanceof ReelError
                  ? err.appError
                  : {
                      kind: 'server',
                      title: 'Could not complete the film',
                      message: err instanceof Error ? err.message : 'Unexpected error.',
                      nextStep: 'Try again in a moment.',
                    },
              );
              setView('error');
            });
          }}
        />
      )}
    </div>
  );
}
