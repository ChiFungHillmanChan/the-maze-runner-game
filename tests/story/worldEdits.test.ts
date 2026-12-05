import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { N, cellIdx, cellXY, edgeBetween } from '../../src/core/grid';
import { SECTORS } from '../../src/core/sectors';
import { sideKey } from '../../src/core/wallEdits';
import { createWorld } from '../../src/core/world';
import { newDev } from '../../src/story/devlog';
import { PINK_SIDES, baseHole, pinkShown, pinkStretch, worldEdits } from '../../src/story/worldEdits';
import { newWorldSave } from '../../src/story/worldSave';

const world = createWorld(7);
const day = (t: number) => ({ day: 2, phase: 'day' as const, t });
const night = (t: number) => ({ day: 2, phase: 'night' as const, t });
const three = CONFIG.WAVE_TIMES[2];

describe("the world's edits (story/worldEdits)", () => {
  test('the pink stretch: three outer sides in a row on the zone bearing, clear of the TODO cell', () => {
    for (const s of SECTORS) {
      const st = pinkStretch(world, s.name);
      expect(st).toHaveLength(PINK_SIDES);
      for (const { cell, side } of st) {
        const [x, y] = cellXY(cell);
        const outer = (side === 'N' && y === 0) || (side === 'S' && y === N - 1) || (side === 'W' && x === 0) || (side === 'E' && x === N - 1);
        expect(outer).toBe(true);
        expect(cell === world.exit.cell && side === world.exit.side).toBe(false);
      }
      expect(pinkStretch(world, s.name)).toBe(st);
    }
    expect(pinkStretch(world, SECTORS[0].name)[1].side).toBe('N');
    expect(pinkStretch(world, SECTORS[3].name)[1].side).toBe('S');
  });

  test('the pink stretch flickers when the last first build listed it', () => {
    const d = newDev(10);
    expect(pinkShown(d)).toBe(false);
    d.notes = [{ day: 1, build: 1, lines: [{ id: 'patch.pink', text: 'x', mine: false }] }];
    expect(pinkShown(d)).toBe(true);
    d.notes.push({ day: 1, build: 2, lines: [] });
    expect(pinkShown(d)).toBe(true);
    d.notes.push({ day: 2, build: 1, lines: [{ id: 'patch.climb.1', text: 'x', mine: true }] });
    expect(pinkShown(d)).toBe(false);
  });

  test('seals shut, doors open, holes and the pink stretch open only 03:00-05:00', () => {
    const save = { ...newWorldSave(), sealed: [500, 900], doors: ['e40', 'b8W'] };
    const dev = { ...newDev(10), tonight: { day: 2, ids: ['wall:e12', 'shortcut:e900'] } };
    const zone = SECTORS[1].name;
    const pink = pinkStretch(world, zone).map((s) => sideKey(s.cell, s.side));
    const byDay = worldEdits({ world, save, dev, tp: day(10), pinkZone: zone });
    expect(byDay).toEqual({ open: [40], closed: [500, 900], sides: [sideKey(8, 'W')] });
    const at3 = worldEdits({ world, save, dev, tp: night(three + 5), pinkZone: zone });
    expect(at3.open).toEqual([12, 40]);
    expect(at3.closed).toEqual([500]);
    expect(at3.sides).toEqual([sideKey(8, 'W'), ...pink].sort((a, b) => a - b));
    expect(worldEdits({ world, save, dev, tp: night(three - 5), pinkZone: zone }).sides).toEqual([sideKey(8, 'W')]);
  });

  test("S20: the set pieces' doorways open, a live seal over them shut, and their fixed edges shut", () => {
    const save = newWorldSave(), dev = newDev(10), zone = SECTORS[1].name;
    const e = worldEdits({ world, save, dev, tp: day(10), pinkZone: zone, pieces: { open: [70, 71], closed: [80] }, live: { open: [], closed: [71] } });
    expect(e.open).toEqual([70]);
    expect(e.closed).toEqual([71, 80]);
  });

  test('a hole in the base north wall is found; one in a maze wall or the south wall is not', () => {
    const y = CONFIG.YARD_MIN, x = CONFIG.YARD_MIN + 3;
    const north = edgeBetween(cellIdx(x, y), cellIdx(x, y - 1));
    const south = edgeBetween(cellIdx(x, CONFIG.YARD_MAX), cellIdx(x, CONFIG.YARD_MAX + 1));
    const fixed = new Uint8Array(world.fixed.length);
    fixed[north] = fixed[south] = fixed[3] = 1;
    expect(baseHole({ fixed }, { open: [3, north], closed: [], sides: [] })).toBe(north);
    expect(baseHole({ fixed }, { open: [3, south], closed: [], sides: [] })).toBe(-1);
    expect(baseHole({ fixed: new Uint8Array(world.fixed.length) }, { open: [north], closed: [], sides: [] })).toBe(-1);
  });
});

describe('textured stretches (P2)', () => {
  test('a climbed stretch is textured once a build printed P2 after it; not before, not from another pass', async () => {
    const { texturedWalls } = await import('../../src/story/worldEdits');
    const d = newDev(10);
    d.log = [
      { p: 0, day: 2, tp: 100, kind: 'texture', subject: 'e40', place: 'Mossdeep', n: 1 },
      { p: 0, day: 2, tp: 200, kind: 'texture', subject: 'b400N', n: 1 },
      { p: 0, day: 2, tp: 700, kind: 'texture', subject: 'e41', n: 1 }, // after the 21:00 build
      { p: 1, day: 1, tp: 100, kind: 'texture', subject: 'e42', n: 1 }, // another pass
    ];
    expect(texturedWalls(d)).toEqual([]);
    d.notes = [{ day: 2, build: 1, lines: [{ id: 'patch.texture', text: 'x', mine: true, rule: 'P2' }] }];
    expect(texturedWalls(d)).toEqual(['e40', 'b400N']);
  });
});
