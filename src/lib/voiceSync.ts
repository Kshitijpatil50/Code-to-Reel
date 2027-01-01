import type { CaptionCue } from './captions.ts';

/**
 * Estimate relative spoken duration weight for a sentence.
 * Balances character length with natural pauses at commas, colons, dashes, and sentence endings
 * so caption cues stay aligned with real synthesized narration.
 */
export function estimateSpokenWeight(sentence: string): number {
  const normalized = sentence.replace(/\s+/g, ' ').trim();
  if (!normalized) return 8;

  // Base weight from spoken letters/digits (ignore redundant whitespace)
  const spokenChars = normalized.replace(/\s+/g, '').length;
  // Add gentle pause weights for natural breathing points
  const shortPauses = (normalized.match(/[,;:\u2013\u2014]/g) ?? []).length;
  const internalDots = Math.max(0, (normalized.match(/\.\.\./g) ?? []).length);
  const trailingBreak = /[.!?]$/.test(normalized) ? 1 : 0;

  return Math.max(8, spokenChars + shortPauses * 6 + internalDots * 10 + trailingBreak * 5);
}

/**
 * Return the remaining narration text starting from the active caption cue for a given
 * mid-scene offset, so Web Speech resume/seek stays aligned instead of restarting from sentence 1.
 */
export function sliceNarrationFromOffset(
  cues: ReadonlyArray<CaptionCue>,
  sceneTimeSeconds: number,
  fullNarration: string,
): { text: string; startSeconds: number } {
  const trimmedFull = fullNarration.trim();
  if (cues.length === 0 || sceneTimeSeconds <= 0.35) {
    return { text: trimmedFull, startSeconds: 0 };
  }

  let startIdx = 0;
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (sceneTimeSeconds < cue.endSeconds - 0.15) {
      startIdx = i;
      break;
    }
    startIdx = i;
  }

  if (startIdx <= 0) {
    return { text: trimmedFull, startSeconds: 0 };
  }

  return {
    text: cues.slice(startIdx).map((c) => c.text).join(' '),
    startSeconds: cues[startIdx].startSeconds,
  };
}

/**
 * Map a Web Speech `onboundary` character index inside the spoken slice to a timeline timestamp.
 */
export function computeWebSpeechSyncedTime(
  segStart: number,
  segDuration: number,
  baseOffsetSeconds: number,
  charIndex: number,
  spokenTextLength: number,
): number {
  const safeDuration = Math.max(0.1, segDuration);
  const safeBase = Math.max(0, Math.min(baseOffsetSeconds, safeDuration));
  if (spokenTextLength <= 0 || !Number.isFinite(charIndex) || charIndex < 0) {
    return segStart + safeBase;
  }
  const remaining = Math.max(0, safeDuration - safeBase);
  const fraction = Math.max(0, Math.min(1, charIndex / spokenTextLength));
  return segStart + safeBase + remaining * fraction;
}

/**
 * Determine whether the playback clock should pause momentarily while the HTMLAudioElement
 * finishes buffering or seeking to the requested offset (preventing visuals/captions from racing ahead).
 */
export function shouldHoldClockForAudio(state: {
  isPendingSeek: boolean;
  isLoadedScene: boolean;
  audioPaused: boolean;
  audioEnded: boolean;
  audioReadyState: number;
  bufferWaitMs: number;
  maxWaitMs?: number;
}): boolean {
  const maxWaitMs = state.maxWaitMs ?? 1500;
  if (state.audioEnded || state.bufferWaitMs >= maxWaitMs) return false;
  if (state.isPendingSeek) return true;
  if (state.isLoadedScene && !state.audioPaused && state.audioReadyState < 2) {
    return true;
  }
  return false;
}

/**
 * Clamp audio-driven segment time slightly before `segEnd` while the audio element is still
 * playing so floating-point rounding never prematurely advances past the last spoken syllable.
 * The `<audio>` `onEnded` handler performs the exact transition when speech actually finishes.
 */
export function computeAudioSyncedSegmentTime(
  segStart: number,
  segDuration: number,
  audioCurrentTime: number,
): number {
  const safeCurrent = Math.max(0, Number.isFinite(audioCurrentTime) ? audioCurrentTime : 0);
  const holdCap = Math.max(0, segDuration - 0.02);
  return segStart + Math.min(safeCurrent, holdCap);
}

/**
 * Compute continuous, drift-free elapsed export seconds anchored to the Web Audio hardware clock
 * when available, falling back smoothly to `performance.now()`.
 */
export function computeExportElapsedSeconds(params: {
  audioRunning: boolean;
  audioCurrentTime: number;
  audioStartTime: number;
  perfNowMs: number;
  startPerfMs: number;
  totalDuration: number;
}): number {
  const raw = params.audioRunning
    ? params.audioCurrentTime - params.audioStartTime
    : (params.perfNowMs - params.startPerfMs) / 1000;
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(raw, params.totalDuration));
}
