import { composeBase } from '../../render/base/compose';
import type { Exhibit } from '../exhibit';

// The whole base in look C (Task 11), composeBase and nothing else, on the session's texture sets: from the spawn
// (core/baseLayout's SPAWN, 1.7 m up), turned west to see the cookhouse on the left and the forest on the right, the west
// cross path running between them to the gate. Not here: the maze's walls, the bell, what moves at the hatch, the crops,
// the goats, the people, and the campfire's light (base.ts's, Task 13). fireside.ts is the same from the fire.

/** The base seen from `eye`, looking at `target`: the exhibit `name`. */
export const baseView = (name: string, eye: Exhibit['eye'], target: Exhibit['target']): Exhibit =>
  ({ name, eye, target, build: () => composeBase() });

export default baseView('whole', [0, 1.7, 6], [-20, 2.6, 2]);
