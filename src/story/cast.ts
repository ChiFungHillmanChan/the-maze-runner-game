import { BASE_PROPS } from '../core/baseLayout';
import type { NpcId } from '../people/cast';
import { rescuedFlag } from '../people/husks';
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
  return arrived(s, id, day - 1) && aliveOn(s, id, day) && s.story.flags[rescuedFlag(id)] !== day - 1;
}

/** `id`'s interactions on `day` of this pass before its dusk. */
const talksByDusk = (d: DevSave, id: string, day: number): number =>
  countKind(todayEvents(d, day).filter((e) => e.tp < PHASE_START.dusk), 'talk', id);

/** `id`'s interactions this pass up to the dusk of `day`, the last day played. */
const totalByDusk = (d: DevSave, id: string, day: number): number => interactionsTotal(d, id) - interactionsOn(d, id, day) + talksByDusk(d, id, day);

/**
 * Who rule P5 cuts at day `day`'s 21:00 build, or null: of the named people on `r` who were in the base both days
 * (`stayed`), those with no interaction on `day` − 1 nor on `day`; of them the one with the fewest interactions this
 * pass, the earlier slot on a tie. The cut is fixed at 18:00, whether or not the dev has words for it (story/heard): a
 * talk after it saves nobody. Nobody before CUT_FROM_DAY, and nobody whose slot is theirs from today (back from `_cut/`
 * this morning: beta 15d).
 */
export function cutTonight(d: DevSave, r: RosterSave, day: number, stayed: (id: NpcId) => boolean): NpcId | null {
  return atRiskTonight(d, r, day, stayed)[0] ?? null;
}

/** Everybody rule P5 could cut tonight, whom it takes first of them first: a word with that one alone moves it to the next. */
export function atRiskTonight(d: DevSave, r: RosterSave, day: number, stayed: (id: NpcId) => boolean): NpcId[] {
  if (day < CUT_FROM_DAY) return [];
  const all: { id: NpcId; n: number }[] = [];
  for (const id of rosterPeople(r)) {
    if (!stayed(id) || talksByDusk(d, id, day) > 0 || interactionsOn(d, id, day - 1) > 0) continue;
    if (r.slots.some((s) => s.who === id && s.since >= day)) continue; // back from `_cut/` today: not two days in yet (beta 15d)
    all.push({ id, n: totalByDusk(d, id, day) });
  }
  return all.sort((a, b) => a.n - b.n).map((p) => p.id); // the earlier slot on a tie: the sort keeps the order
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

/**
 * Whom the board marks as cut before the build has cut them, or null: from 18:00 of `day` until its 21:00 build, tonight's
 * (cutTonight), on a night the board cut nobody itself. `now` in absOf seconds.
 */
export function markedCut(d: DevSave, s: PeopleSave, day: number, now: number): NpcId | null {
  if (now < absOf(day, PHASE_START.dusk) || now >= buildTime(day, 1)) return null;
  const r = rosterOf(s);
  return boardCutsFor(r, day).length > 0 ? null : cutTonight(d, r, day, (id) => stayedBoth(s, id, day));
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
      const who = cutTonight(dev, r, ctx.day, (id) => stayedBoth(s, id, ctx.day));
      if (who !== null) {
        host.cut(who, ctx.day);
        ids.push(who);
        lines.push(patchLine(interactionsOn(dev, who, ctx.day) > 0 ? 'patch.cut_late' : 'patch.cut', { person: host.nameOf(who) }, { rule: 'P5', changed: [`cut:${who}`] }));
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
