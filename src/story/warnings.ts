import { CONFIG } from '../config';
import { CAST } from '../people/cast';
import { isAlive } from '../people/lives';
import { hasFlag, type PeopleSave } from '../people/state';
import type { WarningCardInput } from './missionBoard';

// The warnings (spec 9.5, Decision 6): states, not missions. They come and go with what the player does, so they live
// here and only their card is a mission card. Rest: nights in a row greeting the dawn outside the base. Mend fences:
// the people you have met have stopped trusting you. Pure: it reads the story block's count and the people block.

export type WarningId = 'rest' | 'mend';

/** What the warnings read: the story block's nights out in a row, and the people block. */
export interface WarnState {
  outRow: number;
  people: PeopleSave;
}

/**
 * Whether trust is low: at least STORY.mendMet living people you have met (`met.<id>`), and their average trust under
 * STORY.mendBelow (of 100). Stage 5 (no new memory missions) and stage 6 (no ending 3) read it too.
 */
export function trustLow(people: PeopleSave): boolean {
  let n = 0, sum = 0;
  for (const d of CAST) {
    if (!hasFlag(people, `met.${d.id}`) || !isAlive(people, d.id)) continue;
    n++;
    sum += people.trust[d.id];
  }
  return n >= CONFIG.STORY.mendMet && sum / n < CONFIG.STORY.mendBelow;
}

/** The warnings up now, Rest before Mend. */
export function activeWarnings(s: WarnState): WarningId[] {
  const out: WarningId[] = [];
  if (s.outRow > 0) out.push('rest');
  if (trustLow(s.people)) out.push('mend');
  return out;
}

const COUNT_WORDS = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'] as const;

/** Rest's line for `outRow` nights out in a row (1 or more). */
function restWhat(outRow: number): string {
  if (outRow <= 1) return 'You spent last night outside. Sleep in the shelter tonight.';
  const n = COUNT_WORDS[outRow - 2] ?? String(outRow);
  return `${n} nights outside in a row. Sleep in the shelter tonight.`;
}

/** The board's cards for the warnings up now, in activeWarnings' order. */
export function warningCards(s: WarnState): WarningCardInput[] {
  return activeWarnings(s).map((id): WarningCardInput => (id === 'rest'
    ? { id: 'rest', title: 'Rest', what: restWhat(s.outRow), where: 'The shelter', at: 'shelter' }
    : { id: 'mend', title: 'Mend fences', what: 'Work beside people, bring them meals, help them remember.', where: 'The base', at: null }));
}
