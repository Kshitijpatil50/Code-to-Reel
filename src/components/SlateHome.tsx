import { useEffect, useState, type FormEvent } from 'react';
import { Play, X } from 'lucide-react';
import type { ExampleSummary, FilmLengthPreset, PublicAppConfig } from '../../shared/types';
import type { RecentFilmEntry } from '../lib/recentFilms';
import { FILM_LENGTH_PRESETS } from '../lib/sceneLookup';
import { formatTimecode } from '../lib/timeline';

interface SlateHomeProps {
  examples: ExampleSummary[];
  recentFilms: RecentFilmEntry[];
  config: PublicAppConfig | null;
  token: string;
  lengthPreset: FilmLengthPreset;
  onLengthPresetChange: (next: FilmLengthPreset) => void;
  onTokenChange: (next: string) => void;
  onSubmitRepo: (url: string, inspectOnly: boolean) => void;
  onPlayExample: (example: ExampleSummary) => void;
  onOpenRecentFilm: (entry: RecentFilmEntry) => void;
  onRemoveRecentFilm: (cacheKey: string) => void;
  onClearRecentFilms: () => void;
  initialRepoUrl?: string;
}

const EXAMPLE_FRAMES = [
  { border: '#0e7a4d', btn: '#0e7a4d', text: '#f5efe1', tilt: 'lg:-rotate-2' },
  { border: '#b83227', btn: '#b83227', text: '#f5efe1', tilt: 'lg:rotate-1' },
  { border: '#134179', btn: '#134179', text: '#f5efe1', tilt: 'lg:-rotate-1' },
  { border: '#e6a829', btn: '#e6a829', text: '#141311', tilt: 'lg:rotate-2' },
] as const;

function SparkleMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M18 2L22.2 13.8L34 18L22.2 22.2L18 34L13.8 22.2L2 18L13.8 13.8L18 2Z"
        fill="#e6a829"
        stroke="#141311"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SlateHome({
  examples,
  recentFilms,
  config,
  token,
  lengthPreset,
  onLengthPresetChange,
  onTokenChange,
  onSubmitRepo,
  onPlayExample,
  onOpenRecentFilm,
  onRemoveRecentFilm,
  onClearRecentFilms,
  initialRepoUrl = '',
}: SlateHomeProps) {
  const [repoUrl, setRepoUrl] = useState(initialRepoUrl);
  const [showToken, setShowToken] = useState(false);
  const [inputHint, setInputHint] = useState<string | null>(null);

  useEffect(() => {
    if (initialRepoUrl) {
      setRepoUrl(initialRepoUrl);
    }
  }, [initialRepoUrl]);

  const trySubmit = (inspectOnly: boolean) => {
    const trimmed = repoUrl.trim();
    if (!trimmed) {
      setInputHint('Paste a public GitHub URL first, or choose one of the screening room reels below.');
      return;
    }
    setInputHint(null);
    onSubmitRepo(trimmed, inspectOnly);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    trySubmit(false);
  };

  const tapeLinks = [
    { href: '#slate', label: 'SLATE', bg: '#d96d27', color: '#f5efe1', tilt: 'rotate-3' },
    { href: '#examples', label: 'EXAMPLES', bg: '#0e7a4d', color: '#f5efe1', tilt: '-rotate-3' },
    ...(recentFilms.length > 0
      ? [{ href: '#recent', label: 'RECENT', bg: '#b83227', color: '#f5efe1', tilt: 'rotate-2' }]
      : []),
    { href: '#how-it-works', label: 'HOW IT WORKS', bg: '#134179', color: '#f5efe1', tilt: '-rotate-2' },
    ...(config
      ? [{ href: '#slate', label: `${config.limits.remainingGlobalFilms} LEFT`, bg: '#e6a829', color: '#141311', tilt: 'rotate-1' }]
      : []),
  ];

  return (
    <main className="relative z-10 w-full overflow-x-clip">
      {/* Right-edge tilted paper-tape quick nav (desktop) */}
      <nav
        aria-label="Page sections"
        className="hidden xl:flex fixed right-0 top-1/2 -translate-y-1/2 z-30 flex-col items-end gap-2.5 pr-0 pointer-events-none"
      >
        {tapeLinks.map((item) => (
          <a
            key={item.label}
            href={item.href}
            style={{ backgroundColor: item.bg, color: item.color }}
            className={`pointer-events-auto font-poster tracking-[0.06em] text-[12px] leading-none px-3 py-2 border-2 border-r-0 border-[#141311] zine-shadow-xs transition-transform duration-150 hover:-translate-x-1.5 hover:rotate-0 ${item.tilt}`}
          >
            {item.label}
          </a>
        ))}
      </nav>

      {/* BAND 1: Aged Newsprint Halftone Hero + Slate Form */}
      <section id="slate" className="w-full paper-cream text-[#141311] border-b-[4px] border-[#141311]">
        <div className="w-full max-w-[1140px] mx-auto px-5 sm:px-8 pt-10 sm:pt-14 pb-12 sm:pb-16 flex flex-col gap-10 sm:gap-12">
          {/* Extruded Poster Wordmark */}
          <header className="flex flex-col items-center text-center gap-4">
            <span className="font-mono text-[11px] font-medium uppercase tracking-[0.26em] text-[#5c574d]">
              Documentary Code Cinema
            </span>

            <div className="relative inline-flex items-center justify-center select-none px-8 sm:px-14 pt-3 pb-2">
              <SparkleMark className="w-6 h-6 sm:w-9 sm:h-9 absolute left-0 sm:left-2 bottom-2 sm:bottom-5" />
              <SparkleMark className="w-7 h-7 sm:w-9 sm:h-9 absolute right-1 sm:right-2 top-0 sm:-top-1" />
              <SparkleMark className="w-6 h-6 sm:w-10 sm:h-10 absolute right-0 sm:right-2 bottom-1 sm:bottom-3" />
              <h1
                className="flex flex-col items-center gap-1.5 sm:gap-2.5 leading-none tracking-[0.02em]"
                aria-label="Code to Reel"
              >
                <span className="font-poster uppercase text-[38px] sm:text-[62px] md:text-[74px] leading-[1.02] text-[#141311] tracking-[0.035em] whitespace-nowrap">
                  CODE{' '}
                  <span className="text-[#e6a829]" style={{ WebkitTextStroke: '1.5px #141311' }}>
                    TO
                  </span>
                </span>
                <span className="font-poster uppercase text-[84px] sm:text-[136px] md:text-[160px] leading-[0.9] wordmark-extrude">
                  <span className="text-[#b83227]">R</span>
                  <span className="text-[#b83227]">E</span>
                  <span className="text-[#0e7a4d]">E</span>
                  <span className="text-[#134179]">L</span>
                </span>
              </h1>
            </div>

            <p className="text-[15px] sm:text-[17px] font-medium text-[#3a362f] max-w-xl leading-[1.55] text-balance">
              Paste any public GitHub repository and watch a short narrated, animated film about how its code actually works.
            </p>

            <div className="inline-flex items-center px-3.5 py-1.5 bg-[#c85a1c] text-[#f5efe1] border-2 border-[#141311] zine-shadow-xs -rotate-2 select-none">
              <span className="font-display italic text-[13px] sm:text-[14px] leading-none tracking-[0.01em]">
                By{' '}
                <span className="font-poster not-italic uppercase tracking-[0.06em] text-[13.5px] sm:text-[14.5px]">
                  Kshitij Patil
                </span>
              </span>
            </div>
          </header>

          {/* Tilted Plum Note + Tactile Print Slate Card */}
          <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 lg:gap-8 items-start">
            <aside
              aria-label="About Code to Reel"
              className="hidden lg:flex flex-col gap-2 bg-[#58498e] text-[#f5efe1] border-2 border-[#141311] p-5 zine-shadow lg:-rotate-2 lg:mt-4"
            >
              <span className="font-poster tracking-[0.08em] text-[15px] text-[#e6a829]">
                REAL CODE, ON FILM
              </span>
              <p className="text-[13px] leading-[1.55] text-[#f5efe1]/95 font-medium">
                No fake summaries. Every chapter, diagram, line highlight, and citation comes straight from the packed source tree.
              </p>
            </aside>

            <section aria-label="Film slate repository input" className="w-full">
              <form
                onSubmit={handleSubmit}
                className="bg-[#f5efe1] border-2 border-[#141311] zine-shadow-lg"
              >
                {/* Top Clapperboard Header Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-[0.95fr_2.1fr_0.65fr] border-b-2 border-[#141311] bg-[#e6dec9] text-[10px] font-bold uppercase tracking-[0.18em] text-[#3a362f]">
                  <div className="hidden sm:flex px-4 py-3 border-r-2 border-[#141311] flex-col gap-0.5 justify-center">
                    <span>Production</span>
                    <span className="font-poster text-[#141311] text-[16px] leading-none tracking-[0.03em]">
                      CODE TO REEL
                    </span>
                  </div>
                  <div className="px-4 sm:px-5 py-2.5 sm:border-r-2 border-[#141311] flex flex-col gap-1.5">
                    <span>Cut / Scenes</span>
                    <div
                      role="radiogroup"
                      aria-label="Film length preset"
                      className="grid grid-cols-3 border-2 border-[#141311] bg-[#f5efe1]"
                    >
                      {FILM_LENGTH_PRESETS.map((preset, idx) => {
                        const active = lengthPreset === preset.key;
                        return (
                          <button
                            key={preset.key}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => onLengthPresetChange(preset.key)}
                            className={`px-2 py-1.5 text-[10.5px] font-mono font-semibold tracking-[0.04em] transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                              idx > 0 ? 'border-l-2 border-[#141311]' : ''
                            } ${
                              active
                                ? 'bg-[#141311] text-[#e6a829]'
                                : 'text-[#3a362f] hover:bg-[#e6a829]/30 hover:text-[#141311]'
                            }`}
                          >
                            <span className="uppercase">{preset.label}</span>
                            <span className={active ? 'text-[#f5efe1] tabular-nums' : 'text-[#5c574d] tabular-nums'}>
                              {preset.rangeLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="hidden sm:flex px-5 py-3 flex-col gap-0.5 justify-center">
                    <span>Take</span>
                    <span className="font-poster text-[#b83227] text-[18px] leading-none tabular-nums">
                      01
                    </span>
                  </div>
                </div>

                {/* Wide REPO URL Row */}
                <div className="px-4 sm:px-6 py-5 sm:py-6 flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-5">
                  <div className="flex-1 min-w-0">
                    <label
                      htmlFor="repo-url-input"
                      className="block font-poster text-[13px] tracking-[0.1em] uppercase text-[#141311] mb-2"
                    >
                      Repository URL
                    </label>
                    <input
                      id="repo-url-input"
                      type="text"
                      value={repoUrl}
                      onChange={(e) => {
                        setRepoUrl(e.target.value);
                        if (inputHint) setInputHint(null);
                      }}
                      placeholder="https://github.com/owner/repository"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full bg-[#fffaf0] border-2 border-[#141311] focus:border-[#b83227] focus:outline-none px-3.5 py-2.5 font-mono text-[14px] text-[#141311] placeholder:text-[#787165] transition-colors"
                    />
                    {inputHint && (
                      <p className="mt-2 text-[12px] font-semibold text-[#b83227]" role="alert">
                        {inputHint}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => trySubmit(true)}
                      className="px-4 py-3 text-[12px] font-bold uppercase tracking-[0.12em] bg-[#efe8d7] text-[#141311] border-2 border-[#141311] zine-shadow-xs hover:-translate-y-0.5 hover:bg-[#e6a829] transition-[transform,background-color] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#134179]"
                    >
                      Inspect
                    </button>
                    <button
                      type="submit"
                      className="px-6 py-3 bg-[#b83227] text-[#f5efe1] border-2 border-[#141311] zine-shadow-sm hover:-translate-y-0.5 hover:bg-[#a12a20] text-[12px] font-bold uppercase tracking-[0.14em] transition-[transform,background-color] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#141311]"
                    >
                      Roll film
                    </button>
                  </div>
                </div>

                {/* Optional Browser-Only Token Bar */}
                <div className="px-4 sm:px-6 py-3 border-t-2 border-[#141311]/15 bg-[#efe8d7]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <button
                      type="button"
                      onClick={() => setShowToken((v) => !v)}
                      className="font-semibold text-[#134179] hover:text-[#b83227] underline underline-offset-4 decoration-2 transition-colors cursor-pointer"
                    >
                      {showToken ? 'Hide optional GitHub token' : 'Optional GitHub token'}
                    </button>
                    <span className="text-[#4d483f]">
                      GitHub requests run in your browser — any token stays in memory and never reaches our server.
                    </span>
                  </div>
                  {config && (
                    <span className="text-[11px] font-bold text-[#141311] font-mono tabular-nums whitespace-nowrap shrink-0">
                      {config.limits.remainingGlobalFilms} daily films left
                    </span>
                  )}
                </div>

                {showToken && (
                  <div className="px-4 sm:px-6 pb-4 pt-3 border-t-2 border-[#141311]/15 bg-[#e6dec9]/60">
                    <label
                      htmlFor="github-token-input"
                      className="block text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#3a362f] mb-1.5"
                    >
                      GitHub personal access token (memory only)
                    </label>
                    <div className="flex items-center gap-3">
                      <input
                        id="github-token-input"
                        type="password"
                        value={token}
                        onChange={(e) => onTokenChange(e.target.value)}
                        placeholder="ghp_... (optional, raises GitHub API rate limit)"
                        autoComplete="off"
                        className="flex-1 bg-[#fffaf0] border-2 border-[#141311] focus:border-[#134179] focus:outline-none px-3 py-1.5 font-mono text-[12px] text-[#141311] placeholder:text-[#787165]"
                      />
                      {token && (
                        <button
                          type="button"
                          onClick={() => onTokenChange('')}
                          className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#b83227] hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </form>
            </section>
          </div>

          {/* Poster Tagline Strip (Screenshot 1 energy) */}
          <div className="pt-2">
            <div className="font-poster text-center uppercase text-[34px] sm:text-[56px] md:text-[68px] leading-[0.95] tracking-[0.015em] text-[#141311] text-balance">
              DOCUMENTARY CINEMA FOR OPEN CODE
            </div>
            <div className="mt-3 h-[4px] w-full bg-[#141311]" />
          </div>
        </div>
      </section>

      {/* BAND 2: Matte Charcoal Screening Room with Fanned Framed Cream Cards (Screenshot 2) */}
      {examples.length > 0 && (
        <section
          id="examples"
          aria-label="Example films"
          className="w-full paper-charcoal text-[#f3ecdc] py-16 sm:py-24 border-b-[4px] border-[#141311]"
        >
          <div className="w-full max-w-[1140px] mx-auto px-5 sm:px-8 flex flex-col gap-10 sm:gap-12">
            <div className="flex flex-col items-center text-center gap-3 max-w-2xl mx-auto">
              <span className="font-mono text-[11px] uppercase tracking-[0.26em] text-[#e6a829]">
                Screening room — Pre-generated, zero API calls
              </span>
              <h2 className="font-sans font-semibold text-[22px] sm:text-[28px] leading-[1.3] text-[#f3ecdc] text-balance">
                What if reading a codebase felt like watching a short film? Start instantly with a screening copy.
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8 lg:gap-7 items-stretch pt-2">
              {examples.map((ex, idx) => {
                const style = EXAMPLE_FRAMES[idx % EXAMPLE_FRAMES.length];
                return (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => onPlayExample(ex)}
                    style={{ borderColor: style.border }}
                    className={`group relative bg-[#f3ecdc] text-[#141311] border-[6px] p-6 sm:p-7 flex flex-col items-center text-center justify-between gap-5 min-h-[290px] zine-shadow-lg transition-transform duration-200 hover:rotate-0 hover:-translate-y-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e6a829] ${style.tilt}`}
                  >
                    <div className="w-full flex items-center justify-between text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#5c574d] tabular-nums">
                      <span>Reel {String(idx + 1).padStart(2, '0')} · {ex.language}</span>
                      <span>{formatTimecode(ex.durationSeconds)}</span>
                    </div>

                    <div className="flex flex-col items-center gap-3">
                      <h3 className="font-display font-bold text-[26px] sm:text-[30px] leading-[1.08] text-[#141311] text-balance">
                        {ex.title}
                      </h3>
                      <p className="text-[13px] text-[#4a453c] leading-[1.5] line-clamp-3 max-w-[260px]">
                        {ex.logline}
                      </p>
                    </div>

                    <div className="w-full flex flex-col items-center gap-3 pt-1">
                      <span
                        style={{ backgroundColor: style.btn, color: style.text }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 border-2 border-[#141311] zine-shadow-xs text-[11.5px] font-bold uppercase tracking-[0.14em] transition-transform duration-150 group-hover:translate-x-0.5"
                      >
                        <Play className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true" />
                        Watch reel
                      </span>
                      <span className="font-mono text-[10.5px] text-[#5c574d] truncate max-w-full">
                        {ex.fullName} · {ex.sceneCount} ch · {ex.audioMode === 'gemini' ? 'studio voice' : 'web speech'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* BAND 3: Signal Red Recently Screened Band (Screenshot 3 — shown only when user has history) */}
      {recentFilms.length > 0 && (
        <section
          id="recent"
          aria-label="Recently screened films"
          className="w-full paper-red text-[#f3ecdc] py-14 sm:py-20 border-b-[4px] border-[#141311]"
        >
          <div className="w-full max-w-[1140px] mx-auto px-5 sm:px-8 flex flex-col gap-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <h2 className="font-poster uppercase text-[48px] sm:text-[68px] leading-[0.9] tracking-[0.02em] text-[#f3ecdc]">
                RECENTLY SCREENED
              </h2>
              <button
                type="button"
                onClick={onClearRecentFilms}
                className="self-start sm:self-auto px-4 py-2 bg-[#141311] text-[#f3ecdc] border-2 border-[#141311] text-[11px] font-bold uppercase tracking-[0.14em] hover:bg-[#f3ecdc] hover:text-[#141311] transition-colors cursor-pointer"
              >
                Clear history
              </button>
            </div>
            <div className="h-[4px] w-full bg-[#f3ecdc]" />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              {recentFilms.map((entry) => (
                <div
                  key={entry.cacheKey}
                  className="group bg-[#f3ecdc] text-[#141311] border-2 border-[#141311] zine-shadow-sm flex items-center justify-between gap-3 px-4 py-3.5 transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <button
                    type="button"
                    onClick={() => onOpenRecentFilm(entry)}
                    className="flex-1 min-w-0 flex flex-col gap-1 text-left cursor-pointer"
                  >
                    <span className="font-display font-bold text-[20px] leading-tight text-[#141311] group-hover:text-[#b83227] transition-colors truncate">
                      {entry.title}
                    </span>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-[#5c574d] tabular-nums">
                      <span className="text-[#134179] font-semibold truncate">{entry.fullName}</span>
                      <span>{entry.language}</span>
                      <span>{entry.sceneCount} ch</span>
                      <span>{formatTimecode(entry.durationSeconds)}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveRecentFilm(entry.cacheKey)}
                    aria-label={`Remove ${entry.title} from recently screened`}
                    className="p-2 text-[#5c574d] hover:text-[#b83227] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* BAND 4: Aged Cream Editorial Proof Strip (Screenshot 4) */}
      <section
        id="how-it-works"
        aria-label="How Code to Reel works"
        className="w-full paper-cream text-[#141311] py-16 sm:py-24"
      >
        <div className="w-full max-w-[1140px] mx-auto px-5 sm:px-8 flex flex-col gap-10">
          <div className="relative flex flex-col items-center text-center">
            <h2 className="font-poster uppercase text-[42px] sm:text-[68px] md:text-[84px] leading-[0.94] tracking-[0.015em] text-[#141311] text-balance">
              HOW CODE TO REEL WORKS
            </h2>
            <div className="mt-3 h-[4px] w-full max-w-4xl bg-[#141311]" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-10 md:gap-8 text-center pt-2">
            <div className="flex flex-col items-center gap-3">
              <div className="font-poster text-[48px] sm:text-[56px] leading-none text-[#b83227]">
                01. READ
              </div>
              <p className="text-[14px] text-[#3a362f] leading-[1.6] max-w-xs">
                Your browser fetches the repository tree, commits, and source files directly from GitHub, filtering out noise and ranking the core modules.
              </p>
            </div>
            <div className="flex flex-col items-center gap-3">
              <div className="font-poster text-[48px] sm:text-[56px] leading-none text-[#0e7a4d]">
                02. DIRECT
              </div>
              <p className="text-[14px] text-[#3a362f] leading-[1.6] max-w-xs">
                Code to Reel drafts a grounded screenplay with verified file paths, line ranges, dependency edges, and commit history — then pairs it with narration.
              </p>
            </div>
            <div className="flex flex-col items-center gap-3">
              <div className="font-poster text-[48px] sm:text-[56px] leading-none text-[#134179]">
                03. INSPECT
              </div>
              <p className="text-[14px] text-[#3a362f] leading-[1.6] max-w-xs">
                Pause any frame to inspect architecture nodes, click highlighted code lines, ask the director questions, or export standalone HTML, SRT, and notes.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className="w-full bg-[#141311] text-[#f5efe1]/85 border-t-[4px] border-[#141311] py-5 px-5 sm:px-8">
        <div className="w-full max-w-[1140px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
          <span className="font-poster uppercase tracking-[0.06em] text-[15px] text-[#e6a829]">
            Code to Reel
          </span>
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5efe1]/75">
            By Kshitij Patil
          </span>
        </div>
      </footer>
    </main>
  );
}
