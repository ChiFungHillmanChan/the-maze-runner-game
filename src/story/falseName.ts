import { BASE_PROPS, toWorld } from '../core/baseLayout';
import type { Pt } from './beat';
import { boxPassword } from './box';
import { F, mission } from './ids';
import type { Flags, MissionDef } from './missions';

// Who has the false name? (stage 7, spec 8, 6.4 and 9.5): the failure mission that opens once ending 9 is in the book,
// the known password having failed at the box. Mara is Lena, and keyed L on purpose; three clues say so, and two of them
// are enough. The mission's row, the clues' flags, and their places and words. Imports only types from the graph and the
// beat (and `box.ts` does the same), so `missions.ts` can import this with no cycle (as it imports `memories.ts`). Pure.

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

/** Metres within which Mara's Husk is heard at night. */
export const HUSK_HEAR = 8;
/** Seconds Mara stands still after she is called by her real name. */
export const CALL_PAUSE = 3;
/** Metres from the jacket within which it can be read. */
export const JACKET_REACH = 1.6;

const HUT2 = BASE_PROPS.find((p) => p.id === 'hut2')!;
/** The old rescue jacket, folded on Mara's step: beside her door, clear of where someone stands at it. */
export const JACKET_AT: Pt = Object.freeze(toWorld(HUT2, 1.6, HUT2.d / 2 + 0.35));

export const HUSK_WORDS = 'A Husk in an orange rag, close by, says one word over and over: "Lena."';
export const JACKET_TEXT = "An old rescue jacket, folded on Mara's step. Inside the collar, in faded marker: LENA.";
export const CALL_TEXT = 'You call out: "Lena?"';
export const PAUSE_LINE = '…Where did you hear that name?';
export const FIRST_CLUE = 'One clue to the false name. One more, and you will be sure.';
export const JACKET_USE = { prompt: 'Look at the old jacket', verb: 'Look' } as const;
export const CALL_USE = { prompt: 'Call her "Lena"', verb: 'Call' } as const;

/** The second clue's toast: who she is, and what the box opens to. */
export function foundToast(name: string | null): string {
  return `Mara's real name is Lena. She keyed L, not M: the box opens to ${boxPassword(name)}.`;
}

/**
 * What the journal keeps once the card is done (SL-9): the second clue's own line, so the password it told once can be
 * read again (game/story lists it after the fragments overheard). Nothing before that, whatever clues are held.
 */
export function keptPassword(flags: Flags, name: string | null): string[] {
  return Object.hasOwn(flags, mission('falsename')) ? [foundToast(name)] : [];
}
