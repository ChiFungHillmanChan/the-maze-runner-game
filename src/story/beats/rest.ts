import type { Beat } from '../beat';

// Three nights out (stage 10, ending 18): the third dawn in a row greeted outside the base. A stub for now, so the
// beats' list is whole: stage 10's Task 8 writes it. It reads the feats' `outRow`, so it steps after them.

export function restBeat(): Beat {
  return { id: 'deep.rest', step() {} };
}
