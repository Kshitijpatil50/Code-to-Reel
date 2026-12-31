import type { CommitSummary, ComputedStats, ScreenplayScene } from '../../../shared/types';
import { clamp01, segmentProgress } from '../../lib/timeline';
import { ArchitectureScene } from './ArchitectureScene';
import { CodeFocusScene } from './CodeFocusScene';
import { DependencyMapScene } from './DependencyMapScene';
import { FileTreeScene } from './FileTreeScene';
import { GotchasScene } from './GotchasScene';
import { RequestFlowScene } from './RequestFlowScene';
import { StatsScene } from './StatsScene';
import { TextFallbackScene } from './TextFallbackScene';
import { TimelineScene } from './TimelineScene';

interface SceneStageProps {
  scene: ScreenplayScene;
  sceneIndex: number;
  totalScenes: number;
  filmTitle: string;
  filmLogline: string;
  repoFullName: string;
  repoMeta?: {
    owner: string;
    repo: string;
    commitSha: string;
  };
  progress: number;
  isPlaying?: boolean;
  stats: ComputedStats;
  commits?: ReadonlyArray<CommitSummary>;
  selectedGraphNodeId?: string | null;
  onSelectGraphNode?: (nodeId: string | null) => void;
  onOpenManifest?: (tab?: 'included' | 'edges') => void;
  availableSceneTypes?: ReadonlySet<string>;
  onJumpToSceneType?: (type: 'timeline' | 'dependency_map' | 'file_tree') => void;
  flaggedGotchas?: string[];
  onToggleFlagGotcha?: (title: string) => void;
  onAskAbout?: (question: string) => void;
}

const SCENE_ACCENTS: Record<
  ScreenplayScene['visual']['type'],
  { bg: string; fg: string; band: string; cardText: string; kickerBg: string; kickerFg: string }
> = {
  architecture: {
    bg: '#134179',
    fg: '#f5efe1',
    band: '#134179',
    cardText: '#f5efe1',
    kickerBg: '#e6a829',
    kickerFg: '#141311',
  },
  dependency_map: {
    bg: '#134179',
    fg: '#f5efe1',
    band: '#134179',
    cardText: '#f5efe1',
    kickerBg: '#e6a829',
    kickerFg: '#141311',
  },
  code_focus: {
    bg: '#141311',
    fg: '#e6a829',
    band: '#1f1e1c',
    cardText: '#f5efe1',
    kickerBg: '#b83227',
    kickerFg: '#f5efe1',
  },
  file_tree: {
    bg: '#0e7a4d',
    fg: '#f5efe1',
    band: '#0e7a4d',
    cardText: '#f5efe1',
    kickerBg: '#e6a829',
    kickerFg: '#141311',
  },
  stats: {
    bg: '#0e7a4d',
    fg: '#f5efe1',
    band: '#0e7a4d',
    cardText: '#f5efe1',
    kickerBg: '#e6a829',
    kickerFg: '#141311',
  },
  request_flow: {
    bg: '#d96d27',
    fg: '#f5efe1',
    band: '#d96d27',
    cardText: '#f5efe1',
    kickerBg: '#141311',
    kickerFg: '#f5efe1',
  },
  timeline: {
    bg: '#e6a829',
    fg: '#141311',
    band: '#e6a829',
    cardText: '#141311',
    kickerBg: '#141311',
    kickerFg: '#f5efe1',
  },
  gotchas: {
    bg: '#b83227',
    fg: '#f5efe1',
    band: '#b83227',
    cardText: '#f5efe1',
    kickerBg: '#e6a829',
    kickerFg: '#141311',
  },
  text_fallback: {
    bg: '#58498e',
    fg: '#f5efe1',
    band: '#58498e',
    cardText: '#f5efe1',
    kickerBg: '#e6a829',
    kickerFg: '#141311',
  },
};

function SparkleAccent({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" className={className}>
      <path
        d="M18 2L22.2 13.8L34 18L22.2 22.2L18 34L13.8 22.2L2 18L13.8 13.8L18 2Z"
        fill="#e6a829"
        stroke="#141311"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SceneStage({
  scene,
  sceneIndex,
  totalScenes,
  filmTitle,
  filmLogline,
  repoFullName,
  repoMeta,
  progress,
  isPlaying = false,
  stats,
  commits = [],
  selectedGraphNodeId = null,
  onSelectGraphNode,
  onOpenManifest,
  availableSceneTypes,
  onJumpToSceneType,
  flaggedGotchas,
  onToggleFlagGotcha,
  onAskAbout,
}: SceneStageProps) {
  const p = clamp01(progress);
  const accent = SCENE_ACCENTS[scene.visual.type];

  // Keep print-poster scenes crisp at full opacity on entry; gently fade only at scene exit
  const exitOpacity = p > 0.96 ? 1 - (p - 0.96) / 0.04 : 1;
  const stageOpacity = Math.max(0.85, exitOpacity);

  // Opening film title card on very first ~14% of Scene 1
  const showOpeningCard = sceneIndex === 0 && p < 0.16;
  const openingOpacity =
    sceneIndex === 0
      ? p < 0.11
        ? segmentProgress(p, 0, 0.04)
        : Math.max(0, 1 - (p - 0.11) / 0.05)
      : 0;

  // Brief chapter transition title card between scenes during active playback
  const showChapterCard = isPlaying && sceneIndex > 0 && p > 0 && p < 0.12;
  const chapterCardOpacity = showChapterCard
    ? p < 0.025
      ? segmentProgress(p, 0, 0.025)
      : p > 0.08
        ? Math.max(0, 1 - (p - 0.08) / 0.04)
        : 1
    : 0;

  return (
    <div
      className="relative w-full h-full flex flex-col justify-between px-4 sm:px-7 md:px-10 pt-3 sm:pt-5 pb-3 md:pb-[72px] overflow-hidden text-[#141311]"
      style={{ opacity: stageOpacity }}
    >
      {/* Opening zine-poster documentary title card */}
      {showOpeningCard && (
        <div
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center paper-red px-8 text-center border-[4px] border-[#141311]"
          style={{ opacity: openingOpacity }}
        >
          <SparkleAccent className="hidden sm:block w-8 h-8 absolute left-8 top-6" />
          <SparkleAccent className="hidden sm:block w-7 h-7 absolute right-10 bottom-6" />
          <span className="px-2.5 py-0.5 bg-[#e6a829] text-[#141311] border-2 border-[#141311] zine-shadow-xs text-[10.5px] font-mono font-bold uppercase tracking-[0.2em] mb-3">
            A Code to Reel Documentary · {repoFullName}
          </span>
          <h1
            className="font-poster uppercase text-[38px] sm:text-[58px] md:text-[72px] leading-[0.95] tracking-[0.02em] text-[#f5efe1] text-balance"
            style={{ textShadow: '3px 3px 0 #141311' }}
          >
            {filmTitle}
          </h1>
          <div className="mt-4 h-[4px] w-24 bg-[#141311]" />
          <p className="mt-3.5 font-display italic text-[14px] sm:text-[17px] text-[#f5efe1] max-w-xl leading-relaxed text-balance">
            {filmLogline}
          </p>
        </div>
      )}

      {/* Color-coded chapter transition poster card between scenes */}
      {showChapterCard && (
        <div
          data-testid="chapter-transition-card"
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center px-8 text-center border-[4px] border-[#141311]"
          style={{
            opacity: chapterCardOpacity,
            backgroundColor: accent.band,
            backgroundImage:
              'radial-gradient(rgba(20, 19, 17, 0.1) 1.4px, transparent 1.6px)',
            backgroundSize: '20px 20px',
          }}
        >
          <SparkleAccent className="hidden sm:block w-7 h-7 absolute right-8 top-6" />
          <span
            className="px-2.5 py-0.5 border-2 border-[#141311] zine-shadow-xs text-[10px] font-mono font-bold uppercase tracking-[0.2em] mb-3 tabular-nums"
            style={{ backgroundColor: accent.kickerBg, color: accent.kickerFg }}
          >
            Chapter {String(sceneIndex + 1).padStart(2, '0')} / {String(totalScenes).padStart(2, '0')}
          </span>
          <h2
            className="font-poster uppercase text-[32px] sm:text-[48px] md:text-[58px] leading-[0.98] tracking-[0.02em] text-balance"
            style={{
              color: accent.cardText,
              textShadow: accent.cardText === '#f5efe1' ? '3px 3px 0 #141311' : '2px 2px 0 #f5efe1',
            }}
          >
            {scene.chapterTitle}
          </h2>
          <span
            className="mt-3 px-2 py-0.5 bg-[#f5efe1] text-[#141311] border-2 border-[#141311] zine-shadow-xs text-[10px] font-mono font-bold uppercase tracking-[0.18em]"
          >
            {scene.visual.type.replace(/_/g, ' ')}
          </span>
        </div>
      )}

      {/* Chapter Header */}
      <div className="flex items-end justify-between gap-4 shrink-0 mb-2.5 border-b-[3px] border-[#141311] pb-2">
        <div className="min-w-0 flex flex-col items-start gap-1">
          <div className="flex items-center gap-2">
            <span
              className="px-1.5 py-0.5 border-[1.5px] border-[#141311] text-[9.5px] font-mono font-bold uppercase tracking-[0.16em] tabular-nums leading-none"
              style={{ backgroundColor: accent.bg, color: accent.fg }}
            >
              Ch {String(sceneIndex + 1).padStart(2, '0')} / {String(totalScenes).padStart(2, '0')}
            </span>
            <span className="hidden md:inline font-mono text-[9.5px] font-semibold uppercase tracking-[0.16em] text-[#5c574d] truncate">
              {repoFullName}
            </span>
          </div>
          <h2 className="font-poster uppercase text-[24px] sm:text-[31px] md:text-[36px] leading-[1] tracking-[0.015em] text-[#141311] truncate max-w-full">
            {scene.chapterTitle}
          </h2>
        </div>
        <span
          className="hidden sm:inline px-2.5 py-1 border-2 border-[#141311] zine-shadow-xs font-mono text-[10px] font-bold uppercase tracking-[0.16em] whitespace-nowrap shrink-0"
          style={{ backgroundColor: accent.bg, color: accent.fg }}
        >
          {scene.visual.type.replace(/_/g, ' ')}
        </span>
      </div>

      {/* Visual Body */}
      <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden">
        {scene.visual.type === 'architecture' && (
          <ArchitectureScene
            visual={scene.visual}
            progress={p}
            selectedNodeId={selectedGraphNodeId}
            onSelectNode={onSelectGraphNode}
          />
        )}
        {scene.visual.type === 'request_flow' && (
          <RequestFlowScene
            visual={scene.visual}
            progress={p}
            selectedStepKey={selectedGraphNodeId}
            onSelectStep={onSelectGraphNode}
          />
        )}
        {scene.visual.type === 'file_tree' && (
          <FileTreeScene
            visual={scene.visual}
            progress={p}
            selectedPath={selectedGraphNodeId}
            onSelectPath={onSelectGraphNode}
          />
        )}
        {scene.visual.type === 'code_focus' && (
          <CodeFocusScene visual={scene.visual} progress={p} repoMeta={repoMeta} />
        )}
        {scene.visual.type === 'dependency_map' && (
          <DependencyMapScene
            visual={scene.visual}
            progress={p}
            selectedNodeId={selectedGraphNodeId}
            onSelectNode={onSelectGraphNode}
          />
        )}
        {scene.visual.type === 'timeline' && (
          <TimelineScene
            visual={scene.visual}
            progress={p}
            repoFullName={repoFullName}
            commits={commits}
          />
        )}
        {scene.visual.type === 'stats' && (
          <StatsScene
            visual={scene.visual}
            stats={stats}
            progress={p}
            onOpenManifest={onOpenManifest}
            availableSceneTypes={availableSceneTypes}
            onJumpToSceneType={onJumpToSceneType}
          />
        )}
        {scene.visual.type === 'gotchas' && (
          <GotchasScene
            visual={scene.visual}
            progress={p}
            flaggedGotchas={flaggedGotchas}
            onToggleFlagGotcha={onToggleFlagGotcha}
            onAskAbout={onAskAbout}
          />
        )}
        {scene.visual.type === 'text_fallback' && (
          <TextFallbackScene visual={scene.visual} progress={p} />
        )}
      </div>
    </div>
  );
}
