import { beforeAll, describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { chartedMemory } from '../../src/core/chartMemory';
import { buildLayout } from '../../src/core/layout';
import { MapMemory } from '../../src/core/mapMemory';
import { loadSlot, saveSlot, type KV, type SaveData } from '../../src/core/save';
import { SECTORS } from '../../src/core/sectors';
import { boardView, type BoardView } from '../../src/people/board';
import { killNpc } from '../../src/people/lives';
import { historyOf } from '../../src/people/history';
import {
  chartIndexes, lastDusk, movedLastNight, rotaFor, zoneOf, type Rota,
} from '../../src/people/rota';
import { becomeRunner, grantForecast, mapStage, newRunner, pellForecastDue, runnerStatusOn } from '../../src/people/runner';
import type { MapStage, PlayerRun } from '../../src/people/runnerTypes';
import { SPECIALS, newPeople, setFlag, trustLevel } from '../../src/people/state';

// A runner's life, day by day (spec §7 beat 5, §8), pure: the player's pass on the runner test, the runners' rotas, the
// Chart House map's stages and its chart, and a dawn save read back at each morning. One run of 30 days is lived once
// and the cases read it, so the planned nights are worked out only once.

const W = buildLayout(3);
const LAST = 30;
const PASS_DAY = CONFIG.RUNNER_TEST.day;
const PASS_SECONDS = 24;
/** Just enough trust for Pell's special, from the level it unlocks at. */
const PELL_TRUST = CONFIG.TRUST.levels[SPECIALS.pell!.level - 1];
const IVO_DIES = 15;
const ZONE_A = SECTORS.findIndex((s) => s.letter === 'A');
const WAVES = CONFIG.WAVE_TIMES.length;
const days = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** What the player and the base knew at one dawn. */
interface Morning {
  day: number;
  status: PlayerRun;
  stage: MapStage;
  forecast: number;
  rota: Rota;
  moved: number[];
  chart: Int32Array;
  charted: Int32Array;
  board: BoardView;
}

/** The run's knowledge at day `day`'s dawn, from its three blocks alone: what a save holds, and nothing else. */
function morningOf(day: number, save: Pick<SaveData, 'runner' | 'people' | 'seen' | 'coreDoorOpen'>): Morning {
  const tp: TimePoint = { day, phase: 'day', t: 0 };
  const { runner, people } = save;
  const history = historyOf(runner, people);
  const status = runnerStatusOn(runner, day);
  const stage = mapStage(runner, save.coreDoorOpen);
  const moved = movedLastNight(W, day);
  const rota = rotaFor(W.seed, day, moved, status, (id) => history.aliveOn(id, day));
  const chart = chartIndexes(W, tp, history);
  const charted = chartedMemory(W, new MapMemory(save.seen), chart).seen;
  const dusk = lastDusk(tp);
  const homeZones = dusk === 0 ? null : rotaFor(
    W.seed, dusk, movedLastNight(W, dusk), runnerStatusOn(runner, dusk), (id) => history.aliveOn(id, dusk),
  ).entries.filter((e) => e.who !== 'player' && history.homeAtDusk(e.who, dusk)).map((e) => e.zone).sort((a, b) => a - b);
  const forecast = stage >= 2 ? runner.forecast : 0;
  const board = boardView(W, tp, rota, forecast, homeZones && { day: dusk, zones: homeZones });
  return { day, status, stage, forecast: runner.forecast, rota, moved, chart, charted, board };
}

const mem = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

describe("a runner's life, day by day", () => {
  /** Each day's morning as the live run has it, and as its dawn save reads back. */
  const lived: Morning[] = [];
  const reread: Morning[] = [];
  const saveBy: SaveData[] = [];
  let ivoZoneOnDeathDay = -1;

  beforeAll(() => {
    const runner = newRunner();
    const people = newPeople();
    expect(trustLevel(PELL_TRUST)).toBe(SPECIALS.pell!.level);
    people.trust.pell = PELL_TRUST;
    const own = new MapMemory();
    const kv = mem();
    for (const day of days(1, LAST)) {
      // The dawn's work (Game.dawnWork): Pell hands over his forecast once it is due.
      if (pellForecastDue(runner, people, day)) grantForecast(runner, 'pell');
      // The player's own sight, at that dawn's state, so the charted map has something of the player's to lay over.
      const first = (day - 1) % W.landmarks.length;
      own.markSeen([W.landmarks[first].cell, W.landmarks[(first + 1) % W.landmarks.length].cell], (day - 1) * WAVES);
      const coreDoorOpen = day === LAST;
      const save: SaveData = {
        v: 4, seed: W.seed, cycle: day - 1, pages: Array(CONFIG.PAGES).fill(false), caught: 0, nightsOutside: 0,
        seen: own.toJSON(), coreDoorOpen, people, runner,
      };
      lived.push(morningOf(day, save));
      expect(saveSlot(kv, 1, save, [])).toBe(true);
      const back = loadSlot(kv, 1)!;
      saveBy.push(back);
      reread.push(morningOf(day, back));
      if (day === IVO_DIES) {
        ivoZoneOnDeathDay = zoneOf(lived[day - 1].rota, 'ivo') ?? -1;
        killNpc(people, 'ivo', day);
        setFlag(people, 'rescue.left', day); // the story's rescue ended without him: Pell's forecast may come (C15)
      }
      if (day === PASS_DAY) becomeRunner(runner, day, PASS_SECONDS);
    }
  });

  const morning = (day: number): Morning => lived[day - 1];

  test('the test is offered from day 2, and passing it in 24 s is well inside its limit', () => {
    expect(PASS_DAY).toBe(2);
    expect(PASS_SECONDS).toBeLessThan(CONFIG.RUNNER_TEST.limit);
  });

  test('the days before the pass are stage 0: no map, no runner, no forecast', () => {
    for (const day of days(1, PASS_DAY - 1)) {
      const m = morning(day);
      expect(m.status).toBe('none');
      expect(m.stage).toBe(0);
      expect(m.forecast).toBe(0);
      expect(m.board.forecast).toEqual([]);
      expect(zoneOf(m.rota, 'player')).toBeNull();
    }
    expect(mapStage(newRunner(), true)).toBe(0); // the core door open gives no map to a player who has not passed
  });

  test("the player passes on day 2: the map is theirs by day 3's dawn, first run on day 3, running from day 4", () => {
    expect(morning(PASS_DAY).status).toBe('none'); // the morning of the pass day: not passed yet
    expect(saveBy[PASS_DAY - 1].runner.passedOn).toBeNull();
    expect(saveBy[PASS_DAY].runner).toEqual({ passedOn: PASS_DAY, best: PASS_SECONDS, forecast: 0 });
    expect(morning(PASS_DAY + 1).stage).toBe(1);
    expect(morning(PASS_DAY + 1).board.forecast).toEqual([]); // stage 1: the coming night only
  });

  test('day 3 is the first run: the player and Mara, together on zone A', () => {
    const m = morning(PASS_DAY + 1);
    expect(m.status).toBe('first');
    expect(zoneOf(m.rota, 'player')).toBe(ZONE_A);
    expect(zoneOf(m.rota, 'mara')).toBe(ZONE_A);
    expect(m.rota.entries.filter((e) => e.zone === ZONE_A).map((e) => e.who)).toEqual(['player', 'mara']);
  });

  test("from day 4 the player runs, one zone goes unrun each day until Ivo is lost, and the player's zone moved last night when any did", () => {
    for (const day of days(PASS_DAY + 2, LAST)) {
      const m = morning(day);
      expect(m.status).toBe('runs');
      const mine = zoneOf(m.rota, 'player');
      expect(mine).not.toBeNull();
      if (m.moved.length > 0) expect(m.moved).toContain(mine);
      // Five runners on six zones: one unrun. Without Ivo (his last run is the day he dies), two.
      expect(m.rota.unrun).toHaveLength(day <= IVO_DIES ? 1 : 2);
    }
  });

  test("with Pell's trust at 50, the map reads ahead from the morning after the rescue ended without Ivo, and not before", () => {
    const pellFrom = IVO_DIES + 1;
    const depth = CONFIG.MAP.forecast.pell;
    expect(depth).toBe(3); // tomorrow and the two nights after
    for (const day of days(PASS_DAY + 1, pellFrom - 1)) {
      expect(morning(day).stage).toBe(1);
      expect(morning(day).forecast).toBe(0);
      expect(morning(day).board.forecast).toEqual([]);
    }
    for (const day of days(pellFrom, LAST - 1)) {
      const m = morning(day);
      expect(m.stage).toBe(2);
      expect(m.forecast).toBe(depth);
      expect(m.board.forecast.map((n) => n.night)).toEqual(days(day + 1, day + depth));
    }
  });

  test('Ivo dies on day 15: from day 16 two zones go unrun, and he charts nothing from day 15', () => {
    expect(ivoZoneOnDeathDay).toBeGreaterThanOrEqual(0); // he ran on the day he died
    for (const day of days(IVO_DIES + 1, LAST)) {
      expect(zoneOf(morning(day).rota, 'ivo')).toBeNull();
      expect(morning(day).rota.unrun).toHaveLength(2);
    }
    // He did not come home that dusk: the zone he ran is not on the board's charting.
    const dusk = morning(IVO_DIES + 1).board.charted;
    expect(dusk?.day).toBe(IVO_DIES);
    expect(dusk?.zones).not.toContain(ivoZoneOnDeathDay);
    // Nobody else ran it that day, so day 15's state is never its chart (a later day's runner may chart it again).
    expect(morning(IVO_DIES + 1).chart[ivoZoneOnDeathDay]).toBeLessThan((IVO_DIES - 1) * WAVES);
    for (const day of days(IVO_DIES + 1, LAST)) {
      expect(morning(day).chart[ivoZoneOnDeathDay]).not.toBe((IVO_DIES - 1) * WAVES);
    }
    // While he lived he did chart: a dusk before it, he came home from the zone he had run.
    const charting = days(2, IVO_DIES).filter((day) => {
      const zone = zoneOf(morning(day - 1).rota, 'ivo');
      return zone !== null && morning(day).board.charted?.zones.includes(zone);
    });
    expect(charting.length).toBeGreaterThan(0);
  });

  test('with the core door open, the stage is 3', () => {
    const last = morning(LAST);
    expect(last.forecast).toBe(CONFIG.MAP.forecast.pell);
    expect(last.stage).toBe(3);
    expect(mapStage(saveBy[LAST - 1].runner, true)).toBe(3);
    expect(mapStage(saveBy[LAST - 1].runner, false)).toBe(2);
    expect(saveBy[LAST - 1].coreDoorOpen).toBe(true);
  });

  test("each dawn's v4 save, read back, gives the same knowledge", () => {
    for (const day of days(1, LAST)) {
      const a = lived[day - 1], b = reread[day - 1];
      expect(saveBy[day - 1].v).toBe(4);
      expect(b.stage).toBe(a.stage);
      expect(b.status).toBe(a.status);
      expect(b.forecast).toBe(a.forecast);
      expect(b.rota).toEqual(a.rota);
      expect([...b.chart]).toEqual([...a.chart]);
      expect([...b.charted]).toEqual([...a.charted]);
      expect(b.board).toEqual(a.board);
    }
  });
});
