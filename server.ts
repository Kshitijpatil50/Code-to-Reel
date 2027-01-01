import 'dotenv/config';

import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  AskDirectorResponse,
  ExampleSummary,
  FilmLengthPreset,
  FilmPayload,
  PublicAppConfig,
  SceneAudioClip,
  ScreenplayValidationReport,
} from './shared/types.ts';
import {
  AskDirectorModelOutputSchema,
  AskRequestSchema,
  FilmCacheRequestSchema,
  ScreenplayRequestSchema,
  SpeechRequestSchema,
} from './shared/schemas.ts';
import { SHARED_LIMITS } from './shared/limits.ts';
import { SERVER_CONFIG } from './server/config.ts';
import {
  extractGeminiErrorMessage,
  getAi,
  getAudioAi,
  isAuthOrKeyError,
  isQuotaError,
} from './server/gemini.ts';
import {
  ASK_DIRECTOR_JSON_SCHEMA,
  ASK_DIRECTOR_SYSTEM_INSTRUCTION,
  SCREENPLAY_JSON_SCHEMA,
  SCREENPLAY_SYSTEM_INSTRUCTION,
  buildAskDirectorPrompt,
  buildRepairPrompt,
  buildScreenplayPrompt,
  getScreenplayPromptBudget,
} from './server/prompts.ts';
import { finalizeScreenplay, validateScreenplay } from './server/validator.ts';
import {
  buildAskCacheKey,
  buildAudioClipHash,
  buildFilmCacheKey,
  getCachedAskResponse,
  getCachedAudioClip,
  getCachedFilm,
  getCachedScreenplay,
  saveCachedAskResponse,
  saveCachedAudioClip,
  saveCachedFilm,
  saveCachedScreenplay,
} from './server/cache.ts';
import { ensurePlayableWav, ttsQueue, withRetry } from './server/audio.ts';
import {
  buildTtsCacheVoiceKey,
  generateGnaniChatJson,
  getActiveTextDescriptor,
  getActiveTtsDescriptor,
  isGnaniAuthError,
  isGnaniChatUpstreamBlocked,
  isGnaniQuotaError,
  isGnaniUpstreamBlockedError,
  resolveGnaniConfig,
  resolveTextProvider,
  resolveTtsProvider,
  synthesizeGnaniSpeech,
} from './server/gnani.ts';
import { rateLimiter } from './server/rateLimit.ts';

function getClientIp(req: express.Request): string {
  // Rely on Express's trusted proxy resolution rather than raw spoofable X-Forwarded-For headers
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function loadExampleSummaries(): ExampleSummary[] {
  const manifestPath = path.join(SERVER_CONFIG.cache.examplesDir, 'index.json');
  if (!fs.existsSync(manifestPath)) return [];
  try {
    const raw = fs.readFileSync(manifestPath, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ExampleSummary[]) : [];
  } catch {
    return [];
  }
}

function parseJsonSafe(rawText: string): unknown {
  const trimmed = rawText.trim();
  // Strip accidental markdown fences if any
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  const jsonParser = express.json({ limit: SERVER_CONFIG.limits.maxJsonBodySize });
  const filmCacheJsonParser = express.json({ limit: SERVER_CONFIG.limits.maxFilmCacheBodySize });

  // Narrow public configuration endpoint (never leaks keys or secrets)
  app.get('/api/config', (_req, res) => {
    const remaining = rateLimiter.getRemainingGlobal();
    const activeText = getActiveTextDescriptor();
    const activeTts = getActiveTtsDescriptor();
    const config: PublicAppConfig = {
      limits: {
        perIpFilmsPerHour: SERVER_CONFIG.limits.perIpFilmsPerHour,
        perIpQuestionsPerHour: SERVER_CONFIG.limits.perIpQuestionsPerHour,
        globalDailyFilms: SERVER_CONFIG.limits.globalDailyFilms,
        globalDailyQuestions: SERVER_CONFIG.limits.globalDailyQuestions,
        remainingGlobalFilms: remaining.remainingGlobalFilms,
        remainingGlobalQuestions: remaining.remainingGlobalQuestions,
        maxQuestionLength: SHARED_LIMITS.maxQuestionLength,
        packCharBudget: SHARED_LIMITS.defaultPackCharBudget,
      },
      models: {
        text: activeText.model,
        tts: activeTts.model,
        voice: activeTts.voice,
        ttsProvider: activeTts.provider,
        voiceLabel: activeTts.voiceLabel,
      },
      examples: loadExampleSummaries(),
    };
    res.json(config);
  });

  app.get('/api/examples', (_req, res) => {
    res.json({ examples: loadExampleSummaries() });
  });

  // Retrieve cached film by repo + commit SHA (+ optional length preset)
  app.get('/api/film-cache/:owner/:repo/:sha', (req, res) => {
    const rawPreset = typeof req.query.preset === 'string' ? req.query.preset : undefined;
    const preset: FilmLengthPreset =
      rawPreset === 'brief' || rawPreset === 'deep' ? rawPreset : 'standard';
    const key = buildFilmCacheKey(req.params.owner, req.params.repo, req.params.sha, preset);
    const cached = getCachedFilm(key);
    if (!cached) {
      res.status(404).json({ found: false });
      return;
    }
    res.json({ found: true, film: cached });
  });

  // Persist a completed film in server cache keyed by repo + commit SHA (+ optional length preset)
  app.post('/api/film-cache', filmCacheJsonParser, (req, res) => {
    const parsed = FilmCacheRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid film cache payload.',
        details: parsed.error.issues.slice(0, 4).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      return;
    }
    const cacheKey = buildFilmCacheKey(
      parsed.data.meta.owner,
      parsed.data.meta.repo,
      parsed.data.meta.commitSha,
      parsed.data.lengthPreset,
    );
    // Do not overwrite an already-cached film for the same repo + commit SHA
    if (getCachedFilm(cacheKey)) {
      res.json({ saved: false, alreadyCached: true, cacheKey });
      return;
    }

    // Rehydrate audio clips from server TTS cache when the client omits base64 payloads
    let audioMode = parsed.data.audioMode;
    let voiceLabel = parsed.data.voiceLabel;
    const hydratedClips: Record<string, SceneAudioClip> = {};
    if (audioMode === 'gemini') {
      for (const scene of parsed.data.screenplay.scenes) {
        const incoming = parsed.data.audioClips[scene.id];
        if (incoming?.audioBase64 || incoming?.audioUrl) {
          hydratedClips[scene.id] = incoming;
          continue;
        }
        const activeProvider = resolveTtsProvider();
        const primaryVoiceKey = activeProvider
          ? buildTtsCacheVoiceKey(activeProvider)
          : SERVER_CONFIG.models.voice;
        const cachedClip =
          getCachedAudioClip(buildAudioClipHash(scene.narration, primaryVoiceKey)) ??
          (primaryVoiceKey !== SERVER_CONFIG.models.voice
            ? getCachedAudioClip(buildAudioClipHash(scene.narration, SERVER_CONFIG.models.voice))
            : null);
        if (cachedClip) {
          hydratedClips[scene.id] = { ...cachedClip, sceneId: scene.id };
        }
      }
      if (Object.keys(hydratedClips).length < parsed.data.screenplay.scenes.length) {
        audioMode = 'webspeech';
        voiceLabel = 'Browser Web Speech';
      }
    }

    const sanitized: FilmPayload = {
      ...parsed.data,
      audioMode,
      voiceLabel,
      audioClips: audioMode === 'gemini' ? hydratedClips : {},
      cacheKey,
      packedContext: parsed.data.packedContext
        ? parsed.data.packedContext.slice(0, SHARED_LIMITS.maxPackCharBudget)
        : undefined,
    };
    saveCachedFilm(sanitized);
    res.json({ saved: true, cacheKey });
  });

  // 1. Narrow endpoint: Screenplay generation + validation + single-pass repair
  app.post('/api/screenplay', jsonParser, async (req, res) => {
    const parsed = ScreenplayRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        errorKind: 'server',
        error: 'Invalid screenplay request payload.',
        details: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      return;
    }

    const input = parsed.data;
    const lengthPreset: FilmLengthPreset = input.lengthPreset ?? 'standard';
    const cacheKey = buildFilmCacheKey(
      input.meta.owner,
      input.meta.repo,
      input.meta.commitSha,
      lengthPreset,
    );

    // Return cached film immediately without counting against quota or rate limit
    const cached = getCachedFilm(cacheKey);
    if (cached) {
      res.json({
        cacheHit: true,
        cacheKey,
        film: cached,
      });
      return;
    }

    // Reuse previously finalized screenplay (e.g. if TTS or client tab was interrupted earlier)
    const cachedScreenplay = getCachedScreenplay(cacheKey);
    if (cachedScreenplay) {
      res.json({
        cacheHit: false,
        cacheKey,
        screenplay: cachedScreenplay.screenplay,
        validation: cachedScreenplay.validation,
      });
      return;
    }

    const textProvider = resolveTextProvider();
    if (!textProvider) {
      res.status(503).json({
        errorKind: 'server',
        error: 'No LLM API key (GNANI_API_KEY or GEMINI_API_KEY) is configured on the server.',
      });
      return;
    }

    const limit = rateLimiter.consumeFilm(getClientIp(req));
    if (!limit.allowed) {
      res.status(429).json({
        errorKind: 'quota_exhausted',
        error: limit.message ?? 'Rate limit reached.',
        retryAfterSeconds: limit.retryAfterSeconds,
      });
      return;
    }

    const packedFileRanges = input.packedFiles.map((f) => ({
      path: f.path,
      packedLines: f.packedLines,
      totalLines: f.totalLines,
    }));

    const validationCtx = {
      treePaths: input.treePaths,
      packedFiles: input.packedFiles,
      commits: input.commits,
      edges: input.edges,
    };

    const requestStartMs = Date.now();

    try {
      const prompt = buildScreenplayPrompt({
        meta: input.meta,
        treePaths: input.treePaths,
        commits: input.commits,
        edges: input.edges,
        stats: input.stats,
        packedFileRanges,
        packedContext: input.packedContext,
        lengthPreset,
      });

      const runGeminiScreenplay = async (
        inputPrompt: string,
        thinkingLevel: 'minimal' | 'low' | 'medium',
      ): Promise<string> => {
        const interaction = await getAi().interactions.create({
          model: SERVER_CONFIG.models.text,
          system_instruction: SCREENPLAY_SYSTEM_INSTRUCTION,
          input: inputPrompt,
          store: false,
          generation_config: {
            thinking_level: thinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: SCREENPLAY_JSON_SCHEMA,
          },
        });
        return interaction.output_text?.trim() ?? '';
      };

      const promptBudget = getScreenplayPromptBudget(lengthPreset);
      const hasGeminiFallback = Boolean(process.env.GEMINI_API_KEY?.trim());
      const useGeminiDirect = textProvider === 'gnani' && hasGeminiFallback && isGnaniChatUpstreamBlocked();

      const rawText = await withRetry(
        async () => {
          if (textProvider === 'gnani' && !useGeminiDirect) {
            try {
              return await generateGnaniChatJson({
                systemInstruction: SCREENPLAY_SYSTEM_INSTRUCTION,
                prompt,
                schemaName: 'screenplay',
                schema: SCREENPLAY_JSON_SCHEMA as Record<string, unknown>,
                maxTokens: promptBudget.maxTokens,
                temperature: 0.35,
                reasoningEffort: 'none',
              });
            } catch (gnaniErr) {
              if (isGnaniUpstreamBlockedError(gnaniErr) && hasGeminiFallback) {
                console.warn('Gnani LLM endpoint blocked by upstream firewall (403); falling back to Gemini.');
                return runGeminiScreenplay(prompt, promptBudget.thinkingLevel);
              }
              throw gnaniErr;
            }
          }
          return runGeminiScreenplay(prompt, promptBudget.thinkingLevel);
        },
        1,
        600,
      );

      if (!rawText) {
        res.status(502).json({
          errorKind: 'server',
          error: 'The screenplay generator returned an empty response.',
        });
        return;
      }

      let rawObj: unknown;
      try {
        rawObj = parseJsonSafe(rawText);
      } catch {
        res.status(502).json({
          errorKind: 'server',
          error: 'The screenplay generator returned invalid JSON.',
        });
        return;
      }

      let { screenplay, issues: initialIssues } = validateScreenplay(rawObj, validationCtx);
      let repaired = false;
      let remainingIssues = initialIssues;

      // Skip LLM repair when the ONLY issue is gotchas ordering and a valid gotchas scene already exists
      // (finalizeScreenplay moves gotchas to the end deterministically with zero quality loss).
      const onlyGotchasOrderingIssue =
        Boolean(screenplay) &&
        initialIssues.length > 0 &&
        screenplay!.scenes.some((s) => s.visual.type === 'gotchas') &&
        initialIssues.every(
          (i) => i.sceneId === 'root' && i.field === 'visual.type' && i.message.includes('final scene'),
        );

      // Skip LLM repair when the screenplay is already usable and elapsed time is tight for serverless limits
      const skipRepairForTimeBudget = Boolean(screenplay) && Date.now() - requestStartMs > 25_000;

      // Single repair pass when Zod or code validation reports issues
      if ((!screenplay || initialIssues.length > 0) && !onlyGotchasOrderingIssue && !skipRepairForTimeBudget) {
        repaired = true;
        const repairPrompt = buildRepairPrompt(JSON.stringify(rawObj), initialIssues, {
          treePaths: input.treePaths,
          commits: input.commits,
          edges: input.edges,
          packedFileRanges,
        });

        try {
          const repairText =
            textProvider === 'gnani' && !(hasGeminiFallback && isGnaniChatUpstreamBlocked())
              ? await generateGnaniChatJson({
                  systemInstruction: SCREENPLAY_SYSTEM_INSTRUCTION,
                  prompt: repairPrompt,
                  schemaName: 'screenplay',
                  schema: SCREENPLAY_JSON_SCHEMA as Record<string, unknown>,
                  maxTokens: promptBudget.maxTokens,
                  temperature: 0.2,
                  reasoningEffort: 'none',
                }).catch((gnaniErr) => {
                  if (isGnaniUpstreamBlockedError(gnaniErr) && hasGeminiFallback) {
                    return runGeminiScreenplay(repairPrompt, 'minimal');
                  }
                  throw gnaniErr;
                })
              : await runGeminiScreenplay(repairPrompt, 'minimal');

          if (repairText) {
            const repairedObj = parseJsonSafe(repairText);
            const repairCheck = validateScreenplay(repairedObj, validationCtx);
            if (repairCheck.screenplay) {
              screenplay = repairCheck.screenplay;
              remainingIssues = repairCheck.issues;
            }
          }
        } catch (repairErr) {
          console.warn(
            'Screenplay repair pass failed:',
            textProvider === 'gnani'
              ? repairErr instanceof Error
                ? repairErr.message
                : 'Gnani repair failed'
              : extractGeminiErrorMessage(repairErr),
          );
        }
      }

      if (!screenplay) {
        res.status(502).json({
          errorKind: 'server',
          error: 'Could not produce a valid screenplay structure after repair.',
          details: remainingIssues.slice(0, 5).map((i) => `${i.sceneId}: ${i.message}`).join('; '),
        });
        return;
      }

      const finalized = finalizeScreenplay(screenplay, remainingIssues, validationCtx);
      const report: ScreenplayValidationReport = {
        repaired,
        initialIssues,
        remainingIssues,
        droppedSceneIds: finalized.droppedSceneIds,
        downgradedSceneIds: finalized.downgradedSceneIds,
      };

      saveCachedScreenplay(cacheKey, finalized.screenplay, report);

      res.json({
        cacheHit: false,
        cacheKey,
        screenplay: finalized.screenplay,
        validation: report,
      });
    } catch (err) {
      if (isGnaniQuotaError(err) || isQuotaError(err)) {
        res.status(429).json({
          errorKind: 'quota_exhausted',
          error:
            textProvider === 'gnani'
              ? 'Gnani model quota is exhausted right now.'
              : 'Gemini model quota is exhausted right now.',
          details:
            textProvider === 'gnani'
              ? err instanceof Error
                ? err.message
                : 'Gnani quota reached.'
              : extractGeminiErrorMessage(err),
        });
        return;
      }
      if (isGnaniUpstreamBlockedError(err)) {
        res.status(502).json({
          errorKind: 'server',
          error: 'Gnani LLM endpoint is blocked by its upstream firewall (HTTP 403) from this server.',
        });
        return;
      }
      if (isGnaniAuthError(err) || isAuthOrKeyError(err)) {
        res.status(503).json({
          errorKind: 'server',
          error:
            textProvider === 'gnani'
              ? 'Server Gnani API key was rejected. Check Settings > Secrets.'
              : 'Server Gemini API key was rejected. Check Settings > Secrets.',
          details:
            textProvider === 'gnani'
              ? err instanceof Error
                ? err.message
                : undefined
              : extractGeminiErrorMessage(err),
        });
        return;
      }
      res.status(502).json({
        errorKind: 'server',
        error: 'Failed to generate screenplay.',
        details:
          textProvider === 'gnani'
            ? err instanceof Error
              ? err.message
              : 'Gnani screenplay request failed.'
            : extractGeminiErrorMessage(err),
      });
    }
  });

  // 2. Narrow endpoint: Narration TTS clip synthesis (Gnani Vachana when configured, else Gemini TTS)
  app.post('/api/speech', jsonParser, async (req, res) => {
    const parsed = SpeechRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid speech request payload.' });
      return;
    }

    const { sceneId, text } = parsed.data;
    const provider = resolveTtsProvider();
    if (!provider) {
      res.status(503).json({
        errorKind: 'quota_exhausted',
        error: 'No narration TTS API key is configured on the server.',
      });
      return;
    }

    const activeTts = getActiveTtsDescriptor();
    const clipHash = buildAudioClipHash(text, buildTtsCacheVoiceKey(provider));
    const cachedClip = getCachedAudioClip(clipHash);
    if (cachedClip) {
      res.json({
        clip: { ...cachedClip, sceneId },
        cacheHit: true,
        provider: activeTts.provider,
        voiceLabel: activeTts.voiceLabel,
      });
      return;
    }

    const limit = rateLimiter.consumeSpeech(getClientIp(req));
    if (!limit.allowed) {
      res.status(429).json({
        errorKind: 'quota_exhausted',
        error: limit.message ?? 'Hourly narration synthesis limit reached.',
        retryAfterSeconds: limit.retryAfterSeconds,
      });
      return;
    }

    try {
      const clip = await ttsQueue.run(() =>
        withRetry(async () => {
          if (provider === 'gnani') {
            const gnaniConfig = resolveGnaniConfig();
            if (!gnaniConfig) {
              throw new Error('Gnani API key unavailable.');
            }
            return synthesizeGnaniSpeech({ sceneId, text, config: gnaniConfig });
          }

          const interaction = await getAudioAi().interactions.create({
            model: SERVER_CONFIG.models.tts,
            input: [
              {
                type: 'text',
                text,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: SERVER_CONFIG.models.voiceStyle,
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [
                {
                  language: 'en-US',
                  voice: SERVER_CONFIG.models.voice,
                },
              ],
            },
            store: false,
          });

          const audio = interaction.output_audio;
          if (!audio?.data) {
            throw new Error('TTS returned no audio data.');
          }
          const wav = ensurePlayableWav(audio.data, audio.mime_type);
          const result: SceneAudioClip = {
            sceneId,
            audioBase64: wav.wavBuffer.toString('base64'),
            mimeType: wav.mimeType,
            durationSeconds: wav.durationSeconds,
          };
          return result;
        }),
      );

      saveCachedAudioClip(clipHash, clip);
      res.json({
        clip,
        cacheHit: false,
        provider: activeTts.provider,
        voiceLabel: activeTts.voiceLabel,
      });
    } catch (err) {
      if (isGnaniQuotaError(err) || isQuotaError(err)) {
        res.status(429).json({
          errorKind: 'quota_exhausted',
          error: 'TTS quota exhausted. Switch the film to Web Speech.',
          details:
            provider === 'gnani'
              ? err instanceof Error
                ? err.message
                : 'Gnani TTS quota reached.'
              : extractGeminiErrorMessage(err),
        });
        return;
      }
      if (isGnaniAuthError(err)) {
        res.status(503).json({
          errorKind: 'server',
          error: 'Server Gnani API key was rejected. Check Settings > Secrets.',
          details: err instanceof Error ? err.message : undefined,
        });
        return;
      }
      res.status(502).json({
        errorKind: 'server',
        error: 'TTS synthesis failed.',
        details:
          provider === 'gnani'
            ? err instanceof Error
              ? err.message
              : 'Gnani TTS request failed.'
            : extractGeminiErrorMessage(err),
      });
    }
  });

  // 3. Narrow endpoint: Ask the Director (answers strictly from packed repo context)
  app.post('/api/ask', jsonParser, async (req, res) => {
    const parsed = AskRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please enter a short question about this repository (2 to 400 characters).',
      });
      return;
    }

    const textProvider = resolveTextProvider();
    if (!textProvider) {
      res.status(503).json({
        errorKind: 'server',
        error: 'No LLM API key (GNANI_API_KEY or GEMINI_API_KEY) is configured on the server.',
      });
      return;
    }

    const { question, meta, treePaths, packedContext } = parsed.data;
    const askCacheKey = buildAskCacheKey(meta.fullName, meta.commitSha, question, packedContext);
    const cachedAnswer = getCachedAskResponse(askCacheKey);
    if (cachedAnswer) {
      res.json(cachedAnswer);
      return;
    }

    const limit = rateLimiter.consumeQuestion(getClientIp(req));
    if (!limit.allowed) {
      res.status(429).json({
        errorKind: 'quota_exhausted',
        error: limit.message ?? 'Question rate limit reached.',
        retryAfterSeconds: limit.retryAfterSeconds,
      });
      return;
    }

    const treeSet = new Set(treePaths.map((p) => p.trim().replace(/^\.?\//, '')));

    try {
      const prompt = buildAskDirectorPrompt({
        fullName: meta.fullName,
        question,
        treePaths,
        packedContext,
      });

      const runGeminiAsk = async (): Promise<string> => {
        const interaction = await getAi().interactions.create({
          model: SERVER_CONFIG.models.text,
          system_instruction: ASK_DIRECTOR_SYSTEM_INSTRUCTION,
          input: prompt,
          store: false,
          generation_config: {
            thinking_level: 'minimal',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: ASK_DIRECTOR_JSON_SCHEMA,
          },
        });
        return interaction.output_text?.trim() ?? '';
      };

      const hasGeminiAskFallback = Boolean(process.env.GEMINI_API_KEY?.trim());
      const rawText =
        textProvider === 'gnani' && !(hasGeminiAskFallback && isGnaniChatUpstreamBlocked())
          ? await generateGnaniChatJson({
              systemInstruction: ASK_DIRECTOR_SYSTEM_INSTRUCTION,
              prompt,
              schemaName: 'ask_director',
              schema: ASK_DIRECTOR_JSON_SCHEMA as Record<string, unknown>,
              maxTokens: 1024,
              temperature: 0.2,
              reasoningEffort: 'none',
            }).catch((gnaniErr) => {
              if (isGnaniUpstreamBlockedError(gnaniErr) && hasGeminiAskFallback) {
                console.warn('Gnani LLM endpoint blocked by upstream firewall (403); falling back to Gemini.');
                return runGeminiAsk();
              }
              throw gnaniErr;
            })
          : await runGeminiAsk();

      if (!rawText) {
        res.status(502).json({ error: 'The director did not return an answer.' });
        return;
      }

      const rawObj = parseJsonSafe(rawText);
      const checked = AskDirectorModelOutputSchema.safeParse(rawObj);
      if (!checked.success) {
        res.status(502).json({ error: 'The director returned an unexpected answer format.' });
        return;
      }

      // Verify every cited path exists in the real tree
      const verified: string[] = [];
      const dropped: string[] = [];
      for (const p of checked.data.citedPaths) {
        const norm = p.trim().replace(/^\.?\//, '');
        if (treeSet.has(norm)) {
          if (!verified.includes(norm)) verified.push(norm);
        } else {
          dropped.push(p);
        }
      }

      const response: AskDirectorResponse = {
        answer: checked.data.answer,
        citedPaths: verified,
        answeredByCode: checked.data.answeredByCode,
        droppedCitations: dropped.length > 0 ? dropped : undefined,
      };
      saveCachedAskResponse(askCacheKey, response);
      res.json(response);
    } catch (err) {
      if (isGnaniQuotaError(err) || isQuotaError(err)) {
        res.status(429).json({
          errorKind: 'quota_exhausted',
          error:
            textProvider === 'gnani'
              ? 'Gnani model quota is exhausted right now.'
              : 'Gemini model quota is exhausted right now.',
          details:
            textProvider === 'gnani'
              ? err instanceof Error
                ? err.message
                : 'Gnani quota reached.'
              : extractGeminiErrorMessage(err),
        });
        return;
      }
      if (isGnaniUpstreamBlockedError(err)) {
        res.status(502).json({
          errorKind: 'server',
          error: 'Gnani LLM endpoint is blocked by its upstream firewall (HTTP 403) from this server.',
        });
        return;
      }
      if (isGnaniAuthError(err) || isAuthOrKeyError(err)) {
        res.status(503).json({
          errorKind: 'server',
          error:
            textProvider === 'gnani'
              ? 'Server Gnani API key was rejected. Check Settings > Secrets.'
              : 'Server Gemini API key was rejected. Check Settings > Secrets.',
          details:
            textProvider === 'gnani'
              ? err instanceof Error
                ? err.message
                : undefined
              : extractGeminiErrorMessage(err),
        });
        return;
      }
      res.status(502).json({
        errorKind: 'server',
        error: 'Failed to answer your question.',
        details:
          textProvider === 'gnani'
            ? err instanceof Error
              ? err.message
              : 'Gnani request failed.'
            : extractGeminiErrorMessage(err),
      });
    }
  });

  // Convert body-parser errors (e.g. PayloadTooLargeError) into clean JSON responses
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    const parserErr = err as { type?: string; status?: number; statusCode?: number };
    const status = parserErr?.status ?? parserErr?.statusCode;
    if (parserErr?.type === 'entity.too.large' || status === 413) {
      res.status(413).json({
        errorKind: 'server',
        error: 'Request payload is too large for this endpoint.',
      });
      return;
    }
    if (err instanceof SyntaxError && status === 400) {
      res.status(400).json({
        errorKind: 'server',
        error: 'Malformed JSON request body.',
      });
      return;
    }
    next(err);
  });

  return app;
}

async function startServer() {
  const app = createApiApp();

  // Dev uses Vite middleware; production serves dist/
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number.parseInt(process.env.PORT || '3000', 10);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Reel server running on http://localhost:${port}`);
  });
}

const isDirectEntry =
  !process.env.VERCEL &&
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  startServer().catch((err) => {
    console.error('Fatal server error:', err);
    process.exit(1);
  });
}
