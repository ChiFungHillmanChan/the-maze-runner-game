import type { World } from '../core/world';
import type { NpcId } from '../people/cast';
import type { Ending, SceneSite } from './beat';
import { exitSites } from './exitStand';
import { MEMORY_PEOPLE, type SceneId } from './ids';

// The old twenty endings' movies (stage 10), retired with their endings (beta stage 01): no ending plays them now. Their
// scenes (scenes/endingsIn, endingsOut) stay as films the dev bench and the shots still take, until the stage that
// films the beta's own endings replaces them. Which scene was whose and the places each is filmed at. Pure.

/** An old ending's number, 1 to 20: only the old movies' ids keep it. */
export type OldEndingNo = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20;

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

/** Old ending `n`'s movie. */
export function movieOf(n: OldEndingNo): MovieId {
  return `end${n}`;
}

/** `ids` with `lead` first when it is among them, the rest in order. */
export function leadFirst(ids: readonly NpcId[], lead: NpcId): NpcId[] {
  return ids.includes(lead) ? [lead, ...ids.filter((id) => id !== lead)] : [...ids];
}

/** The endings filmed at the exit door: the stand's five, the stolen gun's two, and giving it back. */
const AT_EXIT: ReadonlySet<OldEndingNo> = new Set<OldEndingNo>([1, 2, 3, 4, 5, 6, 8, 20]);

const but = (ids: readonly NpcId[], gone: NpcId): NpcId[] => ids.filter((id) => id !== gone);

/** Who walks in ending `n`'s movie, from the exit's roll call; null when it has no crowd. Ending 20's needs no roll. */
function crowdOf(n: OldEndingNo, roll: Ending | undefined): readonly NpcId[] | null {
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
export function movieSite(n: OldEndingNo, world: Pick<World, 'exit'>, cue?: SceneSite, roll?: Ending): SceneSite {
  const crowd = crowdOf(n, roll);
  return { ...(AT_EXIT.has(n) ? exitSites(world.exit) : {}), ...(crowd ? { crowd } : {}), ...cue };
}
