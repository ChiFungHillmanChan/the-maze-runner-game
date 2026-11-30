import { BASE_PROPS } from '../../core/baseLayout';
import { CAST, npcDef, type NpcId } from '../../people/cast';
import { absentAt, aliveOn, arrived, isAlive } from '../../people/lives';
import { cycleSeconds } from '../../people/routine';
import type { PeopleSave } from '../../people/state';
import type { Beat, StoryCue } from '../beat';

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
 * the base (`absentAt`). `missing` is those who have come and are alive but are out, in cast order. Stage 4's 21st adds
 * itself here.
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

const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;

/**
 * The dusk count: from day 2, once a day, from COUNT_AT s into dusk to its end, the first frame the player is within
 * COUNT_REACH of the fire (and not in a talk), Rook says it, a line every COUNT_GAP s. Begun, it runs to its last line,
 * into the night if it must; a new day drops what is left. Only while Rook lives.
 */
export function countBeat(): Beat {
  /** The day last counted. */
  let counted = 0;
  /** The lines still to say, and the seconds since the last one. */
  let left: { day: number; lines: string[]; since: number } | null = null;
  return {
    id: 'count',
    step(c, _inputs, out: StoryCue[]) {
      const day = c.tp.day;
      if (left && left.day !== day) left = null;
      if (left) {
        left.since += c.dt;
        if (left.since >= COUNT_GAP) {
          out.push({ kind: 'say', who: 'rook', text: left.lines.shift()! });
          left.since = 0;
          if (left.lines.length === 0) left = null;
        }
        return;
      }
      if (counted === day || day < 2 || c.tp.phase !== 'dusk' || c.tp.t < COUNT_AT || c.talking !== null) return;
      if (Math.hypot(c.player.x - FIRE.x, c.player.z - FIRE.z) > COUNT_REACH || !isAlive(c.people, 'rook')) return;
      counted = day;
      const { n, missing } = duskCount(c.people, day, cycleSeconds(c.tp));
      const [first, ...rest] = countLines(n, missing);
      out.push({ kind: 'say', who: 'rook', text: first });
      if (rest.length > 0) left = { day, lines: rest, since: 0 };
    },
  };
}
