import { afterEach, describe, expect, test } from 'vitest';
import { rig, type Rig } from './gameRig';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, TREES } from '../../src/core/baseLayout';
import { worldToCell } from '../../src/core/grid';
import { tpAt } from '../../src/core/hours';
import { FELL_ORDER } from '../../src/people/duties';
import { AXE_SPOT } from '../../src/story/beats/lift';
import { FOOT, HANG_OFF, ROUTE, columnRoute, kitRoute, lookAt, topOf } from '../../src/story/climbRoute';
import { climbSite } from '../../src/story/deepSites';
import { endingTitle } from '../../src/story/endings';
import { ladderStep } from '../../src/story/ladder';
import { timesFired } from '../../src/story/patches';
import { STACK } from '../../src/story/stacks';
import { WEST } from '../../src/story/sunset';

// The Up endings (beta spec §12.1), each reached in the real run from the conditions its trigger reads, and each with
// its negative: the same flow with one condition missing, and no ending.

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

const use = (r: Rig): string | null => (r.ui.use as { use?: string } | null)?.use ?? null;

/** The afternoon out in the maze (the jump to `hhmm` is spent there): the day is not one spent in the base (no Shelved). */
function afternoonOut(r: Rig, day: number, hhmm: string): void {
  r.atCell(r.game.world.vaults[0]!.cell);
  r.to(tpAt(day, hhmm));
}

/**
 * Kit's route climbed from her chalk at the north gate to the wall's top (§9.1), as a player climbs it: Use at the
 * foot, then each next mark looked at and reached for, a rest on each ledge, and over the rim. `raised` after the
 * first fix (13 marks). On the top, standing.
 */
function climbKit(r: Rig, raised = false): void {
  const site = climbSite(), route = kitRoute(raised), g = r.game;
  r.at(site.x, site.z, 0);
  g.player.pitch = 0;
  expect(r.use()).toMatchObject({ kind: 'story', use: 'climbWall' });
  for (let at = 0; at < topOf(route); at++) {
    Object.assign(g.player, lookAt(at, at + 1, route));
    r.tick();
    r.until(() => use(r) === 'wallReach', 40);
    expect(use(r), `mark ${at}`).toBe('wallReach');
    if (ROUTE.ledges.includes(at)) r.run(30); // a rest: three seconds fill the grip
    r.input.next = { interact: true };
    r.tick();
  }
  r.until(() => g.storySystem.rules().top !== undefined, 30);
  expect(g.storySystem.rules().top).toMatchObject({ sit: false });
}

/** On the top: Sit (it turns you west). */
function sit(r: Rig): void {
  r.game.player.pitch = 0;
  expect(r.use()).toMatchObject({ use: 'topSit' });
  expect(r.game.storySystem.rules().top).toMatchObject({ sit: true });
}

/** A few steps along the top (the walk the dev patches, P1). */
function walkTop(r: Rig): void {
  r.game.player.pitch = 0;
  r.walk(Math.PI / 2, 15);
}

/**
 * Down from the top into the yard, as a player climbs down: stand, look down over the yard's side (south), Use; then on
 * the wall, each mark below looked at and stepped down to (a rest on each ledge), to the ground: by Kit's marks beside
 * them, else by the column the beat lays from where it puts you (climbRoute.columnRoute: its foot is where you hang from).
 */
function climbDown(r: Rig): void {
  const g = r.game;
  if (g.storySystem.rules().top?.sit) expect(r.use()).toMatchObject({ use: 'topStand' });
  const rim = g.storySystem.rules().top!.y;
  Object.assign(g.player, { yaw: Math.PI, pitch: -0.9 });
  r.tick(); // the story sees the look in one step, and Use offers what it said in the next
  expect(r.use()).toMatchObject({ use: 'wallDown' });
  r.tick();
  expect(g.storySystem.rules().perch).toBeDefined();
  // Beside Kit's marks the way down is by them, the next one lit.
  const lit = g.storySystem.props().find((p) => p.id === 'route')?.state.includes('next');
  const route = lit ? kitRoute(rim > CONFIG.WALL_H) : columnRoute('down', { x: g.player.x, z: g.player.z - HANG_OFF }, 0, 1, 0, rim);
  for (let at = topOf(route); at >= 0; at--) {
    Object.assign(g.player, lookAt(at, at === 0 ? FOOT : at - 1, route));
    r.tick();
    r.until(() => use(r) === 'wallDown', 40);
    expect(use(r), `down from mark ${at}`).toBe('wallDown');
    if (route.marks[at]?.ledge) r.run(30); // a rest
    r.input.next = { interact: true };
    r.tick();
  }
  r.until(() => g.storySystem.rules().perch === undefined, 40);
  expect([g.storySystem.rules().perch, g.storySystem.rules().top, r.ui.blackout.active]).toEqual([undefined, undefined, false]);
  g.player.pitch = 0;
}

describe('Not Responding (`crash`, §12.1): 50 items on one cell', () => {
  const WORKSHOP = BASE_PROPS.find((p) => p.kind === 'workshop')!;
  /** A spot in a yard cell by the workshop, far enough off the cell's centre that a stack there is not climbed from it. */
  const SPOT = { x: WORKSHOP.x + 7, z: WORKSHOP.z };
  const NEXT = { x: SPOT.x, z: SPOT.z - 4 };

  /** Bram's axe from its block, and trees felled (2 logs each) until the store holds `logs`. */
  function fellFor(r: Rig, logs: number): void {
    const g = r.game;
    expect(r.useAt(AXE_SPOT, { x: AXE_SPOT.x, z: AXE_SPOT.z + 1 })).toMatchObject({ use: 'axeTake' });
    while (g.people.stores.logs < logs) {
      const t = TREES[FELL_ORDER[g.people.felled]!]!, k = 1 - (t.r + 1) / Math.hypot(t.x, t.z);
      expect(r.useAt(t, { x: t.x * k, z: t.z * k })).toMatchObject({ use: 'treeFell' });
    }
  }
  /** A log carried from the workshop's store and set down where you stand at `at`. */
  function stackOne(r: Rig, at: { x: number; z: number }): void {
    expect(r.useAt(WORKSHOP, at)).toMatchObject({ use: 'stackTake' });
    expect(r.use()).toMatchObject({ use: 'stackPlace' });
  }

  test('an axe, 25 trees, and 50 logs set down one by one on one cell: the 50th is Not Responding; then Back to day 1', () => {
    const r = start();
    r.to(tpAt(1, '13:00'));
    expect(worldToCell(SPOT.x, SPOT.z)).toBeGreaterThanOrEqual(0);
    fellFor(r, STACK.crash);
    for (let i = 1; i < STACK.crash; i++) stackOne(r, SPOT);
    const cell = worldToCell(SPOT.x, SPOT.z);
    expect(r.game.story.climb.stacks).toEqual([{ cell, n: STACK.crash - 1 }]);
    expect(r.ids).toEqual([]);
    stackOne(r, SPOT);
    expect(r.ids).toEqual(['crash']);
    expect(r.game.betaLog.dev.log.filter((e) => e.kind === 'crash').map((e) => e.place)).toEqual([String(cell)]);
    expect(r.black()).toBe(endingTitle('crash'));
    expect(r.restarts.map((x) => x.after)).toEqual(['day1']);
  });

  test('negative: the 50th set down on the next cell: two stacks, 49 and 1, and no ending', () => {
    const r = start();
    r.to(tpAt(1, '13:00'));
    fellFor(r, STACK.crash);
    for (let i = 1; i < STACK.crash; i++) stackOne(r, SPOT);
    stackOne(r, NEXT);
    expect(r.game.story.climb.stacks.map((s) => s.n)).toEqual([STACK.crash - 1, 1]);
    r.run(20);
    expect(r.ids).toEqual([]);
  });
});

describe('Sunset (`sunset`, §12.1): seven dusks at one high spot, facing west, still 30 s; no walking on the top', () => {
  // Seven days of frames each: past the 5 s default when the machine is shared (5.1 s and 6.3 s in a full run).
  const SEVEN_DAYS = 60_000;
  /** Days 1 to `last`: each afternoon out, then Kit's route before dusk, Sit, the sunset watched, and off the wall. */
  function dusks(r: Rig, last: number, skip?: number): void {
    for (let day = 1; day <= last; day++) {
      if (day > 1) r.sleepTo(day);
      afternoonOut(r, day, '17:30');
      if (day === skip) continue;
      climbKit(r);
      sit(r);
      expect(r.game.player.yaw).toBe(WEST);
      r.to(tpAt(day, '18:20'));
      r.run(320); // 32 still seconds facing west
      if (r.ids.length > 0) return;
      climbDown(r);
    }
  }

  test('days 1 to 7 on Kit\'s wall at the one spot: the seventh sunset is Sunset; then Reinstall', () => {
    const r = start();
    dusks(r, 7);
    const sunsets = r.game.betaLog.dev.log.filter((e) => e.kind === 'sunset');
    expect(sunsets.map((e) => [e.day, e.place])).toEqual([1, 2, 3, 4, 5, 6, 7].map((d) => [d, 'top']));
    expect(new Set(sunsets.map((e) => e.subject)).size).toBe(1);
    expect(r.game.betaLog.dev.log.some((e) => e.kind === 'climb')).toBe(false); // no walking on the top: no fix
    expect(r.ids).toEqual(['sunset']);
    expect(r.black()).toBe(endingTitle('sunset'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  }, SEVEN_DAYS);

  test('negative: day 4 missed: the count starts again, and day 7\'s sunset is no ending', () => {
    const r = start();
    dusks(r, 7, 4);
    expect(r.game.betaLog.dev.log.filter((e) => e.kind === 'sunset').map((e) => e.day)).toEqual([1, 2, 3, 5, 6, 7]);
    expect(r.ids).toEqual([]);
  }, SEVEN_DAYS);
});

describe('No Walls (`nowall`, §12.1): five ladder climbs on five days, each after the previous fix', () => {
  /**
   * Days 1 to `days`, a climb each, walked on the top so the 21:00 build fixes it (P1). Days 1 and 2 are climbed for real
   * (Kit's route, then raised); days 3 and 4 (spikes with Mara's gloves, the air wall at 03:00) are logged as the climb
   * beat logs a walk on a finished top (`climb`), and day 5 (§9.3: "Climb a white-model wall or a root wall") as it logs
   * a root face climbed (`wall`, `root`; beta 15a: the fifth fix reads only those), their climbs being the beat's own tests'.
   */
  function ladder(r: Rig, days: number): void {
    for (let day = 1; day <= days; day++) {
      if (day > 1) r.sleepTo(day);
      afternoonOut(r, day, '16:00');
      if (day <= 2) {
        climbKit(r, day === 2);
        walkTop(r);
        climbDown(r);
      } else if (day < 5) r.game.betaLog.logEvent('climb', 'north');
      else r.game.betaLog.logEvent('wall', 'root');
      r.to(tpAt(day, '20:58'));
      r.until(() => timesFired(r.game.betaLog.dev, 'P1') === day || r.ids.length > 0, 60);
      expect(ladderStep(r.game.betaLog.dev), `the fix after day ${day}'s climb`).toBe(day);
    }
  }

  test('five fixes: day 6 dawns flat (its morning scene), and its dusk is No Walls; then the rollback', () => {
    const r = start();
    ladder(r, 5);
    r.sleepTo(6, 60);
    r.run(30);
    expect(r.scenes).toContain('nowall.morning');
    r.passBlack();
    r.to(tpAt(6, '17:58'));
    r.run(5);
    expect(r.ids).toEqual([]);
    r.until(() => r.ids.length > 0, 60);
    expect(r.ids).toEqual(['nowall']);
    expect(r.black()).toBe(endingTitle('nowall'));
    expect(r.deaths).toHaveLength(1);
  });

  test('negative: four fixes: day 6 has walls, and its dusk is no ending', () => {
    const r = start();
    ladder(r, 4);
    r.sleepTo(6, 60);
    r.run(30);
    expect(r.scenes).not.toContain('nowall.morning');
    r.to(tpAt(6, '18:30'));
    r.run(30);
    expect(r.ids).toEqual([]);
  });
});

