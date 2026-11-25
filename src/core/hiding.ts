import { CONFIG } from '../config';

/** The breath-hold meter used while hidden. `breath` is seconds of held breath left. */
export interface BreathState {
  breath: number;
  holding: boolean;
  /** Set by a gasp: the hold key is ignored until it has been let go once. */
  mustRelease: boolean;
}

export const newBreath = (): BreathState => ({ breath: CONFIG.BREATH.seconds, holding: false, mustRelease: false });

/**
 * Holds while the key is down and breath is left, spending one second of breath per second; otherwise refills at
 * CONFIG.BREATH.refill per second up to the cap. Running dry while holding ends the hold with a gasp, and the key
 * must then be released before it holds again, so keeping it down gasps only once.
 */
export function stepBreath(s: BreathState, holdKey: boolean, dt: number): { gasped: boolean } {
  if (!holdKey) s.mustRelease = false;
  if (holdKey && !s.mustRelease && s.breath > 0) {
    s.breath -= dt;
    if (s.breath <= 0) {
      s.breath = 0;
      s.holding = false;
      s.mustRelease = true;
      return { gasped: true };
    }
    s.holding = true;
    return { gasped: false };
  }
  s.holding = false;
  s.breath = Math.min(CONFIG.BREATH.seconds, s.breath + CONFIG.BREATH.refill * dt);
  return { gasped: false };
}
