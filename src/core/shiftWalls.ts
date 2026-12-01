import { CONFIG } from '../config';
import { CELL_COUNT, EDGE_COUNT, N, YARD_CENTRE, cellIdx, edgeBetween, edgeCells, type Walls } from './grid';
import type { Layout } from './layout';
// locks.ts imports wallsForState back: the cycle is call-time only, as neither module uses the other as it loads.
import { planLocks } from './locks';
import type { BaseMaze } from './mazeGen';
import { bfsDistances } from './pathfind';
import { rngFor } from './rng';
import { inSealed } from './sealed';
import { SECTORS, isYard, sectorOfCell } from './sectors';
import type { Vault } from './vaults';
import { applyEdits, type WallEdits } from './wallEdits';

export interface ShiftWall {
  /** Index in `shiftWalls` and in every state array. */
  id: number;
  sector: number;
  /** Collinear edges meeting at grid corner P. State s blocks edges[s]; the base maze walls edges[0]. */
  edges: [number, number];
}

/** The parts of a Layout that decide which edges are walls. */
export type WallParts = Pick<Layout, 'base' | 'fixed' | 'shiftWalls' | 'vaults'>;

/** The parts of a Layout a night's plan reads: its walls, and the border passages it may lock. */
export type PlanParts = WallParts & Pick<Layout, 'passages'>;

/**
 * What the run itself has done to the walls, for good. Every wall query takes it as a required argument, never a
 * default, so a caller that forgets it does not compile (I3); a new run-level override joins it here.
 */
export interface RunWalls {
  /** The core door into the sealed block has been opened: it stays open for the rest of the run. */
  coreDoorOpen: boolean;
  /**
   * The community holds the gates open (Phase 4): they stay open through dusk and night. It is optional, so a caller
   * that knows nothing of it keeps the gates as they were. It opens only the gates: the locks, vault doors and shift
   * walls are as they were.
   */
  gatesHeld?: boolean;
  /**
   * The world's edits for now (beta stage 08, core/wallEdits): holes, door-tool doors and sealed shortcuts, over
   * everything else. Optional, so the plans (which never read it) and an older caller keep the walls as they were.
   */
  edits?: WallEdits;
}

export interface WallOptions extends RunWalls {
  gatesClosed: boolean;
  /** Indices into `vaults` whose doors are open. */
  openVaults: number[];
  /** Edges of the corridor locks standing now: every one is shut. */
  locks: readonly number[];
}

export interface NightPlan {
  states: Uint8Array[];
  shiftedSectors: number[][];
  fallbacks: number;
  /** Night n's lock edges, ascending, at index n; locks[0] is []. */
  locks: number[][];
  /** Nights that locked fewer passages than they drew (planLocks' fallback). */
  lockFallbacks: number;
}

const WAVES = CONFIG.WAVE_TIMES.length;

interface Candidate {
  edges: [number, number];
  /** All four edges meeting at P, claimed as a whole so no two shift walls share an edge or a pivot P. */
  atCorner: number[];
}

/**
 * Interior corners where exactly one of the four meeting edges is a wall. The four edges are the inner
 * edges of the 2×2 cell block around the corner, so that wall can slide through the corner onto the
 * collinear edge opposite it without clipping anything (both perpendicular edges are open), and the
 * block's four cells stay connected in either position. The block must avoid the Yard, the vaults and the
 * sealed block, which also keeps gates (Yard boundary), vault doors (vault cell edges) and the core door out of it.
 */
function shiftCandidates(base: BaseMaze, vaults: Vault[]): Candidate[] {
  const vaultCells = new Set(vaults.map((v) => v.cell));
  const out: Candidate[] = [];
  for (let py = 1; py < N; py++) {
    for (let px = 1; px < N; px++) {
      // Corner (px, py) is the north-west corner of cell (px, py).
      const cNW = cellIdx(px - 1, py - 1), cNE = cellIdx(px, py - 1), cSW = cellIdx(px - 1, py), cSE = cellIdx(px, py);
      if ([cNW, cNE, cSW, cSE].some((c) => isYard(c) || vaultCells.has(c) || inSealed(base.sealed, c))) continue;
      const lines: [number, number][] = [
        [edgeBetween(cNW, cNE), edgeBetween(cSW, cSE)], // vertical line through the corner
        [edgeBetween(cNW, cSW), edgeBetween(cNE, cSE)], // horizontal line through the corner
      ];
      const atCorner = lines.flat();
      const walled = atCorner.filter((e) => base.walls[e] === 1);
      if (walled.length !== 1) continue;
      const [a, b] = lines.find((line) => line.includes(walled[0]))!;
      out.push({ edges: a === walled[0] ? [a, b] : [b, a], atCorner });
    }
  }
  return out;
}

/**
 * Aims for SHIFT_WALL_FRACTION of the non-Yard interior walls. Each sector's candidates are shuffled on
 * their own and the sectors take turns accepting one, so every sector gets its share; a sector that runs
 * out of usable candidates stops contributing.
 */
export function pickShiftWalls(seed: number, base: BaseMaze, vaults: Vault[]): ShiftWall[] {
  let interiorWalls = 0;
  for (let e = 0; e < EDGE_COUNT; e++) {
    const [a, b] = edgeCells(e);
    if (base.walls[e] === 1 && !isYard(a) && !isYard(b)) interiorWalls++;
  }
  const target = Math.round(CONFIG.SHIFT_WALL_FRACTION * interiorWalls);

  const bySector: Candidate[][] = SECTORS.map(() => []);
  for (const cand of shiftCandidates(base, vaults)) bySector[sectorOfCell(edgeCells(cand.edges[0])[0])].push(cand);
  bySector.forEach((cands, s) => rngFor(seed, 'shift', s).shuffle(cands));

  const claimed = new Uint8Array(EDGE_COUNT);
  const next = bySector.map(() => 0); // per-sector read position
  const out: ShiftWall[] = [];
  let progressed = true;
  while (out.length < target && progressed) {
    progressed = false;
    for (let s = 0; s < bySector.length && out.length < target; s++) {
      const cands = bySector[s];
      while (next[s] < cands.length) {
        const cand = cands[next[s]++];
        if (cand.atCorner.some((e) => claimed[e])) continue;
        for (const e of cand.atCorner) claimed[e] = 1;
        out.push({ id: out.length, sector: s, edges: cand.edges });
        progressed = true;
        break;
      }
    }
  }
  return out;
}

/**
 * Logical walls: fixed walls, each shift wall on its state's edge, closed gates, every door not opened, and every
 * lock standing.
 */
export function wallsForState(layout: WallParts, state: Uint8Array, opts: WallOptions): Walls {
  const walls = layout.fixed.slice();
  for (const sw of layout.shiftWalls) walls[sw.edges[state[sw.id]]] = 1;
  if (opts.gatesClosed) for (const e of Object.values(layout.base.gateEdges)) walls[e] = 1;
  layout.vaults.forEach((v, i) => {
    if (!opts.openVaults.includes(i)) walls[v.door] = 1;
  });
  if (!opts.coreDoorOpen) walls[layout.base.sealed.door] = 1;
  for (const e of opts.locks) walls[e] = 1;
  return applyEdits(walls, opts.edits);
}

/**
 * The connectivity rule rollWave checks: every cell outside the vaults is reachable from the Yard. Pass walls with the
 * core door open, or the sealed block counts as cut off.
 */
export function allReachable(parts: WallParts, walls: Walls): boolean {
  const dist = bfsDistances(walls, [YARD_CENTRE]);
  for (let c = 0; c < CELL_COUNT; c++) if (dist[c] < 0 && !parts.vaults.some((v) => v.cell === c)) return false;
  return true;
}

/**
 * First re-roll of the movers that changes enough of them and keeps every non-vault cell reachable, or
 * null. It checks with the core door open, so the sealed block counts too: shut, the door cuts off the block and
 * nothing else, as no shift wall touches the block. Reachability already follows from how shift walls are chosen
 * (see shiftCandidates); the BFS check guards that invariant.
 */
function rollWave(seed: number, k: number, prev: Uint8Array, movers: ShiftWall[], parts: WallParts): Uint8Array | null {
  for (let attempt = 0; attempt < CONFIG.WAVE_ATTEMPTS; attempt++) {
    const rng = rngFor(seed, 'wave', k, attempt);
    const next = prev.slice();
    let changed = 0;
    for (const w of movers) {
      next[w.id] = rng.int(2);
      if (next[w.id] !== prev[w.id]) changed++;
    }
    if (changed < CONFIG.WAVE_MIN_CHANGE * movers.length) continue;
    if (allReachable(parts, wallsForState(parts, next, { gatesClosed: false, openVaults: [], coreDoorOpen: true, locks: [] }))) return next;
  }
  return null;
}

/**
 * The zones that move on `night`, sorted: NIGHTS.zonesMin..zonesMax of them. Pure in (seed, night), so it can be read
 * any number of nights ahead.
 */
export function zonesForNight(seed: number, night: number): number[] {
  const { zonesMin, zonesMax } = CONFIG.NIGHTS;
  const rng = rngFor(seed, 'zones', night);
  const count = zonesMin + rng.int(zonesMax - zonesMin + 1);
  return rng.shuffle(SECTORS.map((s) => s.id)).slice(0, count).sort((a, b) => a - b);
}

/** The zones wave `wave` (1-based) of a night moves: wave 1, the big shift, all of `zones`; wave w > 1 only zones[w - 2]. */
function waveZones(zones: readonly number[], wave: number): number[] {
  return wave === 1 ? [...zones] : [zones[wave - 2]];
}

/**
 * The run's wall states through `throughNight`. states[0] is the base (all zeros) and states[(night-1)*WAVE_TIMES.length (3) + wave]
 * the state after that wave. Wave 1 moves every shift wall of zonesForNight(night); waves 2 and 3 move one of those zones
 * each. locks[night] is the passages that night locks, chosen after its waves. Night 1 is planned by default; later
 * nights come on demand (extendNights).
 */
export function planNights(seed: number, parts: PlanParts, throughNight = 1): NightPlan {
  const plan: NightPlan = {
    states: [new Uint8Array(parts.shiftWalls.length)], shiftedSectors: [[]], fallbacks: 0, locks: [[]], lockFallbacks: 0,
  };
  extendNights(seed, parts, plan, throughNight);
  return plan;
}

/**
 * Appends to `plan` the nights it lacks, up to `throughNight`; nothing when they are already planned. Every night is
 * rolled from the seed and the state before it, so planning on demand gives exactly the states planned up front. A
 * night's waves are rolled first, exactly as before locks existed, and its locks then fit round them: they never
 * change a wave state, so an old save keeps its maze.
 */
export function extendNights(seed: number, parts: PlanParts, plan: NightPlan, throughNight: number): void {
  const first = (plan.states.length - 1) / WAVES + 1;
  if (first > throughNight) return;
  const { states, shiftedSectors } = plan;
  for (let night = first; night <= throughNight; night++) {
    const zones = zonesForNight(seed, night);
    for (let wave = 1; wave <= WAVES; wave++) {
      const k = (night - 1) * WAVES + wave;
      const prev = states[k - 1];
      const sectors = waveZones(zones, wave);
      const movers = parts.shiftWalls.filter((w) => sectors.includes(w.sector));
      const next = rollWave(seed, k, prev, movers, parts);
      if (next) {
        states.push(next);
        shiftedSectors.push(sectors);
      } else {
        states.push(prev.slice());
        shiftedSectors.push([]);
        plan.fallbacks++;
      }
    }
    const { edges, fallback } = planLocks(seed, night, parts, states.slice(-WAVES));
    plan.locks.push(edges);
    if (fallback) plan.lockFallbacks++;
  }
}
