import type { StoryRules, StoryUseKind } from '../story/beat';
import type { Interaction, UseAnchor } from './interact';
import type { PlayerState } from './player';

// Ending 14's climb, the game's side (spec 10.3: "The climb itself is a short playable route that Kit shows you, at one
// fixed place on a wall."). The route, its grip and its words are the story's (story/climbRoute, beats/climb): while
// its rules carry a perch (StoryRules.perch), Game holds the player on it with these, lifts the eye by the perch's
// height in its draw, and lets Use be the route's own offer alone.

/** Where the story's rules hold the player on the wall. */
export type Perch = NonNullable<StoryRules['perch']>;

/** The route's own uses, offered on the wall: a reach for the next mark, and the way down. */
const ON_WALL: ReadonlySet<StoryUseKind> = new Set<StoryUseKind>(['wallReach', 'wallDown']);

/**
 * A Use pressed on the wall with nothing offered (NG-1): what Game hands the story then. It is never shown, so it has
 * no words. The story says what it is: a fumble when the look is on a wrong mark, and nothing on no mark.
 */
export const MISSED_REACH: Interaction = Object.freeze({ kind: 'story', use: 'wallStray', prompt: '', verb: '' });

/** Holds the player on `perch`: there, and upright. The look stays theirs. */
export function holdOnWall(p: PlayerState, perch: Perch): void {
  p.x = perch.x;
  p.z = perch.z;
  p.crouched = false;
}

/**
 * What Use does on the wall: the route's own offer among `anchors` (the mark looked at, or the way down), or nothing.
 * Nothing else is in reach from a wall: not a word with Kit at its foot, and not the ground's own uses.
 */
export function wallTarget(anchors: readonly UseAnchor[]): Interaction | null {
  for (const a of anchors) if (a.target.kind === 'story' && ON_WALL.has(a.target.use)) return a.target;
  return null;
}

/** `anchors` without the route's start: nobody starts up the wall from the truck's seat, or with the gun up. */
export function withoutClimb(anchors: readonly UseAnchor[]): readonly UseAnchor[] {
  return anchors.filter((a) => !(a.target.kind === 'story' && a.target.use === 'climbWall'));
}
