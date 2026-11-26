import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { cellXY, edgeCells } from '../../src/core/grid';
import { buildLayout, planThrough } from '../../src/core/layout';
import { vaultOpensOn } from '../../src/core/rules';
import { lockLabel, nextNight, nightView, vaultNights } from '../../src/core/schedule';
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

/** A lock's name in parts: `the [ordinal ]B–C passage (by|north of|…) the dead tree`. */
const LABEL = /^the (?:(\S+) )?([A-F]–[A-F]) passage (by|north of|east of|south of|west of) the ([a-z ]+)$/;
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const parse = (label: string) => {
  const m = LABEL.exec(label);
  if (!m) throw new Error(`not a lock's name: ${label}`);
  return { ordinal: m[1] ?? null, letters: m[2], where: m[3], landmark: m[4] };
};

test('lockLabel names both zones and the nearest landmark', () => {
  for (const W of WORLDS) {
    for (const p of W.passages.slice(0, 40)) {
      const label = lockLabel(W, p.edge);
      const { letters, where, landmark } = parse(label);
      const [lo, hi] = p.zones;
      expect(letters).toBe(`${SECTORS[lo].letter}–${SECTORS[hi].letter}`);
      // The landmark is one of the nearest to either side of the passage...
      const [a, b] = edgeCells(p.edge);
      const near = [a, b].map((c) => nearestLandmark(W, c)).filter((l) => l.name === landmark);
      expect(near.length).toBeGreaterThan(0);
      // ...and a side named is the side of it the passage lies on: the axis it is further along (north is -y).
      if (where === 'by') continue;
      const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
      const sides = near.map((l) => {
        const [lx, ly] = cellXY(l.cell);
        const dx = (ax + bx) / 2 - lx, dy = (ay + by) / 2 - ly;
        return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'east of' : 'west of') : dy < 0 ? 'north of' : 'south of';
      });
      expect(sides).toContain(where);
    }
  }
  expect(() => lockLabel(WORLDS[0], -1)).toThrow();
});

test('every passage of a world has a name of its own: the side of its landmark, then an ordinal, only where names collide', () => {
  for (const W of WORLDS) {
    const labels = W.passages.map((p) => lockLabel(W, p.edge));
    expect(new Set(labels).size).toBe(labels.length);
    // The same for the seed every time, however it was asked.
    const again = buildLayout(W.seed);
    expect([...again.passages].reverse().map((p) => lockLabel(again, p.edge))).toEqual([...labels].reverse());
    const parts = labels.map(parse);
    const groupOf = (key: (p: ReturnType<typeof parse>) => string) => {
      const groups = new Map<string, ReturnType<typeof parse>[]>();
      for (const p of parts) groups.set(key(p), [...(groups.get(key(p)) ?? []), p]);
      return [...groups.values()];
    };
    // "by the" only for a passage alone with its zones and landmark's name; a side only where there are more.
    for (const g of groupOf((p) => `${p.letters}|${p.landmark}`)) {
      expect(g.map((p) => p.where === 'by'), g.map((p) => p.letters + ' ' + p.landmark).join()).toEqual(g.map(() => g.length === 1));
    }
    // An ordinal only where the side is shared too, and then counted first, second, … with none missing.
    for (const g of groupOf((p) => `${p.letters}|${p.where}|${p.landmark}`)) {
      if (g.length === 1) expect(g[0].ordinal).toBeNull();
      else expect(g.map((p) => p.ordinal).sort()).toEqual(g.map((_, i) => ORDINALS[i] ?? `${i + 1}th`).sort());
    }
  }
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
});
