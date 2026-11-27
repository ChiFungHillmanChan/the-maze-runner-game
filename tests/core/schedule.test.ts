import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { cellXY, edgeCells } from '../../src/core/grid';
import { buildLayout, planThrough, type Layout } from '../../src/core/layout';
import { vaultOpensOn } from '../../src/core/rules';
import { lockLabel, lockLabels, nextNight, nightView, vaultNights } from '../../src/core/schedule';
import { SECTORS, nearestLandmark, sectorOfCell } from '../../src/core/sectors';
import { locksOfNight } from '../../src/core/timeline';

const WAVES = CONFIG.WAVE_TIMES.length;
const WORLDS = [1, 2, 3].map(buildLayout);
const NIGHTS = Array.from({ length: 12 }, (_, i) => i + 1);

test("a night's view lists its moving zones, its locks and what unlocks", () => {
  for (const W of WORLDS) {
    planThrough(W, 12);
    for (const night of NIGHTS) {
      const view = nightView(W, night);
      const moved = new Set<number>();
      for (let k = (night - 1) * WAVES + 1; k <= night * WAVES; k++) for (const z of W.shiftedSectors[k]) moved.add(z);
      expect(view.night).toBe(night);
      expect(view.zones).toEqual([...moved].sort((a, b) => a - b));
      expect(view.locks).toEqual(locksOfNight(W, night));
      expect(view.unlocks).toEqual(locksOfNight(W, night - 1).filter((e) => !locksOfNight(W, night).includes(e)));
      expect(view.vaults).toEqual(W.vaults.flatMap((v, i) => (vaultOpensOn(v, night) ? [i] : [])));
    }
  }
  // Night 1 has nothing to let go of, and some night lets something go.
  expect(nightView(WORLDS[0], 1).unlocks).toEqual([]);
  expect(WORLDS.some((W) => NIGHTS.some((n) => nightView(W, n).unlocks.length > 0))).toBe(true);
  expect(WORLDS.some((W) => NIGHTS.some((n) => nightView(W, n).zones.length > 0))).toBe(true);
});

test('the coming night is tonight by day and at dusk, and the next one from nightfall', () => {
  const at = (phase: TimePoint['phase']): TimePoint => ({ day: 4, phase, t: 1 });
  expect(nextNight(at('day'))).toBe(4);
  expect(nextNight(at('dusk'))).toBe(4);
  expect(nextNight(at('night'))).toBe(5);
  expect(nextNight(at('dawn'))).toBe(5);
});

test('lockLabel names both zones and the nearest landmark', () => {
  for (const W of WORLDS) {
    for (const p of W.passages.slice(0, 40)) {
      const label = lockLabel(W, p.edge);
      expect(label).toMatch(/^the [A-F]–[A-F] passage by the [a-z ]+$/);
      const [lo, hi] = p.zones;
      expect(label.startsWith(`the ${SECTORS[lo].letter}–${SECTORS[hi].letter} passage by the `)).toBe(true);
      // The landmark is one of the nearest to either side of the passage.
      const name = label.replace(/^.* passage by the /, '');
      expect(edgeCells(p.edge).map((c) => nearestLandmark(W, c).name)).toContain(name);
    }
  }
  expect(() => lockLabel(WORLDS[0], -1)).toThrow();
});

/** A name lockLabels gives, in parts: `the B–C passage (by|north of|…) the dead tree[, second from the west]`. */
const NAME = /^the ([A-F]–[A-F]) passage (by|north of|east of|south of|west of) the ([a-z ]+?)(?:, (\S+) from the (north|west))?$/;
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const parse = (name: string) => {
  const m = NAME.exec(name);
  if (!m) throw new Error(`not a lock's name: ${name}`);
  return { letters: m[1], where: m[2], landmark: m[3], ordinal: m[4] ?? null, from: m[5] ?? null };
};
/** A passage's middle, in cells (north is -y). */
const middle = (edge: number): [number, number] => {
  const [[ax, ay], [bx, by]] = edgeCells(edge).map(cellXY);
  return [(ax + bx) / 2, (ay + by) / 2];
};

/**
 * The sets of passages lockLabels is asked to name here: each night's locks with the night before's, runs of
 * passages in the world's order (neighbours along a border, so names collide), and every passage at once.
 */
const edgeSets = (W: Layout): number[][] => {
  const edges = W.passages.map((p) => p.edge);
  const runs = Array.from({ length: Math.ceil(edges.length / 8) }, (_, i) => edges.slice(i * 8, i * 8 + 8));
  return [...NIGHTS.map((n) => [...locksOfNight(W, n - 1), ...locksOfNight(W, n)]), ...runs, edges];
};

test('lockLabels names each passage of a set its own way, and only where names collide (P3-X26)', () => {
  let toldApart = 0, numbered = 0;
  for (const W of WORLDS) {
    planThrough(W, 12);
    for (const set of edgeSets(W)) {
      const names = lockLabels(W, set);
      const edges = [...new Set(set)];
      expect([...names.keys()].sort((a, b) => a - b)).toEqual([...edges].sort((a, b) => a - b));
      expect(new Set(names.values()).size).toBe(edges.length);
      // However the set is given: in another order, or with an edge twice.
      expect(lockLabels(W, [...set].reverse().concat(set.slice(0, 1)))).toEqual(names);
      const base = (e: number) => lockLabel(W, e);
      const alike = (e: number) => edges.filter((f) => base(f) === base(e));
      for (const e of edges) {
        const name = names.get(e)!;
        const part = parse(name), own = parse(base(e));
        // An edge alone with its name keeps it; one that shares it is told apart, and keeps its zones and landmark.
        if (alike(e).length === 1) {
          expect(name).toBe(base(e));
          continue;
        }
        expect(part.where).not.toBe('by');
        expect([part.letters, part.landmark]).toEqual([own.letters, own.landmark]);
        // The side named is the passage's side of its landmark (one of that name nearest either side of it): the axis
        // it is further along.
        const [mx, my] = middle(e);
        const sides = edgeCells(e)
          .map((c) => nearestLandmark(W, c))
          .filter((l) => l.name === own.landmark)
          .map((l) => {
            const [lx, ly] = cellXY(l.cell);
            const dx = mx - lx, dy = my - ly;
            return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'east of' : 'west of') : dy < 0 ? 'north of' : 'south of';
          });
        expect(sides).toContain(part.where);
        // Counted only where the side is shared too.
        const sameSide = alike(e).filter((f) => parse(names.get(f)!).where === part.where);
        expect(part.ordinal === null).toBe(sameSide.length === 1);
        toldApart++;
        if (part.ordinal !== null) numbered++;
      }
      // Counted first, second, … along the border from its north or west end, with none missing.
      const counted = new Map<string, number[]>();
      for (const e of edges) {
        const { ordinal, letters, where, landmark } = parse(names.get(e)!);
        if (ordinal === null) continue;
        const key = `${letters}|${where}|${landmark}`;
        counted.set(key, [...(counted.get(key) ?? []), e]);
      }
      for (const group of counted.values()) {
        const from = parse(names.get(group[0])!).from!;
        expect(group.every((e) => parse(names.get(e)!).from === from)).toBe(true);
        const [along, across] = from === 'west' ? [0, 1] : [1, 0];
        const order = [...group].sort((p, q) => middle(p)[along] - middle(q)[along] || middle(p)[across] - middle(q)[across] || p - q);
        expect(order.map((e) => parse(names.get(e)!).ordinal)).toEqual(order.map((_, i) => ORDINALS[i] ?? `${i + 1}th`));
        // From the west where the passages lie further apart east to west, else from the north.
        const spread = (k: 0 | 1) => Math.max(...group.map((e) => middle(e)[k])) - Math.min(...group.map((e) => middle(e)[k]));
        expect(from).toBe(spread(0) >= spread(1) ? 'west' : 'north');
      }
    }
  }
  // Both tie-breaks were needed somewhere.
  expect(toldApart).toBeGreaterThan(0);
  expect(numbered).toBeGreaterThan(0);
  expect(() => lockLabels(WORLDS[0], [-1])).toThrow();
});

test("vaultNights gives each vault's next open nights from a night on, agreeing with vaultOpensOn", () => {
  const W = WORLDS[0];
  for (const from of [1, 2, 7, 12]) {
    const rows = vaultNights(W, from, 3);
    expect(rows.map((r) => r.vault)).toEqual(W.vaults.map((_, i) => i));
    rows.forEach((row) => {
      const vault = W.vaults[row.vault];
      expect(row.zone).toBe(sectorOfCell(vault.cell));
      expect(row.nights).toHaveLength(3);
      expect(row.nights[0]).toBeGreaterThanOrEqual(from);
      expect(row.nights.every(vaultOpensOn.bind(null, vault))).toBe(true);
      // Nothing is skipped: every open night from `from` to the last one listed is listed.
      const last = row.nights[2];
      const all = Array.from({ length: last - from + 1 }, (_, i) => from + i).filter((n) => vaultOpensOn(vault, n));
      expect(row.nights).toEqual(all);
    });
  }
  expect(vaultNights(W, 3, 0).every((r) => r.nights.length === 0)).toBe(true);
});

test('the schedule is known a day ahead and the same for a seed', () => {
  for (const seed of [1, 2, 3]) {
    // One layout planned only to the night before and asked for the night, another planned well past it.
    for (const n of [2, 5, 9]) {
      const early = buildLayout(seed);
      planThrough(early, n - 1);
      const late = buildLayout(seed);
      planThrough(late, n + 3);
      expect(nightView(early, n)).toEqual(nightView(late, n));
      expect(nightView(buildLayout(seed), n)).toEqual(nightView(late, n));
    }
  }
}, 15_000);
