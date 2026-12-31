export interface ParsedGitHubUrl {
  owner: string;
  repo: string;
  branch: string | null;
  canonicalUrl: string;
}

const VALID_OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const VALID_REPO = /^[A-Za-z0-9._-]+$/;

/**
 * Parse GitHub repository URLs in common forms:
 * - github.com/owner/repo
 * - https://github.com/owner/repo
 * - https://www.github.com/owner/repo.git
 * - https://github.com/owner/repo/
 * - https://github.com/owner/repo/tree/branch/optional/subpath
 * - owner/repo
 */
export function parseGitHubUrl(rawInput: string): ParsedGitHubUrl | null {
  const input = rawInput.trim();
  if (!input) return null;

  // Handle shorthand owner/repo (no spaces, no protocol, single slash)
  if (!input.includes('://') && !input.includes('github.com') && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+(\/)?$/.test(input)) {
    const [owner, rawRepo] = input.replace(/\/+$/, '').split('/');
    const repo = rawRepo.replace(/\.git$/i, '');
    if (!VALID_OWNER.test(owner) || !VALID_REPO.test(repo) || repo === '.' || repo === '..') {
      return null;
    }
    return {
      owner,
      repo,
      branch: null,
      canonicalUrl: `https://github.com/${owner}/${repo}`,
    };
  }

  let candidate = input.replace(/^git\+/i, '');
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    return null;
  }

  const segments = url.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length < 2) return null;

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');

  if (!VALID_OWNER.test(owner) || !VALID_REPO.test(repo) || repo === '.' || repo === '..') {
    return null;
  }

  let branch: string | null = null;
  if (segments[2] === 'tree' && segments[3]) {
    try {
      branch = decodeURIComponent(segments[3]);
    } catch {
      return null;
    }
  }

  return {
    owner,
    repo,
    branch,
    canonicalUrl: `https://github.com/${owner}/${repo}`,
  };
}
