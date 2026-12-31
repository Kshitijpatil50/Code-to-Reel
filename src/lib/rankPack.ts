import { SHARED_LIMITS } from '../../shared/limits.ts';
import type {
  ComputedStats,
  DependencyEdge,
  LanguageStat,
  ManifestEntry,
  PackedFile,
} from '../../shared/types.ts';
import { getFileExtension } from './filter.ts';

export interface CandidateFile {
  path: string;
  sizeBytes: number;
}

export interface RankedCandidate extends CandidateFile {
  rankScore: number;
  reason: string;
}

const MANIFEST_FILES = new Set([
  'package.json',
  'pyproject.toml',
  'setup.py',
  'setup.cfg',
  'requirements.txt',
  'cargo.toml',
  'go.mod',
  'gemfile',
  'composer.json',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'deno.json',
  'deno.jsonc',
  'tsconfig.json',
  'jsconfig.json',
]);

const ENTRY_BASENAMES = new Set([
  'index.ts', 'index.js', 'index.tsx', 'index.jsx', 'index.mjs', 'index.cjs',
  'main.ts', 'main.js', 'main.py', 'main.go', 'main.rs',
  'app.ts', 'app.js', 'app.tsx', 'app.py',
  'server.ts', 'server.js', 'server.py',
  'cli.ts', 'cli.js', 'cli.py',
  'lib.rs', 'mod.rs', '__init__.py', '__main__.py',
]);

const CODE_EXTS = new Set([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs',
  'py', 'go', 'rs', 'rb', 'java', 'kt', 'swift', 'c', 'cpp', 'h', 'hpp',
  'cs', 'php', 'lua', 'zig', 'elixir', 'ex', 'exs', 'sh',
]);

export function isCodeFile(filePath: string): boolean {
  const ext = getFileExtension(filePath);
  return CODE_EXTS.has(ext);
}

/**
 * Score a file for initial fetching priority (README, manifests, entry points, routers, config, source).
 */
export function scoreCandidatePath(filePath: string, importedByCount = 0): { score: number; reason: string } {
  const lower = filePath.toLowerCase();
  const parts = lower.split('/');
  const base = parts[parts.length - 1] ?? lower;
  const depth = parts.length - 1;

  if (/^readme(\.[a-z0-9]+)?$/.test(base) && depth === 0) {
    return { score: 100, reason: 'README' };
  }
  if (MANIFEST_FILES.has(base) && depth <= 1) {
    return { score: 92 - depth * 4, reason: 'manifest/config' };
  }
  if (ENTRY_BASENAMES.has(base) && depth <= 2) {
    const bonus = Math.min(20, importedByCount * 4);
    return { score: 85 - depth * 4 + bonus, reason: importedByCount > 0 ? 'entry point (imported)' : 'entry point' };
  }
  if (/(router|routes|api|handler|controller|middleware)/.test(lower) && isCodeFile(filePath)) {
    return { score: 74 + Math.min(20, importedByCount * 4), reason: 'router/handler' };
  }
  if (/(test|spec|__tests__|fixtures|examples?|bench|docs?)/.test(lower)) {
    return { score: 25 + Math.min(8, importedByCount * 2), reason: 'test/docs/example' };
  }
  if (isCodeFile(filePath)) {
    const rootBonus = depth === 0 ? 18 : depth === 1 ? 14 : depth === 2 ? 10 : 4;
    const importBonus = Math.min(35, importedByCount * 8);
    return {
      score: 52 + rootBonus + importBonus,
      reason: importedByCount > 0 ? `core module (${importedByCount} imports)` : 'source module',
    };
  }
  if (/\.(json|yml|yaml|toml|md|css|html)$/.test(base) && depth <= 1) {
    return { score: 40 - depth * 5, reason: 'config/docs' };
  }
  return { score: 15, reason: 'supporting file' };
}

export function rankCandidates(
  candidates: CandidateFile[],
  inDegreeMap?: Map<string, number>,
): RankedCandidate[] {
  return candidates
    .map((c) => {
      const importedBy = inDegreeMap?.get(c.path) ?? 0;
      const { score, reason } = scoreCandidatePath(c.path, importedBy);
      return { ...c, rankScore: score, reason };
    })
    .sort((a, b) => {
      if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
      // Prefer smaller focused files on ties
      return a.sizeBytes - b.sizeBytes;
    });
}

export function computeLanguageStats(languagesRaw: Record<string, number>): LanguageStat[] {
  const entries = Object.entries(languagesRaw).filter(([, bytes]) => bytes > 0);
  const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
  if (total === 0) return [];
  return entries
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([language, bytes]) => ({
      language,
      bytes,
      percentage: Number(((bytes / total) * 100).toFixed(1)),
    }));
}

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TypeScript',
  mts: 'TypeScript',
  cts: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  py: 'Python',
  pyw: 'Python',
  pyi: 'Python',
  go: 'Go',
  rs: 'Rust',
  rb: 'Ruby',
  java: 'Java',
  kt: 'Kotlin',
  kts: 'Kotlin',
  swift: 'Swift',
  c: 'C',
  h: 'C',
  cpp: 'C++',
  cc: 'C++',
  cxx: 'C++',
  hpp: 'C++',
  hh: 'C++',
  cs: 'C#',
  php: 'PHP',
  lua: 'Lua',
  zig: 'Zig',
  ex: 'Elixir',
  exs: 'Elixir',
  erl: 'Erlang',
  scala: 'Scala',
  dart: 'Dart',
  hs: 'Haskell',
  clj: 'Clojure',
  cljs: 'Clojure',
  r: 'R',
  pl: 'Perl',
  pm: 'Perl',
  sh: 'Shell',
  bash: 'Shell',
  zsh: 'Shell',
  ps1: 'PowerShell',
  sql: 'SQL',
  vue: 'Vue',
  svelte: 'Svelte',
  astro: 'Astro',
  html: 'HTML',
  htm: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  sass: 'Sass',
  less: 'Less',
  sol: 'Solidity',
  ml: 'OCaml',
  mli: 'OCaml',
  fs: 'F#',
  fsx: 'F#',
  nim: 'Nim',
  v: 'V',
  jl: 'Julia',
  groovy: 'Groovy',
  gradle: 'Groovy',
  tf: 'HCL',
  proto: 'Protocol Buffer',
  graphql: 'GraphQL',
  gql: 'GraphQL',
};

const FILENAME_LANGUAGE_MAP: Record<string, string> = {
  dockerfile: 'Dockerfile',
  makefile: 'Makefile',
  gnumakefile: 'Makefile',
  justfile: 'Just',
  rakefile: 'Ruby',
  gemfile: 'Ruby',
  podfile: 'Ruby',
  vagrantfile: 'Ruby',
  cmakelists: 'CMake',
};

const VENDORED_OR_BUILD_RE =
  /(^|\/)(node_modules|vendor|dist|build|out|target|\.next|\.nuxt|\.svelte-kit|\.git|coverage|__pycache__|\.venv|venv|third_party)(\/|$)/i;

/**
 * Derive language byte totals directly from a recursive Git tree's blob sizes,
 * avoiding a separate GitHub `/languages` REST API call on standard repositories.
 */
export function computeLanguageStatsFromTree(
  blobs: ReadonlyArray<{ path: string; size?: number }>,
): Record<string, number> {
  const totals: Record<string, number> = {};

  for (const blob of blobs) {
    const size = blob.size ?? 0;
    if (size <= 0) continue;
    const p = blob.path;
    if (VENDORED_OR_BUILD_RE.test(p)) continue;
    const lower = p.toLowerCase();
    if (/\.min\.(js|css|mjs|cjs)$/.test(lower) || lower.endsWith('.d.ts') || lower.endsWith('.map')) {
      continue;
    }

    const base = lower.split('/').pop() ?? lower;
    let language = FILENAME_LANGUAGE_MAP[base];
    if (!language) {
      const ext = getFileExtension(p);
      language = EXTENSION_LANGUAGE_MAP[ext];
    }
    if (!language) continue;
    totals[language] = (totals[language] ?? 0) + size;
  }

  return totals;
}

export function formatNumberedFile(
  filePath: string,
  lines: string[],
  truncated: boolean,
  totalLines: number,
): string {
  const width = Math.max(2, String(lines.length).length);
  const numbered = lines.map((line, i) => `${String(i + 1).padStart(width, ' ')} | ${line}`);
  const header = `=== FILE: ${filePath} (${truncated ? `lines 1-${lines.length} of ${totalLines}, truncated` : `${totalLines} lines`}) ===`;
  if (truncated) {
    numbered.push(`... [TRUNCATED AT LINE ${lines.length} OF ${totalLines}] ...`);
  }
  return `${header}\n${numbered.join('\n')}`;
}

export interface PackResult {
  packedFiles: PackedFile[];
  packedContext: string;
  manifest: ManifestEntry[];
  stats: ComputedStats;
  wasSampled: boolean;
}

export function packRepositoryFiles(input: {
  fetchedFiles: Array<{ path: string; content: string; sizeBytes: number }>;
  skippedManifest: ManifestEntry[];
  treePaths: string[];
  languagesRaw: Record<string, number>;
  edges: DependencyEdge[];
  commitCount: number;
  charBudget?: number;
}): PackResult {
  const budget = input.charBudget ?? SHARED_LIMITS.defaultPackCharBudget;

  // Compute in-degree import counts so core modules rise to the top
  const inDegree = new Map<string, number>();
  for (const edge of input.edges) {
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const ranked = rankCandidates(
    input.fetchedFiles.map((f) => ({ path: f.path, sizeBytes: f.sizeBytes })),
    inDegree,
  );
  const fileMap = new Map(input.fetchedFiles.map((f) => [f.path, f]));

  const packedFiles: PackedFile[] = [];
  const manifest: ManifestEntry[] = [];
  const contextBlocks: string[] = [];

  let usedChars = 0;
  let totalLinesPacked = 0;
  let includedCount = 0;
  let truncatedCount = 0;
  let skippedFromBudget = 0;

  for (const item of ranked) {
    const file = fileMap.get(item.path);
    if (!file) continue;
    const importedByCount = inDegree.get(item.path) ?? 0;

    if (packedFiles.length >= SHARED_LIMITS.maxPackedFiles) {
      skippedFromBudget += 1;
      manifest.push({
        path: item.path,
        sizeBytes: item.sizeBytes,
        rankScore: item.rankScore,
        reason: item.reason,
        status: 'skipped',
        skipReason: 'file count cap reached',
        importedByCount,
      });
      continue;
    }

    const normalizedContent = file.content.replace(/\r\n/g, '\n').replace(/\n$/, '');
    const rawLines = normalizedContent ? normalizedContent.split('\n') : [''];
    const totalLines = rawLines.length;
    let sliceLines = rawLines.slice(0, SHARED_LIMITS.maxLinesPerFile);
    let truncated = rawLines.length > SHARED_LIMITS.maxLinesPerFile;

    // Enforce per-file character cap
    let charCount = 0;
    const boundedLines: string[] = [];
    for (const line of sliceLines) {
      const next = charCount + line.length + 1;
      if (next > SHARED_LIMITS.maxCharsPerFile && boundedLines.length >= 15) {
        truncated = true;
        break;
      }
      boundedLines.push(line);
      charCount = next;
    }
    sliceLines = boundedLines;

    let formatted = formatNumberedFile(item.path, sliceLines, truncated, totalLines);

    // Enforce overall packing character budget
    const remaining = budget - usedChars;
    if (remaining < 400) {
      skippedFromBudget += 1;
      manifest.push({
        path: item.path,
        sizeBytes: item.sizeBytes,
        rankScore: item.rankScore,
        reason: item.reason,
        status: 'skipped',
        skipReason: 'character budget reached',
        lineCount: totalLines,
        importedByCount,
      });
      continue;
    }

    if (formatted.length > remaining) {
      // Truncate cleanly at line boundary to fit remaining budget
      const headerOverhead = 140;
      let acc = headerOverhead;
      const fitLines: string[] = [];
      for (let i = 0; i < sliceLines.length; i += 1) {
        const lineLen = sliceLines[i].length + 8;
        if (acc + lineLen > remaining) break;
        fitLines.push(sliceLines[i]);
        acc += lineLen;
      }
      if (fitLines.length < 10) {
        skippedFromBudget += 1;
        manifest.push({
          path: item.path,
          sizeBytes: item.sizeBytes,
          rankScore: item.rankScore,
          reason: item.reason,
          status: 'skipped',
          skipReason: 'character budget reached',
          lineCount: totalLines,
          importedByCount,
        });
        continue;
      }
      sliceLines = fitLines;
      truncated = true;
      formatted = formatNumberedFile(item.path, sliceLines, true, totalLines);
    }

    usedChars += formatted.length + 2;
    totalLinesPacked += sliceLines.length;
    contextBlocks.push(formatted);

    packedFiles.push({
      path: item.path,
      totalLines,
      packedLines: sliceLines.length,
      truncated,
      content: sliceLines.join('\n'),
      lines: sliceLines,
      sizeBytes: item.sizeBytes,
    });

    if (truncated) truncatedCount += 1;
    else includedCount += 1;

    manifest.push({
      path: item.path,
      sizeBytes: item.sizeBytes,
      rankScore: item.rankScore,
      reason: item.reason,
      status: truncated ? 'truncated' : 'included',
      lineCount: totalLines,
      packedLines: sliceLines.length,
      importedByCount,
    });
  }

  // Merge skipped manifest entries
  const fullManifest = [...manifest, ...input.skippedManifest];

  // Top extensions computed from full tree paths
  const extCounts = new Map<string, number>();
  for (const p of input.treePaths) {
    const ext = getFileExtension(p);
    if (!ext) continue;
    extCounts.set(ext, (extCounts.get(ext) ?? 0) + 1);
  }
  const topExtensions = Array.from(extCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([ext, count]) => ({ ext: `.${ext}`, count }));

  const totalBytes = Object.values(input.languagesRaw).reduce((a, b) => a + b, 0);

  const stats: ComputedStats = {
    totalFilesInTree: input.treePaths.length,
    sourceFilesAnalyzed: input.fetchedFiles.length,
    totalBytes,
    totalLinesPacked,
    includedCount,
    truncatedCount,
    skippedCount: input.skippedManifest.length + skippedFromBudget,
    commitCount: input.commitCount,
    dependencyEdgeCount: input.edges.length,
    languages: computeLanguageStats(input.languagesRaw),
    topExtensions,
  };

  return {
    packedFiles,
    packedContext: contextBlocks.join('\n\n'),
    manifest: fullManifest,
    stats,
    wasSampled: skippedFromBudget > 0 || input.treePaths.length > 200,
  };
}
