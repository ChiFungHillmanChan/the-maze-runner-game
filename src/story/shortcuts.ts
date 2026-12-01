import { CELL_COUNT, DIRS, EDGE_COUNT, edgeBetween, edgeCells, neighbor } from '../core/grid';
import { inSealed } from '../core/sealed';
import { isYard } from '../core/sectors';
import type { World } from '../core/world';

// Shortcuts (beta spec §3.2, P3): an opening the player takes that saves a long way round. The dev seals one taken three
// times in a day (story/patches P3: `FIXED  {zone} shortcut too easy. Sealed.`). Only an edge with a way round made of
// edges that are always open can be one, so a seal never cuts a cell off: whatever crossed it can go round, on edges
// no shift wall, gate, door or lock ever shuts. Pure; memoised per world.

/** A shortcut saves at least this many steps: its way round is this long or more. */
export const SHORTCUT_MIN = 8;
/** And the way round is found within this many steps, or the opening is the only way through (never sealed). */
export const SHORTCUT_REACH = 40;

interface Perm {
  /** 1 where an edge is open now and always: no fixed wall, no shift wall's edge, no gate, door or lock. */
  open: Uint8Array;
  /** 1 where a cell can hold a shortcut's end: not the Yard, the sealed zone or a vault. */
  cell: Uint8Array;
  /** Edge → shortcut, under one seal list (the key's tail). */
  memo: Map<string, boolean>;
}

const byWorld = new WeakMap<World, Perm>();

function permOf(world: World): Perm {
  let p = byWorld.get(world);
  if (p) return p;
  const open = new Uint8Array(EDGE_COUNT);
  for (let e = 0; e < EDGE_COUNT; e++) open[e] = world.fixed[e] === 1 ? 0 : 1;
  const shut = (e: number): void => {
    if (e >= 0) open[e] = 0;
  };
  for (const sw of world.shiftWalls) sw.edges.forEach(shut);
  Object.values(world.base.gateEdges).forEach(shut);
  for (const v of world.vaults) shut(v.door);
  shut(world.base.sealed.door);
  for (const ps of world.passages) shut(ps.edge);
  const cell = new Uint8Array(CELL_COUNT);
  const vaults = new Set(world.vaults.map((v) => v.cell));
  for (let c = 0; c < CELL_COUNT; c++) cell[c] = isYard(c) || inSealed(world.base.sealed, c) || vaults.has(c) ? 0 : 1;
  byWorld.set(world, (p = { open, cell, memo: new Map() }));
  return p;
}

/** Steps from `a` to `b` on the always-open edges but `skip` and the seals, up to SHORTCUT_REACH; -1 past it. */
function wayRound(p: Perm, a: number, b: number, skip: number, sealed: ReadonlySet<number>): number {
  const dist = new Map<number, number>([[a, 0]]);
  let frontier = [a];
  for (let d = 1; d <= SHORTCUT_REACH && frontier.length > 0; d++) {
    const next: number[] = [];
    for (const c of frontier) {
      for (const dir of DIRS) {
        const n = neighbor(c, dir);
        if (n < 0 || dist.has(n)) continue;
        const e = edgeBetween(c, n);
        if (e === skip || p.open[e] === 0 || sealed.has(e)) continue;
        if (n === b) return d;
        dist.set(n, d);
        next.push(n);
      }
    }
    frontier = next;
  }
  return -1;
}

/**
 * Whether edge `e` is a shortcut with `sealed` already sealed: always open, both its cells out of the Yard, the sealed
 * zone and the vaults, and a way round it of SHORTCUT_MIN..SHORTCUT_REACH steps on always-open edges, none sealed.
 */
export function isShortcut(world: World, sealed: readonly number[], e: number): boolean {
  if (!Number.isInteger(e) || e < 0 || e >= EDGE_COUNT) return false;
  const p = permOf(world);
  if (p.open[e] === 0 || sealed.includes(e)) return false;
  const [a, b] = edgeCells(e);
  if (p.cell[a] === 0 || p.cell[b] === 0) return false;
  const key = `${e}|${sealed.join(',')}`;
  let known = p.memo.get(key);
  if (known === undefined) {
    const d = wayRound(p, a, b, e, new Set(sealed));
    p.memo.set(key, (known = d >= SHORTCUT_MIN));
  }
  return known;
}

/** The edge between two cells a step apart, else -1: what a step from `from` to `to` crossed. */
export function crossed(from: number, to: number): number {
  if (from < 0 || to < 0 || from === to) return -1;
  for (const d of DIRS) if (neighbor(from, d) === to) return edgeBetween(from, to);
  return -1;
}
