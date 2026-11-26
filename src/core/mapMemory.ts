import { CONFIG } from '../config';
import type { Phase } from './clock';
import { CELL_COUNT, DIRS, N, canPass, cellCenter, cellIdx, cellXY, edgeCells, neighbor, worldToCell, type Dir, type Walls } from './grid';
import { planThrough, type Layout } from './layout';
import { segmentClear } from './los';
import { sectorOfCell } from './sectors';
import { wallsForState } from './shiftWalls';

/** The night whose waves produce state k: the one planThrough must reach before states[k] is read. */
const nightOfState = (k: number): number => Math.ceil(k / CONFIG.WAVE_TIMES.length);

/** How far the player takes in cells: far by day and dawn, short at dusk and night unless the lantern is lit. */
export function viewRange(phase: Phase, lanternOn: boolean): number {
  if (phase === 'day' || phase === 'dawn') return CONFIG.SIGHT_DAY;
  return lanternOn ? CONFIG.LANTERN_RANGE : CONFIG.SIGHT_DARK;
}

/** Cells whose centre lies within `range` metres of (x, z) with a clear line of sight to it. */
export function visibleCells(walls: Walls, x: number, z: number, range: number): number[] {
  const out: number[] = [];
  const here = worldToCell(x, z);
  if (here < 0) return out;
  const [hx, hy] = cellXY(here);
  const reach = Math.ceil(range / CONFIG.CELL);
  for (let cy = Math.max(0, hy - reach); cy <= Math.min(N - 1, hy + reach); cy++) {
    for (let cx = Math.max(0, hx - reach); cx <= Math.min(N - 1, hx + reach); cx++) {
      const c = cellIdx(cx, cy);
      const p = cellCenter(c);
      if (Math.hypot(p.x - x, p.z - z) <= range && segmentClear(walls, x, z, p.x, p.z)) out.push(c);
    }
  }
  return out;
}

/** One wall of a seen cell, as the map should draw it. */
export interface KnownWall {
  cell: number;
  side: Dir;
  /** The cell's walls may have moved since it was last seen. */
  stale: boolean;
}

const staleCache = new WeakMap<Layout, Uint8Array[]>();

/**
 * Per state index k, 1 for every cell that wave k may have changed (ruling R5): the cells of the sectors that
 * shifted at k, plus the cells of both edges of every shift wall whose state changed at k. The second set
 * matters because a shift wall can straddle a sector boundary. The cached masks grow as `L.states` does.
 */
function staleMasks(L: Layout): Uint8Array[] {
  let masks = staleCache.get(L);
  if (!masks) staleCache.set(L, (masks = [new Uint8Array(CELL_COUNT)]));
  for (let k = masks.length; k < L.states.length; k++) {
    const mask = new Uint8Array(CELL_COUNT);
    const sectors = L.shiftedSectors[k];
    for (let c = 0; c < CELL_COUNT; c++) if (sectors.includes(sectorOfCell(c))) mask[c] = 1;
    for (const sw of L.shiftWalls) {
      if (L.states[k][sw.id] === L.states[k - 1][sw.id]) continue;
      for (const e of sw.edges) for (const c of edgeCells(e)) mask[c] = 1;
    }
    masks.push(mask);
  }
  return masks;
}

const wallsCache = new WeakMap<Layout, Walls[]>();

/** The walls of state k as the map knows them: gates drawn open, vault doors and the core door drawn shut. */
function mapWallsAt(L: Layout, k: number): Walls {
  planThrough(L, nightOfState(k));
  let byState = wallsCache.get(L);
  if (!byState) wallsCache.set(L, (byState = []));
  return (byState[k] ??= wallsForState(L, L.states[k], { gatesClosed: false, openVaults: [], coreDoorOpen: false }));
}

/** What the player has seen of the maze, and when: the state index each cell was last seen at. */
export class MapMemory {
  /** Per cell, the state index it was last seen at; -1 = never. */
  readonly seen = new Int32Array(CELL_COUNT).fill(-1);

  /** `saved` is a previous toJSON(). Anything that is not a whole state index of 0 or more reads as never seen. */
  constructor(saved?: number[]) {
    if (saved?.length !== CELL_COUNT) return;
    saved.forEach((k, c) => {
      if (Number.isInteger(k) && k >= 0) this.seen[c] = k;
    });
  }

  markSeen(cells: number[], stateIndex: number): void {
    for (const c of cells) this.seen[c] = stateIndex;
  }

  /** True when some wave after the cell was last seen, up to `currentIndex`, may have moved its walls. */
  isStale(world: Layout, cell: number, currentIndex: number): boolean {
    const from = this.seen[cell];
    if (from < 0) return false;
    planThrough(world, nightOfState(currentIndex));
    const masks = staleMasks(world);
    for (let k = from + 1; k <= currentIndex; k++) if (masks[k][cell]) return true;
    return false;
  }

  /** The cell's walls as they stood when it was last seen (the outer boundary counts). Nothing for an unseen cell. */
  wallsAsSeen(world: Layout, cell: number): Record<Dir, boolean> {
    const k = this.seen[cell];
    if (k < 0) return { N: false, E: false, S: false, W: false };
    const walls = mapWallsAt(world, k);
    return { N: !canPass(walls, cell, 'N'), E: !canPass(walls, cell, 'E'), S: !canPass(walls, cell, 'S'), W: !canPass(walls, cell, 'W') };
  }

  /**
   * Every wall the map should draw, each once. Only seen cells contribute. A wall between two seen cells comes
   * from the one seen more recently, then the fresh one, then the lower index, so newer knowledge wins.
   */
  knownWalls(world: Layout, currentIndex: number): KnownWall[] {
    planThrough(world, nightOfState(Math.max(currentIndex, ...this.seen)));
    const rank = new Int32Array(CELL_COUNT).fill(-1);
    for (let c = 0; c < CELL_COUNT; c++) {
      if (this.seen[c] >= 0) rank[c] = this.seen[c] * 2 + (this.isStale(world, c, currentIndex) ? 0 : 1);
    }
    const out: KnownWall[] = [];
    for (let c = 0; c < CELL_COUNT; c++) {
      if (rank[c] < 0) continue;
      const walls = this.wallsAsSeen(world, c);
      for (const d of DIRS) {
        if (!walls[d]) continue;
        const n = neighbor(c, d);
        if (n >= 0 && (rank[n] > rank[c] || (rank[n] === rank[c] && n < c))) continue;
        out.push({ cell: c, side: d, stale: rank[c] % 2 === 0 });
      }
    }
    return out;
  }

  toJSON(): number[] {
    return Array.from(this.seen);
  }
}
