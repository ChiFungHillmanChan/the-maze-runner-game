import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, BASE_SOLIDS, type BaseBox } from '../../src/core/baseLayout';
import { BOARD_DUTIES, DUTY_WITH, FIXED_STATIONS, boardDutyFrom, boardDuty, stationSpot, type DutyId } from '../../src/people/duties';
import { PLACE_SLOTS, placeSpot, type PlaceId } from '../../src/people/places';

// Duties and where their stations stand (ruling C12, Review Focus 5). Pure.

const R = CONFIG.PLAYER.radius;
const SEEDS = [1, 2, 3, 4, 5];
const hits = (x: number, z: number, b: BaseBox) => {
  const dx = x - Math.min(Math.max(x, b.minX), b.maxX), dz = z - Math.min(Math.max(z, b.minZ), b.maxZ);
  return dx * dx + dz * dz < R * R;
};
const ALL_DUTIES: readonly DutyId[] = ['farmer', 'woodcutter', 'cook', 'healer', 'builder', 'herder'];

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

  test('the stations of the tasks to come are not yet laid out', () => {
    for (const id of ['fellTree', 'resin', 'repair'] as const) expect(() => stationSpot(id, 1, 1, 0)).toThrow(RangeError);
  });
});

describe('the duty board (ruling C13)', () => {
  test('the farmer comes only on odd days, and on day 1', () => {
    for (const seed of SEEDS) {
      expect(boardDuty(seed, 1)).toBe('farmer');
      for (let day = 1; day <= 60; day++) {
        const d = boardDuty(seed, day);
        if (day % 2 === 0) expect(d, `seed ${seed} day ${day}`).not.toBe('farmer');
        expect(boardDuty(seed, day)).toBe(d);
      }
    }
  });

  test('with every duty on the board: never the day before\'s, the farmer on odd days and the woodcutter on even, never nothing', () => {
    expect(BOARD_DUTIES.length).toBeGreaterThanOrEqual(1);
    const seen = new Set<DutyId>();
    for (const seed of SEEDS) {
      expect(boardDutyFrom(ALL_DUTIES, seed, 1)).toBe('farmer');
      let prev: DutyId | null = null;
      for (let day = 1; day <= 60; day++) {
        const d = boardDutyFrom(ALL_DUTIES, seed, day);
        expect(d, `seed ${seed} day ${day}`).not.toBeNull();
        expect(d).not.toBe(prev);
        if (d === 'farmer') expect(day % 2).toBe(1);
        if (d === 'woodcutter') expect(day % 2).toBe(0);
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

  test('each duty is worked with one person: Bram has two, the rest one each', () => {
    expect(DUTY_WITH).toEqual({ farmer: 'bram', woodcutter: 'bram', cook: 'tamsin', healer: 'juno', builder: 'ewan', herder: 'fen' });
  });

  test('the day is a whole day from 1', () => {
    expect(() => boardDuty(1, 0)).toThrow(RangeError);
    expect(() => boardDuty(1, 2.5)).toThrow(RangeError);
  });
});
