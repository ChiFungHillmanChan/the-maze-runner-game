// When the cookhouse feeds the base, in cycle seconds (people/routine cycleSeconds): the one place both the daily
// routine (people/routine: everyone's stops at the cookhouse and what follows them) and the meals the newcomer can eat
// (people/state MEAL_TIMES) read, so the two cannot drift. A leaf: it imports nothing.

/** Breakfast runs from the first stop of the day to when work begins. */
export const BREAKFAST_FROM = 0;
export const BREAKFAST_TO = 100;
/** Supper runs from the cookhouse stop to when the fire begins. */
export const SUPPER_FROM = 520;
export const SUPPER_TO = 610;

/** The two windows, breakfast then supper; both ends count. */
export const MEAL_TIMES: readonly (readonly [from: number, to: number])[] = Object.freeze([
  Object.freeze([BREAKFAST_FROM, BREAKFAST_TO] as const),
  Object.freeze([SUPPER_FROM, SUPPER_TO] as const),
]);
