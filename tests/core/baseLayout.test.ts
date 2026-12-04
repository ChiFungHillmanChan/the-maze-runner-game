import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  BASE_PATHS, BASE_PROPS, BASE_SOLIDS, BEDROLL_ANCHOR, HOUSE_ROOMS, HOUSE_SIGHT_WALLS, SPAWN, TREES, WALKIN_HOUSES, doorStep, footprint, frontOf,
  hasFront, houseWalls, placeTrees, roomAt, toWorld, type BaseBox, type BaseKind, type BaseProp,
} from '../../src/core/baseLayout';
import { HOUSE_FORMS, isWalkIn, roomBox } from '../../src/core/houseForm';
import { furnitureBoxes } from '../../src/core/houseRooms';

// The base's layout is in world metres from its centre (the hatch at 0, 0); north is -z. Nothing here names a cell.

const R = CONFIG.PLAYER.radius;
/** Metres from the base centre to the inner face of its walls. */
const WALL_FACE = ((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2 - CONFIG.WALL_T / 2;
/** The gates sit at the middle of each side, in the wall line. */
const GATE = WALL_FACE + CONFIG.WALL_T / 2;

const of = (kind: BaseKind) => BASE_PROPS.filter((p) => p.kind === kind);
const one = (kind: BaseKind): BaseProp => {
  const list = of(kind);
  expect(list).toHaveLength(1);
  return list[0];
};
const trunkBox = (t: { x: number; z: number; r: number }): BaseBox => ({ minX: t.x - t.r, maxX: t.x + t.r, minZ: t.z - t.r, maxZ: t.z + t.r });
/** Metres between two boxes (0 when they touch or overlap). */
const gap = (a: BaseBox, b: BaseBox) => Math.hypot(Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ));
const overlap = (a: BaseBox, b: BaseBox) => a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
const inside = (p: { x: number; z: number }, b: BaseBox) => p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ;
/** True when a player circle at (x, z) overlaps the box. */
const hits = (x: number, z: number, b: BaseBox) => {
  const dx = x - Math.min(Math.max(x, b.minX), b.maxX), dz = z - Math.min(Math.max(z, b.minZ), b.maxZ);
  return dx * dx + dz * dz < R * R;
};
const centreOf = (b: BaseBox) => ({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 });
const same = (a: BaseBox, b: BaseBox) => a.minX === b.minX && a.maxX === b.maxX && a.minZ === b.minZ && a.maxZ === b.maxZ;

const cage = () => one('cage');
const shelter = () => one('shelter');

describe('the base layout (spec §5.3)', () => {
  test('it holds the hatch, four fields, the pen, six huts, the shelter, the houses, the Chart House, the bell tower and the campfire', () => {
    const counts = Object.fromEntries(['cage', 'field', 'pen', 'hut', 'shelter', 'cookhouse', 'healer', 'workshop', 'chartHouse', 'bellTower', 'campfire']
      .map((k) => [k, of(k as BaseKind).length]));
    expect(counts).toEqual({ cage: 1, field: 4, pen: 1, hut: 6, shelter: 1, cookhouse: 1, healer: 1, workshop: 1, chartHouse: 1, bellTower: 1, campfire: 1 });
    expect(new Set(BASE_PROPS.map((p) => p.id)).size).toBe(BASE_PROPS.length);
    expect(cage()).toMatchObject({ x: 0, z: 0, w: 3, d: 3, solid: true });
    for (const f of [...of('field'), ...of('herbBed')]) expect(f.solid).toBe(false); // walkable
    expect(shelter().solid).toBe(false); // walked into: its walls are solid instead (BASE_SOLIDS)
    for (const p of BASE_PROPS) if (p.kind !== 'field' && p.kind !== 'herbBed' && p.kind !== 'shelter') expect(p.solid).toBe(true);
  });

  test('the duty board, woodpile and herb bed are in the layout (ruling C12)', () => {
    expect(of('board')).toHaveLength(1);
    expect(of('woodpile')).toHaveLength(1);
    expect(of('herbBed')).toHaveLength(1);
    expect(BASE_PROPS.find((p) => p.id === 'dutyBoard')).toMatchObject({ kind: 'board', w: 2.4, d: 0.3, solid: true });
    expect(BASE_PROPS.find((p) => p.id === 'woodpile')).toMatchObject({ kind: 'woodpile', w: 3, d: 1.5, turn: 1, solid: true });
    expect(BASE_PROPS.find((p) => p.id === 'herbBed')).toMatchObject({ kind: 'herbBed', w: 8, d: 4, solid: false });
    // The board is by the cross path where everyone passes, the woodpile by the workshop, the herb bed by the healer's.
    const near = (a: BaseProp, b: BaseProp) => gap(footprint(a), footprint(b));
    expect(near(one('board'), one('cookhouse'))).toBeLessThan(15);
    expect(near(one('woodpile'), one('workshop'))).toBeLessThan(15);
    expect(near(one('herbBed'), one('healer'))).toBeLessThan(15);
  });

  test('turn 1 swaps the width and depth of a footprint', () => {
    const p: BaseProp = { id: 't', kind: 'hut', x: 10, z: -20, w: 6, d: 2, turn: 0, solid: true };
    expect(footprint(p)).toEqual({ minX: 7, maxX: 13, minZ: -21, maxZ: -19 });
    expect(footprint({ ...p, turn: 1 })).toEqual({ minX: 9, maxX: 11, minZ: -23, maxZ: -17 });
  });

  test('each quadrant holds its part: forest NW, fields and pen NE, huts and shelter SE, the houses SW', () => {
    const quadrant = (p: { x: number; z: number }) => `${p.z < 0 ? 'N' : 'S'}${p.x < 0 ? 'W' : 'E'}`;
    for (const t of TREES) expect(quadrant(t)).toBe('NW');
    for (const k of ['field', 'pen', 'chartHouse'] as const) for (const p of of(k)) expect(quadrant(p)).toBe('NE');
    for (const k of ['hut', 'shelter', 'campfire'] as const) for (const p of of(k)) expect(quadrant(p)).toBe('SE');
    for (const k of ['cookhouse', 'healer', 'workshop'] as const) expect(quadrant(one(k))).toBe('SW');
    expect(BASE_PROPS.filter((p) => quadrant(p) === 'NW')).toEqual([]); // only trees there
  });

  test('ruling R2: the Chart House and the campfire stand at the hatch-side corners of NE and SE', () => {
    const nearestTo = (q: (p: BaseProp) => boolean) =>
      BASE_PROPS.filter((p) => p.kind !== 'cage' && q(p)).reduce((a, b) => (gap(footprint(a), footprint(cage())) <= gap(footprint(b), footprint(cage())) ? a : b));
    expect(nearestTo((p) => p.x > 0 && p.z < 0).kind).toBe('chartHouse');
    expect(nearestTo((p) => p.x > 0 && p.z > 0).kind).toBe('campfire');
  });

  test('the bell tower stands beside the east gate', () => {
    const gate = { minX: GATE, maxX: GATE, minZ: 0, maxZ: 0 };
    const tower = one('bellTower');
    for (const p of BASE_PROPS) if (p !== tower) expect(gap(footprint(tower), gate)).toBeLessThan(gap(footprint(p), gate));
    expect(gap(footprint(tower), gate)).toBeLessThan(16);
  });

  test('every prop and trunk lies inside the base, 6 m clear of its walls', () => {
    const limit = WALL_FACE - 6;
    for (const b of [...BASE_PROPS.map(footprint), ...TREES.map(trunkBox), ...BASE_SOLIDS]) {
      expect(Math.max(-b.minX, b.maxX, -b.minZ, b.maxZ)).toBeLessThanOrEqual(limit);
    }
  });

  test('no two solid props overlap, nor any trunk a prop or another trunk', () => {
    const solid = [...BASE_PROPS.filter((p) => p.solid || p.kind === 'shelter').map(footprint), ...TREES.map(trunkBox)];
    for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) expect(overlap(solid[i], solid[j])).toBe(false);
  });

  test('nothing solid (nor a field) within 4 m of the two 8 m cross paths, or within 6 m of the hatch, but the hatch rim', () => {
    const rim = footprint(cage());
    const solids = BASE_SOLIDS.filter((b) => !same(b, rim));
    expect(solids).toHaveLength(BASE_SOLIDS.length - 1); // the rim is in the list once
    for (const b of [...solids, ...of('field').map(footprint), ...of('herbBed').map(footprint)]) {
      // The paths are |x| <= 4 and |z| <= 4; 4 m more each side is kept clear (ruling R2).
      expect(b.minX >= 8 || b.maxX <= -8).toBe(true);
      expect(b.minZ >= 8 || b.maxZ <= -8).toBe(true);
      expect(gap(b, rim)).toBeGreaterThanOrEqual(6);
    }
  });

  test('BASE_SOLIDS: each walk-in house as its walls (the door left open) and big furniture, each other solid prop as its footprint, the shelter as three walls open at the front, each trunk as its square', () => {
    const key = (b: BaseBox) => [b.minX, b.maxX, b.minZ, b.maxZ].map((v) => v.toFixed(4)).join();
    const keys = BASE_SOLIDS.map(key);
    for (const p of BASE_PROPS) if (p.solid && !isWalkIn(p.kind)) expect(keys).toContain(key(footprint(p)));
    for (const p of WALKIN_HOUSES) for (const b of houseWalls(p, false)) expect(keys).toContain(key(b));
    for (const t of TREES) expect(keys).toContain(key(trunkBox(t)));
    const s = footprint(shelter());
    const walls = BASE_SOLIDS.filter((b) => b.minX >= s.minX && b.maxX <= s.maxX && b.minZ >= s.minZ && b.maxZ <= s.maxZ);
    expect(walls).toHaveLength(3);
    const houseBoxes = WALKIN_HOUSES.reduce((n, p) => n + houseWalls(p, false).length + furnitureBoxes(p.id, p.kind).length, 0);
    expect(BASE_SOLIDS).toHaveLength(BASE_PROPS.filter((p) => p.solid && !isWalkIn(p.kind)).length + houseBoxes + 3 + TREES.length);
    // The front is open: its middle is clear of every wall by a player width, and the back middle is not.
    const step = doorStep(shelter());
    const mid = { x: (step.x + shelter().x) / 2, z: (step.z + shelter().z) / 2 };
    expect(walls.some((b) => hits(mid.x, mid.z, b))).toBe(false);
    const back = { x: 2 * shelter().x - mid.x, z: 2 * shelter().z - mid.z };
    expect(walls.some((b) => hits(back.x, back.z, b) || inside(back, b))).toBe(true);
  });

  describe('the walk-in houses (base detail part 6)', () => {
    test('eleven houses: the cookhouse, healer, workshop, Chart House, bell tower and six huts; the shelter is not one', () => {
      expect(WALKIN_HOUSES.map((p) => p.id).sort()).toEqual(['bellTower', 'chartHouse', 'cookhouse', 'healer', 'hut1', 'hut2', 'hut3', 'hut4', 'hut5', 'hut6', 'workshop']);
      expect(HOUSE_ROOMS.map((r) => r.prop)).toEqual(WALKIN_HOUSES);
    });

    test.each(WALKIN_HOUSES.map((p) => [p.id, p] as const))('%s: its walls ring its footprint, leaving only the door; every door is 1.1 m clear or more', (_, p) => {
      const f = footprint(p), walls = houseWalls(p, false), r = HOUSE_ROOMS[WALKIN_HOUSES.indexOf(p)];
      for (const b of walls) {
        expect(b.wall).toBe(true);
        expect(b.minX).toBeGreaterThanOrEqual(f.minX - 1e-9); expect(b.maxX).toBeLessThanOrEqual(f.maxX + 1e-9);
        expect(b.minZ).toBeGreaterThanOrEqual(f.minZ - 1e-9); expect(b.maxZ).toBeLessThanOrEqual(f.maxZ + 1e-9);
      }
      // Walking round the footprint's edge, 5 cm in, every point is in a wall but the door's gap.
      const door = HOUSE_FORMS[p.kind].door.w;
      expect(door).toBeGreaterThanOrEqual(1.1);
      const inWall = (x: number, z: number) => walls.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);
      for (let a = -p.w / 2 + 0.06; a < p.w / 2 - 0.06; a += 0.05) {
        const front = toWorld(p, a, p.d / 2 - 0.05), back = toWorld(p, a, -p.d / 2 + 0.05);
        expect(inWall(back.x, back.z), `${p.id} back at ${a}`).toBe(true);
        expect(inWall(front.x, front.z), `${p.id} front at ${a}`).toBe(Math.abs(a) > door / 2 + 1e-9);
      }
      // The room is clear of every wall, and holds its middle.
      expect(walls.some((b) => b.maxX > r.box.minX + 1e-9 && b.minX < r.box.maxX - 1e-9 && b.maxZ > r.box.minZ + 1e-9 && b.minZ < r.box.maxZ - 1e-9)).toBe(false);
      expect(roomAt(p.x, p.z)).toBe(WALKIN_HOUSES.indexOf(p));
      // A body passes the door: its gap is wider than a person by 0.35 m a side or more.
      expect(door - 2 * CONFIG.PEOPLE.radius).toBeGreaterThanOrEqual(0.4);
    });

    test('a look passes the doors and windows, a body only the doors; the doorstep and the open yard are out of every room', () => {
      const sight = HOUSE_SIGHT_WALLS.length, body = WALKIN_HOUSES.reduce((n, p) => n + houseWalls(p, false).length, 0);
      expect(sight).toBeGreaterThan(body); // each window splits its wall once more
      for (const p of WALKIN_HOUSES) {
        expect(roomAt(doorStep(p).x, doorStep(p).z)).toBe(-1);
        expect(HOUSE_ROOMS[WALKIN_HOUSES.indexOf(p)].ceiling).toBeGreaterThan(2.6);
      }
      expect(roomAt(SPAWN.x, SPAWN.z)).toBe(-1);
    });

    test('big furniture is solid and stands inside its room, clear of the door and the path in', () => {
      for (const p of WALKIN_HOUSES) {
        const r = HOUSE_ROOMS[WALKIN_HOUSES.indexOf(p)].box, door = HOUSE_FORMS[p.kind].door.w;
        const stand = toWorld(p, 0, p.d / 2 - 0.9); // a step inside the door
        for (const b of BASE_SOLIDS.filter((q) => q.furniture && q.minX >= r.minX - 1e-6 && q.maxX <= r.maxX + 1e-6 && q.minZ >= r.minZ - 1e-6 && q.maxZ <= r.maxZ + 1e-6)) {
          expect(inside(stand, b), `${p.id}: a step inside the door is clear`).toBe(false);
        }
        const mine = furnitureBoxes(p.id, p.kind);
        expect(mine.length, p.id).toBeGreaterThan(0);
        for (const b of mine) {
          const room = roomBox(p.kind, p.w, p.d);
          expect(b.x0, p.id).toBeGreaterThanOrEqual(room.x0 - 1e-6); expect(b.x1, p.id).toBeLessThanOrEqual(room.x1 + 1e-6);
          expect(b.z0, p.id).toBeGreaterThanOrEqual(room.z0 - 1e-6); expect(b.z1, p.id).toBeLessThanOrEqual(room.z1 + 1e-6);
          // Nothing solid in the doorway's own strip.
          expect(b.z1 > room.z1 - 0.8 && b.x0 < door / 2 && b.x1 > -door / 2, `${p.id} door strip`).toBe(false);
        }
      }
    });
  });

  test("a prop's own frame is a turn: `along` runs to the right seen from outside facing its front, `out` out of it", () => {
    const at = (front: 'S' | 'N' | 'E' | 'W'): BaseProp => {
      const sx = front === 'W' ? 1 : -1, sz = front === 'N' ? 1 : -1; // a prop placed so it faces `front`
      return { id: 'f', kind: 'hut', x: 20 * sx, z: 20 * sz, w: 4, d: 2, turn: front === 'S' || front === 'N' ? 0 : 1, solid: true };
    };
    // Facing a front from outside, your right hand points: S front (you face north) east; N west; E (you face west) north; W south.
    const right = { S: [1, 0], N: [-1, 0], E: [0, -1], W: [0, 1] } as const;
    const outward = { S: [0, 1], N: [0, -1], E: [1, 0], W: [-1, 0] } as const;
    for (const f of ['S', 'N', 'E', 'W'] as const) {
      const p = at(f);
      expect(frontOf(p)).toBe(f);
      const c = toWorld(p, 0, 0), a = toWorld(p, 1, 0), o = toWorld(p, 0, 1);
      expect(c).toEqual({ x: p.x, z: p.z });
      expect([a.x - c.x, a.z - c.z]).toEqual(right[f]);
      expect([o.x - c.x, o.z - c.z]).toEqual(outward[f]);
    }
  });

  test('every building has a front facing the cross path it is turned to, with a door step just outside it', () => {
    const buildings = BASE_PROPS.filter((p) => hasFront(p.kind));
    expect(buildings.map((p) => p.kind).sort()).toEqual(
      BASE_PROPS.filter((p) => !['cage', 'field', 'campfire', 'board', 'woodpile', 'herbBed'].includes(p.kind)).map((p) => p.kind).sort());
    for (const p of buildings) {
      const f = frontOf(p), b = footprint(p), s = doorStep(p);
      expect(f).toBe(p.turn === 0 ? (p.z < 0 ? 'S' : 'N') : (p.x < 0 ? 'E' : 'W'));
      // Toward the path: the step is nearer the path's centre line than the building's centre is.
      if (p.turn === 0) expect(Math.abs(s.z)).toBeLessThan(Math.abs(p.z));
      else expect(Math.abs(s.x)).toBeLessThan(Math.abs(p.x));
      expect(inside(s, b)).toBe(false);
      expect(gap({ minX: s.x, maxX: s.x, minZ: s.z, maxZ: s.z }, b)).toBeGreaterThan(R);
      for (const o of BASE_SOLIDS) expect(hits(s.x, s.z, o)).toBe(false);
    }
  });

  test('the paths: the two 8 m cross paths gate to gate, and one from each door step; none runs under anything solid but the hatch', () => {
    const [ns, ew] = BASE_PATHS;
    expect(ns).toEqual({ minX: -4, maxX: 4, minZ: -WALL_FACE, maxZ: WALL_FACE });
    expect(ew).toEqual({ minX: -WALL_FACE, maxX: WALL_FACE, minZ: -4, maxZ: 4 });
    const rim = footprint(cage());
    for (const path of BASE_PATHS) for (const b of BASE_SOLIDS) if (!same(b, rim)) expect(overlap(path, b)).toBe(false);
    for (const p of BASE_PROPS.filter((q) => hasFront(q.kind))) expect(BASE_PATHS.some((path) => inside(doorStep(p), path))).toBe(true);
  });

  test('the bedroll lies inside the shelter, where a player can stand', () => {
    const s = footprint(shelter());
    expect(inside(BEDROLL_ANCHOR, s)).toBe(true);
    for (const b of BASE_SOLIDS) expect(hits(BEDROLL_ANCHOR.x, BEDROLL_ANCHOR.z, b)).toBe(false);
  });

  test('ruling R11: SPAWN stands south of the hatch on the cross path, facing it', () => {
    expect(SPAWN).toEqual({ x: 0, z: 6, yaw: 0 });
    const fx = Math.sin(SPAWN.yaw), fz = -Math.cos(SPAWN.yaw);
    const tx = -SPAWN.x, tz = -SPAWN.z;
    expect((fx * tx + fz * tz) / Math.hypot(tx, tz)).toBeCloseTo(1, 6);
    for (const b of BASE_SOLIDS) expect(hits(SPAWN.x, SPAWN.z, b)).toBe(false);
  });

  test('on foot from SPAWN: every gate, the bedroll and every door step (a flood fill around the solid boxes and trunks)', () => {
    // A lattice every STEP metres; a node is open when a player circle there overlaps nothing. A box grown by the
    // player's radius is wider than STEP, so no wall slips between two open neighbours.
    const STEP = 0.25, LIM = Math.floor((WALL_FACE - R) / STEP), SIDE = 2 * LIM + 1;
    const BUCKET = 4;
    const buckets = new Map<string, BaseBox[]>();
    for (const b of BASE_SOLIDS) {
      for (let bx = Math.floor((b.minX - R) / BUCKET); bx <= Math.floor((b.maxX + R) / BUCKET); bx++) {
        for (let bz = Math.floor((b.minZ - R) / BUCKET); bz <= Math.floor((b.maxZ + R) / BUCKET); bz++) {
          const k = `${bx},${bz}`;
          buckets.set(k, [...(buckets.get(k) ?? []), b]);
        }
      }
    }
    const open = (x: number, z: number) => !(buckets.get(`${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`) ?? []).some((b) => hits(x, z, b));
    const idx = (i: number, j: number) => (j + LIM) * SIDE + (i + LIM);
    const node = (m: number) => Math.round(m / STEP);
    const seen = new Uint8Array(SIDE * SIDE);
    const start = [node(SPAWN.x), node(SPAWN.z)];
    expect(open(start[0] * STEP, start[1] * STEP)).toBe(true);
    const queue = [start];
    seen[idx(start[0], start[1])] = 1;
    for (let q = 0; q < queue.length; q++) {
      const [i, j] = queue[q];
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nj = j + dj;
        if (Math.abs(ni) > LIM || Math.abs(nj) > LIM || seen[idx(ni, nj)]) continue;
        seen[idx(ni, nj)] = 1; // open or not, it is decided once
        if (open(ni * STEP, nj * STEP)) queue.push([ni, nj]);
        else seen[idx(ni, nj)] = 2;
      }
    }
    const reached = (p: { x: number; z: number }) => seen[idx(node(Math.max(-LIM * STEP, Math.min(LIM * STEP, p.x))), node(Math.max(-LIM * STEP, Math.min(LIM * STEP, p.z))))] === 1;
    const gates = [{ x: 0, z: -GATE }, { x: GATE, z: 0 }, { x: 0, z: GATE }, { x: -GATE, z: 0 }];
    for (const g of gates) expect(reached(g)).toBe(true);
    expect(reached(BEDROLL_ANCHOR)).toBe(true);
    for (const p of BASE_PROPS.filter((q) => hasFront(q.kind))) expect(reached(doorStep(p))).toBe(true);
    // And the fill was walled in: the inside of a solid house is never reached.
    expect(reached(one('cookhouse'))).toBe(false);
    expect(reached(centreOf(footprint(cage())))).toBe(false);
  });

  test('trees are seeded once: about 180 trunks, each at least 2.5 m from the next, the same on every read', () => {
    expect(placeTrees()).toEqual(TREES);
    expect(placeTrees()).toEqual(placeTrees());
    expect(TREES.length).toBeGreaterThanOrEqual(150);
    expect(TREES.length).toBeLessThanOrEqual(210);
    for (let i = 0; i < TREES.length; i++) {
      expect(TREES[i].r).toBeGreaterThan(0.2);
      expect(TREES[i].r).toBeLessThan(0.5);
      for (let j = i + 1; j < TREES.length; j++) {
        expect(Math.hypot(TREES[i].x - TREES[j].x, TREES[i].z - TREES[j].z)).toBeGreaterThanOrEqual(2.5);
      }
    }
  });
});
