const SKIP_DIRS = [
  'node_modules/',
  '.git/',
  '.github/workflows/',
  'dist/',
  'build/',
  'out/',
  'coverage/',
  '.next/',
  '.nuxt/',
  '.svelte-kit/',
  '.vercel/',
  '.cache/',
  '__pycache__/',
  '.pytest_cache/',
  '.mypy_cache/',
  '.venv/',
  'venv/',
  'vendor/',
  'third_party/',
  'target/',
  'bin/',
  'obj/',
  'pkg/mod/',
];

const LOCKFILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
  'poetry.lock',
  'pipfile.lock',
  'cargo.lock',
  'go.sum',
  'gemfile.lock',
  'composer.lock',
  'mix.lock',
  'pubspec.lock',
  'shrinkwrap.json',
  'npm-shrinkwrap.json',
]);

const BINARY_AND_MEDIA_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'bmp', 'tiff', 'svg', 'heic',
  'mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'mp4', 'webm', 'mov', 'avi', 'mkv',
  'pdf', 'zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'exe', 'dll', 'so', 'dylib', 'class', 'jar', 'war', 'pyc', 'pyo', 'o', 'a', 'wasm',
  'sqlite', 'sqlite3', 'db', 'bin', 'dat', 'psd', 'sketch', 'fig', 'map',
]);

const SECRET_FILENAME_PATTERNS: RegExp[] = [
  /^\.env($|\.)/i,
  /\.env\.local$/i,
  /\.env\.(dev|prod|production|staging|test)$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /\.jks$/i,
  /\.keystore$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /^\.npmrc$/i,
  /^\.pypirc$/i,
  /^\.netrc$/i,
  /^\.htpasswd$/i,
  /credentials(\.[a-z]+)?$/i,
  /secrets?(\.[a-z]+)?$/i,
  /service[-_]?account.*\.json$/i,
];

const GENERATED_PATTERNS: RegExp[] = [
  /\.min\.(js|css|mjs)$/i,
  /\.bundle\.(js|css)$/i,
  /\.chunk\.(js|css)$/i,
  /\.generated\.[a-z]+$/i,
  /\.g\.dart$/i,
  /\.pb\.go$/i,
  /_pb2\.py$/i,
  /\.snap$/i,
  /\.d\.ts\.map$/i,
];

export interface SkipCheckResult {
  skip: boolean;
  reason?: string;
}

export function getFileExtension(filePath: string): string {
  const base = filePath.split('/').pop() ?? filePath;
  const idx = base.lastIndexOf('.');
  if (idx <= 0) return '';
  return base.slice(idx + 1).toLowerCase();
}

export function checkShouldSkipFile(filePath: string, sizeBytes: number): SkipCheckResult {
  const norm = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const lower = norm.toLowerCase();
  const base = lower.split('/').pop() ?? lower;

  // Never pack .env files or anything that looks like a secret
  if (SECRET_FILENAME_PATTERNS.some((re) => re.test(base))) {
    return { skip: true, reason: 'secret or env file' };
  }
  if (lower.includes('/secrets/') || lower.startsWith('secrets/')) {
    return { skip: true, reason: 'secret directory' };
  }

  // Lockfiles
  if (LOCKFILES.has(base)) {
    return { skip: true, reason: 'lockfile' };
  }

  // Build output & vendored dirs
  for (const dir of SKIP_DIRS) {
    if (lower.startsWith(dir) || lower.includes(`/${dir}`)) {
      const label = dir.replace(/\/$/, '');
      if (label === 'vendor' || label === 'third_party' || label === 'node_modules') {
        return { skip: true, reason: `vendored (${label})` };
      }
      return { skip: true, reason: `build/cache (${label})` };
    }
  }

  // Minified / generated
  if (GENERATED_PATTERNS.some((re) => re.test(base))) {
    return { skip: true, reason: 'generated or minified' };
  }

  // Binary & image assets
  const ext = getFileExtension(base);
  if (ext && BINARY_AND_MEDIA_EXTS.has(ext)) {
    return { skip: true, reason: `binary/media (.${ext})` };
  }

  // Huge single files (> 250 KB)
  if (sizeBytes > 250_000) {
    return { skip: true, reason: `too large (${Math.round(sizeBytes / 1024)} KB)` };
  }

  // License / legal noise beyond README
  if (base === 'license' || base === 'license.md' || base === 'license.txt' || base === 'changelog.md') {
    return { skip: true, reason: 'legal/changelog' };
  }

  return { skip: false };
}

/**
 * Extra safety scan on fetched file content to avoid packing files containing private keys or tokens.
 */
export function contentLooksLikeSecret(content: string): boolean {
  const patterns = [
    /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /\bghp_[A-Za-z0-9]{36}\b/,
    /\bsk-[A-Za-z0-9]{32,}\b/,
  ];
  return patterns.some((re) => re.test(content));
}

export function isMinifiedContent(content: string): boolean {
  if (!content) return false;
  const lines = content.split('\n');
  if (lines.length <= 3 && content.length > 1500) return true;
  const sample = lines.slice(0, 10);
  const veryLong = sample.filter((l) => l.length > 1000).length;
  return veryLong >= 2;
}
