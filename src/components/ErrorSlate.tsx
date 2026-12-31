import type { AppError, ExampleSummary } from '../../shared/types';

interface ErrorSlateProps {
  error: AppError;
  examples: ExampleSummary[];
  onBackHome: () => void;
  onRetry?: () => void;
  onPlayExample: (example: ExampleSummary) => void;
}

export function ErrorSlate({
  error,
  examples,
  onBackHome,
  onRetry,
  onPlayExample,
}: ErrorSlateProps) {
  return (
    <main className="relative z-10 w-full min-h-screen paper-cobalt text-[#f3ecdc] px-5 sm:px-8 py-12 flex flex-col items-center justify-center gap-10">
      <div className="w-full max-w-[780px] bg-[#f5efe1] text-[#141311] border-2 border-[#141311] zine-shadow-lg px-6 sm:px-10 py-10 sm:py-12 flex flex-col gap-5">
        <span className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-[#b83227]">
          Cut · {error.kind.replace(/_/g, ' ')}
        </span>
        <h1 className="font-poster uppercase text-[40px] sm:text-[54px] leading-[0.95] tracking-[0.015em] text-[#141311]">
          {error.title}
        </h1>
        <p className="text-[15px] text-[#3a362f] leading-[1.6] font-medium">{error.message}</p>

        <div className="border-t-2 border-[#141311] pt-4 flex flex-col gap-1.5">
          <span className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-[#134179]">
            Next step
          </span>
          <p className="text-[14px] text-[#3a362f] leading-relaxed">{error.nextStep}</p>
        </div>

        {error.sampledSummary && (
          <p className="font-mono text-[12px] text-[#134179] font-medium">{error.sampledSummary}</p>
        )}
        {error.resetAt && (
          <p className="font-mono text-[12px] text-[#134179] font-medium">
            Reset time: {new Date(error.resetAt).toLocaleString()}
          </p>
        )}
        {error.details && (
          <p className="font-mono text-[11px] text-[#5c574d] break-words">{error.details}</p>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onBackHome}
            className="px-5 py-2.5 bg-[#b83227] text-[#f5efe1] border-2 border-[#141311] zine-shadow-xs text-[11.5px] font-bold uppercase tracking-[0.16em] hover:-translate-y-0.5 transition-transform cursor-pointer"
          >
            Return to slate
          </button>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-5 py-2.5 bg-[#e6a829] text-[#141311] border-2 border-[#141311] zine-shadow-xs text-[11.5px] font-bold uppercase tracking-[0.16em] hover:-translate-y-0.5 transition-transform cursor-pointer"
            >
              Try again
            </button>
          )}
        </div>
      </div>

      {examples.length > 0 && (
        <div className="w-full max-w-[780px] flex flex-col gap-3">
          <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#e6a829]">
            Play an example while you wait
          </span>
          <div className="flex flex-wrap gap-3">
            {examples.map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => onPlayExample(ex)}
                className="px-4 py-2 bg-[#f5efe1] text-[#141311] border-2 border-[#141311] zine-shadow-xs font-display font-bold text-[16px] hover:bg-[#e6a829] cursor-pointer transition-colors"
              >
                {ex.title}
              </button>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
