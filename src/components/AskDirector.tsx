import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { SHARED_LIMITS } from '../../shared/limits';
import type { FilmPayload } from '../../shared/types';
import { askDirector } from '../lib/api';
import { buildStarterQuestions } from '../lib/directorPrompts';
import {
  clearFilmAskHistory,
  loadFilmSession,
  saveFilmAskEntry,
  type SavedAskEntry,
} from '../lib/filmSession';
import { findChaptersForPath } from '../lib/sceneLookup';

interface AskDirectorProps {
  film: FilmPayload;
  initialQuestion?: string | null;
  onConsumeInitialQuestion?: () => void;
  onClose: () => void;
  onResume: () => void;
  onJumpToChapter?: (sceneIndex: number) => void;
}

export function AskDirector({
  film,
  initialQuestion = null,
  onConsumeInitialQuestion,
  onClose,
  onResume,
  onJumpToChapter,
}: AskDirectorProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<SavedAskEntry[]>(
    () => loadFilmSession(film.cacheKey).askHistory,
  );
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const hasContext = Boolean(film.packedContext?.trim());
  const starterQuestions = useMemo(() => buildStarterQuestions(film), [film]);

  useEffect(() => {
    setHistory(loadFilmSession(film.cacheKey).askHistory);
  }, [film.cacheKey]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (initialQuestion && initialQuestion.trim()) {
      setQuestion(initialQuestion.slice(0, SHARED_LIMITS.maxQuestionLength));
      onConsumeInitialQuestion?.();
      inputRef.current?.focus();
    }
  }, [initialQuestion, onConsumeInitialQuestion]);

  const submitQuestion = async (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed.length < 2 || loading) return;

    const context = film.packedContext?.trim();
    if (!context) {
      setError('Repository source context is not loaded for this film.');
      return;
    }

    setQuestion(trimmed);
    setLoading(true);
    setError(null);
    try {
      const response = await askDirector({
        question: trimmed,
        meta: film.meta,
        treePaths: film.treePaths,
        packedContext: context,
      });
      const entry: SavedAskEntry = {
        q: trimmed,
        a: response,
        askedAt: new Date().toISOString(),
      };
      const updated = saveFilmAskEntry(film.cacheKey, entry);
      setHistory(updated.askHistory);
      setQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not answer that question.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitQuestion(question);
  };

  const handleClearHistory = () => {
    const updated = clearFilmAskHistory(film.cacheKey);
    setHistory(updated.askHistory);
  };

  return (
    <aside
      role="dialog"
      aria-modal="true"
      aria-label="Ask the director"
      className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-md bg-[#f5efe1] text-[#141311] border-l-[3px] border-[#141311] shadow-[-6px_0_0_rgba(20,19,17,0.85)] flex flex-col"
    >
      <div className="px-6 py-5 bg-[#b83227] text-[#f5efe1] border-b-[3px] border-[#141311] flex items-center justify-between gap-4">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[#e6a829] block">
            Director&apos;s Note · Paused
          </span>
          <h2 className="font-poster uppercase text-[30px] leading-[1.0] tracking-[0.02em] text-[#f5efe1]">
            Ask the director
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close director panel"
          className="p-2 bg-[#f5efe1] text-[#141311] border-2 border-[#141311] zine-shadow-xs hover:bg-[#e6a829] cursor-pointer transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="px-6 py-5 border-b-2 border-[#141311] bg-[#e6dec9]/65 flex flex-col gap-3">
        <label
          htmlFor="ask-director-input"
          className="text-[12px] font-medium text-[#3a362f] leading-snug"
        >
          Questions are answered strictly from the packed source files for <strong className="font-semibold text-[#141311]">{film.meta.fullName}</strong>.
        </label>
        <textarea
          ref={inputRef}
          id="ask-director-input"
          value={question}
          onChange={(e) => setQuestion(e.target.value.slice(0, SHARED_LIMITS.maxQuestionLength))}
          placeholder={hasContext ? 'How are errors handled here?' : 'Source context unavailable'}
          disabled={!hasContext}
          rows={3}
          className="w-full bg-[#fffaf0] border-2 border-[#141311] focus:border-[#134179] focus:outline-none p-3 text-[13px] text-[#141311] placeholder:text-[#787165] resize-none disabled:opacity-50"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-[10.5px] font-semibold text-[#5c574d] tabular-nums">
            {question.length}/{SHARED_LIMITS.maxQuestionLength}
          </span>
          <button
            type="submit"
            disabled={!hasContext || loading || question.trim().length < 2}
            className="px-5 py-2 bg-[#141311] text-[#e6a829] border-2 border-[#141311] zine-shadow-xs text-[11px] font-bold uppercase tracking-[0.16em] hover:bg-[#b83227] hover:text-[#f5efe1] disabled:opacity-40 cursor-pointer transition-colors"
          >
            {loading ? 'Checking code…' : 'Ask'}
          </button>
        </div>
        {!hasContext && !error && (
          <p className="text-[12px] text-[#5c574d]">
            Repository source context is not loaded for this film.
          </p>
        )}
        {error && <p className="text-[12px] font-semibold text-[#b83227]">{error}</p>}
      </form>

      <div className="flex-1 overflow-y-auto px-6 py-5 flex flex-col gap-5">
        {history.length === 0 ? (
          <div className="flex flex-col gap-4">
            <p className="text-[13px] text-[#3a362f] leading-relaxed">
              Pause at any moment to ask about a function, file, or design choice. Cited file paths are verified against the real repository tree.
            </p>
            {hasContext && starterQuestions.length > 0 && (
              <div className="flex flex-col gap-2" data-testid="ask-starter-questions">
                <span className="font-poster text-[13px] uppercase tracking-[0.08em] text-[#134179]">
                  Suggested questions
                </span>
                <div className="flex flex-col gap-2">
                  {starterQuestions.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={loading}
                      onClick={() => submitQuestion(prompt)}
                      className="text-left px-3.5 py-2.5 bg-[#fffaf0] border-2 border-[#141311] zine-shadow-xs text-[12.5px] font-medium text-[#141311] hover:bg-[#e6a829] transition-colors cursor-pointer disabled:opacity-45 leading-snug"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between border-b-2 border-[#141311] pb-2">
              <span className="font-poster text-[14px] uppercase tracking-[0.08em] text-[#141311]">
                Saved notes ({history.length})
              </span>
              <button
                type="button"
                onClick={handleClearHistory}
                className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#b83227] hover:underline cursor-pointer"
              >
                Clear history
              </button>
            </div>
            {history.map((item, idx) => (
              <div key={`${item.askedAt}-${idx}`} className="flex flex-col gap-2 pb-5 border-b-2 border-[#141311]/12">
                <div className="text-[12px] font-semibold text-[#58498e] italic">“{item.q}”</div>
                <p className="text-[13.5px] text-[#141311] leading-[1.6]">{item.a.answer}</p>
                {!item.a.answeredByCode && (
                  <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#b83227]">
                    Not answered by packed code
                  </span>
                )}
                {item.a.citedPaths.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1 font-mono text-[11px]">
                    {item.a.citedPaths.map((p) => {
                      const match = onJumpToChapter
                        ? findChaptersForPath(film.screenplay.scenes, p)[0]
                        : undefined;
                      if (match && onJumpToChapter) {
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => {
                              onJumpToChapter(match.sceneIndex);
                              onClose();
                            }}
                            title={`Jump to Chapter ${match.sceneIndex + 1}: ${match.chapterTitle}`}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-[#fffaf0] border border-[#141311] text-[#134179] hover:bg-[#134179] hover:text-[#f5efe1] transition-colors cursor-pointer"
                          >
                            <span>{p}</span>
                            <span className="text-[9.5px] font-bold uppercase tracking-[0.1em]">
                              Ch {String(match.sceneIndex + 1).padStart(2, '0')}
                            </span>
                          </button>
                        );
                      }
                      return (
                        <span key={p} className="text-[#134179] font-medium">
                          {p}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </>
        )}
      </div>

      <div className="px-6 py-4 border-t-[3px] border-[#141311] bg-[#e6dec9] flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onResume}
          className="px-5 py-2 bg-[#0e7a4d] text-[#f5efe1] border-2 border-[#141311] zine-shadow-xs text-[11px] font-bold uppercase tracking-[0.16em] hover:-translate-y-0.5 transition-transform cursor-pointer"
        >
          Resume film
        </button>
      </div>
    </aside>
  );
}
