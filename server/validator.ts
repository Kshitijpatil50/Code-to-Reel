import { SHARED_LIMITS } from '../shared/limits.ts';
import { ScreenplaySchema } from '../shared/schemas.ts';
import type {
  CommitSummary,
  DependencyEdge,
  SceneVisual,
  Screenplay,
  ScreenplayScene,
  ValidationIssue,
} from '../shared/types.ts';

export interface PackedFileSliceSource {
  path: string;
  totalLines: number;
  packedLines: number;
  truncated: boolean;
  lines: string[];
}

export interface ValidationContext {
  treePaths: string[];
  packedFiles: PackedFileSliceSource[];
  commits: CommitSummary[];
  edges: DependencyEdge[];
}

/**
 * Strip stray irrelevant visual properties that Gemini sometimes includes in a flattened schema.
 */
export function normalizeRawScreenplay(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = raw as { title?: unknown; logline?: unknown; scenes?: unknown };
  if (!Array.isArray(obj.scenes)) return raw;

  const usedIds = new Set<string>();
  const scenes = obj.scenes.map((sceneRaw) => {
    if (!sceneRaw || typeof sceneRaw !== 'object') return sceneRaw;
    const s = sceneRaw as {
      id?: unknown;
      chapterTitle?: unknown;
      narration?: unknown;
      estimatedSeconds?: unknown;
      visual?: Record<string, unknown>;
    };
    const v = s.visual;
    if (!v || typeof v !== 'object') return sceneRaw;

    let cleanVisual: Record<string, unknown> = { type: v.type };
    switch (v.type) {
      case 'architecture':
        cleanVisual = {
          type: 'architecture',
          nodes: Array.isArray(v.nodes) ? v.nodes : [],
          edges: Array.isArray(v.edges) ? v.edges : [],
        };
        break;
      case 'request_flow':
        cleanVisual = {
          type: 'request_flow',
          flowTitle: typeof v.flowTitle === 'string' && v.flowTitle.trim() ? v.flowTitle.trim() : 'Execution flow',
          steps: Array.isArray(v.steps) ? v.steps : [],
        };
        break;
      case 'file_tree':
        cleanVisual = {
          type: 'file_tree',
          highlightedPaths: Array.isArray(v.highlightedPaths) ? v.highlightedPaths : [],
        };
        break;
      case 'code_focus':
        cleanVisual = {
          type: 'code_focus',
          path: v.path,
          startLine: typeof v.startLine === 'number' ? Math.round(v.startLine) : v.startLine,
          endLine: typeof v.endLine === 'number' ? Math.round(v.endLine) : v.endLine,
          highlights: Array.isArray(v.highlights)
            ? v.highlights.map((h) =>
                h && typeof h === 'object'
                  ? {
                      startLine:
                        typeof (h as { startLine?: unknown }).startLine === 'number'
                          ? Math.round((h as { startLine: number }).startLine)
                          : (h as { startLine?: unknown }).startLine,
                      endLine:
                        typeof (h as { endLine?: unknown }).endLine === 'number'
                          ? Math.round((h as { endLine: number }).endLine)
                          : (h as { endLine?: unknown }).endLine,
                      caption: (h as { caption?: unknown }).caption,
                    }
                  : h,
              )
            : [],
        };
        break;
      case 'dependency_map':
        cleanVisual = {
          type: 'dependency_map',
          modulePaths: Array.isArray(v.modulePaths) ? v.modulePaths : [],
        };
        break;
      case 'timeline':
        cleanVisual = {
          type: 'timeline',
          milestones: Array.isArray(v.milestones) ? v.milestones : [],
        };
        break;
      case 'stats':
        cleanVisual = {
          type: 'stats',
          featuredStats: Array.isArray(v.featuredStats) ? v.featuredStats : [],
          note: typeof v.note === 'string' && v.note.trim() ? v.note.trim() : 'Computed directly from repository metadata.',
        };
        break;
      case 'gotchas':
        cleanVisual = {
          type: 'gotchas',
          items: Array.isArray(v.items) ? v.items : [],
          improvement: v.improvement,
        };
        break;
      case 'text_fallback':
        cleanVisual = {
          type: 'text_fallback',
          summary: typeof v.summary === 'string' ? v.summary : '',
        };
        break;
      default:
        cleanVisual = v;
    }

    const baseId = typeof s.id === 'string' && s.id.trim() ? s.id.trim() : 'scene';
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);

    return {
      id,
      chapterTitle: s.chapterTitle,
      narration: s.narration,
      estimatedSeconds: s.estimatedSeconds,
      visual: cleanVisual,
    };
  });

  return {
    title: obj.title,
    logline: obj.logline,
    scenes,
  };
}

function detectLanguage(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.mts') || lower.endsWith('.cts')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return 'javascript';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'yaml';
  if (lower.endsWith('.html') || lower.endsWith('.htm') || lower.endsWith('.xml') || lower.endsWith('.svg')) return 'html';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'css';
  if (lower.endsWith('.sh') || lower.endsWith('.bash')) return 'bash';
  if (lower.endsWith('.md')) return 'markdown';
  return 'text';
}

function normalizePath(p: string): string {
  return p.trim().replace(/^\.?\//, '').replace(/\\/g, '/');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function symbolAppearsInLines(symbol: string, lines: string[]): boolean {
  const trimmed = symbol
    .trim()
    .replace(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|def|const|let|var)\s+/i, '')
    .replace(/\(.*\)$/, '')
    .trim();
  if (!trimmed) return false;
  const content = lines.join('\n');

  // If the symbol has dots (e.g. Router.get or app.use), check exact substring or trailing identifier
  if (content.includes(trimmed)) return true;
  const parts = trimmed.split(/[.#:]/).filter(Boolean);
  const last = parts[parts.length - 1];
  if (last && last.length >= 2) {
    const re = new RegExp(`\\b${escapeRegExp(last)}\\b`);
    if (re.test(content)) return true;
  }
  return false;
}

function findMatchingCommit(sha: string, commits: CommitSummary[]): CommitSummary | undefined {
  const clean = sha.trim().toLowerCase();
  if (clean.length < 4) return undefined;
  return (
    commits.find(
      (c) => c.sha.toLowerCase() === clean || c.shortSha.toLowerCase() === clean,
    ) ??
    commits.find(
      (c) => c.sha.toLowerCase().startsWith(clean) || clean.startsWith(c.shortSha.toLowerCase()),
    )
  );
}

/**
 * Validate screenplay with Zod AND code-level factual checks against the real repo snapshot.
 */
export function validateScreenplay(
  rawInput: unknown,
  ctx: ValidationContext,
): { screenplay: Screenplay | null; issues: ValidationIssue[] } {
  const normalized = normalizeRawScreenplay(rawInput);
  const parsed = ScreenplaySchema.safeParse(normalized);

  if (!parsed.success) {
    const issues: ValidationIssue[] = parsed.error.issues.map((iss) => ({
      sceneId:
        iss.path[0] === 'scenes' && typeof iss.path[1] === 'number'
          ? `scenes[${iss.path[1]}]`
          : 'root',
      field: iss.path.join('.') || 'root',
      message: iss.message,
    }));
    return { screenplay: null, issues };
  }

  const screenplay = parsed.data as Screenplay;
  const treeSet = new Set(ctx.treePaths.map(normalizePath));
  const packedMap = new Map(ctx.packedFiles.map((f) => [normalizePath(f.path), f]));
  const issues: ValidationIssue[] = [];

  for (const scene of screenplay.scenes) {
    const v = scene.visual;

    if (v.type === 'architecture') {
      const nodeIds = new Set(v.nodes.map((n) => n.id));
      for (const n of v.nodes) {
        for (const sp of n.sourcePaths) {
          const norm = normalizePath(sp);
          if (!treeSet.has(norm)) {
            issues.push({
              sceneId: scene.id,
              field: `nodes.${n.id}.sourcePaths`,
              message: `Path "${sp}" does not exist in the repository tree.`,
            });
          }
        }
      }
      for (const e of v.edges) {
        if (!nodeIds.has(e.from)) {
          issues.push({
            sceneId: scene.id,
            field: 'edges.from',
            message: `Edge references missing node id "${e.from}".`,
          });
        }
        if (!nodeIds.has(e.to)) {
          issues.push({
            sceneId: scene.id,
            field: 'edges.to',
            message: `Edge references missing node id "${e.to}".`,
          });
        }
      }
    } else if (v.type === 'request_flow') {
      for (let i = 0; i < v.steps.length; i += 1) {
        const step = v.steps[i];
        const norm = normalizePath(step.path);
        if (!treeSet.has(norm)) {
          issues.push({
            sceneId: scene.id,
            field: `steps[${i}].path`,
            message: `Path "${step.path}" does not exist in the repository tree.`,
          });
          continue;
        }
        const packed = packedMap.get(norm);
        if (!packed) {
          issues.push({
            sceneId: scene.id,
            field: `steps[${i}].symbol`,
            message: `File "${step.path}" was not in the packed context, so symbol "${step.symbol}" cannot be verified.`,
          });
        } else if (!symbolAppearsInLines(step.symbol, packed.lines)) {
          issues.push({
            sceneId: scene.id,
            field: `steps[${i}].symbol`,
            message: `Symbol "${step.symbol}" does not appear in "${step.path}".`,
          });
        }
      }
    } else if (v.type === 'file_tree') {
      for (let i = 0; i < v.highlightedPaths.length; i += 1) {
        const hp = v.highlightedPaths[i];
        if (!treeSet.has(normalizePath(hp.path))) {
          issues.push({
            sceneId: scene.id,
            field: `highlightedPaths[${i}].path`,
            message: `Path "${hp.path}" does not exist in the repository tree.`,
          });
        }
      }
    } else if (v.type === 'code_focus') {
      const norm = normalizePath(v.path);
      if (!treeSet.has(norm)) {
        issues.push({
          sceneId: scene.id,
          field: 'path',
          message: `Path "${v.path}" does not exist in the repository tree.`,
        });
        continue;
      }
      const packed = packedMap.get(norm);
      if (!packed) {
        issues.push({
          sceneId: scene.id,
          field: 'path',
          message: `File "${v.path}" is not in the packed context.`,
        });
        continue;
      }
      if (v.startLine < 1 || v.endLine < v.startLine) {
        issues.push({
          sceneId: scene.id,
          field: 'lineRange',
          message: `Invalid line range ${v.startLine}..${v.endLine} for "${v.path}".`,
        });
      } else if (v.endLine > packed.packedLines || v.endLine > packed.lines.length) {
        issues.push({
          sceneId: scene.id,
          field: 'endLine',
          message: `Line ${v.endLine} exceeds packed lines (1..${packed.lines.length}) for "${v.path}".`,
        });
      } else if (v.endLine - v.startLine + 1 > SHARED_LIMITS.maxCodeFocusLines) {
        issues.push({
          sceneId: scene.id,
          field: 'lineRange',
          message: `code_focus spans ${v.endLine - v.startLine + 1} lines; max allowed is ${SHARED_LIMITS.maxCodeFocusLines}.`,
        });
      }
      for (let i = 0; i < v.highlights.length; i += 1) {
        const h = v.highlights[i];
        if (h.startLine < v.startLine || h.endLine > v.endLine || h.endLine < h.startLine) {
          issues.push({
            sceneId: scene.id,
            field: `highlights[${i}]`,
            message: `Highlight range ${h.startLine}..${h.endLine} must lie within ${v.startLine}..${v.endLine}.`,
          });
        }
      }
    } else if (v.type === 'dependency_map') {
      if (ctx.edges.length === 0) {
        issues.push({
          sceneId: scene.id,
          field: 'modulePaths',
          message: 'Repository has no parsed import edges for a dependency_map scene.',
        });
      } else {
        for (const mp of v.modulePaths) {
          if (!treeSet.has(normalizePath(mp))) {
            issues.push({
              sceneId: scene.id,
              field: 'modulePaths',
              message: `Module path "${mp}" does not exist in the repository tree.`,
            });
          }
        }
        const selected = new Set(v.modulePaths.map(normalizePath));
        const connected = ctx.edges.some(
          (e) => selected.has(normalizePath(e.from)) && selected.has(normalizePath(e.to)),
        );
        if (!connected) {
          issues.push({
            sceneId: scene.id,
            field: 'modulePaths',
            message: 'None of the selected modulePaths share a parsed import edge.',
          });
        }
      }
    } else if (v.type === 'timeline') {
      for (let i = 0; i < v.milestones.length; i += 1) {
        const m = v.milestones[i];
        if (!findMatchingCommit(m.sha, ctx.commits)) {
          issues.push({
            sceneId: scene.id,
            field: `milestones[${i}].sha`,
            message: `Commit SHA "${m.sha}" does not match any real commit from GitHub.`,
          });
        }
      }
    }
  }

  const lastScene = screenplay.scenes[screenplay.scenes.length - 1];
  if (!lastScene || lastScene.visual.type !== 'gotchas') {
    issues.push({
      sceneId: 'root',
      field: 'visual.type',
      message: 'The final scene must have visual.type = "gotchas".',
    });
  }

  return { screenplay, issues };
}

function narrationMakesUnverifiedClaim(narration: string, treeSet: Set<string>): boolean {
  // Check if narration cites explicit file paths that don't exist
  const pathLikeMatches = narration.match(/\b(?:[a-zA-Z0-9_-]+\/)+[a-zA-Z0-9_.-]+\.[a-zA-Z0-9]+\b/g) ?? [];
  for (const candidate of pathLikeMatches) {
    if (!treeSet.has(normalizePath(candidate))) {
      return true;
    }
  }
  return false;
}

/**
 * After optional repair, inject verbatim excerpts, real dependency edges, and real commit data.
 * Any scene that still fails is either dropped or downgraded to a plain text_fallback scene.
 */
export function finalizeScreenplay(
  screenplay: Screenplay,
  remainingIssues: ValidationIssue[],
  ctx: ValidationContext,
): {
  screenplay: Screenplay;
  droppedSceneIds: string[];
  downgradedSceneIds: string[];
} {
  const treeSet = new Set(ctx.treePaths.map(normalizePath));
  const packedMap = new Map(ctx.packedFiles.map((f) => [normalizePath(f.path), f]));
  const failingIds = new Set(
    remainingIssues
      .filter(
        (i) =>
          i.sceneId !== 'root' &&
          !(i.field === 'visual.type' && i.message.includes('final scene')),
      )
      .map((i) => i.sceneId),
  );

  const droppedSceneIds: string[] = [];
  const downgradedSceneIds: string[] = [];
  const finalScenes: ScreenplayScene[] = [];

  for (const scene of screenplay.scenes) {
    if (failingIds.has(scene.id)) {
      if (scene.visual.type === 'gotchas') {
        // Never drop gotchas if structure is valid (it only triggers if it wasn't last)
        finalScenes.push(scene);
        continue;
      }
      if (!narrationMakesUnverifiedClaim(scene.narration, treeSet)) {
        downgradedSceneIds.push(scene.id);
        finalScenes.push({
          ...scene,
          visual: {
            type: 'text_fallback',
            summary: scene.narration,
          },
        });
      } else {
        droppedSceneIds.push(scene.id);
      }
      continue;
    }

    const v = scene.visual;
    let enrichedVisual: SceneVisual = v;

    if (v.type === 'code_focus') {
      const packed = packedMap.get(normalizePath(v.path));
      if (!packed) {
        droppedSceneIds.push(scene.id);
        continue;
      }
      const start = Math.max(1, Math.min(v.startLine, packed.lines.length));
      const end = Math.max(
        start,
        Math.min(v.endLine, start + SHARED_LIMITS.maxCodeFocusLines - 1, packed.lines.length),
      );
      // Slice verbatim from fetched file — never alter source code!
      const excerpt = packed.lines.slice(start - 1, end).join('\n');
      enrichedVisual = {
        ...v,
        path: normalizePath(v.path),
        startLine: start,
        endLine: end,
        excerpt,
        language: detectLanguage(v.path),
        highlights: v.highlights.map((h) => {
          const clampedStart = Math.max(start, Math.min(h.startLine, end));
          const clampedEnd = Math.max(clampedStart, Math.min(h.endLine, end));
          return {
            ...h,
            startLine: clampedStart,
            endLine: clampedEnd,
          };
        }),
      };
    } else if (v.type === 'dependency_map') {
      const selected = new Set(v.modulePaths.map(normalizePath));
      const matchingEdges = ctx.edges
        .filter((e) => selected.has(normalizePath(e.from)) && selected.has(normalizePath(e.to)))
        .map((e) => ({
          from: normalizePath(e.from),
          to: normalizePath(e.to),
          rawImport: e.rawImport,
        }));
      enrichedVisual = {
        ...v,
        modulePaths: Array.from(selected),
        edges: matchingEdges,
      };
    } else if (v.type === 'timeline') {
      const enrichedMilestones = v.milestones
        .map((m) => {
          const commit = findMatchingCommit(m.sha, ctx.commits);
          if (!commit) return null;
          return {
            sha: commit.shortSha,
            caption: m.caption,
            date: commit.date,
            message: commit.message,
            author: commit.author,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (enrichedMilestones.length === 0) {
        droppedSceneIds.push(scene.id);
        continue;
      }
      enrichedVisual = {
        ...v,
        milestones: enrichedMilestones,
      };
    } else if (v.type === 'architecture') {
      // Ensure normalized sourcePaths
      enrichedVisual = {
        ...v,
        nodes: v.nodes.map((n) => ({
          ...n,
          sourcePaths: n.sourcePaths.map(normalizePath),
        })),
      };
    } else if (v.type === 'request_flow') {
      enrichedVisual = {
        ...v,
        steps: v.steps.map((s) => ({
          ...s,
          path: normalizePath(s.path),
        })),
      };
    } else if (v.type === 'file_tree') {
      enrichedVisual = {
        ...v,
        highlightedPaths: v.highlightedPaths.map((h) => ({
          ...h,
          path: normalizePath(h.path),
        })),
      };
    }

    finalScenes.push({
      ...scene,
      visual: enrichedVisual,
    });
  }

  // Ensure gotchas is positioned at the very end if present
  const gotchasIndex = finalScenes.findIndex((s) => s.visual.type === 'gotchas');
  if (gotchasIndex !== -1 && gotchasIndex !== finalScenes.length - 1) {
    const [gotchas] = finalScenes.splice(gotchasIndex, 1);
    finalScenes.push(gotchas);
  }

  return {
    screenplay: {
      ...screenplay,
      scenes: finalScenes,
    },
    droppedSceneIds,
    downgradedSceneIds,
  };
}
