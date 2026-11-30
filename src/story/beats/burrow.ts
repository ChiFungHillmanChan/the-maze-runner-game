import type { Beat } from '../beat';
import type { DeepState } from '../deep';
import type { GunLine } from '../gunLine';

// Below the roots (stage 10): the ways down and up, the sleepers, the oil and the heart (endings 10, 7 and 20). A stub
// for now, so the beats' list is whole: stage 10's Task 7 writes it. `gun` is the stolen-gun line as it stands
// (GunLineBeat.line), or null before the gun is taken.

export function burrowBeat(_deep: DeepState, _gun: () => GunLine | null): Beat {
  return { id: 'deep.burrow', step() {} };
}
