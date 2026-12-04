import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, BASE_SOLIDS, SPAWN, TREES, WALKIN_HOUSES, footprint, roomAt, type BaseBox } from '../../src/core/baseLayout';
import {
  BOARD_DUTIES, DUTY_WITH, FELL_ORDER, FIXED_STATIONS, INDOOR_STATIONS, REPAIRS, RESIN_TREES, boardDutyFrom, boardDuty, repairToday, stationSpot, stationWork,
  type DutyId,
} from '../../src/people/duties';
import { PLACE_SLOTS, placeSpot, type PlaceId } from '../../src/people/places';
import { ROSTER_START } from '../../src/people/roster';

// Duties and where their stations stand (ruling C12, Review Focus 5). Pure.

const R = CONFIG.PLAYER.radius;
const SEEDS = [1, 2, 3, 4, 5];
const hits = (x: number, z: number, b: BaseBox) => {
  const dx = x - Math.min(Math.max(x, b.minX), b.maxX), dz = z - Math.min(Math.max(z, b.minZ), b.maxZ);
  return dx * dx + dz * dz < R * R;
};
const ALL_DUTIES: readonly DutyId[] = ['farmer', 'woodcutter', 'cook', 'healer', 'builder', 'herder'];
type Pt = { x: number; z: number };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
/** Every slot a person stands in. */
const SLOTS = (Object.keys(PLACE_SLOTS) as PlaceId[]).flatMap((place) =>
  Array.from({ length: PLACE_SLOTS[place] }, (_, k) => ({ id: `${place} ${k}`, ...placeSpot(place, k) })));
const FIXED = FIXED_STATIONS.map((id) => ({ id, ...stationSpot(id, 1, 1, 0) }));

/**
 * What a player can reach on foot from SPAWN: a flood fill over a lattice every STEP m, a node open when a player
 * circle there overlaps no solid (as baseLayout.test's). Built once, on first use.
 */
let reachedFrom: ((p: Pt) => boolean) | null = null;
function reachable(p: Pt): boolean {
  if (!reachedFrom) {
    const WALL_FACE = ((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2 - CONFIG.WALL_T / 2;
    const STEP = 0.25, LIM = Math.floor((WALL_FACE - R) / STEP), SIDE = 2 * LIM + 1, BUCKET = 4;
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
    const node = (m: number) => Math.round(Math.max(-LIM * STEP, Math.min(LIM * STEP, m)) / STEP);
    const seen = new Uint8Array(SIDE * SIDE);
    const queue = [[node(SPAWN.x), node(SPAWN.z)]];
    seen[idx(queue[0][0], queue[0][1])] = 1;
    for (let q = 0; q < queue.length; q++) {
      const [i, j] = queue[q];
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nj = j + dj;
        if (Math.abs(ni) > LIM || Math.abs(nj) > LIM || seen[idx(ni, nj)]) continue;
        if (open(ni * STEP, nj * STEP)) {
          seen[idx(ni, nj)] = 1;
          queue.push([ni, nj]);
        } else seen[idx(ni, nj)] = 2;
      }
    }
    reachedFrom = (q) => seen[idx(node(q.x), node(q.z))] === 1;
  }
  return reachedFrom(p);
}

describe('station spots (ruling C12)', () => {
  const spots = FIXED_STATIONS.map((id) => ({ id, ...stationSpot(id, 1, 1, 0) }));

  test('every fixed station is on the ground inside the base and the same whatever the seed or day', () => {
    expect(spots.length).toBeGreaterThanOrEqual(15);
    for (const s of spots) {
      expect(Number.isFinite(s.x) && Number.isFinite(s.z), s.id).toBe(true);
      expect(stationSpot(s.id, 17, 9, 12)).toEqual({ x: s.x, z: s.z });
    }
  });

  test('station spots stand at least 2.5 m apart, clear of the solids, and 2.5 m from every slot a person stands in', () => {
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        expect(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z), `${spots[i].id} / ${spots[j].id}`).toBeGreaterThanOrEqual(2.5);
      }
    }
    for (const s of spots) for (const b of BASE_SOLIDS) expect(hits(s.x, s.z, b), s.id).toBe(false);
    for (const place of Object.keys(PLACE_SLOTS) as PlaceId[]) {
      for (let k = 0; k < PLACE_SLOTS[place]; k++) {
        const slot = placeSpot(place, k);
        for (const s of spots) expect(Math.hypot(s.x - slot.x, s.z - slot.z), `${s.id} / ${place} ${k}`).toBeGreaterThanOrEqual(2.5);
      }
    }
  });

  test('the cookhouse has three: the hearth at its door step, the store beside it, the serving spot at its other front corner', () => {
    const cook = BASE_PROPS.find((p) => p.kind === 'cookhouse')!;
    const [hearth, store, serve] = (['hearth', 'store', 'serve'] as const).map((id) => stationSpot(id, 1, 1, 0));
    expect(Math.hypot(hearth.x - cook.x, hearth.z - cook.z)).toBeLessThan(cook.d / 2 + 2);
    const nearWall = (p: { x: number; z: number }) => Math.abs(Math.abs(p.x - cook.x) - cook.w / 2);
    expect(nearWall(store)).toBeCloseTo(1, 6);
    // The serving spot is at the front, the other side from the store.
    expect(Math.sign(serve.x - cook.x)).toBe(-Math.sign(store.x - cook.x));
    expect(Math.abs(Math.abs(serve.x - cook.x) - cook.w / 2)).toBeLessThan(1.5);
  });

  test("a bed is its field's edge nearest the hatch; the trough is the pen's gate", () => {
    const fields = BASE_PROPS.filter((p) => p.kind === 'field');
    fields.forEach((f, i) => {
      const s = stationSpot(`bed${i + 1}` as 'bed1', 1, 1, 0);
      expect(Math.abs(s.x - f.x), f.id).toBeLessThan(f.w / 2);
      expect(Math.abs(s.z - f.z), f.id).toBeLessThan(f.d / 2);
      // Nearer the hatch than the field's centre, on the edge facing it.
      expect(Math.hypot(s.x, s.z), f.id).toBeLessThan(Math.hypot(f.x, f.z));
      expect(Math.abs(Math.abs(s.z - f.z) - f.d / 2), f.id).toBeLessThan(1);
    });
    const pen = BASE_PROPS.find((p) => p.kind === 'pen')!;
    const trough = stationSpot('trough', 1, 1, 0);
    expect(Math.abs(trough.x - pen.x)).toBeLessThan(0.01);
    expect(Math.abs(Math.abs(trough.z - pen.z) - pen.d / 2)).toBeLessThan(2);
  });

});

describe('the stations that move: the tree to fell, the resin tree, the repair', () => {
  const meet = placeSpot('meetForest', 0), edge = placeSpot('forestEdge', 0);
  const trunk = (i: number) => TREES[i];

  test('trees fall nearest the base first; every fell spot of the first 60 is clear and reachable', () => {
    expect(new Set(FELL_ORDER).size).toBe(FELL_ORDER.length);
    for (const i of FELL_ORDER) {
      expect(Number.isInteger(i) && i >= 0 && i < TREES.length).toBe(true);
      expect(RESIN_TREES).not.toContain(i);
      expect(dist(trunk(i), meet), `tree ${i}`).toBeGreaterThan(8);
    }
    // Every other tree: only the resin trees and those by the forest meeting place stand for ever.
    const kept = TREES.map((_, i) => i).filter((i) => !FELL_ORDER.includes(i) && !RESIN_TREES.includes(i));
    for (const i of kept) expect(dist(trunk(i), meet), `tree ${i}`).toBeLessThanOrEqual(8);
    for (let k = 1; k < FELL_ORDER.length; k++) {
      expect(Math.hypot(trunk(FELL_ORDER[k]).x, trunk(FELL_ORDER[k]).z)).toBeGreaterThanOrEqual(Math.hypot(trunk(FELL_ORDER[k - 1]).x, trunk(FELL_ORDER[k - 1]).z));
    }
    const bad: string[] = [];
    for (let felled = 0; felled < 60; felled++) {
      const t = trunk(FELL_ORDER[felled]), s = stationSpot('fellTree', 1, 1, felled);
      expect(stationSpot('fellTree', 30, 4, felled)).toEqual(s); // the day and seed move it not
      // A metre off the bark, on the side toward the base centre.
      expect(dist(s, t) - t.r, `felled ${felled}`).toBeCloseTo(1, 6);
      expect(Math.hypot(s.x, s.z)).toBeLessThan(Math.hypot(t.x, t.z));
      if (BASE_SOLIDS.some((b) => hits(s.x, s.z, b))) bad.push(`felled ${felled}: in a solid`);
      if (!reachable(s)) bad.push(`felled ${felled}: not reached from SPAWN`);
    }
    expect(bad).toEqual([]);
    expect(() => stationSpot('fellTree', 1, 1, FELL_ORDER.length)).toThrow(RangeError);
  });

  test("the resin trees are the three nearest the forest's edge; their spot is clear and reachable, one tree a day", () => {
    expect(RESIN_TREES).toHaveLength(3);
    const far = Math.max(...RESIN_TREES.map((i) => dist(trunk(i), edge)));
    for (let i = 0; i < TREES.length; i++) if (!RESIN_TREES.includes(i)) expect(dist(trunk(i), edge)).toBeGreaterThan(far);
    const seen = new Set<string>();
    for (let day = 1; day <= 6; day++) {
      const s = stationSpot('resin', day, 1, 0);
      expect(stationSpot('resin', day, 5, 12)).toEqual(s);
      const at = RESIN_TREES.find((i) => Math.abs(dist(s, trunk(i)) - trunk(i).r - 1) < 1e-6);
      expect(at, `day ${day}`).toBeDefined();
      seen.add(`${s.x},${s.z}`);
      expect(BASE_SOLIDS.some((b) => hits(s.x, s.z, b))).toBe(false);
      expect(reachable(s)).toBe(true);
    }
    expect(seen.size).toBe(3);
  });

  test('a repair a day: a hut door, the Chart House front or the pen gate, each clear and reachable', () => {
    const labels = REPAIRS.map((r) => r.label);
    expect(labels).toEqual([
      'the door of hut 1', 'the door of hut 2', 'the door of hut 3', 'the door of hut 4', 'the door of hut 5', 'the door of hut 6',
      'the Chart House door', 'the pen gate',
    ]);
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      for (let day = 1; day <= 40; day++) {
        const r = repairToday(seed, day);
        expect(repairToday(seed, day)).toEqual(r);
        expect(labels).toContain(r.label);
        expect(stationSpot('repair', day, seed, 3)).toEqual({ x: r.x, z: r.z });
        seen.add(r.label);
      }
    }
    expect([...seen].sort()).toEqual([...labels].sort());
    // Each stands out from the middle of its building's front (the pen's gate is its front's middle).
    const ids = ['hut1', 'hut2', 'hut3', 'hut4', 'hut5', 'hut6', 'chartHouse', 'pen'];
    REPAIRS.forEach((r, i) => {
      const p = BASE_PROPS.find((q) => q.id === ids[i])!, b = footprint(p);
      expect(Math.min(Math.abs(r.x - p.x), Math.abs(r.z - p.z)), r.label).toBeLessThan(1e-6);
      const out = Math.hypot(Math.max(b.minX - r.x, 0, r.x - b.maxX), Math.max(b.minZ - r.z, 0, r.z - b.maxZ));
      expect(out, r.label).toBeGreaterThan(R);
      expect(out, r.label).toBeLessThan(CONFIG.DUTIES.reach + 2);
      expect(reachable(r), r.label).toBe(true);
    });
  });

  test('the moving stations keep the fixed ones\' rules: 2.5 m from every fixed station and every slot, clear of the solids', () => {
    const moving = [
      ...Array.from({ length: 60 }, (_, felled) => ({ id: `fellTree ${felled}`, ...stationSpot('fellTree', 1, 1, felled) })),
      ...[1, 2, 3].map((day) => ({ id: `resin day ${day}`, ...stationSpot('resin', day, 1, 0) })),
      ...REPAIRS.map((r) => ({ id: r.label, x: r.x, z: r.z })),
    ];
    const bad: string[] = [];
    for (const m of moving) {
      if (BASE_SOLIDS.some((b) => hits(m.x, m.z, b))) bad.push(`${m.id}: in a solid`);
      for (const q of [...FIXED, ...SLOTS]) if (dist(m, q) < 2.5) bad.push(`${m.id} / ${q.id}: ${dist(m, q).toFixed(2)} m`);
    }
    expect(bad).toEqual([]);
  });
});

describe('what a station is worked at (stationWork): the thing its place stands by', () => {
  const inBox = (p: { x: number; z: number }, b: BaseBox, slack = 1e-9) =>
    p.x >= b.minX - slack && p.x <= b.maxX + slack && p.z >= b.minZ - slack && p.z <= b.maxZ + slack;
  const boxOf = (id: string) => footprint(BASE_PROPS.find((p) => p.id === id)!);
  const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

  test('every fixed station has one, on its own thing and far enough from the place to stand to give a way to face', () => {
    const on: Record<string, string> = {
      bed1: 'field1', bed2: 'field2', bed3: 'field3', bed4: 'field4', board: 'dutyBoard', trough: 'pen', hearth: 'cookhouse',
      store: 'cookhouse', serve: 'cookhouse', woodpile: 'woodpile', herbBed: 'herbBed', healerDoor: 'healer', workbench: 'workshop',
      penFeed: 'pen', penFence: 'pen', pantry: 'cookhouse', chopTable: 'cookhouse',
    };
    expect(Object.keys(on).sort()).toEqual([...FIXED_STATIONS].sort());
    for (const id of FIXED_STATIONS) {
      const work = stationWork(id, 1, 1, 0), spot = stationSpot(id, 1, 1, 0);
      expect(inBox(work, boxOf(on[id])), id).toBe(true);
      // Part 6b: an indoor station is stood at and worked at inside its own house's room.
      const house = INDOOR_STATIONS[id];
      if (house !== undefined) {
        const room = WALKIN_HOUSES.findIndex((h) => h.id === house);
        expect(roomAt(spot.x, spot.z), id).toBe(room);
        expect(roomAt(work.x, work.z), id).toBe(room);
      } else expect(roomAt(spot.x, spot.z), id).toBe(-1);
      expect(far(work, spot), id).toBeGreaterThan(0.3);
      expect(far(work, spot), id).toBeLessThan(6);
      // The same every day and in every world, and a fresh point each time.
      expect(stationWork(id, 7, 99, 3)).toEqual(work);
      expect(stationWork(id, 1, 1, 0)).not.toBe(work);
    }
    // A bed and the herb bed are worked into their own middle; a door step at the middle of its front (the trough's: the
    // hearth, the healer's and the workbench moved inside in part 6b).
    const field = BASE_PROPS.find((p) => p.id === 'field2')!;
    expect(stationWork('bed2', 1, 1, 0)).toEqual({ x: field.x, z: field.z });
    expect(Object.keys(INDOOR_STATIONS).sort()).toEqual(['chopTable', 'healerDoor', 'hearth', 'pantry', 'workbench']);
    for (const [id, prop] of [['trough', 'pen']] as const) {
      const work = stationWork(id, 1, 1, 0), spot = stationSpot(id, 1, 1, 0), b = boxOf(prop);
      // On the wall's line, straight in from the door step.
      expect(Math.min(Math.abs(work.x - b.minX), Math.abs(work.x - b.maxX), Math.abs(work.z - b.minZ), Math.abs(work.z - b.maxZ)), id).toBeLessThan(1e-9);
      expect(Math.min(Math.abs(work.x - spot.x), Math.abs(work.z - spot.z)), id).toBeLessThan(1e-9);
    }
  });

  test('the three that move: the tree being felled, the resin tree of the day, and the door the day\'s repair mends', () => {
    for (let felled = 0; felled < FELL_ORDER.length; felled++) {
      const t = TREES[FELL_ORDER[felled]], work = stationWork('fellTree', 1, 1, felled);
      expect(work).toEqual({ x: t.x, z: t.z });
      expect(far(work, stationSpot('fellTree', 1, 1, felled))).toBeCloseTo(t.r + 1, 9);
    }
    expect(() => stationWork('fellTree', 1, 1, FELL_ORDER.length)).toThrow(RangeError);
    for (let day = 1; day <= 6; day++) {
      const work = stationWork('resin', day, 1, 0), t = TREES.find((q) => q.x === work.x && q.z === work.z)!;
      expect(RESIN_TREES.map((i) => TREES[i])).toContain(t);
      expect(far(work, stationSpot('resin', day, 1, 0))).toBeCloseTo(t.r + 1, 9);
    }
    // Every repair there is, over enough days and worlds to meet each: its door is straight in from where it is done.
    const met = new Set<string>();
    for (let seed = 1; seed <= 4; seed++) {
      for (let day = 1; day <= 40; day++) {
        const r = repairToday(seed, day), door = stationWork('repair', day, seed, 0);
        met.add(r.label);
        expect(far(door, r), r.label).toBeCloseTo(3.75, 9);
        const id = r.label === 'the pen gate' ? 'pen' : r.label === 'the Chart House door' ? 'chartHouse' : `hut${r.label.slice(-1)}`;
        expect(inBox(door, boxOf(id)), r.label).toBe(true);
      }
    }
    expect(met.size).toBe(REPAIRS.length);
  });
});

describe('the duty board (ruling C13)', () => {
  test('the board gives the farmer on day 1, then never the same duty two days running, and never woodcutting or herding', () => {
    // Bram and Fen were cut before the test: nobody in the base cuts wood or herds, so the board never gives either.
    expect(BOARD_DUTIES).toEqual(['farmer', 'cook', 'healer', 'builder']);
    const days = (seed: number) => Array.from({ length: 60 }, (_, i) => boardDuty(seed, i + 1));
    const first = SEEDS.map(days);
    const seen = new Set<DutyId | null>();
    SEEDS.forEach((seed, k) => {
      const list = first[k];
      expect(list[0]).toBe('farmer');
      list.forEach((d, i) => {
        const day = i + 1;
        expect(d, `seed ${seed} day ${day}`).not.toBeNull();
        expect(['woodcutter', 'herder'], `seed ${seed} day ${day}`).not.toContain(d);
        if (i > 0) expect(d, `seed ${seed} day ${day}`).not.toBe(list[i - 1]);
        seen.add(d);
      });
    });
    // All four come, the farmer on even days too (Sol is on the fields every day).
    expect([...seen].sort()).toEqual([...BOARD_DUTIES].sort());
    expect(first.some((list) => list.some((d, i) => d === 'farmer' && (i + 1) % 2 === 0))).toBe(true);
    // The same for a seed, asked again after the others.
    expect(SEEDS.map(days)).toEqual(first);
  });

  test('with every duty on the board: never the day before\'s, never nothing', () => {
    expect(BOARD_DUTIES.length).toBeGreaterThanOrEqual(1);
    const seen = new Set<DutyId>();
    for (const seed of SEEDS) {
      expect(boardDutyFrom(ALL_DUTIES, seed, 1)).toBe('farmer');
      let prev: DutyId | null = null;
      for (let day = 1; day <= 60; day++) {
        const d = boardDutyFrom(ALL_DUTIES, seed, day);
        expect(d, `seed ${seed} day ${day}`).not.toBeNull();
        expect(d).not.toBe(prev);
        seen.add(d!);
        prev = d;
      }
    }
    expect([...seen].sort()).toEqual([...ALL_DUTIES].sort());
  });

  test('a duty not on the board never comes, and a day nothing fits is null', () => {
    expect(boardDutyFrom(['farmer'], 1, 2)).toBeNull();
    expect(boardDutyFrom(['cook'], 1, 1)).toBe('farmer');
    expect(boardDutyFrom(['cook'], 1, 2)).toBe('cook');
    expect(boardDutyFrom(['cook'], 1, 3)).toBeNull(); // yesterday's was the cook
    expect(boardDutyFrom([], 1, 5)).toBeNull();
  });

  test('each duty is worked with one of the ten in the base (beta spec §7.8); woodcutting and herding with nobody', () => {
    expect(DUTY_WITH).toEqual({ farmer: 'sol', woodcutter: null, cook: 'tamsin', healer: 'mara', builder: 'hollis', herder: null });
    for (const d of ALL_DUTIES) {
      const who = DUTY_WITH[d];
      if (who !== null) expect(ROSTER_START, d).toContain(who);
    }
    // Every duty the board gives has its person.
    for (const d of BOARD_DUTIES) expect(DUTY_WITH[d], d).not.toBeNull();
  });

  test('the day is a whole day from 1', () => {
    expect(() => boardDuty(1, 0)).toThrow(RangeError);
    expect(() => boardDuty(1, 2.5)).toThrow(RangeError);
  });
});

describe('the tree lists, pinned', () => {
  /** FNV-1a 32-bit over a text. */
  const fnv = (text: string): number => {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    return h;
  };

  test('the resin trees, the felling order and every spot made from them are what they always were', () => {
    let text = `${RESIN_TREES.join(',')}|${FELL_ORDER.join(',')}|`;
    for (let day = 1; day <= 6; day++) text += `r${day}:${JSON.stringify(stationSpot('resin', day, 1, 0))};`;
    for (let felled = 0; felled < FELL_ORDER.length; felled++) text += `f${felled}:${JSON.stringify(stationSpot('fellTree', 1, 1, felled))};`;
    expect(fnv(text)).toBe(PINNED_TREES);
  });

  test('they are real arrays, frozen, whatever reads them first', async () => {
    const { vi } = await import('vitest');
    vi.resetModules();
    const fresh = await import('../../src/people/duties');
    expect(Array.isArray(fresh.FELL_ORDER)).toBe(true);
    expect(Object.isFrozen(fresh.RESIN_TREES)).toBe(true);
    expect([...fresh.FELL_ORDER]).toEqual([...FELL_ORDER]);
    expect(fresh.FELL_ORDER.at(-1)).toBe(FELL_ORDER.at(-1));
    expect(fresh.RESIN_TREES.includes(FELL_ORDER[0])).toBe(false);
    expect(Object.keys(fresh.RESIN_TREES)).toEqual(['0', '1', '2']);
    expect(JSON.stringify(fresh.RESIN_TREES)).toBe(JSON.stringify(RESIN_TREES));
  });
});

describe('a tree list whose build fails', () => {
  test('throws on the read that fails and on every read until the cause is gone, never an empty list, then fills', async () => {
    const { vi } = await import('vitest');
    vi.resetModules();
    let failing = true;
    vi.doMock('../../src/people/places', async (original) => {
      const real = await original<typeof import('../../src/people/places')>();
      return { ...real, placeSpot: (...a: Parameters<typeof real.placeSpot>) => { if (failing) throw new Error('no spot yet'); return real.placeSpot(...a); } };
    });
    try {
      const fresh = await import('../../src/people/duties');
      expect(() => fresh.FELL_ORDER.length).toThrow('no spot yet');
      expect(() => fresh.FELL_ORDER.length).toThrow('no spot yet'); // not 0
      expect(() => [...fresh.RESIN_TREES]).toThrow('no spot yet');
      failing = false;
      expect(fresh.FELL_ORDER.length).toBe(FELL_ORDER.length);
      expect([...fresh.RESIN_TREES]).toEqual([...RESIN_TREES]);
    } finally {
      vi.doUnmock('../../src/people/places');
      vi.resetModules();
    }
  });
});

/** The pinned hash of the tree lists and their spots (see its test). */
const PINNED_TREES = 2131634989;
