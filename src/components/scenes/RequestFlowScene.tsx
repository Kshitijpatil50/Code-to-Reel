import type { RequestFlowVisual } from '../../../shared/types';
import { segmentProgress } from '../../lib/timeline';

interface Props {
  visual: RequestFlowVisual;
  progress: number;
  selectedStepKey?: string | null;
  onSelectStep?: (stepKey: string | null) => void;
}

export function RequestFlowScene({
  visual,
  progress,
  selectedStepKey = null,
  onSelectStep,
}: Props) {
  const steps = visual.steps;
  const count = Math.max(1, steps.length);
  const trackFill = segmentProgress(progress, 0.08, 0.9);
  const activeFloat = trackFill * (count - 1);
  const activeIndex = Math.min(count - 1, Math.round(activeFloat));
  const interactive = Boolean(onSelectStep);

  return (
    <div className="w-full flex flex-col justify-center gap-4 px-1">
      <div className="flex items-center justify-between gap-4">
        <span className="px-2 py-0.5 bg-[#d96d27] text-[#f5efe1] border-2 border-[#141311] zine-shadow-xs text-[10px] font-mono font-bold uppercase tracking-[0.16em]">
          {visual.flowTitle}
        </span>
        <span className="px-2 py-0.5 bg-[#f5efe1] border-2 border-[#141311] font-mono text-[10.5px] font-bold text-[#141311] tabular-nums">
          Step {activeIndex + 1} / {count}
        </span>
      </div>

      {/* Bold poster signal track */}
      <div className="relative h-[6px] w-full bg-[#141311]/18 border border-[#141311] my-1">
        <div
          className="absolute top-0 left-0 h-full bg-[#b83227]"
          style={{ width: `${Math.max(4, trackFill * 100)}%` }}
        />
        <div
          className="absolute -top-[5px] w-[14px] h-[14px] bg-[#e6a829] border-2 border-[#141311]"
          style={{ left: `calc(${trackFill * 100}% - 7px)` }}
        />
      </div>

      <div
        className="grid gap-3.5 overflow-x-auto pb-2 pt-0.5 px-0.5"
        style={{
          gridTemplateColumns: `repeat(${Math.min(count, 5)}, minmax(150px, 1fr))`,
        }}
      >
        {steps.map((step, idx) => {
          const stepKey = `rf:${idx}:${step.path}`;
          const revealStart = 0.04 + (idx / count) * 0.28;
          const reveal = segmentProgress(progress, revealStart, revealStart + 0.2);
          const isSelected = selectedStepKey === stepKey;
          const isActive = isSelected || (!selectedStepKey && idx === activeIndex);
          const isPassed = idx < activeIndex;
          const stepOpacity = selectedStepKey
            ? isSelected
              ? 1
              : 0.62
            : 1;
          const topColor = isSelected
            ? '#141311'
            : isActive
              ? '#b83227'
              : isPassed
                ? '#0e7a4d'
                : '#134179';

          return (
            <button
              key={`${step.path}-${step.symbol}-${idx}`}
              type="button"
              disabled={!interactive}
              aria-pressed={interactive ? isSelected : undefined}
              onClick={(e) => {
                e.stopPropagation();
                onSelectStep?.(isSelected ? null : stepKey);
              }}
              className={`group text-left flex flex-col gap-1.5 p-3 border-2 border-[#141311] border-t-[5px] transition-all ${
                isSelected
                  ? 'bg-[#e6a829] zine-shadow-sm'
                  : 'bg-[#f5efe1] zine-shadow-xs'
              } ${
                interactive
                  ? 'cursor-pointer hover:-translate-x-[1px] hover:-translate-y-[1px] focus-visible:outline-2 focus-visible:outline-[#b83227]'
                  : ''
              }`}
              style={{
                borderTopColor: topColor,
                opacity: stepOpacity,
                transform: `translate3d(0, ${(1 - reveal) * 4}px, 0)`,
              }}
            >
              <div className="w-full flex items-center justify-between gap-2">
                <span
                  className="px-1.5 py-0.5 border-[1.5px] border-[#141311] font-mono font-bold text-[10px] leading-none tabular-nums"
                  style={{
                    backgroundColor: isSelected ? '#141311' : topColor,
                    color: '#f5efe1',
                  }}
                >
                  {String(idx + 1).padStart(2, '0')}
                </span>
                {interactive && (
                  <span
                    className={`font-mono font-bold text-[9px] uppercase tracking-[0.14em] transition-opacity ${
                      isSelected
                        ? 'text-[#141311] opacity-100'
                        : 'text-[#b83227] opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    {isSelected ? 'Inspecting' : 'Inspect'}
                  </span>
                )}
              </div>
              <div
                className={`font-mono font-bold text-[12.5px] truncate w-full ${
                  isSelected ? 'text-[#141311]' : isActive ? 'text-[#b83227]' : 'text-[#141311]'
                }`}
                title={step.symbol}
              >
                {step.symbol}
              </div>
              <div
                className={`font-mono text-[10px] font-semibold truncate w-full ${
                  isSelected ? 'text-[#141311]/80' : 'text-[#134179]'
                }`}
                title={step.path}
              >
                {step.path}
              </div>
              <p className={`text-[11.5px] leading-[1.42] ${isSelected ? 'text-[#141311]' : 'text-[#3a362f]'}`}>
                {step.description}
              </p>
            </button>
          );
        })}
      </div>

      {interactive && !selectedStepKey && (
        <div className="text-[9.5px] font-mono font-bold uppercase tracking-[0.16em] text-[#5c574d] text-right">
          Click a step to inspect source
        </div>
      )}
    </div>
  );
}
