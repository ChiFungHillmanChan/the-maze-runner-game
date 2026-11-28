import type { Sky } from '../../sky';

// How brightly the base's windows and lamps glow (S12): a pure function of the Sky value, by the sun's height and the
// sky's night share, so nothing reads the clock, a hard cut is right at once, and the ending's fixed light and a story's
// dark both come out right. The mockup's LOOKS.c windows: 0 by day, 9 at dusk, 12 at night. Above 2.5 the finish's glow
// takes it up.

/** The band of the sun's height (sunDir.y) the windows light through: dark above its top, fully lit at its foot. */
export const LOW_SUN: readonly [number, number] = [0.22, 0.34];

/** The glow at a dusk with no night in the sky, and how much a full night adds. */
const DUSK_GLOW = 9;
const NIGHT_GLOW = 3;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The windows' and lamps' emissive intensity under `sky`: dark × (9 + 3 × night), dark from the sun's height or the moon. */
export function windowGlow(sky: Pick<Sky, 'night' | 'sunDir' | 'isMoon'>): number {
  const dark = Math.max(sky.night, sky.isMoon ? 1 : 1 - smoothstep(LOW_SUN[0], LOW_SUN[1], sky.sunDir.y));
  return dark * (DUSK_GLOW + NIGHT_GLOW * sky.night);
}
