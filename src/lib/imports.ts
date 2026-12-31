import type { DependencyEdge } from '../../shared/types.ts';

const JS_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

function joinNormalized(baseDir: string, rel: string): string {
  const stack = baseDir ? baseDir.split('/').filter(Boolean) : [];
  for (const part of rel.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

function getDirname(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? '' : filePath.slice(0, idx);
}

function resolveJsImport(
  fromPath: string,
  specifier: string,
  treeSet: Set<string>,
): string | null {
  if (!specifier.startsWith('.')) return null;
  const baseDir = getDirname(fromPath);
  const rawTarget = joinNormalized(baseDir, specifier);

  // Direct hit
  if (treeSet.has(rawTarget)) return rawTarget;

  // Strip .js/.mjs/.cjs extension (TypeScript ESM often imports ./foo.js for ./foo.ts)
  const stripped = rawTarget.replace(/\.(js|mjs|cjs|jsx)$/i, '');
  for (const ext of JS_EXTENSIONS) {
    if (treeSet.has(stripped + ext)) return stripped + ext;
  }
  for (const ext of JS_EXTENSIONS) {
    if (treeSet.has(`${rawTarget}${ext}`)) return `${rawTarget}${ext}`;
  }
  for (const ext of JS_EXTENSIONS) {
    if (treeSet.has(`${rawTarget}/index${ext}`)) return `${rawTarget}/index${ext}`;
  }

  return null;
}

function resolvePythonImport(
  fromPath: string,
  moduleName: string,
  relativeDots: number,
  treeSet: Set<string>,
): string | null {
  const cleanMod = moduleName.trim();
  const baseDir = getDirname(fromPath);

  if (relativeDots > 0) {
    let dir = baseDir;
    for (let i = 1; i < relativeDots; i += 1) {
      dir = getDirname(dir);
    }
    const relPath = cleanMod ? cleanMod.replace(/\./g, '/') : '';
    const target = relPath ? joinNormalized(dir, relPath) : dir;
    if (treeSet.has(`${target}.py`)) return `${target}.py`;
    if (treeSet.has(`${target}/__init__.py`)) return `${target}/__init__.py`;
    return null;
  }

  if (!cleanMod) return null;
  const modPath = cleanMod.replace(/\./g, '/');
  const candidates = [
    `${modPath}.py`,
    `${modPath}/__init__.py`,
    `src/${modPath}.py`,
    `src/${modPath}/__init__.py`,
  ];
  for (const c of candidates) {
    if (treeSet.has(c)) return c;
  }

  // Try matching relative to current package directory
  if (baseDir) {
    const local = `${baseDir}/${modPath}`;
    if (treeSet.has(`${local}.py`)) return `${local}.py`;
    if (treeSet.has(`${local}/__init__.py`)) return `${local}/__init__.py`;
  }
  return null;
}

/**
 * Extract raw JS/TS import specifiers from code (ESM import/export, require, dynamic import).
 */
export function extractJsImports(code: string): string[] {
  const specs = new Set<string>();
  // Strip block comments and line comments outside string literals
  const stripped = code.replace(
    /\/\*[\s\S]*?\*\/|\/\/.*$|(['"`])(?:\\.|(?!\1)[^\\\r\n])*\1/gm,
    (match, quote) => (quote ? match : ' '),
  );

  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^;'"`]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];

  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(stripped)) !== null) {
      const spec = match[1]?.trim();
      if (spec) specs.add(spec);
    }
  }
  return Array.from(specs);
}

/**
 * Extract Python import statements (`import a.b`, `from ..pkg import mod`, including multiline parentheses).
 */
export function extractPythonImports(code: string): Array<{ dots: number; module: string }> {
  const results: Array<{ dots: number; module: string }> = [];
  // Remove inline # comments outside quotes and collapse multiline parenthesized import lists
  const withoutComments = code
    .split('\n')
    .map((rawLine) => rawLine.replace(/#.*$/, ''))
    .join('\n')
    .replace(/(from\s+\.*[A-Za-z0-9_.]*\s+import\s*)\(([^)]*)\)/g, (_m, head, body) => {
      return `${head}${String(body).replace(/\s+/g, ' ')}`;
    });

  for (const rawLine of withoutComments.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;

    const fromMatch = line.match(/^from\s+(\.*)([A-Za-z0-9_.]*)\s+import\s+([A-Za-z0-9_.*, ()]+)/);
    if (fromMatch) {
      const dots = fromMatch[1].length;
      const baseMod = fromMatch[2];
      if (baseMod) {
        results.push({ dots, module: baseMod });
      }
      // Also check `from . import foo, bar`
      const importedNames = fromMatch[3]
        .replace(/[()]/g, '')
        .split(',')
        .map((n) => n.trim().split(/\s+as\s+/)[0].trim())
        .filter((n) => n && n !== '*');
      for (const name of importedNames) {
        const sub = baseMod ? `${baseMod}.${name}` : name;
        results.push({ dots, module: sub });
      }
      continue;
    }

    const importMatch = line.match(/^import\s+([A-Za-z0-9_.,\s]+)/);
    if (importMatch) {
      const parts = importMatch[1]
        .split(',')
        .map((p) => p.trim().split(/\s+as\s+/)[0].trim())
        .filter(Boolean);
      for (const mod of parts) {
        results.push({ dots: 0, module: mod });
      }
    }
  }

  return results;
}

/**
 * Build deduplicated real dependency edges across fetched source files.
 */
export function buildDependencyEdges(
  files: Array<{ path: string; content: string }>,
  treePaths: string[],
): DependencyEdge[] {
  const treeSet = new Set(treePaths.map((p) => p.replace(/^\/+/, '')));
  const seen = new Set<string>();
  const edges: DependencyEdge[] = [];

  for (const file of files) {
    const normFrom = file.path.replace(/^\/+/, '');
    const lower = normFrom.toLowerCase();

    if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(lower)) {
      const specs = extractJsImports(file.content);
      for (const spec of specs) {
        const target = resolveJsImport(normFrom, spec, treeSet);
        if (!target || target === normFrom) continue;
        const key = `${normFrom}->${target}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({ from: normFrom, to: target, rawImport: spec });
      }
    } else if (lower.endsWith('.py')) {
      const pyImports = extractPythonImports(file.content);
      for (const imp of pyImports) {
        const target = resolvePythonImport(normFrom, imp.module, imp.dots, treeSet);
        if (!target || target === normFrom) continue;
        const key = `${normFrom}->${target}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const prefix = '.'.repeat(imp.dots);
        edges.push({ from: normFrom, to: target, rawImport: `${prefix}${imp.module}` });
      }
    }
  }

  return edges;
}
