import type { World } from '../core/world';
import type { NpcId } from '../people/cast';
import type { Spot } from '../people/places';
import type { Ending, Pt, SceneSite } from './beat';
import type { EndingsBook } from './book';
import type { EndingNo } from './endings';
import { exitSites } from './exitStand';
import { MEMORY_PEOPLE, type SceneId } from './ids';

// The endings' movies (stage 10): every ending has a short scene, played the first time it is reached and never again
// (the short caption covers the rest). Which scene is whose, whether it plays, and the places it is filmed at. The movie
// decides nothing: the ending is already chosen when it starts. Pure.

/** The twenty movies, in ending order: `end<n>` is ending n's. */
export const MOVIE_IDS = [
  'end1', 'end2', 'end3', 'end4', 'end5', 'end6', 'end7', 'end8', 'end9', 'end10', 'end11', 'end12', 'end13', 'end14', 'end15', 'end16', 'end17',
  'end18', 'end19', 'end20',
] as const satisfies readonly SceneId[];
export type MovieId = (typeof MOVIE_IDS)[number];

/** Each movie's longest length in seconds. */
export const MOVIE_CAP: Readonly<Record<MovieId, number>> = {
  end1: 14, end2: 15, end3: 14, end4: 15, end5: 16, end6: 16, end7: 18, end8: 20, end9: 14, end10: 11, end11: 14,
  end12: 15, end13: 13, end14: 18, end15: 14, end16: 13, end17: 13, end18: 14, end19: 16, end20: 30,
};

/** Ending `n`'s movie. */
export function movieOf(n: EndingNo): MovieId {
  return `end${n}`;
}

/**
 * Whether ending `n`'s movie plays: only the first time (spec 10.1.5), which is while the ending is not in the book,
 * and while the book still owes it (NG-2): the ending is written in as it is reached, before its movie, and a movie cut
 * off by a tab closed or killed has not played.
 */
export function playsMovie(n: EndingNo, book: EndingsBook): boolean {
  const entry = book[n];
  return entry === undefined || entry.movieOwed === true;
}

/** `ids` with `lead` first when it is among them, the rest in order. */
export function leadFirst(ids: readonly NpcId[], lead: NpcId): NpcId[] {
  return ids.includes(lead) ? [lead, ...ids.filter((id) => id !== lead)] : [...ids];
}

/** The endings filmed at the exit door: the stand's five, the stolen gun's two, and giving it back. */
const AT_EXIT: ReadonlySet<EndingNo> = new Set<EndingNo>([1, 2, 3, 4, 5, 6, 8, 20]);

const but = (ids: readonly NpcId[], gone: NpcId): NpcId[] => ids.filter((id) => id !== gone);

/** Who walks in ending `n`'s movie, from the exit's roll call; null when it has no crowd. Ending 20's needs no roll. */
function crowdOf(n: EndingNo, roll: Ending | undefined): readonly NpcId[] | null {
  if (n === 20) return but(MEMORY_PEOPLE, 'hollis');
  if (!roll) return null;
  switch (n) {
    case 1: return leadFirst(roll.out, 'rook');
    case 2: case 8: return [...roll.out];
    case 3: return leadFirst(roll.stayed, 'rook');
    case 4: return but(roll.out, 'hollis');
    default: return null;
  }
}

/**
 * Where ending `n`'s movie is filmed: the defaults below, then `cue` over them.
 *  - 1, 2, 3, 4, 5, 6, 8 and 20: exitSites(world.exit).
 *  - The crowd: 1, leadFirst(roll.out, 'rook'); 2 and 8, roll.out; 3, leadFirst(roll.stayed, 'rook'); 4, roll.out
 *    without 'hollis'; 20, MEMORY_PEOPLE without 'hollis'. With no roll, no crowd (5 and 6 have none).
 *  - Every other n: no defaults.
 */
export function movieSite(n: EndingNo, world: Pick<World, 'exit'>, cue?: SceneSite, roll?: Ending): SceneSite {
  const crowd = crowdOf(n, roll);
  return { ...(AT_EXIT.has(n) ? exitSites(world.exit) : {}), ...(crowd ? { crowd } : {}), ...cue };
}

/** Ending 10 or 11's site: the catching Husk, facing the player; with none, the player's own spot. */
export function catchSite(player: Spot, husk: Pt | null): SceneSite {
  if (!husk) return { site: { x: player.x, z: player.z, yaw: player.yaw } };
  return { site: { x: husk.x, z: husk.z, yaw: Math.atan2(player.x - husk.x, -(player.z - husk.z)) } };
}
