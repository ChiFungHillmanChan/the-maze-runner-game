// The garden the maze grew from (spec 10.3, "Ending 14 and the garden"): what ending 14's movie shows from the wall's
// top. A plan only: the top view is drawn from it as one prop (render/deepProps), off the grid, and the live maze is
// never drawn from above. Fixed, the same in every world. Pure: no three, no DOM, no randomness.

/** A rectangle on the ground, in the garden's local metres: x0 < x1 and z0 < z1. */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface GardenPlan {
  /** The square's side, in metres: the plan lies within ±size / 2 of its centre. */
  size: 36;
  hedges: readonly Rect[];
  beds: readonly Rect[];
  /** The way in: the gap in the middle of the outer hedge's south side (+z). */
  gate: Rect;
  tree: { x: 0; z: 0; r: number };
}

/** A hedge's thickness, and the width of a gap in one (the gate's, and each inner ring's). */
const THICK = 1;
const GAP = 3;

type Side = 'N' | 'E' | 'S' | 'W';

/**
 * A square ring of hedge whose outer edge is `half` m from the centre, with one gap GAP wide on `side`, centred `at` m
 * along it. N and S run the whole width and E and W fill between them, so no two pieces overlap.
 */
function ring(half: number, side: Side, at: number): { hedges: Rect[]; gap: Rect } {
  const inner = half - THICK;
  const whole: Record<Side, Rect> = {
    N: { x0: -half, z0: -half, x1: half, z1: -inner },
    S: { x0: -half, z0: inner, x1: half, z1: half },
    W: { x0: -half, z0: -inner, x1: -inner, z1: inner },
    E: { x0: inner, z0: -inner, x1: half, z1: inner },
  };
  const hedges: Rect[] = [];
  let gap = whole[side];
  for (const s of ['N', 'E', 'S', 'W'] as const) {
    const r = whole[s];
    if (s !== side) {
      hedges.push(r);
      continue;
    }
    const a = at - GAP / 2, b = at + GAP / 2;
    if (s === 'N' || s === 'S') {
      gap = { ...r, x0: a, x1: b };
      if (a > r.x0) hedges.push({ ...r, x1: a });
      if (b < r.x1) hedges.push({ ...r, x0: b });
    } else {
      gap = { ...r, z0: a, z1: b };
      if (a > r.z0) hedges.push({ ...r, z1: a });
      if (b < r.z1) hedges.push({ ...r, z0: b });
    }
  }
  return { hedges, gap };
}

const SIZE = 36;
/** The outer hedge, with the gate in the middle of its south side. */
const OUTER = ring(SIZE / 2, 'S', 0);
/**
 * Two rings inside it, set so the path winds: in at the south gate, round to the first ring's gap in the north, back
 * round to the second's in the south, west of the middle, and so to the tree. The straight line from the gate to the
 * tree runs through both rings.
 */
const RINGS = [ring(12, 'N', 0), ring(6, 'S', -3)];

/** A bed mirrored across the garden's north-south line. */
const pair = (r: Rect): Rect[] => [r, { x0: -r.x1, z0: r.z0, x1: -r.x0, z1: r.z1 }];

const PLAN: GardenPlan = Object.freeze({
  size: SIZE,
  hedges: Object.freeze([...OUTER.hedges, ...RINGS.flatMap((r) => r.hedges)].map((r) => Object.freeze(r))),
  /** Six beds: one in each corner of the outer walk, and a long one down the middle walk's east and west sides. */
  beds: Object.freeze([
    ...pair({ x0: 13.5, z0: 13.5, x1: 15.5, z1: 15.5 }),
    ...pair({ x0: 13.5, z0: -15.5, x1: 15.5, z1: -13.5 }),
    ...pair({ x0: 7.5, z0: -4, x1: 9.5, z1: 4 }),
  ].map((r) => Object.freeze(r))),
  gate: Object.freeze(OUTER.gap),
  tree: Object.freeze({ x: 0, z: 0, r: 2 } as const),
});

/** The garden the maze grew from (ending 14's top view), in local metres round its centre: 36 m square. */
export function gardenPlan(): GardenPlan {
  return PLAN;
}
