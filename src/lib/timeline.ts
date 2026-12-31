import type { SceneAudioClip, ScreenplayScene } from '../../shared/types.ts';

export interface TimelineSegment {
  index: number;
  sceneId: string;
  chapterTitle: string;
  startTime: number;
  endTime: number;
  duration: number;
}

export interface TimelineMap {
  segments: TimelineSegment[];
  totalDuration: number;
}

export function buildTimelineMap(
  scenes: ScreenplayScene[],
  audioClips: Record<string, SceneAudioClip>,
  audioMode: 'gemini' | 'webspeech',
): TimelineMap {
  const segments: TimelineSegment[] = [];
  let cursor = 0;

  scenes.forEach((scene, index) => {
    const clip = audioClips[scene.id];
    const duration =
      audioMode === 'gemini' && clip && clip.durationSeconds > 0
        ? clip.durationSeconds
        : Math.max(4, scene.estimatedSeconds);
    segments.push({
      index,
      sceneId: scene.id,
      chapterTitle: scene.chapterTitle,
      startTime: cursor,
      endTime: cursor + duration,
      duration,
    });
    cursor += duration;
  });

  return {
    segments,
    totalDuration: Math.max(0.01, cursor),
  };
}

export function locateTimeInTimeline(
  timeline: TimelineMap,
  globalTime: number,
): { segmentIndex: number; sceneTime: number; clampedGlobal: number } {
  if (timeline.segments.length === 0) {
    return { segmentIndex: 0, sceneTime: 0, clampedGlobal: 0 };
  }
  const clamped = Math.max(0, Math.min(globalTime, timeline.totalDuration));
  for (let i = 0; i < timeline.segments.length; i += 1) {
    const seg = timeline.segments[i];
    if (clamped < seg.endTime || i === timeline.segments.length - 1) {
      return {
        segmentIndex: i,
        sceneTime: Math.max(0, Math.min(clamped - seg.startTime, seg.duration)),
        clampedGlobal: clamped,
      };
    }
  }
  const last = timeline.segments[timeline.segments.length - 1];
  return {
    segmentIndex: last.index,
    sceneTime: last.duration,
    clampedGlobal: timeline.totalDuration,
  };
}

/* ---------- Pure Easing & Animation Functions of Time ---------- */

export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutQuart(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
}

/**
 * Map overall scene progress [0..1] to an eased sub-window [start..end].
 */
export function segmentProgress(progress: number, start: number, end: number): number {
  if (end <= start) return progress >= end ? 1 : 0;
  return easeOutCubic(clamp01((progress - start) / (end - start)));
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
