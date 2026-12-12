import type { NpcId } from '../people/cast';
import { UNNAMED_ACTORS, onRoster, type RosterSave } from '../people/roster';
import { buildTime, type DevSave } from './devlog';
import { humanityOf } from './humanity';
import { fill } from './patches';
import { S7 } from './script/s7';

// Night 6's question (beta spec §11.1, §17.5, S7.1–S7.2): when the dev knows you are human by day 6, at 21:00 the board
// glows with a handwritten card, "What do you want?", and four choices, never hidden. "Everyone, together." needs
// nobody cut or deleted this run and all ten Husks back (on the roster or as reserves): unmet, it is greyed with the
// dev's pencilled reason, the first that applies. The pick is two steps (select, then Pin it) and sets the flag
// `n6.<choice>`; what follows it is stage 12's. Pure.

export const NIGHT_SIX = 6;
export const N6_CHOICES = ['all', 'coop', 'white', 'ship'] as const;
export type NightSixChoice = (typeof N6_CHOICES)[number];
/** The flag a pick sets: `n6.<choice>`, the day. */
export const n6Flag = (c: NightSixChoice): string => `n6.${c}`;

/** The Husks in `_cut/` at the start: the nine cut before the test and the v0.2 protagonist (stage 07's NPC_10). */
export const START_HUSKS = UNNAMED_ACTORS.length + 1;

export interface NightSixChoiceView {
  id: NightSixChoice;
  text: string;
  /** The dev's pencilled reason beside an unmet choice; null when it can be picked. */
  greyed: string | null;
}

export interface NightSixView {
  intro: string;
  ask: string;
  choices: NightSixChoiceView[];
  pin: string;
}

/** Whether the dev asks on `day`: night 6, the dev knowing by then (Humanity reached 15 by that day). */
export function asksOn(d: DevSave, day: number): boolean {
  const h = humanityOf(d);
  return day === NIGHT_SIX && h.knows && h.knowsDay <= day;
}

/** Whether the question is up at `now` (absOf seconds) of `day`: from 21:00 until one is pinned (`picked`). */
export function questionUp(d: DevSave, day: number, now: number, picked: boolean): boolean {
  return asksOn(d, day) && now >= buildTime(day, 1) && !picked;
}

export interface NightSixFacts {
  /** The name a person (or a Husk) is printed as. */
  nameOf(id: NpcId): string;
  /** Whether the v0.2 protagonist's Husk is back (stage 07); false until then. */
  remyBack?: boolean;
}

/**
 * How many Husks `_cut/` still holds: the nine and NPC_10 not back, and anyone cut this run. Back is on the roster or
 * in reserve (§11.1): the one waiting at the lift for the board's Cut… or Wait is not yet (beta 15d).
 */
export function cutStillHas(r: RosterSave, remyBack = false): number {
  const back = (id: NpcId): boolean => onRoster(r, id) || r.reserves.includes(id);
  const cut = new Set(r.cuts.map((c) => c.id));
  const pool = UNNAMED_ACTORS.filter((id) => !back(id) && !r.deleted.includes(id)).length;
  const run = [...cut].filter((id) => !back(id) && !UNNAMED_ACTORS.includes(id) && !r.deleted.includes(id)).length;
  return pool + run + (remyBack && r.waiting !== 'remy' ? 0 : 1);
}

/** The dev's reason "Everyone, together." is greyed, the first that applies (S7.2); null when it is met. */
export function everyoneReason(r: RosterSave, f: NightSixFacts): string | null {
  const cut = r.cuts[0];
  if (cut) return fill(S7['n6.r.cut'], { person: f.nameOf(cut.id), day: cut.day });
  const gone = r.deleted[0];
  if (gone) return fill(S7['n6.r.deleted'], { husk: f.nameOf(gone) });
  const n = cutStillHas(r, f.remyBack);
  return n > 0 ? fill(S7['n6.r.left'], { n }) : null;
}

/** Whether "Everyone, together." is met now: nobody cut, nobody deleted, nobody left in `_cut/` (beta 15d: re-read at the hold). */
export const everyoneMet = (r: RosterSave, remyBack: boolean): boolean => everyoneReason(r, { nameOf: (id) => id, remyBack }) === null;

/** The question card as the board shows it. The intro keeps the dev's pause marks for the caption's typer (stage 03). */
export function nightSixView(r: RosterSave, f: NightSixFacts): NightSixView {
  const reason = everyoneReason(r, f);
  return {
    intro: S7['n6.intro'],
    ask: S7['n6.ask'],
    choices: N6_CHOICES.map((id) => ({ id, text: S7[`n6.c.${id}`], greyed: id === 'all' ? reason : null })),
    pin: S7['n6.pin'],
  };
}

/** The choice pinned this run, from the flags; null before. */
export function pickedChoice(flags: Readonly<Record<string, number>>): NightSixChoice | null {
  return N6_CHOICES.find((c) => Object.hasOwn(flags, n6Flag(c))) ?? null;
}
