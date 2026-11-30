import type { Beat } from '../beat';

// The dusk count (stage 3, Task 7 fills it in): each dusk at the fire Rook says how many are home, then each missing
// name once. A stub until then: it does nothing.

/** The dusk count: a stub with an empty step. */
export function countBeat(): Beat {
  return { id: 'count', step() {} };
}
