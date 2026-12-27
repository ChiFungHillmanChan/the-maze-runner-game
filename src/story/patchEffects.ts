import type { NpcId } from '../people/cast';
import { interactionsOn, type DevSave } from './devlog';
import { timesFired } from './patches';
import { S17 } from './script/s17';

// What four patches change in the world (beta spec §4.2; beta 15d), read from this pass's notes as the climb ladder
// (P1) and the Husks' speed (P6) are: each fix printed counts. P4 "They get 3 new lines" (no lines are written for it
// in the script: P4_LINES is empty, so a talk shows none), P9 "Vault windows shorter by 20%", P10 "Doors too weak"
// (the houses' doors take more strikes; the owner's trust −8 is the handler's), P11 "Truck top speed −20%". Pure.

/** P4: lines a fix gives the person. */
export const P4_NEW = 3;
/** P9: the vault window kept by each fix. */
export const P9_KEEP = 0.8;
/** P10: the strikes a house door takes grow by this share of the base a fix, for at most P10_MAX fixes. */
export const P10_STEP = 0.5;
export const P10_MAX = 3;
/** P11: the truck's top speed kept by each fix, for at most P11_MAX fixes. */
export const P11_KEEP = 0.8;
export const P11_MAX = 3;

/** P4's new lines by person: none written (the script has no P4 lines), so P4 is silent. A writer adds them here. */
export const P4_LINES: Readonly<Partial<Record<NpcId, readonly string[]>>> = Object.freeze({});

/** How many of this pass's P4 lines are `name`'s (S17 patch.lines names the person). */
export function p4Fixes(d: Pick<DevSave, 'notes'>, name: string): number {
  const head = S17['patch.lines'].split('{n}')[0]!.replace('{person}', name);
  let n = 0;
  for (const note of d.notes) for (const l of note.lines) if (l.rule === 'P4' && l.text.startsWith(head)) n++;
  return n;
}

/** The new lines `id` (printed as `name`) has from P4: P4_NEW a fix, of the lines written for them. */
export function newLines(d: Pick<DevSave, 'notes'>, id: NpcId, name: string): readonly string[] {
  const lines = P4_LINES[id] ?? [];
  return lines.slice(0, P4_NEW * p4Fixes(d, name));
}

/** A talk's P4 line, in turn by the day's talks with them, ahead of their own; null with none (game/cast). */
export function p4Line(d: DevSave, id: NpcId, name: string, day: number): string | null {
  const lines = newLines(d, id, name);
  return lines.length === 0 ? null : lines[interactionsOn(d, id, day) % lines.length]!;
}

/** P9: the share of the vault window left open, 0.8 a fix. */
export function vaultWindow(d: Pick<DevSave, 'notes'>): number {
  return P9_KEEP ** timesFired(d, 'P9');
}

/** P10: how many times as many strikes a house door takes. */
export function doorStrength(d: Pick<DevSave, 'notes'>): number {
  return 1 + P10_STEP * Math.min(P10_MAX, timesFired(d, 'P10'));
}

/** P10: whether the doors were fixed by a build of day `day`'s night. */
export const doorsFixedOn = (d: Pick<DevSave, 'notes'>, day: number): boolean => d.notes.some((n) => n.day === day && n.lines.some((l) => l.rule === 'P10'));

/** P11: the share of the truck's top speed left. */
export function truckTop(d: Pick<DevSave, 'notes'>): number {
  return P11_KEEP ** Math.min(P11_MAX, timesFired(d, 'P11'));
}
