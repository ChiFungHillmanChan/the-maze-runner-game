import type { SetSpec } from './pbr';

// The buildings' texture sets, by name: masonry, plaster, timber, roof tile and thatch.
// SETS (sets.ts) takes every family's sets. A name is a plain word, in one family only. Pure: no three.js, no DOM, no
// clock, no Math.random.

export const BUILDING_SETS: Readonly<Record<string, SetSpec>> = {};
