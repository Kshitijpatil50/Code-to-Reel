import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import type { CodeFocusVisual } from '../../../shared/types';
import { buildGitHubFileLineUrl } from '../../lib/deepLink';
import { tokenColorClass, tokenizeLine } from '../../lib/highlight';
import { segmentProgress } from '../../lib/timeline';

interface Props {
  visual: CodeFocusVisual;
  progress: number;
  repoMeta?: {
    owner: string;
    repo: string;
    commitSha: string;
  };
}

export function CodeFocusScene({ visual, progress, repoMeta }: Props) {
  const [copied, setCopied] = useState(false);
  const [pinnedHlIdx, setPinnedHlIdx] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lines = useMemo(() => (visual.excerpt ?? '').split('\n'), [visual.excerpt]);
  const tokenized = useMemo(
    () => lines.map((line) => tokenizeLine(line, visual.language ?? 'typescript')),
    [lines, visual.language],
  );

  // Reset manual highlight pin whenever the scene file or range changes
  useEffect(() => {
    setPinnedHlIdx(null);
  }, [visual.path, visual.startLine, visual.endLine]);

  const highlights = visual.highlights;
  const hlCount = highlights.length;
  // Sweep smoothly through highlights over scene duration unless the user pinned one
  const autoHlIdx =
    hlCount > 0 ? Math.min(hlCount - 1, Math.floor(segmentProgress(progress, 0.08, 0.92) * hlCount)) : -1;
  const activeHlIdx =
    pinnedHlIdx !== null && pinnedHlIdx >= 0 && pinnedHlIdx < hlCount ? pinnedHlIdx : autoHlIdx;
  const activeHl = activeHlIdx >= 0 ? highlights[activeHlIdx] : null;
  const fadeIn = 1;

  const githubUrl = useMemo(() => {
    if (!repoMeta) return null;
    return buildGitHubFileLineUrl({
      owner: repoMeta.owner,
      repo: repoMeta.repo,
      commitSha: repoMeta.commitSha,
      filePath: visual.path,
      startLine: activeHl?.startLine ?? visual.startLine,
      endLine: activeHl?.endLine ?? visual.endLine,
    });
  }, [repoMeta, visual.path, visual.startLine, visual.endLine, activeHl?.startLine, activeHl?.endLine]);

  useEffect(() => {
    if (!activeHl || !scrollRef.current) return;
    const container = scrollRef.current;
    const targetRow = container.querySelector<HTMLElement>(`[data-line="${activeHl.startLine}"]`);
    if (!targetRow) return;
    const top = Math.max(0, targetRow.offsetTop - Math.max(12, container.clientHeight * 0.25));
    container.scrollTop = top;
  }, [activeHl?.startLine, activeHl?.endLine, visual.path]);

  const handleCopy = () => {
    const text = visual.excerpt ?? '';
    if (!text || !navigator.clipboard) return;
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => {});
  };

  return (
    <div
      className="w-full h-full flex flex-col justify-center gap-1.5 sm:gap-2 min-h-0"
      style={{ opacity: fadeIn }}
    >
      {/* Tactile dark ink code-sheet cutout pinned to the halftone cream stage */}
      <div className="flex flex-col flex-1 min-h-0 bg-[#1a1917] border-2 border-[#141311] zine-shadow-sm overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-2.5 sm:px-3 py-1 sm:py-1.5 bg-[#141311] border-b-2 border-[#e6a829]/80 shrink-0">
          <span className="font-mono text-[10.5px] sm:text-[11px] font-bold text-[#f5efe1] truncate" title={visual.path}>
            {visual.path}
          </span>
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <span className="font-mono text-[9.5px] sm:text-[10px] font-semibold uppercase tracking-[0.14em] text-[#a69f90] whitespace-nowrap tabular-nums">
              Lines {visual.startLine}–{visual.endLine}
            </span>
            {githubUrl && (
              <a
                href={githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                aria-label={`Open ${visual.path} on GitHub`}
                className="flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#6ea5df] hover:text-[#e6a829] transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                <span className="hidden sm:inline">GitHub</span>
              </a>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleCopy();
              }}
              aria-label={copied ? 'Code copied' : 'Copy code excerpt'}
              className="flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#f5efe1]/85 hover:text-[#e6a829] transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-[#1ea36a]" aria-hidden="true" />
                  <span className="text-[#1ea36a]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Verbatim code excerpt with smooth horizontal scroll for long lines */}
        <div
          ref={scrollRef}
          className="relative w-full flex-1 min-h-0 overflow-x-auto overflow-y-auto py-1 font-mono text-[11px] leading-[1.45]"
        >
          <div className="min-w-max">
            {tokenized.map((tokens, idx) => {
              const lineNumber = visual.startLine + idx;
              const inHighlight =
                activeHl !== null &&
                lineNumber >= activeHl.startLine &&
                lineNumber <= activeHl.endLine;
              const isDimmed = activeHl !== null && !inHighlight;

              const matchingHlIdx = highlights.findIndex(
                (h) => lineNumber >= h.startLine && lineNumber <= h.endLine,
              );

              return (
                <div
                  key={lineNumber}
                  data-line={lineNumber}
                  onClick={
                    matchingHlIdx >= 0
                      ? (e) => {
                          e.stopPropagation();
                          setPinnedHlIdx((prev) => (prev === matchingHlIdx ? null : matchingHlIdx));
                        }
                      : undefined
                  }
                  title={matchingHlIdx >= 0 ? 'Click to focus this highlight' : undefined}
                  className={`flex items-baseline gap-4 px-2.5 py-[1px] border-l-[3px] transition-[background-color,opacity,border-color] duration-300 ${
                    matchingHlIdx >= 0 ? 'cursor-pointer hover:bg-[#f3ecdc]/[0.06]' : ''
                  }`}
                  style={{
                    backgroundColor: inHighlight ? 'rgba(230,168,41,0.18)' : undefined,
                    borderLeftColor: inHighlight ? '#e6a829' : 'transparent',
                    opacity: isDimmed ? 0.5 : 1,
                  }}
                >
                  <span
                    className="w-7 text-right select-none shrink-0 tabular-nums text-[10px]"
                    style={{ color: inHighlight ? '#e6a829' : '#a69f90' }}
                  >
                    {lineNumber}
                  </span>
                  <span className="whitespace-pre">
                    {tokens.length === 0 ? ' ' : tokens.map((tok, ti) => (
                      <span key={ti} className={tokenColorClass(tok.kind)}>
                        {tok.text}
                      </span>
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {activeHl && (
        <div
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4 px-2.5 sm:px-3 py-1 sm:py-1.5 bg-[#f5efe1] border-2 border-[#141311] zine-shadow-xs text-[11px] sm:text-[12px] shrink-0"
          data-testid="code-focus-footer"
        >
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="px-1.5 py-0.5 bg-[#e6a829] text-[#141311] border-[1.5px] border-[#141311] font-mono font-bold text-[10px] tracking-[0.08em] uppercase whitespace-nowrap tabular-nums">
              {activeHl.startLine === activeHl.endLine
                ? `Line ${activeHl.startLine}`
                : `Lines ${activeHl.startLine}–${activeHl.endLine}`}
            </span>
            {hlCount > 1 && (
              <div className="flex items-center gap-1" role="tablist" aria-label="Code highlights">
                {highlights.map((hl, hi) => {
                  const isActive = hi === activeHlIdx;
                  return (
                    <button
                      key={`${hl.startLine}-${hl.endLine}-${hi}`}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`Highlight ${hi + 1}: lines ${hl.startLine} to ${hl.endLine}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPinnedHlIdx(hi);
                      }}
                      className="py-1.5 px-0.5 cursor-pointer group focus-visible:outline-2 focus-visible:outline-[#b83227]"
                    >
                      <span
                        className={`block h-[5px] w-4 border border-[#141311] transition-colors ${
                          isActive
                            ? 'bg-[#b83227]'
                            : 'bg-[#efe8d7] group-hover:bg-[#e6a829]'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            )}
            {pinnedHlIdx !== null && hlCount > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPinnedHlIdx(null);
                }}
                className="text-[9.5px] font-mono font-bold uppercase tracking-[0.14em] text-[#5c574d] hover:text-[#b83227] underline underline-offset-2 cursor-pointer"
              >
                Auto
              </button>
            )}
          </div>
          <span className="text-[#141311] font-medium sm:text-right leading-snug">{activeHl.caption}</span>
        </div>
      )}
    </div>
  );
}
