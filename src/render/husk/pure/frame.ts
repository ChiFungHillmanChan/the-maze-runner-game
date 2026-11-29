// The Husk's frame: the one the mockup, today's husk.ts and the rig's shader share. Metres; the figure stands on y = 0
// facing local -z. Pure numbers, no three.

export type V3 = readonly [number, number, number];

/** The green of every core: the Husk's and the one the story carries (storyProps.ts holds the same). */
export const CORE_COLOR = 0xbfff9a;
/** The core's centre, sunk in the chest's hollow. */
export const CORE_AT: V3 = [0, 1.68, -0.15];
/** The core light hangs above and ahead of the head: it pools on the floor and walls round the Husk, not inside it. */
export const LIGHT_AT: V3 = [0, 2.5, -0.7];
/** Shoulder pivots at ±SH_X, SH_Y; the neck's pivot at NECK_Y; the core's radius. */
export const SH_X = 0.26, SH_Y = 1.97, NECK_Y = 2.12, CORE_R = 0.075;
/** How far a Husk is sunk when it is buried, and how tall it stands. */
export const BURY = 2.7, HUSK_H = 2.6;
/** Metres of surface per texture repeat: Surfaces' sets repeat once per UV metre, so a UV is metres. */
export const TILE_STONE = 0.8, TILE_ROOT = 0.3;
