import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import {
  CELL_COUNT, DIRS, EDGE_COUNT, SIDE_UNIT, WALL_FACE, YARD_CENTRE, cellCenter, edgeBetween, edgeCells, edgeCenter,
  edgeIsVertical, edgeOfSide, neighbor, worldToCell,
} from '../../src/core/grid';
import { bfsDistances } from '../../src/core/pathfind';
import { inSealed } from '../../src/core/sealed';
import { isYard, ringDist, sectorOfCell } from '../../src/core/sectors';
import { allReachable, wallsForState } from '../../src/core/shiftWalls';
import { WALL_LENGTH, shiftWallCenter } from '../../src/core/wallBoxes';
import { createWorld, type World } from '../../src/core/world';
import { RAISE } from '../../src/story/climbRoute';
import { day1Dev, newDev, type DevSave, type PatchNote } from '../../src/story/devlog';
import { PIECE_IDS, PIECE_ZONE, type PieceId } from '../../src/story/pieceIds';
import { fixedEdits, isRingEdge, pieceFixed, pieceOpen, piecePads, pieceSites, type PieceSite } from '../../src/story/setPieces';
import { isShortcut } from '../../src/story/shortcuts';
import { mementoSpots } from '../../src/story/mementos';
import { WHITE_RING } from '../../src/story/tops';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const worlds = new Map<number, World>();
const worldOf = (seed: number): World => {
  let w = worlds.get(seed);
  if (!w) worlds.set(seed, (w = createWorld(seed)));
  return w;
};
const site = (w: World, id: PieceId): PieceSite => pieceSites(w).find((s) => s.id === id)!;

/** Edges open now and in every state: no fixed wall, shift wall, gate, vault door, core door or border passage. */
function alwaysOpen(w: World): Uint8Array {
  const open = new Uint8Array(EDGE_COUNT);
  for (let e = 0; e < EDGE_COUNT; e++) open[e] = w.fixed[e] === 1 ? 0 : 1;
  for (const sw of w.shiftWalls) for (const e of sw.edges) open[e] = 0;
  for (const e of Object.values(w.base.gateEdges)) open[e] = 0;
  for (const v of w.vaults) open[v.door] = 0;
  open[w.base.sealed.door] = 0;
  for (const p of w.passages) open[p.edge] = 0;
  return open;
}

/** The cells a walk from the Yard reaches on `open` (1 = open), all of it. */
function reachFrom(open: ArrayLike<number>): Uint8Array {
  const seen = new Uint8Array(CELL_COUNT);
  seen[YARD_CENTRE] = 1;
  const queue = [YARD_CENTRE];
  for (let i = 0; i < queue.length; i++) {
    for (const d of DIRS) {
      const n = neighbor(queue[i], d);
      if (n < 0 || seen[n] || open[edgeBetween(queue[i], n)] !== 0) continue;
      seen[n] = 1;
      queue.push(n);
    }
  }
  return seen;
}

/** By day with the gates open and the vaults and the core door shut: the first state, and the last planned with its night's locks up. */
function dayWalls(w: World): Uint8Array[] {
  const last = w.states.length - 1, night = Math.ceil(last / 3);
  return [
    wallsForState(w, w.states[0], { gatesClosed: false, openVaults: [], coreDoorOpen: false, locks: [] }),
    wallsForState(w, w.states[last], { gatesClosed: false, openVaults: [], coreDoorOpen: false, locks: w.locks[night] ?? [] }),
  ];
}

/** Whether cells `a` and `b` are joined on always-open edges but `skip`: a way round that every wall state keeps. */
function joinedRound(w: World, a: number, b: number, skip: number): boolean {
  const open = alwaysOpen(w), seen = new Set([a]), queue = [a];
  for (let i = 0; i < queue.length; i++) {
    for (const d of DIRS) {
      const n = neighbor(queue[i], d);
      if (n < 0 || seen.has(n)) continue;
      const e = edgeBetween(queue[i], n);
      if (e === skip || open[e] === 0) continue;
      if (n === b) return true;
      seen.add(n);
      queue.push(n);
    }
  }
  return false;
}

const vaultCells = (w: World): Set<number> => new Set(w.vaults.map((v) => v.cell));

/** Every cell a piece stands in or uses: its cell, the doors' far sides, the corridor's ring, a pad's cell. */
function cellsOf(s: PieceSite): number[] {
  const out = [s.cell, ...(s.ring ?? [])];
  if (s.id === 'doors') for (const e of s.edges) out.push(...edgeCells(e));
  if (s.pad) out.push(s.pad.cell);
  return out;
}

const note = (day: number, rule: string): PatchNote => ({ day, build: 1, lines: [{ id: `n.${rule}`, text: rule, mine: true, rule }] });
const devWith = (...rules: string[]): DevSave => ({ ...newDev(), notes: rules.map((r, i) => note(i + 1, r)) });

const FLAT_KEPT = { nowallPass: -1 };
const tp = (day: number, phase: TimePoint['phase'] = 'day'): TimePoint => ({ day, phase, t: 30 });

/** The nearest any wall's top comes to a square pad (its edge), metres: fixed walls, and shift walls anywhere on their slide. */
function padClearance(w: World, x: number, z: number, half: number): number {
  let best = Infinity;
  const box = (cx: number, cz: number, hx: number, hz: number): void => {
    const dx = Math.max(Math.abs(x - cx) - hx - half, 0), dz = Math.max(Math.abs(z - cz) - hz - half, 0);
    best = Math.min(best, Math.hypot(dx, dz));
  };
  const strip = (e: number): [number, number] => (edgeIsVertical(e) ? [CONFIG.WALL_T / 2, WALL_LENGTH / 2] : [WALL_LENGTH / 2, CONFIG.WALL_T / 2]);
  for (let e = 0; e < EDGE_COUNT; e++) {
    if (w.fixed[e] !== 1) continue;
    const c = edgeCenter(e);
    if (Math.abs(c.x - x) > 20 || Math.abs(c.z - z) > 20) continue;
    box(c.x, c.z, ...strip(e));
  }
  for (const sw of w.shiftWalls) {
    const [hx, hz] = strip(sw.edges[0]);
    for (let k = 0; k <= 8; k++) {
      const c = shiftWallCenter(sw, k / 8);
      if (Math.abs(c.x - x) < 20 && Math.abs(c.z - z) < 20) box(c.x, c.z, hx, hz);
    }
  }
  return best;
}

describe('set pieces: where they stand (story/setPieces)', () => {
  test('six pieces, one per zone, in PIECE_IDS order, the same for a world', () => {
    for (const seed of SEEDS) {
      const w = worldOf(seed), sites = pieceSites(w);
      expect(sites.map((s) => s.id)).toEqual([...PIECE_IDS]);
      for (const s of sites) {
        expect(s.zone).toBe(PIECE_ZONE[s.id]);
        expect(sectorOfCell(s.cell)).toBe(s.zone);
        expect(worldToCell(s.x, s.z)).toBeGreaterThanOrEqual(0);
      }
      expect(pieceSites(w)).toBe(sites);
    }
    expect(pieceSites(createWorld(3))).toEqual(pieceSites(worldOf(3)));
    expect(pieceSites(worldOf(3))).not.toEqual(pieceSites(worldOf(4)));
  }, 60_000);

  test('a maze with no room for a piece goes without it: the other five stand, and no reader throws', () => {
    // Zone C of these has no ring for the corridor. It threw, and the clock, the HUD and the sound stopped from day 2.
    for (const seed of [89, 177, 187]) {
      const w = createWorld(seed), sites = pieceSites(w);
      expect(sites.map((s) => s.id), `seed ${seed}`).toEqual(PIECE_IDS.filter((id) => id !== 'corridor'));
      for (const s of sites) expect(s.zone).toBe(PIECE_ZONE[s.id]);
      expect(fixedEdits(w, newDev())).toEqual({ open: [...site(w, 'doors').edges], closed: [] });
      expect(piecePads(w, newDev()).map((p) => p.id)).toEqual(['piece.floatWall', 'piece.desk']);
      for (let e = 0; e < EDGE_COUNT; e++) if (isRingEdge(w, e)) throw new Error(`seed ${seed}: edge ${e} of no ring`);
    }
    // No fixed wall to stand a piece against; then no cell to stand one in either (every one a vault's): none at all.
    const bare: World = { ...worldOf(4), fixed: new Uint8Array(EDGE_COUNT) };
    expect(pieceSites(bare).map((s) => s.id)).toEqual(['corridor', 'floatWall', 'desk']);
    expect(fixedEdits(bare, newDev())).toEqual({ open: [], closed: [] });
    const full: World = { ...bare, vaults: Array.from({ length: CELL_COUNT }, (_, cell) => ({ ...bare.vaults[0]!, cell, door: -1 })) };
    expect(pieceSites(full)).toEqual([]);
    expect(piecePads(full, newDev())).toEqual([]);
  }, 60_000);

  test('never the Yard, the sealed zone or a vault; reached from the Yard by day, locks and all', () => {
    for (const seed of SEEDS) {
      const w = worldOf(seed), reaches = dayWalls(w).map(reachFrom), vaults = vaultCells(w);
      for (const s of pieceSites(w)) {
        for (const c of cellsOf(s)) {
          expect(isYard(c), `${seed} ${s.id} ${c} Yard`).toBe(false);
          expect(inSealed(w.base.sealed, c), `${seed} ${s.id} ${c} sealed`).toBe(false);
          expect(vaults.has(c), `${seed} ${s.id} ${c} vault`).toBe(false);
          for (const reach of reaches) expect(reach[c], `${seed} ${s.id} ${c} reached`).toBe(1);
        }
      }
    }
  }, 60_000);

  test('doors: two fixed walls side by side, left then right as you face them, both sides of each in zone B', () => {
    for (const seed of SEEDS) {
      const w = worldOf(seed), s = site(w, 'doors');
      expect(s.edges.length).toBe(2);
      const [left, right] = s.edges;
      expect(left).not.toBe(right);
      const fx = Math.sin(s.yaw), fz = -Math.cos(s.yaw), rx = Math.cos(s.yaw), rz = Math.sin(s.yaw);
      for (const e of s.edges) {
        expect(w.fixed[e]).toBe(1);
        for (const c of edgeCells(e)) expect(sectorOfCell(c)).toBe(1);
        expect(joinedRound(w, ...edgeCells(e), e), `${seed} doorway ${e} has a way round`).toBe(true);
        const m = edgeCenter(e);
        expect((m.x - s.x) * fx + (m.z - s.z) * fz).toBeCloseTo(CONFIG.CELL / 2, 5); // in front, on one wall line
      }
      const along = (e: number): number => (edgeCenter(e).x - s.x) * rx + (edgeCenter(e).z - s.z) * rz;
      expect(along(left)).toBeCloseTo(-CONFIG.CELL / 2, 5);
      expect(along(right)).toBeCloseTo(CONFIG.CELL / 2, 5);
      expect(edgeIsVertical(left)).toBe(edgeIsVertical(right));
    }
  }, 60_000);

  test('corridor: a shortcut ring in zone C, 9–14 cells (24 where the zone has none) joined by always-open edges, last back to first', () => {
    for (const seed of SEEDS) {
      const w = worldOf(seed), s = site(w, 'corridor'), open = alwaysOpen(w), ring = s.ring!;
      expect(ring[0]).toBe(s.cell);
      expect(ring.length).toBeGreaterThanOrEqual(9);
      // Seed 9's zone C has no shortcut ring under 20 cells: it falls back to its shortest.
      expect(ring.length, `${seed}`).toBeLessThanOrEqual(seed === 9 ? 24 : 14);
      expect(new Set(ring).size).toBe(ring.length);
      const edges = ring.map((c, i) => edgeBetween(c, ring[(i + 1) % ring.length]));
      for (const c of ring) expect(sectorOfCell(c)).toBe(2);
      for (const e of edges) expect(open[e]).toBe(1);
      expect(s.edges).toEqual(edges);
      expect(edges).toContain(s.seal);
      expect(isShortcut(w, [], edges[edges.length - 1])).toBe(true);
      // Facing along the ring: its first step.
      const n = cellCenter(ring[1]), c = cellCenter(ring[0]);
      expect(Math.sin(s.yaw) * (n.x - c.x) - Math.cos(s.yaw) * (n.z - c.z)).toBeCloseTo(CONFIG.CELL, 5);
    }
  }, 60_000);

  test('button and prompt mark: against a fixed wall, clear of the walls, facing into the cell along an always-open side', () => {
    for (const seed of SEEDS) {
      const w = worldOf(seed), open = alwaysOpen(w);
      for (const id of ['button', 'promptMark'] as const) {
        const s = site(w, id);
        expect(worldToCell(s.x, s.z)).toBe(s.cell);
        const ctr = cellCenter(s.cell);
        for (const d of DIRS) {
          const [ux, uz] = SIDE_UNIT[d];
          expect(WALL_FACE - ((s.x - ctr.x) * ux + (s.z - ctr.z) * uz)).toBeGreaterThanOrEqual(0.5);
        }
        const fx = Math.sin(s.yaw), fz = -Math.cos(s.yaw);
        const ahead = DIRS.find((d) => Math.abs(SIDE_UNIT[d][0] - fx) < 1e-9 && Math.abs(SIDE_UNIT[d][1] - fz) < 1e-9)!;
        const behind = DIRS.find((d) => Math.abs(SIDE_UNIT[d][0] + fx) < 1e-9 && Math.abs(SIDE_UNIT[d][1] + fz) < 1e-9)!;
        expect(s.edges).toEqual([edgeOfSide(s.cell, behind)]);
        expect(w.fixed[s.edges[0]]).toBe(1);
        expect(open[edgeOfSide(s.cell, ahead)]).toBe(1);
      }
    }
  }, 60_000);

  test("button and prompt mark: never in or next to a landmark's cell, where its memento, name or keepsake is used (one Use, one place)", () => {
    // The browser (2026-12-05): seed's button stood 1.1 m from Ashen Reach's memento, whose Take (priority 2) always
    // won over Press (0), so the button could never be pressed. A landmark's cell is its own.
    for (const seed of SEEDS) {
      const w = worldOf(seed), marks = new Set(w.landmarks.map((l) => l.cell));
      for (const id of ['button', 'promptMark'] as const) expect(marks.has(site(w, id).cell), `seed ${seed} ${id}`).toBe(false);
      const b = site(w, 'button');
      for (const m of mementoSpots(w)) expect(Math.hypot(m.lies.x - b.x, m.lies.z - b.z), `seed ${seed}`).toBeGreaterThan(3.3);
    }
  }, 60_000);

  test('every edit, fixed or not, leaves every cell reachable', () => {
    const opts = { gatesClosed: false, openVaults: [], coreDoorOpen: true, locks: [] };
    for (const seed of SEEDS) {
      const w = worldOf(seed), doors = site(w, 'doors'), corridor = site(w, 'corridor');
      const whole = fixedEdits(w, newDev()), fixed = fixedEdits(w, devWith('P22', 'P24'));
      expect(whole).toEqual({ open: [...doors.edges], closed: [] });
      expect(fixed).toEqual({ open: [doors.edges[0]], closed: [] }); // P24's seal is the world save's (worldSystem build)
      const sealed = { ...fixed, closed: [corridor.seal!] };
      for (const edits of [whole, fixed, sealed]) {
        for (const state of [w.states[0], w.states[w.states.length - 1]]) {
          expect(allReachable(w, wallsForState(w, state, { ...opts, edits: { ...edits, sides: [] } })), `${seed}`).toBe(true);
        }
      }
      // Each edit edge has a way round on always-open edges: the seal cuts nothing off, the doorways join nothing new.
      for (const e of [corridor.seal!, ...doors.edges]) expect(joinedRound(w, ...edgeCells(e), e), `${seed} ${e}`).toBe(true);
    }
  }, 60_000);

  test('floating wall and desk: pads over nothing in the finished maze, 2.5 m or more off every wall top', () => {
    for (const seed of SEEDS) {
      const w = worldOf(seed);
      for (const id of ['floatWall', 'desk'] as const) {
        const s = site(w, id), p = s.pad!;
        expect(p.id).toBe(`piece.${id}`);
        expect(p.half).toBe(1);
        expect(p.y).toBe(CONFIG.WALL_H);
        expect(sectorOfCell(p.cell)).toBe(s.zone);
        expect(worldToCell(p.x, p.z)).toBe(p.cell);
        expect([p.x, p.z]).toEqual([s.x, s.z]);
        // Every top a jump could start from near it is a finished one.
        expect(ringDist(p.cell)).toBeLessThanOrEqual(WHITE_RING - 4);
        expect(padClearance(w, p.x, p.z, p.half), `${seed} ${id}`).toBeGreaterThanOrEqual(2.5);
      }
    }
  }, 60_000);

  test("piecePads: level with the finished tops as the ladder stands, a fixed floating wall gone, a fixed desk's bare slab kept", () => {
    const w = worldOf(5);
    const pads = piecePads(w, newDev());
    expect(pads.map((p) => p.id)).toEqual(['piece.floatWall', 'piece.desk']);
    for (const p of pads) expect(p.y).toBe(CONFIG.WALL_H);
    for (const p of piecePads(w, devWith('P1'))) expect(p.y).toBe(CONFIG.WALL_H + RAISE);
    expect(piecePads(w, devWith('P25')).map((p) => p.id)).toEqual(['piece.desk']);
    expect(piecePads(w, devWith('P26')).map((p) => p.id)).toEqual(['piece.floatWall', 'piece.desk']);
    expect(piecePads(w, devWith('P25', 'P26')).map((p) => p.id)).toEqual(['piece.desk']); // P26 moves the desk; its slab stays
  });

  test('a fix lasts its pass: pieceFixed true this pass, false on Back to day 1', () => {
    const dev = devWith('P22');
    expect(pieceFixed(dev, 'doors')).toBe(true);
    for (const id of PIECE_IDS) if (id !== 'doors') expect(pieceFixed(dev, id)).toBe(false);
    const next = day1Dev(dev);
    expect(next.pass).toBe(dev.pass + 1);
    expect(pieceFixed(next, 'doors')).toBe(false);
    expect(pieceFixed(newDev(), 'promptMark')).toBe(false);
    expect(pieceFixed(devWith('P23', 'P24', 'P25', 'P26'), 'promptMark')).toBe(false);
  });

  test('the button is by the north gate: in zone A, 16 m of walking or more from it, within 100 m in 38 mazes of 40', () => {
    let near = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const w = SEEDS.includes(seed) ? worldOf(seed) : createWorld(seed), b = site(w, 'button');
      const gate = edgeCells(w.base.gateEdges.N).find((c) => !isYard(c))!;
      const m = bfsDistances(dayWalls(w)[0]!, [gate])[b.cell]! * CONFIG.CELL;
      expect(sectorOfCell(b.cell), `seed ${seed}`).toBe(0);
      expect(m, `seed ${seed}`).toBeGreaterThanOrEqual(16);
      if (m <= 100) near++;
    }
    expect(near).toBeGreaterThanOrEqual(38);
  }, 120_000);

  test('pieceOpen: the button from day 1, the others from day 2, by day, never on the flat day', () => {
    const dev = newDev();
    for (const id of PIECE_IDS) expect(pieceOpen(id, tp(1), dev, FLAT_KEPT), id).toBe(id === 'button');
    expect(pieceOpen('doors', tp(2), dev, FLAT_KEPT)).toBe(true);
    expect(pieceOpen('doors', tp(9), dev, FLAT_KEPT)).toBe(true);
    for (const phase of ['dusk', 'night', 'dawn'] as const) expect(pieceOpen('button', tp(2, phase), dev, FLAT_KEPT)).toBe(false);
    const fifth = devWith('P1', 'P1', 'P1', 'P1', 'P1'); // the fifth fix printed on day 5: day 6 is the flat day
    expect(pieceOpen('button', tp(6), fifth, FLAT_KEPT)).toBe(false);
    expect(pieceOpen('button', tp(6), fifth, { nowallPass: fifth.pass })).toBe(true); // No Walls answered this pass
  });
});

test('both aerial sites have a fixed takeoff within a walking jump, and both passages have a way around', () => {
  for (const seed of SEEDS) {
    const w = worldOf(seed);
    for (const id of ['floatWall', 'desk'] as const) {
      const s = site(w, id), at = s.launch!;
      expect(w.fixed[at.edge]).toBe(1);
      const r = Math.hypot(at.x - s.x, at.z - s.z);
      expect(Math.abs(r - CONFIG.JUMP.walkCells * CONFIG.CELL), String(seed)).toBeLessThanOrEqual(s.pad!.half);
    }
    for (const id of ['button', 'floatWall'] as const) {
      const e = site(w, id).passage!;
      expect(w.fixed[e]).toBe(1);
      expect(joinedRound(w, ...edgeCells(e), e)).toBe(true);
    }
  }
});
