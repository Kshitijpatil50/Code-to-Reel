export const THEATER_IDLE_TIMEOUT_MS = 2800;

export interface TheaterChromeState {
  isTheaterMode: boolean;
  isPlaying: boolean;
  isEnded: boolean;
  isAtStart: boolean;
  isPointerIdle: boolean;
  isControlsHovered: boolean;
  hasFocusedControl: boolean;
  hasOpenOverlay: boolean;
}

/**
 * Determines whether the floating top/bottom theater chrome should remain visible.
 * Always shows controls when outside theater mode, paused, at start/end slates,
 * hovering/focusing controls, or while an overlay/menu is open.
 */
export function shouldShowTheaterChrome(state: TheaterChromeState): boolean {
  if (!state.isTheaterMode) return true;
  if (!state.isPlaying) return true;
  if (state.isAtStart || state.isEnded) return true;
  if (state.hasOpenOverlay) return true;
  if (state.isControlsHovered || state.hasFocusedControl) return true;
  return !state.isPointerIdle;
}

export interface ShortcutKeyLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

/**
 * Returns true when a keydown event is an unmodified `t` / `T` shortcut for theater mode.
 * Leaves browser shortcuts such as Cmd+T / Ctrl+T untouched.
 */
export function isTheaterShortcutEvent(event: ShortcutKeyLike): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  return event.key === 't' || event.key === 'T';
}
