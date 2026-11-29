import { CONFIG } from '../config';
import type { Phase } from './clock';
import { CELL_COUNT, DIRS, N, canPass, cellCenter, cellIdx, cellXY, edgeCells, neighbor, worldToCell, type Dir, type Walls } from './grid';
import { planThrough, type Layout } from './layout';
import { segmentClear } from './los';
import { SECTORS, SECTOR_OF_CELL } from './sectors';
import { wallsForState, type RunWalls } from './shiftWalls';
import { lockChanges, locksOfNight } from './timeline';

const WAVES = CONFIG.WAVE_TIMES.length;

/** The night whose waves produce state k: the one planThrough must reach before states[k] is read. */
const nightOfState = (k: number): number => Math.ceil(k / WAVES);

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

/** A block of cells: columns x0..x1 and rows y0..y1, inclusive. */
export interface CellArea {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const WHOLE_GRID: CellArea = { x0: 0, y0: 0, x1: N - 1, y1: N - 1 };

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
 * matters because a shift wall can straddle a sector boundary. At each night's wave 1, which is when the night's locks
 * rise and the last night's sink, the cells of both sides of every lock that changed are marked too. The cached masks
 * grow as `L.states` does.
 */
function staleMasks(L: Layout): Uint8Array[] {
  let masks = staleCache.get(L);
  if (!masks) staleCache.set(L, (masks = [new Uint8Array(CELL_COUNT)]));
  const zones = SECTOR_OF_CELL; // read straight, not per call (M2)
  const shifted = new Uint8Array(SECTORS.length);
  for (let k = masks.length; k < L.states.length; k++) {
    const mask = new Uint8Array(CELL_COUNT);
    shifted.fill(0);
    for (const s of L.shiftedSectors[k]) shifted[s] = 1;
    for (let c = 0; c < CELL_COUNT; c++) {
      const zone = zones[c];
      if (zone >= 0 && shifted[zone] === 1) mask[c] = 1;
    }
    for (const sw of L.shiftWalls) {
      if (L.states[k][sw.id] === L.states[k - 1][sw.id]) continue;
      for (const e of sw.edges) for (const c of edgeCells(e)) mask[c] = 1;
    }
    if (k % WAVES === 1) {
      const { rising, sinking } = lockChanges(L, (k - 1) / WAVES + 1);
      for (const e of [...rising, ...sinking]) for (const c of edgeCells(e)) mask[c] = 1;
    }
    masks.push(mask);
  }
  return masks;
}

/** Per layout, the map's walls of each state index: with the core door shut, and with it open. */
const wallsCache = new WeakMap<Layout, { shut: Walls[]; open: Walls[] }>();

/**
 * The walls of state k as the map knows them: gates drawn open, vault doors drawn shut, the locks of the night in force
 * at k drawn shut (night n's rise at its wave 1, state 3n − 2, and stand until the next nightfall), and the core door
 * drawn shut until the run has opened it (it never closes again, so an open door is drawn open at every state).
 */
function mapWallsAt(L: Layout, k: number, { coreDoorOpen }: Readonly<RunWalls>): Walls {
  planThrough(L, nightOfState(k));
  let cache = wallsCache.get(L);
  if (!cache) wallsCache.set(L, (cache = { shut: [], open: [] }));
  const byState = coreDoorOpen ? cache.open : cache.shut;
  return (byState[k] ??= wallsForState(L, L.states[k], { gatesClosed: false, openVaults: [], coreDoorOpen, locks: locksOfNight(L, nightOfState(k)) }));
}

/** One knownWalls answer and what it was asked with, for the memory's own version of `seen`. */
interface KeptWalls {
  world: Layout;
  version: number;
  index: number;
  coreDoorOpen: boolean;
  area: CellArea;
  walls: readonly KnownWall[];
}

/** How many knownWalls answers a memory keeps: the journal's whole-grid or zoomed view and the mini map's. */
const KEPT_WALLS = 2;

const sameArea = (a: CellArea, b: CellArea): boolean => a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1;

/** What the player has seen of the maze, and when: the state index each cell was last seen at. */
export class MapMemory {
  /** Per cell, the state index it was last seen at; -1 = never. */
  readonly seen = new Int32Array(CELL_COUNT).fill(-1);
  /**
   * Counts the changes to `seen`, so a result worked out from it can be kept until it moves. markSeen raises it, and so
   * must whatever else writes `seen` (chartedMemory does). Never saved.
   */
  version = 0;
  /** The last two knownWalls results, newest first. */
  private kept: KeptWalls[] = [];
  /** Scratch for knownWalls' ranks, all -1 between calls: each call writes the area and its ring and puts them back. */
  private readonly rank = new Int32Array(CELL_COUNT).fill(-1);

  /** `saved` is a previous toJSON(). Anything that is not a whole state index of 0 or more reads as never seen. */
  constructor(saved?: number[]) {
    if (saved?.length !== CELL_COUNT) return;
    saved.forEach((k, c) => {
      if (Number.isInteger(k) && k >= 0) this.seen[c] = k;
    });
  }

  markSeen(cells: number[], stateIndex: number): void {
    let changed = false;
    for (const c of cells) {
      if (this.seen[c] === stateIndex) continue;
      this.seen[c] = stateIndex;
      changed = true;
    }
    if (changed) this.version++;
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

  /**
   * The cell's walls as they stood when it was last seen (the outer boundary counts). Nothing for an unseen cell.
   * `run`: the run's own walls (RunState); a core door it has opened is drawn open.
   */
  wallsAsSeen(world: Layout, cell: number, run: Readonly<RunWalls>): Record<Dir, boolean> {
    const k = this.seen[cell];
    if (k < 0) return { N: false, E: false, S: false, W: false };
    const walls = mapWallsAt(world, k, run);
    return { N: !canPass(walls, cell, 'N'), E: !canPass(walls, cell, 'E'), S: !canPass(walls, cell, 'S'), W: !canPass(walls, cell, 'W') };
  }

  /**
   * Every wall the map should draw, each once. Only seen cells contribute. A wall between two seen cells comes
   * from the one seen more recently, then the fresh one, then the lower index, so newer knowledge wins.
   * `run`: the run's own walls (RunState); a core door it has opened is drawn open. `area`: only the walls of the cells in it,
   * each exactly as the whole map has it (the zoomed journal map asks for the cells in view, which costs far less).
   * The last two answers are kept for this memory (by `version`, the index, the core door and the area), so asking
   * again while nothing changed hands back the same list: treat it as read-only.
   */
  knownWalls(world: Layout, currentIndex: number, run: Readonly<RunWalls>, area: CellArea = WHOLE_GRID): readonly KnownWall[] {
    const { coreDoorOpen } = run;
    // A plain loop: this runs every tick, and a hit must allocate nothing.
    for (let i = 0; i < this.kept.length; i++) {
      const k = this.kept[i];
      if (k.world === world && k.version === this.version && k.index === currentIndex && k.coreDoorOpen === coreDoorOpen && sameArea(k.area, area)) return k.walls;
    }
    const walls = this.workOutKnownWalls(world, currentIndex, run, area);
    this.kept = [{ world, version: this.version, index: currentIndex, coreDoorOpen, area: { ...area }, walls }, ...this.kept].slice(0, KEPT_WALLS);
    return walls;
  }

  private workOutKnownWalls(world: Layout, currentIndex: number, run: Readonly<RunWalls>, area: CellArea): KnownWall[] {
    let latest = currentIndex;
    for (const k of this.seen) if (k > latest) latest = k;
    planThrough(world, nightOfState(latest));
    // Ranks for the area and a ring around it: a shared wall on the area's edge is settled by the cell beyond it.
    const { rank } = this;
    const x0 = Math.max(0, area.x0 - 1), x1 = Math.min(N - 1, area.x1 + 1);
    const y0 = Math.max(0, area.y0 - 1), y1 = Math.min(N - 1, area.y1 + 1);
    try {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const c = cellIdx(x, y);
          if (this.seen[c] >= 0) rank[c] = this.seen[c] * 2 + (this.isStale(world, c, currentIndex) ? 0 : 1);
        }
      }
      const out: KnownWall[] = [];
      // Row by row, so the walls come in cell order whatever the area.
      for (let y = Math.max(0, area.y0); y <= Math.min(N - 1, area.y1); y++) {
        for (let x = Math.max(0, area.x0); x <= Math.min(N - 1, area.x1); x++) {
          const c = cellIdx(x, y);
          if (rank[c] < 0) continue;
          const walls = this.wallsAsSeen(world, c, run);
          for (const d of DIRS) {
            if (!walls[d]) continue;
            const n = neighbor(c, d);
            if (n >= 0 && (rank[n] > rank[c] || (rank[n] === rank[c] && n < c))) continue;
            out.push({ cell: c, side: d, stale: rank[c] % 2 === 0 });
          }
        }
      }
      return out;
    } finally {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) rank[cellIdx(x, y)] = -1;
    }
  }

  toJSON(): number[] {
    return Array.from(this.seen);
  }
}
