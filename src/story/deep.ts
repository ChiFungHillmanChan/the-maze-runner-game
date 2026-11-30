import type { Spot } from '../people/places';

// What the deep's beats share (stage 10): the burrow, the heart and Hollis's walk are four beats' work, and this is the
// little they must tell each other. It lives only in the beats (made once in makeBeats), never in a save. Pure.

/** What the deep beats share (one object, made in makeBeats): where a followed Husk sank, and whether Hollis is with you. */
export interface DeepState {
  /** With 13 in the book, where the last Husk you followed home sank: 'Go down after it' stands there for `left` s. */
  sunk: { x: number; z: number; left: number } | null;
  withHollis: boolean;
  /** The player is below (isBelow), as the burrow beat saw it this step. */
  below: boolean;
  /**
   * The stolen-gun line's flight has only a Husk's home for a way on (the gun line's beat, each step): its one night is
   * held, so the Husks keep walking home at the hold mark, where a held night otherwise stops them (story/homing).
   */
  followHeld: boolean;
}

export function newDeep(): DeepState {
  return { sunk: null, withHollis: false, below: false, followHeld: false };
}

/** Where the garden's top view is drawn (ending 14's movie): off the grid, east, far from the burrow. */
export const GARDEN_SPOT: Spot = Object.freeze({ x: 1000, z: 0, yaw: 0 });
