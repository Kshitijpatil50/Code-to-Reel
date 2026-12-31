import type { FilmPayload } from '../../shared/types.ts';

/**
 * Derive 3–4 concise, repo-grounded starter questions strictly from real film data.
 * Never invents files, symbols, or claims outside the film payload.
 */
export function buildStarterQuestions(film: FilmPayload): string[] {
  const questions: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (q: string) => {
    const clean = q.trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key) || questions.length >= 4) return;
    seen.add(key);
    questions.push(clean);
  };

  // 1. Most-imported module from real dependency edges (if available)
  if (film.edges.length > 0) {
    const inbound = new Map<string, number>();
    for (const edge of film.edges) {
      inbound.set(edge.to, (inbound.get(edge.to) ?? 0) + 1);
    }
    let topPath = '';
    let topCount = 0;
    for (const [path, count] of inbound.entries()) {
      if (count > topCount) {
        topPath = path;
        topCount = count;
      }
    }
    if (topPath) {
      pushUnique(`Why do other modules depend on ${topPath}?`);
    }
  }

  // 2. First request_flow chapter title
  const flowScene = film.screenplay.scenes.find((s) => s.visual.type === 'request_flow');
  if (flowScene && flowScene.visual.type === 'request_flow' && flowScene.visual.flowTitle.trim()) {
    pushUnique(`Walk me through the "${flowScene.visual.flowTitle.trim()}" flow step by step.`);
  }

  // 3. First code_focus file
  const codeScene = film.screenplay.scenes.find((s) => s.visual.type === 'code_focus');
  if (codeScene && codeScene.visual.type === 'code_focus' && codeScene.visual.path.trim()) {
    pushUnique(`What edge cases does ${codeScene.visual.path.trim()} handle?`);
  }

  // 4. First gotcha topic
  const gotchaScene = film.screenplay.scenes.find((s) => s.visual.type === 'gotchas');
  if (
    gotchaScene &&
    gotchaScene.visual.type === 'gotchas' &&
    gotchaScene.visual.items[0]?.title.trim()
  ) {
    pushUnique(`How does the code deal with "${gotchaScene.visual.items[0].title.trim()}"?`);
  }

  // 5. Fallback grounded in actual entry manifest file or repo name
  const firstIncluded = film.manifest.find((m) => m.status === 'included')?.path;
  if (questions.length < 3 && firstIncluded) {
    pushUnique(`What is the main responsibility of ${firstIncluded}?`);
  }
  if (questions.length < 3) {
    pushUnique(`How does ${film.meta.repo} handle invalid inputs or errors?`);
  }

  return questions.slice(0, 4);
}
