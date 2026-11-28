// The fire's flicker: a pure function of the second, so the same second always flickers the same (story rule 1: nothing
// carries frame history, and a hard cut is right at once). The flame mesh's shader (render/base/fire.ts) takes its
// terms from here, so the light and the flames breathe together. No three, no DOM, no Math.random, no clock.

/** One sine of the flicker: its frequency in cycles a second, how far it swings, and where in its cycle it starts. */
export interface FlickerTerm { readonly hz: number; readonly amp: number; readonly phase: number }

/**
 * Four sines at 2.3, 5.9, 11 and 17.3 Hz, the slow ones the widest. Their swings add to 0.18, so the flicker stays within
 * 0.82..1.18 and over a long time its mean is 1.
 */
export const FLICKER_TERMS: readonly FlickerTerm[] = [
  { hz: 2.3, amp: 0.07, phase: 0 },
  { hz: 5.9, amp: 0.05, phase: 1.3 },
  { hz: 11, amp: 0.04, phase: 2.9 },
  { hz: 17.3, amp: 0.02, phase: 0.7 },
];

/** How bright the fire is at `seconds`: about 0.82..1.18, mean 1. */
export function fireFlicker(seconds: number): number {
  let f = 1;
  for (const k of FLICKER_TERMS) f += k.amp * Math.sin(2 * Math.PI * k.hz * seconds + k.phase);
  return f;
}
