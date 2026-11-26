import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { edgeCells } from '../../src/core/grid';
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
