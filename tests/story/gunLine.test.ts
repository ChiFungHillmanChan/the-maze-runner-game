import { describe, expect, test } from 'vitest';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import { DIRS, worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { GATE_MOUTHS, YARD_EDGE } from '../../src/core/truck';
import { createWorld } from '../../src/core/world';
import { STAND_OWN as OWN_HUSK } from '../../src/story/exitStand';
import { boxSite } from '../../src/story/box';
import { standLayout } from '../../src/story/exitStand';
import type { ShotTarget } from '../../src/story/gun';
import {
  BLOCK_GAP, BLOCKER, BLOCKERS, GATE_IN, GATE_NEAR, blockSpots, blockTargets, blockerOf, doorTargets, fireLine, gateReached, gateSpots, leaveAlone,
  lineEnding, meetAtGate, newGunLine, putDown, reachDoor, spotsOf, TRAPPED_SECONDS, wayOut, wayShut, type GunLine,
} from '../../src/story/gunLine';

// The stolen-gun line's ground (stage 7, Task 1): who blocks you, how far off, and where the two of you stand.

const fwd = (yaw: number) => ({ x: Math.sin(yaw), z: -Math.cos(yaw) });

test('Ivo blocks first and Mara second (spec 6.3 and 6.4), 4 m off, and the last bullet waits 3 s', () => {
  expect(BLOCKERS).toEqual(['ivo', 'mara']);
  expect(BLOCKER).toBe('ivo');
  expect(BLOCK_GAP).toBe(4);
  expect(TRAPPED_SECONDS).toBe(3);
});

test("you stand on the box's spot turned round to face the yard, and Ivo stands 4 m straight ahead, facing you", () => {
  const { spot } = boxSite();
  const { you, blocker } = blockSpots();
  expect(you.x).toBeCloseTo(spot.x, 9);
  expect(you.z).toBeCloseTo(spot.z, 9);
  const f = fwd(you.yaw), s = fwd(spot.yaw);
  expect(f.x).toBeCloseTo(-s.x, 9);
  expect(f.z).toBeCloseTo(-s.z, 9);
  expect(Math.hypot(blocker.x - you.x, blocker.z - you.z)).toBeCloseTo(BLOCK_GAP, 9);
  expect(blocker.x).toBeCloseTo(you.x + f.x * BLOCK_GAP, 9);
  expect(blocker.z).toBeCloseTo(you.z + f.z * BLOCK_GAP, 9);
  const b = fwd(blocker.yaw);
  expect(b.x).toBeCloseTo(-f.x, 9);
  expect(b.z).toBeCloseTo(-f.z, 9);
});

test("with stage 6's box site: you at (17.6, -8.65), Ivo at (17.6, -4.65), in the yard and clear of every solid", () => {
  const { you, blocker } = blockSpots();
  expect(you.x).toBeCloseTo(17.6, 6);
  expect(you.z).toBeCloseTo(-8.65, 6);
  expect(blocker.x).toBeCloseTo(17.6, 6);
  expect(blocker.z).toBeCloseTo(-4.65, 6);
  expect(isYard(worldToCell(blocker.x, blocker.z))).toBe(true);
  const gap = (b: (typeof BASE_SOLIDS)[number]) =>
    Math.hypot(Math.max(b.minX - blocker.x, 0, blocker.x - b.maxX), Math.max(b.minZ - blocker.z, 0, blocker.z - b.maxZ));
  for (const b of BASE_SOLIDS) expect(gap(b)).toBeGreaterThanOrEqual(0.5);
});

test('each call is a fresh copy', () => {
  const a = blockSpots();
  a.you.x = 999;
  expect(blockSpots().you.x).not.toBe(999);
});

// The second block's ground (A2): Mara stands in the gate you leave the base by.

describe('the gates', () => {
  const gap = (p: { x: number; z: number }, b: (typeof BASE_SOLIDS)[number]) =>
    Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minZ - p.z, 0, p.z - b.maxZ));

  test.each(DIRS)('gate %s: she stands on the way through, 3 m inside the mouth, facing in; you 4 m further in, facing her', (d) => {
    expect(GATE_IN).toBe(3);
    const m = GATE_MOUTHS[d];
    const { you, blocker } = gateSpots(d);
    expect(blocker.x).toBeCloseTo(m.x - m.ox * GATE_IN, 9);
    expect(blocker.z).toBeCloseTo(m.z - m.oz * GATE_IN, 9);
    expect(you.x).toBeCloseTo(m.x - m.ox * (GATE_IN + BLOCK_GAP), 9);
    expect(you.z).toBeCloseTo(m.z - m.oz * (GATE_IN + BLOCK_GAP), 9);
    // You face out through the gate, at her; she faces in, at you.
    const f = fwd(you.yaw), b = fwd(blocker.yaw);
    expect(f.x).toBeCloseTo(m.ox, 9);
    expect(f.z).toBeCloseTo(m.oz, 9);
    expect(b.x).toBeCloseTo(-m.ox, 9);
    expect(b.z).toBeCloseTo(-m.oz, 9);
    for (const p of [you, blocker]) {
      expect(isYard(worldToCell(p.x, p.z))).toBe(true);
      for (const solid of BASE_SOLIDS) expect(gap(p, solid)).toBeGreaterThanOrEqual(0.5);
    }
  });

  test('a gate is reached within GATE_NEAR of its mouth, from inside the base only', () => {
    expect(GATE_NEAR).toBe(8);
    for (const d of DIRS) {
      const m = GATE_MOUTHS[d];
      const inside = (along: number, across = 0) => gateReached(m.x - m.ox * along - m.oz * across, m.z - m.oz * along + m.ox * across);
      expect(inside(7.9)).toBe(d);
      expect(inside(1)).toBe(d);
      expect(inside(1, 7)).toBe(d); // along the wall, from the side
      expect(inside(8.1)).toBeNull();
      expect(inside(-0.5)).toBeNull(); // through it already: outside
    }
    expect(gateReached(0, 0)).toBeNull();
    expect(gateReached(blockSpots().you.x, blockSpots().you.z)).toBeNull();
    expect(gateReached(YARD_EDGE - 1, YARD_EDGE - 1)).toBeNull(); // a corner of the base is no gate
    // Where the gate's own block stands you is inside its reach, so the block's placing never takes you back out of it.
    for (const d of DIRS) expect(gateReached(gateSpots(d).you.x, gateSpots(d).you.z)).toBe(d);
  });

  test('each call is a fresh copy', () => {
    const a = gateSpots('N');
    a.blocker.x = 999;
    expect(gateSpots('N').blocker.x).not.toBe(999);
  });
});

// The line's state (stage 7, Task 5; Review Focus 3): what a shot, the gun put down and the walk out do to it.

const IVO = blockTargets(newGunLine())[0];
/** Mara where the block has her: after Ivo with no way on she stands where he stood. */
const MARA: ShotTarget = { kind: 'person', id: 'mara', x: IVO.x, z: IVO.z };
const OWN: ShotTarget = { kind: 'husk', id: OWN_HUSK, x: 0, z: 0, size: 1 };
const at = (over: Partial<GunLine>): GunLine => ({ ...newGunLine(), ...over });
const misses = (g: GunLine, n: number, way = true): void => {
  for (let i = 0; i < n; i++) fireLine(g, null, way);
};

describe('the way out', () => {
  test('known only with the exit found and its code read', () => {
    expect(wayOut({ 'm.exit': 30, 'm.code': 28 })).toBe(true);
    expect(wayOut({ 'm.exit': 30 })).toBe(false);
    expect(wayOut({ 'm.code': 28 })).toBe(false);
    expect(wayOut({})).toBe(false);
  });
});

describe('the block', () => {
  test('a new line: the block at the box, twenty bullets, nobody shot, and Ivo in your way', () => {
    expect(newGunLine()).toEqual({ phase: 'block', bullets: 20, shot: [], ownDown: false, trappedFor: 0, gate: null });
    expect(spotsOf(newGunLine())).toEqual(blockSpots());
    expect(blockerOf(newGunLine())).toBe('ivo');
  });

  test('A: Ivo hit with the way known is the flight', () => {
    const g = newGunLine();
    fireLine(g, IVO, true);
    expect(g).toMatchObject({ phase: 'flight', bullets: 19, shot: ['ivo'] });
  });

  test('B: Ivo hit with no way on is not the end of it: Mara is in your way at once, where he stood (A2)', () => {
    const g = newGunLine();
    fireLine(g, IVO, false);
    expect(g).toMatchObject({ phase: 'block', bullets: 19, shot: ['ivo'], gate: null });
    expect(spotsOf(g)).toEqual(blockSpots());
    expect(blockerOf(g)).toBe('mara');
    expect(blockTargets(g)).toEqual([MARA]);
    expect(lineEnding(g)).toBeNull();
  });

  test('B: then Mara hit with no way on is trapped: people shot, and only then', () => {
    const g = newGunLine();
    fireLine(g, IVO, false);
    fireLine(g, null, false);
    expect(g).toMatchObject({ phase: 'block', bullets: 18, shot: ['ivo'] });
    fireLine(g, MARA, false);
    expect(g).toMatchObject({ phase: 'trapped', bullets: 17, shot: ['ivo', 'mara'] });
    expect(blockerOf(g)).toBeNull();
    expect(lineEnding(g)).toBeNull();
  });

  test('with a way on, Mara meets you at the gate you leave by: the block again, at that gate, and her shot is the flight once more', () => {
    const g = newGunLine();
    fireLine(g, IVO, true);
    expect(g.phase).toBe('flight');
    expect(blockTargets(g)).toEqual([]); // nobody is in your way on the run
    meetAtGate(g, 'E');
    expect(g).toMatchObject({ phase: 'block', bullets: 19, shot: ['ivo'], gate: 'E' });
    expect(spotsOf(g)).toEqual(gateSpots('E'));
    const mara = blockTargets(g)[0];
    expect(mara).toEqual({ kind: 'person', id: 'mara', x: gateSpots('E').blocker.x, z: gateSpots('E').blocker.z });
    fireLine(g, mara, true);
    expect(g).toMatchObject({ phase: 'flight', bullets: 18, shot: ['ivo', 'mara'] });
    // Nobody is left to block: a gate is only a gate.
    meetAtGate(g, 'N');
    expect(g.phase).toBe('flight');
    expect(blockTargets(g)).toEqual([]);
  });

  test('a gate is a block only on the flight, and only while someone is still to come', () => {
    for (const phase of ['block', 'door', 'trapped', 'caught', 'out', 'done'] as const) {
      const g = at({ phase, shot: ['ivo'] });
      meetAtGate(g, 'S');
      expect(g).toEqual(at({ phase, shot: ['ivo'] }));
    }
  });

  test('the way on shut on the flight: whoever is still to block you is in your way where Ivo stood, and with nobody left it is trapped (NF-1)', () => {
    const g = at({ phase: 'flight', shot: ['ivo'], bullets: 19 });
    wayShut(g);
    expect(g).toMatchObject({ phase: 'block', bullets: 19, shot: ['ivo'], gate: null });
    expect(spotsOf(g)).toEqual(blockSpots());
    expect(blockTargets(g)).toEqual([{ kind: 'person', id: 'mara', x: blockSpots().blocker.x, z: blockSpots().blocker.z }]);
    // She shot there, with no way on: nobody is left, and it is trapped.
    fireLine(g, blockTargets(g)[0], false);
    expect(g).toMatchObject({ phase: 'trapped', bullets: 18, shot: ['ivo', 'mara'] });
    // Shut after she was shot in a gate: trapped at once.
    const past = at({ phase: 'flight', shot: ['ivo', 'mara'], gate: 'E' });
    wayShut(past);
    expect(past.phase).toBe('trapped');
    // Only the flight has a way to shut.
    for (const phase of ['block', 'door', 'trapped', 'caught', 'out', 'done'] as const) {
      const still = at({ phase, shot: ['ivo'] });
      wayShut(still);
      expect(still).toEqual(at({ phase, shot: ['ivo'] }));
    }
  });

  test("Mara's block ends as Ivo's does: the gun put down is caught, and so is the last bullet, hit or miss", () => {
    const down = at({ phase: 'flight', shot: ['ivo'], bullets: 19 });
    meetAtGate(down, 'W');
    putDown(down);
    expect(lineEnding(down)).toBe(9);
    for (const hit of [true, false]) {
      const g = at({ phase: 'flight', shot: ['ivo'], bullets: 1 });
      meetAtGate(g, 'W');
      fireLine(g, hit ? blockTargets(g)[0] : null, true);
      expect(g).toMatchObject({ phase: 'caught', bullets: 0, shot: hit ? ['ivo', 'mara'] : ['ivo'] });
    }
  });

  test('C: nineteen misses stay in the block, and the twentieth is caught: ending 9', () => {
    const g = newGunLine();
    misses(g, 19);
    expect(g).toMatchObject({ phase: 'block', bullets: 1, shot: [] });
    expect(lineEnding(g)).toBeNull();
    fireLine(g, null, true);
    expect(g).toMatchObject({ phase: 'caught', bullets: 0 });
    expect(lineEnding(g)).toBe(9);
  });

  test('the last bullet leaves an empty gun, hit or miss: caught, with or without a way out', () => {
    for (const way of [true, false]) {
      const g = newGunLine();
      misses(g, 19, way);
      fireLine(g, IVO, way);
      expect(g).toMatchObject({ phase: 'caught', bullets: 0, shot: ['ivo'] });
    }
  });

  test('D: the gun put down is caught in the block, and nothing anywhere else', () => {
    const g = newGunLine();
    putDown(g);
    expect(g.phase).toBe('caught');
    for (const phase of ['flight', 'door', 'trapped', 'out', 'done'] as const) {
      const h = at({ phase });
      putDown(h);
      expect(h.phase).toBe(phase);
    }
  });
});

describe('the door', () => {
  test('E: your own Husk hit is down, and the line stays at the door', () => {
    const g = at({ phase: 'door', bullets: 19, shot: ['ivo'] });
    fireLine(g, OWN, true);
    expect(g).toMatchObject({ phase: 'door', bullets: 18, ownDown: true });
  });

  test('F: misses down to one bullet stay at the door, and that bullet still fires: it can free your own Husk (SL-2)', () => {
    const g = at({ phase: 'door', bullets: 19, shot: ['ivo'] });
    misses(g, 18);
    expect(g).toMatchObject({ phase: 'door', bullets: 1, ownDown: false });
    expect(lineEnding(g)).toBeNull();
    fireLine(g, OWN, true);
    expect(g).toMatchObject({ phase: 'door', bullets: 0, ownDown: true });
    leaveAlone(g);
    expect(lineEnding(g)).toBe(5);
  });

  test('F: the gun emptied at the door with your own Husk standing is caught, as an empty gun is in the block (Decision 14)', () => {
    const g = at({ phase: 'door', bullets: 19, shot: ['ivo'] });
    misses(g, 19);
    expect(g).toMatchObject({ phase: 'caught', bullets: 0, ownDown: false });
    expect(lineEnding(g)).toBe(9);
  });

  test('G: with your own Husk down, misses down to one bullet, and to none, stay at the door', () => {
    const g = at({ phase: 'door', bullets: 19, shot: ['ivo'], ownDown: true });
    misses(g, 18);
    expect(g).toMatchObject({ phase: 'door', bullets: 1 });
    fireLine(g, null, true);
    expect(g).toMatchObject({ phase: 'door', bullets: 0 });
  });

  test('H: walking out needs your own Husk down, and is ending 5', () => {
    const g = at({ phase: 'door', bullets: 19 });
    leaveAlone(g);
    expect(g.phase).toBe('door');
    g.ownDown = true;
    leaveAlone(g);
    expect(g.phase).toBe('out');
    expect(lineEnding(g)).toBe(5);
    const block = at({ ownDown: true });
    leaveAlone(block);
    expect(block.phase).toBe('block');
  });

  test('reaching the door: with a bullet it is the door, with none it is caught, and only from the flight (SL-2)', () => {
    const phaseAt = (bullets: number) => {
      const g = at({ phase: 'flight', bullets });
      reachDoor(g);
      return g.phase;
    };
    expect([19, 2, 1, 0].map(phaseAt)).toEqual(['door', 'door', 'door', 'caught']);
    const g = newGunLine();
    reachDoor(g);
    expect(g.phase).toBe('block');
  });
});

describe('elsewhere', () => {
  test('a shot in the flight, trapped or once done changes nothing', () => {
    for (const phase of ['flight', 'trapped', 'caught', 'out', 'done'] as const) {
      const g = at({ phase, bullets: 7 });
      fireLine(g, IVO, true);
      fireLine(g, OWN, true);
      fireLine(g, null, true);
      expect(g).toEqual(at({ phase, bullets: 7 }));
    }
  });

  test('with no bullets a shot is ignored', () => {
    const g = at({ phase: 'door', bullets: 0 });
    fireLine(g, OWN, true);
    expect(g).toEqual(at({ phase: 'door', bullets: 0 }));
  });

  test('only out and caught are numbered endings', () => {
    const of = (phase: GunLine['phase']) => lineEnding(at({ phase }));
    expect((['block', 'flight', 'door', 'trapped', 'caught', 'out', 'done'] as const).map(of)).toEqual([null, null, null, null, 9, 5, null]);
  });
});

describe('the targets', () => {
  test('the block has whoever is in your way where they stand: Ivo, then Mara, then nobody', () => {
    expect(IVO.kind).toBe('person');
    expect(IVO).toMatchObject({ kind: 'person', id: 'ivo' });
    expect(IVO.x).toBeCloseTo(17.6, 6);
    expect(IVO.z).toBeCloseTo(-4.65, 6);
    expect(blockTargets(newGunLine())).toHaveLength(1);
    expect(blockTargets(at({ shot: ['ivo'] }))).toEqual([MARA]);
    expect(blockTargets(at({ shot: ['ivo', 'mara'] }))).toEqual([]);
    expect(blockTargets(at({ phase: 'flight', shot: ['ivo'] }))).toEqual([]);
  });

  test('the door has your own Husk where the layout stands it, at size 1, until it is down', () => {
    const L = standLayout(createWorld(1).exit, 1, [OWN_HUSK], []);
    expect(doorTargets(at({ phase: 'door' }), L)).toEqual([{ kind: 'husk', id: 0, x: L.husks[0].x, z: L.husks[0].z, size: 1 }]);
    expect(doorTargets(at({ phase: 'door', ownDown: true }), L)).toEqual([]);
  });
});
