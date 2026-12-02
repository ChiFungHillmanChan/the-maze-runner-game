import { BASE_PROPS } from '../core/baseLayout';
import type { NpcId } from '../people/cast';
import { aliveOn, arrived } from '../people/lives';
import { DROPPED_FLAG, rosterOf, rosterPeople, type RosterCut, type RosterSave } from '../people/roster';
import type { PeopleSave } from '../people/state';
import { PHASE_START, absOf, buildTime, countKind, interactionsOn, interactionsTotal, todayEvents, type DevSave } from './devlog';
import { patchLine, type PatchHandler, type PatchLine } from './patches';

// The cut (beta spec §7.4, rule P5): from day 3, a person on the roster with no interaction on two days in a row is cut
// at that night's 21:00 build, at most one a night (the fewest interactions this pass; a tie goes to the earlier
// slot), and never on a night the board already cut someone. A cut made on the board (the day-6 TODO, or room for one
// waiting) is printed at the next 21:00 build. Every slot a cut empties is filled the next morning by the unnamed
// character, which the same note announces. The person cut walks to the lift (beats/leaving). Pure.

/** The first day whose build can cut. */
export const CUT_FROM_DAY = 3;
/** Game seconds from a cut in which the person cut walks to the lift (beats/leaving): the people keep them till then. */
export const LEAVE_SECS = 45;
/** How fast (m/s) the person cut walks to the lift. */
export const LEAVE_SPEED = 1.3;

const LIFT = BASE_PROPS.find((p) => p.kind === 'cage')!;
/** Where the person cut walks to: the middle of the lift. */
export const LIFT_SPOT: { readonly x: number; readonly z: number } = Object.freeze({ x: LIFT.x, z: LIFT.z });

/**
 * Whether `id` was in the base all of days `day` − 1 and `day` (come by then, alive): only they can have gone two days
 * without a word. Tove before she came, or someone dead, never is.
 */
export function stayedBoth(s: PeopleSave, id: NpcId, day: number): boolean {
  return arrived(s, id, day - 1) && aliveOn(s, id, day);
}

/** `id`'s interactions on `day` of this pass before absOf second `until` (all of the day when null). */
function talksOn(d: DevSave, id: string, day: number, until: number | null): number {
  if (until === null) return interactionsOn(d, id, day);
  return countKind(todayEvents(d, day).filter((e) => absOf(e.day, e.tp) < until), 'talk', id);
}

/**
 * When day `day`'s cut was fixed, in absOf seconds, or null: once the dev has said `dusk.cut` at that day's dusk (S4,
 * "Cutting." / "You could've stopped it."), the cut is the one that stood at 18:00, and a talk after it no longer saves
 * them (beta 15a, decided: `dusk.cut_warn` stays the warning). Unsaid, the 21:00 build decides on the whole day.
 */
export function cutFixedAt(d: DevSave, day: number): number | null {
  const said = d.log.some((e) => e.p === d.pass && e.day === day && e.kind === 'said' && e.subject === 'dusk.cut');
  return said ? absOf(day, PHASE_START.dusk) : null;
}

/**
 * Who rule P5 cuts at day `day`'s 21:00 build, or null: of the named people on `r` who were in the base both days
 * (`stayed`), those with no interaction on `day` − 1 nor on `day` (on `day` only those before `until`, absOf seconds,
 * when given: cutFixedAt); of them the one with the fewest interactions this pass, the earlier slot on a tie. Nobody
 * before CUT_FROM_DAY, and nobody whose slot is theirs from today (back from `_cut/` this morning: beta 15d).
 */
export function cutTonight(d: DevSave, r: RosterSave, day: number, stayed: (id: NpcId) => boolean, until: number | null = null): NpcId | null {
  if (day < CUT_FROM_DAY) return null;
  let best: NpcId | null = null, fewest = Infinity;
  for (const id of rosterPeople(r)) {
    if (!stayed(id) || talksOn(d, id, day, until) > 0 || interactionsOn(d, id, day - 1) > 0) continue;
    if (r.slots.some((s) => s.who === id && s.since >= day)) continue; // back from `_cut/` today: not two days in yet (beta 15d)
    const n = interactionsTotal(d, id);
    if (n < fewest) {
      best = id;
      fewest = n;
    }
  }
  return best;
}

/**
 * Whom the dev warns about at dusk (S5 dusk.cut_warn): from day 2, of the named people on `r` in the base today
 * (`stayed`) with no interaction today and not cut tonight, the one with the fewest interactions this pass, the earlier
 * slot on a tie; null for nobody.
 */
export function zeroToday(d: DevSave, r: RosterSave, day: number, stayed: (id: NpcId) => boolean): NpcId | null {
  if (day < 2) return null;
  const cut = cutTonight(d, r, day, stayed);
  let best: NpcId | null = null, fewest = Infinity;
  for (const id of rosterPeople(r)) {
    if (id === cut || !stayed(id) || interactionsOn(d, id, day) > 0) continue;
    const n = interactionsTotal(d, id);
    if (n < fewest) [best, fewest] = [id, n];
  }
  return best;
}

/** The board's cuts since the last 21:00 build, up to day `day`'s: printed at that build. */
export function boardCutsFor(r: RosterSave, day: number): RosterCut[] {
  const from = buildTime(day - 1, 1), to = buildTime(day, 1);
  return r.cuts.filter((c) => c.how === 'board' && c.at !== undefined && c.at > from && c.at <= to);
}

/** Whether `id`'s cut left their slot empty (not taken at once by someone waiting): the unnamed character comes. */
const leftEmpty = (r: RosterSave, id: NpcId): boolean => r.slots.some((s) => s.who === null && s.cut?.id === id);

export interface CutHost {
  /** The run's people block, whose roster and flags a cut changes. */
  people(): PeopleSave;
  /** Cuts `id` by the rule at day `day`'s build (people/roster dropFromRoster, and whatever the game does with it). */
  cut(id: NpcId, day: number): void;
  /** The name a person is printed as. */
  nameOf(id: NpcId): string;
}

/**
 * Rule P5's handler: at a 21:00 build, `patch.cut_board` for each cut the board made since the last one, else the rule's
 * own cut (`patch.cut`, cutting them through `host.cut`); then `patch.unnamed` once for each slot those cuts left empty.
 */
export function cutHandler(host: CutHost): PatchHandler {
  return (ctx) => {
    if (ctx.build !== 1) return [];
    const s = host.people(), r = rosterOf(s);
    const lines: PatchLine[] = [];
    const board = boardCutsFor(r, ctx.day);
    const ids: NpcId[] = board.map((c) => c.id);
    for (const c of board) lines.push(patchLine('patch.cut_board', { person: host.nameOf(c.id) }, { rule: 'P5', changed: [`cut:${c.id}`] }));
    if (board.length === 0) {
      const dev = ctx.dev as DevSave;
      const who = cutTonight(dev, r, ctx.day, (id) => stayedBoth(s, id, ctx.day), cutFixedAt(dev, ctx.day));
      if (who !== null) {
        host.cut(who, ctx.day);
        ids.push(who);
        lines.push(patchLine('patch.cut', { person: host.nameOf(who) }, { rule: 'P5', changed: [`cut:${who}`] }));
      }
    }
    for (const id of ids) if (leftEmpty(r, id)) lines.push(patchLine('patch.unnamed', {}, { rule: 'P5', changed: ['unnamed'] }));
    return lines;
  };
}

/** Whether `id` was cut this run (the flag `dropped.<id>`, which a rollback past the cut takes away with the roster). */
export function wasCut(s: PeopleSave, id: NpcId): boolean {
  return Object.hasOwn(s.story.flags, `${DROPPED_FLAG}${id}`);
}
