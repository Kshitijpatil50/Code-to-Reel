import { X } from 'lucide-react';
import type { ScreenplayScene } from '../../shared/types';
import { formatTimecode, type TimelineSegment } from '../lib/timeline';

interface ChaptersDrawerProps {
  filmTitle: string;
  segments: TimelineSegment[];
  scenes: ScreenplayScene[];
  activeIndex: number;
  onSelectChapter: (segmentIndex: number) => void;
  onClose: () => void;
}

export function ChaptersDrawer({
  filmTitle,
  segments,
  scenes,
  activeIndex,
  onSelectChapter,
  onClose,
}: ChaptersDrawerProps) {
  return (
    <aside
      role="dialog"
      aria-modal="true"
      aria-label="Film chapters"
      className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-md bg-[#f5efe1] text-[#141311] border-l-[3px] border-[#141311] shadow-[-6px_0_0_rgba(20,19,17,0.85)] flex flex-col"
    >
      <div className="px-6 py-5 bg-[#134179] text-[#f5efe1] border-b-[3px] border-[#141311] flex items-center justify-between gap-4">
        <div className="min-w-0">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[#e6a829] block">
            Index · {segments.length} Chapters
          </span>
          <h2 className="font-poster uppercase text-[28px] leading-[1.02] tracking-[0.02em] text-[#f5efe1] truncate">
            {filmTitle}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chapters drawer"
          className="p-2 bg-[#f5efe1] text-[#141311] border-2 border-[#141311] zine-shadow-xs hover:bg-[#e6a829] cursor-pointer shrink-0 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto divide-y-2 divide-[#141311]/12" aria-label="Chapter list">
        {segments.map((seg, idx) => {
          const isActive = idx === activeIndex;
          const scene = scenes[idx];
          const visualLabel = scene?.visual.type.replace(/_/g, ' ') ?? 'scene';

          return (
            <button
              key={seg.sceneId}
              type="button"
              onClick={() => onSelectChapter(idx)}
              aria-current={isActive ? 'true' : undefined}
              className={`w-full text-left px-6 py-4 flex items-start gap-4 transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#e6a829]/30 text-[#141311]'
                  : 'hover:bg-[#e6dec9]/70 text-[#141311]'
              }`}
            >
              <span
                className={`font-poster text-[20px] leading-none pt-0.5 tabular-nums shrink-0 ${
                  isActive ? 'text-[#b83227]' : 'text-[#5c574d]'
                }`}
              >
                {String(idx + 1).padStart(2, '0')}
              </span>
              <span className="flex-1 min-w-0">
                <span
                  className={`font-display font-bold text-[19px] leading-[1.15] block truncate ${
                    isActive ? 'text-[#141311]' : 'text-[#2c2924]'
                  }`}
                >
                  {seg.chapterTitle}
                </span>
                <span className="mt-1 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[#5c574d]">
                  <span>{visualLabel}</span>
                  <span className="font-mono tabular-nums text-[#134179]">
                    {formatTimecode(seg.startTime)} · {Math.round(seg.duration)}s
                  </span>
                </span>
              </span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
