import type { TimelineMap } from './timeline.ts';

export type VideoExportScope = 'full' | 'chapter';
export type VideoResolutionKey = '720p' | '1080p';

export interface VideoResolutionPreset {
  key: VideoResolutionKey;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  videoBitsPerSecond: number;
}

export const VIDEO_RESOLUTION_PRESETS: Record<VideoResolutionKey, VideoResolutionPreset> = {
  '720p': {
    key: '720p',
    label: '720p HD',
    shortLabel: '720p',
    width: 1280,
    height: 720,
    videoBitsPerSecond: 3_500_000,
  },
  '1080p': {
    key: '1080p',
    label: '1080p Full HD',
    shortLabel: '1080p',
    width: 1920,
    height: 1080,
    videoBitsPerSecond: 6_500_000,
  },
};

export const ENDING_CARD_DURATION_SECONDS = 2.2;
export const AUDIO_BITS_PER_SECOND = 128_000;
export const DEFAULT_EXPORT_FPS = 30;

export const VIDEO_MIME_CANDIDATES_WITH_AUDIO = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

export const VIDEO_MIME_CANDIDATES_VIDEO_ONLY = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

export function selectSupportedWebmMimeType(
  isTypeSupported: ((mime: string) => boolean) | undefined,
  includeAudio: boolean,
): string {
  const candidates = includeAudio
    ? VIDEO_MIME_CANDIDATES_WITH_AUDIO
    : VIDEO_MIME_CANDIDATES_VIDEO_ONLY;
  if (!isTypeSupported) {
    return 'video/webm';
  }
  for (const mime of candidates) {
    try {
      if (isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Continue trying fallback MIME types
    }
  }
  return 'video/webm';
}

export function slugifyVideoFilePart(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'reel-film'
  );
}

export function buildVideoFilename(
  repoName: string,
  scope: VideoExportScope,
  chapterIndex = 0,
): string {
  const slug = slugifyVideoFilePart(repoName);
  if (scope === 'chapter') {
    const ch = String(Math.max(1, chapterIndex + 1)).padStart(2, '0');
    return `${slug}-ch${ch}.webm`;
  }
  return `${slug}-film.webm`;
}

export interface VideoExportRange {
  scope: VideoExportScope;
  startTime: number;
  contentEndTime: number;
  contentDuration: number;
  totalDuration: number;
  includeEndingCard: boolean;
  segmentIndices: number[];
}

export function computeVideoExportRange(
  timeline: TimelineMap,
  scope: VideoExportScope,
  activeSegmentIndex: number,
): VideoExportRange {
  if (timeline.segments.length === 0) {
    return {
      scope,
      startTime: 0,
      contentEndTime: 0,
      contentDuration: 0,
      totalDuration: 0,
      includeEndingCard: false,
      segmentIndices: [],
    };
  }

  if (scope === 'chapter') {
    const clampedIdx = Math.max(0, Math.min(timeline.segments.length - 1, activeSegmentIndex));
    const seg = timeline.segments[clampedIdx];
    const duration = Math.max(0.5, seg.duration);
    return {
      scope,
      startTime: seg.startTime,
      contentEndTime: seg.endTime,
      contentDuration: duration,
      totalDuration: duration,
      includeEndingCard: false,
      segmentIndices: [clampedIdx],
    };
  }

  const contentDuration = Math.max(0.5, timeline.totalDuration);
  return {
    scope: 'full',
    startTime: 0,
    contentEndTime: timeline.totalDuration,
    contentDuration,
    totalDuration: contentDuration + ENDING_CARD_DURATION_SECONDS,
    includeEndingCard: true,
    segmentIndices: timeline.segments.map((_, idx) => idx),
  };
}

export function estimateVideoExportBytes(
  durationSeconds: number,
  resolution: VideoResolutionKey,
  includeAudio: boolean,
): number {
  const safeDuration = Math.max(0, durationSeconds);
  const preset = VIDEO_RESOLUTION_PRESETS[resolution];
  // VBR screen/graphic content typically averages ~45% of peak target bitrate
  const totalBps = preset.videoBitsPerSecond * 0.45 + (includeAudio ? AUDIO_BITS_PER_SECOND : 0);
  return Math.round((totalBps / 8) * safeDuration);
}

export function formatExportFileSize(bytes: number): string {
  const safe = Math.max(0, bytes);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(0)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
}

export interface CubicBezierCoords {
  x1: number;
  y1: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
  x2: number;
  y2: number;
}

const CUBIC_BEZIER_RE =
  /^M\s+([\d.-]+)\s+([\d.-]+)\s+C\s+([\d.-]+)\s+([\d.-]+),\s*([\d.-]+)\s+([\d.-]+),\s*([\d.-]+)\s+([\d.-]+)$/;

export function parseCubicBezierPath(pathD: string): CubicBezierCoords | null {
  const match = pathD.trim().match(CUBIC_BEZIER_RE);
  if (!match) return null;
  const nums = match.slice(1).map((v) => Number.parseFloat(v));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  return {
    x1: nums[0],
    y1: nums[1],
    cx1: nums[2],
    cy1: nums[3],
    cx2: nums[4],
    cy2: nums[5],
    x2: nums[6],
    y2: nums[7],
  };
}

/**
 * Evaluate a point and unit tangent angle along a cubic bezier curve at t in [0..1].
 */
export function evaluateCubicBezier(
  c: CubicBezierCoords,
  t: number,
): { x: number; y: number; angle: number } {
  const u = Math.max(0, Math.min(1, t));
  const m = 1 - u;
  const x = m * m * m * c.x1 + 3 * m * m * u * c.cx1 + 3 * m * u * u * c.cx2 + u * u * u * c.x2;
  const y = m * m * m * c.y1 + 3 * m * m * u * c.cy1 + 3 * m * u * u * c.cy2 + u * u * u * c.y2;
  const dx =
    3 * m * m * (c.cx1 - c.x1) +
    6 * m * u * (c.cx2 - c.cx1) +
    3 * u * u * (c.x2 - c.cx2);
  const dy =
    3 * m * m * (c.cy1 - c.y1) +
    6 * m * u * (c.cy2 - c.cy1) +
    3 * u * u * (c.y2 - c.cy2);
  return { x, y, angle: Math.atan2(dy, dx) };
}
