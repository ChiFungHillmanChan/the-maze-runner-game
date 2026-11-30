import { CONFIG } from '../config';
import { CAST, npcDef, type NpcId } from './cast';
import { hasFlag, setFlag, type PeopleSave } from './state';

// Who is alive, and who is not in the base (spec §8). Everything is kept in the story flags, so it saves with them and
// the scripts can read it: `dead.<id>` is the day of the death, the first one kept, and `out.<id>.<day>` says the
// person was kept out of the base at that day's dusk.

/** Every cast member's `dead.<id>` flag, made once: diedOn runs for the whole cast every frame. */
const DEAD_FLAGS = Object.fromEntries(CAST.map((d) => [d.id, `dead.${d.id}`])) as Record<NpcId, string>;
const deadFlag = (id: NpcId): string => DEAD_FLAGS[id];
const outFlag = (id: NpcId, day: number): string => `out.${id}.${day}`;

/**
 * `id` dies on `day`. A person dies once: a second death changes nothing, so the first day is kept. A death recorded at
 * night, on day d, takes back that dusk's charting: homeAtDusk is false for any death recorded on day d, so the zone
 * falls back to its older chart.
 */
export function killNpc(s: PeopleSave, id: NpcId, day: number): void {
  if (!hasFlag(s, deadFlag(id))) setFlag(s, deadFlag(id), day);
}

/** The day `id` died, or null while they live. */
export function diedOn(s: PeopleSave, id: NpcId): number | null {
  return hasFlag(s, deadFlag(id)) ? s.story.flags[deadFlag(id)] : null;
}

export function isAlive(s: PeopleSave, id: NpcId): boolean {
  return diedOn(s, id) === null;
}

/** Whether `id` was alive at the start of `day`: on the day of their death they were, the next day they are not. */
export function aliveOn(s: PeopleSave, id: NpcId, day: number): boolean {
  const died = diedOn(s, id);
  return died === null || day <= died;
}

/** `id` is kept out of the base at dusk on `day`. */
export function keepOut(s: PeopleSave, id: NpcId, day: number): void {
  setFlag(s, outFlag(id, day), day);
}

export function keptOut(s: PeopleSave, id: NpcId, day: number): boolean {
  return hasFlag(s, outFlag(id, day));
}

/** Whether `id` is in the base after `day`'s dusk: alive past that day and not kept out on it. */
export function homeAtDusk(s: PeopleSave, id: NpcId, day: number): boolean {
  const died = diedOn(s, id);
  return (died === null || died > day) && !keptOut(s, id, day);
}

/** The flag a newcomer's coming sets (story/beats/newcomers): `came.<id>`, the day they were found at a gate. */
export function cameFlag(id: NpcId): string {
  return `came.${id}`;
}

/**
 * Whether `id` has come to the base by `day`: always for one who was there from the start (no `arrivesOn`); a newcomer
 * only once their `came.<id>` flag is set, from its day.
 */
export function arrived(s: PeopleSave, id: NpcId, day: number): boolean {
  if (npcDef(id).arrivesOn === undefined) return true;
  const came = cameFlag(id);
  return hasFlag(s, came) && s.story.flags[came] <= day;
}

/** The dead, in cast order. */
export function lost(s: PeopleSave): NpcId[] {
  return CAST.filter((d) => !isAlive(s, d.id)).map((d) => d.id);
}

/**
 * Whether `id` is out of the base at `cs` seconds into `day`. A newcomer who has not come by `day` (arrived), all day.
 * After a death, always. On the day of a death or a keep-out, a runner is gone from the time the runners are due back
 * (CONFIG.RUNNERS.back); anyone else began the day in the base and stays until it ends, and a keep-out takes only the
 * runners, who are the ones out of the base.
 */
export function absentAt(s: PeopleSave, id: NpcId, day: number, cs: number): boolean {
  if (!arrived(s, id, day)) return true;
  const died = diedOn(s, id);
  if (died !== null && day > died) return true;
  if (cs < CONFIG.RUNNERS.back || npcDef(id).gate === undefined) return false;
  return died === day || keptOut(s, id, day);
}
