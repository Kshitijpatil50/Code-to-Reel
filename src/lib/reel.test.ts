import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGitHubUrl } from './githubUrl.ts';
import { checkShouldSkipFile, contentLooksLikeSecret } from './filter.ts';
import { buildDependencyEdges, extractJsImports, extractPythonImports } from './imports.ts';
import { packRepositoryFiles } from './rankPack.ts';
import { layoutSugiyamaGraph } from './sugiyama.ts';
import { buildCaptionCues, getActiveCaption, splitIntoSentences } from './captions.ts';
import { buildTimelineMap, locateTimeInTimeline, segmentProgress } from './timeline.ts';
import { tokenizeLine } from './highlight.ts';
import { buildStandaloneHtml, safeJsonForScript } from './exportHtml.ts';
import type { FilmPayload } from '../../shared/types.ts';

test('parseGitHubUrl handles common GitHub URL shapes and rejects invalid ones', () => {
  assert.deepEqual(parseGitHubUrl('https://github.com/developit/mitt'), {
    owner: 'developit',
    repo: 'mitt',
    branch: null,
    canonicalUrl: 'https://github.com/developit/mitt',
  });
  assert.deepEqual(parseGitHubUrl('github.com/lukeed/clsx.git/'), {
    owner: 'lukeed',
    repo: 'clsx',
    branch: null,
    canonicalUrl: 'https://github.com/lukeed/clsx',
  });
  assert.deepEqual(parseGitHubUrl('https://www.github.com/ai/nanoid/tree/main/non-secure'), {
    owner: 'ai',
    repo: 'nanoid',
    branch: 'main',
    canonicalUrl: 'https://github.com/ai/nanoid',
  });
  assert.equal(parseGitHubUrl('https://gitlab.com/foo/bar'), null);
  assert.equal(parseGitHubUrl('not a url'), null);
  assert.equal(parseGitHubUrl('https://github.com/onlyowner'), null);
});

test('filter skips lockfiles, build outputs, binaries, and secrets', () => {
  assert.equal(checkShouldSkipFile('.env', 120).skip, true);
  assert.equal(checkShouldSkipFile('.env.production', 120).skip, true);
  assert.equal(checkShouldSkipFile('keys/id_rsa', 1000).skip, true);
  assert.equal(checkShouldSkipFile('package-lock.json', 50_000).skip, true);
  assert.equal(checkShouldSkipFile('dist/index.js', 2000).skip, true);
  assert.equal(checkShouldSkipFile('assets/logo.png', 2000).skip, true);
  assert.equal(checkShouldSkipFile('bundle.min.js', 4000).skip, true);
  assert.equal(checkShouldSkipFile('src/index.ts', 1200).skip, false);
  assert.equal(contentLooksLikeSecret('const k = "-----BEGIN RSA PRIVATE KEY-----"'), true);
  assert.equal(contentLooksLikeSecret('export const add = (a: number, b: number) => a + b;'), false);
});

test('imports parser extracts real JS/TS and Python dependency edges', () => {
  const jsSpecs = extractJsImports(`
    import { helper } from './utils.js';
    // import { fake } from './commented';
    const cfg = require('../config');
    export * from './types';
  `);
  assert.ok(jsSpecs.includes('./utils.js'));
  assert.ok(jsSpecs.includes('../config'));
  assert.ok(jsSpecs.includes('./types'));
  assert.equal(jsSpecs.includes('./commented'), false);

  const pySpecs = extractPythonImports(`
    from .core import engine
    import pkg.helpers as h
  `);
  assert.ok(pySpecs.some((s) => s.dots === 1 && s.module === 'core'));
  assert.ok(pySpecs.some((s) => s.module === 'pkg.helpers'));

  const edges = buildDependencyEdges(
    [
      { path: 'src/index.ts', content: "import { x } from './utils.js';" },
      { path: 'src/utils.ts', content: 'export const x = 1;' },
      { path: 'app/main.py', content: 'from .core import run' },
      { path: 'app/core.py', content: 'def run(): pass' },
    ],
    ['src/index.ts', 'src/utils.ts', 'app/main.py', 'app/core.py'],
  );
  assert.equal(edges.length, 2);
  assert.equal(edges[0].from, 'src/index.ts');
  assert.equal(edges[0].to, 'src/utils.ts');
  assert.equal(edges[1].from, 'app/main.py');
  assert.equal(edges[1].to, 'app/core.py');
});

test('packRepositoryFiles numbers lines, truncates large files, and computes exact stats', () => {
  const longFile = Array.from({ length: 500 }, (_, i) => `export const line${i} = ${i};`).join('\n');
  const res = packRepositoryFiles({
    fetchedFiles: [
      { path: 'README.md', content: '# Demo\nLine two', sizeBytes: 15 },
      { path: 'src/big.ts', content: longFile, sizeBytes: longFile.length },
    ],
    skippedManifest: [
      {
        path: 'package-lock.json',
        sizeBytes: 1000,
        rankScore: 0,
        reason: 'filtered',
        status: 'skipped',
        skipReason: 'lockfile',
      },
    ],
    treePaths: ['README.md', 'src/big.ts', 'package-lock.json'],
    languagesRaw: { TypeScript: 800, Markdown: 200 },
    edges: [],
    commitCount: 12,
    charBudget: 60_000,
  });

  assert.equal(res.stats.totalFilesInTree, 3);
  assert.equal(res.stats.languages[0].language, 'TypeScript');
  assert.equal(res.stats.languages[0].percentage, 80);
  assert.equal(res.stats.truncatedCount, 1);
  assert.ok(res.packedContext.includes('=== FILE: README.md'));
  assert.ok(res.packedContext.includes('[TRUNCATED AT LINE'));
});

test('layoutSugiyamaGraph handles cycles, caps at 12 nodes, and avoids node overlap', () => {
  const manyNodes = Array.from({ length: 16 }, (_, i) => ({
    id: `n${i}`,
    label: `Module ${i}`,
  }));
  const edges = [
    { from: 'n0', to: 'n1' },
    { from: 'n1', to: 'n2' },
    { from: 'n2', to: 'n0' }, // cycle!
    ...Array.from({ length: 12 }, (_, i) => ({ from: 'n0', to: `n${i + 3}` })),
  ];

  const a = layoutSugiyamaGraph(manyNodes, edges, { maxNodes: 12 });
  const b = layoutSugiyamaGraph(manyNodes, edges, { maxNodes: 12 });

  assert.equal(a.nodes.length, 12);
  assert.ok(a.nodes.some((n) => n.id === '__grouped__'));
  // Strictly deterministic
  assert.deepEqual(a.nodes, b.nodes);

  // Pairwise non-overlap check
  for (let i = 0; i < a.nodes.length; i += 1) {
    for (let j = i + 1; j < a.nodes.length; j += 1) {
      const p = a.nodes[i];
      const q = a.nodes[j];
      const overlapX = p.x < q.x + q.width && p.x + p.width > q.x;
      const overlapY = p.y < q.y + q.height && p.y + p.height > q.y;
      assert.equal(overlapX && overlapY, false, `Nodes ${p.id} and ${q.id} overlap`);
    }
  }
});

test('captions and timeline math allocate proportional timing deterministically', () => {
  const sentences = splitIntoSentences('First short line. Second much longer sentence for testing. Done!');
  assert.equal(sentences.length, 3);
  const cues = buildCaptionCues('Short. This is a noticeably longer second sentence.', 10);
  assert.equal(cues.length, 2);
  assert.ok(cues[1].endSeconds - cues[1].startSeconds > cues[0].endSeconds - cues[0].startSeconds);
  assert.equal(getActiveCaption(cues, 0.2)?.text, 'Short.');

  const timeline = buildTimelineMap(
    [
      {
        id: 's1',
        chapterTitle: 'One',
        narration: 'Hello.',
        estimatedSeconds: 10,
        visual: { type: 'text_fallback', summary: 'Hello' },
      },
      {
        id: 's2',
        chapterTitle: 'Two',
        narration: 'World.',
        estimatedSeconds: 15,
        visual: { type: 'text_fallback', summary: 'World' },
      },
    ],
    {
      s1: { sceneId: 's1', audioBase64: '', mimeType: 'audio/wav', durationSeconds: 8 },
    },
    'gemini',
  );
  assert.equal(timeline.totalDuration, 23);
  assert.equal(locateTimeInTimeline(timeline, 9).segmentIndex, 1);
  assert.equal(segmentProgress(0.5, 0, 1) > 0.5, true); // easeOutCubic
});

test('tokenizeLine highlights keywords, strings, and comments safely', () => {
  const tokens = tokenizeLine('const msg = "hi"; // note', 'typescript');
  assert.ok(tokens.some((t) => t.kind === 'keyword' && t.text === 'const'));
  assert.ok(tokens.some((t) => t.kind === 'string' && t.text === '"hi"'));
  assert.ok(tokens.some((t) => t.kind === 'comment' && t.text.includes('note')));
});

test('exportHtml escapes script injection and excludes Ask the director', () => {
  const escaped = safeJsonForScript({ evil: '</script><img src=x onerror=alert(1)>' });
  assert.equal(escaped.includes('</script>'), false);
  assert.ok(escaped.includes('\\u003c/script\\u003e'));

  const film: FilmPayload = {
    version: 1,
    cacheKey: 'test',
    generatedAt: '2026-01-01T00:00:00Z',
    audioMode: 'webspeech',
    voiceLabel: 'Browser Web Speech',
    meta: {
      owner: 'a',
      repo: 'b',
      fullName: 'a/b',
      description: null,
      defaultBranch: 'main',
      requestedBranch: null,
      commitSha: '1234567890abcdef',
      stars: 1,
      forks: 0,
      license: 'MIT',
      homepage: null,
      htmlUrl: 'https://github.com/a/b',
      sizeKb: 10,
      pushedAt: null,
      topics: [],
      truncatedTree: false,
    },
    stats: {
      totalFilesInTree: 1,
      sourceFilesAnalyzed: 1,
      totalBytes: 10,
      totalLinesPacked: 1,
      includedCount: 1,
      truncatedCount: 0,
      skippedCount: 0,
      commitCount: 1,
      dependencyEdgeCount: 0,
      languages: [],
      topExtensions: [],
    },
    edges: [],
    commits: [],
    manifest: [],
    treePaths: ['index.ts'],
    screenplay: {
      title: 'Test <script>alert(1)</script>',
      logline: 'Logline',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'Opening',
          narration: 'Hello world.',
          estimatedSeconds: 8,
          visual: { type: 'text_fallback', summary: 'Summary' },
        },
      ],
    },
    validation: {
      repaired: false,
      initialIssues: [],
      remainingIssues: [],
      droppedSceneIds: [],
      downgradedSceneIds: [],
    },
    audioClips: {},
    packedContext: 'SECRET_CONTEXT_MUST_NOT_LEAK',
  };

  const html = buildStandaloneHtml(film);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('SECRET_CONTEXT_MUST_NOT_LEAK'), false);
  assert.equal(html.toLowerCase().includes('ask the director'), false);
  assert.ok(html.includes('browser\'s built-in Web Speech voice'));
  assert.ok(html.includes('ALLOWED_MIME'));
  assert.ok(html.includes('speechToken'));
  assert.ok(html.includes('Math.min(0.25'));
  assert.ok(html.includes('pendingSeek'));
  assert.ok(html.includes('@media (max-width: 767px)'));
});

test('regression: git+ URL prefix, string-safe JS imports, multiline Python imports, trailing newline, ellipses', () => {
  assert.deepEqual(parseGitHubUrl('git+https://github.com/developit/mitt.git'), {
    owner: 'developit',
    repo: 'mitt',
    branch: null,
    canonicalUrl: 'https://github.com/developit/mitt',
  });

  const jsSpecs = extractJsImports(`
    const url = "https://example.com/a//b"; import { ok } from './ok'; // import { bad } from './bad';
  `);
  assert.ok(jsSpecs.includes('./ok'));
  assert.equal(jsSpecs.includes('./bad'), false);

  const pySpecs = extractPythonImports(`
    from .pkg import (
      alpha,
      beta,
    )
  `);
  assert.ok(pySpecs.some((s) => s.dots === 1 && s.module === 'pkg'));

  const packRes = packRepositoryFiles({
    fetchedFiles: [{ path: 'a.ts', content: 'line1\nline2\n', sizeBytes: 12 }],
    skippedManifest: [],
    treePaths: ['a.ts'],
    languagesRaw: { TypeScript: 12 },
    edges: [],
    commitCount: 1,
    charBudget: 10_000,
  });
  assert.equal(packRes.packedFiles[0].totalLines, 2);

  const sentences = splitIntoSentences('Wait... really?! Yes, done. ...');
  assert.deepEqual(sentences, ['Wait...', 'really?!', 'Yes, done.']);
});

test('captionStyle sanitizes font styles, XL size, colors, custom hex, and preserves backward compatibility', async () => {
  const {
    CAPTION_COLOR_SCHEMES,
    CAPTION_FONT_FAMILIES,
    DEFAULT_CAPTION_STYLE,
    getCaptionPresentation,
    hexToRgba,
    isDefaultCaptionStyle,
    normalizeHexColor,
    sanitizeCaptionStyle,
  } = await import('./captionStyle.ts');

  assert.equal(CAPTION_FONT_FAMILIES.length, 4);
  assert.ok(CAPTION_COLOR_SCHEMES.length >= 7);
  assert.equal(normalizeHexColor('#E6A829'), '#e6a829');
  assert.equal(normalizeHexColor('javascript:alert(1)'), null);
  assert.equal(normalizeHexColor('#123'), null);
  assert.equal(hexToRgba('#102030', 0.5), 'rgba(16, 32, 48, 0.5)');

  assert.deepEqual(sanitizeCaptionStyle(null), DEFAULT_CAPTION_STYLE);
  assert.deepEqual(
    sanitizeCaptionStyle({
      format: 'neon',
      size: 'xxl',
      contrast: 'ultra',
      highContrastMode: 'yes',
      colorScheme: 'pink',
      fontFamily: 'comic',
      customColor: 'not-a-hex',
    }),
    DEFAULT_CAPTION_STYLE,
  );
  // Backward compatible with previously saved objects lacking fontFamily / customColor
  assert.deepEqual(sanitizeCaptionStyle({ format: 'cinema', size: 'lg', contrast: 'solid' }), {
    format: 'cinema',
    size: 'lg',
    contrast: 'solid',
    highContrastMode: false,
    colorScheme: 'parchment',
    fontFamily: 'sans',
    customColor: null,
  });

  assert.equal(isDefaultCaptionStyle(DEFAULT_CAPTION_STYLE), true);
  assert.equal(isDefaultCaptionStyle({ ...DEFAULT_CAPTION_STYLE, colorScheme: 'yellow' }), false);
  assert.equal(isDefaultCaptionStyle({ ...DEFAULT_CAPTION_STYLE, fontFamily: 'serif' }), false);
  assert.equal(isDefaultCaptionStyle({ ...DEFAULT_CAPTION_STYLE, size: 'xl' }), false);
  assert.equal(isDefaultCaptionStyle({ ...DEFAULT_CAPTION_STYLE, customColor: '#ff00aa' }), false);
  assert.equal(isDefaultCaptionStyle({ ...DEFAULT_CAPTION_STYLE, highContrastMode: true }), false);

  const hcYellow = getCaptionPresentation({
    format: 'cinema',
    size: 'lg',
    contrast: 'soft',
    highContrastMode: true,
    colorScheme: 'yellow',
    fontFamily: 'sans',
    customColor: null,
  });
  assert.equal(hcYellow.colorHex, '#ffe600');
  assert.ok(hcYellow.desktopTextClass.includes('font-semibold'));
  assert.ok(hcYellow.desktopTextClass.includes('text-[16px]'));
  assert.ok(hcYellow.desktopTextStyle.backgroundColor?.includes('0.92'));
  assert.ok(hcYellow.desktopTextStyle.textShadow?.includes('rgba(0, 0, 0, 1)'));

  const posterCustom = getCaptionPresentation({
    format: 'standard',
    size: 'xl',
    contrast: 'high',
    highContrastMode: false,
    colorScheme: 'amber',
    fontFamily: 'poster',
    customColor: '#7de6b3',
  });
  assert.equal(posterCustom.colorHex, '#7de6b3');
  assert.equal(posterCustom.desktopTextStyle.textTransform, 'uppercase');
  assert.ok(posterCustom.desktopTextStyle.fontFamily.includes('Anton'));
  assert.ok(posterCustom.desktopTextClass.includes('text-[20px]'));

  const serifSoft = getCaptionPresentation({
    format: 'standard',
    size: 'md',
    contrast: 'soft',
    highContrastMode: false,
    colorScheme: 'parchment',
    fontFamily: 'serif',
    customColor: '#ff8800',
  });
  assert.ok(serifSoft.desktopTextStyle.fontFamily.includes('Fraunces'));
  assert.equal(serifSoft.colorHex, 'rgba(255, 136, 0, 0.82)');

  const whiteSolid = getCaptionPresentation({
    format: 'cinema',
    size: 'sm',
    contrast: 'solid',
    highContrastMode: true,
    colorScheme: 'white',
    fontFamily: 'mono',
    customColor: null,
  });
  assert.equal(whiteSolid.colorHex, '#ffffff');
  assert.ok(whiteSolid.desktopTextStyle.fontFamily.includes('JetBrains Mono'));
});

test('sceneLookup prioritizes code_focus chapters and maps length presets cleanly', async () => {
  const {
    findBestChapterForPaths,
    findChaptersForPath,
    getLengthPresetMeta,
    normalizeRepoPath,
  } = await import('./sceneLookup.ts');
  const { buildFilmCacheKey } = await import('../../server/cache.ts');

  assert.equal(normalizeRepoPath('./src\\index.ts'), 'src/index.ts');
  assert.equal(getLengthPresetMeta('brief').minScenes, 5);
  assert.equal(getLengthPresetMeta('brief').maxScenes, 7);
  assert.equal(getLengthPresetMeta('standard').minScenes, 8);
  assert.equal(getLengthPresetMeta('standard').maxScenes, 12);
  assert.equal(getLengthPresetMeta('deep').minScenes, 12);
  assert.equal(getLengthPresetMeta('deep').maxScenes, 14);
  assert.equal(getLengthPresetMeta(undefined).key, 'standard');

  assert.equal(
    buildFilmCacheKey('developit', 'mitt', 'abcdef123456', 'standard'),
    'developit__mitt__abcdef123456',
  );
  assert.equal(
    buildFilmCacheKey('developit', 'mitt', 'abcdef123456', 'brief'),
    'developit__mitt__abcdef123456__brief',
  );
  assert.equal(
    buildFilmCacheKey('developit', 'mitt', 'abcdef123456', 'deep'),
    'developit__mitt__abcdef123456__deep',
  );

  const scenes: FilmPayload['screenplay']['scenes'] = [
    {
      id: 's1',
      chapterTitle: 'Tree',
      narration: 'File tree overview.',
      estimatedSeconds: 10,
      visual: { type: 'file_tree', highlightedPaths: [{ path: 'src/core.ts', note: 'Core' }] },
    },
    {
      id: 's2',
      chapterTitle: 'Flow',
      narration: 'Call flow.',
      estimatedSeconds: 10,
      visual: {
        type: 'request_flow',
        flowTitle: 'Emit',
        steps: [{ path: './src/core.ts', symbol: 'emit', description: 'Dispatches' }],
      },
    },
    {
      id: 's3',
      chapterTitle: 'Core Excerpt',
      narration: 'Walk through emit.',
      estimatedSeconds: 12,
      visual: {
        type: 'code_focus',
        path: 'src/core.ts',
        startLine: 1,
        endLine: 4,
        highlights: [{ startLine: 1, endLine: 2, caption: 'Entry' }],
      },
    },
  ];

  const matches = findChaptersForPath(scenes, 'src/core.ts');
  assert.equal(matches.length, 3);
  assert.equal(matches[0].sceneIndex, 2); // code_focus prioritized first
  assert.equal(matches[1].sceneIndex, 1); // request_flow second
  assert.equal(matches[2].sceneIndex, 0); // file_tree third

  assert.equal(findBestChapterForPaths(scenes, ['src/core.ts'], 2)?.sceneIndex, 1);
  assert.equal(findChaptersForPath(scenes, 'missing.ts').length, 0);
});

test('exportHtml parity includes chapters drawer, mute toggle, subtitle style popover, and replay slate', () => {
  const film: FilmPayload = {
    version: 1,
    cacheKey: 'parity',
    generatedAt: '2026-01-01T00:00:00Z',
    audioMode: 'webspeech',
    voiceLabel: 'Browser Web Speech',
    meta: {
      owner: 'a',
      repo: 'b',
      fullName: 'a/b',
      description: null,
      defaultBranch: 'main',
      requestedBranch: null,
      commitSha: '1234567890abcdef',
      stars: 1,
      forks: 0,
      license: 'MIT',
      homepage: null,
      htmlUrl: 'https://github.com/a/b',
      sizeKb: 10,
      pushedAt: null,
      topics: [],
      truncatedTree: false,
    },
    stats: {
      totalFilesInTree: 1,
      sourceFilesAnalyzed: 1,
      totalBytes: 10,
      totalLinesPacked: 1,
      includedCount: 1,
      truncatedCount: 0,
      skippedCount: 0,
      commitCount: 1,
      dependencyEdgeCount: 0,
      languages: [],
      topExtensions: [],
    },
    edges: [],
    commits: [],
    manifest: [],
    treePaths: ['index.ts'],
    screenplay: {
      title: 'Parity Test',
      logline: 'Logline',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'Opening',
          narration: 'Hello world.',
          estimatedSeconds: 8,
          visual: { type: 'text_fallback', summary: 'Summary' },
        },
      ],
    },
    validation: {
      repaired: false,
      initialIssues: [],
      remainingIssues: [],
      droppedSceneIds: [],
      downgradedSceneIds: [],
    },
    audioClips: {},
    packedContext: 'MUST_STAY_OUT',
  };

  const html = buildStandaloneHtml(film, {
    format: 'cinema',
    size: 'lg',
    contrast: 'solid',
    highContrastMode: true,
    colorScheme: 'yellow',
    fontFamily: 'serif',
    customColor: null,
  });

  assert.ok(html.includes('id="chaptersDrawer"'));
  assert.ok(html.includes('id="muteBtn"'));
  assert.ok(html.includes('id="stylePopover"'));
  assert.ok(html.includes('id="fontGrid"'));
  assert.ok(html.includes('id="endSlate"'));
  assert.ok(html.includes('id="replayBtn"'));
  assert.ok(html.includes('id="sceneProgressFill"'));
  assert.ok(html.includes('#ffe600'));
  assert.ok(html.includes('"format":"cinema"'));
  assert.ok(html.includes('"fontFamily":"serif"'));
  assert.ok(html.includes('"highContrastMode":true'));
  assert.ok(html.includes("audio.addEventListener('ended'"));
  assert.ok(html.includes('globalTime >= totalDur - 0.15'));
  assert.ok(html.includes('document.exitFullscreen().catch'));
  assert.equal(html.includes('MUST_STAY_OUT'), false);
  assert.equal(html.toLowerCase().includes('ask the director'), false);
});

test('filePreview parses packedContext lines, formats bytes, gathers notes, and selects excerpts', async () => {
  const {
    formatBytes,
    getFileNotesForPath,
    getFilePreviewExcerpt,
    inferLanguageFromPath,
    parsePackedContextFiles,
  } = await import('./filePreview.ts');

  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(3868), '3.8 KB');
  assert.equal(formatBytes(15 * 1024), '15 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.0 MB');
  assert.equal(inferLanguageFromPath('src/index.ts'), 'typescript');
  assert.equal(inferLanguageFromPath('.github/workflows/ci.yml'), 'yaml');
  assert.equal(inferLanguageFromPath('app/main.py'), 'python');

  const packedContext = [
    '=== FILE: src/core.ts (lines 1-3 of 12, truncated) ===',
    ' 1 | export function run() {',
    ' 2 |   return 42;',
    ' 3 | }',
    '... [TRUNCATED AT LINE 3 OF 12] ...',
    '',
    '=== FILE: README.md (2 lines) ===',
    ' 1 | # Demo',
    ' 2 | Hello world',
  ].join('\n');

  const map = parsePackedContextFiles(packedContext);
  assert.equal(map.size, 2);
  const core = map.get('src/core.ts');
  assert.ok(core);
  assert.equal(core.truncated, true);
  assert.equal(core.totalLines, 12);
  assert.equal(core.lines.length, 3);
  assert.equal(core.lines[0].text, 'export function run() {');

  const scenes: FilmPayload['screenplay']['scenes'] = [
    {
      id: 's1',
      chapterTitle: 'Layout',
      narration: 'Files.',
      estimatedSeconds: 10,
      visual: {
        type: 'file_tree',
        highlightedPaths: [{ path: './src/core.ts', note: 'Main entry module.' }],
      },
    },
    {
      id: 's2',
      chapterTitle: 'Trace',
      narration: 'Call trace.',
      estimatedSeconds: 10,
      visual: {
        type: 'request_flow',
        flowTitle: 'Run',
        steps: [{ path: 'src/core.ts', symbol: 'run', description: 'Returns the constant.' }],
      },
    },
    {
      id: 's3',
      chapterTitle: 'Core Code',
      narration: 'Excerpt.',
      estimatedSeconds: 10,
      visual: {
        type: 'code_focus',
        path: 'src/core.ts',
        startLine: 2,
        endLine: 3,
        excerpt: '  return 42;\n}',
        language: 'typescript',
        highlights: [{ startLine: 2, endLine: 2, caption: 'Key return' }],
      },
    },
  ];

  const notes = getFileNotesForPath(scenes, 'src/core.ts');
  assert.equal(notes.length, 2);
  assert.equal(notes[0].source, 'file_tree');
  assert.equal(notes[1].symbol, 'run');

  const focusExcerpt = getFilePreviewExcerpt({
    path: 'src/core.ts',
    scenes,
    packedFilesMap: map,
    maxLines: 10,
    mode: 'focus',
  });
  assert.ok(focusExcerpt);
  assert.equal(focusExcerpt.source, 'code_focus');
  assert.equal(focusExcerpt.startLine, 2);
  assert.equal(focusExcerpt.highlightCaption, 'Key return');
  assert.equal(focusExcerpt.hasMoreLines, false);

  const topExcerpt = getFilePreviewExcerpt({
    path: 'src/core.ts',
    scenes,
    packedFilesMap: map,
    maxLines: 2,
    mode: 'top',
  });
  assert.ok(topExcerpt);
  assert.equal(topExcerpt.source, 'packed');
  assert.equal(topExcerpt.startLine, 1);
  assert.equal(topExcerpt.endLine, 2);
  assert.equal(topExcerpt.hasMoreLines, true);

  assert.equal(
    getFilePreviewExcerpt({ path: 'missing.ts', scenes, packedFilesMap: map }),
    null,
  );
});

test('exportFormats generates valid SRT captions and Markdown production notes', async () => {
  const { buildMarkdownNotes, buildSrtCaptions, formatSrtTimestamp } = await import('./exportFormats.ts');

  assert.equal(formatSrtTimestamp(0), '00:00:00,000');
  assert.equal(formatSrtTimestamp(65.432), '00:01:05,432');
  assert.equal(formatSrtTimestamp(3661.005), '01:01:01,005');

  const film: FilmPayload = {
    version: 1,
    cacheKey: 'exp',
    generatedAt: '2026-01-01T00:00:00Z',
    audioMode: 'webspeech',
    voiceLabel: 'Browser Web Speech',
    meta: {
      owner: 'acme',
      repo: 'demo',
      fullName: 'acme/demo',
      description: 'Demo repo',
      defaultBranch: 'main',
      requestedBranch: null,
      commitSha: 'abcdef1234567890',
      stars: 42,
      forks: 3,
      license: 'MIT',
      homepage: null,
      htmlUrl: 'https://github.com/acme/demo',
      sizeKb: 12,
      pushedAt: null,
      topics: [],
      truncatedTree: false,
    },
    stats: {
      totalFilesInTree: 3,
      sourceFilesAnalyzed: 2,
      totalBytes: 2048,
      totalLinesPacked: 40,
      includedCount: 2,
      truncatedCount: 0,
      skippedCount: 1,
      commitCount: 5,
      dependencyEdgeCount: 1,
      languages: [{ language: 'TypeScript', bytes: 2048, percentage: 100 }],
      topExtensions: [{ ext: '.ts', count: 2 }],
    },
    edges: [{ from: 'src/index.ts', to: 'src/util.ts', rawImport: './util' }],
    commits: [],
    manifest: [{ path: 'src/index.ts', sizeBytes: 1000, rankScore: 10, reason: 'entry', status: 'included' }],
    treePaths: ['src/index.ts', 'src/util.ts'],
    screenplay: {
      title: 'Demo Film',
      logline: 'How demo works.',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'Core Logic',
          narration: 'First sentence. Second sentence.',
          estimatedSeconds: 10,
          visual: {
            type: 'code_focus',
            path: 'src/index.ts',
            startLine: 1,
            endLine: 2,
            excerpt: 'export const x = 1;\nexport const y = 2;',
            language: 'typescript',
            highlights: [{ startLine: 1, endLine: 1, caption: 'Exports x' }],
          },
        },
        {
          id: 's2',
          chapterTitle: 'Caveats',
          narration: 'Watch the edge case.',
          estimatedSeconds: 8,
          visual: {
            type: 'gotchas',
            items: [{ title: 'No caching', detail: 'Recomputes every call.' }],
            improvement: { title: 'Add memo', detail: 'Cache by key.' },
          },
        },
      ],
    },
    validation: {
      repaired: false,
      initialIssues: [],
      remainingIssues: [],
      droppedSceneIds: [],
      downgradedSceneIds: [],
    },
    audioClips: {},
  };

  const srt = buildSrtCaptions(film);
  assert.ok(srt.includes('1\n00:00:00,000 --> '));
  assert.ok(srt.includes('First sentence.'));
  assert.ok(srt.includes('Second sentence.'));
  assert.ok(srt.includes('Watch the edge case.'));

  const md = buildMarkdownNotes(film);
  assert.ok(md.includes('# Demo Film'));
  assert.ok(md.includes('[acme/demo](https://github.com/acme/demo)'));
  assert.ok(md.includes('## 01. Core Logic'));
  assert.ok(md.includes('```typescript\nexport const x = 1;\nexport const y = 2;\n```'));
  assert.ok(md.includes('**No caching**: Recomputes every call.'));
});

test('recentFilms sanitizes untrusted entries, dedupes, caps at 6, and removes cleanly', async () => {
  const {
    MAX_RECENT_FILMS,
    removeRecentFilmFromList,
    sanitizeRecentFilms,
    upsertRecentFilmList,
  } = await import('./recentFilms.ts');

  const invalid = sanitizeRecentFilms([
    null,
    { cacheKey: 'missing-fields' },
    {
      cacheKey: 'ok1',
      owner: 'a',
      repo: 'b',
      fullName: 'a/b',
      commitSha: '1234567',
      title: 'Title',
      logline: 'Log',
      sceneCount: 8,
      durationSeconds: 120,
      language: 'TypeScript',
      audioMode: 'gemini',
      watchedAt: '2026-01-01T00:00:00Z',
      isExample: true,
      exampleFileUrl: 'javascript:alert(1)', // must be rejected!
    },
  ]);
  assert.equal(invalid.length, 1);
  assert.equal(invalid[0].exampleFileUrl, undefined);
  assert.equal(invalid[0].isExample, undefined);

  let list = sanitizeRecentFilms([]);
  for (let i = 0; i < 8; i += 1) {
    list = upsertRecentFilmList(list, {
      cacheKey: `k${i}`,
      owner: 'o',
      repo: `r${i}`,
      fullName: `o/r${i}`,
      commitSha: 'abcdef1',
      title: `Film ${i}`,
      logline: '',
      sceneCount: 5,
      durationSeconds: 60,
      language: 'JS',
      audioMode: 'webspeech',
      watchedAt: '2026-01-01T00:00:00Z',
    });
  }
  assert.equal(list.length, MAX_RECENT_FILMS);
  assert.equal(list[0].cacheKey, 'k7');

  // Re-recording moves existing entry to front without duplicating
  list = upsertRecentFilmList(list, { ...list[3], title: 'Film Updated' });
  assert.equal(list.length, MAX_RECENT_FILMS);
  assert.equal(list[0].title, 'Film Updated');

  const removed = removeRecentFilmFromList(list, list[0].cacheKey);
  assert.equal(removed.length, MAX_RECENT_FILMS - 1);
});

test('directorPrompts builds repo-grounded starter questions strictly from film payload', async () => {
  const { buildStarterQuestions } = await import('./directorPrompts.ts');

  const film: FilmPayload = {
    version: 1,
    cacheKey: 'dp',
    generatedAt: '2026-01-01T00:00:00Z',
    audioMode: 'webspeech',
    voiceLabel: 'Browser Web Speech',
    meta: {
      owner: 'acme',
      repo: 'router',
      fullName: 'acme/router',
      description: null,
      defaultBranch: 'main',
      requestedBranch: null,
      commitSha: '1234567',
      stars: 1,
      forks: 0,
      license: 'MIT',
      homepage: null,
      htmlUrl: 'https://github.com/acme/router',
      sizeKb: 5,
      pushedAt: null,
      topics: [],
      truncatedTree: false,
    },
    stats: {
      totalFilesInTree: 3,
      sourceFilesAnalyzed: 3,
      totalBytes: 500,
      totalLinesPacked: 30,
      includedCount: 3,
      truncatedCount: 0,
      skippedCount: 0,
      commitCount: 1,
      dependencyEdgeCount: 2,
      languages: [],
      topExtensions: [],
    },
    edges: [
      { from: 'src/a.ts', to: 'src/match.ts', rawImport: './match' },
      { from: 'src/b.ts', to: 'src/match.ts', rawImport: './match' },
    ],
    commits: [],
    manifest: [],
    treePaths: ['src/a.ts', 'src/b.ts', 'src/match.ts'],
    screenplay: {
      title: 'Router',
      logline: 'Matches URLs.',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'Dispatch',
          narration: 'Flow.',
          estimatedSeconds: 10,
          visual: {
            type: 'request_flow',
            flowTitle: 'Incoming request',
            steps: [{ path: 'src/match.ts', symbol: 'match', description: 'Matches path' }],
          },
        },
        {
          id: 's2',
          chapterTitle: 'Core',
          narration: 'Code.',
          estimatedSeconds: 10,
          visual: {
            type: 'code_focus',
            path: 'src/match.ts',
            startLine: 1,
            endLine: 3,
            highlights: [],
          },
        },
        {
          id: 's3',
          chapterTitle: 'Edge cases',
          narration: 'Gotchas.',
          estimatedSeconds: 10,
          visual: {
            type: 'gotchas',
            items: [{ title: 'Trailing slashes', detail: 'Treated differently.' }],
            improvement: { title: 'Normalize', detail: 'Strip trailing slash.' },
          },
        },
      ],
    },
    validation: {
      repaired: false,
      initialIssues: [],
      remainingIssues: [],
      droppedSceneIds: [],
      downgradedSceneIds: [],
    },
    audioClips: {},
  };

  const prompts = buildStarterQuestions(film);
  assert.equal(prompts.length, 4);
  assert.ok(prompts.some((q) => q.includes('src/match.ts')));
  assert.ok(prompts.some((q) => q.includes('Incoming request')));
  assert.ok(prompts.some((q) => q.includes('Trailing slashes')));
});

test('deepLink parses/builds chapter share URLs and safe GitHub file line permalinks', async () => {
  const { buildFilmShareUrl, buildGitHubFileLineUrl, parseDeepLinkParams } = await import('./deepLink.ts');

  assert.deepEqual(
    parseDeepLinkParams('?example=mitt&ch=4&t=32'),
    { exampleId: 'mitt', chapter: 4, timeSeconds: 32 },
  );
  assert.deepEqual(
    parseDeepLinkParams('?repo=developit/mitt&ch=2&cut=deep'),
    { repoFullName: 'developit/mitt', chapter: 2, cut: 'deep' },
  );
  // Reject malformed / unsafe inputs
  assert.deepEqual(
    parseDeepLinkParams('?example=<script>&repo=not-valid&ch=0&t=-5&cut=huge'),
    {},
  );

  const mockFilm = {
    meta: { owner: 'developit', repo: 'mitt' },
    lengthPreset: 'brief',
  } as FilmPayload;

  assert.equal(
    buildFilmShareUrl({
      origin: 'https://reel.example',
      pathname: '/',
      film: mockFilm,
      exampleId: 'mitt',
      chapterIndex: 2,
      timeSeconds: 18.9,
    }),
    'https://reel.example/?example=mitt&ch=3&t=18',
  );
  assert.equal(
    buildFilmShareUrl({
      origin: 'https://reel.example',
      pathname: '/',
      film: mockFilm,
      chapterIndex: 0,
      timeSeconds: 0,
    }),
    'https://reel.example/?repo=developit%2Fmitt&cut=brief&ch=1',
  );

  assert.equal(
    buildGitHubFileLineUrl({
      owner: 'developit',
      repo: 'mitt',
      commitSha: 'abcdef1234567',
      filePath: './src/index.ts',
      startLine: 10,
      endLine: 22,
    }),
    'https://github.com/developit/mitt/blob/abcdef1234567/src/index.ts#L10-L22',
  );
  assert.equal(
    buildGitHubFileLineUrl({
      owner: 'developit',
      repo: 'mitt',
      commitSha: 'abcdef1234567',
      filePath: '../etc/passwd',
      startLine: 1,
    }),
    null,
  );
  assert.equal(
    buildGitHubFileLineUrl({
      owner: 'developit',
      repo: 'mitt',
      commitSha: 'not-a-sha',
      filePath: 'src/index.ts',
    }),
    null,
  );
});

test('filmSession sanitizes entries, persists Q&A history, resume points, and gotcha flags', async () => {
  const {
    MAX_ASK_HISTORY_PER_FILM,
    MAX_SAVED_SESSIONS,
    emptyFilmSession,
    sanitizeFilmSessions,
    toggleSessionGotcha,
    updateSessionResumePoint,
    upsertSessionAskEntry,
  } = await import('./filmSession.ts');

  const raw: Record<string, unknown> = {
    bad: 'not-an-object',
  };
  for (let i = 0; i < MAX_SAVED_SESSIONS + 5; i += 1) {
    raw[`film-${i}`] = {
      askHistory: [
        { q: 'Valid question', a: { answer: 'Answer text', citedPaths: ['src/index.ts', 42], answeredByCode: true }, askedAt: '2026-01-01T00:00:00Z' },
        { q: '', a: { answer: 'Should drop' } },
      ],
      resumeTimeSeconds: -10, // clamps to 0
      resumeChapterIndex: 2.9, // floors to 2
      flaggedGotchas: ['No caching', 'No caching', ''],
      updatedAt: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
    };
  }

  const sanitized = sanitizeFilmSessions(raw);
  assert.equal(Object.keys(sanitized).length, MAX_SAVED_SESSIONS);
  const newest = sanitized[`film-${MAX_SAVED_SESSIONS + 4}`];
  assert.ok(newest);
  assert.equal(newest.askHistory.length, 1);
  assert.deepEqual(newest.askHistory[0].a.citedPaths, ['src/index.ts']);
  assert.equal(newest.resumeTimeSeconds, 0);
  assert.equal(newest.resumeChapterIndex, 2);
  assert.deepEqual(newest.flaggedGotchas, ['No caching']);

  let session = emptyFilmSession();
  for (let i = 0; i < MAX_ASK_HISTORY_PER_FILM + 3; i += 1) {
    session = upsertSessionAskEntry(session, {
      q: `Q${i}`,
      a: { answer: `A${i}`, citedPaths: [], answeredByCode: true },
      askedAt: `2026-02-01T00:00:${String(i).padStart(2, '0')}Z`,
    });
  }
  assert.equal(session.askHistory.length, MAX_ASK_HISTORY_PER_FILM);
  assert.equal(session.askHistory[0].q, `Q${MAX_ASK_HISTORY_PER_FILM + 2}`);

  session = toggleSessionGotcha(session, 'Global state');
  assert.deepEqual(session.flaggedGotchas, ['Global state']);
  session = toggleSessionGotcha(session, 'Global state');
  assert.deepEqual(session.flaggedGotchas, []);

  session = updateSessionResumePoint(session, 42.67, 3);
  assert.equal(session.resumeTimeSeconds, 42.7);
  assert.equal(session.resumeChapterIndex, 3);
});

test('regression: malformed percent branch URL, import regex boundaries, and markdown triple-backtick fences', async () => {
  const { buildMarkdownNotes } = await import('./exportFormats.ts');

  assert.equal(parseGitHubUrl('https://github.com/developit/mitt/tree/%E0%A4%A'), null);

  const jsSpecs = extractJsImports(`
    export const label = "hello from './fake-inline'";
    export const count = 1;
    const msg = "world from './fake-next-stmt'";
    import {
      alpha,
      beta,
    } from './real-multi';
    export { alpha } from './real-reexport';
  `);
  assert.deepEqual(jsSpecs, ['./real-multi', './real-reexport']);

  const film: FilmPayload = {
    version: 1,
    cacheKey: 'fence-test',
    generatedAt: '2026-01-01T00:00:00Z',
    audioMode: 'webspeech',
    voiceLabel: 'Browser Web Speech',
    meta: {
      owner: 'acme',
      repo: 'docs',
      fullName: 'acme/docs',
      description: null,
      defaultBranch: 'main',
      requestedBranch: null,
      commitSha: 'abcdef1234567',
      stars: 0,
      forks: 0,
      license: 'MIT',
      homepage: null,
      htmlUrl: 'https://github.com/acme/docs',
      sizeKb: 1,
      pushedAt: null,
      topics: [],
      truncatedTree: false,
    },
    stats: {
      totalFilesInTree: 1,
      sourceFilesAnalyzed: 1,
      totalBytes: 50,
      totalLinesPacked: 3,
      includedCount: 1,
      truncatedCount: 0,
      skippedCount: 0,
      commitCount: 1,
      dependencyEdgeCount: 0,
      languages: [],
      topExtensions: [],
    },
    edges: [],
    commits: [],
    manifest: [],
    treePaths: ['README.md'],
    screenplay: {
      title: 'Fence Test',
      logline: 'Escapes triple backticks.',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'Markdown Example',
          narration: 'Contains embedded code fence.',
          estimatedSeconds: 8,
          visual: {
            type: 'code_focus',
            path: 'README.md',
            startLine: 1,
            endLine: 3,
            language: 'markdown',
            excerpt: '```js\nconsole.log(1);\n```',
            highlights: [],
          },
        },
      ],
    },
    validation: {
      repaired: false,
      initialIssues: [],
      remainingIssues: [],
      droppedSceneIds: [],
      downgradedSceneIds: [],
    },
    audioClips: {},
  };

  const md = buildMarkdownNotes(film);
  assert.ok(md.includes('````markdown\n```js\nconsole.log(1);\n```\n````'));
});

test('deepLink rejects traversal repo names while allowing valid double-dot filenames, and exportHtml caches scene renders', async () => {
  const { buildGitHubFileLineUrl, parseDeepLinkParams } = await import('./deepLink.ts');

  assert.equal(parseDeepLinkParams('?repo=../foo').repoFullName, undefined);
  assert.equal(parseDeepLinkParams('?repo=./bar').repoFullName, undefined);
  assert.equal(parseDeepLinkParams('?repo=foo/..').repoFullName, undefined);
  assert.equal(parseDeepLinkParams('?repo=developit/mitt').repoFullName, 'developit/mitt');

  assert.equal(
    buildGitHubFileLineUrl({
      owner: 'acme',
      repo: 'app',
      commitSha: 'abcdef1234567',
      filePath: '../etc/passwd',
    }),
    null,
  );
  assert.equal(
    buildGitHubFileLineUrl({
      owner: 'acme',
      repo: 'app',
      commitSha: 'abcdef1234567',
      filePath: 'src/./index.ts',
    }),
    null,
  );
  assert.equal(
    buildGitHubFileLineUrl({
      owner: 'acme',
      repo: 'app',
      commitSha: 'abcdef1234567',
      filePath: './src/index.ts',
    }),
    'https://github.com/acme/app/blob/abcdef1234567/src/index.ts',
  );
  assert.equal(
    buildGitHubFileLineUrl({
      owner: 'acme',
      repo: 'app',
      commitSha: 'abcdef1234567',
      filePath: 'src/foo..bar.ts',
      startLine: 2,
      endLine: 5,
    }),
    'https://github.com/acme/app/blob/abcdef1234567/src/foo..bar.ts#L2-L5',
  );

  const sampleFilm: FilmPayload = {
    version: 1,
    cacheKey: 'render-cache-test',
    generatedAt: '2026-01-01T00:00:00Z',
    audioMode: 'webspeech',
    voiceLabel: 'Browser Web Speech',
    meta: {
      owner: 'acme',
      repo: 'app',
      fullName: 'acme/app',
      description: null,
      defaultBranch: 'main',
      requestedBranch: null,
      commitSha: 'abcdef1234567',
      stars: 0,
      forks: 0,
      license: 'MIT',
      homepage: null,
      htmlUrl: 'https://github.com/acme/app',
      sizeKb: 1,
      pushedAt: null,
      topics: [],
      truncatedTree: false,
    },
    stats: {
      totalFilesInTree: 1,
      sourceFilesAnalyzed: 1,
      totalBytes: 20,
      totalLinesPacked: 2,
      includedCount: 1,
      truncatedCount: 0,
      skippedCount: 0,
      commitCount: 1,
      dependencyEdgeCount: 0,
      languages: [],
      topExtensions: [],
    },
    edges: [],
    commits: [],
    manifest: [],
    treePaths: ['src/index.ts'],
    screenplay: {
      title: 'Cache Test',
      logline: 'Tests render key caching.',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'Intro',
          narration: 'Introduction scene for export HTML caching.',
          estimatedSeconds: 8,
          visual: { type: 'text_fallback', summary: 'Intro' },
        },
      ],
    },
    validation: {
      repaired: false,
      initialIssues: [],
      remainingIssues: [],
      droppedSceneIds: [],
      downgradedSceneIds: [],
    },
    audioClips: {},
  };

  const html = buildStandaloneHtml(sampleFilm);
  assert.ok(html.includes('var lastSceneRenderKey = '));
  assert.ok(html.includes('function getSceneRenderKey('));
  assert.ok(html.includes('renderSceneIfChanged(loc.seg, prog);'));
});

test('prepareFilmCachePayload strips inline audioBase64 to keep cache requests compact', async () => {
  const { prepareFilmCachePayload } = await import('./api.ts');
  const film: FilmPayload = {
    version: 1,
    cacheKey: 'strip-audio-test',
    generatedAt: '2026-01-01T00:00:00Z',
    audioMode: 'gemini',
    voiceLabel: 'Charon (studio)',
    meta: {
      owner: 'acme',
      repo: 'app',
      fullName: 'acme/app',
      description: null,
      defaultBranch: 'main',
      requestedBranch: null,
      commitSha: 'abcdef1234567',
      stars: 0,
      forks: 0,
      license: 'MIT',
      homepage: null,
      htmlUrl: 'https://github.com/acme/app',
      sizeKb: 1,
      pushedAt: null,
      topics: [],
      truncatedTree: false,
    },
    stats: {
      totalFilesInTree: 1,
      sourceFilesAnalyzed: 1,
      totalBytes: 20,
      totalLinesPacked: 2,
      includedCount: 1,
      truncatedCount: 0,
      skippedCount: 0,
      commitCount: 1,
      dependencyEdgeCount: 0,
      languages: [],
      topExtensions: [],
    },
    edges: [],
    commits: [],
    manifest: [],
    treePaths: ['src/index.ts'],
    screenplay: {
      title: 'Strip Test',
      logline: 'Strips audioBase64.',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'Intro',
          narration: 'Introduction scene narration text.',
          estimatedSeconds: 8,
          visual: { type: 'text_fallback', summary: 'Intro' },
        },
      ],
    },
    validation: {
      repaired: false,
      initialIssues: [],
      remainingIssues: [],
      droppedSceneIds: [],
      downgradedSceneIds: [],
    },
    audioClips: {
      s1: {
        sceneId: 's1',
        audioBase64: 'A'.repeat(100_000),
        mimeType: 'audio/wav',
        durationSeconds: 12.5,
      },
    },
  };

  const compact = prepareFilmCachePayload(film);
  assert.equal(compact.audioClips.s1.audioBase64, undefined);
  assert.equal(compact.audioClips.s1.mimeType, 'audio/wav');
  assert.equal(compact.audioClips.s1.durationSeconds, 12.5);
  assert.equal(film.audioClips.s1.audioBase64?.length, 100_000);
});

test('regression: sugiyama back-edges stay within viewBox, Markdown collapses multiline commit messages, and exportHtml guards protocol-relative URLs', async () => {
  const { buildMarkdownNotes } = await import('./exportFormats.ts');

  const cyclic = layoutSugiyamaGraph(
    [
      { id: 'a', label: 'Alpha' },
      { id: 'b', label: 'Beta' },
      { id: 'c', label: 'Gamma' },
      { id: 'd', label: 'Delta' },
    ],
    [
      { from: 'a', to: 'b', label: 'calls' },
      { from: 'b', to: 'c', label: 'uses' },
      { from: 'c', to: 'a', label: 'feedback' },
      { from: 'd', to: 'a', label: 'entry' },
      { from: 'c', to: 'd', label: 'return' },
    ],
    { direction: 'LR', canvasWidth: 920, canvasHeight: 280 },
  );
  for (const edge of cyclic.edges) {
    const match = edge.pathD.match(/^M\s+[\d.-]+\s+([\d.-]+)\s+C\s+[\d.-]+\s+([\d.-]+),\s+[\d.-]+\s+([\d.-]+),\s+[\d.-]+\s+([\d.-]+)$/);
    assert.ok(match, `Unexpected pathD format: ${edge.pathD}`);
    for (const yRaw of match.slice(1)) {
      const y = Number(yRaw);
      assert.ok(y >= 0 && y <= cyclic.height, `Edge ${edge.id} Y=${y} outside [0, ${cyclic.height}]`);
    }
  }

  const film: FilmPayload = {
    version: 1,
    cacheKey: 'md-tl-test',
    generatedAt: '2026-01-01T00:00:00Z',
    audioMode: 'webspeech',
    voiceLabel: 'Browser Web Speech',
    meta: {
      owner: 'acme',
      repo: 'app',
      fullName: 'acme/app',
      description: null,
      defaultBranch: 'main',
      requestedBranch: null,
      commitSha: 'abcdef1234567',
      stars: 0,
      forks: 0,
      license: 'MIT',
      homepage: null,
      htmlUrl: 'https://github.com/acme/app',
      sizeKb: 1,
      pushedAt: null,
      topics: [],
      truncatedTree: false,
    },
    stats: {
      totalFilesInTree: 1,
      sourceFilesAnalyzed: 1,
      totalBytes: 20,
      totalLinesPacked: 2,
      includedCount: 1,
      truncatedCount: 0,
      skippedCount: 0,
      commitCount: 1,
      dependencyEdgeCount: 0,
      languages: [],
      topExtensions: [],
    },
    edges: [],
    commits: [],
    manifest: [],
    treePaths: ['src/index.ts'],
    screenplay: {
      title: 'Timeline Test',
      logline: 'Tests multiline commit message sanitization.',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'History',
          narration: 'Commit timeline scene.',
          estimatedSeconds: 8,
          visual: {
            type: 'timeline',
            milestones: [
              {
                sha: 'abcdef1',
                date: '2026-01-01T00:00:00Z',
                message: 'feat: add cache\n\nDetailed body line',
                caption: 'Introduced caching layer.',
              },
            ],
          },
        },
      ],
    },
    validation: {
      repaired: false,
      initialIssues: [],
      remainingIssues: [],
      droppedSceneIds: [],
      downgradedSceneIds: [],
    },
    audioClips: {},
  };

  const md = buildMarkdownNotes(film);
  assert.ok(md.includes('- `abcdef1` (2026-01-01): feat: add cache Detailed body line — Introduced caching layer.'));

  const html = buildStandaloneHtml(film);
  assert.ok(html.includes('if (document.fullscreenElement && document.exitFullscreen)'));
  assert.ok(html.includes('Math.max(6, Math.min(a.y, b.y)'));
});

test('computeLanguageStatsFromTree derives accurate language bytes while skipping build/vendor/minified files', async () => {
  const { computeLanguageStats, computeLanguageStatsFromTree } = await import('./rankPack.ts');
  const raw = computeLanguageStatsFromTree([
    { path: 'index.js', size: 10824 },
    { path: 'index.d.mts', size: 500 },
    { path: 'types.mts', size: 278 },
    { path: 'src/app.d.ts', size: 999 },
    { path: 'dist/bundle.js', size: 50000 },
    { path: 'node_modules/pkg/index.js', size: 80000 },
    { path: 'assets/lib.min.js', size: 40000 },
    { path: 'README.md', size: 3000 },
    { path: 'package.json', size: 1000 },
    { path: 'Dockerfile', size: 400 },
  ]);

  assert.equal(raw.JavaScript, 10824);
  assert.equal(raw.TypeScript, 778);
  assert.equal(raw.Dockerfile, 400);
  assert.equal(raw.Markdown, undefined);

  const stats = computeLanguageStats(raw);
  assert.equal(stats[0].language, 'JavaScript');
  assert.equal(stats[1].language, 'TypeScript');
  assert.equal(stats[2].language, 'Dockerfile');
});

test('fetchGitHubJsonWithEtag reuses cached 200 responses and sends If-None-Match on revalidation (304)', async () => {
  const { clearIngestCaches, fetchGitHubJsonWithEtag } = await import('./ingest.ts');
  clearIngestCaches();

  const calls: Array<{ url: string; ifNoneMatch: string | null }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, ifNoneMatch: headers.get('If-None-Match') });
    if (calls.length === 1) {
      return new Response(JSON.stringify({ name: 'mitt', stars: 10000 }), {
        status: 200,
        headers: { ETag: 'W/"abc123"', 'Content-Type': 'application/json' },
      });
    }
    if (headers.get('If-None-Match') === 'W/"abc123"') {
      return new Response(null, { status: 304 });
    }
    return new Response('unexpected', { status: 500 });
  };

  const url = 'https://api.github.com/repos/developit/mitt';
  const first = await fetchGitHubJsonWithEtag<{ name: string; stars: number }>(url, {
    ttlMs: 10_000,
    fetchImpl: fakeFetch,
  });
  assert.deepEqual(first, { name: 'mitt', stars: 10000 });
  assert.equal(calls.length, 1);

  // Within TTL: zero network calls
  const second = await fetchGitHubJsonWithEtag<{ name: string; stars: number }>(url, {
    ttlMs: 10_000,
    fetchImpl: fakeFetch,
  });
  assert.deepEqual(second, { name: 'mitt', stars: 10000 });
  assert.equal(calls.length, 1);

  // Expired TTL: sends If-None-Match and reuses cached body on 304
  const third = await fetchGitHubJsonWithEtag<{ name: string; stars: number }>(url, {
    ttlMs: 0,
    fetchImpl: fakeFetch,
  });
  assert.deepEqual(third, { name: 'mitt', stars: 10000 });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].ifNoneMatch, 'W/"abc123"');

  clearIngestCaches();
});
