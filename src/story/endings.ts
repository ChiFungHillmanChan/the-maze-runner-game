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
  /** The secret it reveals, as a phrase the card puts after "Revealed: ". */
  reveals: string;
  /** How it was reached, as the book says it once the ending is found (spec 10.2): one sentence. */
  how: string;
  /** The secret itself, as the book tells it once the ending is found (spec 10.2): one or two sentences. */
  secret: string;
  /** The endings that must be in the book before this one can be reached (spec 10.4). */
  needs: readonly EndingNo[];
  /** A condition beyond `needs`, checked by the ending's own trigger and not by the book. */
  needsNote?: string;
}

/** Ending 20 needs every other ending first. */
const ALL_BUT_TRUE: readonly EndingNo[] = ENDING_NOS.filter((n) => n !== 20);

const FALSE_NAME = 'finding the false name';

/**
 * The twenty, in number order. `how` and `secret` are the book's two lines for a found ending. Their facts are the spec's
 * (10.3, 5.5, 5.7, 6.3, 6.4) and each ending's own movie's (scenes/endingsOut, endingsIn). Ending 6's `how` tells nothing
 * of the act (spec 10.6: it is never shown). Ending 9's `secret` says that someone uses a false name, never whose.
 */
export const ENDINGS: readonly EndingDef[] = Object.freeze<EndingDef[]>([
  {
    n: 1, name: 'All Together', kind: 'hard', after: 'exit', reveals: 'what lies outside the maze', needs: [],
    how: 'At the exit, all twenty bullets hit a Husk and nobody was left behind.',
    secret: 'Outside the maze there is grass, wind, and a road somewhere past the hill.',
  },
  {
    n: 2, name: 'Someone Missing', kind: 'standard', after: 'exit', reveals: 'when you leave, the maze swallows a stranger to replace you', needs: [],
    how: 'At the exit a bullet missed, or hit a person, and someone was left behind.',
    secret: 'The maze always keeps twenty people. When one leaves, it swallows a stranger to take their place.',
  },
  {
    n: 3, name: 'Not One Shot', kind: 'hidden', after: 'exit', reveals: "the base's houses were built by an earlier group who stayed", needs: [],
    how: "With all four wayfinders' trust, you asked everyone at the exit not to fire, and all twenty stayed.",
    secret: "The base's houses were built by an earlier group, who chose to stay as well.",
  },
  {
    n: 4, name: 'Staying Behind', kind: 'standard', after: 'exit', reveals: 'Hollis once stayed behind the same way', needs: [],
    how: 'At the exit you gave your own bullet to someone else, and stayed behind.',
    secret: 'Hollis once stayed behind the same way, long ago, so that the rest could go.',
  },
  {
    n: 5, name: 'Alone', kind: 'bad', after: 'final', reveals: 'years have passed outside', needs: [9], needsNote: FALSE_NAME,
    how: 'With the stolen gun, you shot whoever blocked your way and left the maze alone.',
    secret: 'Years have passed outside. The road is paved, and there are lights where there was a field.',
  },
  {
    n: 6, name: 'The Last Bullet', kind: 'bad', after: 'final', reveals: 'how the first people ended', needs: [9], needsNote: FALSE_NAME,
    how: 'The book does not tell this one, and keeps only the empty place that was left behind.',
    secret: 'The first people ended this way too, one by one, and then it was quiet. The maze never leaves a place empty.',
  },
  {
    n: 7, name: 'The Heart', kind: 'hidden', after: 'final', reveals: "the heart holds the memory of the maker's child", needs: [9, 13],
    how: 'With the stolen gun, you followed a Husk home to the first root and shot it.',
    secret: "The heart held the memory of the maker's child. The maze died, and everyone's memories died with it.",
  },
  {
    n: 8, name: 'The Maker', kind: 'hard', after: 'exit', reveals: 'who the maker is and whom she keeps remembering', needs: [7, 12],
    needsNote: 'someone stays at the exit',
    how: 'You kept a bullet at the exit, carried the gun out, and shot the maker, who did not run.',
    secret: 'The maker is a mother in a small house outside the exit. She keeps the maze so that she will never forget her lost child.',
  },
  {
    n: 9, name: 'Nobody Remembers You', kind: 'bad', after: 'ordinary', reveals: 'how people vanished before, and that someone uses a false name', needs: [],
    how: 'You tried the gun box with the password everyone knows, which was wrong, and you were caught.',
    secret: 'This is how people vanished before: the base asks the maze to eat every memory of them. And the password was wrong because someone uses a false name.',
  },
  {
    n: 10, name: 'Died in the Maze', kind: 'bad', after: 'ordinary', reveals: 'how Husks eat memories', needs: [],
    how: 'A Husk caught you, or night fell while you were shut out of the base.',
    secret: 'Husks eat memories by touch. One touch and a name is gone, and then the next one.',
  },
  {
    n: 11, name: 'Your Own Husk', kind: 'hidden', after: 'ordinary', reveals: 'who you were outside', needs: [],
    how: 'At night you found your own Husk and let it touch you.',
    secret: 'You had a bicycle shop by the river, with your name over the door. You were riding home in the rain when the road turned the wrong way.',
  },
  {
    n: 12, name: 'Where the Gun Came From', kind: 'standard', after: 'ordinary', reveals: "the first people brought the gun, and it is Hollis's", needs: [],
    how: 'You helped Hollis remember who he is.',
    secret: "The first people brought the gun in, and it is Hollis's. He came to bring someone home, and he cannot remember who.",
  },
  {
    n: 13, name: 'Following a Husk Home', kind: 'hard', after: 'ordinary', reveals: 'Husks are born inside the roots', needs: [],
    how: 'Before dawn you followed a Husk back to its burrow, and it never saw you.',
    secret: 'Husks are born inside the roots, in a dark cave under the maze. The sleeping ones lie there.',
  },
  {
    n: 14, name: 'The Top of the Wall', kind: 'hard', after: 'ordinary', reveals: "the maze's shape: the garden", needs: [],
    how: "You climbed Kit's route to the top of the 30 m wall.",
    secret: "From the top, the whole maze has the shape of a garden. It is somebody's garden.",
  },
  {
    n: 15, name: 'The Wrong Wall', kind: 'bad', after: 'ordinary', reveals: 'the maze feels pain', needs: [],
    how: 'You burnt the wrong root wall, and overnight the walls grew into the base.',
    secret: 'The maze is alive, and it feels pain. Whatever you burnt, it felt it.',
  },
  {
    n: 16, name: 'Forgetting', kind: 'standard', after: 'ordinary', reveals: 'the happiest people in the base have drunk the root sap', needs: [],
    how: 'You drank the root sap and chose to forget everything.',
    secret: 'The happiest people in the base have drunk the sap too. Sol drank it and forgot everything.',
  },
  {
    n: 17, name: 'The Newcomer', kind: 'standard', after: 'ordinary', reveals: 'they come from the same place as you', needs: [],
    how: 'You were the first to reach a stranger the maze had just swallowed.',
    secret: 'The newcomer asked for the Fernmouth road, and you know that name. They come from the same place as you.',
  },
  // The spec's word for what the maze wants is a franchise word (tests/ip-names.test.ts), so the copy says caretaker.
  {
    n: 18, name: "The Maze's Own", kind: 'hard', after: 'ordinary', reveals: 'the maze is looking for a new caretaker', needs: [],
    how: 'You stayed alive for three nights in a row out in the maze.',
    secret: 'The maze is looking for a new caretaker. It was not hunting you: it wants you to stay, and it once asked Oren the same.',
  },
  {
    n: 19, name: 'The Twenty-First', kind: 'hidden', after: 'ordinary', reveals: 'a Husk that remembers being human', needs: [11],
    how: 'The dusk count came to twenty-one, and you found out who the extra one was.',
    secret: "The twenty-first was a Husk that remembers being human. It is Sol's Husk, and it holds what he chose to forget.",
  },
  {
    n: 20, name: 'Giving It Back', kind: 'true', after: 'final', reveals: 'the whole truth', needs: ALL_BUT_TRUE,
    how: 'You and Hollis reached the heart, did not shoot, and carried the memory out to the maker.',
    secret: 'The maze grew from the garden where the maker and Hollis lost their child, because she could not bear to forget. When the memory was given back to her, the roots withered and all twenty walked out.',
  },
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
