import { ENDING_NOS } from './endings';
import type { Need } from './ids';
import type { MissionDef } from './missions';

// Giving it back (stage 10, spec 10.3 and 10.4): the true ending's request card, open once the other nineteen endings
// are in the book. Hollis comes with you down to the heart, and nothing is fired. The mission's row only; it imports only
// the graph's type (as `falseName.ts` does), so `missions.ts` can import this with no cycle. Pure.

/** Every ending but the true one: what the card waits on. */
const NINETEEN: readonly Need[] = ENDING_NOS.filter((n) => n !== 20).map((n): Need => `ending:${n}`);

/** The true ending's request card (spec 9.5): after the false name on the board, five stars, Hollis's. */
export const GIVE_BACK_DEF: MissionDef = {
  id: 'giveback', kind: 'request', chapter: 4, beat: 1, title: 'Giving it back',
  objective: 'Ask Hollis to come with you. Go down into the roots, to the heart, and fire nothing.',
  stars: 5, where: { kind: 'anywhere', label: 'The way down, by the sealed zone' }, when: null,
  outcomes: [], needs: NINETEEN, opens: 'now', reward: 'The whole truth', who: 'hollis',
};
