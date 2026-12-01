import { CONFIG } from '../config';
import { cellCenter } from '../core/grid';
import type { Pad } from './tops';

// Stacking (beta spec §9.2): logs (and later crates and mementos) piled on one cell, 0.5 m each. Never tall enough: 50
// items make 25 m and the walls are 30 m. Placing the 50th crashes the game (Not Responding, §12) unless the cap is
// already in (P12, "for this seed forever"), when the 50th is refused. Pure: the climb beat keeps the stacks in the save.

export const STACK = Object.freeze({
  /** Each item's height. */
  item: 0.5,
  /** The item that crashes the game, or that the cap refuses. */
  crash: 50,
  /** A stack is climbed from this many items (3 m): under it you cannot reach its top. */
  climbable: 6,
  /** A stack's top is a pad this far either side of its centre. */
  half: 0.5,
  /** At most this many stacks are kept: the oldest goes first. */
  kept: 24,
});

export interface Stack {
  cell: number;
  n: number;
}

export const stackHeight = (n: number): number => n * STACK.item;

/**
 * An item placed on `cell`: on its stack, or a new one. `placed` with the count now; `crash` for the 50th with no
 * cap (the stack is left as it was: the game crashes); with the cap the 50th stands and `full` refuses the 51st.
 */
export function placeItem(stacks: Stack[], cell: number, capped: boolean): { result: 'placed' | 'crash' | 'full'; n: number } {
  let s = stacks.find((k) => k.cell === cell);
  const next = (s?.n ?? 0) + 1;
  if (next === STACK.crash && !capped) return { result: 'crash', n: s?.n ?? 0 };
  if (next > STACK.crash) return { result: 'full', n: s?.n ?? 0 };
  if (!s) {
    s = { cell, n: 0 };
    stacks.push(s);
    if (stacks.length > STACK.kept) stacks.shift();
  }
  s.n = next;
  return { result: 'placed', n: next };
}

/** Where a stack stands: on its cell's centre. */
export const stackAt = (s: Stack): { x: number; z: number } => cellCenter(s.cell);

/** A stack's top as a pad of the tops (story/tops). */
export function stackPad(s: Stack): Pad {
  const at = stackAt(s);
  return { id: `k${s.cell}`, x: at.x, z: at.z, half: STACK.half, y: stackHeight(s.n), cell: s.cell };
}

/** Whether (x, z) is within reach of the stack's side (to climb it): within a step of its foot. */
export function nearStack(s: Stack, x: number, z: number): boolean {
  const at = stackAt(s);
  return Math.hypot(x - at.x, z - at.z) <= STACK.half + 1.2 && Math.hypot(x - at.x, z - at.z) >= STACK.half * 0.5;
}

/** The highest a stack can stand, under the cap: short of the wall by this much. */
export const STACK_SHORT = CONFIG.WALL_H - stackHeight(STACK.crash);
