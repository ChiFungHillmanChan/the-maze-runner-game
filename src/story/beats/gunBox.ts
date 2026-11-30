import type { Beat } from '../beat';

// The box's keypad (stage 7, spec 8): a password keyed into the box, ending 9 on the known one, and the gun taken on the
// right one. A stub until Task 3: it does nothing.

export function gunBoxBeat(): Beat {
  return { id: 'gun.box', step() {} };
}
