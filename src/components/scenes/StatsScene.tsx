import { useState } from 'react';
import type { ComputedStats, StatsVisual } from '../../../shared/types';
import { formatBytes } from '../../lib/filePreview';
import { segmentProgress } from '../../lib/timeline';

interface Props {
  visual: StatsVisual;
  stats: ComputedStats;
  progress: number;
  onOpenManifest?: (tab?: 'included' | 'edges') => void;
  availableSceneTypes?: ReadonlySet<string>;
  onJumpToSceneType?: (type: 'timeline' | 'dependency_map' | 'file_tree') => void;
}

const STAT_BAND_COLORS = ['#b83227', '#0e7a4d', '#134179', '#e6a829'] as const;

export function StatsScene({
  visual,
  stats,
  progress,
  onOpenManifest,
  availableSceneTypes,
  onJumpToSceneType,
}: Props) {
  const [pinnedLang, setPinnedLang] = useState<string | null>(null);
  const [hoveredLang, setHoveredLang] = useState<string | null>(null);
  const reveal = 1;
  const barGrow = progress < 0.03 ? 1 : segmentProgress(progress, 0.14, 0.72);
  const countFactor = progress < 0.03 ? 1 : segmentProgress(progress, 0.08, 0.62);

  const hasFileTree = Boolean(onJumpToSceneType && (!availableSceneTypes || availableSceneTypes.has('file_tree')));
  const hasTimeline = Boolean(onJumpToSceneType && (!availableSceneTypes || availableSceneTypes.has('timeline')));

  const showLanguages = visual.featuredStats.includes('languages') && stats.languages.length > 0;
  const activeLangName = hoveredLang ?? pinnedLang;
  const activeLanguage = activeLangName
    ? stats.languages.find((l) => l.language === activeLangName) ?? null
    : null;

  const metricPairs: Array<{
    label: string;
    value: string;
    sub?: string;
    actionLabel?: string;
    onClick?: () => void;
  }> = [];

  if (visual.featuredStats.includes('file_counts')) {
    metricPairs.push({
      label: 'Files in tree',
      value: Math.round(stats.totalFilesInTree * countFactor).toLocaleString(),
      sub: `${stats.includedCount} included · ${stats.truncatedCount} truncated`,
      actionLabel: onOpenManifest ? 'Manifest' : undefined,
      onClick: onOpenManifest ? () => onOpenManifest('included') : undefined,
    });
  }
  if (visual.featuredStats.includes('size')) {
    metricPairs.push({
      label: 'Source bytes',
      value: formatBytes(Math.round(stats.totalBytes * countFactor)),
      sub: `${stats.totalLinesPacked.toLocaleString()} lines packed`,
      actionLabel: hasFileTree ? 'File tree' : undefined,
      onClick: hasFileTree ? () => onJumpToSceneType?.('file_tree') : undefined,
    });
  }
  if (visual.featuredStats.includes('commits')) {
    metricPairs.push({
      label: 'Recent commits',
      value: Math.round(stats.commitCount * countFactor).toLocaleString(),
      sub: 'From recent commit history',
      actionLabel: hasTimeline ? 'Timeline' : undefined,
      onClick: hasTimeline ? () => onJumpToSceneType?.('timeline') : undefined,
    });
  }
  if (visual.featuredStats.includes('dependencies')) {
    metricPairs.push({
      label: 'Import edges',
      value: Math.round(stats.dependencyEdgeCount * countFactor).toLocaleString(),
      sub: 'Parsed from source files',
      actionLabel: onOpenManifest ? 'Edges' : undefined,
      onClick: onOpenManifest ? () => onOpenManifest('edges') : undefined,
    });
  }

  return (
    <div
      className="w-full flex flex-col justify-center gap-4 px-1"
      style={{ opacity: reveal }}
    >
      {metricPairs.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          {metricPairs.map((m, idx) => {
            const bandColor = STAT_BAND_COLORS[idx % STAT_BAND_COLORS.length];
            const cardClasses =
              'flex flex-col items-start gap-1 text-left p-3 bg-[#f5efe1] border-2 border-[#141311] border-t-[6px] zine-shadow-xs';
            return m.onClick ? (
              <button
                key={m.label}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  m.onClick?.();
                }}
                style={{ borderTopColor: bandColor }}
                className={`${cardClasses} group cursor-pointer hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#e6a829]/25 transition-all focus-visible:outline-2 focus-visible:outline-[#b83227]`}
              >
                <span className="text-[9.5px] font-mono font-bold uppercase tracking-[0.14em] text-[#5c574d] group-hover:text-[#141311] transition-colors flex flex-wrap items-center gap-x-1.5">
                  {m.label}
                  {m.actionLabel && (
                    <span className="text-[9px] text-[#134179] group-hover:text-[#b83227]">
                      → {m.actionLabel}
                    </span>
                  )}
                </span>
                <span className="font-poster text-[34px] md:text-[42px] leading-none text-[#141311] tabular-nums tracking-[0.01em]">
                  {m.value}
                </span>
                {m.sub && (
                  <span className="text-[10.5px] font-medium text-[#5c574d] tabular-nums leading-tight">
                    {m.sub}
                  </span>
                )}
              </button>
            ) : (
              <div key={m.label} style={{ borderTopColor: bandColor }} className={cardClasses}>
                <span className="text-[9.5px] font-mono font-bold uppercase tracking-[0.14em] text-[#5c574d]">
                  {m.label}
                </span>
                <span className="font-poster text-[34px] md:text-[42px] leading-none text-[#141311] tabular-nums tracking-[0.01em]">
                  {m.value}
                </span>
                {m.sub && (
                  <span className="text-[10.5px] font-medium text-[#5c574d] tabular-nums leading-tight">
                    {m.sub}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {showLanguages && (
        <div className="flex flex-col gap-2 p-3 bg-[#f5efe1] border-2 border-[#141311] zine-shadow-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[9.5px] font-mono font-bold uppercase tracking-[0.18em] text-[#141311]">
              Language mix
            </span>
            <span className="text-[11px] font-semibold text-[#3a362f] font-mono tabular-nums">
              {activeLanguage
                ? `${activeLanguage.language} · ${activeLanguage.percentage}% · ${formatBytes(activeLanguage.bytes)}`
                : stats.languages.slice(0, 4).map((l) => `${l.language} ${l.percentage}%`).join(' · ')}
            </span>
          </div>
          <div className="h-[14px] w-full bg-[#efe8d7] border-2 border-[#141311] flex overflow-hidden">
            {stats.languages.map((lang, idx) => {
              const color =
                idx === 0
                  ? '#b83227'
                  : idx === 1
                    ? '#0e7a4d'
                    : idx === 2
                      ? '#134179'
                      : idx === 3
                        ? '#e6a829'
                        : '#58498e';
              const isSelected = activeLangName === lang.language;
              const isDimmed = activeLangName !== null && !isSelected;
              return (
                <button
                  key={lang.language}
                  type="button"
                  aria-label={`${lang.language} ${lang.percentage}%`}
                  aria-pressed={pinnedLang === lang.language}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPinnedLang((prev) => (prev === lang.language ? null : lang.language));
                  }}
                  onMouseEnter={() => setHoveredLang(lang.language)}
                  onMouseLeave={() => setHoveredLang(null)}
                  className="h-full border-r border-[#141311] last:border-r-0 transition-opacity cursor-pointer"
                  style={{
                    width: `${lang.percentage * barGrow}%`,
                    backgroundColor: color,
                    opacity: isDimmed ? 0.35 : 1,
                  }}
                />
              );
            })}
          </div>
        </div>
      )}

      {visual.featuredStats.includes('top_extensions') && stats.topExtensions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
          {stats.topExtensions.map((ex) => (
            <span
              key={ex.ext}
              className="px-2 py-0.5 bg-[#f5efe1] border-[1.5px] border-[#141311] text-[#141311] tabular-nums"
            >
              <span className="font-bold">{ex.ext}</span> {ex.count}
            </span>
          ))}
        </div>
      )}

      <p className="text-[12px] font-medium text-[#3a362f] max-w-2xl leading-relaxed">{visual.note}</p>
    </div>
  );
}
