import type { Beat } from '../beat';

// The stolen-gun line (stage 7, spec 6.3 and 10.3): Ivo's block, the flight, the door, and endings 5, 6 and 9. A stub
// until Task 5: it does nothing.

export function gunLineBeat(): Beat {
  return { id: 'gun.line', step() {} };
}
