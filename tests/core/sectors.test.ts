import { describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT, MID, N, YARD_CENTRE, cellIdx, cellXY } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { inSealed, placeSealed } from '../../src/core/sealed';
import {
  SECTORS, SECTOR_OF_CELL, ZONE_BANDS, isYard, landmarkCandidates, nearestLandmark, placeLandmarks, ringDist, sectorOfCell, warmLandmarkZone,
} from '../../src/core/sectors';

/** The cell at compass bearing `deg` (0 = north = y decreasing, 90 = east) whose ring distance is `ring`. */
function cellAtBearing(deg: number, ring: number): number {
  const a = (deg * Math.PI) / 180;
  const sx = Math.sin(a), sy = -Math.cos(a);
  const k = ring / Math.max(Math.abs(sx), Math.abs(sy));
  const c = cellIdx(MID + Math.round(sx * k), MID + Math.round(sy * k));
  expect(ringDist(c)).toBe(ring);
  return c;
}

/** The pinned hash of every zone's candidates (see its test). */
const PINNED_CANDIDATES = 3399716902;

describe('zones', () => {
  test('six zones clockwise from north', () => {
    [0, 60, 120, 180, 240, 300].forEach((deg, z) => expect(sectorOfCell(cellAtBearing(deg, 40))).toBe(z));
    expect(sectorOfCell(cellAtBearing(29, 40))).toBe(0);
    expect(sectorOfCell(cellAtBearing(31, 40))).toBe(1);
    for (let c = 0; c < CELL_COUNT; c++) if (isYard(c)) expect(sectorOfCell(c)).toBe(-1);
    // Every zone is a real share of the maze: a 60° wedge of a square is at least 3/4 of an even sixth.
    const counts = Array(SECTORS.length).fill(0);
    let outside = 0;
    for (let c = 0; c < CELL_COUNT; c++) if (!isYard(c)) { counts[sectorOfCell(c)]++; outside++; }
    counts.forEach((n) => expect(n).toBeGreaterThanOrEqual((0.75 * outside) / SECTORS.length));
  });

  test('ringDist', () => {
    expect(ringDist(YARD_CENTRE)).toBe(0);
    expect(ringDist(cellIdx(0, MID - 3))).toBe(MID);
    expect(ringDist(cellIdx(N - 1, N - 1))).toBe(MID);
    expect(ringDist(cellIdx(MID + 5, MID - 4))).toBe(5);
  });

  test('zone table: A to F with their places, three landmarks each, distinct colours', () => {
    expect(SECTORS.map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(SECTORS.map((s) => s.letter)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(SECTORS.map((s) => s.name)).toEqual(['Ashen Reach', 'Mossdeep', 'Sunscar', 'Chalkfield', 'Thornwall', 'Duskmere']);
    expect(SECTORS.map((s) => s.place)).toEqual([
      'the north of the maze', 'the north-east of the maze', 'the south-east of the maze',
      'the south of the maze', 'the south-west of the maze', 'the north-west of the maze',
    ]);
    expect(SECTORS.map((s) => s.landmarks.map((l) => l.kind))).toEqual([
      ['statue', 'bell', 'stones'], ['fountain', 'tree', 'eye'], ['sun', 'arch', 'statue'],
      ['stones', 'fountain', 'sun'], ['tree', 'arch', 'bell'], ['eye', 'statue', 'fountain'],
    ]);
    const names: Record<string, string> = {
      statue: 'fallen statue', fountain: 'dry fountain', sun: 'carved sun', arch: 'collapsed arch',
      stones: 'standing stones', tree: 'dead tree', bell: 'broken bell', eye: 'stone eye',
    };
    for (const s of SECTORS) for (const l of s.landmarks) expect(l.name).toBe(names[l.kind]);
    expect(new Set(SECTORS.map((s) => s.wallColor)).size).toBe(6);
    expect(new Set(SECTORS.map((s) => s.mossColor)).size).toBe(6);
  });

  test('the landmarks are pinned: every seed\'s eighteen cells, bit for bit', () => {
    // FNV-1a 32-bit over the 30 seeds' landmark cells. A lazier build of the candidate lists must give these same cells.
    let h = 0x811c9dc5;
    for (let seed = 1; seed <= 30; seed++) {
      for (const l of placeLandmarks(seed, placeSealed(seed))) {
        const text = `${seed}:${l.zone}:${l.slot}:${l.cell};`;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
      }
    }
    expect(h).toBe(546379854);
  });

  test('the landmark candidates are built on first use, once, and not when the module loads', async () => {
    vi.resetModules();
    const fresh = await import('../../src/core/sectors');
    const { placeSealed: sealOf } = await import('../../src/core/sealed');
    expect(fresh.landmarkBuilds()).toBe(0);
    fresh.sectorOfCell(5);
    expect(fresh.landmarkBuilds()).toBe(0); // reading a zone never builds them
    fresh.placeLandmarks(1, sealOf(1));
    expect(fresh.landmarkBuilds()).toBe(1);
    fresh.placeLandmarks(2, sealOf(2));
    fresh.warmLandmarks();
    expect(fresh.landmarkBuilds()).toBe(1);
  });

  /** The candidates the long way: every cell, its zone and ring band, in cell order. */
  const candidatesByRule = (zone: number): number[][] =>
    CONFIG.LANDMARK_RINGS.map(([lo, hi]) => {
      const out: number[] = [];
      for (let c = 0; c < CELL_COUNT; c++) if (sectorOfCell(c) === zone && ringDist(c) >= lo && ringDist(c) <= hi) out.push(c);
      return out;
    });

  test('each zone\'s landmark candidates are the cells of its zone in each ring band, in cell order, and are pinned', () => {
    // FNV-1a 32-bit over every zone's candidates. A zone-by-zone build must give these same lists.
    let h = 0x811c9dc5;
    for (const s of SECTORS) {
      const got = landmarkCandidates(s.id);
      expect(got.map((c) => [...c]), `zone ${s.letter}`).toEqual(candidatesByRule(s.id));
      got.forEach((cells, slot) => {
        const text = `${s.id}:${slot}:${cells.join(',')};`;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
      });
    }
    expect(h).toBe(PINNED_CANDIDATES);
  });

  test('the landmark candidates build one zone at a time, each once, and the whole count is 1 only when every zone is built', async () => {
    vi.resetModules();
    const fresh = await import('../../src/core/sectors');
    expect(fresh.landmarkZoneBuilds()).toBe(0);
    fresh.warmLandmarkZone(2);
    fresh.warmLandmarkZone(2);
    expect(fresh.landmarkZoneBuilds()).toBe(1);
    expect(fresh.landmarkBuilds()).toBe(0); // not every zone yet
    for (let z = 0; z < SECTORS.length; z++) fresh.warmLandmarkZone(z);
    expect(fresh.landmarkZoneBuilds()).toBe(SECTORS.length);
    expect(fresh.landmarkBuilds()).toBe(1);
    fresh.warmLandmarks();
    expect(fresh.landmarkZoneBuilds()).toBe(SECTORS.length);
    expect(() => fresh.warmLandmarkZone(SECTORS.length)).toThrow(RangeError);
  });

  test('a zone is scanned ZONE_BANDS bands of rows at a time, each stop leaving the zone unbuilt until the last, and a read part-way finishes it the same', async () => {
    expect(ZONE_BANDS).toBeGreaterThan(1);
    vi.resetModules();
    const stepped = await import('../../src/core/sectors');
    for (let band = 1; band <= ZONE_BANDS; band++) {
      expect(stepped.advanceLandmarkZone(3), `band ${band}`).toBe(band === ZONE_BANDS);
      expect(stepped.landmarkZoneBuilds(), `after band ${band}`).toBe(band === ZONE_BANDS ? 1 : 0);
    }
    expect(stepped.advanceLandmarkZone(3)).toBe(true); // built: nothing more to do
    expect(stepped.landmarkZoneBuilds()).toBe(1);
    expect(stepped.landmarkCandidates(3).map((c) => [...c])).toEqual(candidatesByRule(3));

    vi.resetModules();
    const part = await import('../../src/core/sectors');
    part.advanceLandmarkZone(5);
    part.advanceLandmarkZone(5);
    expect(part.landmarkZoneBuilds()).toBe(0);
    expect(part.landmarkCandidates(5).map((c) => [...c])).toEqual(candidatesByRule(5)); // a read in the middle finishes the scan
    expect(part.landmarkZoneBuilds()).toBe(1);
    expect(() => part.advanceLandmarkZone(SECTORS.length)).toThrow(RangeError);
  });

  test('placing landmarks builds only what it needs and gives the same cells whether or not the zones were warmed', async () => {
    vi.resetModules();
    const cold = await import('../../src/core/sectors');
    const { placeSealed: sealOf } = await import('../../src/core/sealed');
    const a = cold.placeLandmarks(3, sealOf(3));
    expect(cold.landmarkBuilds()).toBe(1);
    vi.resetModules();
    const warm = await import('../../src/core/sectors');
    for (let z = 0; z < SECTORS.length; z++) warm.warmLandmarkZone(z);
    expect(warm.placeLandmarks(3, sealOf(3))).toEqual(a);
  });

  test('landmarks: 3 per zone, in band, distinct, seeded', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const sealed = placeSealed(seed);
      const lm = placeLandmarks(seed, sealed);
      expect(lm).toHaveLength(18);
      for (let z = 0; z < 6; z++) for (let s = 0; s < 3; s++) {
        const l = lm[3 * z + s];
        expect([l.zone, l.slot]).toEqual([z, s]);
        expect(l.kind).toBe(SECTORS[z].landmarks[s].kind);
        expect(l.name).toBe(SECTORS[z].landmarks[s].name);
        expect(sectorOfCell(l.cell)).toBe(z);
        const [lo, hi] = CONFIG.LANDMARK_RINGS[s];
        expect(ringDist(l.cell)).toBeGreaterThanOrEqual(lo);
        expect(ringDist(l.cell)).toBeLessThanOrEqual(hi);
        expect(inSealed(sealed, l.cell)).toBe(false);
      }
      expect(new Set(lm.map((l) => l.cell)).size).toBe(18);
      expect(placeLandmarks(seed, sealed)).toEqual(lm);
    }
    expect(placeLandmarks(8, placeSealed(8))).not.toEqual(placeLandmarks(7, placeSealed(7)));
  });

  test("nearestLandmark stays in the cell's zone", () => {
    const w = createWorld(7);
    const d2 = (a: number, b: number) => {
      const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
      return (ax - bx) ** 2 + (ay - by) ** 2;
    };
    for (let c = 0; c < CELL_COUNT; c++) {
      if (isYard(c)) continue;
      const z = sectorOfCell(c);
      const near = nearestLandmark(w, c);
      expect(near.zone).toBe(z);
      // ... and is the nearest of that zone's three.
      for (const l of w.landmarks) if (l.zone === z) expect(d2(near.cell, c)).toBeLessThanOrEqual(d2(l.cell, c));
    }
  });
});

test('M2: sectorOfCell is a table built once, the wedge rule without a trig call per lookup', () => {
  const atan2 = vi.spyOn(Math, 'atan2');
  const got = Array.from({ length: CELL_COUNT }, (_, c) => sectorOfCell(c));
  expect(atan2).not.toHaveBeenCalled();
  atan2.mockRestore();
  // -1 in the Yard, else 60° wedges clockwise from north, zone A centred on north.
  const mid = (N - 1) / 2;
  const want = Array.from({ length: CELL_COUNT }, (_, c) => {
    if (isYard(c)) return -1;
    const [x, y] = cellXY(c);
    const bearing = (Math.atan2(x - mid, mid - y) * 180) / Math.PI;
    return Math.floor(((bearing + 30 + 360) % 360) / 60);
  });
  expect(got).toEqual(want);
});

const PINNED_HASH = 2175731200;

describe('the zone table', () => {
  /** The wedge rule written out the long way, from the rule's own words (the Yard is -1, A spans bearings -30..30). */
  function referenceZone(c: number): number {
    const [x, y] = cellXY(c);
    if (x >= CONFIG.YARD_MIN && x <= CONFIG.YARD_MAX && y >= CONFIG.YARD_MIN && y <= CONFIG.YARD_MAX) return -1;
    const centre = (CONFIG.GRID - 1) / 2;
    const bearing = (Math.atan2(x - centre, centre - y) * 180) / Math.PI;
    return Math.floor(((bearing + 30 + 360) % 360) / 60);
  }
  const fnv = (a: ArrayLike<number>): number => {
    let h = 0x811c9dc5;
    for (let i = 0; i < a.length; i++) h = Math.imul(h ^ (a[i] & 0xff), 0x01000193) >>> 0;
    return h;
  };

  test('SECTOR_OF_CELL is every cell\'s zone, byte for byte as the rule gives it', () => {
    const table = Int8Array.from({ length: CELL_COUNT }, (_, c) => referenceZone(c));
    expect(SECTOR_OF_CELL).toHaveLength(CELL_COUNT);
    expect(SECTOR_OF_CELL).toBeInstanceOf(Int8Array);
    expect(fnv(SECTOR_OF_CELL)).toBe(fnv(table));
    expect(SECTOR_OF_CELL).toEqual(table);
    expect(fnv(SECTOR_OF_CELL)).toBe(PINNED_HASH);
  });

  test('sectorOfCell reads the table inside the grid and works the rule out outside it', () => {
    for (let c = 0; c < CELL_COUNT; c += 97) expect(sectorOfCell(c)).toBe(SECTOR_OF_CELL[c]);
    expect(sectorOfCell(-1)).toBe(referenceZone(-1));
    expect(sectorOfCell(CELL_COUNT)).toBe(referenceZone(CELL_COUNT));
  });
});
