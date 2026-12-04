// Co-Developer's editor night (beta spec §17.12, beta stage 12): one night of edit rights, seen top down. The grid is
// the sealed zone's corner by the `// TODO` cell: its bottom row is the outer wall, and the `// TODO` cell's stretch of
// it is where an exit may go. Two tools (wall, door), undo, and Done, which needs you seated (the editor is open only
// while you sit at the desk) and an exit: a door in the outer wall's `// TODO` stretch. Any shape. Pure.

export const ED_W = 9;
export const ED_H = 7;
/** The columns of the bottom row (the outer wall) that are the `// TODO` cell's stretch. */
export const TODO_COLS: readonly number[] = Object.freeze([3, 4, 5]);

export type EdTile = 'floor' | 'wall' | 'door';
export type EdTool = 'wall' | 'door';

export interface EdPlaced {
  /** The tile's index, row-major (y * ED_W + x). */
  i: number;
  /** What it was before, for undo. */
  was: EdTile;
}

export interface EditorState {
  tiles: EdTile[];
  /** Every placement, oldest first: undo takes the last back. */
  placed: EdPlaced[];
  tool: EdTool;
}

export const edIndex = (x: number, y: number): number => y * ED_W + x;
/** The outer wall: the bottom row. */
export const isOuter = (i: number): boolean => Math.floor(i / ED_W) === ED_H - 1;
/** A tile of the outer wall's `// TODO` stretch. */
export const isTodo = (i: number): boolean => isOuter(i) && TODO_COLS.includes(i % ED_W);

/** The corner as it stands: the outer wall along the bottom, a wall up the left edge, the zone's floor. */
export function newEditor(): EditorState {
  const tiles: EdTile[] = Array.from({ length: ED_W * ED_H }, (_, i) => (isOuter(i) || i % ED_W === 0 ? 'wall' : 'floor'));
  return { tiles, placed: [], tool: 'wall' };
}

/**
 * The tool on tile `i`: a wall on floor (a wall placed again is taken away), a door only in a wall (a door placed again
 * is a wall again). Anything else does nothing. True when it changed.
 */
export function place(s: EditorState, i: number): boolean {
  if (i < 0 || i >= s.tiles.length) return false;
  const was = s.tiles[i]!;
  let to: EdTile | null = null;
  if (s.tool === 'wall') to = was === 'floor' ? 'wall' : was === 'wall' && s.placed.some((p) => p.i === i) ? 'floor' : null;
  else to = was === 'wall' ? 'door' : was === 'door' ? 'wall' : null;
  if (to === null) return false;
  s.tiles[i] = to;
  s.placed.push({ i, was });
  return true;
}

/** Undo: the last placement taken back. False with none. */
export function undo(s: EditorState): boolean {
  const p = s.placed.pop();
  if (!p) return false;
  s.tiles[p.i] = p.was;
  return true;
}

/** Whether there is an exit: a door in the `// TODO` stretch of the outer wall. */
export const hasExit = (s: EditorState): boolean => s.tiles.some((t, i) => t === 'door' && isTodo(i));

/** Done: true when it may be pressed now (seated, with an exit). */
export const canFinish = (s: EditorState, seated: boolean): boolean => seated && hasExit(s);
