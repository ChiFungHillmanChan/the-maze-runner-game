import type { Beat } from '../beat';

// Three nights out (stage 10, ending 18): the third dawn in a row greeted outside the base, as the Rest warning counts
// them (the feats' `outRow`, so this beat steps after them). It comes once a streak: the next dawn outside makes four.

/** The dawns in a row greeted outside that make ending 18. */
export const REST_ROW = 3;

export function restBeat(): Beat {
  return {
    id: 'deep.rest',
    step(c, inputs, out) {
      if (!inputs.some((i) => i.kind === 'dawn')) return;
      if (c.story.outRow === REST_ROW && !c.player.inBase) out.push({ kind: 'ending', n: 18 });
    },
  };
}
