import { GoogleGenAI } from '@google/genai';

let cachedKey: string | undefined;
let cachedAi: GoogleGenAI | null = null;
let cachedAudioAi: GoogleGenAI | null = null;

export function getAi(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY;
  if (cachedKey !== key) {
    cachedKey = key;
    cachedAi = null;
    cachedAudioAi = null;
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

// Audio TTS requires v1beta (SDK 3.0+ defaults to v1).
export function getAudioAi(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY;
  if (cachedKey !== key) {
    cachedKey = key;
    cachedAi = null;
    cachedAudioAi = null;
  }
  if (!cachedAudioAi) {
    cachedAudioAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAudioAi;
}

export function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { status?: number; code?: number; message?: string };
  if (record.status === 429 || record.code === 429) return true;
  const msg = String(record.message ?? err).toLowerCase();
  return (
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('429')
  );
}

export function isAuthOrKeyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { status?: number; code?: number; message?: string };
  if (record.status === 401 || record.status === 403 || record.code === 403) return true;
  const msg = String(record.message ?? err).toLowerCase();
  return msg.includes('api_key_invalid') || msg.includes('permission_denied');
}

export function extractGeminiErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return 'Unknown Gemini API error';
}
