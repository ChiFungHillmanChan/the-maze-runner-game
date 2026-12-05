import { afterEach, describe, expect, test } from 'vitest';
import { memoryKv, rig, type Rig } from './gameRig';
import { openBoard, watchSunset } from './flows';
import { ROOM_WAKE } from '../../src/core/baseLayout';
import { tpAt } from '../../src/core/hours';
import { savePlayed } from '../../src/core/keep';
import { loadSlot } from '../../src/core/save';
import { BUILDING_KEY, brokenStart } from '../../src/game/buildGuard';
import { endingTitle } from '../../src/story/endings';

// The Dev endings (beta spec §12.5, §12.8), each reached in the real run from the conditions its trigger reads, and
// each with its negative: the same flow with one condition missing, and no ending.

let live: Rig[] = [];
const start = (...a: Parameters<typeof rig>): Rig => {
  const r = rig(...a);
  live.push(r);
  return r;
};
afterEach(() => {
  for (const r of live) r.dispose();
  live = [];
});

/** The 21:00 build of `day` come by the clock: from 20:59, frames until 21:01 (or an ending). */
function throughNine(r: Rig, day: number): void {
  r.to(tpAt(day, '20:59'));
  r.until(() => r.ids.length > 0 || r.game.clock.timePoint().phase === 'night' && r.game.clock.t > 2, 200);
}

/** The 21:00 build of `day` printed its notes (a held build prints none). */
const built = (r: Rig, day: number): boolean => r.game.betaLog.dev.notes.some((n) => n.day === day && n.build === 1);

describe('No Response (`idle`, §12.5): after waking, touch nothing for 2 real minutes', () => {
  test('woken on day 1 and left alone: two minutes on, No Response; its black, then Back to day 1', () => {
    const r = start({ testStart: true });
    const t = r.game.clock.t;
    r.run(1150); // 115 s: still waiting
    expect([r.ids, r.game.clock.t]).toEqual([[], t]); // the test has not started: the clock stands
    r.run(80);
    expect(r.ids).toEqual(['idle']);
    expect(r.black()).toBe(endingTitle('idle'));
    expect(r.restarts.map((x) => x.after)).toEqual(['day1']);
  });

  test('negative: a look round at 1:55 starts the test, and the clock runs: no ending however long you then stand', () => {
    const r = start({ testStart: true });
    r.run(1150);
    r.input.next = { lookDX: 3 };
    r.tick();
    const t = r.game.clock.t;
    r.run(1500);
    expect(r.ids).toEqual([]);
    expect(r.game.clock.t).toBeGreaterThan(t + 100);
  });
});

describe('Shelved (`axed`, §12.5): three days in a row with no TODO done, mostly spent in the base', () => {
  /** Days 1 to 3 in your room; on day `out` (if any) the hours to 21:00 out in the maze. */
  function threeDays(out?: number): Rig {
    const r = start();
    for (const day of [1, 2, 3]) {
      if (day > 1) r.sleepTo(day);
      r.at(ROOM_WAKE.x, ROOM_WAKE.z);
      if (day === out) r.atCell(r.game.world.vaults[0]!.cell); // far out in the maze all day
      r.to(tpAt(day, '20:58'));
      throughNine(r, day);
      if (r.ids.length > 0) break;
    }
    return r;
  }

  test('days 1, 2 and 3 in the base and nothing done: day 3\'s 21:00 has no build, and it is Shelved; then Reinstall', () => {
    const r = threeDays();
    expect(r.game.betaLog.dev.log.filter((e) => e.kind === 'inbase').map((e) => [e.day, e.n])).toEqual([[1, 100], [2, 100], [3, 100]]);
    expect(r.game.betaLog.dev.log.some((e) => e.kind === 'todo')).toBe(false);
    expect(r.ids).toEqual(['axed']);
    expect([built(r, 1), built(r, 2), built(r, 3)]).toEqual([true, true, false]);
    expect(r.black()).toBe(endingTitle('axed'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('negative: day 2 spent out in the maze: no Shelved at day 3\'s 21:00, and its build runs', () => {
    const r = threeDays(2);
    expect(r.game.betaLog.dev.log.find((e) => e.kind === 'inbase' && e.day === 2)!.n).toBeLessThan(50);
    expect(r.ids).toEqual([]);
    expect(built(r, 3)).toBe(true);
  });
});

describe('Too Soon (`scare`, §12.5): leave "I\'m human." or "Let me out." while Humanity < 10', () => {
  test('"I\'m human." left on the board on day 1: no build at 21:00, and it is Too Soon; then Reinstall', () => {
    const r = start();
    r.to(tpAt(1, '14:00'));
    const v = openBoard(r);
    expect(v.message.canLeave).toBe(true);
    expect(r.game.betaLog.humanity().n).toBeLessThan(10);
    r.ui.missionBoard.onMessage('human');
    r.ui.missionBoard.clickClose();
    throughNine(r, 1);
    expect(r.ids).toEqual(['scare']);
    expect(built(r, 1)).toBe(false);
    expect(r.black()).toBe(endingTitle('scare'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('negative: five sunsets watched first (Humanity 10): the same slip is "…I knew it." (+5), and 21:00 builds', () => {
    const r = start();
    for (const day of [1, 2, 3, 4, 5]) {
      if (day > 1) r.sleepTo(day);
      watchSunset(r, day);
    }
    expect(r.ids).toEqual([]);
    expect(r.game.betaLog.dev.log.filter((e) => e.kind === 'sunset').map((e) => e.day)).toEqual([1, 2, 3, 4, 5]);
    expect(r.game.betaLog.humanity().n).toBe(10);
    r.sleepTo(6, 100);
    openBoard(r);
    r.ui.missionBoard.onMessage('human');
    r.ui.missionBoard.clickClose();
    expect(r.game.betaLog.humanity().n).toBeGreaterThanOrEqual(15); // +5: the dev knows
    throughNine(r, 6);
    expect(r.ids).toEqual([]);
  });
});

describe('Disconnected (`dc`, §12.5): the game closed during a build\'s 10 s; the next load has 2 real minutes', () => {
  /**
   * Day 1 played to `at` and the page closed there: no dispose (a closed tab runs none), so the build mark stays as the
   * build left it. Then the Continue main.ts makes: brokenStart reads the mark and the time played, and the run opens.
   */
  function closeAndContinue(at: string, testStart = false): { r: Rig; marked: string | null; broken: ReturnType<typeof brokenStart> } {
    const kv = memoryKv();
    const a = rig({ kv });
    a.to(tpAt(1, at));
    a.tick();
    const marked = kv.getItem(BUILDING_KEY);
    const save = loadSlot(kv, 3)!;
    const broken = brokenStart(kv, 3, save.seed, true, Date.now());
    return { r: start({ kv, save, broken: broken ?? undefined, testStart }), marked, broken };
  }

  test('closed at 21:00:05, mid-build: the Continue opens broken, the clock held; two minutes on, Disconnected; a rollback', () => {
    const { r, marked, broken } = closeAndContinue('21:00');
    expect(marked).not.toBeNull();
    expect(broken).toBe('dc');
    const t = r.game.clock.timePoint();
    r.run(1150);
    expect([r.ids, r.game.clock.timePoint()]).toEqual([[], t]);
    expect(r.game.loadWindow.broken).toBe(true);
    r.run(80);
    expect(r.ids).toEqual(['dc']);
    expect(r.black()).toBe(endingTitle('dc'));
    expect(r.deaths).toHaveLength(1); // a rollback: the session reloads this morning's save
  });

  test('with day 1\'s wait for the first input armed as well: two still minutes are Disconnected, not No Response', () => {
    // The endings play-test (2026-12-05): a day-1 Continue opened broken arms both two-minute counts, the load window's
    // and day 1's No Response; left untouched, No Response came first and Disconnected was never reached.
    const { r, broken } = closeAndContinue('21:00', true);
    expect(broken).toBe('dc');
    r.run(1150);
    expect(r.ids).toEqual([]);
    r.run(80);
    expect(r.ids).toEqual(['dc']);
    expect(r.black()).toBe(endingTitle('dc'));
  });

  test('negative: closed at 20:50, no build under way: the Continue is the run as saved, and no ending comes', () => {
    const { r, marked, broken } = closeAndContinue('20:50');
    expect([marked, broken]).toEqual([null, null]);
    r.run(1400);
    expect(r.ids).toEqual([]);
    expect(r.game.loadWindow.active).toBe(false);
  });
});

const DAY_MS = 86_400_000;

describe('A Week Late (`late`, §12.8): the real date jumped 7+ days between two plays', () => {
  /** A run put away at `then` (the time played main.ts writes at pagehide), and its Continue `days` later. */
  function comeBack(days: number, testStart = false): { r: Rig; broken: ReturnType<typeof brokenStart> } {
    const kv = memoryKv();
    const a = rig({ kv });
    a.to(tpAt(1, '15:00'));
    const then = 1_800_000_000_000;
    savePlayed(kv, then);
    const save = loadSlot(kv, 3)!;
    const broken = brokenStart(kv, 3, save.seed, true, then + days * DAY_MS);
    return { r: start({ kv, save, broken: broken ?? undefined, testStart }), broken };
  }

  test('with day 1\'s wait armed as well, a week on and the board never read: two still minutes are A Week Late, not No Response', () => {
    const { r, broken } = comeBack(7, true);
    expect(broken).toBe('late');
    r.run(1150);
    expect(r.ids).toEqual([]);
    r.run(80);
    expect(r.ids).toEqual(['late']);
  });

  test('a week on: the board holds seven slips never seen; read and put away, it is A Week Late', () => {
    const { r, broken } = comeBack(7);
    expect(broken).toBe('late');
    expect(r.game.cast.pinned).toHaveLength(7);
    r.run(20);
    expect(r.ids).toEqual([]);
    openBoard(r);
    r.run(5);
    r.ui.missionBoard.clickClose();
    r.run(5);
    expect(r.ids).toEqual(['late']);
    expect(r.black()).toBe(endingTitle('late'));
  });

  test('negative: six days and 23 hours on: the run as saved, no slips, no ending', () => {
    const { r, broken } = comeBack(7 - 1 / 24);
    expect(broken).toBeNull();
    expect(r.game.cast.pinned).toEqual([]);
    r.run(1400);
    expect(r.ids).toEqual([]);
  });
});

