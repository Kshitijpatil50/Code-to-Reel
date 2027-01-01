import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCaptionCues } from './captions.ts';
import {
  computeAudioSyncedSegmentTime,
  computeExportElapsedSeconds,
  computeWebSpeechSyncedTime,
  estimateSpokenWeight,
  shouldHoldClockForAudio,
  sliceNarrationFromOffset,
} from './voiceSync.ts';

test('estimateSpokenWeight accounts for clause pauses and ignores extra spaces', () => {
  const compact = estimateSpokenWeight('Hello world, this is a test.');
  const spaced = estimateSpokenWeight('Hello   world,   this   is   a   test.');
  const unpunctuated = estimateSpokenWeight('Hello world this is a test');
  assert.equal(compact, spaced);
  assert.ok(compact > unpunctuated);
});

test('buildCaptionCues stays monotonic and covers exact duration with spoken weights', () => {
  const cues = buildCaptionCues('First sentence, with a pause. Second sentence!', 10);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].startSeconds, 0);
  assert.equal(cues[0].endSeconds, cues[1].startSeconds);
  assert.equal(cues[1].endSeconds, 10);
  assert.ok(cues[0].endSeconds > 5);
});

test('sliceNarrationFromOffset resumes Web Speech from the active sentence', () => {
  const full = 'One short line. Two medium line here. Three final line.';
  const cues = buildCaptionCues(full, 12);
  assert.deepEqual(sliceNarrationFromOffset(cues, 0.1, full), { text: full, startSeconds: 0 });

  const mid = sliceNarrationFromOffset(cues, cues[1].startSeconds + 0.5, full);
  assert.equal(mid.startSeconds, cues[1].startSeconds);
  assert.equal(mid.text, 'Two medium line here. Three final line.');
});

test('computeWebSpeechSyncedTime maps charIndex cleanly onto remaining segment duration', () => {
  assert.equal(computeWebSpeechSyncedTime(10, 8, 2, 0, 100), 12);
  assert.equal(computeWebSpeechSyncedTime(10, 8, 2, 50, 100), 15);
  assert.equal(computeWebSpeechSyncedTime(10, 8, 2, 120, 100), 18);
});

test('shouldHoldClockForAudio holds briefly on seek/buffering and releases on end or timeout', () => {
  assert.equal(
    shouldHoldClockForAudio({
      isPendingSeek: true,
      isLoadedScene: true,
      audioPaused: true,
      audioEnded: false,
      audioReadyState: 0,
      bufferWaitMs: 200,
    }),
    true,
  );
  assert.equal(
    shouldHoldClockForAudio({
      isPendingSeek: true,
      isLoadedScene: true,
      audioPaused: true,
      audioEnded: false,
      audioReadyState: 0,
      bufferWaitMs: 1600,
    }),
    false,
  );
  assert.equal(
    shouldHoldClockForAudio({
      isPendingSeek: false,
      isLoadedScene: true,
      audioPaused: false,
      audioEnded: true,
      audioReadyState: 1,
      bufferWaitMs: 100,
    }),
    false,
  );
});

test('computeAudioSyncedSegmentTime prevents premature transition before onEnded', () => {
  assert.equal(computeAudioSyncedSegmentTime(10, 5, 2.5), 12.5);
  assert.equal(computeAudioSyncedSegmentTime(10, 5, 5.05), 14.98);
  assert.equal(computeAudioSyncedSegmentTime(10, 5, -1), 10);
});

test('computeExportElapsedSeconds locks to running audio clock and falls back safely', () => {
  assert.equal(
    computeExportElapsedSeconds({
      audioRunning: true,
      audioCurrentTime: 12.5,
      audioStartTime: 10.0,
      perfNowMs: 5000,
      startPerfMs: 1000,
      totalDuration: 30,
    }),
    2.5,
  );
  assert.equal(
    computeExportElapsedSeconds({
      audioRunning: false,
      audioCurrentTime: 0,
      audioStartTime: 0,
      perfNowMs: 5000,
      startPerfMs: 1000,
      totalDuration: 30,
    }),
    4,
  );
  // Clamps pre-roll negative audio offset cleanly to 0
  assert.equal(
    computeExportElapsedSeconds({
      audioRunning: true,
      audioCurrentTime: 9.96,
      audioStartTime: 10.0,
      perfNowMs: 5000,
      startPerfMs: 5000,
      totalDuration: 30,
    }),
    0,
  );
});
