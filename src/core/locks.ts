import { CONFIG } from '../config';
import { CELL_COUNT, EDGE_COUNT, edgeCells, type Walls } from './grid';
import type { Layout } from './layout';
import { astar, bfsDistances } from './pathfind';
import { rngFor } from './rng';
import { inSealed } from './sealed';
import { SECTORS, SECTOR_OF_CELL, isYard } from './sectors';
// shiftWalls.ts imports planLocks back: the cycle is call-time only, as neither module uses the other as it loads.
import { wallsForState, type PlanParts } from './shiftWalls';

/**
 * A border passage (C1): an edge open in the base maze between cells of two neighbouring zones, which a night may lock.
 * A lock rises out of the floor across it with wave 1 and holds until the next nightfall.
 */
export interface Passage {
  edge: number;
  /** The zones of its two cells, lower first. */
  zones: readonly [number, number];
}

const ZONES = SECTORS.length;

/** Border b runs between zone b and the next zone clockwise, so the six borders are 0..5 like the zones. */
const borderOf = ({ zones: [lo, hi] }: Passage): number => (hi - lo === 1 ? lo : hi);

/**
 * The edges a night may lock, in edge order: open in the base maze, between cells of two neighbouring zones, and with
 * neither cell in the Yard, the sealed block, a vault or a shift wall's 2 × 2 block. That keeps a lock off the gates,
 * the doors and every wall that moves.
 */
export function borderPassages(parts: Pick<Layout, 'base' | 'shiftWalls' | 'vaults'>): Passage[] {
  const barred = new Uint8Array(CELL_COUNT);
  for (const v of parts.vaults) barred[v.cell] = 1;
  // A shift wall's two edges span the whole 2 × 2 block round its pivot.
  for (const sw of parts.shiftWalls) for (const e of sw.edges) for (const c of edgeCells(e)) barred[c] = 1;
  const out: Passage[] = [];
  for (let e = 0; e < EDGE_COUNT; e++) {
    if (parts.base.walls[e] !== 0) continue;
    const [a, b] = edgeCells(e);
    if (isYard(a) || isYard(b) || barred[a] || barred[b] || inSealed(parts.base.sealed, a) || inSealed(parts.base.sealed, b)) continue;
    const za = SECTOR_OF_CELL[a], zb = SECTOR_OF_CELL[b];
    const gap = (zb - za + ZONES) % ZONES;
    if (gap !== 1 && gap !== ZONES - 1) continue; // the same zone, or (never at this grid) two zones apart
    out.push({ edge: e, zones: za < zb ? [za, zb] : [zb, za] });
  }
  return out;
}

/** True when the lock's two cells are `steps` or more apart in `walls`, or not joined at all: a BFS cut off short of it. */
const farApart = (walls: Walls, [a, b]: [number, number], steps: number): boolean =>
  bfsDistances(walls, [a], steps - 1)[b] < 0;

/**
 * Night `night`'s locks (C1): LOCKS.min to LOCKS.max border passages on distinct borders, drawn from
 * rngFor(seed, 'locks', night) and fitted round the night's three wave states (`states`, wave 1 first), which they never
 * change. A draw is kept when each lock forces a detour of LOCKS.minDetour or more cells in the day state that follows
 * (states[2]), and every non-vault cell stays reachable in all three states with the draw's locks shut and the core door
 * open. Each count n of locks, from the number wanted down to 1, gets LOCKS.tries draws; `fallback` is set when the
 * kept draw has fewer locks than wanted, or none was kept.
 */
export function planLocks(
  seed: number, night: number, parts: PlanParts, states: readonly Uint8Array[],
): { edges: number[]; fallback: boolean } {
  const { min, max, tries, minDetour } = CONFIG.LOCKS;
  const byBorder: Passage[][] = SECTORS.map(() => []);
  for (const p of parts.passages) byBorder[borderOf(p)].push(p);
  // Every border has passages in any maze at this grid; one without is left out rather than drawn empty.
  const borders = SECTORS.map((s) => s.id).filter((b) => byBorder[b].length > 0);
  const rng = rngFor(seed, 'locks', night);
  const want = min + rng.int(max - min + 1);
  const withLocks = (state: Uint8Array, locks: number[]): Walls =>
    wallsForState(parts, state, { gatesClosed: false, openVaults: [], coreDoorOpen: true, locks });
  for (let n = Math.min(want, borders.length); n >= 1; n--) {
    for (let attempt = 0; attempt < tries; attempt++) {
      const edges = rng.shuffle([...borders]).slice(0, n).map((b) => rng.pick(byBorder[b]).edge);
      const ends = edges.map(edgeCells);
      // The cheap test first: a BFS cut off at minDetour in the day state that follows.
      const day = withLocks(states[states.length - 1], edges);
      if (!ends.every((cells) => farApart(day, cells, minDetour))) continue;
      // Every wave state is all-reachable before locks: rollWave checks each state it rolls, and a fallback repeats the
      // state before it, back to the base maze, which is connected but for its dead-end vaults. So the locks cut nothing
      // off exactly when each one's two cells stay joined with all of them shut.
      const walls = [...states.slice(0, -1).map((st) => withLocks(st, edges)), day];
      const joined = walls.every((w) => ends.every(([a, b]) => astar(w, a, b, CELL_COUNT) !== null));
      if (joined) return { edges: edges.sort((x, y) => x - y), fallback: n < want };
    }
  }
  return { edges: [], fallback: true };
}
