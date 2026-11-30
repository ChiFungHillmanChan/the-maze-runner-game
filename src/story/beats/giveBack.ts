import type { Beat } from '../beat';
import type { DeepState } from '../deep';

// Hollis comes with you (stage 10, the true ending's walk). A stub for now, so the beats' list is whole: stage 10's
// Task 8 writes it.

export function giveBackBeat(_deep: DeepState): Beat {
  return { id: 'deep.giveback', step() {} };
}
