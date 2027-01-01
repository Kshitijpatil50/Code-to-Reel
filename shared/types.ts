export type VisualKind =
  | 'architecture'
  | 'request_flow'
  | 'file_tree'
  | 'code_focus'
  | 'dependency_map'
  | 'timeline'
  | 'stats'
  | 'gotchas'
  | 'text_fallback';

export type NodeKind =
  | 'entry'
  | 'module'
  | 'router'
  | 'service'
  | 'store'
  | 'util'
  | 'config'
  | 'external'
  | 'group';

export interface RepoMetadata {
  owner: string;
  repo: string;
  fullName: string;
  description: string | null;
  defaultBranch: string;
  requestedBranch: string | null;
  commitSha: string;
  stars: number;
  forks: number;
  license: string | null;
  homepage: string | null;
  htmlUrl: string;
  sizeKb: number;
  pushedAt: string | null;
  topics: string[];
  truncatedTree: boolean;
}

export interface CommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
}

export interface DependencyEdge {
  from: string;
  to: string;
  rawImport: string;
}

export interface LanguageStat {
  language: string;
  bytes: number;
  percentage: number;
}

export interface ComputedStats {
  totalFilesInTree: number;
  sourceFilesAnalyzed: number;
  totalBytes: number;
  totalLinesPacked: number;
  includedCount: number;
  truncatedCount: number;
  skippedCount: number;
  commitCount: number;
  dependencyEdgeCount: number;
  languages: LanguageStat[];
  topExtensions: Array<{ ext: string; count: number }>;
}

export interface ManifestEntry {
  path: string;
  sizeBytes: number;
  rankScore: number;
  reason: string;
  status: 'included' | 'truncated' | 'skipped';
  skipReason?: string;
  lineCount?: number;
  packedLines?: number;
  importedByCount?: number;
}

export interface PackedFile {
  path: string;
  totalLines: number;
  packedLines: number;
  truncated: boolean;
  content: string;
  /** 1-indexed array of original lines that were packed */
  lines: string[];
  sizeBytes: number;
}

export interface IngestResult {
  meta: RepoMetadata;
  treePaths: string[];
  commits: CommitSummary[];
  languagesRaw: Record<string, number>;
  stats: ComputedStats;
  edges: DependencyEdge[];
  manifest: ManifestEntry[];
  packedFiles: PackedFile[];
  packedContext: string;
  warnings: string[];
  /** True when the repository had far more content than could fit in the packing budget */
  wasSampled: boolean;
}

/* ---------- Screenplay Visual Payloads ---------- */

export interface ArchitectureNode {
  id: string;
  label: string;
  kind: NodeKind;
  sourcePaths: string[];
}

export interface ArchitectureEdge {
  from: string;
  to: string;
  label: string;
}

export interface ArchitectureVisual {
  type: 'architecture';
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
}

export interface RequestFlowStep {
  path: string;
  symbol: string;
  description: string;
}

export interface RequestFlowVisual {
  type: 'request_flow';
  flowTitle: string;
  steps: RequestFlowStep[];
}

export interface FileTreeNote {
  path: string;
  note: string;
}

export interface FileTreeVisual {
  type: 'file_tree';
  highlightedPaths: FileTreeNote[];
}

export interface CodeHighlight {
  startLine: number;
  endLine: number;
  caption: string;
}

export interface CodeFocusVisual {
  type: 'code_focus';
  path: string;
  startLine: number;
  endLine: number;
  highlights: CodeHighlight[];
  /** Verbatim excerpt sliced in code from the fetched file */
  excerpt?: string;
  language?: string;
}

export interface DependencyMapVisual {
  type: 'dependency_map';
  modulePaths: string[];
  /** Real parsed import edges injected in code after validation */
  edges?: DependencyEdge[];
}

export interface TimelineMilestone {
  sha: string;
  caption: string;
  /** Real commit data injected in code after validation */
  date?: string;
  message?: string;
  author?: string;
}

export interface TimelineVisual {
  type: 'timeline';
  milestones: TimelineMilestone[];
}

export type StatKey =
  | 'languages'
  | 'file_counts'
  | 'size'
  | 'commits'
  | 'dependencies'
  | 'top_extensions';

export interface StatsVisual {
  type: 'stats';
  featuredStats: StatKey[];
  note: string;
}

export interface GotchaItem {
  title: string;
  detail: string;
}

export interface GotchasVisual {
  type: 'gotchas';
  items: GotchaItem[];
  improvement: {
    title: string;
    detail: string;
  };
}

export interface TextFallbackVisual {
  type: 'text_fallback';
  summary: string;
}

export type SceneVisual =
  | ArchitectureVisual
  | RequestFlowVisual
  | FileTreeVisual
  | CodeFocusVisual
  | DependencyMapVisual
  | TimelineVisual
  | StatsVisual
  | GotchasVisual
  | TextFallbackVisual;

export interface ScreenplayScene {
  id: string;
  chapterTitle: string;
  narration: string;
  estimatedSeconds: number;
  visual: SceneVisual;
}

export interface ValidationIssue {
  sceneId: string;
  field: string;
  message: string;
}

export interface ScreenplayValidationReport {
  repaired: boolean;
  initialIssues: ValidationIssue[];
  remainingIssues: ValidationIssue[];
  droppedSceneIds: string[];
  downgradedSceneIds: string[];
}

export interface Screenplay {
  title: string;
  logline: string;
  scenes: ScreenplayScene[];
}

export type AudioMode = 'gemini' | 'webspeech';

export type FilmLengthPreset = 'brief' | 'standard' | 'deep';

export interface SceneAudioClip {
  sceneId: string;
  audioBase64?: string;
  audioUrl?: string;
  mimeType: string;
  durationSeconds: number;
}

export interface FilmPayload {
  version: 1;
  cacheKey: string;
  generatedAt: string;
  audioMode: AudioMode;
  voiceLabel: string;
  lengthPreset?: FilmLengthPreset;
  meta: RepoMetadata;
  stats: ComputedStats;
  edges: DependencyEdge[];
  commits: CommitSummary[];
  manifest: ManifestEntry[];
  treePaths: string[];
  screenplay: Screenplay;
  validation: ScreenplayValidationReport;
  /** Audio clips keyed by sceneId when audioMode === 'gemini' */
  audioClips: Record<string, SceneAudioClip>;
  /** Packed repo context kept in memory for Ask the Director (excluded from offline HTML export) */
  packedContext?: string;
}

export interface AskDirectorResponse {
  answer: string;
  citedPaths: string[];
  answeredByCode: boolean;
  droppedCitations?: string[];
}

export interface PublicAppConfig {
  limits: {
    perIpFilmsPerHour: number;
    perIpQuestionsPerHour: number;
    globalDailyFilms: number;
    globalDailyQuestions: number;
    remainingGlobalFilms: number;
    remainingGlobalQuestions: number;
    maxQuestionLength: number;
    packCharBudget: number;
  };
  models: {
    text: string;
    tts: string;
    voice: string;
    ttsProvider?: 'gnani' | 'gemini';
    voiceLabel?: string;
  };
  examples: ExampleSummary[];
}

export interface ExampleSummary {
  id: string;
  fullName: string;
  title: string;
  logline: string;
  sceneCount: number;
  durationSeconds: number;
  language: string;
  fileUrl: string;
  audioMode: AudioMode;
}

export type AppErrorKind =
  | 'invalid_url'
  | 'private_or_missing'
  | 'rate_limit'
  | 'empty_repo'
  | 'truncated_tree'
  | 'repo_too_large'
  | 'quota_exhausted'
  | 'network'
  | 'server';

export interface AppError {
  kind: AppErrorKind;
  title: string;
  message: string;
  nextStep: string;
  details?: string;
  resetAt?: string;
  sampledSummary?: string;
}
