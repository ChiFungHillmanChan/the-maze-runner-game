import type { NpcId } from '../people/cast';

// The gun at the exit (stage 6, spec 8): twenty bullets, and what a shot can hit. Pure. Task 1 lays the shapes the
// exit's beats and HUD code against; the aiming (aimRay, aimAt, aimLabel) fills in beside them.

/** The bullets the gun holds: one for each Husk. */
export const GUN_BULLETS = 20;
/** How far a shot carries, in metres. */
export const GUN_RANGE = 20;

/** Something a shot can hit: a Husk standing at the exit, or one of the people behind you. */
export type ShotTarget =
  | { kind: 'husk'; id: number; x: number; z: number; size: number }
  | { kind: 'person'; id: NpcId; x: number; z: number };
