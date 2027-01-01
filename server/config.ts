import os from 'os';
import path from 'path';

const isVercel = Boolean(process.env.VERCEL);

export const SERVER_CONFIG = {
  models: {
    /** Fast free-tier Gemini text model available via @google/genai Interactions API */
    text: 'gemini-3.5-flash-lite',
    /** Low-latency, warm single-speaker Gemini TTS model (requires v1beta) */
    tts: 'gemini-3.8-flash-lite-tts',
    /** Single calm, warm narrator voice for the whole documentary */
    voice: 'Charon',
    /** Style direction passed via speech_metadata */
    voiceStyle:
      'Calm, warm documentary narrator explaining software to a curious friend. Measured pace, clear diction, understated, no hype.',
  },
  gnani: {
    endpoint: 'https://api.vachana.ai/api/v1/tts/inference',
    chatEndpoint: 'https://api.vachana.ai/v1/chat/completions',
    defaultTextModel: 'evon-v3.5',
    defaultModel: 'timbre-v3.0',
    /** Locked Gnani Timbre v3.0 narrator voice */
    defaultVoice: 'Shivani',
    defaultLanguage: 'en-IN',
    sampleRate: 24000,
    maxTextLength: 2048,
    requestTimeoutMs: 15_000,
    chatTimeoutMs: 35_000,
  },
  limits: {
    perIpFilmsPerHour: 6,
    perIpQuestionsPerHour: 24,
    perIpSpeechPerHour: 120,
    globalDailyFilms: 80,
    globalDailyQuestions: 400,
    globalDailySpeech: 1200,
    maxJsonBodySize: '4mb',
    maxFilmCacheBodySize: '25mb',
    ttsConcurrency: 2,
    ttsMaxRetries: 2,
    ttsRetryBaseMs: 500,
  },
  cache: {
    dir: isVercel
      ? path.join(os.tmpdir(), '.reel-cache')
      : path.resolve(process.cwd(), '.reel-cache'),
    examplesDir: path.resolve(process.cwd(), 'public', 'examples'),
    maxCachedFilms: 60,
    maxCachedClips: 300,
  },
} as const;
