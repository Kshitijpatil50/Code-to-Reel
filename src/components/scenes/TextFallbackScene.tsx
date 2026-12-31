import type { TextFallbackVisual } from '../../../shared/types';

interface Props {
  visual: TextFallbackVisual;
  progress: number;
}

export function TextFallbackScene({ visual, progress }: Props) {
  void progress;
  return (
    <div className="w-full h-full flex items-center justify-center px-4 sm:px-10 text-center">
      <div className="max-w-3xl bg-[#58498e] text-[#f5efe1] border-[3px] border-[#141311] zine-shadow-lg px-6 sm:px-10 py-5 sm:py-7 md:-rotate-1">
        <p className="font-display italic text-[20px] sm:text-[26px] md:text-[32px] leading-[1.28] text-[#f5efe1] text-balance">
          {visual.summary}
        </p>
      </div>
    </div>
  );
}
