import { describe, expect, test } from 'vitest';
import { cellXY } from '../../src/core/grid';
import { permanentSides } from '../../src/core/placements';
import { coreDoorSide, inSealed } from '../../src/core/sealed';
import { createWorld, type World } from '../../src/core/world';
import { burntFlag } from '../../src/people/breakables';
import { socketSite } from '../../src/story/beats/fire';
import { isFlagName } from '../../src/people/state';
import { ROOT_FAR, ROOT_NEAR, ROOT_REACH, RIGHT_ROOT, rightBurnt, rootBreakables, rootWalls } from '../../src/story/rootWalls';
import { barredCells } from '../../src/story/sites';

// Where the root walls grow (stage 6, Review Focus 5): the right one over the sealed door, three decoys near it.

const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
const worlds = new Map<number, World>();
const worldOf = (seed: number): World => worlds.get(seed) ?? worlds.set(seed, createWorld(seed)).get(seed)!;
const manhattan = (a: number, b: number): number => {
  const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
  return Math.abs(ax - bx) + Math.abs(ay - by);
};

describe('placement, seeds 1..30', () => {
  test('four walls: root.0 the right one, over the sealed door at socketSite', () => {
    for (const seed of SEEDS) {
      const world = worldOf(seed);
      const walls = rootWalls(world);
      expect(walls.map((w) => w.id), `seed ${seed}`).toEqual(['root.0', 'root.1', 'root.2', 'root.3']);
      expect(walls.map((w) => w.right), `seed ${seed}`).toEqual([true, false, false, false]);
      const { sealed } = world.base;
      const site = socketSite(world);
      expect(walls[0].cell).toBe(sealed.outside);
      expect(walls[0].side).toBe(coreDoorSide(sealed));
      expect(walls[0].at).toEqual(site.at);
      expect(walls[0].spot).toEqual(site.spot);
      expect(walls[0].wall).toEqual(site.wall);
      expect(walls[0].id).toBe(RIGHT_ROOT);
    }
  });

  test('each decoy: its own cell, 3..8 cells from the door, never barred or a page, on a permanent wall', () => {
    expect([ROOT_NEAR, ROOT_FAR]).toEqual([3, 8]);
    for (const seed of SEEDS) {
      const world = worldOf(seed);
      const { sealed } = world.base;
      const barred = barredCells(world);
      const pages = new Set(world.pages.map((p) => p.cell));
      const decoys = rootWalls(world).slice(1);
      expect(new Set(decoys.map((d) => d.cell)).size, `seed ${seed}`).toBe(3);
      for (const d of decoys) {
        const m = manhattan(d.cell, sealed.outside);
        expect(m, `seed ${seed} ${d.id}`).toBeGreaterThanOrEqual(3);
        expect(m, `seed ${seed} ${d.id}`).toBeLessThanOrEqual(8);
        expect(inSealed(sealed, d.cell)).toBe(false);
        expect(barred(d.cell)).toBe(false);
        expect(pages.has(d.cell)).toBe(false);
        expect(permanentSides(world, d.cell)).toContain(d.side);
      }
    }
  });

  test('the same world gives the same walls, and seed 7 twice gives the same decoys', () => {
    const w = worldOf(7);
    expect(rootWalls(w)).toBe(rootWalls(w));
    expect(rootWalls(createWorld(7))).toEqual(rootWalls(w));
  });

  test("each is a stage 8 piece of kind 'root' with no owners, and its burnt flag is a flag", () => {
    for (const seed of [1, 7, 19]) {
      const pieces = rootBreakables(worldOf(seed));
      expect(pieces).toHaveLength(4);
      for (const p of pieces) {
        expect(p.kind).toBe('root');
        expect(p.owners).toEqual([]);
        expect(p.reach).toBe(ROOT_REACH);
        expect(ROOT_REACH).toBe(2.2);
        expect(p.prop).toBe('');
        expect(p.name).toBe('the root wall');
        expect(isFlagName(burntFlag(p.id)), p.id).toBe(true);
        expect(p.box.minX).toBeLessThan(p.box.maxX);
        expect(p.box.minZ).toBeLessThan(p.box.maxZ);
      }
    }
  });
});

describe('rightBurnt', () => {
  test('its flag, or a core door already open (spec 15)', () => {
    expect(rightBurnt({}, false)).toBe(false);
    expect(rightBurnt({ [burntFlag('root.0')]: 30 }, false)).toBe(true);
    expect(rightBurnt({}, true)).toBe(true);
    expect(rightBurnt({ [burntFlag('root.2')]: 30 }, false)).toBe(false);
  });
});
