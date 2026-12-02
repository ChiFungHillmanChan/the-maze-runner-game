import type { Beat } from '../beat';
import { absOf, buildTime, ctOf } from '../devlog';

// The daily loop's beats (beta 15d): night 2's ten things waking under the base centre (§5.1 day 2's second line: you
// stand in the centre through the 21:00 build, and under you ten things wake, the run's first hint of the Husks under
// the base).

/** Metres from the base centre that count as standing in it: todoWatch CENTRE_R's six. */
export const STIR_R = 6;
/** The longest step that still counts as crossing 21:00, in game seconds: a jump is not a crossing. */
const CROSS_MAX = 5;
const CENTRE = Object.freeze({ x: 0, z: 0 });

/** Night 2's 21:00, crossed in a step while you stand in the base centre: the `stir` sound under it, once. */
export function stirBeat(): Beat {
  let last = -1;
  return {
    id: 'stir',
    step(c, _inputs, out) {
      const now = absOf(c.tp.day, ctOf(c.tp)), build = buildTime(2, 1);
      const crossed = c.tp.day === 2 && last >= 0 && last < build && now >= build && now - last <= CROSS_MAX;
      last = now;
      if (crossed && Math.hypot(c.player.x - CENTRE.x, c.player.z - CENTRE.z) <= STIR_R) out.push({ kind: 'sound', id: 'stir', at: CENTRE });
    },
  };
}

/** The loop's beats, in their order in makeBeats. */
export function makeLoopBeats(): Beat[] {
  return [stirBeat()];
}
