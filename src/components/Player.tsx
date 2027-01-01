import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Link2,
  List,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pause,
  Play,
  RectangleHorizontal,
  RotateCcw,
  SlidersHorizontal,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { FilmLengthPreset, FilmPayload } from '../../shared/types';
import { buildCaptionCues, getActiveCaption } from '../lib/captions';
import {
  getCaptionPresentation,
  loadCaptionStyle,
  saveCaptionStyle,
  type CaptionStyleSettings,
} from '../lib/captionStyle';
import { buildFilmShareUrl } from '../lib/deepLink';
import { downloadMarkdownNotes, downloadSrtCaptions } from '../lib/exportFormats';
import { parsePackedContextFiles } from '../lib/filePreview';
import {
  loadFilmSession,
  saveFilmResumePoint,
  saveFilmToggleGotcha,
} from '../lib/filmSession';
import { FILM_LENGTH_PRESETS, normalizeRepoPath } from '../lib/sceneLookup';
import {
  isTheaterShortcutEvent,
  shouldShowTheaterChrome,
  THEATER_IDLE_TIMEOUT_MS,
} from '../lib/theaterMode';
import {
  buildTimelineMap,
  formatTimecode,
  locateTimeInTimeline,
} from '../lib/timeline';
import {
  computeAudioSyncedSegmentTime,
  computeWebSpeechSyncedTime,
  shouldHoldClockForAudio,
  sliceNarrationFromOffset,
} from '../lib/voiceSync';
import { AskDirector } from './AskDirector';
import { CaptionStyleMenu } from './CaptionStyleMenu';
import { ChaptersDrawer } from './ChaptersDrawer';
import { GraphNodePopover, type GraphNodeInspectorData } from './GraphNodePopover';
import { ManifestDrawer } from './ManifestDrawer';
import { SceneStage } from './scenes/SceneStage';

const VideoExportModal = lazy(() =>
  import('./VideoExportModal').then((m) => ({ default: m.VideoExportModal })),
);

interface PlayerProps {
  film: FilmPayload;
  exampleId?: string;
  initialChapter?: number;
  initialTimeSeconds?: number;
  onSwitchCutLength?: (preset: FilmLengthPreset) => void;
  onExit: () => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5] as const;

export function Player({
  film,
  exampleId,
  initialChapter,
  initialTimeSeconds,
  onSwitchCutLength,
  onExit,
}: PlayerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const pendingSeekRef = useRef<number | null>(null);
  const bufferWaitStartRef = useRef<number | null>(null);
  const speechTokenRef = useRef<number>(0);
  const lastSavedResumeRef = useRef<number>(0);
  const prevCacheKeyRef = useRef<string>(film.cacheKey);

  const [realDurations, setRealDurations] = useState<Record<string, number>>({});
  const [isPlaying, setIsPlaying] = useState(false);
  const [globalTime, setGlobalTime] = useState(0);
  const [speedIndex, setSpeedIndex] = useState(1);
  const [showCaptions, setShowCaptions] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleSettings>(() => loadCaptionStyle());
  const [showCaptionMenu, setShowCaptionMenu] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isTheaterMode, setIsTheaterMode] = useState(false);
  const [theaterPointerIdle, setTheaterPointerIdle] = useState(false);
  const [theaterControlsHovered, setTheaterControlsHovered] = useState(false);
  const [theaterControlFocused, setTheaterControlFocused] = useState(false);
  const theaterIdleTimerRef = useRef<number | null>(null);
  const [showAsk, setShowAsk] = useState(false);
  const [pendingAskQuestion, setPendingAskQuestion] = useState<string | null>(null);
  const [showChapters, setShowChapters] = useState(false);
  const [showManifest, setShowManifest] = useState(false);
  const [manifestInitialTab, setManifestInitialTab] = useState<'included' | 'edges'>('included');
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showVideoExport, setShowVideoExport] = useState(false);
  const [exportingHtml, setExportingHtml] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [audioHint, setAudioHint] = useState<string | null>(null);
  const [flaggedGotchas, setFlaggedGotchas] = useState<string[]>(
    () => loadFilmSession(film.cacheKey).flaggedGotchas,
  );
  const [resumeCandidate, setResumeCandidate] = useState<{
    timeSeconds: number;
    chapterIndex: number;
  } | null>(null);
  const [stagedCutPreset, setStagedCutPreset] = useState<FilmLengthPreset | null>(null);
  const [hoverPreview, setHoverPreview] = useState<{
    pct: number;
    time: number;
    chapterNum: number;
    chapterTitle: string;
  } | null>(null);
  const [speechVoices, setSpeechVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');
  const [selectedGraphNodeId, setSelectedGraphNodeId] = useState<string | null>(null);

  const speed = SPEEDS[speedIndex];
  const scenes = film.screenplay.scenes;

  const effectiveAudioClips = useMemo(() => {
    const keys = Object.keys(realDurations);
    if (keys.length === 0) return film.audioClips;
    const merged = { ...film.audioClips };
    for (const sceneId of keys) {
      const clip = merged[sceneId];
      if (clip && realDurations[sceneId] > 0) {
        merged[sceneId] = { ...clip, durationSeconds: realDurations[sceneId] };
      }
    }
    return merged;
  }, [film.audioClips, realDurations]);

  const timeline = useMemo(
    () => buildTimelineMap(scenes, effectiveAudioClips, film.audioMode),
    [scenes, effectiveAudioClips, film.audioMode],
  );
  const availableSceneTypes = useMemo(
    () => new Set<string>(scenes.map((s) => s.visual.type)),
    [scenes],
  );

  const located = locateTimeInTimeline(timeline, globalTime);
  const activeSegment = timeline.segments[located.segmentIndex];
  const activeScene = scenes[located.segmentIndex];
  const sceneProgress = activeSegment ? located.sceneTime / Math.max(0.01, activeSegment.duration) : 0;

  const activeCues = useMemo(
    () =>
      activeScene && activeSegment
        ? buildCaptionCues(activeScene.narration, activeSegment.duration)
        : [],
    [activeScene, activeSegment],
  );
  const activeCaption = getActiveCaption(activeCues, located.sceneTime);
  const captionPresentation = useMemo(
    () => getCaptionPresentation(captionStyle),
    [captionStyle],
  );
  const packedFilesMap = useMemo(
    () => parsePackedContextFiles(film.packedContext),
    [film.packedContext],
  );

  const activeGraphSelection = useMemo<GraphNodeInspectorData | null>(() => {
    if (!selectedGraphNodeId || !activeScene) return null;
    const v = activeScene.visual;
    if (v.type === 'architecture') {
      const node = v.nodes.find((n) => n.id === selectedGraphNodeId);
      if (!node) return null;
      const nodeById = new Map(v.nodes.map((n) => [n.id, n]));
      return {
        sceneKind: 'architecture',
        nodeId: node.id,
        label: node.label,
        kindLabel: node.kind,
        sourcePaths: node.sourcePaths,
        incoming: v.edges
          .filter((e) => e.to === node.id)
          .map((e) => ({ label: nodeById.get(e.from)?.label ?? e.from, edgeLabel: e.label || undefined })),
        outgoing: v.edges
          .filter((e) => e.from === node.id)
          .map((e) => ({ label: nodeById.get(e.to)?.label ?? e.to, edgeLabel: e.label || undefined })),
      };
    }
    if (v.type === 'dependency_map') {
      if (!v.modulePaths.includes(selectedGraphNodeId)) return null;
      const depEdges = v.edges ?? [];
      const base = selectedGraphNodeId.split('/').pop() ?? selectedGraphNodeId;
      return {
        sceneKind: 'dependency_map',
        nodeId: selectedGraphNodeId,
        label: base,
        kindLabel: 'module',
        sourcePaths: [selectedGraphNodeId],
        incoming: depEdges
          .filter((e) => e.to === selectedGraphNodeId)
          .map((e) => ({ label: e.from })),
        outgoing: depEdges
          .filter((e) => e.from === selectedGraphNodeId)
          .map((e) => ({ label: e.to })),
      };
    }
    if (v.type === 'file_tree') {
      const item = v.highlightedPaths.find((hp) => hp.path === selectedGraphNodeId);
      if (!item) return null;
      const norm = normalizeRepoPath(item.path);
      const base = item.path.split('/').pop() ?? item.path;
      return {
        sceneKind: 'file_tree',
        nodeId: item.path,
        label: base,
        kindLabel: 'repository file',
        sourcePaths: [item.path],
        noteOverride: item.note,
        incoming: film.edges
          .filter((e) => normalizeRepoPath(e.to) === norm)
          .map((e) => ({ label: e.from })),
        outgoing: film.edges
          .filter((e) => normalizeRepoPath(e.from) === norm)
          .map((e) => ({ label: e.to })),
      };
    }
    if (v.type === 'request_flow') {
      const stepIdx = v.steps.findIndex((s, i) => `rf:${i}:${s.path}` === selectedGraphNodeId);
      if (stepIdx < 0) return null;
      const step = v.steps[stepIdx];
      const norm = normalizeRepoPath(step.path);
      const prevStep = stepIdx > 0 ? v.steps[stepIdx - 1] : null;
      const nextStep = stepIdx < v.steps.length - 1 ? v.steps[stepIdx + 1] : null;
      return {
        sceneKind: 'request_flow',
        nodeId: selectedGraphNodeId,
        label: step.symbol,
        kindLabel: `step ${String(stepIdx + 1).padStart(2, '0')} · ${v.flowTitle}`,
        symbolLabel: step.path,
        noteOverride: step.description,
        sourcePaths: [step.path],
        incoming: prevStep
          ? [{ label: prevStep.symbol, edgeLabel: 'prev step' }]
          : film.edges
              .filter((e) => normalizeRepoPath(e.to) === norm)
              .map((e) => ({ label: e.from })),
        outgoing: nextStep
          ? [{ label: nextStep.symbol, edgeLabel: 'next step' }]
          : film.edges
              .filter((e) => normalizeRepoPath(e.from) === norm)
              .map((e) => ({ label: e.to })),
      };
    }
    return null;
  }, [activeScene, film.edges, selectedGraphNodeId]);

  useEffect(() => {
    setSelectedGraphNodeId(null);
  }, [located.segmentIndex]);

  // Apply URL deep link target or load saved resume point & flagged gotchas when film changes
  useEffect(() => {
    const session = loadFilmSession(film.cacheKey);
    setFlaggedGotchas(session.flaggedGotchas);
    setStagedCutPreset(null);
    setPendingAskQuestion(null);
    lastSavedResumeRef.current = 0;

    const hasDeepTime = typeof initialTimeSeconds === 'number' && initialTimeSeconds > 0;
    const hasDeepChapter = typeof initialChapter === 'number' && initialChapter >= 1;

    if (hasDeepTime || hasDeepChapter) {
      let target = 0;
      if (hasDeepTime) {
        target = Math.max(0, Math.min(initialTimeSeconds!, timeline.totalDuration));
      } else if (hasDeepChapter) {
        const segIdx = Math.min(timeline.segments.length - 1, Math.max(0, initialChapter! - 1));
        target = timeline.segments[segIdx]?.startTime ?? 0;
      }
      setGlobalTime(target);
      setResumeCandidate(null);
      return;
    }

    setGlobalTime(0);
    if (
      session.resumeTimeSeconds >= 5 &&
      session.resumeTimeSeconds < Math.max(0, timeline.totalDuration - 5)
    ) {
      const loc = locateTimeInTimeline(timeline, session.resumeTimeSeconds);
      setResumeCandidate({
        timeSeconds: session.resumeTimeSeconds,
        chapterIndex: loc.segmentIndex,
      });
    } else {
      setResumeCandidate(null);
    }
  }, [film.cacheKey, initialChapter, initialTimeSeconds, timeline]);

  // Persist playback position throttled while playing, immediately on pause or reaching the end
  useEffect(() => {
    if (prevCacheKeyRef.current !== film.cacheKey) {
      prevCacheKeyRef.current = film.cacheKey;
      return;
    }
    if (globalTime <= 0) return;
    if (timeline.totalDuration > 0 && globalTime >= timeline.totalDuration - 0.5) {
      saveFilmResumePoint(film.cacheKey, 0, 0);
      lastSavedResumeRef.current = 0;
      return;
    }
    const now = Date.now();
    if (!isPlaying || now - lastSavedResumeRef.current > 3000) {
      lastSavedResumeRef.current = now;
      saveFilmResumePoint(film.cacheKey, globalTime, located.segmentIndex);
    }
  }, [film.cacheKey, globalTime, isPlaying, located.segmentIndex, timeline.totalDuration]);

  const handleCaptionStyleChange = useCallback((next: CaptionStyleSettings) => {
    setCaptionStyle(next);
    saveCaptionStyle(next);
    setShowCaptions(true);
  }, []);

  // Track which scene audio is currently loaded so we never re-trigger unnecessarily
  const loadedAudioSceneRef = useRef<string | null>(null);
  const isPlayingRef = useRef(isPlaying);
  const speedRef = useRef(speed);
  const isMutedRef = useRef(isMuted);
  const globalTimeRef = useRef(globalTime);
  const activeIndexRef = useRef(located.segmentIndex);
  const selectedVoiceUriRef = useRef(selectedVoiceUri);
  const speechVoicesRef = useRef(speechVoices);

  useEffect(() => {
    selectedVoiceUriRef.current = selectedVoiceUri;
  }, [selectedVoiceUri]);
  useEffect(() => {
    speechVoicesRef.current = speechVoices;
  }, [speechVoices]);

  // Populate Web Speech voices when film uses browser narration
  useEffect(() => {
    if (film.audioMode !== 'webspeech') return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const loadVoices = () => {
      const all = window.speechSynthesis.getVoices();
      const english = all.filter((v) => v.lang.toLowerCase().startsWith('en'));
      const list = english.length > 0 ? english : all;
      setSpeechVoices(list);
      setSelectedVoiceUri((prev) => {
        if (prev && list.some((v) => v.voiceURI === prev)) return prev;
        const preferred = list.find((v) => v.default) ?? list[0];
        return preferred ? preferred.voiceURI : '';
      });
    };

    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [film.audioMode]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    globalTimeRef.current = globalTime;
  }, [globalTime]);
  useEffect(() => {
    speedRef.current = speed;
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);
  useEffect(() => {
    isMutedRef.current = isMuted;
    if (audioRef.current) {
      audioRef.current.muted = isMuted;
    }
    if (isMuted && film.audioMode === 'webspeech' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      speechTokenRef.current += 1;
      window.speechSynthesis.cancel();
    }
  }, [isMuted, film.audioMode]);
  useEffect(() => {
    activeIndexRef.current = located.segmentIndex;
  }, [located.segmentIndex]);

  const stopAllAudio = useCallback(() => {
    speechTokenRef.current += 1;
    pendingSeekRef.current = null;
    bufferWaitStartRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  // Stop audio and clear loaded clip ref when switching films so identical scene IDs never collide
  useEffect(() => {
    stopAllAudio();
    loadedAudioSceneRef.current = null;
    setRealDurations({});
    if (audioRef.current && audioRef.current.hasAttribute('src')) {
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    setIsPlaying(false);
    setAudioHint(null);
  }, [film.cacheKey, stopAllAudio]);

  const playSceneAudio = useCallback(
    (sceneIdx: number, localOffsetSeconds: number) => {
      const seg = timeline.segments[sceneIdx];
      const scene = scenes[sceneIdx];
      if (!seg || !scene) return;

      if (film.audioMode === 'gemini') {
        const clip = effectiveAudioClips[scene.id];
        const audio = audioRef.current;
        if (!clip || !audio) return;

        const targetSrc = clip.audioUrl
          ? clip.audioUrl
          : `data:${clip.mimeType};base64,${clip.audioBase64 ?? ''}`;
        const desiredSeek = Math.min(
          Math.max(0, localOffsetSeconds),
          Math.max(0, clip.durationSeconds - 0.05),
        );

        bufferWaitStartRef.current = performance.now();
        if (loadedAudioSceneRef.current !== scene.id) {
          loadedAudioSceneRef.current = scene.id;
          pendingSeekRef.current = desiredSeek;
          audio.src = targetSrc;
          audio.load();
        } else if (audio.readyState >= 1) {
          pendingSeekRef.current = null;
          if (Math.abs(audio.currentTime - desiredSeek) > 0.08) {
            try {
              audio.currentTime = desiredSeek;
            } catch {
              pendingSeekRef.current = desiredSeek;
            }
          } else {
            bufferWaitStartRef.current = null;
          }
        } else {
          pendingSeekRef.current = desiredSeek;
        }

        audio.muted = isMutedRef.current;
        audio.playbackRate = speedRef.current;
        audio.play().catch((err: unknown) => {
          bufferWaitStartRef.current = null;
          if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
            return;
          }
          setAudioHint('Click Play again to allow audio playback.');
        });
      } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        if (isMutedRef.current) return;
        // Whole-film Web Speech API fallback (resumes from active sentence & syncs via word boundaries)
        const token = ++speechTokenRef.current;
        window.speechSynthesis.cancel();
        const cues = buildCaptionCues(scene.narration, seg.duration);
        const slice = sliceNarrationFromOffset(cues, localOffsetSeconds, scene.narration);
        const spokenText = slice.text;
        const utter = new SpeechSynthesisUtterance(spokenText);
        const chosenVoice = speechVoicesRef.current.find(
          (v) => v.voiceURI === selectedVoiceUriRef.current,
        );
        if (chosenVoice) {
          utter.voice = chosenVoice;
          utter.lang = chosenVoice.lang;
        } else {
          utter.lang = 'en-US';
        }
        utter.rate = speedRef.current;
        utter.onboundary = (ev) => {
          if (speechTokenRef.current !== token) return;
          if (!isPlayingRef.current || activeIndexRef.current !== sceneIdx) return;
          if (typeof ev.charIndex !== 'number') return;
          const syncedTime = computeWebSpeechSyncedTime(
            seg.startTime,
            seg.duration,
            slice.startSeconds,
            ev.charIndex,
            spokenText.length,
          );
          const capped = Math.min(syncedTime, seg.endTime - Math.min(0.15, seg.duration * 0.02));
          if (Math.abs(globalTimeRef.current - capped) > 0.12) {
            globalTimeRef.current = capped;
            setGlobalTime(capped);
          }
        };
        utter.onend = () => {
          if (speechTokenRef.current !== token) return;
          if (!isPlayingRef.current) return;
          if (activeIndexRef.current !== sceneIdx) return;
          const nextIdx = sceneIdx + 1;
          if (nextIdx < timeline.segments.length) {
            const nextSeg = timeline.segments[nextIdx];
            globalTimeRef.current = nextSeg.startTime;
            setGlobalTime(nextSeg.startTime);
            playSceneAudio(nextIdx, 0);
          } else {
            isPlayingRef.current = false;
            globalTimeRef.current = timeline.totalDuration;
            setGlobalTime(timeline.totalDuration);
            setIsPlaying(false);
          }
        };
        utter.onerror = () => {
          if (speechTokenRef.current !== token) return;
          setAudioHint('Browser speech synthesis was interrupted.');
        };
        window.speechSynthesis.speak(utter);
      }
    },
    [effectiveAudioClips, film.audioMode, scenes, timeline],
  );

  // Stop audio on unmount
  useEffect(() => {
    return () => {
      stopAllAudio();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [stopAllAudio]);

  // Close Export dropdown on outside click
  useEffect(() => {
    if (!showExportMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [showExportMenu]);

  // Pure clock loop synced to Gemini audio element or Web Speech utterance end
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    lastFrameRef.current = performance.now();
    const hasWebSpeech = typeof window !== 'undefined' && 'speechSynthesis' in window;

    const step = (now: number) => {
      if (!isPlayingRef.current) return;
      const dt = Math.min(0.25, (now - lastFrameRef.current) / 1000) * speedRef.current;
      lastFrameRef.current = now;

      const prev = globalTimeRef.current;
      const audio = audioRef.current;
      const prevLoc = locateTimeInTimeline(timeline, prev);
      const seg = timeline.segments[prevLoc.segmentIndex];
      let next = prev + dt;

      if (film.audioMode === 'gemini') {
        const isLoadedScene = Boolean(audio && loadedAudioSceneRef.current === seg.sceneId);
        const waitMs = bufferWaitStartRef.current !== null ? now - bufferWaitStartRef.current : 0;
        const holdForAudio =
          Boolean(effectiveAudioClips[seg.sceneId]) &&
          shouldHoldClockForAudio({
            isPendingSeek: pendingSeekRef.current !== null,
            isLoadedScene,
            audioPaused: audio ? audio.paused : true,
            audioEnded: audio ? audio.ended : true,
            audioReadyState: audio ? audio.readyState : 0,
            bufferWaitMs: waitMs,
          });

        if (holdForAudio) {
          rafRef.current = requestAnimationFrame(step);
          return;
        }

        if (
          audio &&
          !audio.paused &&
          !audio.ended &&
          pendingSeekRef.current === null &&
          isLoadedScene &&
          Number.isFinite(audio.currentTime)
        ) {
          bufferWaitStartRef.current = null;
          next = computeAudioSyncedSegmentTime(seg.startTime, seg.duration, audio.currentTime);
        }
      } else if (hasWebSpeech && !isMutedRef.current) {
        // Hold at 98% of the active scene until speechSynthesis utter.onend advances the chapter
        const sceneCap = seg.endTime - Math.min(0.15, seg.duration * 0.02);
        if (next >= sceneCap) {
          if (prev !== sceneCap) {
            globalTimeRef.current = sceneCap;
            setGlobalTime(sceneCap);
          }
          rafRef.current = requestAnimationFrame(step);
          return;
        }
        globalTimeRef.current = next;
        setGlobalTime(next);
        rafRef.current = requestAnimationFrame(step);
        return;
      }

      if (next >= timeline.totalDuration) {
        globalTimeRef.current = timeline.totalDuration;
        setGlobalTime(timeline.totalDuration);
        isPlayingRef.current = false;
        setIsPlaying(false);
        stopAllAudio();
        return;
      }

      const nextLoc = locateTimeInTimeline(timeline, next);
      globalTimeRef.current = next;
      setGlobalTime(next);
      if (nextLoc.segmentIndex !== prevLoc.segmentIndex) {
        playSceneAudio(nextLoc.segmentIndex, 0);
      }

      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [effectiveAudioClips, film.audioMode, isPlaying, playSceneAudio, stopAllAudio, timeline]);

  const togglePlay = useCallback(() => {
    setAudioHint(null);
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      stopAllAudio();
    } else {
      const current = globalTimeRef.current;
      const startAt = current >= timeline.totalDuration - 0.1 ? 0 : current;
      if (startAt === 0) {
        globalTimeRef.current = 0;
        setGlobalTime(0);
      }
      const loc = locateTimeInTimeline(timeline, startAt);
      isPlayingRef.current = true;
      setIsPlaying(true);
      playSceneAudio(loc.segmentIndex, loc.sceneTime);
    }
  }, [playSceneAudio, stopAllAudio, timeline]);

  const jumpToTime = useCallback(
    (targetSeconds: number) => {
      const clamped = Math.max(0, Math.min(targetSeconds, timeline.totalDuration));
      globalTimeRef.current = clamped;
      setGlobalTime(clamped);
      const loc = locateTimeInTimeline(timeline, clamped);
      if (isPlayingRef.current) {
        playSceneAudio(loc.segmentIndex, loc.sceneTime);
      } else {
        loadedAudioSceneRef.current = null;
        pendingSeekRef.current = null;
      }
    },
    [playSceneAudio, timeline],
  );

  const jumpChapter = useCallback(
    (delta: number) => {
      const targetIdx = Math.max(
        0,
        Math.min(timeline.segments.length - 1, located.segmentIndex + delta),
      );
      jumpToTime(timeline.segments[targetIdx].startTime);
    },
    [jumpToTime, located.segmentIndex, timeline.segments],
  );

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const exitFullscreenIfActive = useCallback(() => {
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleTheaterMode = useCallback(() => {
    setIsTheaterMode((prev) => {
      const next = !prev;
      setTheaterPointerIdle(false);
      if (!next) {
        setTheaterControlsHovered(false);
        setTheaterControlFocused(false);
        exitFullscreenIfActive();
      }
      return next;
    });
  }, [exitFullscreenIfActive]);

  const scheduleTheaterIdle = useCallback(() => {
    if (theaterIdleTimerRef.current !== null) {
      window.clearTimeout(theaterIdleTimerRef.current);
      theaterIdleTimerRef.current = null;
    }
    setTheaterPointerIdle(false);
    if (!isTheaterMode) return;
    theaterIdleTimerRef.current = window.setTimeout(() => {
      setTheaterPointerIdle(true);
    }, THEATER_IDLE_TIMEOUT_MS);
  }, [isTheaterMode]);

  useEffect(() => {
    if (!isTheaterMode) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isTheaterMode]);

  useEffect(() => {
    if (!isTheaterMode || !isPlaying) {
      if (theaterIdleTimerRef.current !== null) {
        window.clearTimeout(theaterIdleTimerRef.current);
        theaterIdleTimerRef.current = null;
      }
      setTheaterPointerIdle(false);
      return;
    }
    scheduleTheaterIdle();
    return () => {
      if (theaterIdleTimerRef.current !== null) {
        window.clearTimeout(theaterIdleTimerRef.current);
        theaterIdleTimerRef.current = null;
      }
    };
  }, [isTheaterMode, isPlaying, scheduleTheaterIdle]);

  // Keyboard shortcuts: Escape closes panels (or exits theater); Space, Left/Right, C, F, T, M, V, R
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showVideoExport) setShowVideoExport(false);
        else if (selectedGraphNodeId) setSelectedGraphNodeId(null);
        else if (showCaptionMenu) setShowCaptionMenu(false);
        else if (showExportMenu) setShowExportMenu(false);
        else if (showAsk) setShowAsk(false);
        else if (showChapters) setShowChapters(false);
        else if (showManifest) setShowManifest(false);
        else if (isTheaterMode) {
          setIsTheaterMode(false);
          setTheaterPointerIdle(false);
          setTheaterControlsHovered(false);
          setTheaterControlFocused(false);
        }
        return;
      }

      if (showVideoExport) return;

      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (inInput) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        jumpChapter(-1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        jumpChapter(1);
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setShowCaptions((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (isTheaterShortcutEvent(e)) {
        e.preventDefault();
        toggleTheaterMode();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        setSelectedGraphNodeId(null);
        setShowCaptionMenu(false);
        setShowExportMenu(false);
        setShowManifest(false);
        setShowAsk(false);
        setShowChapters((v) => {
          if (!v) exitFullscreenIfActive();
          return !v;
        });
      } else if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        const nextMuted = !isMutedRef.current;
        isMutedRef.current = nextMuted;
        setIsMuted(nextMuted);
        if (!nextMuted && film.audioMode === 'webspeech' && isPlayingRef.current) {
          const loc = locateTimeInTimeline(timeline, globalTimeRef.current);
          playSceneAudio(loc.segmentIndex, loc.sceneTime);
        }
      } else if ((e.key === 'r' || e.key === 'R') && !isPlayingRef.current && globalTimeRef.current >= timeline.totalDuration - 0.15) {
        e.preventDefault();
        globalTimeRef.current = 0;
        setGlobalTime(0);
        isPlayingRef.current = true;
        setIsPlaying(true);
        playSceneAudio(0, 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exitFullscreenIfActive, film.audioMode, isTheaterMode, jumpChapter, playSceneAudio, selectedGraphNodeId, showAsk, showCaptionMenu, showChapters, showExportMenu, showManifest, showVideoExport, timeline, toggleFullscreen, togglePlay, toggleTheaterMode]);

  const handleOpenVideoExport = useCallback(() => {
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      stopAllAudio();
    }
    exitFullscreenIfActive();
    setSelectedGraphNodeId(null);
    setShowCaptionMenu(false);
    setShowExportMenu(false);
    setShowManifest(false);
    setShowChapters(false);
    setShowAsk(false);
    setShowVideoExport(true);
  }, [exitFullscreenIfActive, stopAllAudio]);

  const handleOpenAsk = () => {
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      stopAllAudio();
    }
    exitFullscreenIfActive();
    setSelectedGraphNodeId(null);
    setShowCaptionMenu(false);
    setShowExportMenu(false);
    setShowManifest(false);
    setShowChapters(false);
    setShowAsk(true);
  };

  const handleReplay = () => {
    setAudioHint(null);
    globalTimeRef.current = 0;
    setGlobalTime(0);
    isPlayingRef.current = true;
    setIsPlaying(true);
    playSceneAudio(0, 0);
  };

  const handleToggleMute = useCallback(() => {
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted && film.audioMode === 'webspeech' && isPlayingRef.current) {
      const loc = locateTimeInTimeline(timeline, globalTimeRef.current);
      playSceneAudio(loc.segmentIndex, loc.sceneTime);
    }
  }, [film.audioMode, playSceneAudio, timeline]);

  const handleConsumeInitialQuestion = useCallback(() => {
    setPendingAskQuestion(null);
  }, []);

  const isEnded = !isPlaying && timeline.totalDuration > 0 && globalTime >= timeline.totalDuration - 0.1;

  const handleResumeFromAsk = () => {
    setShowAsk(false);
    const loc = locateTimeInTimeline(timeline, globalTimeRef.current);
    isPlayingRef.current = true;
    setIsPlaying(true);
    playSceneAudio(loc.segmentIndex, loc.sceneTime);
  };

  const handleCopyShareLink = useCallback(() => {
    if (typeof window === 'undefined') return;
    const url = buildFilmShareUrl({
      origin: window.location.origin,
      pathname: window.location.pathname,
      film,
      exampleId,
      chapterIndex: located.segmentIndex,
      timeSeconds: located.clampedGlobal,
    });
    const finish = () => {
      setLinkCopied(true);
      setAudioHint(`Copied link to Ch ${String(located.segmentIndex + 1).padStart(2, '0')}`);
      setTimeout(() => setLinkCopied(false), 1800);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(url)
        .then(finish)
        .catch(() => {
          setAudioHint('Could not access clipboard.');
        });
    } else {
      try {
        const el = document.createElement('textarea');
        el.value = url;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        finish();
      } catch {
        setAudioHint('Could not copy link.');
      }
    }
    setShowExportMenu(false);
  }, [exampleId, film, located.clampedGlobal, located.segmentIndex]);

  const handleToggleGotchaFlag = useCallback(
    (title: string) => {
      const updated = saveFilmToggleGotcha(film.cacheKey, title);
      setFlaggedGotchas(updated.flaggedGotchas);
    },
    [film.cacheKey],
  );

  const handleAskAbout = useCallback((prompt: string) => {
    setPendingAskQuestion(prompt);
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      stopAllAudio();
    }
    setSelectedGraphNodeId(null);
    setShowChapters(false);
    setShowAsk(true);
  }, [stopAllAudio]);

  const pct = timeline.totalDuration > 0 ? (located.clampedGlobal / timeline.totalDuration) * 100 : 0;
  const hasOpenOverlay = Boolean(
    selectedGraphNodeId ||
      showCaptionMenu ||
      showExportMenu ||
      showVideoExport ||
      showAsk ||
      showChapters ||
      showManifest,
  );
  const theaterChromeVisible = shouldShowTheaterChrome({
    isTheaterMode,
    isPlaying,
    isEnded,
    isAtStart: !isPlaying && globalTime === 0,
    isPointerIdle: theaterPointerIdle,
    isControlsHovered: theaterControlsHovered,
    hasFocusedControl: theaterControlFocused,
    hasOpenOverlay,
  });

  return (
    <main
      data-theater-mode={isTheaterMode ? 'true' : 'false'}
      data-theater-chrome={theaterChromeVisible ? 'visible' : 'hidden'}
      onPointerMove={isTheaterMode ? scheduleTheaterIdle : undefined}
      onPointerDown={isTheaterMode ? scheduleTheaterIdle : undefined}
      className={
        isTheaterMode
          ? `fixed inset-0 z-[45] w-full h-[100dvh] theater-room-bg flex flex-col items-center justify-center overflow-hidden ${
              !theaterChromeVisible ? 'cursor-none' : ''
            }`
          : 'relative z-10 w-full min-h-screen flex flex-col justify-center px-4 sm:px-8 py-6'
      }
    >
      <audio
        ref={audioRef}
        preload="auto"
        onLoadedMetadata={(e) => {
          const audio = e.currentTarget;
          const loadedId = loadedAudioSceneRef.current;
          if (loadedId && Number.isFinite(audio.duration) && audio.duration > 0.2) {
            const stored = film.audioClips[loadedId]?.durationSeconds ?? 0;
            if (Math.abs(audio.duration - stored) > 0.05) {
              setRealDurations((prev) =>
                prev[loadedId] && Math.abs(prev[loadedId] - audio.duration) < 0.02
                  ? prev
                  : { ...prev, [loadedId]: audio.duration },
              );
            }
          }
          if (pendingSeekRef.current !== null) {
            const seek = pendingSeekRef.current;
            pendingSeekRef.current = null;
            try {
              audio.currentTime = seek;
            } catch {
              // Ignore seek errors
            }
          }
          audio.playbackRate = speedRef.current;
        }}
        onCanPlay={() => {
          if (pendingSeekRef.current === null) {
            bufferWaitStartRef.current = null;
          }
        }}
        onSeeked={() => {
          bufferWaitStartRef.current = null;
        }}
        onError={() => {
          bufferWaitStartRef.current = null;
          pendingSeekRef.current = null;
          setAudioHint('Narration clip could not load; continuing silently.');
        }}
        onEnded={() => {
          if (!isPlayingRef.current) return;
          const endedIdx = activeIndexRef.current;
          const activeSeg = timeline.segments[endedIdx];
          if (!activeSeg || loadedAudioSceneRef.current !== activeSeg.sceneId) return;
          bufferWaitStartRef.current = null;
          const nextIdx = endedIdx + 1;
          if (nextIdx < timeline.segments.length) {
            const nextSeg = timeline.segments[nextIdx];
            globalTimeRef.current = nextSeg.startTime;
            setGlobalTime(nextSeg.startTime);
            playSceneAudio(nextIdx, 0);
          } else {
            isPlayingRef.current = false;
            setIsPlaying(false);
            globalTimeRef.current = timeline.totalDuration;
            setGlobalTime(timeline.totalDuration);
          }
        }}
      />

      <div
        className={
          isTheaterMode
            ? 'relative w-full h-full flex flex-col items-center justify-center'
            : 'w-full max-w-[1220px] mx-auto flex flex-col gap-4'
        }
      >
        {/* Minimal Floating Theater Top Bar (auto-hides during active playback) */}
        {isTheaterMode && (
          <div
            data-testid="theater-top-bar"
            onMouseEnter={() => setTheaterControlsHovered(true)}
            onMouseLeave={() => setTheaterControlsHovered(false)}
            onFocusCapture={() => setTheaterControlFocused(true)}
            onBlurCapture={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setTheaterControlFocused(false);
              }
            }}
            className={`absolute top-0 left-0 right-0 z-30 flex items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-gradient-to-b from-[#090807]/95 via-[#090807]/72 to-transparent transition-opacity duration-300 ${
              theaterChromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <div className="flex items-baseline gap-3 min-w-0">
              <span className="px-2 py-0.5 bg-[#e6a829] text-[#141311] border border-[#141311] font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] shrink-0">
                Theater
              </span>
              <span className="font-display italic text-[16px] sm:text-[18px] text-[#f3ecdc] truncate">
                {film.screenplay.title}
              </span>
              <span className="hidden md:inline font-mono text-[11px] text-[#e6a829]/85 shrink-0">
                {film.meta.fullName} · {film.meta.commitSha.slice(0, 7)}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  exitFullscreenIfActive();
                  setSelectedGraphNodeId(null);
                  setShowExportMenu(false);
                  setShowCaptionMenu(false);
                  setShowManifest(false);
                  setShowAsk(false);
                  setShowChapters(true);
                }}
                aria-label="Open chapters"
                className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#f3ecdc]/90 border border-[#f3ecdc]/28 bg-[#141311]/70 hover:bg-[#134179] hover:border-[#134179] transition-colors cursor-pointer whitespace-nowrap"
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                Chapters
              </button>
              <button
                type="button"
                onClick={toggleTheaterMode}
                aria-label="Exit theater mode"
                className="flex items-center gap-1.5 px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] bg-[#f3ecdc] text-[#141311] border border-[#141311] hover:bg-[#e6a829] transition-colors cursor-pointer whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                Exit theater
              </button>
            </div>
          </div>
        )}

        {/* Top Screening Header (hidden in Theater Mode) */}
        <header
          className={
            isTheaterMode
              ? 'hidden'
              : 'flex items-center justify-between gap-4 border-b-[3px] border-[#f3ecdc]/22 pb-3 flex-wrap'
          }
        >
          <div className="flex items-baseline gap-4 min-w-0">
            <button
              type="button"
              onClick={() => {
                stopAllAudio();
                onExit();
              }}
              className="font-poster text-[19px] sm:text-[23px] leading-none tracking-[0.04em] px-2.5 py-1.5 bg-[#f3ecdc] text-[#b83227] border-2 border-[#141311] zine-shadow-xs hover:bg-[#e6a829] hover:text-[#141311] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              CODE TO REEL
            </button>
            <span className="font-display italic text-[20px] text-[#f3ecdc]/90 truncate">
              {film.screenplay.title}
            </span>
          </div>

          <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[#f3ecdc] shrink-0">
            <span className="hidden sm:inline font-mono font-medium tracking-[0.04em] text-[#e6a829] normal-case mr-2">
              {film.meta.fullName} · {film.meta.commitSha.slice(0, 7)}
            </span>
            <button
              type="button"
              onClick={() => {
                exitFullscreenIfActive();
                setSelectedGraphNodeId(null);
                setShowExportMenu(false);
                setShowCaptionMenu(false);
                setShowManifest(false);
                setShowAsk(false);
                setShowChapters(true);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 border border-[#f3ecdc]/30 hover:bg-[#134179] hover:border-[#134179] transition-colors cursor-pointer whitespace-nowrap"
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
              Chapters
            </button>
            <button
              type="button"
              onClick={() => {
                exitFullscreenIfActive();
                setSelectedGraphNodeId(null);
                setShowExportMenu(false);
                setShowCaptionMenu(false);
                setShowChapters(false);
                setShowAsk(false);
                setManifestInitialTab('included');
                setShowManifest(true);
              }}
              className="px-2.5 py-1.5 border border-[#f3ecdc]/30 hover:bg-[#0e7a4d] hover:border-[#0e7a4d] transition-colors cursor-pointer whitespace-nowrap"
            >
              Manifest
            </button>
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={showExportMenu}
                onClick={() => {
                  setShowCaptionMenu(false);
                  setShowExportMenu((v) => !v);
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#e6a829] text-[#141311] border-2 border-[#141311] zine-shadow-xs hover:bg-[#f3ecdc] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                {exportingHtml ? 'Exporting…' : 'Export'}
              </button>
              {showExportMenu && (
                <div
                  role="menu"
                  aria-label="Export options"
                  className="absolute right-0 top-10 z-40 w-60 bg-[#f5efe1] text-[#141311] border-2 border-[#141311] zine-shadow py-1.5 flex flex-col text-left"
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="export-video-menuitem"
                    onClick={handleOpenVideoExport}
                    className="flex items-center justify-between gap-2 px-4 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#b83227] hover:bg-[#141311] hover:text-[#e6a829] cursor-pointer text-left transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Record Video
                    </span>
                    <span className="font-mono text-[9.5px] opacity-80">WebM</span>
                  </button>
                  <div className="my-1 border-t-2 border-[#141311]/15" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      import('../lib/exportHtml').then(({ downloadScreenplayJson }) => {
                        downloadScreenplayJson(film);
                      });
                      setShowExportMenu(false);
                    }}
                    className="px-4 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#141311] hover:bg-[#e6a829] cursor-pointer text-left"
                  >
                    Screenplay JSON
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={exportingHtml}
                    onClick={() => {
                      setShowExportMenu(false);
                      setExportingHtml(true);
                      import('../lib/exportHtml')
                        .then(({ downloadStandaloneHtml }) =>
                          downloadStandaloneHtml(film, captionStyle),
                        )
                        .catch(() => {
                          setAudioHint('Could not bundle offline HTML export.');
                        })
                        .finally(() => setExportingHtml(false));
                    }}
                    className="px-4 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#141311] hover:bg-[#e6a829] disabled:opacity-45 cursor-pointer text-left"
                  >
                    Standalone HTML Film
                  </button>
                  <div className="my-1 border-t-2 border-[#141311]/15" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      downloadSrtCaptions(film);
                      setShowExportMenu(false);
                    }}
                    className="px-4 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#141311] hover:bg-[#e6a829] cursor-pointer text-left"
                  >
                    SRT Captions
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      downloadMarkdownNotes(film);
                      setShowExportMenu(false);
                    }}
                    className="px-4 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#141311] hover:bg-[#e6a829] cursor-pointer text-left"
                  >
                    Markdown Notes
                  </button>
                  <div className="my-1 border-t-2 border-[#141311]/15" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleCopyShareLink}
                    className="flex items-center gap-2 px-4 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#b83227] hover:bg-[#141311] hover:text-[#e6a829] cursor-pointer text-left transition-colors"
                  >
                    {linkCopied ? (
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {linkCopied ? 'Link copied' : 'Copy link'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Letterboxed Cinema Frame (2.39:1 desktop, 16:9 mobile) */}
        <div
          ref={stageRef}
          data-testid="reel-stage"
          data-playing={isPlaying ? 'true' : 'false'}
          data-scene-index={located.segmentIndex}
          onClick={(e) => {
            if (globalTime === 0 && !isPlaying) return;
            if (isEnded) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest('button, a, input, textarea, [role="dialog"]')) return;
            togglePlay();
          }}
          className={`relative w-full paper-cream text-[#141311] overflow-hidden flex items-center justify-center ${
            isTheaterMode
              ? 'film-aspect-theater border-y-2 sm:border-2 border-[#f3ecdc]/28 shadow-[0_24px_80px_rgba(0,0,0,0.85)]'
              : 'film-aspect border-[3px] border-[#f3ecdc] zine-shadow-marigold'
          } ${
            globalTime > 0 && !isEnded ? 'cursor-pointer' : ''
          }`}
        >
          {/* Subtle aged-paper edge vignette */}
          <div className="pointer-events-none absolute inset-0 z-10 stage-vignette" />

          {activeScene && (
            <SceneStage
              scene={activeScene}
              sceneIndex={located.segmentIndex}
              totalScenes={scenes.length}
              filmTitle={film.screenplay.title}
              filmLogline={film.screenplay.logline}
              repoFullName={film.meta.fullName}
              repoMeta={{
                owner: film.meta.owner,
                repo: film.meta.repo,
                commitSha: film.meta.commitSha,
              }}
              progress={sceneProgress}
              isPlaying={isPlaying}
              stats={film.stats}
              commits={film.commits}
              availableSceneTypes={availableSceneTypes}
              selectedGraphNodeId={selectedGraphNodeId}
              onSelectGraphNode={(nodeId) => {
                if (nodeId) {
                  setShowCaptionMenu(false);
                  setShowExportMenu(false);
                  setShowChapters(false);
                  setShowAsk(false);
                  setShowManifest(false);
                }
                setSelectedGraphNodeId(nodeId);
              }}
              onOpenManifest={(tab) => {
                exitFullscreenIfActive();
                setSelectedGraphNodeId(null);
                setShowCaptionMenu(false);
                setShowExportMenu(false);
                setShowChapters(false);
                setShowAsk(false);
                setManifestInitialTab(tab ?? 'included');
                setShowManifest(true);
              }}
              onJumpToSceneType={(type) => {
                const idx = scenes.findIndex((s) => s.visual.type === type);
                if (idx >= 0 && timeline.segments[idx]) {
                  jumpToTime(timeline.segments[idx].startTime);
                }
              }}
              flaggedGotchas={flaggedGotchas}
              onToggleFlagGotcha={handleToggleGotchaFlag}
              onAskAbout={handleAskAbout}
            />
          )}

          {/* Scene progress bar at bottom edge */}
          {(globalTime > 0 || isPlaying) && !isEnded && (
            <div className="pointer-events-none absolute left-0 right-0 bottom-0 z-20 h-[4px] bg-[#141311]/15">
              <div
                className="h-full bg-[#b83227]"
                style={{ width: `${Math.min(100, Math.max(0, sceneProgress * 100))}%` }}
              />
            </div>
          )}

          {/* Click-to-start bold print-poster curtain before first play */}
          {!isPlaying && globalTime === 0 && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center paper-cream text-[#141311] px-4 sm:px-6 py-3 text-center overflow-hidden gap-3 sm:gap-4 border-[4px] border-[#141311]">
              {/* Corner poster tape accents */}
              <span
                aria-hidden="true"
                className="hidden sm:block pointer-events-none absolute left-5 top-4 px-2.5 py-1 bg-[#134179] text-[#f5efe1] border-2 border-[#141311] zine-shadow-xs font-mono font-bold text-[9.5px] uppercase tracking-[0.18em] -rotate-2"
              >
                Feature Reel
              </span>
              <span
                aria-hidden="true"
                className="hidden sm:block pointer-events-none absolute right-5 bottom-4 px-2.5 py-1 bg-[#0e7a4d] text-[#f5efe1] border-2 border-[#141311] zine-shadow-xs font-mono font-bold text-[9.5px] uppercase tracking-[0.18em] rotate-2 tabular-nums"
              >
                {scenes.length} Chapters · {formatTimecode(timeline.totalDuration)}
              </span>

              <button
                type="button"
                onClick={() => {
                  setResumeCandidate(null);
                  togglePlay();
                }}
                aria-label="Begin film playback"
                className="relative flex flex-col items-center justify-center cursor-pointer group focus-visible:outline-2 focus-visible:outline-[#b83227] max-w-3xl"
              >
                <span className="inline-block px-2.5 py-0.5 bg-[#e6a829] text-[#141311] border-2 border-[#141311] zine-shadow-xs font-mono text-[10px] font-bold uppercase tracking-[0.18em] mb-2 sm:mb-3">
                  {film.meta.fullName} · {film.meta.commitSha.slice(0, 7)}
                </span>
                <span className="font-poster uppercase text-[32px] sm:text-[58px] md:text-[68px] leading-[0.94] tracking-[0.02em] text-[#141311] text-balance mb-3.5 sm:mb-5">
                  {film.screenplay.title}
                </span>
                <span className="flex items-center gap-2 sm:gap-2.5 px-5 sm:px-7 py-2.5 sm:py-3 bg-[#b83227] text-[#f5efe1] border-2 border-[#141311] zine-shadow-sm group-hover:bg-[#141311] group-hover:text-[#e6a829] group-active:translate-x-[2px] group-active:translate-y-[2px] group-active:shadow-none text-[11px] sm:text-[12px] font-bold uppercase tracking-[0.18em] transition-all">
                  <Play className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true" />
                  Play film
                </span>
              </button>
              {resumeCandidate && (
                <div
                  data-testid="resume-playback-bar"
                  className="flex flex-wrap items-center justify-center gap-3 px-3 py-1.5 bg-[#f5efe1] border-2 border-[#141311] zine-shadow-xs text-[11px] font-mono text-[#141311]"
                >
                  <span className="tabular-nums">
                    Saved at Ch {String(resumeCandidate.chapterIndex + 1).padStart(2, '0')} · {formatTimecode(resumeCandidate.timeSeconds)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const target = resumeCandidate.timeSeconds;
                      setResumeCandidate(null);
                      const loc = locateTimeInTimeline(timeline, target);
                      globalTimeRef.current = target;
                      setGlobalTime(target);
                      isPlayingRef.current = true;
                      setIsPlaying(true);
                      playSceneAudio(loc.segmentIndex, loc.sceneTime);
                    }}
                    className="font-bold uppercase tracking-[0.14em] text-[#b83227] hover:underline underline-offset-4 cursor-pointer"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      saveFilmResumePoint(film.cacheKey, 0, 0);
                      setResumeCandidate(null);
                    }}
                    className="uppercase tracking-[0.14em] text-[#5c574d] hover:text-[#141311] cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Closing credits / replay poster slate */}
          {isEnded && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center paper-red text-[#f5efe1] px-4 sm:px-6 py-3 text-center overflow-hidden border-[4px] border-[#141311]">
              <span className="inline-block px-2.5 py-0.5 bg-[#e6a829] text-[#141311] border-2 border-[#141311] zine-shadow-xs font-mono text-[10px] font-bold uppercase tracking-[0.2em] mb-2 sm:mb-3">
                Fin · {film.meta.fullName} · {film.meta.commitSha.slice(0, 7)}
              </span>
              <h2 className="font-poster uppercase text-[32px] sm:text-[58px] leading-[0.95] text-[#f5efe1] text-balance mb-1.5 sm:mb-2" style={{ textShadow: '3px 3px 0 #141311' }}>
                {film.screenplay.title}
              </h2>
              <p className="font-mono text-[11px] sm:text-[12px] uppercase tracking-[0.16em] text-[#f5efe1]/90 mb-4 sm:mb-6 max-w-lg tabular-nums">
                {scenes.length} chapters · {formatTimecode(timeline.totalDuration)}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={handleReplay}
                  className="flex items-center gap-1.5 sm:gap-2 px-5 sm:px-6 py-2.5 bg-[#e6a829] text-[#141311] border-2 border-[#141311] zine-shadow-sm hover:bg-[#f5efe1] text-[10.5px] sm:text-[11.5px] font-bold uppercase tracking-[0.16em] cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Replay film
                </button>
                <button
                  type="button"
                  onClick={handleOpenVideoExport}
                  className="flex items-center gap-1.5 px-4 sm:px-5 py-2.5 bg-[#f5efe1] text-[#141311] border-2 border-[#141311] zine-shadow-sm hover:bg-[#141311] hover:text-[#e6a829] text-[10.5px] sm:text-[11.5px] font-bold uppercase tracking-[0.14em] cursor-pointer transition-colors"
                >
                  <Film className="w-3.5 h-3.5" aria-hidden="true" />
                  Export WebM
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exitFullscreenIfActive();
                    setSelectedGraphNodeId(null);
                    setShowCaptionMenu(false);
                    setShowExportMenu(false);
                    setShowChapters(false);
                    setShowAsk(false);
                    setManifestInitialTab('included');
                    setShowManifest(true);
                  }}
                  className="px-4 sm:px-5 py-2.5 bg-[#f5efe1] text-[#141311] border-2 border-[#141311] zine-shadow-sm hover:bg-[#141311] hover:text-[#f5efe1] text-[10.5px] sm:text-[11.5px] font-bold uppercase tracking-[0.14em] cursor-pointer transition-colors"
                >
                  Inspect manifest
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopAllAudio();
                    onExit();
                  }}
                  className="px-3 sm:px-5 py-2.5 text-[#f5efe1] underline underline-offset-4 hover:text-[#e6a829] text-[10.5px] sm:text-[11.5px] font-bold uppercase tracking-[0.14em] cursor-pointer"
                >
                  Screening room
                </button>
              </div>
            </div>
          )}

          {/* Synced Animated Sentence Captions (desktop overlay: standard or letterbox cinema) */}
          {showCaptions && activeCaption && (globalTime > 0 || isPlaying) && !isEnded && (
            <div
              data-testid="desktop-caption-overlay"
              data-caption-format={captionStyle.format}
              data-caption-contrast={captionStyle.contrast}
              data-caption-size={captionStyle.size}
              data-caption-font={captionStyle.fontFamily}
              data-caption-color={captionStyle.customColor ?? captionStyle.colorScheme}
              data-caption-high-contrast={captionStyle.highContrastMode ? 'true' : 'false'}
              className={captionPresentation.desktopWrapperClass}
              style={
                captionStyle.format === 'cinema'
                  ? {
                      backgroundColor: captionPresentation.desktopTextStyle.backgroundColor,
                      borderTopColor: captionPresentation.desktopTextStyle.borderTopColor,
                    }
                  : undefined
              }
            >
              <p
                key={`${located.segmentIndex}-${activeCaption.startSeconds}`}
                className={`caption-cue-enter ${captionPresentation.desktopTextClass}`}
                style={
                  captionStyle.format === 'cinema'
                    ? {
                        color: captionPresentation.colorHex,
                        fontFamily: captionPresentation.desktopTextStyle.fontFamily,
                        fontWeight: captionPresentation.desktopTextStyle.fontWeight,
                        letterSpacing: captionPresentation.desktopTextStyle.letterSpacing,
                        textTransform: captionPresentation.desktopTextStyle.textTransform,
                        textShadow: captionPresentation.desktopTextStyle.textShadow,
                      }
                    : captionPresentation.desktopTextStyle
                }
              >
                {activeCaption.text}
              </p>
            </div>
          )}
        </div>

        {/* Mobile Synced Animated Caption Strip (unobstructed beneath 16:9 frame) */}
        {showCaptions && activeCaption && (globalTime > 0 || isPlaying) && !isEnded && (
          <div
            data-testid="mobile-caption-strip"
            data-caption-format={captionStyle.format}
            data-caption-font={captionStyle.fontFamily}
            data-caption-color={captionStyle.customColor ?? captionStyle.colorScheme}
            data-caption-high-contrast={captionStyle.highContrastMode ? 'true' : 'false'}
            className={captionPresentation.mobileWrapperClass}
            style={
              captionStyle.format === 'cinema'
                ? { backgroundColor: captionPresentation.mobileTextStyle.backgroundColor }
                : undefined
            }
          >
            <p
              key={`${located.segmentIndex}-${activeCaption.startSeconds}`}
              className={`caption-cue-enter ${captionPresentation.mobileTextClass}`}
              style={
                captionStyle.format === 'cinema'
                  ? {
                      color: captionPresentation.colorHex,
                      fontFamily: captionPresentation.mobileTextStyle.fontFamily,
                      fontWeight: captionPresentation.mobileTextStyle.fontWeight,
                      letterSpacing: captionPresentation.mobileTextStyle.letterSpacing,
                      textTransform: captionPresentation.mobileTextStyle.textTransform,
                      textShadow: captionPresentation.mobileTextStyle.textShadow,
                    }
                  : captionPresentation.mobileTextStyle
              }
            >
              {activeCaption.text}
            </p>
          </div>
        )}

        {/* Scrubber & Controls Beneath Frame (floating bottom bar in Theater Mode) */}
        <div
          data-testid="player-controls-bar"
          onMouseEnter={isTheaterMode ? () => setTheaterControlsHovered(true) : undefined}
          onMouseLeave={isTheaterMode ? () => setTheaterControlsHovered(false) : undefined}
          onFocusCapture={isTheaterMode ? () => setTheaterControlFocused(true) : undefined}
          onBlurCapture={
            isTheaterMode
              ? (e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setTheaterControlFocused(false);
                  }
                }
              : undefined
          }
          className={
            isTheaterMode
              ? `absolute bottom-0 left-0 right-0 z-30 flex flex-col gap-2.5 px-4 sm:px-6 pt-6 pb-3 bg-gradient-to-t from-[#090807]/96 via-[#090807]/86 to-transparent transition-opacity duration-300 ${
                  theaterChromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`
              : 'flex flex-col gap-3 pt-1'
          }
        >
          {/* Hairline Scrubber with Chapter Markers & Hover Preview */}
          <div
            className="relative h-5 flex items-center"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              const time = ratio * timeline.totalDuration;
              const loc = locateTimeInTimeline(timeline, time);
              const seg = timeline.segments[loc.segmentIndex];
              if (seg) {
                setHoverPreview({
                  pct: ratio * 100,
                  time,
                  chapterNum: loc.segmentIndex + 1,
                  chapterTitle: seg.chapterTitle,
                });
              }
            }}
            onMouseLeave={() => setHoverPreview(null)}
          >
            {hoverPreview && (
              <div
                className="pointer-events-none absolute bottom-7 z-30 -translate-x-1/2 whitespace-nowrap bg-[#f5efe1] text-[#141311] border-2 border-[#141311] zine-shadow-xs px-2.5 py-1 text-[11px]"
                style={{ left: `${Math.min(88, Math.max(12, hoverPreview.pct))}%` }}
              >
                <span className="font-mono font-bold text-[#b83227] tabular-nums mr-2">
                  {formatTimecode(hoverPreview.time)}
                </span>
                <span className="text-[#5c574d] font-mono text-[10px] mr-1.5 tabular-nums">
                  {String(hoverPreview.chapterNum).padStart(2, '0')}
                </span>
                <span className="font-display font-bold text-[13px] leading-none">
                  {hoverPreview.chapterTitle}
                </span>
              </div>
            )}
            <div className="w-full h-[4px] bg-[#f3ecdc]/22 relative">
              <div
                className="h-[4px] bg-[#e6a829]"
                style={{ width: `${pct}%` }}
              />
              {timeline.segments.map((seg) => (
                <div
                  key={seg.sceneId}
                  title={seg.chapterTitle}
                  className="absolute top-[-3px] w-[2px] h-[10px] bg-[#f3ecdc]/65 pointer-events-none"
                  style={{ left: `${timeline.totalDuration > 0 ? (seg.startTime / timeline.totalDuration) * 100 : 0}%` }}
                />
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={timeline.totalDuration}
              step={0.1}
              value={located.clampedGlobal}
              onChange={(e) => jumpToTime(Number.parseFloat(e.target.value) || 0)}
              aria-label="Timeline scrubber"
              className="reel-scrubber absolute inset-0 w-full h-full"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Transport */}
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => jumpChapter(-1)}
                aria-label="Previous chapter"
                className="p-2 text-[#a69f90] hover:text-[#f3ecdc] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause film' : 'Play film'}
                className="flex items-center gap-2 px-5 py-2 bg-[#b83227] text-[#f5efe1] border-2 border-[#141311] zine-shadow-xs text-[11.5px] font-bold uppercase tracking-[0.16em] hover:bg-[#e6a829] hover:text-[#141311] cursor-pointer whitespace-nowrap transition-colors"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true" />
                    Play
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => jumpChapter(1)}
                aria-label="Next chapter"
                className="p-2 text-[#a69f90] hover:text-[#f3ecdc] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <span className="font-mono font-semibold text-[11.5px] text-[#f3ecdc]/85 tabular-nums ml-1 whitespace-nowrap">
                {formatTimecode(located.clampedGlobal)} / {formatTimecode(timeline.totalDuration)}
              </span>
            </div>

            {/* Utility Controls */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setSpeedIndex((i) => (i + 1) % SPEEDS.length)}
                aria-label="Change playback speed"
                className="px-2 sm:px-2.5 py-1.5 border border-[#f3ecdc]/30 hover:border-[#e6a829] hover:text-[#e6a829] font-mono font-semibold text-[11px] text-[#f3ecdc] cursor-pointer tabular-nums whitespace-nowrap"
              >
                {speed}x
              </button>

              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={isMuted ? 'Unmute narration' : 'Mute narration'}
                aria-pressed={isMuted}
                className={`p-1.5 sm:p-2 border transition-colors cursor-pointer ${
                  isMuted
                    ? 'bg-[#b83227] border-[#b83227] text-[#f5efe1]'
                    : 'border-[#f3ecdc]/30 text-[#f3ecdc]/80 hover:border-[#e6a829] hover:text-[#e6a829]'
                }`}
              >
                {isMuted ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>

              <div className="flex items-center">
                <button
                  type="button"
                  onClick={() => setShowCaptions((v) => !v)}
                  aria-label={showCaptions ? 'Hide captions' : 'Show captions'}
                  aria-pressed={showCaptions}
                  className={`h-[32px] sm:h-[34px] px-1.5 sm:px-2 flex items-center justify-center border transition-colors cursor-pointer ${
                    showCaptions
                      ? 'bg-[#e6a829] border-[#e6a829] text-[#141311]'
                      : 'border-[#f3ecdc]/30 text-[#f3ecdc]/80 hover:text-[#f3ecdc]'
                  }`}
                >
                  <Subtitles className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exitFullscreenIfActive();
                    setSelectedGraphNodeId(null);
                    setShowExportMenu(false);
                    setShowChapters(false);
                    setShowAsk(false);
                    setShowManifest(false);
                    setShowCaptionMenu((v) => !v);
                  }}
                  aria-label="Subtitle style settings"
                  aria-expanded={showCaptionMenu}
                  className={`h-[32px] sm:h-[34px] px-1.5 sm:px-2.5 flex items-center justify-center gap-1.5 border border-l-0 transition-colors cursor-pointer text-[10.5px] font-bold uppercase tracking-[0.1em] ${
                    showCaptionMenu
                      ? 'border-[#e6a829] text-[#e6a829] bg-[#f3ecdc]/10'
                      : 'border-[#f3ecdc]/30 text-[#f3ecdc]/80 hover:border-[#e6a829] hover:text-[#e6a829]'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Style</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleOpenAsk}
                className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 bg-[#58498e] text-[#f5efe1] border-2 border-[#141311] zine-shadow-xs hover:bg-[#e6a829] hover:text-[#141311] text-[10.5px] sm:text-[11px] font-bold uppercase tracking-[0.11em] sm:tracking-[0.14em] transition-colors cursor-pointer whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                Ask the director
              </button>

              <button
                type="button"
                onClick={toggleTheaterMode}
                aria-label={isTheaterMode ? 'Exit theater mode' : 'Enter theater mode'}
                aria-pressed={isTheaterMode}
                title={isTheaterMode ? 'Exit theater mode (T)' : 'Theater mode (T)'}
                className={`h-[32px] sm:h-[34px] px-1.5 sm:px-2.5 flex items-center justify-center gap-1.5 border transition-colors cursor-pointer text-[10.5px] font-bold uppercase tracking-[0.1em] whitespace-nowrap ${
                  isTheaterMode
                    ? 'bg-[#e6a829] border-[#e6a829] text-[#141311] hover:bg-[#f3ecdc] hover:border-[#f3ecdc]'
                    : 'border-[#f3ecdc]/30 text-[#f3ecdc]/85 hover:border-[#e6a829] hover:text-[#e6a829]'
                }`}
              >
                <RectangleHorizontal className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Theater</span>
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                className="p-1.5 sm:p-2 border border-[#f3ecdc]/30 text-[#f3ecdc]/80 hover:border-[#e6a829] hover:text-[#e6a829] cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Quiet Footer Strip: Voice mode (+ Web Speech picker) + Keyboard shortcuts (hidden in Theater Mode) */}
          <div
            className={
              isTheaterMode
                ? 'hidden'
                : 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[11px] text-[#a69f90] border-t-2 border-[#f3ecdc]/14 pt-2.5'
            }
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
              <span>
                {film.audioMode === 'gemini'
                  ? `Narration: ${film.voiceLabel}`
                  : 'Narration: Web Speech'}
                {audioHint ? ` — ${audioHint}` : ''}
              </span>
              {film.audioMode === 'webspeech' && (
                <label className="inline-flex items-center gap-1.5 text-[10.5px] text-[#a69f90]">
                  <span className="uppercase tracking-[0.14em] text-[#a69f90]/85 font-mono font-bold">Voice</span>
                  <select
                    aria-label="Web Speech narration voice"
                    value={selectedVoiceUri}
                    disabled={speechVoices.length === 0}
                    onChange={(e) => {
                      const nextUri = e.target.value;
                      selectedVoiceUriRef.current = nextUri;
                      setSelectedVoiceUri(nextUri);
                      if (isPlayingRef.current && !isMutedRef.current) {
                        const loc = locateTimeInTimeline(timeline, globalTime);
                        playSceneAudio(loc.segmentIndex, loc.sceneTime);
                      }
                    }}
                    className="bg-[#1b1a17] border-2 border-[#f3ecdc]/28 focus:border-[#e6a829] focus:outline-none px-2 py-0.5 text-[11px] text-[#f3ecdc] max-w-[210px] truncate cursor-pointer disabled:opacity-50"
                  >
                    {speechVoices.length === 0 ? (
                      <option value="">Browser default</option>
                    ) : (
                      speechVoices.map((v) => (
                        <option key={v.voiceURI} value={v.voiceURI}>
                          {v.name} ({v.lang})
                        </option>
                      ))
                    )}
                  </select>
                </label>
              )}
              {onSwitchCutLength && (
                <div className="inline-flex items-center gap-1.5 text-[10px] font-mono">
                  <span className="uppercase tracking-[0.14em] text-[#a69f90]/85 font-bold">Cut</span>
                  <div className="inline-flex border-2 border-[#f3ecdc]/26" role="group" aria-label="Switch cut length">
                    {FILM_LENGTH_PRESETS.map((preset, idx) => {
                      const activeCut = (film.lengthPreset ?? 'standard') === preset.key;
                      const staged = stagedCutPreset === preset.key;
                      return (
                        <button
                          key={preset.key}
                          type="button"
                          aria-pressed={activeCut}
                          onClick={() => {
                            if (activeCut) {
                              setStagedCutPreset(null);
                              return;
                            }
                            setStagedCutPreset((prev) => (prev === preset.key ? null : preset.key));
                          }}
                          className={`px-2 py-0.5 font-bold uppercase tracking-[0.06em] transition-colors cursor-pointer ${
                            idx > 0 ? 'border-l border-[#f3ecdc]/24' : ''
                          } ${
                            activeCut
                              ? 'bg-[#e6a829] text-[#141311]'
                              : staged
                                ? 'bg-[#f3ecdc]/20 text-[#f3ecdc]'
                                : 'text-[#a69f90] hover:text-[#f3ecdc]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  {stagedCutPreset && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = stagedCutPreset;
                        setStagedCutPreset(null);
                        stopAllAudio();
                        onSwitchCutLength(target);
                      }}
                      className="px-2.5 py-0.5 bg-[#b83227] text-[#f5efe1] border border-[#f3ecdc] uppercase tracking-[0.1em] font-bold hover:bg-[#e6a829] hover:text-[#141311] cursor-pointer"
                    >
                      Roll {stagedCutPreset}
                    </button>
                  )}
                </div>
              )}
            </div>
            <span className="hidden md:inline font-mono text-[10px] tracking-[0.08em] text-[#a69f90]">
              Space play · ← → ch · M index · V mute · C captions · T theater · F fullscreen
            </span>
          </div>
        </div>
      </div>

      {showChapters && (
        <ChaptersDrawer
          filmTitle={film.screenplay.title}
          segments={timeline.segments}
          scenes={scenes}
          activeIndex={located.segmentIndex}
          onSelectChapter={(idx) => {
            const seg = timeline.segments[idx];
            if (seg) jumpToTime(seg.startTime);
            setShowChapters(false);
          }}
          onClose={() => setShowChapters(false)}
        />
      )}

      {showAsk && (
        <AskDirector
          film={film}
          initialQuestion={pendingAskQuestion}
          onConsumeInitialQuestion={handleConsumeInitialQuestion}
          onClose={() => setShowAsk(false)}
          onResume={handleResumeFromAsk}
          onJumpToChapter={(idx) => {
            const seg = timeline.segments[idx];
            if (seg) jumpToTime(seg.startTime);
          }}
        />
      )}

      {showManifest && (
        <ManifestDrawer
          key={manifestInitialTab}
          meta={film.meta}
          stats={film.stats}
          manifest={film.manifest}
          edges={film.edges}
          validation={film.validation}
          initialTab={manifestInitialTab}
          onClose={() => setShowManifest(false)}
        />
      )}

      {activeGraphSelection && (
        <GraphNodePopover
          data={activeGraphSelection}
          sceneIndex={located.segmentIndex}
          scenes={scenes}
          manifest={film.manifest}
          edges={film.edges}
          packedFilesMap={packedFilesMap}
          onJumpToChapter={(idx) => {
            const seg = timeline.segments[idx];
            if (seg) jumpToTime(seg.startTime);
          }}
          onClose={() => setSelectedGraphNodeId(null)}
        />
      )}

      {showCaptionMenu && (
        <CaptionStyleMenu
          value={captionStyle}
          sampleText={activeCaption?.text}
          onChange={handleCaptionStyleChange}
          onClose={() => setShowCaptionMenu(false)}
        />
      )}

      {showVideoExport && (
        <Suspense fallback={null}>
          <VideoExportModal
            film={film}
            timeline={timeline}
            activeChapterIndex={located.segmentIndex}
            initialShowCaptions={showCaptions}
            captionStyle={captionStyle}
            onClose={() => setShowVideoExport(false)}
          />
        </Suspense>
      )}
    </main>
  );
}
