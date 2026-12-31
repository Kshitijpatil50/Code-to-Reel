import { Bookmark, MessageSquare } from 'lucide-react';
import type { GotchasVisual } from '../../../shared/types';
import { segmentProgress } from '../../lib/timeline';

interface Props {
  visual: GotchasVisual;
  progress: number;
  flaggedGotchas?: string[];
  onToggleFlagGotcha?: (title: string) => void;
  onAskAbout?: (question: string) => void;
}

export function GotchasScene({
  visual,
  progress,
  flaggedGotchas = [],
  onToggleFlagGotcha,
  onAskAbout,
}: Props) {
  const flaggedSet = new Set(flaggedGotchas);

  const renderActions = (title: string, isImprovement: boolean) => {
    if (!onToggleFlagGotcha && !onAskAbout) return null;
    const isFlagged = flaggedSet.has(title);
    const prompt = isImprovement
      ? `How would you implement "${title}" in this codebase?`
      : `Where in the code does "${title}" show up, and how can I avoid issues with it?`;

    return (
      <div className="mt-auto pt-2 border-t border-[#141311]/15 flex items-center gap-3 text-[10px] font-mono uppercase tracking-[0.14em]">
        {onToggleFlagGotcha && (
          <button
            type="button"
            aria-pressed={isFlagged}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFlagGotcha(title);
            }}
            className={`inline-flex items-center gap-1 font-bold transition-colors cursor-pointer ${
              isFlagged ? 'text-[#b83227]' : 'text-[#5c574d] hover:text-[#141311]'
            }`}
          >
            <Bookmark
              className="w-3 h-3"
              aria-hidden="true"
              fill={isFlagged ? 'currentColor' : 'none'}
            />
            {isFlagged ? 'Flagged' : 'Flag'}
          </button>
        )}
        {onAskAbout && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAskAbout(prompt);
            }}
            className="inline-flex items-center gap-1 font-bold text-[#134179] hover:text-[#b83227] transition-colors cursor-pointer"
          >
            <MessageSquare className="w-3 h-3" aria-hidden="true" />
            Ask
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="w-full grid grid-cols-1 md:grid-cols-4 gap-3.5 px-1 py-1 overflow-y-auto max-h-full">
      {visual.items.map((item, idx) => {
        const appear = segmentProgress(progress, 0.05 + idx * 0.14, 0.28 + idx * 0.14);
        const isFlagged = flaggedSet.has(item.title);
        return (
          <div
            key={`${item.title}-${idx}`}
            className={`flex flex-col gap-2 p-3 border-2 border-[#141311] border-t-[6px] zine-shadow-xs transition-colors ${
              isFlagged ? 'bg-[#e6a829]/30 border-t-[#e6a829]' : 'bg-[#f5efe1] border-t-[#b83227]'
            }`}
            style={{
              opacity: 1,
              transform: `translate3d(0, ${(1 - appear) * 4}px, 0)`,
            }}
          >
            <span className="inline-block self-start px-1.5 py-0.5 bg-[#b83227] text-[#f5efe1] border border-[#141311] text-[9.5px] font-mono font-bold uppercase tracking-[0.16em] tabular-nums leading-none">
              Gotcha {idx + 1}
            </span>
            <h3 className="font-poster uppercase text-[20px] leading-[1.06] tracking-[0.02em] text-[#141311]">
              {item.title}
            </h3>
            <p className="text-[11.5px] leading-[1.48] text-[#3a362f]">{item.detail}</p>
            {renderActions(item.title, false)}
          </div>
        );
      })}

      {/* Honest improvement */}
      {(() => {
        const appear = segmentProgress(progress, 0.48, 0.72);
        return (
          <div
            className="flex flex-col gap-2 p-3 bg-[#f5efe1] border-2 border-[#141311] border-t-[6px] border-t-[#0e7a4d] zine-shadow-xs"
            style={{
              opacity: 1,
              transform: `translate3d(0, ${(1 - appear) * 4}px, 0)`,
            }}
          >
            <span className="inline-block self-start px-1.5 py-0.5 bg-[#0e7a4d] text-[#f5efe1] border border-[#141311] text-[9.5px] font-mono font-bold uppercase tracking-[0.16em] leading-none">
              What I&apos;d improve
            </span>
            <h3 className="font-poster uppercase text-[20px] leading-[1.06] tracking-[0.02em] text-[#141311]">
              {visual.improvement.title}
            </h3>
            <p className="text-[11.5px] leading-[1.48] text-[#3a362f]">
              {visual.improvement.detail}
            </p>
            {renderActions(visual.improvement.title, true)}
          </div>
        );
      })()}
    </div>
  );
}
