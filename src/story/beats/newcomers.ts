import type { Beat } from '../beat';

// The newcomers (stage 3, Task 5 fills it in): the night before, when one lies out in the maze; ending 17 for the
// player who reaches them first; the dawn they are found at a gate; and the greeting. A stub until then: it does nothing.

/** The newcomers: a stub with an empty step. */
export function newcomersBeat(): Beat {
  return { id: 'newcomers', step() {} };
}
