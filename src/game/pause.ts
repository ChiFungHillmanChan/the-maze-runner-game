import type { RunState } from '../core/rules';

/**
 * Why the game is not running this frame:
 * - 'ended': the run is won or lost and the end screen is up.
 * - 'scene': a cutscene plays (game/cutscene, spec C4): time stands still, the sound plays on (unless the tab is
 *   hidden) and the view is drawn every frame. It outranks every pause but 'ended': a lost pointer lock never pauses a
 *   scene, so Esc held to skip opens no menu, and if Esc freed the mouse the run waits for a click once it is over.
 * - 'talk': a conversation is open (ruling C1): time stands still, but the sound plays on (unless the tab is hidden),
 *   the view is drawn every frame and the partner talks. Opening it frees the pointer lock, so it outranks 'focus'.
 * - 'menu': something the player opened on purpose is up (the exit panel, settings, the map pen).
 * - 'focus': the pointer lock was lost (Esc, alt-tab) or the tab is hidden; a click resumes. In touch mode there is no
 *   pointer lock: being engaged stands in for it (see runLocked), so the Pause button or a hidden tab gives 'focus' and
 *   a tap on Resume ends it.
 * - 'locking': the run asked for the pointer lock and has no answer yet (a run's first frames). It waits, with no
 *   pause menu and the sound left on, so the start never flashes "Click to resume".
 */
export type PauseReason = 'scene' | 'talk' | 'menu' | 'focus' | 'locking' | 'ended';

export interface PauseState {
  locked: boolean;
  tabHidden: boolean;
  menuOpen: boolean;
  /** A run system holds time still (RunSystem.holding): a conversation is open. */
  talking: boolean;
  /** A run system is filming a cutscene (RunSystem.filming). */
  filming: boolean;
  status: RunState['status'];
}

/**
 * PauseState.locked: whether the run has the player's input. On a desktop that is the pointer lock; in touch mode it is
 * engagement (Start and Resume engage; Pause and a hidden tab let go: touch.ts engagedAfter). The sinking exit door
 * needs neither, so the escape plays on to the end screen.
 */
export function runLocked(pointerLocked: boolean, touch: boolean, engaged: boolean, doorOpening: boolean): boolean {
  return pointerLocked || (touch && engaged) || doorOpening;
}

/** Null while the game runs. Logic freezes for every other answer (Review Focus 5). */
export function pauseReason(s: PauseState): PauseReason | null {
  if (s.status !== 'playing') return 'ended';
  if (s.filming) return 'scene';
  if (s.talking) return 'talk';
  if (s.menuOpen) return 'menu';
  if (!s.locked || s.tabHidden) return 'focus';
  return null;
}

/**
 * Whether the AudioContext should be suspended: while paused, except in a scene, a talk or at the exit panel in a
 * visible tab (a scene's own sounds, a talk's murmurs and the base around them, the panel's buzz and door rumble). A
 * finished run is silenced instead, so the end screen can still sound.
 */
export function soundHeld(reason: PauseReason | null, s: { exitPanelOpen: boolean; tabHidden: boolean }): boolean {
  if (reason === null || reason === 'ended' || reason === 'locking') return false;
  if (reason === 'scene' || reason === 'talk') return s.tabHidden;
  return reason === 'focus' || s.tabHidden || !s.exitPanelOpen;
}

/**
 * Whether the view holds still, redrawn only now and then (HeldRedraw): under every pause but a scene, which moves, and a
 * talk, whose partner talks.
 */
export function viewHeld(reason: PauseReason | null): boolean {
  return reason !== null && reason !== 'scene' && reason !== 'talk';
}

/**
 * Whether Esc (or the Pause button) lets go of the run in touch mode, as Esc frees the pointer lock on a desktop: not in
 * a scene, where Esc held is the skip, so holding it opens no menu.
 */
export function pauseKeyLetsGo(touch: boolean, reason: PauseReason | null): boolean {
  return touch && reason !== 'scene';
}

/**
 * Whether a click on the canvas takes the pointer lock (or, in touch mode, engages): not while the map pen draws (the
 * cursor is the pen, and Done needs it) or a run system holds time (a talk: a click beside its panel picks nothing).
 */
export function canvasClickLocks(drawing: boolean, holding: boolean): boolean {
  return !drawing && !holding;
}

/** How long a pointer lock request may go unanswered before the run counts as unfocused. */
export const LOCK_WAIT_MS = 300;

/** Whether a pointer lock request is still waiting for its answer: pointerlockchange, pointerlockerror or LOCK_WAIT_MS. */
export class LockWait {
  private since = -Infinity;

  /** A lock was asked for at `now` (ms). */
  asked(now: number): void {
    this.since = now;
  }

  /** The lock came, or was refused. */
  answered(): void {
    this.since = -Infinity;
  }

  pending(now: number): boolean {
    return now - this.since < LOCK_WAIT_MS;
  }
}

/** Under a pause or the end screen the view holds still, so it is redrawn only this often (ms), for a resize say. */
export const HELD_REDRAW_MS = 250;

/** Whether this frame draws: every frame while the run plays; while it is held, its first frame and then every HELD_REDRAW_MS. */
export class HeldRedraw {
  private last = -Infinity;
  private held = false;

  due(now: number, held: boolean): boolean {
    const first = held && !this.held;
    this.held = held;
    if (held && !first && now - this.last < HELD_REDRAW_MS) return false;
    this.last = now;
    return true;
  }
}

/** Follows the pause from frame to frame: what it is now, and whether it or the sound hold changed with an update. */
export class PauseWatch {
  reason: PauseReason | null = null;
  soundOff = false;

  update(s: PauseState & { exitPanelOpen: boolean; lockPending: boolean }): { reason: boolean; sound: boolean } {
    let reason = pauseReason(s);
    // Waiting on a lock is not lost focus, unless the pause menu is up already (its resume click): it stays up.
    if (reason === 'focus' && s.lockPending && !s.tabHidden && this.reason !== 'focus') reason = 'locking';
    const soundOff = soundHeld(reason, s);
    const changed = { reason: reason !== this.reason, sound: soundOff !== this.soundOff };
    this.reason = reason;
    this.soundOff = soundOff;
    return changed;
  }
}
