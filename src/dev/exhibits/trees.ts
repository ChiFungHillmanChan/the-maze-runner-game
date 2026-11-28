import { TREES } from '../../core/baseLayout';
import { FELL_ORDER } from '../../people/duties';
import { buildForest, treeKind } from '../../render/base/trees';
import type { Exhibit } from '../exhibit';

// The forest (Task 8) at its own place in the north-west, the first FELLED trees of FELL_ORDER felled, seen from the
// yard's middle 1.7 m up, looking north-west at the trees. Built on the session's texture sets as the exhibit is built,
// never at import. `forestView` is the same forest from another eye: the trees-cards, trees-trunk and trees-stump
// close-ups.

/** How many trees of FELL_ORDER the exhibits fell: their stumps stand nearest the yard. */
export const FELLED = 6;

/** The forest, FELLED trees felled, seen from `eye` looking at `target`. */
export function forestView(name: string, eye: readonly [number, number, number], target: readonly [number, number, number]): Exhibit {
  return {
    name, eye, target,
    build() {
      const forest = buildForest();
      forest.fell(FELLED);
      return forest;
    },
  };
}

/** The standing tree of `kind` nearest the yard's middle, and the way from it to the yard (a unit vector in x and z). */
export function edgeTree(kind: 'pine' | 'broadleaf'): { x: number; z: number; r: number; out: readonly [number, number] } {
  const down = new Set(FELL_ORDER.slice(0, FELLED));
  let best = -1;
  TREES.forEach((t, i) => {
    if (down.has(i) || treeKind(i) !== kind) return;
    if (best < 0 || Math.hypot(t.x, t.z) < Math.hypot(TREES[best].x, TREES[best].z)) best = i;
  });
  const t = TREES[best], d = Math.hypot(t.x, t.z);
  return { x: t.x, z: t.z, r: t.r, out: [-t.x / d, -t.z / d] };
}

export default forestView('trees', [0, 1.7, 0], [-20, 5.5, -20]);
