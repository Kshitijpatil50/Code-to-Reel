import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Film,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';
import type { FilmPayload } from '../../shared/types';
import type { CaptionStyleSettings } from '../lib/captionStyle';
import { formatTimecode, type TimelineMap } from '../lib/timeline';
import {
  computeVideoExportRange,
  estimateVideoExportBytes,
  formatExportFileSize,
  VIDEO_RESOLUTION_PRESETS,
  type VideoExportScope,
  type VideoResolutionKey,
} from '../lib/videoExportConfig';
import {
  downloadVideoBlob,
  isVideoExportSupported,
  renderVideoPreviewFrame,
  startVideoRecording,
  type ActiveVideoRecording,
  type VideoExportProgress,
  type VideoExportResult,
} from '../lib/videoExporter';

interface VideoExportModalProps {
  film: FilmPayload;
  timeline: TimelineMap;
  activeChapterIndex: number;
  initialShowCaptions: boolean;
  captionStyle: CaptionStyleSettings;
  onClose: () => void;
}

type ExportPhase = 'setup' | 'preparing' | 'recording' | 'ready' | 'error';

export function VideoExportModal({
  film,
  timeline,
  activeChapterIndex,
  initialShowCaptions,
  captionStyle,
  onClose,
}: VideoExportModalProps) {
  const supported = useMemo(() => isVideoExportSupported(), []);
  const hasStudioAudio = useMemo(
    () =>
      film.audioMode === 'gemini' &&
      Object.values(film.audioClips).some((c) => Boolean(c.audioBase64 || c.audioUrl)),
    [film.audioClips, film.audioMode],
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recordingRef = useRef<ActiveVideoRecording | null>(null);
  const [phase, setPhase] = useState<ExportPhase>('setup');
  const [scope, setScope] = useState<VideoExportScope>('chapter');
  const [resolution, setResolution] = useState<VideoResolutionKey>('720p');
  const [burnCaptions, setBurnCaptions] = useState(initialShowCaptions);
  const [includeAudio, setIncludeAudio] = useState(hasStudioAudio);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<VideoExportProgress>({
    elapsedSeconds: 0,
    totalSeconds: 0,
    percent: 0,
    chapterIndex: activeChapterIndex,
    chapterTitle: timeline.segments[activeChapterIndex]?.chapterTitle ?? '',
  });
  const [result, setResult] = useState<VideoExportResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [downloadedOnce, setDownloadedOnce] = useState(false);

  const range = useMemo(
    () => computeVideoExportRange(timeline, scope, activeChapterIndex),
    [timeline, scope, activeChapterIndex],
  );

  const estimatedBytes = useMemo(
    () => estimateVideoExportBytes(range.totalDuration, resolution, includeAudio && hasStudioAudio),
    [range.totalDuration, resolution, includeAudio, hasStudioAudio],
  );

  const activeSegment = timeline.segments[activeChapterIndex];

  // Manage object URL lifecycle cleanly
  useEffect(() => {
    if (!result) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(result.blob);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [result]);

  // Cancel any in-flight recording if modal unmounts
  useEffect(() => {
    return () => {
      if (recordingRef.current) {
        recordingRef.current.cancel();
        recordingRef.current = null;
      }
    };
  }, []);

  // Render crisp poster thumbnail whenever setup options change
  useEffect(() => {
    if (!supported || phase !== 'setup' || !canvasRef.current) return;
    let cancelled = false;
    renderVideoPreviewFrame({
      canvas: canvasRef.current,
      film,
      timeline,
      scope,
      chapterIndex: activeChapterIndex,
      resolution,
      burnCaptions,
      captionStyle,
    }).catch(() => {
      if (!cancelled) {
        // Leave canvas as-is on preview error
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeChapterIndex, burnCaptions, captionStyle, film, phase, resolution, scope, supported, timeline]);

  const handleClose = useCallback(() => {
    if (recordingRef.current) {
      recordingRef.current.cancel();
      recordingRef.current = null;
    }
    onClose();
  }, [onClose]);

  const handleStartRecording = useCallback(async () => {
    if (!canvasRef.current || !supported) return;
    setErrorMessage(null);
    setResult(null);
    setDownloadedOnce(false);
    setPhase('preparing');
    setProgress({
      elapsedSeconds: 0,
      totalSeconds: range.totalDuration,
      percent: 0,
      chapterIndex: range.segmentIndices[0] ?? 0,
      chapterTitle: timeline.segments[range.segmentIndices[0] ?? 0]?.chapterTitle ?? '',
    });

    try {
      const rec = await startVideoRecording({
        film,
        timeline,
        scope,
        chapterIndex: activeChapterIndex,
        resolution,
        burnCaptions,
        includeAudio: includeAudio && hasStudioAudio,
        captionStyle,
        canvas: canvasRef.current,
        onProgress: (info) => setProgress(info),
      });
      recordingRef.current = rec;
      setPhase('recording');

      const finished = await rec.done;
      recordingRef.current = null;
      if (!finished) {
        setPhase('setup');
        return;
      }
      setResult(finished);
      setPhase('ready');
    } catch (err) {
      recordingRef.current = null;
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not record WebM video in this browser.',
      );
      setPhase('error');
    }
  }, [
    activeChapterIndex,
    burnCaptions,
    captionStyle,
    film,
    hasStudioAudio,
    includeAudio,
    range.segmentIndices,
    range.totalDuration,
    resolution,
    scope,
    supported,
    timeline,
  ]);

  const handleStopAndSave = useCallback(() => {
    if (recordingRef.current) {
      recordingRef.current.stop();
    }
  }, []);

  const handleCancelRecording = useCallback(() => {
    if (recordingRef.current) {
      recordingRef.current.cancel();
      recordingRef.current = null;
    }
    setPhase('setup');
  }, []);

  const handleDownload = useCallback(() => {
    if (!result) return;
    downloadVideoBlob(result.blob, result.filename);
    setDownloadedOnce(true);
  }, [result]);

  const handleReset = useCallback(() => {
    setResult(null);
    setErrorMessage(null);
    setDownloadedOnce(false);
    setPhase('setup');
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#090807]/82 p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Export video clip"
      onClick={(e) => {
        if (e.target === e.currentTarget && phase !== 'recording' && phase !== 'preparing') {
          handleClose();
        }
      }}
    >
      <div className="relative w-full max-w-[720px] bg-[#f5efe1] text-[#141311] border-[3px] border-[#141311] zine-shadow-lg flex flex-col overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 bg-[#141311] text-[#f5efe1] border-b-[3px] border-[#141311]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-7 h-7 bg-[#b83227] border border-[#f5efe1]/30 shrink-0">
              <Film className="w-4 h-4 text-[#f5efe1]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-poster uppercase text-[19px] sm:text-[21px] leading-none tracking-[0.03em] truncate">
                Export Video (WebM)
              </h2>
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#e6a829] mt-0.5 truncate">
                {film.meta.fullName} · {phase === 'recording' ? 'Recording live' : 'Client-side renderer'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close video export dialog"
            className="p-1.5 border border-[#f5efe1]/30 text-[#f5efe1] hover:bg-[#b83227] hover:border-[#b83227] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 flex flex-col gap-4">
          {!supported ? (
            <div className="flex items-start gap-3 p-4 bg-[#efe8d7] border-2 border-[#b83227] text-[#141311]">
              <AlertCircle className="w-5 h-5 text-[#b83227] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-[13px] leading-relaxed">
                <p className="font-bold">WebM recording is not supported in this browser.</p>
                <p className="text-[#5c574d] mt-1">
                  Try Chrome, Edge, or Firefox to record a downloadable video clip. You can still export a Standalone HTML Film from the Export menu.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Live 16:9 Canvas Stage (kept mounted during setup, preparing, and recording) */}
              <div className="relative w-full aspect-video bg-[#141311] border-[3px] border-[#141311] zine-shadow-sm overflow-hidden">
                <canvas
                  ref={canvasRef}
                  data-testid="video-export-canvas"
                  className={`w-full h-full object-contain block ${
                    phase === 'ready' ? 'hidden' : 'block'
                  }`}
                />

                {phase === 'ready' && previewUrl && (
                  <video
                    data-testid="video-export-preview"
                    src={previewUrl}
                    controls
                    playsInline
                    className="w-full h-full object-contain bg-[#141311]"
                  />
                )}

                {phase === 'preparing' && (
                  <div className="absolute inset-0 bg-[#141311]/72 flex items-center justify-center text-[#f5efe1] font-mono text-[12px] font-bold uppercase tracking-[0.16em]">
                    Preparing audio & canvas…
                  </div>
                )}
              </div>

              {/* Setup Controls */}
              {phase === 'setup' && (
                <div className="flex flex-col gap-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Scope Selector */}
                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#5c574d]">
                        Clip Range
                      </span>
                      <div className="grid grid-cols-2 border-2 border-[#141311] bg-[#efe8d7]" role="group" aria-label="Clip range">
                        <button
                          type="button"
                          aria-pressed={scope === 'chapter'}
                          onClick={() => setScope('chapter')}
                          className={`px-3 py-2 text-[11px] font-bold uppercase tracking-[0.1em] transition-colors cursor-pointer ${
                            scope === 'chapter'
                              ? 'bg-[#141311] text-[#e6a829]'
                              : 'text-[#141311] hover:bg-[#e6a829]/35'
                          }`}
                        >
                          Ch {String(activeChapterIndex + 1).padStart(2, '0')} only
                        </button>
                        <button
                          type="button"
                          aria-pressed={scope === 'full'}
                          onClick={() => setScope('full')}
                          className={`px-3 py-2 text-[11px] font-bold uppercase tracking-[0.1em] border-l-2 border-[#141311] transition-colors cursor-pointer ${
                            scope === 'full'
                              ? 'bg-[#141311] text-[#e6a829]'
                              : 'text-[#141311] hover:bg-[#e6a829]/35'
                          }`}
                        >
                          Full film
                        </button>
                      </div>
                      {scope === 'chapter' && activeSegment && (
                        <span className="text-[11px] text-[#5c574d] truncate">
                          {activeSegment.chapterTitle}
                        </span>
                      )}
                    </div>

                    {/* Resolution Selector */}
                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#5c574d]">
                        Resolution
                      </span>
                      <div className="grid grid-cols-2 border-2 border-[#141311] bg-[#efe8d7]" role="group" aria-label="Video resolution">
                        {(['720p', '1080p'] as const).map((key, idx) => (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={resolution === key}
                            onClick={() => setResolution(key)}
                            className={`px-3 py-2 text-[11px] font-bold uppercase tracking-[0.1em] transition-colors cursor-pointer ${
                              idx > 0 ? 'border-l-2 border-[#141311]' : ''
                            } ${
                              resolution === key
                                ? 'bg-[#141311] text-[#e6a829]'
                                : 'text-[#141311] hover:bg-[#e6a829]/35'
                            }`}
                          >
                            {VIDEO_RESOLUTION_PRESETS[key].shortLabel}
                          </button>
                        ))}
                      </div>
                      <span className="text-[11px] text-[#5c574d]">
                        {VIDEO_RESOLUTION_PRESETS[resolution].width}×{VIDEO_RESOLUTION_PRESETS[resolution].height} · 30 fps WebM
                      </span>
                    </div>
                  </div>

                  {/* Toggles */}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 border-t-2 border-[#141311]/14">
                    <label className="inline-flex items-center gap-2 text-[12px] font-semibold cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={burnCaptions}
                        onChange={(e) => setBurnCaptions(e.target.checked)}
                        className="w-4 h-4 accent-[#b83227] cursor-pointer"
                      />
                      Burn in captions
                    </label>
                    <label
                      className={`inline-flex items-center gap-2 text-[12px] font-semibold select-none ${
                        hasStudioAudio ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={includeAudio && hasStudioAudio}
                        disabled={!hasStudioAudio}
                        onChange={(e) => setIncludeAudio(e.target.checked)}
                        className="w-4 h-4 accent-[#b83227] cursor-pointer disabled:cursor-not-allowed"
                      />
                      Include narration audio
                    </label>
                    {!hasStudioAudio && (
                      <span className="text-[11px] text-[#5c574d]">
                        Web Speech films export video-only with captions.
                      </span>
                    )}
                  </div>

                  {/* Summary + CTA */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t-2 border-[#141311]/14">
                    <div className="font-mono text-[11px] text-[#5c574d] tabular-nums">
                      Runtime <strong className="text-[#141311]">{formatTimecode(range.totalDuration)}</strong> · Est.{' '}
                      <strong className="text-[#141311]">~{formatExportFileSize(estimatedBytes)}</strong>
                      <span className="block text-[10px] mt-0.5">
                        Records in real time inside this window with zero screen-share prompt.
                      </span>
                    </div>
                    <button
                      type="button"
                      data-testid="start-video-recording-btn"
                      onClick={handleStartRecording}
                      className="flex items-center gap-2 px-5 py-2.5 bg-[#b83227] text-[#f5efe1] border-2 border-[#141311] zine-shadow-sm hover:bg-[#141311] hover:text-[#e6a829] text-[11.5px] font-bold uppercase tracking-[0.15em] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span className="w-2.5 h-2.5 bg-[#f5efe1] rounded-full" aria-hidden="true" />
                      Record WebM
                    </button>
                  </div>
                </div>
              )}

              {/* Recording Progress Controls */}
              {(phase === 'preparing' || phase === 'recording') && (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3 text-[11.5px] font-mono tabular-nums">
                    <span className="flex items-center gap-2 font-bold text-[#141311] truncate">
                      {phase === 'recording' && (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-[#b83227] text-[#f5efe1] text-[9.5px] uppercase tracking-[0.14em] shrink-0">
                          <span className="w-2 h-2 bg-[#f5efe1] rounded-full animate-pulse" aria-hidden="true" />
                          REC {formatTimecode(progress.elapsedSeconds)} / {formatTimecode(progress.totalSeconds)}
                        </span>
                      )}
                      <span className="truncate">
                        Ch {String(progress.chapterIndex + 1).padStart(2, '0')} · {progress.chapterTitle}
                      </span>
                    </span>
                    <span className="text-[#b83227] font-bold shrink-0">
                      {Math.round(progress.percent)}%
                    </span>
                  </div>
                  <div className="w-full h-3 bg-[#efe8d7] border-2 border-[#141311] overflow-hidden">
                    <div
                      className="h-full bg-[#b83227] transition-[width] duration-150"
                      style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-[#5c574d]">
                      Keep this tab visible while recording finishes.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCancelRecording}
                        className="px-3.5 py-2 border-2 border-[#141311] text-[11px] font-bold uppercase tracking-[0.12em] hover:bg-[#141311] hover:text-[#f5efe1] transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        data-testid="stop-video-recording-btn"
                        disabled={phase !== 'recording'}
                        onClick={handleStopAndSave}
                        className="flex items-center gap-1.5 px-4 py-2 bg-[#e6a829] text-[#141311] border-2 border-[#141311] zine-shadow-xs hover:bg-[#141311] hover:text-[#e6a829] disabled:opacity-45 text-[11px] font-bold uppercase tracking-[0.12em] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Square className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true" />
                        Stop & Save Clip
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Completed Download State */}
              {phase === 'ready' && result && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t-2 border-[#141311]/14">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="font-mono text-[11.5px] font-bold text-[#141311] truncate">
                      {result.filename}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#5c574d] tabular-nums">
                      {formatExportFileSize(result.blob.size)} · {formatTimecode(result.durationSeconds)} · {result.width}×{result.height}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleReset}
                      className="flex items-center gap-1.5 px-3.5 py-2 border-2 border-[#141311] text-[11px] font-bold uppercase tracking-[0.12em] hover:bg-[#efe8d7] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      Record another
                    </button>
                    <button
                      type="button"
                      data-testid="download-video-btn"
                      onClick={handleDownload}
                      className="flex items-center gap-2 px-5 py-2 bg-[#e6a829] text-[#141311] border-2 border-[#141311] zine-shadow-sm hover:bg-[#141311] hover:text-[#e6a829] text-[11.5px] font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {downloadedOnce ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {downloadedOnce ? 'Downloaded WebM' : 'Download WebM'}
                    </button>
                  </div>
                </div>
              )}

              {/* Error State */}
              {phase === 'error' && (
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[#efe8d7] border-2 border-[#b83227]">
                  <div className="flex items-center gap-2 text-[12.5px] text-[#b83227] font-semibold">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{errorMessage ?? 'Video export failed.'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="px-3.5 py-1.5 bg-[#141311] text-[#f5efe1] text-[11px] font-bold uppercase tracking-[0.12em] hover:bg-[#b83227] transition-colors cursor-pointer"
                  >
                    Try again
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
