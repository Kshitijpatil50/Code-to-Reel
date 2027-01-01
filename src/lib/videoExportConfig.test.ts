import test from 'node:test';
import assert from 'node:assert/strict';
import type { TimelineMap } from './timeline.ts';
import {
  buildVideoFilename,
  computeVideoExportRange,
  ENDING_CARD_DURATION_SECONDS,
  estimateVideoExportBytes,
  evaluateCubicBezier,
  formatExportFileSize,
  parseCubicBezierPath,
  selectSupportedWebmMimeType,
} from './videoExportConfig.ts';

const SAMPLE_TIMELINE: TimelineMap = {
  totalDuration: 30,
  segments: [
    { index: 0, sceneId: 's1', chapterTitle: 'Intro', startTime: 0, endTime: 10, duration: 10 },
    { index: 1, sceneId: 's2', chapterTitle: 'Core', startTime: 10, endTime: 22, duration: 12 },
    { index: 2, sceneId: 's3', chapterTitle: 'Gotchas', startTime: 22, endTime: 30, duration: 8 },
  ],
};

test('selectSupportedWebmMimeType picks highest-quality supported codec', () => {
  assert.equal(
    selectSupportedWebmMimeType((m) => m === 'video/webm;codecs=vp8,opus', true),
    'video/webm;codecs=vp8,opus',
  );
  assert.equal(
    selectSupportedWebmMimeType((m) => m === 'video/webm;codecs=vp9', false),
    'video/webm;codecs=vp9',
  );
  assert.equal(
    selectSupportedWebmMimeType(() => false, true),
    'video/webm',
  );
  assert.equal(selectSupportedWebmMimeType(undefined, true), 'video/webm');
});

test('buildVideoFilename produces clean slugified WebM filenames', () => {
  assert.equal(buildVideoFilename('My Cool Repo!', 'full'), 'my-cool-repo-film.webm');
  assert.equal(buildVideoFilename('mitt', 'chapter', 1), 'mitt-ch02.webm');
  assert.equal(buildVideoFilename('!!!', 'chapter', -3), 'reel-film-ch01.webm');
});

test('computeVideoExportRange handles full film with ending card and clamped chapter scope', () => {
  const full = computeVideoExportRange(SAMPLE_TIMELINE, 'full', 1);
  assert.equal(full.startTime, 0);
  assert.equal(full.contentDuration, 30);
  assert.equal(full.totalDuration, 30 + ENDING_CARD_DURATION_SECONDS);
  assert.equal(full.includeEndingCard, true);
  assert.deepEqual(full.segmentIndices, [0, 1, 2]);

  const chapter = computeVideoExportRange(SAMPLE_TIMELINE, 'chapter', 1);
  assert.equal(chapter.startTime, 10);
  assert.equal(chapter.contentEndTime, 22);
  assert.equal(chapter.totalDuration, 12);
  assert.equal(chapter.includeEndingCard, false);
  assert.deepEqual(chapter.segmentIndices, [1]);

  const clamped = computeVideoExportRange(SAMPLE_TIMELINE, 'chapter', 99);
  assert.deepEqual(clamped.segmentIndices, [2]);
});

test('estimateVideoExportBytes and formatExportFileSize produce sensible values', () => {
  const est720 = estimateVideoExportBytes(10, '720p', false);
  const est1080 = estimateVideoExportBytes(10, '1080p', true);
  assert.ok(est720 > 500_000);
  assert.ok(est1080 > est720);
  assert.equal(formatExportFileSize(512), '512 B');
  assert.equal(formatExportFileSize(4096), '4 KB');
  assert.equal(formatExportFileSize(3.4 * 1024 * 1024), '3.4 MB');
});

test('parseCubicBezierPath and evaluateCubicBezier decode Sugiyama edge paths', () => {
  const coords = parseCubicBezierPath('M 10 20 C 60 20, 100 80, 150 80');
  assert.ok(coords);
  assert.equal(coords.x1, 10);
  assert.equal(coords.y2, 80);

  const start = evaluateCubicBezier(coords, 0);
  const end = evaluateCubicBezier(coords, 1);
  assert.equal(start.x, 10);
  assert.equal(start.y, 20);
  assert.equal(end.x, 150);
  assert.equal(end.y, 80);
  assert.equal(parseCubicBezierPath('invalid path'), null);
});
