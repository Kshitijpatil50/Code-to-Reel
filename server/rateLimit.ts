import { SERVER_CONFIG } from './config.ts';

interface RateWindow {
  timestamps: number[];
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type RateKind = 'film' | 'question' | 'speech';

class RateLimiter {
  private ipFilms = new Map<string, RateWindow>();
  private ipQuestions = new Map<string, RateWindow>();
  private ipSpeech = new Map<string, RateWindow>();
  private globalFilms: number[] = [];
  private globalQuestions: number[] = [];
  private globalSpeech: number[] = [];

  private prune(list: number[], windowMs: number, now: number): number[] {
    const cutoff = now - windowMs;
    let i = 0;
    while (i < list.length && list[i] <= cutoff) i += 1;
    return i > 0 ? list.slice(i) : list;
  }

  private getGlobalList(kind: RateKind): number[] {
    if (kind === 'film') return this.globalFilms;
    if (kind === 'question') return this.globalQuestions;
    return this.globalSpeech;
  }

  private setGlobalList(kind: RateKind, next: number[]): void {
    if (kind === 'film') this.globalFilms = next;
    else if (kind === 'question') this.globalQuestions = next;
    else this.globalSpeech = next;
  }

  private checkAndRecord(
    ip: string,
    bucket: Map<string, RateWindow>,
    perIpMax: number,
    kind: RateKind,
  ): { allowed: boolean; scope?: 'ip' | 'global'; retryAfterSeconds?: number; message?: string } {
    const now = Date.now();
    const globalMax =
      kind === 'film'
        ? SERVER_CONFIG.limits.globalDailyFilms
        : kind === 'question'
          ? SERVER_CONFIG.limits.globalDailyQuestions
          : SERVER_CONFIG.limits.globalDailySpeech;

    const currentGlobal = this.prune(this.getGlobalList(kind), DAY_MS, now);
    this.setGlobalList(kind, currentGlobal);

    if (currentGlobal.length >= globalMax) {
      const oldest = currentGlobal[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + DAY_MS - now) / 1000));
      return {
        allowed: false,
        scope: 'global',
        retryAfterSeconds,
        message:
          kind === 'film'
            ? 'The daily film generation cap has been reached. Pre-generated example reels still play instantly.'
            : kind === 'question'
              ? 'The daily question cap has been reached. Try again later.'
              : 'Daily narration synthesis limit reached. Switch to Web Speech or try again tomorrow.',
      };
    }

    const entry = bucket.get(ip) ?? { timestamps: [] };
    entry.timestamps = this.prune(entry.timestamps, HOUR_MS, now);
    if (entry.timestamps.length >= perIpMax) {
      const oldest = entry.timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + HOUR_MS - now) / 1000));
      bucket.set(ip, entry);
      return {
        allowed: false,
        scope: 'ip',
        retryAfterSeconds,
        message:
          kind === 'film'
            ? `Hourly limit reached (${perIpMax} films per hour). Example reels still play instantly.`
            : kind === 'question'
              ? `Hourly question limit reached (${perIpMax} questions per hour).`
              : 'Hourly narration synthesis limit reached. Switch to Web Speech or try again shortly.',
      };
    }

    if (bucket.size > 500) {
      for (const [k, v] of bucket.entries()) {
        const nextTs = this.prune(v.timestamps, HOUR_MS, now);
        if (nextTs.length === 0) bucket.delete(k);
        else v.timestamps = nextTs;
      }
      while (bucket.size > 2000) {
        const oldestKey = bucket.keys().next().value;
        if (!oldestKey) break;
        bucket.delete(oldestKey);
      }
    }

    entry.timestamps.push(now);
    bucket.set(ip, entry);
    this.getGlobalList(kind).push(now);

    return { allowed: true };
  }

  consumeFilm(ip: string) {
    return this.checkAndRecord(
      ip,
      this.ipFilms,
      SERVER_CONFIG.limits.perIpFilmsPerHour,
      'film',
    );
  }

  consumeQuestion(ip: string) {
    return this.checkAndRecord(
      ip,
      this.ipQuestions,
      SERVER_CONFIG.limits.perIpQuestionsPerHour,
      'question',
    );
  }

  consumeSpeech(ip: string) {
    return this.checkAndRecord(
      ip,
      this.ipSpeech,
      SERVER_CONFIG.limits.perIpSpeechPerHour,
      'speech',
    );
  }

  getRemainingGlobal(): { remainingGlobalFilms: number; remainingGlobalQuestions: number } {
    const now = Date.now();
    this.globalFilms = this.prune(this.globalFilms, DAY_MS, now);
    this.globalQuestions = this.prune(this.globalQuestions, DAY_MS, now);
    return {
      remainingGlobalFilms: Math.max(
        0,
        SERVER_CONFIG.limits.globalDailyFilms - this.globalFilms.length,
      ),
      remainingGlobalQuestions: Math.max(
        0,
        SERVER_CONFIG.limits.globalDailyQuestions - this.globalQuestions.length,
      ),
    };
  }
}

export const rateLimiter = new RateLimiter();
