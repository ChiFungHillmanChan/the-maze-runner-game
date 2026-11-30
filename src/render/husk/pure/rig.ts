// The Husk's still numbers: what an exhibit holds a figure at, and each figure's own phase. Pure (no three, no DOM, no
// clock of its own). The idle layer that once swung the arms, swayed the body and turned the head retired with lane
// huskrig: the motion's pose (pure/motion.ts) carries all of that, and the herd draws it from its joint texture.

/** What an exhibit holds a still figure at: the pulse's mean, and a clock. */
export const EXHIBIT_PULSE = 0.82, EXHIBIT_CLOCK = 1.7;

/** Figure i's phase, fixed: ((i · 0.618034) mod 1) · 10. The golden ratio spreads any run of figures round the clock. */
export function idlePhase(i: number): number {
  const x = i * 0.618034;
  return (x - Math.floor(x)) * 10;
}
