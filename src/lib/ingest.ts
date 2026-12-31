import { SHARED_LIMITS } from '../../shared/limits.ts';
import type {
  AppError,
  CommitSummary,
  IngestResult,
  ManifestEntry,
  RepoMetadata,
} from '../../shared/types.ts';
import {
  checkShouldSkipFile,
  contentLooksLikeSecret,
  isMinifiedContent,
} from './filter.ts';
import { parseGitHubUrl } from './githubUrl.ts';
import { buildDependencyEdges } from './imports.ts';
import { computeLanguageStatsFromTree, packRepositoryFiles, rankCandidates } from './rankPack.ts';

export class ReelError extends Error {
  readonly appError: AppError;

  constructor(appError: AppError) {
    super(appError.message);
    this.name = 'ReelError';
    this.appError = appError;
  }
}

export interface IngestProgress {
  stage: 'metadata' | 'tree' | 'files' | 'imports' | 'packing';
  label: string;
  current?: number;
  total?: number;
}

interface GitHubTreeItem {
  path: string;
  mode: string;
  type: 'blob' | 'tree' | 'commit';
  sha: string;
  size?: number;
}

interface CachedHttpEntry<T = unknown> {
  etag: string | null;
  data: T;
  fetchedAt: number;
}

interface CachedIngestEntry {
  result: IngestResult;
  fetchedAt: number;
}

const MUTABLE_HTTP_TTL_MS = 60_000;
const INGEST_RESULT_TTL_MS = 5 * 60_000;
const MAX_HTTP_CACHE_ENTRIES = 60;
const MAX_TREE_CACHE_ENTRIES = 16;
const MAX_RAW_FILE_CACHE_ENTRIES = 400;
const MAX_RAW_FILE_CACHE_BYTES = 150_000;
const MAX_INGEST_CACHE_ENTRIES = 12;

const httpResponseCache = new Map<string, CachedHttpEntry>();
const immutableTreeCache = new Map<string, unknown>();
const immutableRawFileCache = new Map<string, string>();
const ingestResultCache = new Map<string, CachedIngestEntry>();

function lruGet<V>(map: Map<string, V>, key: string): V | undefined {
  const value = map.get(key);
  if (value === undefined) return undefined;
  map.delete(key);
  map.set(key, value);
  return value;
}

function lruSet<V>(map: Map<string, V>, key: string, value: V, maxEntries: number): void {
  if (map.has(key)) map.delete(key);
  while (map.size >= maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  map.set(key, value);
}

/**
 * Non-crypto in-memory fingerprint so switching GitHub tokens never shares cache entries across auth scopes.
 */
function tokenScopeKey(token?: string): string {
  const trimmed = token?.trim();
  if (!trimmed) return 'anon';
  let hash = 2166136261;
  for (let i = 0; i < trimmed.length; i += 1) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tok:${trimmed.length}:${(hash >>> 0).toString(16)}`;
}

export function clearIngestCaches(): void {
  httpResponseCache.clear();
  immutableTreeCache.clear();
  immutableRawFileCache.clear();
  ingestResultCache.clear();
}

function buildHeaders(token?: string, etag?: string | null): HeadersInit {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  const trimmed = token?.trim();
  if (trimmed) {
    headers.Authorization = `Bearer ${trimmed}`;
  }
  if (etag) {
    headers['If-None-Match'] = etag;
  }
  return headers;
}

function handleRateLimitResponse(res: Response, hasToken: boolean): ReelError {
  const resetHeader = res.headers.get('x-ratelimit-reset');
  let resetAt: string | undefined;
  let resetText = 'in a little while';
  if (resetHeader) {
    const epochMs = Number.parseInt(resetHeader, 10) * 1000;
    if (!Number.isNaN(epochMs) && epochMs > 0) {
      resetAt = new Date(epochMs).toISOString();
      resetText = `at ${new Date(epochMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }
  }
  return new ReelError({
    kind: 'rate_limit',
    title: 'GitHub rate limit reached',
    message: `GitHub temporarily paused API requests for this browser. The limit resets ${resetText}.`,
    nextStep: hasToken
      ? 'Wait until the reset time, or watch one of the pre-generated example reels below.'
      : 'Add an optional GitHub personal access token in the slate (stays in browser memory only), wait until the reset time, or play an example reel.',
    resetAt,
  });
}

export async function fetchGitHubJsonWithEtag<T>(
  url: string,
  options: {
    token?: string;
    allow404?: boolean;
    immutable?: boolean;
    ttlMs?: number;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<T | null> {
  const { token, allow404 = false, immutable = false, ttlMs = MUTABLE_HTTP_TTL_MS } = options;
  const doFetch = options.fetchImpl ?? fetch;
  const cacheKey = `${tokenScopeKey(token)}|${url}`;
  const cached = lruGet(httpResponseCache, cacheKey);

  if (cached) {
    const isFresh = immutable || Date.now() - cached.fetchedAt < ttlMs;
    if (isFresh) {
      return cached.data as T;
    }
  }

  const res = await doFetch(url, { headers: buildHeaders(token, cached?.etag) });
  // GitHub 304 Not Modified responses do NOT count against REST API rate limits
  if (res.status === 304 && cached) {
    const refreshed: CachedHttpEntry = { ...cached, fetchedAt: Date.now() };
    lruSet(httpResponseCache, cacheKey, refreshed, MAX_HTTP_CACHE_ENTRIES);
    return cached.data as T;
  }

  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    const retryAfter = res.headers.get('retry-after');
    if (remaining === '0' || res.status === 429 || Boolean(retryAfter)) {
      throw handleRateLimitResponse(res, Boolean(token?.trim()));
    }
    try {
      const bodyText = (await res.clone().text()).toLowerCase();
      if (bodyText.includes('rate limit') || bodyText.includes('abuse detection')) {
        throw handleRateLimitResponse(res, Boolean(token?.trim()));
      }
    } catch (err) {
      if (err instanceof ReelError) throw err;
    }
  }
  if (res.status === 404) {
    if (allow404) return null;
    throw new ReelError({
      kind: 'private_or_missing',
      title: 'Repository not found or private',
      message: 'GitHub could not find this repository as a public project.',
      nextStep: 'Check the URL spelling, make sure the repository is public, or supply a GitHub token with read access (kept in browser memory only).',
    });
  }
  if (!res.ok) {
    throw new ReelError({
      kind: 'network',
      title: 'GitHub request failed',
      message: `GitHub returned status ${res.status} while reading this repository.`,
      nextStep: 'Verify the URL and try again in a moment.',
      details: `${res.status} ${res.statusText}`,
    });
  }
  const data = (await res.json()) as T;
  const etag = res.headers.get('etag');
  lruSet(
    httpResponseCache,
    cacheKey,
    { etag, data, fetchedAt: Date.now() },
    MAX_HTTP_CACHE_ENTRIES,
  );
  return data;
}

async function fetchGitHubJson<T>(
  url: string,
  token?: string,
  allow404 = false,
  immutable = false,
): Promise<T | null> {
  return fetchGitHubJsonWithEtag<T>(url, { token, allow404, immutable });
}

async function fetchRawFileAtSha(
  owner: string,
  repo: string,
  commitSha: string,
  filePath: string,
  token?: string,
): Promise<string | null> {
  const scope = tokenScopeKey(token);
  const rawCacheKey = `${scope}|${owner.toLowerCase()}/${repo.toLowerCase()}@${commitSha}/${filePath}`;
  const cachedContent = lruGet(immutableRawFileCache, rawCacheKey);
  if (cachedContent !== undefined) {
    return cachedContent;
  }

  const encodedPath = filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(commitSha)}/${encodedPath}`;
  // Fetch without Authorization first to avoid unnecessary CORS preflights or PAT rejections on public repos
  const trimmedToken = token?.trim();
  try {
    let res = await fetch(rawUrl);
    if (!res.ok && trimmedToken) {
      res = await fetch(rawUrl, {
        headers: { Authorization: `Bearer ${trimmedToken}` },
      });
    }
    if (!res.ok) return null;
    const text = await res.text();
    if (text.length <= MAX_RAW_FILE_CACHE_BYTES) {
      lruSet(immutableRawFileCache, rawCacheKey, text, MAX_RAW_FILE_CACHE_ENTRIES);
    }
    return text;
  } catch {
    return null;
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

/**
 * Browser-side Stage 1 ingest. An optional GitHub token is used strictly in the browser and never sent to our server.
 */
export async function ingestGitHubRepo(
  rawUrl: string,
  options: {
    token?: string;
    charBudget?: number;
    onProgress?: (p: IngestProgress) => void;
  } = {},
): Promise<IngestResult> {
  const parsed = parseGitHubUrl(rawUrl);
  if (!parsed) {
    throw new ReelError({
      kind: 'invalid_url',
      title: 'That does not look like a GitHub repository URL',
      message: `Could not parse "${rawUrl.trim() || '(empty)'}" as owner/repo.`,
      nextStep: 'Paste a URL like github.com/owner/repo or https://github.com/owner/repo/tree/main.',
    });
  }

  const { owner, repo, branch: requestedBranch } = parsed;
  const token = options.token?.trim() || undefined;
  const charBudget = options.charBudget ?? SHARED_LIMITS.defaultPackCharBudget;
  const scope = tokenScopeKey(token);
  const ingestCacheKey = `${scope}|${owner.toLowerCase()}/${repo.toLowerCase()}@${requestedBranch ?? 'DEFAULT'}|${charBudget}`;
  const cachedIngest = lruGet(ingestResultCache, ingestCacheKey);
  if (cachedIngest && Date.now() - cachedIngest.fetchedAt < INGEST_RESULT_TTL_MS) {
    return cachedIngest.result;
  }

  const warnings: string[] = [];

  options.onProgress?.({ stage: 'metadata', label: `Looking up ${owner}/${repo}` });

  type RepoInfoPayload = {
    full_name: string;
    description: string | null;
    default_branch: string;
    stargazers_count: number;
    forks_count: number;
    license: { spdx_id?: string; name?: string } | null;
    homepage: string | null;
    html_url: string;
    size: number;
    pushed_at: string | null;
    topics?: string[];
  };
  type CommitsPayload = Array<{
    sha: string;
    commit: {
      message: string;
      author: { name?: string; date?: string } | null;
    };
    author: { login?: string } | null;
  }>;

  const repoUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  let repoInfo: RepoInfoPayload | null;
  let commitsRaw: CommitsPayload | null;
  let branch: string;

  // When a branch is explicitly requested, fetch repo metadata and commits in parallel to save latency
  if (requestedBranch) {
    const commitsUrl = `${repoUrl}/commits?sha=${encodeURIComponent(requestedBranch)}&per_page=${SHARED_LIMITS.maxCommits}`;
    [repoInfo, commitsRaw] = await Promise.all([
      fetchGitHubJson<RepoInfoPayload>(repoUrl, token),
      fetchGitHubJson<CommitsPayload>(commitsUrl, token, true),
    ]);
    if (!repoInfo) {
      throw new ReelError({
        kind: 'private_or_missing',
        title: 'Repository not found',
        message: `Could not access ${owner}/${repo}.`,
        nextStep: 'Confirm the repository exists and is public.',
      });
    }
    branch = requestedBranch;
  } else {
    repoInfo = await fetchGitHubJson<RepoInfoPayload>(repoUrl, token);
    if (!repoInfo) {
      throw new ReelError({
        kind: 'private_or_missing',
        title: 'Repository not found',
        message: `Could not access ${owner}/${repo}.`,
        nextStep: 'Confirm the repository exists and is public.',
      });
    }
    branch = repoInfo.default_branch;
    const commitsUrl = `${repoUrl}/commits?sha=${encodeURIComponent(branch)}&per_page=${SHARED_LIMITS.maxCommits}`;
    commitsRaw = await fetchGitHubJson<CommitsPayload>(commitsUrl, token, true);
  }

  if (!commitsRaw && requestedBranch) {
    throw new ReelError({
      kind: 'private_or_missing',
      title: 'Branch not found',
      message: `${owner}/${repo} has no branch or ref named "${branch}".`,
      nextStep: 'Check the branch name in the URL, or omit the branch to use the repository default.',
    });
  }
  if (!commitsRaw || commitsRaw.length === 0) {
    throw new ReelError({
      kind: 'empty_repo',
      title: 'This repository is empty',
      message: `${owner}/${repo} has no commits on branch "${branch}".`,
      nextStep: 'Try a repository that already has source files committed, or pick an example reel below.',
    });
  }

  // Record exact commit SHA and use it for every file fetch
  const commitSha = commitsRaw[0].sha;
  const commits: CommitSummary[] = commitsRaw.map((c) => ({
    sha: c.sha,
    shortSha: c.sha.slice(0, 7),
    message: c.commit.message.split('\n')[0].trim(),
    author: c.commit.author?.name || c.author?.login || 'Unknown',
    date: c.commit.author?.date || '',
  }));

  options.onProgress?.({ stage: 'tree', label: `Reading file tree at ${commitSha.slice(0, 7)}` });

  type TreePayload = {
    sha: string;
    truncated: boolean;
    tree: GitHubTreeItem[];
  };
  const treeCacheKey = `${scope}|${owner.toLowerCase()}/${repo.toLowerCase()}@${commitSha}`;
  let treeData = lruGet(immutableTreeCache, treeCacheKey) as TreePayload | undefined | null;
  if (!treeData) {
    treeData = await fetchGitHubJson<TreePayload>(
      `${repoUrl}/git/trees/${encodeURIComponent(commitSha)}?recursive=1`,
      token,
      false,
      true,
    );
    if (treeData && Array.isArray(treeData.tree)) {
      lruSet(immutableTreeCache, treeCacheKey, treeData, MAX_TREE_CACHE_ENTRIES);
    }
  }

  if (!treeData || !Array.isArray(treeData.tree)) {
    throw new ReelError({
      kind: 'empty_repo',
      title: 'No file tree found',
      message: `GitHub did not return a file tree for ${owner}/${repo}@${commitSha.slice(0, 7)}.`,
      nextStep: 'Try another branch or repository.',
    });
  }

  const blobs = treeData.tree.filter((item) => item.type === 'blob');
  if (blobs.length === 0) {
    throw new ReelError({
      kind: 'empty_repo',
      title: 'This repository has no files',
      message: `${owner}/${repo} contains zero files at commit ${commitSha.slice(0, 7)}.`,
      nextStep: 'Pick a repository with source code to generate a film.',
    });
  }

  if (treeData.truncated) {
    warnings.push(
      `GitHub truncated the recursive file tree because this repository is very large. Code to Reel analyzed the ${blobs.length} paths returned.`,
    );
  }

  const treePaths = blobs.map((b) => b.path);
  const candidates: Array<{ path: string; sizeBytes: number }> = [];
  const skippedManifest: ManifestEntry[] = [];

  for (const blob of blobs) {
    const sizeBytes = blob.size ?? 0;
    const check = checkShouldSkipFile(blob.path, sizeBytes);
    if (check.skip) {
      skippedManifest.push({
        path: blob.path,
        sizeBytes,
        rankScore: 0,
        reason: 'filtered',
        status: 'skipped',
        skipReason: check.reason,
      });
    } else {
      candidates.push({ path: blob.path, sizeBytes });
    }
  }

  if (candidates.length === 0) {
    throw new ReelError({
      kind: 'empty_repo',
      title: 'No readable source files found',
      message: `All ${blobs.length} files in ${owner}/${repo} were filtered out as binary, generated, lockfiles, or secrets.`,
      nextStep: 'Try a repository containing readable source code.',
    });
  }

  // Initial path-based ranking to pick up to 55 candidate files to fetch from raw.githubusercontent.com
  const initialRanked = rankCandidates(candidates);
  const toFetch = initialRanked.slice(0, 55);
  const deferredSkipped = initialRanked.slice(55).map<ManifestEntry>((c) => ({
    path: c.path,
    sizeBytes: c.sizeBytes,
    rankScore: c.rankScore,
    reason: c.reason,
    status: 'skipped',
    skipReason: 'outside top sampling window',
  }));

  let completed = 0;
  options.onProgress?.({
    stage: 'files',
    label: `Reading ${toFetch.length} of ${blobs.length} files`,
    current: 0,
    total: toFetch.length,
  });

  const fetchedRaw = await mapWithConcurrency(toFetch, 8, async (item) => {
    const content = await fetchRawFileAtSha(owner, repo, commitSha, item.path, token);
    completed += 1;
    options.onProgress?.({
      stage: 'files',
      label: `Reading ${completed} of ${toFetch.length} files`,
      current: completed,
      total: toFetch.length,
    });
    return { item, content };
  });

  const fetchedFiles: Array<{ path: string; content: string; sizeBytes: number }> = [];
  for (const { item, content } of fetchedRaw) {
    if (content === null) {
      skippedManifest.push({
        path: item.path,
        sizeBytes: item.sizeBytes,
        rankScore: item.rankScore,
        reason: item.reason,
        status: 'skipped',
        skipReason: 'fetch failed',
      });
      continue;
    }
    if (contentLooksLikeSecret(content)) {
      skippedManifest.push({
        path: item.path,
        sizeBytes: item.sizeBytes,
        rankScore: item.rankScore,
        reason: item.reason,
        status: 'skipped',
        skipReason: 'potential secret detected',
      });
      continue;
    }
    if (isMinifiedContent(content)) {
      skippedManifest.push({
        path: item.path,
        sizeBytes: item.sizeBytes,
        rankScore: item.rankScore,
        reason: item.reason,
        status: 'skipped',
        skipReason: 'minified content',
      });
      continue;
    }
    fetchedFiles.push({ path: item.path, content, sizeBytes: item.sizeBytes });
  }

  if (fetchedFiles.length === 0) {
    throw new ReelError({
      kind: 'network',
      title: 'Could not download file contents',
      message: 'GitHub returned the file tree, but raw file fetches failed.',
      nextStep: 'Check your network connection or try an example reel.',
    });
  }

  options.onProgress?.({ stage: 'imports', label: 'Tracing import edges' });
  const edges = buildDependencyEdges(fetchedFiles, treePaths);

  // Derive language byte breakdown from recursive tree blobs (saves the /languages REST call);
  // only fall back to /languages if the tree contains zero recognized programming/markup extensions.
  let languagesRaw = computeLanguageStatsFromTree(blobs);
  if (Object.keys(languagesRaw).length === 0) {
    languagesRaw =
      (await fetchGitHubJson<Record<string, number>>(`${repoUrl}/languages`, token, true)) ?? {};
  }

  options.onProgress?.({ stage: 'packing', label: 'Ranking and packing context' });
  const packed = packRepositoryFiles({
    fetchedFiles,
    skippedManifest: [...skippedManifest, ...deferredSkipped],
    treePaths,
    languagesRaw,
    edges,
    commitCount: commits.length,
    charBudget,
  });

  if (treeData.truncated || deferredSkipped.length > 0) {
    warnings.push(
      `Sampled ${packed.packedFiles.length} key files (${packed.stats.totalLinesPacked.toLocaleString()} lines) out of ${blobs.length.toLocaleString()} total files.`,
    );
  }

  const meta: RepoMetadata = {
    owner,
    repo,
    fullName: repoInfo.full_name,
    description: repoInfo.description,
    defaultBranch: branch,
    requestedBranch,
    commitSha,
    stars: repoInfo.stargazers_count,
    forks: repoInfo.forks_count,
    license: repoInfo.license?.spdx_id && repoInfo.license.spdx_id !== 'NOASSERTION'
      ? repoInfo.license.spdx_id
      : repoInfo.license?.name ?? null,
    homepage: repoInfo.homepage || null,
    htmlUrl: repoInfo.html_url,
    sizeKb: repoInfo.size,
    pushedAt: repoInfo.pushed_at,
    topics: repoInfo.topics ?? [],
    truncatedTree: Boolean(treeData.truncated),
  };

  const result: IngestResult = {
    meta,
    treePaths,
    commits,
    languagesRaw,
    stats: packed.stats,
    edges,
    manifest: packed.manifest,
    packedFiles: packed.packedFiles,
    packedContext: packed.packedContext,
    warnings,
    wasSampled: packed.wasSampled || Boolean(treeData.truncated),
  };

  lruSet(ingestResultCache, ingestCacheKey, { result, fetchedAt: Date.now() }, MAX_INGEST_CACHE_ENTRIES);
  return result;
}
