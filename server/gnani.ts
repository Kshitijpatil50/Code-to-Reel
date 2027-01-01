import type { SceneAudioClip } from '../shared/types.ts';
import { ensurePlayableWav } from './audio.ts';
import { SERVER_CONFIG } from './config.ts';

export type TtsProvider = 'gnani' | 'gemini';

/**
 * Official case-sensitive voice roster for Gnani AI Timbre v3.0 (`timbre-v3.0`).
 * Every voice supports all 10+ Indic languages including Indian English (`en-IN`).
 */
export const GNANI_TIMBRE_V3_VOICES = [
  'Avinash',
  'Shivani',
  'Lakshmi',
  'Kalpana',
  'Shubham',
  'Prakash',
  'Devansh',
  'Yashraj',
  'Chetana',
  'Vasudha',
  'Harshad',
  'Riyaa',
  'Tarika',
  'Anitasingh',
  'Lakshmidevi',
  'Priyasharm',
  'Rahulmehta',
  'Vikramdasu',
  'Sohini',
  'Arko',
  'Sunaina',
  'Rajeev',
  'Rajni',
  'Mahendra',
  'Neelam',
  'Rakesh',
  'Shruthi',
  'Manjunath',
  'Rekha',
  'Vinod',
  'Santosh',
  'Sneha',
  'Nitin',
  'Swathi',
] as const;

export type GnaniTimbreV3Voice = (typeof GNANI_TIMBRE_V3_VOICES)[number];

const VALID_TIMBRE_V3_VOICE_SET = new Set<string>(GNANI_TIMBRE_V3_VOICES);
const VALID_LANG_RE = /^[a-z]{2,3}-[A-Z]{2}$/;
const SECRET_TOKEN_RE = /vach_[a-zA-Z0-9_-]{8,}/g;

export interface GnaniRuntimeConfig {
  endpoint: string;
  apiKey: string;
  model: string;
  voice: string;
  language: string;
  sampleRate: number;
}

export class GnaniTtsError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(redactGnaniSecrets(message));
    this.name = 'GnaniTtsError';
    this.status = status;
  }
}

export function redactGnaniSecrets(message: string, apiKey?: string): string {
  let out = message.replace(SECRET_TOKEN_RE, '[redacted]');
  if (apiKey && apiKey.length >= 6) {
    out = out.split(apiKey).join('[redacted]');
  }
  return out;
}

export function resolveGnaniVoice(
  rawVoice: string | undefined,
  model: string = SERVER_CONFIG.gnani.defaultModel,
): string {
  const candidate = rawVoice?.trim();
  if (model === 'timbre-v2.5') {
    if (candidate && /^[A-Za-z][A-Za-z0-9]{1,32}$/.test(candidate)) {
      return candidate;
    }
    return 'Nalini';
  }
  if (candidate && VALID_TIMBRE_V3_VOICE_SET.has(candidate)) {
    return candidate;
  }
  return SERVER_CONFIG.gnani.defaultVoice;
}

export function resolveGnaniLanguage(rawLanguage: string | undefined): string {
  const candidate = rawLanguage?.trim();
  if (candidate && VALID_LANG_RE.test(candidate)) {
    return candidate;
  }
  return SERVER_CONFIG.gnani.defaultLanguage;
}

export function resolveGnaniModel(rawModel: string | undefined): string {
  const candidate = rawModel?.trim();
  if (candidate === 'timbre-v3.0' || candidate === 'timbre-v2.5') {
    return candidate;
  }
  return SERVER_CONFIG.gnani.defaultModel;
}

export function getGnaniApiKey(env: NodeJS.ProcessEnv = process.env): string | null {
  const key = env.GNANI_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

export function resolveTtsProvider(env: NodeJS.ProcessEnv = process.env): TtsProvider | null {
  if (getGnaniApiKey(env)) return 'gnani';
  if (env.GEMINI_API_KEY?.trim()) return 'gemini';
  return null;
}

export function resolveGnaniConfig(
  env: NodeJS.ProcessEnv = process.env,
): GnaniRuntimeConfig | null {
  const apiKey = getGnaniApiKey(env);
  if (!apiKey) return null;

  const model = resolveGnaniModel(env.GNANI_TTS_MODEL);
  return {
    endpoint: SERVER_CONFIG.gnani.endpoint,
    apiKey,
    model,
    voice: resolveGnaniVoice(env.GNANI_TTS_VOICE, model),
    language: resolveGnaniLanguage(env.GNANI_TTS_LANGUAGE),
    sampleRate: SERVER_CONFIG.gnani.sampleRate,
  };
}

export function buildTtsCacheVoiceKey(
  provider: TtsProvider,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (provider === 'gnani') {
    const model = resolveGnaniModel(env.GNANI_TTS_MODEL);
    const voice = resolveGnaniVoice(env.GNANI_TTS_VOICE, model);
    const language = resolveGnaniLanguage(env.GNANI_TTS_LANGUAGE);
    return `gnani:${model}:${voice}:${language}`;
  }
  return SERVER_CONFIG.models.voice;
}

export function getActiveTtsDescriptor(env: NodeJS.ProcessEnv = process.env): {
  provider: TtsProvider;
  model: string;
  voice: string;
  voiceLabel: string;
} {
  const provider = resolveTtsProvider(env);
  if (provider === 'gnani') {
    const model = resolveGnaniModel(env.GNANI_TTS_MODEL);
    const voice = resolveGnaniVoice(env.GNANI_TTS_VOICE, model);
    return {
      provider: 'gnani',
      model,
      voice,
      voiceLabel: `${voice} (Gnani)`,
    };
  }
  return {
    provider: 'gemini',
    model: SERVER_CONFIG.models.tts,
    voice: SERVER_CONFIG.models.voice,
    voiceLabel: `${SERVER_CONFIG.models.voice} (studio)`,
  };
}

export function buildGnaniRequestBody(
  text: string,
  config: Pick<GnaniRuntimeConfig, 'model' | 'voice' | 'language' | 'sampleRate'>,
): {
  text: string;
  voice: string;
  model: string;
  language: string;
  audio_config: {
    sample_rate: number;
    container: 'wav';
    encoding: 'linear_pcm';
  };
} {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new GnaniTtsError('Narration text cannot be empty.', 400);
  }
  if (trimmed.length > SERVER_CONFIG.gnani.maxTextLength) {
    throw new GnaniTtsError(
      `Narration text exceeds Gnani limit of ${SERVER_CONFIG.gnani.maxTextLength} characters.`,
      400,
    );
  }

  return {
    text: trimmed,
    voice: config.voice,
    model: config.model,
    language: config.language,
    audio_config: {
      sample_rate: config.sampleRate,
      container: 'wav',
      encoding: 'linear_pcm',
    },
  };
}

export function isGnaniAuthError(err: unknown): boolean {
  if (err instanceof GnaniTtsError) {
    return err.status === 401 || err.status === 403;
  }
  return false;
}

export function isGnaniQuotaError(err: unknown): boolean {
  if (err instanceof GnaniTtsError) {
    return err.status === 429;
  }
  return false;
}

/**
 * Calls the Gnani AI Vachana REST TTS endpoint and normalizes the audio into a playable WAV clip.
 * Keeps X-API-Key-ID strictly server-side and redacts secret values from all errors.
 */
export async function synthesizeGnaniSpeech(
  params: {
    sceneId: string;
    text: string;
    config: GnaniRuntimeConfig;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<SceneAudioClip> {
  const { sceneId, text, config } = params;
  const body = buildGnaniRequestBody(text, config);

  let response: Response;
  try {
    response = await fetchImpl(config.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key-ID': config.apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SERVER_CONFIG.gnani.requestTimeoutMs),
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Network error calling Gnani TTS.';
    throw new GnaniTtsError(redactGnaniSecrets(rawMsg, config.apiKey), 502);
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    const cleaned = redactGnaniSecrets(errBody.slice(0, 240), config.apiKey);
    throw new GnaniTtsError(
      cleaned
        ? `Gnani TTS error (${response.status}): ${cleaned}`
        : `Gnani TTS request failed with status ${response.status}.`,
      response.status,
    );
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  // Primary documented response: raw binary WAV bytes matching container="wav"
  if (!contentType.includes('application/json')) {
    const arrayBuffer = await response.arrayBuffer();
    const rawBuffer = Buffer.from(arrayBuffer);
    if (rawBuffer.length === 0) {
      throw new GnaniTtsError('Gnani TTS returned an empty audio response.', 502);
    }
    const wav = ensurePlayableWav(
      rawBuffer.toString('base64'),
      contentType || `audio/wav;rate=${config.sampleRate}`,
    );
    return {
      sceneId,
      audioBase64: wav.wavBuffer.toString('base64'),
      mimeType: wav.mimeType,
      durationSeconds: wav.durationSeconds,
    };
  }

  // Defensive fallback if upstream returns JSON with base64 audio payload
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const base64 =
    typeof json?.audio === 'string'
      ? json.audio
      : typeof json?.audio_content === 'string'
        ? json.audio_content
        : typeof json?.data === 'string'
          ? json.data
          : null;

  if (!base64) {
    throw new GnaniTtsError('Gnani TTS JSON response did not include audio data.', 502);
  }

  const wav = ensurePlayableWav(
    base64,
    typeof json?.mime_type === 'string' ? json.mime_type : `audio/wav;rate=${config.sampleRate}`,
  );
  return {
    sceneId,
    audioBase64: wav.wavBuffer.toString('base64'),
    mimeType: wav.mimeType,
    durationSeconds: wav.durationSeconds,
  };
}
