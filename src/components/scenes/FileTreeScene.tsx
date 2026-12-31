import type { FileTreeVisual } from '../../../shared/types';
import { segmentProgress } from '../../lib/timeline';

interface Props {
  visual: FileTreeVisual;
  progress: number;
  selectedPath?: string | null;
  onSelectPath?: (path: string | null) => void;
}

export function FileTreeScene({
  visual,
  progress,
  selectedPath = null,
  onSelectPath,
}: Props) {
  const items = visual.highlightedPaths;
  const count = Math.max(1, items.length);
  const activeIdx = Math.min(count - 1, Math.floor(segmentProgress(progress, 0.1, 0.92) * count));
  const interactive = Boolean(onSelectPath);

  return (
    <div className="w-full h-full flex flex-col justify-center gap-2 min-h-0">
      <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-3 overflow-y-auto max-h-full p-1">
        {items.map((item, idx) => {
          const start = 0.04 + (idx / count) * 0.35;
          const appear = segmentProgress(progress, start, start + 0.18);
          const isSelected = selectedPath === item.path;
          const isActive = isSelected || (!selectedPath && idx === activeIdx && progress > 0.1);
          const segments = item.path.split('/');
          const filename = segments.pop() ?? item.path;
          const dir = segments.length ? `${segments.join('/')}/` : '';
          const opacity = selectedPath
            ? isSelected
              ? 1
              : 0.62
            : 1;

          return (
            <button
              key={item.path}
              type="button"
              disabled={!interactive}
              aria-pressed={interactive ? isSelected : undefined}
              onClick={(e) => {
                e.stopPropagation();
                onSelectPath?.(isSelected ? null : item.path);
              }}
              className={`group text-left flex flex-col gap-1 px-3 py-2 border-2 border-[#141311] transition-all ${
                isSelected
                  ? 'bg-[#e6a829] zine-shadow-sm'
                  : isActive
                    ? 'bg-[#f5efe1] border-l-[6px] border-l-[#0e7a4d] zine-shadow-sm'
                    : 'bg-[#f5efe1] zine-shadow-xs'
              } ${
                interactive
                  ? 'cursor-pointer hover:-translate-x-[1px] hover:-translate-y-[1px] hover:border-[#b83227] focus-visible:outline-2 focus-visible:outline-[#b83227]'
                  : ''
              }`}
              style={{
                opacity,
                transform: `translate3d(0, ${(1 - appear) * 3}px, 0)`,
              }}
            >
              <div className="font-mono text-[12px] truncate w-full flex items-baseline justify-between gap-2" title={item.path}>
                <span className="truncate">
                  <span className={isSelected ? 'text-[#141311]/75' : 'text-[#5c574d]'}>{dir}</span>
                  <span className={`font-bold ${isSelected ? 'text-[#141311]' : isActive ? 'text-[#0e7a4d]' : 'text-[#141311]'} group-hover:text-[#b83227] transition-colors`}>
                    {filename}
                  </span>
                </span>
                {interactive && (
                  <span
                    className={`font-mono font-bold text-[9px] uppercase tracking-[0.14em] shrink-0 transition-opacity ${
                      isSelected
                        ? 'text-[#141311] opacity-100'
                        : 'text-[#0e7a4d] opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    {isSelected ? 'Inspecting' : 'Inspect'}
                  </span>
                )}
              </div>
              <p className={`text-[11.5px] leading-snug ${isSelected ? 'text-[#141311]' : 'text-[#3a362f]'}`}>
                {item.note}
              </p>
            </button>
          );
        })}
      </div>
      {interactive && !selectedPath && (
        <div className="text-[9.5px] font-mono font-bold uppercase tracking-[0.16em] text-[#5c574d] text-right shrink-0">
          Click a file to inspect
        </div>
      )}
    </div>
  );
}
