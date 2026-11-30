// The twenty endings (spec 10.1, 10.3 and 10.4): each one's number, name, kind, how play goes on after it, what it
// reveals and which endings must be in the book first. Pure data: nothing here reads the game or the book.

/** An ending's number, 1 to 20. */
export type EndingNo = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20;

/** Every ending's number, in order. */
export const ENDING_NOS: readonly EndingNo[] = Object.freeze<EndingNo[]>([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);

/** The kinds (spec 10.3): standard 5, hard 5, bad 5, hidden 4 and true 1. */
export type EndingKind = 'standard' | 'hard' | 'bad' | 'hidden' | 'true';

/**
 * How play goes on after an ending (spec 10.1, step 4): an ordinary ending goes on from the dawn before, an exit ending
 * offers a retry of the exit, and a final ending ends the run.
 */
export type EndingAfter = 'ordinary' | 'exit' | 'final';

export interface EndingDef {
  n: EndingNo;
  name: string;
  kind: EndingKind;
  after: EndingAfter;
  /** The secret it reveals, as a phrase the book and the card put after "Revealed: ". */
  reveals: string;
  /** The endings that must be in the book before this one can be reached (spec 10.4). */
  needs: readonly EndingNo[];
  /** A condition beyond `needs`, checked by the ending's own trigger and not by the book. */
  needsNote?: string;
}

/** Ending 20 needs every other ending first. */
const ALL_BUT_TRUE: readonly EndingNo[] = ENDING_NOS.filter((n) => n !== 20);

const FALSE_NAME = 'finding the false name';

/** The twenty, in number order. The `reveals` copy is fixed for now; a later stage's writer may replace it. */
export const ENDINGS: readonly EndingDef[] = Object.freeze<EndingDef[]>([
  { n: 1, name: 'All Together', kind: 'hard', after: 'exit', reveals: 'what lies outside the maze', needs: [] },
  { n: 2, name: 'Someone Missing', kind: 'standard', after: 'exit', reveals: 'when you leave, the maze swallows a stranger to replace you', needs: [] },
  { n: 3, name: 'Not One Shot', kind: 'hidden', after: 'exit', reveals: "the base's houses were built by an earlier group who stayed", needs: [] },
  { n: 4, name: 'Staying Behind', kind: 'standard', after: 'exit', reveals: 'Hollis once stayed behind the same way', needs: [] },
  { n: 5, name: 'Alone', kind: 'bad', after: 'final', reveals: 'years have passed outside', needs: [9], needsNote: FALSE_NAME },
  { n: 6, name: 'The Last Bullet', kind: 'bad', after: 'final', reveals: 'how the first people ended', needs: [9], needsNote: FALSE_NAME },
  { n: 7, name: 'The Heart', kind: 'hidden', after: 'final', reveals: "the heart holds the memory of the maker's child", needs: [9, 13] },
  {
    n: 8, name: 'The Maker', kind: 'hard', after: 'exit', reveals: 'who the maker is and whom she keeps remembering', needs: [7, 12],
    needsNote: 'someone stays at the exit',
  },
  { n: 9, name: 'Nobody Remembers You', kind: 'bad', after: 'ordinary', reveals: 'how people vanished before, and that someone uses a false name', needs: [] },
  { n: 10, name: 'Died in the Maze', kind: 'bad', after: 'ordinary', reveals: 'how Husks eat memories', needs: [] },
  { n: 11, name: 'Your Own Husk', kind: 'hidden', after: 'ordinary', reveals: 'who you were outside', needs: [] },
  { n: 12, name: 'Where the Gun Came From', kind: 'standard', after: 'ordinary', reveals: 'the first people brought the gun, and it is his', needs: [] },
  { n: 13, name: 'Following a Husk Home', kind: 'hard', after: 'ordinary', reveals: 'Husks are born inside the roots', needs: [] },
  { n: 14, name: 'The Top of the Wall', kind: 'hard', after: 'ordinary', reveals: "the maze's shape: the garden", needs: [] },
  { n: 15, name: 'The Wrong Wall', kind: 'bad', after: 'ordinary', reveals: 'the maze feels pain', needs: [] },
  { n: 16, name: 'Forgetting', kind: 'standard', after: 'ordinary', reveals: 'the happiest people in the base have drunk it', needs: [] },
  { n: 17, name: 'The Newcomer', kind: 'standard', after: 'ordinary', reveals: 'they come from the same place as you', needs: [] },
  // The spec's word for what the maze wants is a franchise word (tests/ip-names.test.ts), so the copy says caretaker.
  { n: 18, name: "The Maze's Own", kind: 'hard', after: 'ordinary', reveals: 'the maze is looking for a new caretaker', needs: [] },
  { n: 19, name: 'The Twenty-First', kind: 'hidden', after: 'ordinary', reveals: 'a Husk that remembers being human', needs: [11] },
  { n: 20, name: 'Giving It Back', kind: 'true', after: 'final', reveals: 'the whole truth', needs: ALL_BUT_TRUE },
]);

const BY_NO: ReadonlyMap<EndingNo, EndingDef> = new Map(ENDINGS.map((e) => [e.n, e]));

/** The ending numbered `n`. */
export function endingDef(n: EndingNo): EndingDef {
  return BY_NO.get(n)!;
}

/** Whether `x` is an ending's number: a whole number from 1 to 20. */
export function isEndingNo(x: unknown): x is EndingNo {
  return typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 20;
}

/** The endings whose `needs` include `n`, in number order: what reaching `n` opens. */
export function opensFrom(n: EndingNo): EndingNo[] {
  return ENDINGS.filter((e) => e.needs.includes(n)).map((e) => e.n);
}

/** An ending's title, as the card and the end screen show it: "Ending 10 · Died in the Maze". */
export function endingTitle(n: EndingNo): string {
  return `Ending ${n} · ${endingDef(n).name}`;
}

/** Each kind as the player reads it. */
export const KIND_LABELS: Record<EndingKind, string> = {
  standard: 'Standard',
  hard: 'Hard',
  bad: 'Bad',
  hidden: 'Hidden',
  true: 'True ending',
};
