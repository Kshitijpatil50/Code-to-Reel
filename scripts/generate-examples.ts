import 'dotenv/config';

import fs from 'fs';
import path from 'path';
import type { ExampleSummary, FilmPayload, SceneAudioClip } from '../shared/types.ts';
import { SHARED_LIMITS } from '../shared/limits.ts';
import { ingestGitHubRepo } from '../src/lib/ingest.ts';
import { SERVER_CONFIG } from '../server/config.ts';
import { extractGeminiErrorMessage, getAi, getAudioAi } from '../server/gemini.ts';
import {
  SCREENPLAY_JSON_SCHEMA,
  SCREENPLAY_SYSTEM_INSTRUCTION,
  buildRepairPrompt,
  buildScreenplayPrompt,
} from '../server/prompts.ts';
import { finalizeScreenplay, validateScreenplay } from '../server/validator.ts';
import { ensurePlayableWav, ttsQueue, withRetry } from '../server/audio.ts';
import { buildFilmCacheKey } from '../server/cache.ts';

const EXAMPLE_REPOS = [
  { id: 'mitt', url: 'https://github.com/developit/mitt' },
  { id: 'clsx', url: 'https://github.com/lukeed/clsx' },
  { id: 'p-limit', url: 'https://github.com/sindresorhus/p-limit' },
];

function parseJsonSafe(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

async function generateOne(id: string, url: string): Promise<ExampleSummary> {
  console.log(`\n=== Generating example: ${id} (${url}) ===`);
  const ingest = await ingestGitHubRepo(url, {
    charBudget: SHARED_LIMITS.defaultPackCharBudget,
  });
  console.log(
    `Ingested ${ingest.meta.fullName}@${ingest.meta.commitSha.slice(0, 7)} — ${ingest.packedFiles.length} packed, ${ingest.edges.length} edges, ${ingest.commits.length} commits`,
  );

  const packedFileRanges = ingest.packedFiles.map((f) => ({
    path: f.path,
    packedLines: f.packedLines,
    totalLines: f.totalLines,
  }));
  const validationCtx = {
    treePaths: ingest.treePaths,
    packedFiles: ingest.packedFiles,
    commits: ingest.commits,
    edges: ingest.edges,
  };

  const prompt = buildScreenplayPrompt({
    meta: ingest.meta,
    treePaths: ingest.treePaths,
    commits: ingest.commits,
    edges: ingest.edges,
    stats: ingest.stats,
    packedFileRanges,
    packedContext: ingest.packedContext,
  });

  const interaction = await getAi().interactions.create({
    model: SERVER_CONFIG.models.text,
    system_instruction: SCREENPLAY_SYSTEM_INSTRUCTION,
    input: prompt,
    store: false,
    generation_config: { thinking_level: 'medium' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: SCREENPLAY_JSON_SCHEMA,
    },
  });

  const rawObj = parseJsonSafe(interaction.output_text ?? '');
  let { screenplay, issues: initialIssues } = validateScreenplay(rawObj, validationCtx);
  let repaired = false;
  let remainingIssues = initialIssues;

  if (!screenplay || initialIssues.length > 0) {
    repaired = true;
    console.log(`  Repairing ${initialIssues.length} validation issues...`);
    const repairPrompt = buildRepairPrompt(JSON.stringify(rawObj), initialIssues, {
      treePaths: ingest.treePaths,
      commits: ingest.commits,
      edges: ingest.edges,
      packedFileRanges,
    });
    const repairRes = await getAi().interactions.create({
      model: SERVER_CONFIG.models.text,
      system_instruction: SCREENPLAY_SYSTEM_INSTRUCTION,
      input: repairPrompt,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SCREENPLAY_JSON_SCHEMA,
      },
    });
    const repairedObj = parseJsonSafe(repairRes.output_text ?? '');
    const checked = validateScreenplay(repairedObj, validationCtx);
    if (checked.screenplay) {
      screenplay = checked.screenplay;
      remainingIssues = checked.issues;
    }
  }

  if (!screenplay) {
    throw new Error(`Failed to produce valid screenplay for ${id}`);
  }

  const finalized = finalizeScreenplay(screenplay, remainingIssues, validationCtx);
  console.log(
    `  Screenplay "${finalized.screenplay.title}": ${finalized.screenplay.scenes.length} scenes (dropped ${finalized.droppedSceneIds.length}, downgraded ${finalized.downgradedSceneIds.length})`,
  );

  // Record Gemini TTS audio for every scene (all-or-nothing)
  const audioClips: Record<string, SceneAudioClip> = {};
  let audioMode: 'gemini' | 'webspeech' = 'gemini';

  for (let i = 0; i < finalized.screenplay.scenes.length; i += 1) {
    const scene = finalized.screenplay.scenes[i];
    try {
      const clip = await ttsQueue.run(() =>
        withRetry(async () => {
          const ttsRes = await getAudioAi().interactions.create({
            model: SERVER_CONFIG.models.tts,
            input: [
              {
                type: 'text',
                text: scene.narration,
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
              speech_config: [{ language: 'en-US', voice: SERVER_CONFIG.models.voice }],
            },
            store: false,
          });
          const audio = ttsRes.output_audio;
          if (!audio?.data) throw new Error('Empty audio response');
          const wav = ensurePlayableWav(audio.data, audio.mime_type);
          return {
            sceneId: scene.id,
            audioBase64: wav.wavBuffer.toString('base64'),
            mimeType: wav.mimeType,
            durationSeconds: wav.durationSeconds,
          };
        }),
      );
      const safeId = scene.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const audioDir = path.resolve(process.cwd(), 'public', 'examples', 'audio', id);
      fs.mkdirSync(audioDir, { recursive: true });
      fs.writeFileSync(path.join(audioDir, `${safeId}.wav`), Buffer.from(clip.audioBase64!, 'base64'));
      audioClips[scene.id] = {
        sceneId: scene.id,
        audioUrl: `/examples/audio/${id}/${safeId}.wav`,
        mimeType: clip.mimeType,
        durationSeconds: clip.durationSeconds,
      };
      console.log(`  Audio ${i + 1}/${finalized.screenplay.scenes.length}: ${clip.durationSeconds}s`);
    } catch (err) {
      console.warn(`  TTS unavailable (${extractGeminiErrorMessage(err)}); switching example to Web Speech.`);
      audioMode = 'webspeech';
      break;
    }
  }

  const totalDur =
    audioMode === 'gemini'
      ? Object.values(audioClips).reduce((s, c) => s + c.durationSeconds, 0)
      : finalized.screenplay.scenes.reduce((s, sc) => s + sc.estimatedSeconds, 0);

  const film: FilmPayload = {
    version: 1,
    cacheKey: buildFilmCacheKey(ingest.meta.owner, ingest.meta.repo, ingest.meta.commitSha),
    generatedAt: new Date().toISOString(),
    audioMode,
    voiceLabel: audioMode === 'gemini' ? `${SERVER_CONFIG.models.voice} (studio)` : 'Browser Web Speech',
    meta: ingest.meta,
    stats: ingest.stats,
    edges: ingest.edges,
    commits: ingest.commits,
    manifest: ingest.manifest,
    treePaths: ingest.treePaths,
    screenplay: finalized.screenplay,
    validation: {
      repaired,
      initialIssues,
      remainingIssues,
      droppedSceneIds: finalized.droppedSceneIds,
      downgradedSceneIds: finalized.downgradedSceneIds,
    },
    audioClips: audioMode === 'gemini' ? audioClips : {},
    packedContext: ingest.packedContext,
  };

  const outDir = path.resolve(process.cwd(), 'public', 'examples');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${id}.json`), JSON.stringify(film), 'utf-8');

  return {
    id,
    fullName: ingest.meta.fullName,
    title: finalized.screenplay.title,
    logline: finalized.screenplay.logline,
    sceneCount: finalized.screenplay.scenes.length,
    durationSeconds: Math.round(totalDur),
    language: ingest.stats.languages[0]?.language ?? 'Code',
    fileUrl: `/examples/${id}.json`,
    audioMode,
  };
}

async function main() {
  const onlyId = process.argv[2]?.trim();
  const outDir = path.resolve(process.cwd(), 'public', 'examples');
  fs.mkdirSync(outDir, { recursive: true });
  const indexPath = path.join(outDir, 'index.json');
  let summaries: ExampleSummary[] = [];
  if (fs.existsSync(indexPath)) {
    try {
      summaries = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as ExampleSummary[];
    } catch {
      summaries = [];
    }
  }

  const targets = onlyId ? EXAMPLE_REPOS.filter((r) => r.id === onlyId) : EXAMPLE_REPOS;
  for (const item of targets) {
    try {
      const summary = await generateOne(item.id, item.url);
      summaries = [...summaries.filter((s) => s.id !== summary.id), summary];
      fs.writeFileSync(indexPath, JSON.stringify(summaries, null, 2), 'utf-8');
    } catch (err) {
      console.error(`Failed example ${item.id}:`, extractGeminiErrorMessage(err));
    }
  }
  console.log(`\nSaved ${summaries.length} example films to public/examples/index.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
