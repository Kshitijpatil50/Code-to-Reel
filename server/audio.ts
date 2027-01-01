import { SERVER_CONFIG } from './config.ts';
import { isAuthOrKeyError, isQuotaError } from './gemini.ts';

/**
 * Wrap headerless 16-bit little-endian mono PCM into a standard RIFF WAV container.
 */
export function pcm16ToWav(pcmBuffer: Buffer, sampleRate = 24000, channels = 1): Buffer {
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

export function isWavBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WAVE'
  );
}

/**
 * Compute exact duration in seconds from a WAV header, falling back to PCM byte rate.
 */
export function getWavDurationSeconds(buf: Buffer, fallbackSampleRate = 24000): number {
  if (isWavBuffer(buf) && buf.length >= 44) {
    // Scan chunks safely in case metadata chunks precede 'data'
    let offset = 12;
    let byteRate = fallbackSampleRate * 2;
    while (offset + 8 <= buf.length) {
      const chunkId = buf.toString('ascii', offset, offset + 4);
      const chunkSize = buf.readUInt32LE(offset + 4);
      if (chunkId === 'fmt ' && offset + 16 <= buf.length) {
        const parsedByteRate = buf.readUInt32LE(offset + 16);
        if (parsedByteRate > 0) byteRate = parsedByteRate;
      } else if (chunkId === 'data') {
        const actualSize = Math.min(chunkSize, buf.length - (offset + 8));
        return Math.max(0.5, actualSize / byteRate);
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    const fallbackBytes = Math.max(0, buf.length - 44);
    return Math.max(0.5, fallbackBytes / byteRate);
  }

  // Raw 16-bit mono PCM fallback
  return Math.max(0.5, buf.length / (fallbackSampleRate * 2));
}

export function ensurePlayableWav(
  dataBase64: string,
  mimeType: string | undefined,
): { wavBuffer: Buffer; mimeType: string; durationSeconds: number } {
  const raw = Buffer.from(dataBase64, 'base64');
  let wavBuffer: Buffer;

  if (isWavBuffer(raw)) {
    wavBuffer = raw;
  } else {
    // Parse sample rate if mimeType contains rate=XXXX
    let sampleRate = 24000;
    const rateMatch = mimeType?.match(/rate=(\d+)/i);
    if (rateMatch) {
      const parsed = Number.parseInt(rateMatch[1], 10);
      if (parsed >= 8000 && parsed <= 48000) sampleRate = parsed;
    }
    wavBuffer = pcm16ToWav(raw, sampleRate, 1);
  }

  return {
    wavBuffer,
    mimeType: 'audio/wav',
    durationSeconds: Number(getWavDurationSeconds(wavBuffer).toFixed(3)),
  };
}

/**
 * Simple FIFO concurrency limiter to queue TTS synthesis requests.
 */
class AsyncQueue {
  private active = 0;
  private queue: Array<() => void> = [];
  private readonly concurrency: number;

  constructor(concurrency: number) {
    this.concurrency = concurrency;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.concurrency) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

export const ttsQueue = new AsyncQueue(SERVER_CONFIG.limits.ttsConcurrency);

function isNonRetryableClientError(err: unknown): boolean {
  if (isAuthOrKeyError(err)) return true;
  if (!err || typeof err !== 'object') return false;
  const record = err as { status?: number; code?: number };
  const status = record.status ?? record.code;
  return status === 400 || status === 401 || status === 403 || status === 404;
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { status?: number; code?: number; name?: string; message?: string; isTimeout?: boolean };
  if (record.isTimeout === true || record.status === 504 || record.code === 504) return true;
  if (record.name === 'TimeoutError' || record.name === 'AbortError') return true;
  const msg = String(record.message ?? err).toLowerCase();
  return msg.includes('timed out') || msg.includes('timeout') || msg.includes('aborted');
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = SERVER_CONFIG.limits.ttsMaxRetries,
  baseDelayMs: number = SERVER_CONFIG.limits.ttsRetryBaseMs,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      attempt += 1;
      // Fail fast on auth/key errors, invalid requests, exhausted quota, or repeated timeouts
      if (
        attempt > maxRetries ||
        isNonRetryableClientError(err) ||
        (isQuotaError(err) && attempt > 1) ||
        (isTimeoutError(err) && attempt > 1)
      ) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 250);
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
