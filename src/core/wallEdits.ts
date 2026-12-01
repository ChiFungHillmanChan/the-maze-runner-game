import { DIRS, type Dir, type Walls } from './grid';

// The world's edits over the walls (beta stage 08): what the dev's fixes and failures, and the door tool, do to the maze
// for a while. Edges forced open (a 03:00 hole, a door-tool door), edges forced shut (a sealed shortcut), and sides of
// the outer wall open (a hole or a door to the grey zone: the outer wall is no edge of the grid). wallsForState applies
// them last, so wallsAt (the Husks' paths, the story's walls, the map) and the player's boxes (game/collision) agree.
// They are never written into `world.fixed`: the night plans read that on demand, and a rollback plans the same walls.

export interface WallEdits {
  /** Edges open whatever else stands on them. */
  readonly open: readonly number[];
  /** Edges shut, unless also open. */
  readonly closed: readonly number[];
  /** Sides of the outer wall open: `sideKey(cell, dir)`. */
  readonly sides: readonly number[];
}

export const NO_EDITS: WallEdits = Object.freeze({ open: Object.freeze([]), closed: Object.freeze([]), sides: Object.freeze([]) });

/** A side of a cell as one number: the cell × 4 plus the side's place in DIRS. */
export const sideKey = (cell: number, dir: Dir): number => cell * 4 + DIRS.indexOf(dir);
/** The cell and the side of a sideKey. */
export const sideOf = (key: number): { cell: number; dir: Dir } => ({ cell: Math.floor(key / 4), dir: DIRS[key % 4] });

/** Whether `e` holds nothing. */
export const noEdits = (e: WallEdits | undefined): boolean => !e || (e.open.length === 0 && e.closed.length === 0 && e.sides.length === 0);

/** Writes `e` into `walls`: the shut edges, then the open ones over them. */
export function applyEdits(walls: Walls, e: WallEdits | undefined): Walls {
  if (!e) return walls;
  for (const x of e.closed) walls[x] = 1;
  for (const x of e.open) walls[x] = 0;
  return walls;
}

/** The edits as sets, for a query that asks of one edge or side at a time. */
export interface EditSets {
  open: ReadonlySet<number>;
  closed: ReadonlySet<number>;
  sides: ReadonlySet<number>;
}

const setsOf = new WeakMap<WallEdits, EditSets>();

/** `e`'s sets, made once per edits object (an edits object is never changed once made). */
export function editSets(e: WallEdits): EditSets {
  let s = setsOf.get(e);
  if (!s) setsOf.set(e, (s = { open: new Set(e.open), closed: new Set(e.closed), sides: new Set(e.sides) }));
  return s;
}

/** Whether two edits say the same (in order): a run system sets new edits only when they change. */
export function sameEdits(a: WallEdits | undefined, b: WallEdits | undefined): boolean {
  const x = a ?? NO_EDITS, y = b ?? NO_EDITS;
  const eq = (p: readonly number[], q: readonly number[]): boolean => p.length === q.length && p.every((v, i) => v === q[i]);
  return eq(x.open, y.open) && eq(x.closed, y.closed) && eq(x.sides, y.sides);
}
