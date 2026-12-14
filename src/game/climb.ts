import type { TimePoint } from '../core/clock';
import type { Layout } from '../core/layout';
import { shiftPoseAt } from '../core/timeline';
import type { StoryRules, StoryUseKind } from '../story/beat';
import { rideOf, stepTop } from '../story/tops';
import type { Interaction, UseAnchor } from './interact';
import type { PlayerState } from './player';

// Ending 14's climb, the game's side (spec 10.3: "The climb itself is a short playable route that Kit shows you, at one
// fixed place on a wall."). The route, its grip and its words are the story's (story/climbRoute, beats/climb): while
// its rules carry a perch (StoryRules.perch), Game holds the player on it with these, lifts the eye by the perch's
// height in its draw, and lets Use be the route's own offer alone.

/** Where the story's rules hold the player on the wall. */
export type Perch = NonNullable<StoryRules['perch']>;

/** The route's own uses, offered on the wall: a reach for the next mark, and the way down. */
// S20: a set piece's pad up at the tops has its own Use (the floating wall's note, the desk), weighed by priority.
const ON_WALL: ReadonlySet<StoryUseKind> = new Set<StoryUseKind>(['wallReach', 'wallDown', 'topSit', 'topStand', 'pieceNote', 'pieceDesk']);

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
  let best: UseAnchor | null = null;
  for (const a of anchors) if (a.target.kind === 'story' && ON_WALL.has(a.target.use) && (!best || a.priority > best.priority)) best = a;
  return best?.target ?? null;
}

/** `anchors` without the route's start: nobody starts up the wall from the truck's seat, or with the gun up. */
export function withoutClimb(anchors: readonly UseAnchor[]): readonly UseAnchor[] {
  return anchors.filter((a) => !(a.target.kind === 'story' && a.target.use === 'climbWall'));
}

// ---- beta stage 05: the wall tops (story/tops) ----

/** The story's hold on a top: the feet's height, sitting, and what the tops are built from. */
export type TopRule = NonNullable<StoryRules['top']>;

/** How far up the story holds the player's feet now: on a face (perch) or a top; 0 on the ground. */
export const liftOf = (rules: Readonly<StoryRules>): number => rules.perch?.y ?? rules.top?.y ?? 0;

/** The eye over the feet while sitting on a top: legs over the edge. */
export const SIT_EYE = 1.0;
/** The eye over the feet the story's rules leave: a sitter's lower, any other the walker's (or crouched) `eye`. */
export const eyeOver = (rules: Readonly<StoryRules>, eye: number): number => (rules.top?.sit ? Math.min(eye, SIT_EYE) : eye);

/** Up this high, nothing on the ground reaches you: the Husks wait at the foot (§9.4). */
export const UP_SAFE = 2.5;

/**
 * The walk on the tops, each step: a shift wall under you carries you by its move since the last step (§9.4), then you
 * are put back on the tops of your height (story/tops stepTop). `reset` when off the tops, so a new ascent rides nothing.
 */
export class TopWalk {
  private last: Float32Array | null = null;
  private readonly ride = { x: 0, z: 0 };

  /** Returns just the support's translation this tick, without the walk or edge correction. */
  step(p: { x: number; z: number }, top: TopRule, layout: Layout, tp: TimePoint): Readonly<{ x: number; z: number }> {
    const pose = shiftPoseAt(layout, tp), world = { layout, pose, raised: top.raised, pads: top.pads };
    if (this.last) {
      rideOf(world, p.x, p.z, top.y, this.last, pose, this.ride);
      p.x += this.ride.x;
      p.z += this.ride.z;
    } else this.ride.x = this.ride.z = 0;
    this.last = pose;
    stepTop(world, p, top.y);
    return this.ride;
  }

  reset(): void {
    this.last = null;
  }
}
