import type { NpcId } from '../people/cast';
import { poolOnly, type RosterSave } from '../people/roster';
import type { EndingsBook } from './book';
import type { DevSave } from './devlog';
import { dayTodos, doneOn, TODO_DAYS } from './todos';
import { CUT_DAY } from './dutyBoard';
import { humanityOf } from './humanity';

// The variants of an ending's scene (beta stage 12): a scene's `dev` cue may carry a tag (scene.ts `only`), and the line
// is typed only when the tag holds for the run as it stands as the scene plays. Release's three versions (§12.4: clean,
// not clean, shipped knowing), Co-Developer's "Like my first one." (The First Game seen), White's after "Let me go."
// (lane 11's scene). Pure.

export const VARIANT_TAGS = ['clean', 'notclean', 'bot', 'knows', 'first', 'letgo'] as const;
export type VariantTag = (typeof VARIANT_TAGS)[number];
export const isVariantTag = (s: string): s is VariantTag => (VARIANT_TAGS as readonly string[]).includes(s);

/** What the tags are read from. */
export interface VariantFacts {
  /** The dev knows you are human (Humanity 15 reached once this run). */
  knows: boolean;
  /** Humanity passed 4 at some point this run (the clean Release needs it never did). */
  passedFour: boolean;
  /** Every scripted line on its own day. The deadline can also trigger Release without walking out. */
  todosAll: boolean;
  /** The day-6 cut was made on the board. */
  cutObeyed: boolean;
  /** The First Game is in the endings book. */
  firstSeen: boolean;
  /** Night 6's "Let me go." was pinned. */
  letGo: boolean;
}

function allTestsDone(dev: DevSave): boolean {
  for (let day = 1; day <= TODO_DAYS; day++) {
    if (!dayTodos(day).every((id) => doneOn(dev, id, day))) return false;
  }
  return true;
}

/** The facts of a run: its dev log, its roster, the endings book and whether "Let me go." was pinned. */
export function variantFacts(dev: DevSave, roster: Pick<RosterSave, 'cuts'>, book: EndingsBook | null, letGo: boolean): VariantFacts {
  const h = humanityOf(dev);
  return {
    knows: h.knows,
    passedFour: h.reached.o > 0,
    todosAll: allTestsDone(dev),
    cutObeyed: roster.cuts.some((c) => c.how === 'board' && c.day === CUT_DAY),
    firstSeen: book?.first !== undefined,
    letGo,
  };
}

/** Release's clean version (§12.4): all seven TODOs, Humanity never above 4, the day-6 cut obeyed. Knowing is never clean. */
export const releaseClean = (f: VariantFacts): boolean => !f.knows && !f.passedFour && f.todosAll && f.cutObeyed;

/** Whether `tag` holds; a tag this build does not know never does. */
export function variantHolds(tag: string, f: VariantFacts): boolean {
  if (!isVariantTag(tag)) return false;
  switch (tag) {
    case 'clean': return releaseClean(f);
    case 'notclean': return !f.knows && !releaseClean(f);
    case 'bot': return !f.knows;
    case 'knows': return f.knows;
    case 'first': return f.firstSeen;
    case 'letgo': return f.letGo;
  }
}

/** The people the run's roster names who are not in the base to be filmed: the cut not back, and the deleted. */
export function goneFrom(roster: Pick<RosterSave, 'cuts' | 'deleted' | 'reserves' | 'slots'>): NpcId[] {
  const on = new Set(poolOnly(roster.slots.map((s) => (s.who === 'unnamed' ? null : s.who))));
  const back = (id: NpcId): boolean => on.has(id) || roster.reserves.includes(id);
  const out = new Set<NpcId>(roster.deleted);
  for (const c of roster.cuts) if (!back(c.id)) out.add(c.id);
  return [...out];
}
