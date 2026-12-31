import type { FilmLengthPreset, ScreenplayScene, VisualKind } from '../../shared/types.ts';

export interface ChapterMatch {
  sceneIndex: number;
  chapterTitle: string;
  visualType: VisualKind;
  isCodeFocus: boolean;
}

export interface LengthPresetMeta {
  key: FilmLengthPreset;
  label: string;
  rangeLabel: string;
  minScenes: number;
  maxScenes: number;
  guidance: string;
}

export const FILM_LENGTH_PRESETS: ReadonlyArray<LengthPresetMeta> = [
  {
    key: 'brief',
    label: 'Brief',
    rangeLabel: '5–7',
    minScenes: 5,
    maxScenes: 7,
    guidance:
      'Produce between 5 and 7 tight, brisk scenes covering the opening overview, core architecture or flow, one key code_focus excerpt, and the final gotchas scene.',
  },
  {
    key: 'standard',
    label: 'Standard',
    rangeLabel: '8–12',
    minScenes: 8,
    maxScenes: 12,
    guidance:
      'Produce between 8 and 12 balanced scenes giving a clear documentary arc with diverse visuals, key code_focus excerpts, and the final gotchas scene.',
  },
  {
    key: 'deep',
    label: 'Deep',
    rangeLabel: '12–14',
    minScenes: 12,
    maxScenes: 14,
    guidance:
      'Produce between 12 and 14 thorough scenes, spending extra chapters on code_focus walkthroughs of core modules, nuanced request/call flows, dependency edges, and finishing with the gotchas scene.',
  },
];

export function getLengthPresetMeta(preset?: FilmLengthPreset): LengthPresetMeta {
  return FILM_LENGTH_PRESETS.find((p) => p.key === preset) ?? FILM_LENGTH_PRESETS[1];
}

export function normalizeRepoPath(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .replace(/\/+/g, '/');
}

function sceneReferencesPath(scene: ScreenplayScene, normalizedTarget: string): boolean {
  const v = scene.visual;
  if (v.type === 'code_focus') {
    return normalizeRepoPath(v.path) === normalizedTarget;
  }
  if (v.type === 'request_flow') {
    return v.steps.some((st) => normalizeRepoPath(st.path) === normalizedTarget);
  }
  if (v.type === 'architecture') {
    return v.nodes.some((n) =>
      n.sourcePaths.some((sp) => normalizeRepoPath(sp) === normalizedTarget),
    );
  }
  if (v.type === 'file_tree') {
    return v.highlightedPaths.some((hp) => normalizeRepoPath(hp.path) === normalizedTarget);
  }
  if (v.type === 'dependency_map') {
    return v.modulePaths.some((mp) => normalizeRepoPath(mp) === normalizedTarget);
  }
  return false;
}

/**
 * Find screenplay chapters that directly reference a given repository file path.
 * Prioritizes `code_focus` chapters first, then request flows, then other scenes in playback order.
 */
export function findChaptersForPath(
  scenes: ReadonlyArray<ScreenplayScene>,
  targetPath: string,
): ChapterMatch[] {
  const norm = normalizeRepoPath(targetPath);
  if (!norm) return [];

  const matches: ChapterMatch[] = [];
  for (let i = 0; i < scenes.length; i += 1) {
    const scene = scenes[i];
    if (sceneReferencesPath(scene, norm)) {
      matches.push({
        sceneIndex: i,
        chapterTitle: scene.chapterTitle,
        visualType: scene.visual.type,
        isCodeFocus: scene.visual.type === 'code_focus',
      });
    }
  }

  return matches.sort((a, b) => {
    if (a.isCodeFocus !== b.isCodeFocus) return a.isCodeFocus ? -1 : 1;
    const aFlow = a.visualType === 'request_flow';
    const bFlow = b.visualType === 'request_flow';
    if (aFlow !== bFlow) return aFlow ? -1 : 1;
    return a.sceneIndex - b.sceneIndex;
  });
}

/**
 * Find the best matching chapter for any of the candidate paths (useful for architecture nodes with multiple sourcePaths).
 */
export function findBestChapterForPaths(
  scenes: ReadonlyArray<ScreenplayScene>,
  paths: ReadonlyArray<string>,
  excludeSceneIndex?: number,
): ChapterMatch | null {
  const all: ChapterMatch[] = [];
  const seen = new Set<number>();

  for (const p of paths) {
    for (const m of findChaptersForPath(scenes, p)) {
      if (excludeSceneIndex !== undefined && m.sceneIndex === excludeSceneIndex) continue;
      if (seen.has(m.sceneIndex)) continue;
      seen.add(m.sceneIndex);
      all.push(m);
    }
  }

  if (all.length === 0) return null;
  all.sort((a, b) => {
    if (a.isCodeFocus !== b.isCodeFocus) return a.isCodeFocus ? -1 : 1;
    const aFlow = a.visualType === 'request_flow';
    const bFlow = b.visualType === 'request_flow';
    if (aFlow !== bFlow) return aFlow ? -1 : 1;
    return a.sceneIndex - b.sceneIndex;
  });
  return all[0];
}
