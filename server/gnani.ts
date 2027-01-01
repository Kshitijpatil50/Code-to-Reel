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
  readonly upstreamBlocked: boolean;
  readonly isTimeout: boolean;

  constructor(message: string, status = 502, upstreamBlocked = false, isTimeout = false) {
    super(redactGnaniSecrets(message));
    this.name = 'GnaniTtsError';
    this.status = status;
    this.upstreamBlocked = upstreamBlocked;
    this.isTimeout = isTimeout;
  }
}

const CHAT_BLOCKED_TTL_MS = 10 * 60 * 1000;
let chatUpstreamBlockedUntilMs = 0;

export function isGnaniChatUpstreamBlocked(nowMs: number = Date.now()): boolean {
  return nowMs < chatUpstreamBlockedUntilMs;
}

export function resetGnaniChatUpstreamBlock(): void {
  chatUpstreamBlockedUntilMs = 0;
}

function isAbortTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { name?: string; message?: string };
  if (record.name === 'TimeoutError' || record.name === 'AbortError') return true;
  const msg = String(record.message ?? '').toLowerCase();
  return msg.includes('timed out') || msg.includes('aborted due to timeout');
}

function isHtmlFirewallResponse(status: number, bodyText: string, contentType: string): boolean {
  if (status !== 403) return false;
  const ct = contentType.toLowerCase();
  const sample = bodyText.trimStart().slice(0, 300).toLowerCase();
  return (
    ct.includes('text/html') ||
    sample.startsWith('<!doctype html') ||
    sample.startsWith('<html') ||
    sample.includes('attention required! | cloudflare') ||
    sample.includes('sorry, you have been blocked')
  );
}

function formatGnaniHttpError(
  label: string,
  response: Response,
  rawBody: string,
  apiKey: string,
): GnaniTtsError {
  const contentType = response.headers.get('content-type') || '';
  if (isHtmlFirewallResponse(response.status, rawBody, contentType)) {
    return new GnaniTtsError(
      `Gnani ${label} endpoint was blocked by the upstream firewall (HTTP 403).`,
      403,
      true,
    );
  }
  const cleaned = redactGnaniSecrets(rawBody.slice(0, 260), apiKey);
  return new GnaniTtsError(
    cleaned
      ? `Gnani ${label} error (${response.status}): ${cleaned}`
      : `Gnani ${label} request failed with status ${response.status}.`,
    response.status,
  );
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

  return {
    endpoint: SERVER_CONFIG.gnani.endpoint,
    apiKey,
    model: SERVER_CONFIG.gnani.defaultModel,
    voice: SERVER_CONFIG.gnani.defaultVoice,
    language: resolveGnaniLanguage(env.GNANI_TTS_LANGUAGE),
    sampleRate: SERVER_CONFIG.gnani.sampleRate,
  };
}

export function buildTtsCacheVoiceKey(
  provider: TtsProvider,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (provider === 'gnani') {
    const language = resolveGnaniLanguage(env.GNANI_TTS_LANGUAGE);
    return `gnani:${SERVER_CONFIG.gnani.defaultModel}:${SERVER_CONFIG.gnani.defaultVoice}:${language}`;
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
    return {
      provider: 'gnani',
      model: SERVER_CONFIG.gnani.defaultModel,
      voice: SERVER_CONFIG.gnani.defaultVoice,
      voiceLabel: `${SERVER_CONFIG.gnani.defaultVoice} (Gnani)`,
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
    return !err.upstreamBlocked && (err.status === 401 || err.status === 403);
  }
  return false;
}

export function isGnaniUpstreamBlockedError(err: unknown): boolean {
  return err instanceof GnaniTtsError && err.upstreamBlocked;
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
    const timedOut = isAbortTimeoutError(err);
    const rawMsg = timedOut
      ? 'Gnani TTS request timed out.'
      : err instanceof Error
        ? err.message
        : 'Network error calling Gnani TTS.';
    throw new GnaniTtsError(redactGnaniSecrets(rawMsg, config.apiKey), timedOut ? 504 : 502, false, timedOut);
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw formatGnaniHttpError('TTS', response, errBody, config.apiKey);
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

export const GnaniApiError = GnaniTtsError;

export function resolveGnaniTextModel(rawModel: string | undefined): string {
  const candidate = rawModel?.trim();
  if (candidate && /^evon-[a-z0-9.-]{1,24}$/i.test(candidate)) {
    return candidate;
  }
  return SERVER_CONFIG.gnani.defaultTextModel;
}

export function resolveTextProvider(env: NodeJS.ProcessEnv = process.env): TtsProvider | null {
  if (getGnaniApiKey(env)) return 'gnani';
  if (env.GEMINI_API_KEY?.trim()) return 'gemini';
  return null;
}

export function getActiveTextDescriptor(env: NodeJS.ProcessEnv = process.env): {
  provider: TtsProvider;
  model: string;
} {
  const provider = resolveTextProvider(env);
  if (provider === 'gnani') {
    return {
      provider: 'gnani',
      model: resolveGnaniTextModel(env.GNANI_TEXT_MODEL),
    };
  }
  return {
    provider: 'gemini',
    model: SERVER_CONFIG.models.text,
  };
}

export interface GnaniChatJsonParams {
  systemInstruction: string;
  prompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
  temperature?: number;
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  apiKey?: string;
  model?: string;
}

function extractChatCompletionText(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0] as { message?: { content?: unknown } } | undefined;
  const content = first?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('')
      .trim();
    return joined.length > 0 ? joined : null;
  }
  return null;
}

/**
 * Calls Gnani AI Evon v3.5 OpenAI-compatible Chat Completions endpoint for structured JSON output.
 * Shares the same server-side GNANI_API_KEY (`X-API-Key-ID`) as Timbre TTS.
 */
export async function generateGnaniChatJson(
  params: GnaniChatJsonParams,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const apiKey = params.apiKey?.trim() || getGnaniApiKey();
  if (!apiKey) {
    throw new GnaniApiError('Gnani API key is not configured on the server.', 503);
  }
  const model = resolveGnaniTextModel(params.model ?? process.env.GNANI_TEXT_MODEL);

  const sendRequest = async (useJsonObjectFallback: boolean): Promise<Response> => {
    const systemContent = useJsonObjectFallback
      ? `${params.systemInstruction}\n\nRespond strictly with a single valid JSON object matching this schema:\n${JSON.stringify(params.schema)}`
      : params.systemInstruction;

    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: systemContent },
        { role: 'user', content: params.prompt },
      ],
      temperature: params.temperature ?? 0.3,
      max_tokens: params.maxTokens ?? 8192,
      reasoning_effort: params.reasoningEffort ?? 'none',
      response_format: useJsonObjectFallback
        ? { type: 'json_object' }
        : {
            type: 'json_schema',
            json_schema: {
              name: params.schemaName,
              schema: params.schema,
            },
          },
    };

    try {
      return await fetchImpl(SERVER_CONFIG.gnani.chatEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key-ID': apiKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SERVER_CONFIG.gnani.chatTimeoutMs),
      });
    } catch (err) {
      const timedOut = isAbortTimeoutError(err);
      const rawMsg = timedOut
        ? 'Gnani LLM request timed out.'
        : err instanceof Error
          ? err.message
          : 'Network error calling Gnani LLM.';
      throw new GnaniApiError(redactGnaniSecrets(rawMsg, apiKey), timedOut ? 504 : 502, false, timedOut);
    }
  };

  let response = await sendRequest(false);

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const lowered = errText.toLowerCase();
    // If upstream rejects json_schema format nuances, retry once with json_object mode
    if (
      response.status === 400 &&
      (lowered.includes('json_schema') || lowered.includes('response_format') || lowered.includes('schema'))
    ) {
      response = await sendRequest(true);
    } else {
      const formatted = formatGnaniHttpError('LLM', response, errText, apiKey);
      if (formatted.upstreamBlocked) {
        chatUpstreamBlockedUntilMs = Date.now() + CHAT_BLOCKED_TTL_MS;
      }
      throw formatted;
    }
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const formatted = formatGnaniHttpError('LLM', response, errText, apiKey);
    if (formatted.upstreamBlocked) {
      chatUpstreamBlockedUntilMs = Date.now() + CHAT_BLOCKED_TTL_MS;
    }
    throw formatted;
  }

  const json = await response.json().catch(() => null);
  const content = extractChatCompletionText(json);
  if (!content) {
    throw new GnaniApiError('Gnani LLM returned an empty completion.', 502);
  }
  return content;
}
