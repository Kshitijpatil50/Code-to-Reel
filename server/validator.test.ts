import test from 'node:test';
import assert from 'node:assert/strict';
import { ensurePlayableWav, getWavDurationSeconds, pcm16ToWav, withRetry } from './audio.ts';
import { finalizeScreenplay, validateScreenplay } from './validator.ts';

test('pcm16ToWav produces valid RIFF WAV headers with accurate duration', () => {
  // 2 seconds of 24kHz 16-bit mono silence
  const pcm = Buffer.alloc(24000 * 2 * 2);
  const wav = pcm16ToWav(pcm, 24000, 1);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(Math.round(getWavDurationSeconds(wav)), 2);

  const wrapped = ensurePlayableWav(pcm.toString('base64'), 'audio/l16;rate=24000');
  assert.equal(wrapped.mimeType, 'audio/wav');
  assert.equal(Math.round(wrapped.durationSeconds), 2);
});

test('validateScreenplay catches bad paths, bad symbols, out-of-range lines, bad edges, and fake SHAs', () => {
  const ctx = {
    treePaths: ['src/index.ts', 'src/helper.ts'],
    packedFiles: [
      {
        path: 'src/index.ts',
        totalLines: 4,
        packedLines: 4,
        truncated: false,
        lines: [
          "import { greet } from './helper';",
          'export function main(name: string) {',
          '  return greet(name);',
          '}',
        ],
      },
      {
        path: 'src/helper.ts',
        totalLines: 3,
        packedLines: 3,
        truncated: false,
        lines: ['export function greet(n: string) {', '  return `hi ${n}`;', '}'],
      },
    ],
    commits: [
      {
        sha: 'abcdef1234567890',
        shortSha: 'abcdef1',
        message: 'Initial commit',
        author: 'Dev',
        date: '2026-01-01T00:00:00Z',
      },
    ],
    edges: [{ from: 'src/index.ts', to: 'src/helper.ts', rawImport: './helper' }],
  };

  const badRaw = {
    title: 'Sample',
    logline: 'One line.',
    scenes: [
      {
        id: 's1',
        chapterTitle: 'Bad Arch',
        narration: 'Overview of the architecture across the modules.',
        estimatedSeconds: 10,
        visual: {
          type: 'architecture',
          nodes: [
            { id: 'a', label: 'A', kind: 'entry', sourcePaths: ['src/missing.ts'] },
            { id: 'b', label: 'B', kind: 'util', sourcePaths: ['src/helper.ts'] },
          ],
          edges: [{ from: 'a', to: 'ghost', label: 'calls' }],
        },
      },
      {
        id: 's2',
        chapterTitle: 'Bad Flow',
        narration: 'Calls a nonexistent function symbol.',
        estimatedSeconds: 10,
        visual: {
          type: 'request_flow',
          flowTitle: 'Flow',
          steps: [
            { path: 'src/index.ts', symbol: 'doesNotExist', description: 'step 1' },
            { path: 'src/helper.ts', symbol: 'greet', description: 'step 2' },
          ],
        },
      },
      {
        id: 's3',
        chapterTitle: 'Bad Code',
        narration: 'Looks beyond packed file length.',
        estimatedSeconds: 10,
        visual: {
          type: 'code_focus',
          path: 'src/index.ts',
          startLine: 1,
          endLine: 10,
          highlights: [{ startLine: 1, endLine: 2, caption: 'cap' }],
        },
      },
      {
        id: 's4',
        chapterTitle: 'Bad Timeline',
        narration: 'Points at a fake commit SHA.',
        estimatedSeconds: 10,
        visual: {
          type: 'timeline',
          milestones: [
            { sha: 'deadbee', caption: 'nope' },
            { sha: 'abcdef1', caption: 'ok' },
          ],
        },
      },
      {
        id: 's5',
        chapterTitle: 'Valid Code',
        narration: 'This scene inspects the main entry function.',
        estimatedSeconds: 10,
        visual: {
          type: 'code_focus',
          path: 'src/index.ts',
          startLine: 2,
          endLine: 4,
          highlights: [{ startLine: 2, endLine: 3, caption: 'Calls greet' }],
        },
      },
      {
        id: 's6',
        chapterTitle: 'Gotchas',
        narration: 'Three things to keep in mind before editing.',
        estimatedSeconds: 12,
        visual: {
          type: 'gotchas',
          items: [
            { title: 'One', detail: 'Detail one.' },
            { title: 'Two', detail: 'Detail two.' },
            { title: 'Three', detail: 'Detail three.' },
          ],
          improvement: { title: 'Better errors', detail: 'Validate name input.' },
        },
      },
    ],
  };

  const checked = validateScreenplay(badRaw, ctx);
  assert.ok(checked.screenplay);
  assert.ok(checked.issues.some((i) => i.sceneId === 's1' && i.message.includes('src/missing.ts')));
  assert.ok(checked.issues.some((i) => i.sceneId === 's1' && i.message.includes('ghost')));
  assert.ok(checked.issues.some((i) => i.sceneId === 's2' && i.message.includes('doesNotExist')));
  assert.ok(checked.issues.some((i) => i.sceneId === 's3' && i.message.includes('exceeds packed lines')));
  assert.ok(checked.issues.some((i) => i.sceneId === 's4' && i.message.includes('deadbee')));

  const finalized = finalizeScreenplay(checked.screenplay, checked.issues, ctx);
  // Verbatim code excerpt sliced directly from packed file
  const codeScene = finalized.screenplay.scenes.find((s) => s.id === 's5');
  assert.ok(codeScene && codeScene.visual.type === 'code_focus');
  assert.equal(
    codeScene.visual.excerpt,
    'export function main(name: string) {\n  return greet(name);\n}',
  );
  // Failing scenes without unverified path claims are downgraded cleanly to text_fallback
  assert.ok(finalized.downgradedSceneIds.includes('s1'));
});

test('validateScreenplay accepts declaration-prefixed request_flow symbols and schema rejects bad cache payloads', async () => {
  const { FilmCacheRequestSchema } = await import('../shared/schemas.ts');

  const ctx = {
    treePaths: ['src/index.ts', 'src/helper.ts'],
    packedFiles: [
      {
        path: 'src/index.ts',
        totalLines: 2,
        packedLines: 2,
        truncated: false,
        lines: ['export async function handleReq() {', '  return 1; }'],
      },
      {
        path: 'src/helper.ts',
        totalLines: 2,
        packedLines: 2,
        truncated: false,
        lines: ['def parse_body(data):', '    return data'],
      },
    ],
    commits: [],
    edges: [],
  };

  const checked = validateScreenplay(
    {
      title: 'Prefix Test',
      logline: 'One line.',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'Flow',
          narration: 'Follows declaration prefixed symbols through the code.',
          estimatedSeconds: 10,
          visual: {
            type: 'request_flow',
            flowTitle: 'Request',
            steps: [
              { path: 'src/index.ts', symbol: 'export async function handleReq', description: 'entry' },
              { path: 'src/helper.ts', symbol: 'def parse_body', description: 'parse' },
            ],
          },
        },
        {
          id: 's2',
          chapterTitle: 'Summary',
          narration: 'A concise wrap up.',
          estimatedSeconds: 8,
          visual: { type: 'text_fallback', summary: 'Wrap up.' },
        },
        {
          id: 's3',
          chapterTitle: 'Notes',
          narration: 'Additional notes.',
          estimatedSeconds: 8,
          visual: { type: 'text_fallback', summary: 'Notes.' },
        },
        {
          id: 's4',
          chapterTitle: 'Gotchas',
          narration: 'Three things to know.',
          estimatedSeconds: 10,
          visual: {
            type: 'gotchas',
            items: [
              { title: 'One', detail: 'One.' },
              { title: 'Two', detail: 'Two.' },
              { title: 'Three', detail: 'Three.' },
            ],
            improvement: { title: 'Test', detail: 'More tests.' },
          },
        },
      ],
    },
    ctx,
  );
  assert.ok(checked.screenplay);
  assert.equal(checked.issues.length, 0);

  const badCache = FilmCacheRequestSchema.safeParse({
    meta: { owner: 'x', repo: 'y', commitSha: 'abc1234' },
    screenplay: { scenes: 'not-an-array' },
  });
  assert.equal(badCache.success, false);
});

test('withRetry fails fast on auth and 4xx client errors while retrying transient failures', async () => {
  let authAttempts = 0;
  await assert.rejects(
    () =>
      withRetry(
        async () => {
          authAttempts += 1;
          const err = new Error('API_KEY_INVALID') as Error & { status?: number };
          err.status = 403;
          throw err;
        },
        3,
        1,
      ),
    /API_KEY_INVALID/,
  );
  assert.equal(authAttempts, 1);

  let badReqAttempts = 0;
  await assert.rejects(
    () =>
      withRetry(
        async () => {
          badReqAttempts += 1;
          const err = new Error('bad request') as Error & { status?: number };
          err.status = 400;
          throw err;
        },
        3,
        1,
      ),
    /bad request/,
  );
  assert.equal(badReqAttempts, 1);

  let transientAttempts = 0;
  const ok = await withRetry(
    async () => {
      transientAttempts += 1;
      if (transientAttempts < 2) throw new Error('temporary network reset');
      return 'recovered';
    },
    2,
    1,
  );
  assert.equal(ok, 'recovered');
  assert.equal(transientAttempts, 2);
});

test('validator deduplicates scene IDs and moves gotchas to end without downgrading valid last scene', () => {
  const ctx = {
    treePaths: ['src/index.ts'],
    packedFiles: [
      {
        path: 'src/index.ts',
        totalLines: 3,
        packedLines: 3,
        truncated: false,
        lines: ['export function run() {', '  return 42;', '}'],
      },
    ],
    commits: [],
    edges: [],
  };

  const checked = validateScreenplay(
    {
      title: 'Order and Dedup',
      logline: 'Tests dedup and gotchas ordering.',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'First',
          narration: 'Introduction to the repository.',
          estimatedSeconds: 8,
          visual: { type: 'text_fallback', summary: 'Intro.' },
        },
        {
          id: 's1',
          chapterTitle: 'Gotchas Early',
          narration: 'Caveats appearing before the final scene.',
          estimatedSeconds: 10,
          visual: {
            type: 'gotchas',
            items: [
              { title: 'Edge one', detail: 'Detail one.' },
              { title: 'Edge two', detail: 'Detail two.' },
              { title: 'Edge three', detail: 'Detail three.' },
            ],
            improvement: { title: 'Fix', detail: 'Do better.' },
          },
        },
        {
          id: 's1',
          chapterTitle: 'Valid Middle',
          narration: 'Additional supporting notes.',
          estimatedSeconds: 8,
          visual: { type: 'text_fallback', summary: 'Notes.' },
        },
        {
          id: 's4',
          chapterTitle: 'Valid Code Focus Last',
          narration: 'Walk through the run function.',
          estimatedSeconds: 10,
          visual: {
            type: 'code_focus',
            path: 'src/index.ts',
            startLine: 1,
            endLine: 3,
            highlights: [{ startLine: 2, endLine: 2, caption: 'Returns 42' }],
          },
        },
      ],
    },
    ctx,
  );

  assert.ok(checked.screenplay);
  assert.deepEqual(
    checked.screenplay.scenes.map((s) => s.id),
    ['s1', 's1-2', 's1-3', 's4'],
  );
  // Structural ordering issue uses root, not s4
  assert.ok(checked.issues.some((i) => i.sceneId === 'root' && i.field === 'visual.type'));
  assert.equal(checked.issues.some((i) => i.sceneId === 's4'), false);

  const finalized = finalizeScreenplay(checked.screenplay, checked.issues, ctx);
  assert.equal(finalized.downgradedSceneIds.length, 0);
  assert.equal(finalized.droppedSceneIds.length, 0);

  const last = finalized.screenplay.scenes[finalized.screenplay.scenes.length - 1];
  assert.equal(last.visual.type, 'gotchas');

  const codeScene = finalized.screenplay.scenes.find((s) => s.id === 's4');
  assert.ok(codeScene && codeScene.visual.type === 'code_focus');
  assert.equal(codeScene.visual.excerpt, 'export function run() {\n  return 42;\n}');
});

test('rateLimiter.consumeSpeech enforces per-IP hourly limit', async () => {
  const { rateLimiter } = await import('./rateLimit.ts');
  const { SERVER_CONFIG } = await import('./config.ts');
  const testIp = '198.51.100.42';

  for (let i = 0; i < SERVER_CONFIG.limits.perIpSpeechPerHour; i += 1) {
    assert.equal(rateLimiter.consumeSpeech(testIp).allowed, true);
  }
  const blocked = rateLimiter.consumeSpeech(testIp);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.scope, 'ip');
  assert.ok(typeof blocked.retryAfterSeconds === 'number' && blocked.retryAfterSeconds > 0);
});

test('regression: FilmCacheRequestSchema preserves dependency edges & timeline metadata and blocks protocol-relative audioUrl', async () => {
  const { FilmCacheRequestSchema, SceneAudioClipSchema } = await import('../shared/schemas.ts');

  assert.equal(
    SceneAudioClipSchema.safeParse({
      sceneId: 's1',
      audioUrl: '//evil.example/clip.wav',
      mimeType: 'audio/wav',
      durationSeconds: 5,
    }).success,
    false,
  );
  assert.equal(
    SceneAudioClipSchema.safeParse({
      sceneId: 's1',
      audioUrl: '/audio/clip-1.wav',
      mimeType: 'audio/wav',
      durationSeconds: 5,
    }).success,
    true,
  );

  const parsed = FilmCacheRequestSchema.safeParse({
    version: 1,
    generatedAt: '2026-01-01T00:00:00Z',
    audioMode: 'webspeech',
    voiceLabel: 'Browser Web Speech',
    meta: {
      owner: 'acme',
      repo: 'demo',
      fullName: 'acme/demo',
      description: null,
      defaultBranch: 'main',
      requestedBranch: null,
      commitSha: 'abcdef1234567',
      stars: 1,
      forks: 0,
      license: 'MIT',
      homepage: null,
      htmlUrl: 'https://github.com/acme/demo',
      sizeKb: 1,
      pushedAt: null,
      topics: [],
      truncatedTree: false,
    },
    stats: {
      totalFilesInTree: 2,
      sourceFilesAnalyzed: 2,
      totalBytes: 100,
      totalLinesPacked: 10,
      includedCount: 2,
      truncatedCount: 0,
      skippedCount: 0,
      commitCount: 1,
      dependencyEdgeCount: 1,
      languages: [{ language: 'TypeScript', bytes: 100, percentage: 100 }],
      topExtensions: [{ ext: '.ts', count: 2 }],
    },
    edges: [{ from: 'src/a.ts', to: 'src/b.ts', rawImport: './b' }],
    commits: [
      {
        sha: 'abcdef1234567890',
        shortSha: 'abcdef1',
        message: 'Initial commit',
        author: 'Alice',
        date: '2026-01-01T00:00:00Z',
      },
    ],
    manifest: [],
    treePaths: ['src/a.ts', 'src/b.ts'],
    screenplay: {
      title: 'Demo',
      logline: 'Demo repo.',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'Dependencies',
          narration: 'Real dependency graph between modules.',
          estimatedSeconds: 10,
          visual: {
            type: 'dependency_map',
            modulePaths: ['src/a.ts', 'src/b.ts'],
            edges: [{ from: 'src/a.ts', to: 'src/b.ts', rawImport: './b' }],
          },
        },
        {
          id: 's2',
          chapterTitle: 'Timeline',
          narration: 'Commit history milestones for the project.',
          estimatedSeconds: 10,
          visual: {
            type: 'timeline',
            milestones: [
              {
                sha: 'abcdef1',
                caption: 'Initial release.',
                date: '2026-01-01T00:00:00Z',
                message: 'Initial commit',
                author: 'Alice',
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
  });

  assert.equal(parsed.success, true);
  if (parsed.success) {
    const dep = parsed.data.screenplay.scenes[0].visual;
    assert.equal(dep.type, 'dependency_map');
    if (dep.type === 'dependency_map') {
      assert.equal(dep.edges?.length, 1);
      assert.equal(dep.edges?.[0].to, 'src/b.ts');
    }
    const tl = parsed.data.screenplay.scenes[1].visual;
    assert.equal(tl.type, 'timeline');
    if (tl.type === 'timeline') {
      assert.equal(tl.milestones[0].date, '2026-01-01T00:00:00Z');
      assert.equal(tl.milestones[0].message, 'Initial commit');
      assert.equal(tl.milestones[0].author, 'Alice');
    }
  }
});

test('regression: validator accepts parameter-bearing request_flow symbols and normalizes dependency edges', () => {
  const ctx = {
    treePaths: ['src/a.ts', 'src/b.ts'],
    packedFiles: [
      {
        path: 'src/a.ts',
        totalLines: 3,
        packedLines: 3,
        truncated: false,
        lines: ["import { helper } from './b';", 'export function handleReq(req: string, res: string) {', '  return helper(req); }'],
      },
      {
        path: 'src/b.ts',
        totalLines: 2,
        packedLines: 2,
        truncated: false,
        lines: ['export function helper(x: string) {', '  return x; }'],
      },
    ],
    commits: [],
    edges: [{ from: './src/a.ts', to: './src/b.ts', rawImport: './b' }],
  };

  const checked = validateScreenplay(
    {
      title: 'Symbol Params',
      logline: 'Tests symbols with parameters and normalized edge paths.',
      scenes: [
        {
          id: 's1',
          chapterTitle: 'Flow',
          narration: 'Tracks handleReq calling helper.',
          estimatedSeconds: 10,
          visual: {
            type: 'request_flow',
            flowTitle: 'Request',
            steps: [
              { path: 'src/a.ts', symbol: 'handleReq(req, res)', description: 'Entry handler' },
              { path: 'src/b.ts', symbol: 'helper(x)', description: 'Helper call' },
            ],
          },
        },
        {
          id: 's2',
          chapterTitle: 'Graph',
          narration: 'Shows normalized import edge paths.',
          estimatedSeconds: 10,
          visual: {
            type: 'dependency_map',
            modulePaths: ['src/a.ts', 'src/b.ts'],
          },
        },
        {
          id: 's3',
          chapterTitle: 'Notes',
          narration: 'Short supporting chapter text.',
          estimatedSeconds: 8,
          visual: { type: 'text_fallback', summary: 'Notes.' },
        },
        {
          id: 's4',
          chapterTitle: 'Gotchas',
          narration: 'Three final caveats to remember.',
          estimatedSeconds: 10,
          visual: {
            type: 'gotchas',
            items: [
              { title: 'One', detail: 'One.' },
              { title: 'Two', detail: 'Two.' },
              { title: 'Three', detail: 'Three.' },
            ],
            improvement: { title: 'Clean', detail: 'Keep clean.' },
          },
        },
      ],
    },
    ctx,
  );

  assert.ok(checked.screenplay);
  assert.equal(checked.issues.length, 0);

  const finalized = finalizeScreenplay(checked.screenplay, checked.issues, ctx);
  const dep = finalized.screenplay.scenes.find((s) => s.id === 's2');
  assert.ok(dep && dep.visual.type === 'dependency_map');
  assert.deepEqual(dep.visual.edges, [{ from: 'src/a.ts', to: 'src/b.ts', rawImport: './b' }]);
});

test('compactPackedContextForPrompt preserves exact line numbers and code indentation while reducing size', async () => {
  const { buildScreenplayPrompt, compactPackedContextForPrompt } = await import('./prompts.ts');

  const rawContext = [
    '=== FILE: src/core.ts (4 lines) ===',
    '  1 | export function run() {   ',
    '  2 |   const x = 1;  ',
    '  3 | ',
    '  4 |   return x;',
  ].join('\n');

  const compacted = compactPackedContextForPrompt(rawContext);
  assert.equal(
    compacted,
    [
      '=== FILE: src/core.ts (4 lines) ===',
      '1|export function run() {',
      '2|  const x = 1;',
      '3|',
      '4|  return x;',
    ].join('\n'),
  );
  assert.ok(compacted.length < rawContext.length);

  const prompt = buildScreenplayPrompt({
    meta: {
      owner: 'acme',
      repo: 'demo',
      fullName: 'acme/demo',
      description: 'Demo',
      defaultBranch: 'main',
      requestedBranch: null,
      commitSha: 'abcdef1234567890',
      stars: 1,
      forks: 0,
      license: 'MIT',
      homepage: null,
      htmlUrl: 'https://github.com/acme/demo',
      sizeKb: 10,
      pushedAt: null,
      topics: [],
      truncatedTree: false,
    },
    treePaths: ['src/core.ts'],
    commits: [
      {
        sha: 'abcdef1234567890',
        shortSha: 'abcdef1',
        message: 'init',
        author: 'Dev',
        date: '2026-01-01T00:00:00Z',
      },
    ],
    edges: [],
    stats: {
      totalFilesInTree: 1,
      sourceFilesAnalyzed: 1,
      totalBytes: 50,
      totalLinesPacked: 4,
      includedCount: 1,
      truncatedCount: 0,
      skippedCount: 0,
      commitCount: 1,
      dependencyEdgeCount: 0,
      languages: [{ language: 'TypeScript', bytes: 50, percentage: 100 }],
      topExtensions: [{ ext: '.ts', count: 1 }],
    },
    packedFileRanges: [{ path: 'src/core.ts', packedLines: 4, totalLines: 4 }],
    packedContext: rawContext,
  });

  // Compact JSON stats (no pretty-printed newlines/indentation) and compact line format
  assert.ok(prompt.includes('{"totalFilesInTree":1,'));
  assert.ok(prompt.includes('src/core.ts:1-4/4'));
  assert.ok(prompt.includes('2|  const x = 1;'));
});

test('buildRepairPrompt sends only reference sections relevant to failing issues', async () => {
  const { buildRepairPrompt } = await import('./prompts.ts');

  const input = {
    treePaths: ['src/a.ts', 'src/b.ts', 'src/c.ts'],
    commits: [
      { sha: 'abcdef123456', shortSha: 'abcdef1', message: 'init', author: 'Dev', date: '2026-01-01T00:00:00Z' },
    ],
    edges: [{ from: 'src/a.ts', to: 'src/b.ts', rawImport: './b' }],
    packedFileRanges: [{ path: 'src/a.ts', packedLines: 20, totalLines: 40 }],
  };

  const shaOnly = buildRepairPrompt(
    '{}',
    [{ sceneId: 's4', field: 'milestones[0].sha', message: 'Commit SHA "deadbee" does not match any real commit.' }],
    input,
  );
  assert.ok(shaOnly.includes('VALID COMMIT SHORT SHAS:'));
  assert.equal(shaOnly.includes('VALID TREE PATHS'), false);
  assert.equal(shaOnly.includes('PACKED FILE LINE RANGES:'), false);
  assert.equal(shaOnly.includes('PATHS WITH REAL IMPORT EDGES:'), false);

  const structural = buildRepairPrompt(
    '{}',
    [{ sceneId: 'root', field: 'scenes', message: 'Too few scenes' }],
    input,
  );
  assert.ok(structural.includes('VALID COMMIT SHORT SHAS:'));
  assert.ok(structural.includes('VALID TREE PATHS'));
  assert.ok(structural.includes('PACKED FILE LINE RANGES:'));
  assert.ok(structural.includes('PATHS WITH REAL IMPORT EDGES:'));
});

test('selectRelevantContextForAsk keeps full context for small repos and prioritizes relevant files for large ones', async () => {
  const { selectRelevantContextForAsk } = await import('./prompts.ts');

  const small = '=== FILE: src/index.ts (2 lines) ===\n  1 | export const a = 1;\n  2 | export const b = 2;';
  const smallOut = selectRelevantContextForAsk(small, 'how does it work?', 10_000);
  assert.ok(smallOut.includes('1|export const a = 1;'));
  assert.ok(smallOut.includes('2|export const b = 2;'));

  const filler = Array.from({ length: 120 }, (_, i) => `  ${i + 1} | const noise${i} = ${i};`).join('\n');
  const large = [
    '=== FILE: README.md (2 lines) ===\n  1 | # Demo\n  2 | Overview text.',
    `=== FILE: src/noise1.ts (120 lines) ===\n${filler}`,
    `=== FILE: src/noise2.ts (120 lines) ===\n${filler}`,
    '=== FILE: src/rateLimiter.ts (3 lines) ===\n  1 | export function consumeQuota() {\n  2 |   return true;\n  3 | }',
  ].join('\n\n');

  const selected = selectRelevantContextForAsk(large, 'How does consumeQuota in rateLimiter.ts work?', 1200);
  assert.ok(selected.includes('README.md'));
  assert.ok(selected.includes('rateLimiter.ts'));
  assert.ok(selected.includes('consumeQuota'));
  assert.ok(selected.length < large.length);
});

test('server cache normalizes audio clip whitespace and caches screenplays and ask answers scoped by context', async () => {
  const {
    buildAskCacheKey,
    buildAudioClipHash,
    getCachedAskResponse,
    getCachedScreenplay,
    saveCachedAskResponse,
    saveCachedScreenplay,
  } = await import('./cache.ts');

  assert.equal(
    buildAudioClipHash('Hello   world.\nSecond line.', 'Charon'),
    buildAudioClipHash('Hello world. Second line.', 'Charon'),
  );

  const askKeyA = buildAskCacheKey('Acme/Repo', 'ABCDEF1', 'How  does   emit work?', 'ctx-1');
  const askKeyB = buildAskCacheKey('acme/repo', 'abcdef1', 'how does emit work?', 'ctx-1');
  const askKeyDifferentCtx = buildAskCacheKey('acme/repo', 'abcdef1', 'how does emit work?', 'ctx-2');
  assert.equal(askKeyA, askKeyB);
  assert.notEqual(askKeyA, askKeyDifferentCtx);

  saveCachedAskResponse(askKeyA, {
    answer: 'It iterates over handlers.',
    citedPaths: ['src/index.ts'],
    answeredByCode: true,
  });
  assert.equal(getCachedAskResponse(askKeyB)?.answer, 'It iterates over handlers.');
  assert.equal(getCachedAskResponse(askKeyDifferentCtx), null);

  saveCachedScreenplay(
    'test__screenplay__cache',
    { title: 'T', logline: 'L', scenes: [] },
    { repaired: false, initialIssues: [], remainingIssues: [], droppedSceneIds: [], downgradedSceneIds: [] },
  );
  assert.equal(getCachedScreenplay('test__screenplay__cache')?.screenplay.title, 'T');
});

test('trimPackedContextToBudget keeps complete file blocks and brief budget uses fewer tokens than deep', async () => {
  const { getScreenplayPromptBudget, trimPackedContextToBudget } = await import('./prompts.ts');

  const briefBudget = getScreenplayPromptBudget('brief');
  const standardBudget = getScreenplayPromptBudget('standard');
  const deepBudget = getScreenplayPromptBudget('deep');

  assert.ok(briefBudget.maxContextChars < standardBudget.maxContextChars);
  assert.ok(standardBudget.maxContextChars < deepBudget.maxContextChars);
  assert.ok(briefBudget.maxTokens < deepBudget.maxTokens);
  assert.equal(briefBudget.thinkingLevel, 'minimal');
  assert.equal(deepBudget.thinkingLevel, 'low');

  const blockA = '=== FILE: README.md (2 lines) ===\n  1 | # Hello\n  2 | Core overview.';
  const blockB = '=== FILE: src/index.ts (2 lines) ===\n  1 | export const a = 1;\n  2 | export const b = 2;';
  const blockC = `=== FILE: src/extra.ts (40 lines) ===\n${Array.from({ length: 40 }, (_, i) => `  ${i + 1} | const v${i} = ${i};`).join('\n')}`;
  const packed = [blockA, blockB, blockC].join('\n\n');

  const trimmed = trimPackedContextToBudget(packed, 220);
  assert.ok(trimmed.includedPaths?.has('README.md'));
  assert.ok(trimmed.includedPaths?.has('src/index.ts'));
  assert.equal(trimmed.includedPaths?.has('src/extra.ts'), false);
  assert.ok(trimmed.context.includes('2|export const b = 2;'));
  assert.equal(trimmed.context.includes('src/extra.ts'), false);
});

test('withRetry stops retrying after one retry on timeout errors', async () => {
  let attempts = 0;
  await assert.rejects(
    () =>
      withRetry(
        async () => {
          attempts += 1;
          throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        },
        3,
        10,
      ),
  );
  assert.equal(attempts, 2);
});
