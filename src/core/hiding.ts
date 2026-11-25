import { CONFIG } from '../config';

/**
 * The air cycle while hiding: hidden, the player holds their breath for CONFIG.HIDE.air seconds, then steps out to
 * breathe for CONFIG.HIDE.breathe seconds, then slips back in and holds it again.
 */
export interface AirState {
  /** True while out of the spot breathing, false while holding the breath inside it. */
  breathing: boolean;
  /** Seconds left of the current part of the cycle. */
  left: number;
}

/** What a step of the cycle did: nothing, ran out of air (step out), or finished the breath (slip back in). */
export type AirEvent = 'none' | 'out' | 'in';

/** Within this many seconds of 0 counts as run out, so float drift in summed steps never costs a frame. */
const DONE = 1e-9;

export const newAir = (): AirState => ({ breathing: false, left: CONFIG.HIDE.air });

/** Counts `left` down by dt. Reaching 0 switches to the other part of the cycle, full; any dt left over is dropped. */
export function stepAir(s: AirState, dt: number): AirEvent {
  s.left -= dt;
  if (s.left > DONE) return 'none';
  s.breathing = !s.breathing;
  s.left = s.breathing ? CONFIG.HIDE.breathe : CONFIG.HIDE.air;
  return s.breathing ? 'out' : 'in';
}

/** What the on-screen air timer shows. */
export interface HideMeter {
  breathing: boolean;
  /** 0..1: air left while holding the breath, breath taken while breathing out. */
  fill: number;
  /** Whole seconds left of the current part of the cycle, rounded up. */
  seconds: number;
}

export function hideMeter(s: AirState): HideMeter {
  const fill = s.breathing ? 1 - s.left / CONFIG.HIDE.breathe : s.left / CONFIG.HIDE.air;
  return { breathing: s.breathing, fill, seconds: Math.ceil(s.left) };
}
