import { BASE_PROPS } from '../../core/baseLayout';
import { CAST, npcDef, type NpcId } from '../../people/cast';
import { absentAt, aliveOn, arrived, isAlive } from '../../people/lives';
import { cycleSeconds } from '../../people/routine';
import type { PeopleSave } from '../../people/state';
import type { Beat, StoryCue } from '../beat';
import type { EndingsBook } from '../book';

// The dusk count (spec 5.3, Decision 14): each dusk from day 2, at the fire, Rook says how many are home, then each
// missing name once. The number is you plus everyone who has come, is alive and is home. Pure: what it says is worked
// out from the people block and the clock.

/** Seconds into dusk the count may begin. */
export const COUNT_AT = 30;
/** Metres from the campfire's centre within which the player hears it. */
export const COUNT_REACH = 12;
/** Seconds between Rook's lines. */
export const COUNT_GAP = 2.5;

const WORDS = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
] as const;

/** The count's number as Rook says it, 1 to 21; anything else throws. */
export function countWord(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 21) throw new RangeError(`the dusk count has no word for ${n}`);
  if (n < 20) return WORDS[n];
  return n === 20 ? 'Twenty' : `Twenty-${WORDS[n - 20].toLowerCase()}`;
}

/**
 * The count at `cs` seconds into `day`: you, plus each cast member who has come, is alive on `day` and is not out of
 * the base (`absentAt`). `missing` is those who have come and are alive but are out, in cast order. Stage 4's 21st is
 * not counted here: the count beat says TWENTY_FIRST_SAY in its place.
 */
export function duskCount(people: PeopleSave, day: number, cs: number): { n: number; missing: NpcId[] } {
  let n = 1;
  const missing: NpcId[] = [];
  for (const d of CAST) {
    if (!arrived(people, d.id, day) || !aliveOn(people, d.id, day)) continue;
    if (absentAt(people, d.id, day, cs)) missing.push(d.id);
    else n++;
  }
  return { n, missing };
}

/** What Rook says: the number, and with nobody missing that everyone is home; else each missing name after it, a line each. */
export function countLines(n: number, missing: readonly NpcId[]): string[] {
  const head = `${countWord(n)}.`;
  return missing.length === 0 ? [`${head} Everyone is home.`] : [head, ...missing.map((id) => `${npcDef(id).name}.`)];
}

/** What the count says in place of countLines when the twenty-first stands past the light (stage 4, Decision 8). */
export const TWENTY_FIRST_SAY: readonly { who: NpcId; text: string }[] = [
  { who: 'rook', text: 'Twenty-one.' },
  { who: 'dace', text: 'Twenty-one? There are only twenty of us.' },
  { who: 'rook', text: 'Then who is that, standing past the light?' },
];

/**
 * Whether the twenty-first comes to the count at `cs` seconds into `day`: ending 11 is in the book and 19 is not, it is
 * day 2 or later, and the count is the whole cast and you (CAST.length + 1), so that twenty-one is one too many.
 */
export function twentyFirstComes(book: EndingsBook, people: PeopleSave, day: number, cs: number): boolean {
  if (!book[11] || book[19] || day < 2) return false;
  return duskCount(people, day, cs).n === CAST.length + 1;
}

const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;

/** The ordinary count, each line Rook's. */
const countLinesOf = (people: PeopleSave, day: number, cs: number): { who: NpcId; text: string }[] => {
  const { n, missing } = duskCount(people, day, cs);
  return countLines(n, missing).map((text) => ({ who: 'rook', text }));
};

/**
 * The dusk count: from day 2, once a day, from COUNT_AT s into dusk to its end, the first frame the player is within
 * COUNT_REACH of the fire (and not in a talk), Rook says it, a line every COUNT_GAP s. Begun, it runs to its last line,
 * into the night if it must; a new day drops what is left. Only while Rook lives. When the twenty-first comes
 * (twentyFirstComes), the count is TWENTY_FIRST_SAY, each line by its speaker, in place of countLines. While the stolen
 * gun is out (`gunOut`: its line is live) there is no count: nobody shot on that line is ever called home.
 */
export function countBeat(gunOut: () => boolean = () => false): Beat {
  /** The day last counted. */
  let counted = 0;
  /** The lines still to say, and the seconds since the last one. */
  let left: { day: number; lines: { who: NpcId; text: string }[]; since: number } | null = null;
  return {
    id: 'count',
    step(c, _inputs, out: StoryCue[]) {
      if (gunOut()) {
        left = null;
        return;
      }
      const day = c.tp.day;
      if (left && left.day !== day) left = null;
      if (left) {
        left.since += c.dt;
        if (left.since >= COUNT_GAP) {
          const { who, text } = left.lines.shift()!;
          out.push({ kind: 'say', who, text });
          left.since = 0;
          if (left.lines.length === 0) left = null;
        }
        return;
      }
      if (counted === day || day < 2 || c.tp.phase !== 'dusk' || c.tp.t < COUNT_AT || c.talking !== null) return;
      if (Math.hypot(c.player.x - FIRE.x, c.player.z - FIRE.z) > COUNT_REACH || !isAlive(c.people, 'rook')) return;
      counted = day;
      const cs = cycleSeconds(c.tp);
      const lines = twentyFirstComes(c.book, c.people, day, cs)
        ? TWENTY_FIRST_SAY.map((l) => ({ ...l }))
        : countLinesOf(c.people, day, cs);
      const [first, ...rest] = lines;
      out.push({ kind: 'say', who: first.who, text: first.text });
      if (rest.length > 0) left = { day, lines: rest, since: 0 };
    },
  };
}
