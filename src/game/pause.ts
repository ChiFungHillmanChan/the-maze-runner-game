import type { RunState } from '../core/rules';

/**
 * Why the game is not running this frame:
 * - 'ended': the run is won or lost and the end screen is up.
 * - 'menu': something the player opened on purpose is up (the exit panel, settings).
 * - 'focus': the pointer lock was lost (Esc, alt-tab) or the tab is hidden; a click resumes.
 */
export type PauseReason = 'menu' | 'focus' | 'ended';

export interface PauseState {
  locked: boolean;
  tabHidden: boolean;
  menuOpen: boolean;
  status: RunState['status'];
}

/** Null while the game runs. Logic freezes for every other answer (Review Focus 5). */
export function pauseReason(s: PauseState): PauseReason | null {
  if (s.status !== 'playing') return 'ended';
  if (s.menuOpen) return 'menu';
  if (!s.locked || s.tabHidden) return 'focus';
  return null;
}

/**
 * Whether the AudioContext should be suspended: while paused, except at the exit panel in a visible tab, whose
 * buzz and door rumble are its feedback. A finished run is silenced instead, so the end screen can still sound.
 */
export function soundHeld(reason: PauseReason | null, s: { exitPanelOpen: boolean; tabHidden: boolean }): boolean {
  if (reason === null || reason === 'ended') return false;
  return reason === 'focus' || s.tabHidden || !s.exitPanelOpen;
}

/** Follows the pause from frame to frame: what it is now, and whether it or the sound hold changed with an update. */
export class PauseWatch {
  reason: PauseReason | null = null;
  soundOff = false;

  update(s: PauseState & { exitPanelOpen: boolean }): { reason: boolean; sound: boolean } {
    const reason = pauseReason(s);
    const soundOff = soundHeld(reason, s);
    const changed = { reason: reason !== this.reason, sound: soundOff !== this.soundOff };
    this.reason = reason;
    this.soundOff = soundOff;
    return changed;
  }
}
