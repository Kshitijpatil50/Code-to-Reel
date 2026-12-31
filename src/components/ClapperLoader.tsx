export interface LoadingStepState {
  repoLabel: string;
  phaseLabel: string;
  detail?: string;
  completed?: number;
  total?: number;
  commitSha?: string;
  onCancel?: () => void;
}

export function ClapperLoader({
  repoLabel,
  phaseLabel,
  detail,
  completed,
  total,
  commitSha,
  onCancel,
}: LoadingStepState) {
  const pct =
    typeof completed === 'number' && typeof total === 'number' && total > 0
      ? Math.max(4, Math.min(100, Math.round((completed / total) * 100)))
      : undefined;

  return (
    <main className="relative z-10 w-full min-h-screen paper-cream text-[#141311] px-5 sm:px-8 flex flex-col items-center justify-center py-12">
      <div className="w-full max-w-[820px] bg-[#f5efe1] border-2 border-[#141311] zine-shadow-lg">
        {/* Bold clapperboard stripes */}
        <div
          className="h-7 w-full border-b-2 border-[#141311]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(-45deg, #141311 0, #141311 18px, #e6a829 18px, #e6a829 36px)',
          }}
        />

        <div className="grid grid-cols-3 border-b-2 border-[#141311] bg-[#e6dec9] text-[10px] font-bold uppercase tracking-[0.18em] text-[#5c574d]">
          <div className="px-4 sm:px-6 py-3 border-r-2 border-[#141311] truncate">
            <span className="block">Repo</span>
            <span className="font-mono text-[#141311] text-[11.5px] font-semibold tracking-[0.02em]">
              {repoLabel}
            </span>
          </div>
          <div className="px-4 sm:px-6 py-3 border-r-2 border-[#141311]">
            <span className="block">Commit</span>
            <span className="font-mono text-[#134179] text-[11.5px] font-semibold tracking-[0.04em] tabular-nums">
              {commitSha ? commitSha.slice(0, 7) : 'resolving'}
            </span>
          </div>
          <div className="px-4 sm:px-6 py-3">
            <span className="block">Take</span>
            <span className="font-poster text-[#b83227] text-[16px] leading-none tracking-[0.06em]">
              ROLLING
            </span>
          </div>
        </div>

        <div className="px-6 sm:px-10 py-14 sm:py-16 flex flex-col items-center text-center gap-5">
          <h2 className="font-poster uppercase text-[38px] sm:text-[54px] leading-[0.98] tracking-[0.02em] text-[#141311] text-balance">
            {phaseLabel}
          </h2>
          {detail && (
            <p className="text-[13px] text-[#4a453c] font-mono max-w-lg font-medium">{detail}</p>
          )}

          {/* Bold print progress rail */}
          <div className="w-full max-w-md h-4 border-2 border-[#141311] bg-[#efe8d7] mt-2 relative overflow-hidden zine-shadow-xs">
            {pct !== undefined ? (
              <div
                className="h-full bg-[#0e7a4d] transition-[width] duration-300"
                style={{ width: `${pct}%` }}
              />
            ) : (
              <div className="h-full bg-[#b83227] w-2/5" />
            )}
          </div>

          {typeof completed === 'number' && typeof total === 'number' && (
            <span className="text-[12px] font-mono font-bold text-[#141311] tabular-nums">
              {completed} of {total}
            </span>
          )}

          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="mt-2 px-5 py-2 border-2 border-[#141311] bg-[#efe8d7] text-[#141311] text-[11px] font-bold uppercase tracking-[0.16em] zine-shadow-xs hover:bg-[#141311] hover:text-[#f5efe1] transition-colors cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
