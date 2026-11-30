import type { Beat } from '../beat';

// Who has the false name? (stage 7, spec 8): the three clues to Mara's real name. A stub until Task 4: it does nothing.

export function falseNameBeat(): Beat {
  return { id: 'false.name', step() {} };
}
