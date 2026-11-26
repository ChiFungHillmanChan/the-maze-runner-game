import { CONFIG } from '../config';
import { CAST, type NpcId } from './cast';

// The cage (spec §6.6): what it brings up on a day. Every CAGE.every days it brings supplies (seeds, cloth and herbs,
// ruling C9); on an arrival's day it brings them instead.

export type CageEvent = { kind: 'supplies' } | { kind: 'arrival'; npc: NpcId };

/** Seconds into their day an arrival stands on the hatch rim: the cage has come up and opened (CONFIG.CAGE). */
export const arriveAt = CONFIG.CAGE.riseAt + CONFIG.CAGE.hatch + CONFIG.CAGE.liftSeconds;

/** What the cage brings up on `day`, or null when it stays down. */
export function cageEvent(day: number): CageEvent | null {
  const arrival = CAST.find((d) => d.arrivesOn === day);
  if (arrival) return { kind: 'arrival', npc: arrival.id };
  return day % CONFIG.CAGE.every === 0 ? { kind: 'supplies' } : null;
}
