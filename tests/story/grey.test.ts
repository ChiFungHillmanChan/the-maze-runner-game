import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { resolveCircle } from '../../src/game/collision';
import { isBelow, BURROW_ORIGIN } from '../../src/story/burrow';
import { GARDEN_SPOT } from '../../src/story/deep';
import {
  FIVE, GREY_ENTRY, GREY_OPENING, GREY_ORIGIN, GREY_SPAN, GREY_WORLDS, MAZE_CELL, MAZE_EXIT, MAZE_START, MAZE_WALLS, OUT_NEAR, OUT_TOUCH,
  SIT_REACH, firstReached, greyBoxList, greyBoxesNear, greySite, greyWorld, heroSpot, homeSpot, inWorld, isGray, mazeCellAt, mazeSteps,
  newTrip, runSeconds, shutsAt, sitBeside, sixthShown, tripStep, visitStep, wallDistance, worldsShown, type GreyFrom, fromOpening,
} from '../../src/story/grey';
import { N, cellCenter, cellIdx } from '../../src/core/grid';
import { newGrey } from '../../src/story/greySave';

const FROM: GreyFrom = { x: 2, z: -306, yaw: 0, way: 'hole' };
const night = (day: number, t: number) => ({ day, phase: 'night' as const, t });
const dawn = (day: number, t: number) => ({ day, phase: 'dawn' as const, t });
const day = (d: number, t: number) => ({ day: d, phase: 'day' as const, t });
const at = (x: number, z: number) => ({ x, z });
const R = CONFIG.PLAYER.radius;

describe('the zone: a box off the grid (isGray, as the burrow\'s isBelow)', () => {
  test('in the grey from the wall out past the worlds; nowhere on the grid, below or in the garden', () => {
    expect(isGray(GREY_ENTRY.x, GREY_ENTRY.z)).toBe(true);
    for (const w of GREY_WORLDS) expect(isGray(w.x, w.z), w.id).toBe(true);
    expect(isGray(GREY_ORIGIN.x + GREY_SPAN, GREY_ORIGIN.z - GREY_SPAN)).toBe(true);
    const half = (CONFIG.GRID * CONFIG.CELL) / 2;
    for (const [x, z] of [[0, 0], [half, half], [-half, -half], [half, -half], [-half, half], [BURROW_ORIGIN.x, BURROW_ORIGIN.z], [GARDEN_SPOT.x, GARDEN_SPOT.z]]) {
      expect(isGray(x, z), `${x},${z}`).toBe(false);
    }
    for (const w of GREY_WORLDS) expect(isBelow(w.x, w.z)).toBe(false);
  });

  test('you come out 4.5 m from the wall, facing away from it, into the grey, the chase camera clear of the wall', () => {
    expect(wallDistance(GREY_ENTRY)).toBeCloseTo(4.5 - CONFIG.WALL_T / 2, 9);
    expect(wallDistance(GREY_ENTRY)).toBeGreaterThan(CONFIG.CHASE.back + 0.5);
    expect(GREY_ENTRY.yaw).toBe(0); // north, -z: the wall is behind you
    expect(GREY_ENTRY.x).toBe(GREY_ORIGIN.x); // in front of the opening
  });

  test('the five stand about 600 m out (three minutes\' walk), the sixth furthest, smallest', () => {
    const dist = (w: { x: number; z: number }) => Math.hypot(w.x - GREY_ENTRY.x, w.z - GREY_ENTRY.z);
    for (const id of FIVE) {
      const w = greyWorld(id);
      expect(dist(w), id).toBeGreaterThan(540);
      expect(dist(w), id).toBeLessThan(640);
      expect(w.size).toBe(12);
      expect(w.hero).not.toBeNull();
    }
    const maze = greyWorld('maze');
    expect(maze.year).toBe(2009);
    expect(Math.min(...FIVE.map((id) => greyWorld(id).year))).toBeGreaterThan(maze.year);
    expect(dist(maze)).toBeGreaterThan(Math.max(...FIVE.map((id) => dist(greyWorld(id)))));
    expect(maze.size).toBeLessThan(12);
    expect(maze.hero).toBeNull();
    expect(GREY_WORLDS.map((w) => w.text)).toEqual(['grey.jump', 'grey.rally', 'grey.pal', 'grey.signal', 'grey.untitled', 'grey.maze']);
  });

  test('no two worlds overlap, and each solid lies inside its world', () => {
    for (const a of GREY_WORLDS) for (const b of GREY_WORLDS) {
      if (a === b) continue;
      expect(Math.abs(a.x - b.x) > (a.size + b.size) / 2 || Math.abs(a.z - b.z) > (a.size + b.size) / 2, `${a.id}/${b.id}`).toBe(true);
    }
    for (const w of GREY_WORLDS) {
      for (const [x0, x1, z0, z1] of [...w.solids, ...(w.id === 'maze' ? MAZE_WALLS : [])]) {
        expect(x0 < x1 && z0 < z1).toBe(true);
        for (const v of [x0, x1, z0, z1]) expect(Math.abs(v), w.id).toBeLessThanOrEqual(w.size / 2);
      }
      if (w.hero) expect(Math.max(Math.abs(w.hero.x), Math.abs(w.hero.z)), w.id).toBeLessThan(w.size / 2 - 1);
    }
  });
});

describe('MAZE!!: a 3 × 3 maze, three steps from its start to its exit', () => {
  test('three steps, in from the south into the middle column, out at the north-east cell', () => {
    expect(mazeSteps()).toBe(3);
    expect(MAZE_START).toEqual([1, 2]);
    expect(MAZE_EXIT).toEqual([2, 0]);
  });

  test('cells by local metres; none outside the 3 × 3', () => {
    expect(mazeCellAt(0, 0)).toEqual([1, 1]);
    expect(mazeCellAt(MAZE_CELL, -MAZE_CELL)).toEqual([2, 0]);
    expect(mazeCellAt(0, MAZE_CELL * 1.6)).toBeNull();
    expect(mazeCellAt(-MAZE_CELL * 1.6, 0)).toBeNull();
  });

  test('its walls let you in at the start only: a walk round the outside never reaches the exit cell', () => {
    const m = greyWorld('maze'), boxes = greyBoxList({ way: 'hole', shut: false, sixth: true });
    // Walk at the exit cell from outside, north of it, east of it: the walls stop you outside.
    for (const [sx, sz, dx, dz] of [[MAZE_CELL, -3.2, 0, 1], [3.2, -MAZE_CELL, -1, 0]] as const) {
      let p = { x: m.x + sx, z: m.z + sz };
      for (let i = 0; i < 60; i++) p = resolveCircle(p.x + dx * 0.05, p.z + dz * 0.05, R, greyBoxesNear(boxes, p.x, p.z));
      expect(firstReached({ seen: [...FIVE], sat: false }, p)).toBe(false);
    }
    // In through the start's gap, north, east, north: at the exit.
    let p = { x: m.x, z: m.z + 3.2 };
    const legs: [number, number, number][] = [[0, -1, 3.2 + MAZE_CELL], [1, 0, MAZE_CELL], [0, -1, MAZE_CELL]];
    for (const [dx, dz, len] of legs) {
      for (let s = 0; s < len / 0.05; s++) p = resolveCircle(p.x + dx * 0.05, p.z + dz * 0.05, R, greyBoxesNear(boxes, p.x, p.z));
    }
    expect(mazeCellAt(p.x - m.x, p.z - m.z)).toEqual([2, 0]);
    expect(firstReached({ seen: [...FIVE], sat: false }, p)).toBe(true);
  });
});

describe('the trip: out through an opening, home through it, or Off the Map', () => {
  test('a 03:00 hole shuts at that night\'s dawn (the 05:00 hotfix); a door at the next build', () => {
    expect(shutsAt('hole', night(2, 120))).toEqual(dawn(2, 0));
    expect(shutsAt('door', night(2, 30))).toEqual(night(2, CONFIG.WAVE_TIMES[1]));
    expect(shutsAt('door', night(2, 120))).toEqual(night(3, CONFIG.WAVE_TIMES[0]));
    expect(shutsAt('door', day(4, 100))).toEqual(night(4, CONFIG.WAVE_TIMES[0]));
    expect(runSeconds(dawn(2, 0))).toBeGreaterThan(runSeconds(night(2, 149)));
    expect(runSeconds(day(3, 0))).toBeGreaterThan(runSeconds(dawn(2, 14)));
  });

  test('behind the wall\'s line while it is open: home, back where you came from, facing in', () => {
    const trip = newTrip(FROM, night(1, 120));
    expect(tripStep(trip, GREY_ENTRY, night(1, 121))).toBe('none');
    expect(tripStep(trip, at(GREY_ORIGIN.x, GREY_ORIGIN.z), night(1, 122))).toBe('home');
    expect(homeSpot(FROM)).toEqual({ x: FROM.x, z: FROM.z, yaw: Math.PI });
  });

  test('the opening shuts with you within 30 m of the wall: Off the Map; further out, not yet', () => {
    const near = newTrip(FROM, night(1, 120));
    expect(tripStep(near, at(GREY_ORIGIN.x + 40, GREY_ORIGIN.z - OUT_NEAR + 1), dawn(1, 0))).toBe('out');
    const far = newTrip(FROM, night(1, 120));
    expect(tripStep(far, at(GREY_ORIGIN.x, GREY_ORIGIN.z - OUT_NEAR - 5), dawn(1, 0))).toBe('none');
    expect(far.shut).toBe(true);
    // Shut, 29 m out is no longer near enough: only the wall itself now.
    expect(tripStep(far, at(GREY_ORIGIN.x, GREY_ORIGIN.z - OUT_NEAR + 1), dawn(1, 5))).toBe('none');
    expect(tripStep(far, at(GREY_ORIGIN.x + 300, GREY_ORIGIN.z - CONFIG.WALL_T / 2 - OUT_TOUCH), day(3, 10))).toBe('out');
  });

  test('a door: shut at the next build; a given end wins', () => {
    const trip = newTrip({ ...FROM, way: 'door' }, night(2, 10));
    expect(tripStep(trip, GREY_ENTRY, night(2, CONFIG.WAVE_TIMES[1] - 0.1))).toBe('none');
    expect(tripStep(trip, GREY_ENTRY, night(2, CONFIG.WAVE_TIMES[1]))).toBe('out');
    const given = newTrip({ ...FROM, way: 'door' }, night(2, 10), night(2, 20));
    expect(tripStep(given, GREY_ENTRY, night(2, 20))).toBe('out');
  });

  test('the trip keeps its own copy of where it came from', () => {
    const from = { ...FROM };
    const trip = newTrip(from, night(1, 120));
    from.x = 99;
    expect(trip.from.x).toBe(FROM.x);
  });
});

describe('the worlds: seen, sat with, the sixth, The First Game', () => {
  test('walking into one of the five sees it, once; MAZE!! is shown once all five are seen and none sat with', () => {
    const g = newGrey();
    expect(worldsShown(g).map((w) => w.id)).toEqual(FIVE);
    expect(visitStep(g, GREY_ENTRY)).toBeNull();
    for (const id of FIVE) {
      expect(sixthShown(g)).toBe(false);
      const w = greyWorld(id);
      expect(visitStep(g, at(w.x + 4, w.z - 4)), id).toBe(id);
      expect(visitStep(g, at(w.x, w.z))).toBeNull();
    }
    expect(g.seen).toEqual(FIVE);
    expect(sixthShown(g)).toBe(true);
    expect(worldsShown(g).map((w) => w.id)).toContain('maze');
    expect(sixthShown({ ...g, sat: true })).toBe(false);
  });

  test('the edge of a world: inside its footprint counts, past it not', () => {
    const w = greyWorld('pal');
    expect(inWorld(w, at(w.x + 6.5, w.z))).toBe(true);
    expect(inWorld(w, at(w.x + 7, w.z))).toBe(false);
  });

  test('The First Game only with MAZE!! shown, at its exit cell', () => {
    const m = greyWorld('maze'), exit = greySite('first').site!;
    expect(mazeCellAt(exit.x - m.x, exit.z - m.z)).toEqual([2, 0]);
    expect(firstReached({ seen: [...FIVE], sat: false }, exit)).toBe(true);
    expect(firstReached({ seen: FIVE.slice(0, 4), sat: false }, exit)).toBe(false);
    expect(firstReached({ seen: [...FIVE], sat: true }, exit)).toBe(false);
  });

  test('Sit beside a protagonist: within reach of one of the five, none in MAZE!!', () => {
    for (const id of FIVE) {
      const h = heroSpot(greyWorld(id))!;
      expect(h.yaw).toBe(Math.PI); // facing the way you come, waiting
      expect(sitBeside(at(h.x, h.z + SIT_REACH - 0.1))?.id, id).toBe(id);
      expect(sitBeside(at(h.x, h.z + SIT_REACH + 0.2)), id).toBeNull();
    }
    expect(heroSpot(greyWorld('maze'))).toBeNull();
  });

  test('the endings\' sites: the opening, the protagonist sat with, MAZE!!\'s exit', () => {
    expect(greySite('out').site).toEqual({ x: GREY_ORIGIN.x, z: GREY_ORIGIN.z - OUT_NEAR / 2, yaw: Math.PI });
    expect(greySite('stay', greyWorld('signal')).site).toEqual(heroSpot(greyWorld('signal')));
    for (const id of ['out', 'stay', 'first'] as const) expect(isGray(greySite(id).site!.x, greySite(id).site!.z)).toBe(true);
  });
});

describe('the zone\'s collision', () => {
  const walk = (boxes: ReturnType<typeof greyBoxList>, from: { x: number; z: number }, dx: number, dz: number, steps: number) => {
    let p = from;
    for (let i = 0; i < steps; i++) p = resolveCircle(p.x + dx * 0.05, p.z + dz * 0.05, R, greyBoxesNear(boxes, p.x, p.z));
    return p;
  };

  test('the wall stops you either side of the opening; the open opening lets you behind its line; shut, it stops you', () => {
    const open = greyBoxList({ way: 'hole', shut: false, sixth: false });
    const beside = walk(open, at(GREY_ORIGIN.x + 10, GREY_ORIGIN.z - 3), 0, 1, 200);
    expect(wallDistance(beside)).toBeCloseTo(R, 6);
    const through = walk(open, at(GREY_ORIGIN.x, GREY_ORIGIN.z - 3), 0, 1, 80);
    expect(wallDistance(through)).toBeLessThan(0);
    const shut = greyBoxList({ way: 'hole', shut: true, sixth: false });
    expect(wallDistance(walk(shut, at(GREY_ORIGIN.x, GREY_ORIGIN.z - 3), 0, 1, 200))).toBeCloseTo(R, 6);
  });

  test('a door is narrower than a hole', () => {
    const door = greyBoxList({ way: 'door', shut: false, sixth: false });
    const offDoor = walk(door, at(GREY_ORIGIN.x + GREY_OPENING.door.w / 2 + 0.5, GREY_ORIGIN.z - 3), 0, 1, 200);
    expect(wallDistance(offDoor)).toBeGreaterThan(0);
    const hole = greyBoxList({ way: 'hole', shut: false, sixth: false });
    expect(wallDistance(walk(hole, at(GREY_ORIGIN.x + GREY_OPENING.door.w / 2 + 0.5, GREY_ORIGIN.z - 3), 0, 1, 200))).toBeLessThan(0);
  });

  test('the edges stop you: the grey is endless to look at, not to walk', () => {
    const boxes = greyBoxList({ way: 'hole', shut: false, sixth: false });
    const north = walk(boxes, at(GREY_ORIGIN.x, GREY_ORIGIN.z - GREY_SPAN + 3), 0, -1, 200);
    expect(north.z).toBeGreaterThan(GREY_ORIGIN.z - GREY_SPAN);
    const east = walk(boxes, at(GREY_ORIGIN.x + GREY_SPAN - 3, GREY_ORIGIN.z - 50), 1, 0, 200);
    expect(east.x).toBeLessThan(GREY_ORIGIN.x + GREY_SPAN);
    expect(isGray(north.x, north.z) && isGray(east.x, east.z)).toBe(true);
  });

  test('a protagonist stands solid; MAZE!!\'s walls only once it is shown', () => {
    const h = heroSpot(greyWorld('pal'))!;
    const boxes = greyBoxList({ way: 'hole', shut: false, sixth: false });
    const p = walk(boxes, at(h.x, h.z + 3), 0, -1, 80);
    expect(Math.hypot(p.x - h.x, p.z - h.z)).toBeGreaterThan(0.4);
    const m = greyWorld('maze');
    expect(greyBoxesNear(boxes, m.x, m.z)).toEqual([]);
    expect(greyBoxesNear(greyBoxList({ way: 'hole', shut: false, sixth: true }), m.x, m.z).length).toBe(MAZE_WALLS.length);
  });

  test('only the boxes near the point: a step never queries the whole wall', () => {
    const boxes = greyBoxList({ way: 'hole', shut: false, sixth: false });
    const near = greyBoxesNear(boxes, GREY_ENTRY.x, GREY_ENTRY.z);
    expect(near.length).toBeGreaterThan(0);
    expect(near.length).toBeLessThan(boxes.length);
    expect(greyBoxesNear(boxes, GREY_ORIGIN.x + 300, GREY_ORIGIN.z - 300)).toEqual([]);
  });
});

describe("fromOpening: where a trip out begins (stage 08's way out handed to the grey)", () => {
  test('1 m in from the wall on the maze side, facing out; the pink stretch shuts like a hole, a door like a door', () => {
    const west = cellIdx(0, 10), c = cellCenter(west);
    expect(fromOpening(west, 'W', 'pink')).toEqual({ x: c.x - (CONFIG.CELL / 2 - 1), z: c.z, yaw: -Math.PI / 2, way: 'hole' });
    const north = cellIdx(7, 0), n = cellCenter(north);
    const f = fromOpening(north, 'N', 'door');
    expect([f.x, f.z, f.yaw, f.way]).toEqual([n.x, n.z - (CONFIG.CELL / 2 - 1), 0, 'door']);
    const s = fromOpening(cellIdx(3, N - 1), 'S', 'hole'), e = fromOpening(cellIdx(N - 1, 3), 'E', 'hole');
    expect([s.yaw, e.yaw]).toEqual([Math.PI, Math.PI / 2]);
    expect(s.z).toBeGreaterThan(cellCenter(cellIdx(3, N - 1)).z);
    expect(e.x).toBeGreaterThan(cellCenter(cellIdx(N - 1, 3)).x);
  });
});
