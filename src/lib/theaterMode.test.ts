import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isTheaterShortcutEvent,
  shouldShowTheaterChrome,
  THEATER_IDLE_TIMEOUT_MS,
} from './theaterMode';

test('shouldShowTheaterChrome keeps chrome visible outside theater mode or when paused/ended/at start', () => {
  assert.ok(THEATER_IDLE_TIMEOUT_MS >= 1500);

  const baseIdlePlaying = {
    isTheaterMode: true,
    isPlaying: true,
    isEnded: false,
    isAtStart: false,
    isPointerIdle: true,
    isControlsHovered: false,
    hasFocusedControl: false,
    hasOpenOverlay: false,
  };

  assert.equal(shouldShowTheaterChrome(baseIdlePlaying), false);
  assert.equal(shouldShowTheaterChrome({ ...baseIdlePlaying, isTheaterMode: false }), true);
  assert.equal(shouldShowTheaterChrome({ ...baseIdlePlaying, isPlaying: false }), true);
  assert.equal(shouldShowTheaterChrome({ ...baseIdlePlaying, isEnded: true }), true);
  assert.equal(shouldShowTheaterChrome({ ...baseIdlePlaying, isAtStart: true }), true);
});

test('shouldShowTheaterChrome reveals chrome on pointer activity, hover, focus, or open overlays', () => {
  const baseIdlePlaying = {
    isTheaterMode: true,
    isPlaying: true,
    isEnded: false,
    isAtStart: false,
    isPointerIdle: true,
    isControlsHovered: false,
    hasFocusedControl: false,
    hasOpenOverlay: false,
  };

  assert.equal(shouldShowTheaterChrome({ ...baseIdlePlaying, isPointerIdle: false }), true);
  assert.equal(shouldShowTheaterChrome({ ...baseIdlePlaying, isControlsHovered: true }), true);
  assert.equal(shouldShowTheaterChrome({ ...baseIdlePlaying, hasFocusedControl: true }), true);
  assert.equal(shouldShowTheaterChrome({ ...baseIdlePlaying, hasOpenOverlay: true }), true);
});

test('isTheaterShortcutEvent matches unmodified t/T only', () => {
  assert.equal(isTheaterShortcutEvent({ key: 't' }), true);
  assert.equal(isTheaterShortcutEvent({ key: 'T' }), true);
  assert.equal(isTheaterShortcutEvent({ key: 't', metaKey: true }), false);
  assert.equal(isTheaterShortcutEvent({ key: 't', ctrlKey: true }), false);
  assert.equal(isTheaterShortcutEvent({ key: 't', altKey: true }), false);
  assert.equal(isTheaterShortcutEvent({ key: 'f' }), false);
});
