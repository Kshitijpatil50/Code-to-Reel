import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import type { CommitSummary, TimelineVisual } from '../../../shared/types';
import { segmentProgress } from '../../lib/timeline';

interface Props {
  visual: TimelineVisual;
  progress: number;
  repoFullName?: string;
  commits?: ReadonlyArray<CommitSummary>;
}

function buildCommitUrl(repoFullName: string | undefined, sha: string): string | null {
  const cleanSha = sha.trim();
  if (!repoFullName || !/^[a-f0-9]{7,40}$/i.test(cleanSha)) return null;
  const parts = repoFullName.split('/').map((s) => s.trim()).filter(Boolean);
  if (parts.length !== 2) return null;
  return `https://github.com/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}/commit/${encodeURIComponent(cleanSha)}`;
}

export function TimelineScene({ visual, progress, repoFullName, commits = [] }: Props) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const milestones = visual.milestones;
  const count = Math.max(1, milestones.length);
  const trackDraw = segmentProgress(progress, 0.05, 0.88);
  const activeIdx = Math.min(count - 1, Math.floor(trackDraw * count));

  useEffect(() => {
    setSelectedIdx(null);
  }, [visual]);

  const selectedCommit = useMemo(() => {
    if (selectedIdx === null) return null;
    const m = milestones[selectedIdx];
    if (!m) return null;
    const needle = m.sha.trim().toLowerCase();
    const matched = commits.find(
      (c) =>
        c.sha.toLowerCase().startsWith(needle) ||
        c.shortSha.toLowerCase() === needle,
    );
    const fullSha = matched?.sha ?? m.sha;
    return {
      milestone: m,
      fullSha,
      shortSha: matched?.shortSha ?? m.sha.slice(0, 7),
      author: matched?.author ?? m.author ?? null,
      date: matched?.date ?? m.date ?? null,
      message: matched?.message ?? m.message ?? null,
      githubUrl: buildCommitUrl(repoFullName, fullSha),
    };
  }, [commits, milestones, repoFullName, selectedIdx]);

  return (
    <div className="w-full flex flex-col justify-center gap-3.5 px-1">
      <div className="relative h-[6px] w-full bg-[#141311]/18 border border-[#141311]">
        <div
          className="absolute top-0 left-0 h-full bg-[#e6a829]"
          style={{ width: `${Math.max(4, trackDraw * 100)}%` }}
        />
      </div>

      <div
        className="grid gap-3.5 overflow-x-auto pb-1.5 pt-0.5 px-0.5"
        style={{
          gridTemplateColumns: `repeat(${Math.min(count, 5)}, minmax(155px, 1fr))`,
        }}
      >
        {milestones.map((m, idx) => {
          const reveal = segmentProgress(progress, 0.05 + (idx / count) * 0.35, 0.25 + (idx / count) * 0.35);
          const isSelected = selectedIdx === idx;
          const isCurrent = isSelected || (selectedIdx === null && idx === activeIdx && progress > 0.08);
          const dateLabel = m.date ? m.date.slice(0, 10) : '';
          const opacity = selectedIdx !== null
            ? isSelected
              ? 1
              : 0.62
            : 1;
          const accentColor = isSelected ? '#141311' : isCurrent ? '#b83227' : '#134179';

          return (
            <button
              key={`${m.sha}-${idx}`}
              type="button"
              aria-pressed={isSelected}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedIdx(isSelected ? null : idx);
              }}
              className={`group text-left flex flex-col gap-1.5 p-2.5 border-2 border-[#141311] border-t-[5px] transition-all cursor-pointer hover:-translate-x-[1px] hover:-translate-y-[1px] focus-visible:outline-2 focus-visible:outline-[#b83227] ${
                isSelected ? 'bg-[#e6a829] zine-shadow-sm' : 'bg-[#f5efe1] zine-shadow-xs'
              }`}
              style={{
                borderTopColor: accentColor,
                opacity,
                transform: `translate3d(0, ${(1 - reveal) * 4}px, 0)`,
              }}
            >
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] tracking-[0.08em] w-full">
                <span
                  className="px-1.5 py-0.5 border-[1.5px] border-[#141311] font-bold leading-none"
                  style={{ backgroundColor: accentColor, color: '#f5efe1' }}
                >
                  {m.sha.slice(0, 7)}
                </span>
                {dateLabel && (
                  <span className={`font-semibold tabular-nums ${isSelected ? 'text-[#141311]' : 'text-[#5c574d]'}`}>
                    {dateLabel}
                  </span>
                )}
              </div>
              {m.message && (
                <div className={`text-[12px] font-bold line-clamp-2 leading-snug ${isSelected ? 'text-[#141311]' : 'text-[#141311] group-hover:text-[#b83227]'} transition-colors`}>
                  {m.message}
                </div>
              )}
              <p className={`text-[11px] leading-snug ${isSelected ? 'text-[#141311]/90' : 'text-[#5c574d]'}`}>
                {m.caption}
              </p>
            </button>
          );
        })}
      </div>

      {selectedCommit ? (
        <div
          role="dialog"
          aria-label={`Commit ${selectedCommit.shortSha}`}
          onClick={(e) => e.stopPropagation()}
          className="bg-[#f5efe1] border-2 border-[#141311] border-l-[6px] border-l-[#b83227] zine-shadow-sm px-4 py-2.5 flex flex-col gap-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px]">
              <span className="px-1.5 py-0.5 bg-[#141311] text-[#e6a829] font-bold">
                {selectedCommit.fullSha.slice(0, 12)}
              </span>
              {selectedCommit.date && (
                <span className="text-[#5c574d] font-semibold tabular-nums">
                  {selectedCommit.date.slice(0, 10)}
                </span>
              )}
              {selectedCommit.author && (
                <span className="text-[#134179] font-bold">{selectedCommit.author}</span>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              {selectedCommit.githubUrl && (
                <a
                  href={selectedCommit.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#e6a829] border-2 border-[#141311] zine-shadow-xs text-[#141311] hover:bg-[#141311] hover:text-[#e6a829] font-mono font-bold text-[9.5px] uppercase tracking-[0.12em] transition-colors whitespace-nowrap"
                >
                  View on GitHub
                  <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setSelectedIdx(null)}
                aria-label="Close commit detail"
                className="p-1 text-[#141311] hover:text-[#b83227] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          {selectedCommit.message && (
            <p className="text-[12.5px] text-[#141311] font-bold leading-snug">
              {selectedCommit.message}
            </p>
          )}
          <p className="text-[11.5px] text-[#3a362f] leading-snug">
            {selectedCommit.milestone.caption}
          </p>
        </div>
      ) : (
        <div className="text-[9.5px] font-mono font-bold uppercase tracking-[0.16em] text-[#5c574d] text-right">
          Click a commit to inspect
        </div>
      )}
    </div>
  );
}
