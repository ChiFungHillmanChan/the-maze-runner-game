import { F } from './ids';
import type { Flags, MissionDef } from './missions';

// Who has the false name? (stage 7, spec 8, 6.4 and 9.5): the failure mission that opens once ending 9 is in the book,
// the known password having failed at the box. Mara is Lena, and keyed L on purpose; three clues say so, and two of them
// are enough. The mission's row and the clues' flags. Imports only the MissionDef type from the graph, so `missions.ts`
// can import this with no cycle (as it imports `memories.ts`). Pure.

/** The false name's request card (spec 9.5): after the newcomers on the board, open once the trial is passed and ending 9 is in the book. */
export const FALSE_NAME_DEF: MissionDef = {
  id: 'falsename', kind: 'request', chapter: 2, beat: 5, title: 'Who has the false name?',
  objective: "Someone keyed a letter that isn't theirs. Look round the wayfinders' huts, and listen to the Husks by night.",
  stars: 4, where: { kind: 'anywhere', label: 'The huts, and the maze by night' }, when: null,
  outcomes: [], needs: ['test', 'ending:9'], opens: 'now', reward: "The box's real password",
};

/** The three clues' flags: Mara's Husk says it at night, the jacket on her step has it in the collar, and she pauses at it. */
export const CLUE_FLAGS = [F.clueHusk, F.clueJacket, F.clueCall] as const;

/** How many of the three clues are found. */
export function cluesFound(flags: Flags): number {
  return CLUE_FLAGS.filter((f) => Object.hasOwn(flags, f)).length;
}
