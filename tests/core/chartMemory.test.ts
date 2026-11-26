import { expect, test } from 'vitest';
import { chartable, chartedMemory } from '../../src/core/chartMemory';
import { CELL_COUNT } from '../../src/core/grid';
import { buildLayout } from '../../src/core/layout';
import { MapMemory } from '../../src/core/mapMemory';
import { inSealed } from '../../src/core/sealed';
import { SECTORS, isYard, sectorOfCell } from '../../src/core/sectors';
import { stateIndexAt } from '../../src/core/timeline';
import { chartIndexes, movedLastNight, type RunnerHistory } from '../../src/people/rota';

const WORLDS = [1, 2, 3].map(buildLayout);
const ALL = [...Array(CELL_COUNT).keys()];
const ZONES = SECTORS.map((_, z) => z);

/** MapMemory's change counter (P3-PF12), read whether or not the class declares it yet. */
const versionOf = (m: MapMemory): number => (m as MapMemory & { version?: number }).version ?? 0;

test('chartable: every zone cell but the sealed block and the vaults, never the Yard', () => {
  for (const W of WORLDS) {
    const sealed = ALL.filter((c) => inSealed(W.base.sealed, c));
    const vaults = W.vaults.map((v) => v.cell);
    const yard = ALL.filter(isYard);
    expect(sealed.length).toBeGreaterThan(0);
    expect(vaults.length).toBeGreaterThan(0);
    expect(yard.length).toBeGreaterThan(0);
    expect(sealed.filter((c) => chartable(W, c))).toEqual([]);
    expect(vaults.filter((c) => chartable(W, c))).toEqual([]);
    expect(yard.filter((c) => chartable(W, c))).toEqual([]);
    const rest = ALL.filter((c) => !isYard(c) && !inSealed(W.base.sealed, c) && !vaults.includes(c));
    expect(rest.filter((c) => !chartable(W, c))).toEqual([]);
    // Every zone has its chart, the sealed block's own zone too, and the cell at the core door's outer side is charted.
    for (const z of ZONES) expect(rest.some((c) => sectorOfCell(c) === z)).toBe(true);
    expect(chartable(W, W.base.sealed.outside)).toBe(true);
    expect(chartable(W, -1)).toBe(false);
    expect(chartable(W, CELL_COUNT)).toBe(false);
  }
});

test('chartedMemory takes the later of own sight and the chart per cell, and leaves own untouched', () => {
  const W = WORLDS[0];
  const zoneIndex = ZONES.map((z) => 3 + 3 * z);
  const inZone = (z: number) => ALL.filter((c) => sectorOfCell(c) === z && chartable(W, c));
  const [newer, older, unseen] = inZone(2);
  const yardSeen = ALL.find(isYard)!;
  const yardUnseen = ALL.filter(isYard)[1];
  const [sealedSeen, sealedUnseen] = ALL.filter((c) => inSealed(W.base.sealed, c));
  const vault = W.vaults[0].cell;
  const own = new MapMemory();
  own.markSeen([newer], zoneIndex[2] + 4);
  own.markSeen([older], zoneIndex[2] - 2);
  own.markSeen([yardSeen, sealedSeen], 5); // own sight reaches the sealed block from stage 3
  const before = own.toJSON();

  const out = chartedMemory(W, own, zoneIndex);
  expect(own.toJSON()).toEqual(before);
  expect(out).not.toBe(own);
  expect(out.seen[newer]).toBe(zoneIndex[2] + 4);
  expect(out.seen[older]).toBe(zoneIndex[2]);
  expect(out.seen[unseen]).toBe(zoneIndex[2]);
  expect(out.seen[yardSeen]).toBe(5);
  expect(out.seen[yardUnseen]).toBe(-1);
  expect(out.seen[sealedSeen]).toBe(5);
  expect(out.seen[sealedUnseen]).toBe(-1);
  expect(out.seen[vault]).toBe(-1);
  const wrong = ALL.filter((c) => out.seen[c] !== (chartable(W, c) ? Math.max(own.seen[c], zoneIndex[sectorOfCell(c)]) : own.seen[c]));
  expect(wrong).toEqual([]);

  // Given a memory to write into, it fills that one, whatever it held, and hands it back.
  const into = new MapMemory();
  into.seen.fill(99);
  expect(chartedMemory(W, own, zoneIndex, into)).toBe(into);
  expect(into.toJSON()).toEqual(out.toJSON());
  expect(own.toJSON()).toEqual(before);
});

test('chartedMemory raises the version of the memory it writes whenever it changes a cell, and only then', () => {
  const W = WORLDS[0];
  const own = new MapMemory();
  const chart = ZONES.map(() => 0);
  const into = new MapMemory();
  const v0 = versionOf(into);
  chartedMemory(W, own, chart, into);
  const v1 = versionOf(into);
  expect(v1).toBeGreaterThan(v0);
  chartedMemory(W, own, chart, into);
  expect(versionOf(into)).toBe(v1); // the same cells again: nothing changed
  own.markSeen([ALL.find(isYard)!], 6);
  chartedMemory(W, own, chart, into);
  const v2 = versionOf(into);
  expect(v2).toBeGreaterThan(v1); // own sight moved on
  chart[4] = 9;
  chartedMemory(W, own, chart, into);
  expect(versionOf(into)).toBeGreaterThan(v2); // the chart moved on
});

test('a charted zone that moved since reads stale; one charted after its move reads fresh', () => {
  // Nobody is lost and every runner comes home; the player does not run, so the four NPC runners cover every moved zone.
  const home: RunnerHistory = { player: () => 'none', aliveOn: () => true, homeAtDusk: () => true };
  let checked = 0;
  for (const W of WORLDS) {
    for (const day of [2, 5, 11]) {
      const moved = movedLastNight(W, day);
      const byDay = { day, phase: 'day', t: 300 } as const;
      const atDusk = { day, phase: 'dusk', t: 1 } as const;
      // By day the chart is yesterday's, from before last night's moves; at dusk it is today's run, after them.
      const stale = chartedMemory(W, new MapMemory(), chartIndexes(W, byDay, home));
      const fresh = chartedMemory(W, new MapMemory(), chartIndexes(W, atDusk, home));
      for (const z of moved) {
        const cells = ALL.filter((c) => sectorOfCell(c) === z && chartable(W, c));
        expect(cells.filter((c) => !stale.isStale(W, c, stateIndexAt(byDay)))).toEqual([]);
        expect(cells.filter((c) => fresh.isStale(W, c, stateIndexAt(atDusk)))).toEqual([]);
        checked++;
      }
    }
  }
  expect(checked).toBeGreaterThan(0);
});
