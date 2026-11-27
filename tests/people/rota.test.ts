import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { buildLayout, planThrough, type Layout } from '../../src/core/layout';
import { SECTORS } from '../../src/core/sectors';
import { npcDef } from '../../src/people/cast';
import {
  chartIndexes, lastDusk, movedLastNight, rotaFor, rotaOfDay, zoneGap, zoneOf, type Rota, type RotaEntry, type RunnerHistory,
} from '../../src/people/rota';
import { GATE_ZONE, NPC_RUNNERS, type PlayerRun, type RunnerId } from '../../src/people/runnerTypes';

const WAVES = CONFIG.WAVE_TIMES.length;
const LOOK_BACK = CONFIG.RUNNERS.lookBack;
const ZONES = SECTORS.map((_, z) => z);
const ZONE_A = SECTORS.findIndex((s) => s.letter === 'A');
const WORLDS = [1, 2, 3].map(buildLayout);
/** Days 2–30: every one of them has a night behind it. */
const DAYS = Array.from({ length: 29 }, (_, i) => i + 2);

const ALL_ALIVE = () => true;
/** A few crews: everyone, one dead, two left, and Mara alone. */
const CREWS: ((id: RunnerId) => boolean)[] = [
  ALL_ALIVE, (id) => id !== 'ivo', (id) => id === 'cass' || id === 'oren', (id) => id === 'mara',
];

const gateZone = (id: RunnerId): number => GATE_ZONE[npcDef(id).gate!];
const ascending = (a: readonly number[]): number[] => [...a].sort((x, y) => x - y);
const zonesRun = (r: Rota): number[] => ascending([...new Set(r.entries.map((e) => e.zone))]);
const npcEntries = (r: Rota) => r.entries.filter((e): e is RotaEntry & { who: RunnerId } => e.who !== 'player');
const dusk = (day: number): TimePoint => ({ day, phase: 'dusk', t: 1 });

/** Every zone is run or unrun, never both; `unrun` ascends; the player comes first, then NPC_RUNNERS order. */
function expectWellFormed(r: Rota): void {
  expect(ascending([...zonesRun(r), ...r.unrun])).toEqual(ZONES);
  expect(r.unrun).toEqual(ascending(r.unrun));
  const order = r.entries.map((e) => (e.who === 'player' ? -1 : NPC_RUNNERS.indexOf(e.who)));
  expect(order).toEqual(ascending(order));
  expect(new Set(order).size).toBe(order.length);
}

/** Every ordering of `a`. */
function permutations<T>(a: readonly T[]): T[][] {
  if (a.length <= 1) return [[...a]];
  return a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((rest) => [x, ...rest]));
}

/** Everyone alive, and every NPC runner home at every dusk; the player a runner. */
const HOME: RunnerHistory = { player: () => 'runs', aliveOn: () => true, homeAtDusk: () => true };

test("movedLastNight is the union of last night's three waves' zones, and nothing on day 1", () => {
  for (const W of WORLDS) {
    expect(movedLastNight(W, 1)).toEqual([]);
    for (const day of DAYS) {
      const moved = movedLastNight(W, day); // plans the night on demand
      const night = day - 1;
      const waves = W.shiftedSectors.slice((night - 1) * WAVES + 1, night * WAVES + 1);
      expect(waves).toHaveLength(WAVES);
      expect(moved).toEqual(ascending([...new Set(waves.flat())]));
    }
  }
});

test('with no player, the four NPC runners run four distinct zones and two go unrun', () => {
  for (const W of WORLDS) {
    for (const day of [1, ...DAYS]) {
      const r = rotaFor(W.seed, day, movedLastNight(W, day), 'none', ALL_ALIVE);
      expect(r.day).toBe(day);
      expect(r.entries.map((e) => e.who)).toEqual(NPC_RUNNERS);
      expect(zonesRun(r)).toHaveLength(4);
      expect(r.unrun).toHaveLength(2);
      expectWellFormed(r);
    }
  }
});

test("with the player, five zones are run and one goes unrun; the player's moved last night when any did", () => {
  let movedDays = 0;
  for (const W of WORLDS) {
    for (const day of DAYS) {
      const moved = movedLastNight(W, day);
      const r = rotaFor(W.seed, day, moved, 'runs', ALL_ALIVE);
      expect(r.entries.map((e) => e.who)).toEqual(['player', ...NPC_RUNNERS]);
      expect(zonesRun(r)).toHaveLength(5);
      expect(r.unrun).toHaveLength(1);
      expectWellFormed(r);
      if (moved.length > 0) {
        movedDays++;
        expect(moved).toContain(zoneOf(r, 'player'));
      }
    }
  }
  expect(movedDays).toBeGreaterThan(0);
  // A night that moved nothing still gives the player a zone.
  const still = rotaFor(WORLDS[0].seed, DAYS[0], [], 'runs', ALL_ALIVE);
  expect(ZONES).toContain(zoneOf(still, 'player'));
  expect(zonesRun(still)).toHaveLength(5);
});

test('the first runner day puts the player and Mara on zone A', () => {
  for (const W of WORLDS) {
    for (const day of DAYS) {
      const r = rotaFor(W.seed, day, movedLastNight(W, day), 'first', ALL_ALIVE);
      expect(r.entries.map((e) => e.who)).toEqual(['player', ...NPC_RUNNERS]);
      expect(zoneOf(r, 'player')).toBe(ZONE_A);
      expect(zoneOf(r, 'mara')).toBe(ZONE_A);
      const others = npcEntries(r).filter((e) => e.who !== 'mara').map((e) => e.zone);
      expect(new Set(others).size).toBe(others.length);
      expect(others).not.toContain(ZONE_A);
      expect(r.unrun).toHaveLength(SECTORS.length - 1 - others.length); // ruling S8: two, with Mara beside you
      expectWellFormed(r);
    }
  }
  // With Mara gone, the player runs zone A alone.
  const alone = rotaFor(WORLDS[0].seed, DAYS[0], movedLastNight(WORLDS[0], DAYS[0]), 'first', (id) => id !== 'mara');
  expect(zoneOf(alone, 'player')).toBe(ZONE_A);
  expect(zoneOf(alone, 'mara')).toBeNull();
  expect(alone.entries.filter((e) => e.zone === ZONE_A)).toHaveLength(1);
});

test("a dead runner's zone goes to nobody", () => {
  const notIvo = (id: RunnerId) => id !== 'ivo';
  for (const W of WORLDS) {
    for (const day of DAYS) {
      const r = rotaFor(W.seed, day, movedLastNight(W, day), 'runs', notIvo);
      expect(r.entries.map((e) => e.who)).toEqual(['player', ...NPC_RUNNERS.filter(notIvo)]);
      expect(zoneOf(r, 'ivo')).toBeNull();
      expect(zonesRun(r)).toHaveLength(4);
      expect(r.unrun).toHaveLength(2);
      expectWellFormed(r);
    }
  }
});

test('moved zones are run before unmoved ones', () => {
  let enough = 0, short = 0;
  for (const W of WORLDS) {
    for (const day of DAYS) {
      const moved = movedLastNight(W, day);
      for (const player of ['none', 'runs'] as const) {
        for (const alive of CREWS) {
          const run = zonesRun(rotaFor(W.seed, day, moved, player, alive));
          if (run.length >= moved.length) {
            enough++;
            for (const z of moved) expect(run).toContain(z);
          } else {
            // Too few runners for the moved zones: every one of them runs a moved zone.
            short++;
            for (const z of run) expect(moved).toContain(z);
          }
        }
      }
    }
  }
  expect(enough).toBeGreaterThan(0);
  expect(short).toBeGreaterThan(0);
});

test('the runners take the zones nearest their gates', () => {
  // The ring distance between zones, the long way round never counting.
  expect([zoneGap(0, 5), zoneGap(5, 0), zoneGap(0, 3), zoneGap(2, 2), zoneGap(1, 4), zoneGap(4, 2)]).toEqual([1, 1, 3, 0, 3, 2]);
  const players: PlayerRun[] = ['none', 'runs', 'first'];
  for (const W of WORLDS) {
    for (const day of DAYS) {
      for (const player of players) {
        for (const alive of CREWS) {
          const r = rotaFor(W.seed, day, movedLastNight(W, day), player, alive);
          // The crew the matching placed: every NPC runner but Mara at the player's side on a first day.
          const crew = npcEntries(r).filter((e) => !(player === 'first' && e.who === 'mara'));
          const total = (zones: readonly number[]) => crew.reduce((s, e, i) => s + zoneGap(gateZone(e.who), zones[i]), 0);
          const best = Math.min(...permutations(crew.map((e) => e.zone)).map(total));
          expect(total(crew.map((e) => e.zone))).toBe(best);
        }
      }
    }
  }
});

test('the same seed and day give the same rota', async () => {
  const asks = WORLDS.flatMap((W) => DAYS.slice(0, 10).map((day) => ({ seed: W.seed, day, moved: movedLastNight(W, day) })));
  const first = asks.map(({ seed, day, moved }) => rotaFor(seed, day, moved, 'runs', ALL_ALIVE));
  // A fresh copy of the module has nothing memoised: it works each rota out again.
  vi.resetModules();
  const fresh = await import('../../src/people/rota');
  const again = asks.map(({ seed, day, moved }) => fresh.rotaFor(seed, day, [...moved], 'runs', () => true));
  expect(again).toEqual(first);
  // The seed and the day matter.
  expect(new Set(first.map((r) => JSON.stringify(r.entries))).size).toBeGreaterThan(1);
  // What the memo hands out cannot be changed under it.
  expect(Object.isFrozen(first[0])).toBe(true);
  expect(Object.isFrozen(first[0].entries)).toBe(true);
  expect(Object.isFrozen(first[0].entries[0])).toBe(true);
  expect(Object.isFrozen(first[0].unrun)).toBe(true);
});

test("rotaOfDay is rotaFor on the day's moved zones, the player's status and who the history says can run", () => {
  const lost: RunnerHistory = { player: () => 'runs', aliveOn: (id) => id !== 'ivo', homeAtDusk: () => true };
  for (const W of WORLDS) {
    for (const day of DAYS) {
      expect(rotaOfDay(W, HOME, day)).toBe(rotaFor(W.seed, day, movedLastNight(W, day), 'runs', ALL_ALIVE));
      const without = rotaOfDay(W, lost, day);
      expect(without).toBe(rotaFor(W.seed, day, movedLastNight(W, day), 'runs', (id) => id !== 'ivo'));
      expect(zoneOf(without, 'ivo')).toBeNull();
    }
  }
});

test("by day the chart stands at yesterday's dusk; from dusk on it holds today's run", () => {
  for (const W of WORLDS) {
    expect(Array.from(chartIndexes(W, { day: 1, phase: 'day', t: 300 }, HOME))).toEqual(ZONES.map(() => 0));
    for (const d of [2, 9, 17]) {
      expect(lastDusk({ day: d, phase: 'day', t: 300 })).toBe(d - 1);
      for (const phase of ['dusk', 'night', 'dawn'] as const) expect(lastDusk({ day: d, phase, t: 1 })).toBe(d);
      const byDay = chartIndexes(W, { day: d, phase: 'day', t: 300 }, HOME);
      const atDusk = chartIndexes(W, { day: d, phase: 'dusk', t: 1 }, HOME);
      expect(byDay).toHaveLength(SECTORS.length);
      for (const e of npcEntries(rotaOfDay(W, HOME, d - 1))) expect(byDay[e.zone]).toBe((d - 2) * WAVES);
      for (const e of npcEntries(rotaOfDay(W, HOME, d))) expect(atDusk[e.zone]).toBe((d - 1) * WAVES);
      expect(Math.max(...byDay)).toBe((d - 2) * WAVES);
      expect(Math.max(...atDusk)).toBe((d - 1) * WAVES);
      // The night and the dawn keep the dusk's chart.
      expect(chartIndexes(W, { day: d, phase: 'night', t: 30 }, HOME)).toEqual(atDusk);
      expect(chartIndexes(W, { day: d, phase: 'dawn', t: 1 }, HOME)).toEqual(atDusk);
    }
  }
});

test('a zone\'s chart is the state of the last day an NPC runner came home from it', () => {
  // Ivo is lost on day 9 and Cass kept out on day 12, so some zones go a while uncharted.
  const h: RunnerHistory = {
    player: (d) => (d < 6 ? 'none' : 'runs'),
    aliveOn: (id, d) => !(id === 'ivo' && d > 9),
    homeAtDusk: (id, d) => !(id === 'ivo' && d >= 9) && !(id === 'cass' && d === 12),
  };
  for (const W of WORLDS) {
    for (const last of [3, 9, 12, 20]) {
      const chart = chartIndexes(W, dusk(last), h);
      for (const z of ZONES) {
        const chartedBy = (d: number) => npcEntries(rotaOfDay(W, h, d)).some((e) => e.zone === z && h.homeAtDusk(e.who, d));
        const later = Array.from({ length: last }, (_, i) => i + 1).filter((d) => d > chart[z] / WAVES + 1);
        expect(later.some(chartedBy), `zone ${z} by dusk ${last}`).toBe(false);
        // A chart past day 1's state is a day some NPC runner ran the zone and came home.
        if (chart[z] > 0) expect(chartedBy(chart[z] / WAVES + 1)).toBe(true);
      }
    }
  }
  // The chart reaches back `lookBack` days, the last dusk's among them, and no further.
  const W = WORLDS[0];
  const fromDay5: RunnerHistory = { ...HOME, homeAtDusk: (_, d) => d <= 5 };
  const within = chartIndexes(W, dusk(5 + LOOK_BACK - 1), fromDay5);
  for (const e of npcEntries(rotaOfDay(W, fromDay5, 5))) expect(within[e.zone]).toBe(4 * WAVES);
  expect(Array.from(chartIndexes(W, dusk(5 + LOOK_BACK), fromDay5))).toEqual(ZONES.map(() => 0));
});

test("a runner kept out or lost doesn't chart: their zone keeps its older chart", () => {
  const D = 12;
  const keptOut: RunnerHistory = { ...HOME, homeAtDusk: (id, d) => !(id === 'ivo' && d === D) };
  const lost: RunnerHistory = { ...HOME, aliveOn: (id, d) => !(id === 'ivo' && d > D), homeAtDusk: (id, d) => !(id === 'ivo' && d >= D) };
  for (const W of WORLDS) {
    const z = zoneOf(rotaOfDay(W, HOME, D), 'ivo')!;
    const home = chartIndexes(W, dusk(D), HOME);
    const before = chartIndexes(W, dusk(D - 1), HOME);
    expect(home[z]).toBe((D - 1) * WAVES);
    for (const h of [keptOut, lost]) {
      const chart = chartIndexes(W, dusk(D), h);
      expect(chart[z]).toBe(before[z]);
      expect(chart[z]).toBeLessThan(home[z]);
      for (const o of ZONES) if (o !== z) expect(chart[o]).toBe(home[o]);
    }
    // Lost, Ivo is on no rota after that day, so he charts nothing again.
    for (const d of [D + 1, D + 2]) expect(zoneOf(rotaOfDay(W, lost, d), 'ivo')).toBeNull();
  }
});

test('chartIndexes for day 45 costs under 5 ms once warm', () => {
  const W = WORLDS[0];
  planThrough(W, 45);
  // Nobody home is the worst case: it walks all `lookBack` days.
  const nobodyHome: RunnerHistory = { ...HOME, homeAtDusk: () => false };
  for (const h of [HOME, nobodyHome]) {
    const tp = dusk(45);
    chartIndexes(W, tp, h);
    const times = Array.from({ length: 20 }, () => {
      const t0 = performance.now();
      chartIndexes(W, tp, h);
      return performance.now() - t0;
    });
    expect(ascending(times)[10]).toBeLessThan(5); // the median of 20
  }
});
