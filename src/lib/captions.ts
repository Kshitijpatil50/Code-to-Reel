import { estimateSpokenWeight } from './voiceSync.ts';

export interface CaptionCue {
  text: string;
  startSeconds: number;
  endSeconds: number;
}

/**
 * Split narration into natural spoken sentences without breaking on abbreviations or filenames.
 */
export function splitIntoSentences(narration: string): string[] {
  const cleaned = narration.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const parts: string[] = [];
  let buffer = '';

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    buffer += ch;

    const isTerminator = ch === '.' || ch === '!' || ch === '?';
    if (!isTerminator) continue;

    const next = cleaned[i + 1];
    // Stay inside ellipses ("...") or repeated punctuation ("?!")
    if (next === '.' || next === '!' || next === '?') continue;

    const atEnd = next === undefined;
    const beforeSpace = next === ' ';
    if (!atEnd && !beforeSpace) continue;

    // Avoid splitting on common abbreviations or single-letter initials
    const trimmed = buffer.trim();
    const lastWord = trimmed.split(' ').pop()?.toLowerCase() ?? '';
    if (
      lastWord === 'e.g.' ||
      lastWord === 'i.e.' ||
      lastWord === 'vs.' ||
      lastWord === 'mr.' ||
      lastWord === 'dr.' ||
      lastWord === 'no.'
    ) {
      continue;
    }

    if (/[A-Za-z0-9]/.test(trimmed)) {
      parts.push(trimmed);
    }
    buffer = '';
  }

  if (buffer.trim() && /[A-Za-z0-9]/.test(buffer)) {
    parts.push(buffer.trim());
  }
  return parts;
}

/**
 * Allocate caption cue timestamps in proportion to estimated spoken duration
 * (character content plus natural pauses at commas, colons, dashes, and sentence breaks).
 */
export function buildCaptionCues(narration: string, durationSeconds: number): CaptionCue[] {
  const sentences = splitIntoSentences(narration);
  if (sentences.length === 0) return [];
  const totalDuration = Math.max(1, durationSeconds);

  const weights = sentences.map((s) => estimateSpokenWeight(s));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursor = 0;
  return sentences.map((text, idx) => {
    const share = (weights[idx] / totalWeight) * totalDuration;
    const startSeconds = cursor;
    const endSeconds = idx === sentences.length - 1 ? totalDuration : cursor + share;
    cursor = endSeconds;
    return {
      text,
      startSeconds,
      endSeconds,
    };
  });
}

export function getActiveCaption(cues: CaptionCue[], sceneTimeSeconds: number): CaptionCue | null {
  if (cues.length === 0) return null;
  for (const cue of cues) {
    if (sceneTimeSeconds >= cue.startSeconds && sceneTimeSeconds < cue.endSeconds) {
      return cue;
    }
  }
  if (sceneTimeSeconds >= cues[cues.length - 1].startSeconds) {
    return cues[cues.length - 1];
  }
  return cues[0];
}
