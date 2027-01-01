import type { FilmPayload, SceneAudioClip } from '../../shared/types';
import type { CaptionStyleSettings } from './captionStyle';
import { locateTimeInTimeline, type TimelineMap } from './timeline';
import {
  createVideoRendererCache,
  renderVideoFrame,
  type VideoRendererCache,
} from './videoCanvasRenderer';
import {
  AUDIO_BITS_PER_SECOND,
  buildVideoFilename,
  computeVideoExportRange,
  DEFAULT_EXPORT_FPS,
  selectSupportedWebmMimeType,
  VIDEO_RESOLUTION_PRESETS,
  type VideoExportScope,
  type VideoResolutionKey,
} from './videoExportConfig';
import { computeExportElapsedSeconds } from './voiceSync';

export interface VideoExportOptions {
  film: FilmPayload;
  timeline: TimelineMap;
  scope: VideoExportScope;
  chapterIndex: number;
  resolution: VideoResolutionKey;
  burnCaptions: boolean;
  includeAudio: boolean;
  captionStyle: CaptionStyleSettings;
  canvas: HTMLCanvasElement;
  onProgress?: (info: VideoExportProgress) => void;
}

export interface VideoExportProgress {
  elapsedSeconds: number;
  totalSeconds: number;
  percent: number;
  chapterIndex: number;
  chapterTitle: string;
}

export interface VideoExportResult {
  blob: Blob;
  mimeType: string;
  filename: string;
  durationSeconds: number;
  width: number;
  height: number;
}

export interface ActiveVideoRecording {
  stop: () => void;
  cancel: () => void;
  done: Promise<VideoExportResult | null>;
}

export function isVideoExportSupported(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (typeof MediaRecorder === 'undefined') return false;
  const proto = HTMLCanvasElement.prototype as { captureStream?: unknown };
  return typeof proto.captureStream === 'function';
}

export function downloadVideoBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function decodeSceneClip(
  audioCtx: AudioContext,
  clip: SceneAudioClip,
): Promise<AudioBuffer | null> {
  try {
    let rawBuffer: ArrayBuffer;
    if (clip.audioBase64) {
      rawBuffer = base64ToArrayBuffer(clip.audioBase64);
    } else if (clip.audioUrl) {
      const res = await fetch(clip.audioUrl, {
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(10_000) : undefined,
      });
      if (!res.ok) return null;
      rawBuffer = await res.arrayBuffer();
    } else {
      return null;
    }
    return await audioCtx.decodeAudioData(rawBuffer.slice(0));
  } catch {
    return null;
  }
}

async function waitForFonts(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch {
    // Proceed with fallback fonts
  }
}

export async function renderVideoPreviewFrame(params: {
  canvas: HTMLCanvasElement;
  film: FilmPayload;
  timeline: TimelineMap;
  scope: VideoExportScope;
  chapterIndex: number;
  resolution: VideoResolutionKey;
  burnCaptions: boolean;
  captionStyle: CaptionStyleSettings;
}): Promise<void> {
  await waitForFonts();
  const preset = VIDEO_RESOLUTION_PRESETS[params.resolution];
  params.canvas.width = preset.width;
  params.canvas.height = preset.height;
  const ctx = params.canvas.getContext('2d');
  if (!ctx) return;

  const cache = createVideoRendererCache(ctx);
  const range = computeVideoExportRange(params.timeline, params.scope, params.chapterIndex);
  const targetIdx = range.segmentIndices[0] ?? 0;
  const seg = params.timeline.segments[targetIdx];
  const sampleLocalTime = seg ? seg.duration * 0.38 : 0;

  renderVideoFrame(ctx, cache, preset.width, preset.height, {
    film: params.film,
    timeline: params.timeline,
    sceneIndex: targetIdx,
    sceneTime: sampleLocalTime,
    sceneProgress: params.scope === 'full' && targetIdx === 0 ? 0.08 : 0.38,
    showEndingCard: false,
    endingProgress: 0,
    burnCaptions: params.burnCaptions,
    captionStyle: params.captionStyle,
  });
}

export async function startVideoRecording(
  options: VideoExportOptions,
): Promise<ActiveVideoRecording> {
  if (!isVideoExportSupported()) {
    throw new Error('This browser does not support in-browser WebM video recording.');
  }

  await waitForFonts();

  const preset = VIDEO_RESOLUTION_PRESETS[options.resolution];
  const range = computeVideoExportRange(options.timeline, options.scope, options.chapterIndex);
  if (range.totalDuration <= 0 || range.segmentIndices.length === 0) {
    throw new Error('There are no scenes available to export.');
  }

  const canvas = options.canvas;
  canvas.width = preset.width;
  canvas.height = preset.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas renderer.');
  }
  const cache: VideoRendererCache = createVideoRendererCache(ctx);

  const canAttachAudio =
    options.includeAudio &&
    options.film.audioMode === 'gemini' &&
    typeof AudioContext !== 'undefined';

  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const scheduledSources: AudioBufferSourceNode[] = [];
  let keepAliveOsc: OscillatorNode | null = null;
  let hasAudioTrack = false;

  const decodedMap = new Map<string, AudioBuffer>();

  if (canAttachAudio) {
    try {
      audioCtx = new AudioContext();
      if (audioCtx.state === 'suspended') {
        await Promise.race([
          audioCtx.resume().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 800)),
        ]);
      }
      audioDest = audioCtx.createMediaStreamDestination();

      // Decode only the clips inside the selected export range
      await Promise.all(
        range.segmentIndices.map(async (segIdx) => {
          const seg = options.timeline.segments[segIdx];
          const clip = seg ? options.film.audioClips[seg.sceneId] : undefined;
          if (!seg || !clip || !audioCtx) return;
          const decoded = await decodeSceneClip(audioCtx, clip);
          if (decoded) decodedMap.set(seg.sceneId, decoded);
        }),
      );

      if (decodedMap.size > 0) {
        hasAudioTrack = true;
      } else {
        await audioCtx.close().catch(() => {});
        audioCtx = null;
        audioDest = null;
      }
    } catch {
      if (audioCtx) {
        await audioCtx.close().catch(() => {});
        audioCtx = null;
        audioDest = null;
      }
      hasAudioTrack = false;
    }
  }

  // Draw the exact opening frame before MediaRecorder captures frame 0
  const drawAtElapsed = (elapsedSeconds: number) => {
    const clampedElapsed = Math.max(0, Math.min(elapsedSeconds, range.totalDuration));
    const inEnding = range.includeEndingCard && clampedElapsed >= range.contentDuration;

    if (inEnding) {
      const endingProgress =
        (clampedElapsed - range.contentDuration) /
        Math.max(0.01, range.totalDuration - range.contentDuration);
      renderVideoFrame(ctx, cache, preset.width, preset.height, {
        film: options.film,
        timeline: options.timeline,
        sceneIndex: range.segmentIndices[range.segmentIndices.length - 1] ?? 0,
        sceneTime: 0,
        sceneProgress: 1,
        showEndingCard: true,
        endingProgress,
        burnCaptions: options.burnCaptions,
        captionStyle: options.captionStyle,
      });
      options.onProgress?.({
        elapsedSeconds: clampedElapsed,
        totalSeconds: range.totalDuration,
        percent: Math.min(100, (clampedElapsed / range.totalDuration) * 100),
        chapterIndex: range.segmentIndices[range.segmentIndices.length - 1] ?? 0,
        chapterTitle: 'Closing Credits',
      });
      return;
    }

    const globalTime = range.startTime + clampedElapsed;
    const loc = locateTimeInTimeline(options.timeline, globalTime);
    const seg = options.timeline.segments[loc.segmentIndex];
    const sceneProgress = seg ? loc.sceneTime / Math.max(0.01, seg.duration) : 0;

    renderVideoFrame(ctx, cache, preset.width, preset.height, {
      film: options.film,
      timeline: options.timeline,
      sceneIndex: loc.segmentIndex,
      sceneTime: loc.sceneTime,
      sceneProgress,
      showEndingCard: false,
      endingProgress: 0,
      burnCaptions: options.burnCaptions,
      captionStyle: options.captionStyle,
    });

    options.onProgress?.({
      elapsedSeconds: clampedElapsed,
      totalSeconds: range.totalDuration,
      percent: Math.min(100, (clampedElapsed / range.totalDuration) * 100),
      chapterIndex: loc.segmentIndex,
      chapterTitle: seg?.chapterTitle ?? '',
    });
  };

  drawAtElapsed(0);

  const canvasStream = canvas.captureStream(DEFAULT_EXPORT_FPS);
  const combinedStream = new MediaStream();
  for (const track of canvasStream.getVideoTracks()) {
    combinedStream.addTrack(track);
  }
  if (audioDest && hasAudioTrack) {
    for (const track of audioDest.stream.getAudioTracks()) {
      combinedStream.addTrack(track);
    }
  }

  const mimeType = selectSupportedWebmMimeType(
    typeof MediaRecorder.isTypeSupported === 'function'
      ? (m) => MediaRecorder.isTypeSupported(m)
      : undefined,
    hasAudioTrack,
  );

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: preset.videoBitsPerSecond,
      ...(hasAudioTrack ? { audioBitsPerSecond: AUDIO_BITS_PER_SECOND } : {}),
    });
  } catch {
    recorder = new MediaRecorder(combinedStream);
  }

  const chunks: BlobPart[] = [];
  let rafId: number | null = null;
  let heartbeatId: number | null = null;
  let stopSafetyTimer: number | null = null;
  let finished = false;
  let cancelled = false;
  let stopRequested = false;
  let startPerf = 0;
  let lastElapsed = 0;
  let lastTickPerf = 0;

  const cleanup = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (heartbeatId !== null) {
      window.clearInterval(heartbeatId);
      heartbeatId = null;
    }
    if (stopSafetyTimer !== null) {
      window.clearTimeout(stopSafetyTimer);
      stopSafetyTimer = null;
    }
    for (const src of scheduledSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped sources
      }
    }
    if (keepAliveOsc) {
      try {
        keepAliveOsc.stop();
        keepAliveOsc.disconnect();
      } catch {
        // Ignore
      }
      keepAliveOsc = null;
    }
    for (const track of canvasStream.getTracks()) {
      track.stop();
    }
    for (const track of combinedStream.getTracks()) {
      track.stop();
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };

  const filename = buildVideoFilename(
    options.film.meta.repo,
    options.scope,
    range.segmentIndices[0] ?? 0,
  );

  let finalizeExport: (() => void) | null = null;

  const requestSafeStop = () => {
    if (finished || stopRequested) return;
    stopRequested = true;
    try {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else if (finalizeExport) {
        finalizeExport();
        return;
      }
    } catch {
      if (finalizeExport) {
        finalizeExport();
        return;
      }
    }
    stopSafetyTimer = window.setTimeout(() => {
      if (!finished && finalizeExport) {
        finalizeExport();
      }
    }, 2500);
  };

  const done = new Promise<VideoExportResult | null>((resolve, reject) => {
    const finishNow = () => {
      if (finished) return;
      finished = true;
      cleanup();
      if (cancelled) {
        resolve(null);
        return;
      }
      const actualMime = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunks, { type: actualMime });
      if (blob.size === 0) {
        reject(new Error('Recording produced an empty video file.'));
        return;
      }
      resolve({
        blob,
        mimeType: actualMime,
        filename,
        durationSeconds: Math.max(0.5, lastElapsed),
        width: preset.width,
        height: preset.height,
      });
    };
    finalizeExport = finishNow;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0 && !cancelled) {
        chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(new Error('Video recording encountered a browser encoder error.'));
    };

    recorder.onstop = finishNow;

    let audioStartTime = 0;
    startPerf = performance.now();
    lastTickPerf = startPerf;
    recorder.start(250);

    // Schedule Web Audio clips AFTER recorder.start so frame 0 and audio t=0 share the same clock
    if (audioCtx && audioDest && hasAudioTrack && decodedMap.size > 0) {
      audioStartTime = audioCtx.currentTime + 0.04;
      startPerf = performance.now() + 40;
      keepAliveOsc = audioCtx.createOscillator();
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      keepAliveOsc.connect(silentGain);
      silentGain.connect(audioDest);
      keepAliveOsc.start(audioStartTime);

      for (const segIdx of range.segmentIndices) {
        const seg = options.timeline.segments[segIdx];
        const buffer = seg ? decodedMap.get(seg.sceneId) : undefined;
        if (!seg || !buffer) continue;
        const offsetFromExportStart = Math.max(0, seg.startTime - range.startTime);
        const source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(audioDest);
        source.start(audioStartTime + offsetFromExportStart);
        scheduledSources.push(source);
      }
    }

    const stepAt = (now: number) => {
      if (finished || cancelled || stopRequested) return;
      lastTickPerf = now;
      const elapsed = computeExportElapsedSeconds({
        audioRunning: Boolean(audioCtx && hasAudioTrack && audioCtx.state === 'running'),
        audioCurrentTime: audioCtx ? audioCtx.currentTime : 0,
        audioStartTime,
        perfNowMs: now,
        startPerfMs: startPerf,
        totalDuration: range.totalDuration,
      });
      lastElapsed = elapsed;
      drawAtElapsed(lastElapsed);

      if (elapsed >= range.totalDuration) {
        requestSafeStop();
      }
    };

    const tick = (now: number) => {
      if (finished || cancelled || stopRequested) return;
      stepAt(now);
      if (!finished && !cancelled && !stopRequested) {
        rafId = requestAnimationFrame(tick);
      }
    };

    // Fallback heartbeat keeps frames & progress advancing when rAF is throttled in background tabs
    heartbeatId = window.setInterval(() => {
      if (finished || cancelled || stopRequested) return;
      const now = performance.now();
      if (now - lastTickPerf >= 180) {
        stepAt(now);
      }
    }, 200);

    rafId = requestAnimationFrame(tick);
  });

  const stop = () => {
    requestSafeStop();
  };

  const cancel = () => {
    if (finished) return;
    cancelled = true;
    requestSafeStop();
  };

  return { stop, cancel, done };
}
