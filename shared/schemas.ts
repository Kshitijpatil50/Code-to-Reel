import { z } from 'zod';
import { SHARED_LIMITS } from './limits.ts';

export const NodeKindSchema = z.enum([
  'entry',
  'module',
  'router',
  'service',
  'store',
  'util',
  'config',
  'external',
  'group',
]);

export const ArchitectureVisualSchema = z.object({
  type: z.literal('architecture'),
  nodes: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        label: z.string().min(1).max(48),
        kind: NodeKindSchema,
        sourcePaths: z.array(z.string().min(1).max(240)).max(6),
      }),
    )
    .min(2)
    .max(16),
  edges: z
    .array(
      z.object({
        from: z.string().min(1).max(60),
        to: z.string().min(1).max(60),
        label: z.string().max(48),
      }),
    )
    .min(1)
    .max(28),
});

export const RequestFlowVisualSchema = z.object({
  type: z.literal('request_flow'),
  flowTitle: z.string().min(1).max(80),
  steps: z
    .array(
      z.object({
        path: z.string().min(1).max(240),
        symbol: z.string().min(1).max(100),
        description: z.string().min(1).max(200),
      }),
    )
    .min(2)
    .max(8),
});

export const FileTreeVisualSchema = z.object({
  type: z.literal('file_tree'),
  highlightedPaths: z
    .array(
      z.object({
        path: z.string().min(1).max(240),
        note: z.string().min(1).max(160),
      }),
    )
    .min(2)
    .max(12),
});

export const CodeFocusVisualSchema = z.object({
  type: z.literal('code_focus'),
  path: z.string().min(1).max(240),
  startLine: z.number().int().min(1),
  endLine: z.number().int().min(1),
  highlights: z
    .array(
      z.object({
        startLine: z.number().int().min(1),
        endLine: z.number().int().min(1),
        caption: z.string().min(1).max(180),
      }),
    )
    .min(1)
    .max(5),
  excerpt: z.string().optional(),
  language: z.string().optional(),
});

export const DependencyMapVisualSchema = z.object({
  type: z.literal('dependency_map'),
  modulePaths: z.array(z.string().min(1).max(240)).min(2).max(14),
});

export const TimelineVisualSchema = z.object({
  type: z.literal('timeline'),
  milestones: z
    .array(
      z.object({
        sha: z.string().min(4).max(40),
        caption: z.string().min(1).max(180),
      }),
    )
    .min(2)
    .max(8),
});

export const StatKeySchema = z.enum([
  'languages',
  'file_counts',
  'size',
  'commits',
  'dependencies',
  'top_extensions',
]);

export const StatsVisualSchema = z.object({
  type: z.literal('stats'),
  featuredStats: z.array(StatKeySchema).min(2).max(6),
  note: z.string().min(1).max(200),
});

export const GotchasVisualSchema = z.object({
  type: z.literal('gotchas'),
  items: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        detail: z.string().min(1).max(220),
      }),
    )
    .length(3),
  improvement: z.object({
    title: z.string().min(1).max(80),
    detail: z.string().min(1).max(240),
  }),
});

export const TextFallbackVisualSchema = z.object({
  type: z.literal('text_fallback'),
  summary: z.string().min(1).max(300),
});

export const SceneVisualSchema = z.discriminatedUnion('type', [
  ArchitectureVisualSchema,
  RequestFlowVisualSchema,
  FileTreeVisualSchema,
  CodeFocusVisualSchema,
  DependencyMapVisualSchema,
  TimelineVisualSchema,
  StatsVisualSchema,
  GotchasVisualSchema,
  TextFallbackVisualSchema,
]);

export const ScreenplaySceneSchema = z.object({
  id: z.string().min(1).max(60),
  chapterTitle: z.string().min(1).max(80),
  narration: z.string().min(10).max(900),
  estimatedSeconds: z.number().min(4).max(60),
  visual: SceneVisualSchema,
});

export const ScreenplaySchema = z.object({
  title: z.string().min(1).max(90),
  logline: z.string().min(1).max(200),
  scenes: z.array(ScreenplaySceneSchema).min(4).max(SHARED_LIMITS.maxScenes),
});

export const AskDirectorModelOutputSchema = z.object({
  answer: z.string().min(1).max(1200),
  citedPaths: z.array(z.string().min(1).max(240)).max(8),
  answeredByCode: z.boolean(),
});

/* ---------- Server Request Body Schemas ---------- */

export const PackedFileMetaSchema = z.object({
  path: z.string().min(1).max(300),
  totalLines: z.number().int().min(0),
  packedLines: z.number().int().min(0),
  truncated: z.boolean(),
  lines: z.array(z.string()).max(SHARED_LIMITS.maxLinesPerFile + 5),
});

export const CommitSummarySchema = z.object({
  sha: z.string().min(4).max(40),
  shortSha: z.string().min(4).max(12),
  message: z.string().max(400),
  author: z.string().max(120),
  date: z.string().max(60),
});

export const DependencyEdgeSchema = z.object({
  from: z.string().min(1).max(300),
  to: z.string().min(1).max(300),
  rawImport: z.string().max(240),
});

export const RepoMetaSchema = z.object({
  owner: z.string().min(1).max(100),
  repo: z.string().min(1).max(100),
  fullName: z.string().min(1).max(201),
  description: z.string().nullable(),
  defaultBranch: z.string().min(1).max(120),
  requestedBranch: z.string().nullable(),
  commitSha: z.string().min(7).max(40),
  stars: z.number().int().min(0),
  forks: z.number().int().min(0),
  license: z.string().nullable(),
  homepage: z.string().nullable(),
  htmlUrl: z.string().min(1).max(400),
  sizeKb: z.number().min(0),
  pushedAt: z.string().nullable(),
  topics: z.array(z.string()).max(30),
  truncatedTree: z.boolean(),
});

export const ScreenplayRequestSchema = z.object({
  meta: RepoMetaSchema,
  treePaths: z.array(z.string().min(1).max(300)).max(2500),
  commits: z.array(CommitSummarySchema).max(60),
  edges: z.array(DependencyEdgeSchema).max(500),
  stats: z.object({
    totalFilesInTree: z.number().int().min(0),
    sourceFilesAnalyzed: z.number().int().min(0),
    totalBytes: z.number().min(0),
    totalLinesPacked: z.number().int().min(0),
    includedCount: z.number().int().min(0),
    truncatedCount: z.number().int().min(0),
    skippedCount: z.number().int().min(0),
    commitCount: z.number().int().min(0),
    dependencyEdgeCount: z.number().int().min(0),
    languages: z.array(
      z.object({
        language: z.string(),
        bytes: z.number(),
        percentage: z.number(),
      }),
    ),
    topExtensions: z.array(
      z.object({
        ext: z.string(),
        count: z.number(),
      }),
    ),
  }),
  packedFiles: z.array(PackedFileMetaSchema).max(SHARED_LIMITS.maxPackedFiles + 5),
  packedContext: z.string().min(1).max(SHARED_LIMITS.maxPackCharBudget),
  lengthPreset: z.enum(['brief', 'standard', 'deep']).optional(),
});

export const SpeechRequestSchema = z.object({
  cacheKey: z.string().min(1).max(200),
  sceneId: z.string().min(1).max(80),
  text: z.string().min(1).max(SHARED_LIMITS.maxSpeechTextLength),
});

export const AskRequestSchema = z.object({
  question: z.string().trim().min(2).max(SHARED_LIMITS.maxQuestionLength),
  meta: RepoMetaSchema,
  treePaths: z.array(z.string().min(1).max(300)).max(2500),
  packedContext: z.string().min(1).max(SHARED_LIMITS.maxPackCharBudget),
});

export const SceneAudioClipSchema = z.object({
  sceneId: z.string().min(1).max(80),
  audioBase64: z.string().max(4_000_000).optional(),
  audioUrl: z
    .string()
    .max(300)
    .refine(
      (u) => /^\/[a-zA-Z0-9._\-/]+$/.test(u) && !u.startsWith('//') && !u.includes('..'),
      {
        message: 'audioUrl must be a safe relative path',
      },
    )
    .optional(),
  mimeType: z.enum(['audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/webm']),
  durationSeconds: z.number().positive().max(180),
});

export const CachedDependencyMapVisualSchema = DependencyMapVisualSchema.extend({
  edges: z.array(DependencyEdgeSchema).max(500).optional(),
});

export const CachedTimelineVisualSchema = z.object({
  type: z.literal('timeline'),
  milestones: z
    .array(
      z.object({
        sha: z.string().min(4).max(40),
        caption: z.string().min(1).max(180),
        date: z.string().max(60).optional(),
        message: z.string().max(400).optional(),
        author: z.string().max(120).optional(),
      }),
    )
    .min(1)
    .max(8),
});

export const CachedSceneVisualSchema = z.discriminatedUnion('type', [
  ArchitectureVisualSchema,
  RequestFlowVisualSchema,
  FileTreeVisualSchema,
  CodeFocusVisualSchema,
  CachedDependencyMapVisualSchema,
  CachedTimelineVisualSchema,
  StatsVisualSchema,
  GotchasVisualSchema,
  TextFallbackVisualSchema,
]);

export const CachedScreenplaySceneSchema = ScreenplaySceneSchema.extend({
  visual: CachedSceneVisualSchema,
});

export const CachedScreenplaySchema = ScreenplaySchema.extend({
  scenes: z.array(CachedScreenplaySceneSchema).min(1).max(SHARED_LIMITS.maxScenes),
});

export const FilmCacheRequestSchema = z.object({
  version: z.literal(1),
  cacheKey: z.string().max(240).optional(),
  generatedAt: z.string().max(60),
  audioMode: z.enum(['gemini', 'webspeech']),
  voiceLabel: z.string().max(80),
  lengthPreset: z.enum(['brief', 'standard', 'deep']).optional(),
  meta: RepoMetaSchema,
  stats: ScreenplayRequestSchema.shape.stats,
  edges: z.array(DependencyEdgeSchema).max(500),
  commits: z.array(CommitSummarySchema).max(60),
  manifest: z
    .array(
      z.object({
        path: z.string().max(300),
        sizeBytes: z.number().min(0),
        rankScore: z.number(),
        reason: z.string().max(120),
        status: z.enum(['included', 'truncated', 'skipped']),
        skipReason: z.string().max(120).optional(),
        lineCount: z.number().int().min(0).optional(),
        packedLines: z.number().int().min(0).optional(),
        importedByCount: z.number().int().min(0).optional(),
      }),
    )
    .max(2500),
  treePaths: z.array(z.string().min(1).max(300)).max(2500),
  screenplay: CachedScreenplaySchema,
  validation: z.object({
    repaired: z.boolean(),
    initialIssues: z.array(z.object({ sceneId: z.string(), field: z.string(), message: z.string() })).max(100),
    remainingIssues: z.array(z.object({ sceneId: z.string(), field: z.string(), message: z.string() })).max(100),
    droppedSceneIds: z.array(z.string()).max(40),
    downgradedSceneIds: z.array(z.string()).max(40),
  }),
  audioClips: z.record(z.string(), SceneAudioClipSchema),
  packedContext: z.string().max(SHARED_LIMITS.maxPackCharBudget).optional(),
});
