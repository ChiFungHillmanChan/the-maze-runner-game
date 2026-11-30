import type { Beat } from '../beat';
import type { DeepState } from '../deep';

// Following a Husk home (stage 10, ending 13). A stub for now, so the beats' list is whole: stage 10's Task 6 writes it.

export function homeBeat(_deep: DeepState): Beat {
  return { id: 'deep.home', step() {} };
}
