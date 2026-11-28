import type { SetSpec } from './pbr';

// The ground's texture sets, by name: dirt, soil, bark, the paths' edge and the yard's grass mask.
// SETS (sets.ts) takes every family's sets. A name is a plain word, in one family only. Pure: no three.js, no DOM, no
// clock, no Math.random.

export const GROUND_SETS: Readonly<Record<string, SetSpec>> = {};
