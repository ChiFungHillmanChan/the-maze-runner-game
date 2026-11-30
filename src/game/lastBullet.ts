import type { Blackout } from '../ui/overlays';

// Ending 6, the last bullet (spec 10.6): it is never shown. The screen is black from the first frame, everything on it
// is shut and everything heard is stopped, then there is one gunshot, and the end screen comes up over a black that
// never lifts. No caption, no line, no toast: nothing here names it.

/** Seconds of black and silence before the shot, and from the shot to the end screen. */
export const SHOT_AFTER = 1.5;
export const END_AFTER = 2.5;

export interface LastBulletParts {
  blackout: Pick<Blackout, 'active' | 'start'>;
  endTalk(): void;
  closeOverlays(): void;
  /** The soundscape and the music stop. */
  silence(): void;
  /** The one gunshot (audio.story('shot')). */
  shot(): void;
  /** Ending 6 is recorded and the end screen comes up (flow { kind: 'story', n: 6 }). */
  end(): void;
}

/**
 * Ending 6, never shown (spec 10.6). The talk ends, the overlays shut and the sound stops, and the blackout cuts to
 * black and stays: the shot after SHOT_AFTER, the end screen END_AFTER later. False, and nothing done, when a blackout
 * is already running: it would refuse this one's start, and the sound must not stop for good with no ending to come.
 * The run never comes here under one (Game's mayBegin keeps the ending for a black that lifts, and refuses it under
 * another ending's), so should anything ever, the console says so: no ending is dropped without a word.
 */
export function lastBullet(p: LastBulletParts): boolean {
  if (p.blackout.active) {
    console.warn('[shiftwall] ending 6 was begun under a black: it is ignored');
    return false;
  }
  p.endTalk();
  p.closeOverlays();
  p.silence();
  return p.blackout.start(SHOT_AFTER, () => p.shot(), null, { cut: true, stay: true, then: { after: END_AFTER, work: () => p.end() } });
}
