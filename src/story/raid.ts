import { BASE_BREAKABLES, lookOf, type Flags } from '../people/breakables';

// The base raid (beta spec §7.1): on a night the 03:00 build breaks the base north wall, Husks come in through the hole and
// smash fences and gates, ignoring everyone, and leave at 05:00. Stage 08 opens the hole and starts it (HuskSystem.raid);
// this is what they go for, and in what order. Pure.

/** The kinds a raid smashes (§7.1: "fences and gates"): never a house, the wreck or a root wall. */
export const RAID_KINDS: readonly string[] = ['gate', 'fence'];

/** One piece a raid goes for: its id and where a Husk stands to smash it (the piece's own break spot). */
export interface RaidTarget {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}

/** The base's fences and gates still whole by `flags`, in BASE_BREAKABLES order (the pen's gate first, then its fences). */
export function raidTargets(flags: Flags): RaidTarget[] {
  return BASE_BREAKABLES.filter((b) => RAID_KINDS.includes(b.kind) && lookOf(flags, b.id) === 'intact').map((b) => ({ id: b.id, x: b.spot.x, z: b.spot.z }));
}
