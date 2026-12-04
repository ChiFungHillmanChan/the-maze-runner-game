// When the walk-in houses' rooms are lit (base detail part 6.6), and when the huts' curtains are drawn (part 6.4), by the
// cycle's seconds (people/routine cycleSeconds: day 0–600, dusk 600–660, night 660–810, dawn 810–825). Pure numbers.
// Lamps burn from dusk to bed time; the cookhouse's hearth from the cook's start (the day's first meal) to after supper,
// and as embers before and after; the healer's lamp all night; the gone's hut (core/houseRooms GONE_HUT) never.

/** Dusk, bed time, the people's waking (the dawn), and the cycle's end. */
export const DUSK_AT = 600;
export const BED_AT = 690;
export const WAKE_AT = 810;
export const CYCLE_END = 825;
/** Supper's end (people/mealTimes SUPPER_TO) and how long the fire is kept up after it. */
export const SUPPER_END = 610;
const AFTER_SUPPER = 40;
/**
 * How long after bed time a hut's lamp is put out: once its people are all in bed (part 6b: people/routine's BED_BY,
 * 100 s into the night, is 70 s after bed time), and a few seconds more.
 */
export const HUT_LATE = 76;
/** How long a lamp or a fire takes to come up or die down, in seconds of the cycle. */
const FADE = 6;
/** The hearth's embers when it is not kept up: a glow, no blaze. */
const EMBERS = 0.18;

/** 0 before `from` to 1 at `from + FADE`. */
const up = (c: number, from: number): number => Math.min(1, Math.max(0, (c - from) / FADE));

/** A lamp lit from dusk to `until`: 0..1 at cycle second `c`, coming up and dying down over FADE. */
function lamp(c: number, until: number): number {
  if (c >= DUSK_AT && c < until) return Math.min(up(c, DUSK_AT), 1 - up(c, until - FADE));
  return 0;
}

/**
 * The room's lamp at cycle second `c`: kind and id of the house (core/baseLayout BaseProp). The healer's burns from dusk
 * through the night to the dawn's end; the gone's hut's never; every other from dusk to bed time.
 */
export function lampLevel(kind: string, id: string, gone: string, c: number): number {
  if (id === gone) return 0;
  if (kind === 'healer') return lamp(c, CYCLE_END + FADE);
  // A hut's lamp burns on a while behind its drawn curtains, as its people go to bed (part 6.4: it glows through them).
  if (kind === 'hut') return lamp(c, BED_AT + HUT_LATE);
  return lamp(c, BED_AT);
}

/**
 * The room's fire at cycle second `c`: the cookhouse's hearth kept up from the dawn (the cook's start, before the first
 * meal) to AFTER_SUPPER past supper's end, embers otherwise; the Chart House's fireplace from dusk to bed time; none else.
 */
export function fireLevel(kind: string, c: number): number {
  if (kind === 'cookhouse') {
    const lit = c >= WAKE_AT || c < SUPPER_END + AFTER_SUPPER;
    const end = SUPPER_END + AFTER_SUPPER;
    if (lit) return c >= WAKE_AT ? Math.max(EMBERS, up(c, WAKE_AT)) : Math.max(EMBERS, 1 - up(c, end - FADE));
    return EMBERS;
  }
  if (kind === 'chartHouse') return lamp(c, BED_AT);
  return 0;
}

/** The huts' curtains at cycle second `c`: drawn (1) from bed time to the waking, open (0) by day; drawn over FADE. */
export function curtainsDrawn(c: number): number {
  if (c >= BED_AT && c < WAKE_AT) return up(c, BED_AT);
  if (c >= WAKE_AT) return 1 - up(c, WAKE_AT);
  return 0;
}

/** A fire's flicker at `seconds` of real time (a sum of sines, the same second the same), about 1. */
export function flicker(seconds: number, seed: number): number {
  return 0.86 + 0.08 * Math.sin(seconds * 7.3 + seed) + 0.05 * Math.sin(seconds * 13.1 + seed * 2.3) + 0.03 * Math.sin(seconds * 23.7 + seed * 0.7);
}
