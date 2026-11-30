import type { Beat } from '../beat';

// Ivo hurt, and his map tube (stage 3, Task 4 fills it in): the dawn he is found, his day at the healer's, and the tube
// that lies where he fell until you bring it to Pell. A stub until then: it does nothing.

/** Ivo's map tube: a stub with an empty step. */
export function maptubeBeat(): Beat {
  return { id: 'maptube', step() {} };
}
