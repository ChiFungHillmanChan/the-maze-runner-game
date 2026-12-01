import { afterEach, describe, expect, test } from 'vitest';
import { fakes, rig, type Rig } from './gameRig';
import { anchorOf, cellCenter } from '../../src/core/grid';
import { tpAt } from '../../src/core/hours';
import { AXE_SPOT } from '../../src/story/beats/lift';
import { isBelow, upSpot } from '../../src/story/burrow';
import { BOTTOM, CONSOLE_SPOT, TERMINAL_SPOT, bedsOf } from '../../src/story/cutBeds';
import { endingTitle } from '../../src/story/endings';
import { CHAIN_AT, LIFT, LIFT_SPOT } from '../../src/story/lift';
import { worldSpots } from '../../src/story/worldSpots';

// The Down endings (beta spec §12.2), each reached in the real run from the conditions its trigger reads, and each
// with its negative: the same flow with one condition missing, and no ending.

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
const below = (r: Rig): boolean => isBelow(r.game.player.x, r.game.player.z);

/** Each day to `day`'s morning, its afternoon out in the maze to `hhmm` (no day spent in the base: no Shelved). */
function daysTo(r: Rig, day: number, hhmm: string): void {
  for (let d = r.game.clock.day; d <= day; d++) {
    if (d > r.game.clock.day) r.sleepTo(d);
    r.atCell(r.game.world.vaults[1]!.cell);
    r.to(tpAt(d, d === day ? hhmm : '20:30'));
  }
}

/**
 * Down to `_cut/` the way §8.2 has it: Bram's axe from its block, five strikes at the chain, into the car and its
 * button; the ride (its cut and scene) to the bottom.
 */
function goDown(r: Rig): void {
  const g = r.game;
  // The car runs on play's seconds, not the clock's: a trip under way when the hours were jumped is still under way.
  r.atCell(r.game.world.vaults[1]!.cell);
  r.until(() => g.lift.run.motion.at === 'top' && g.lift.run.motion.queue.length === 0, 3000);
  expect(g.lift.run.motion.at).toBe('top');
  if (!g.story.lift.axes.includes('bram')) expect(r.useAt(AXE_SPOT, { x: AXE_SPOT.x, z: AXE_SPOT.z + 1 })).toMatchObject({ use: 'axeTake' });
  for (let i = 0; i < LIFT.strikes && g.story.lift.chain !== 'none'; i++) {
    expect(r.useAt(CHAIN_AT, { x: CHAIN_AT.x, z: CHAIN_AT.z + 1 })).toMatchObject({ use: 'chainCut' });
  }
  expect(g.story.lift.chain).toBe('none');
  r.at(LIFT_SPOT.x, LIFT_SPOT.z, 0);
  expect(r.use()).toMatchObject({ use: 'liftDown' });
  r.until(() => r.ui.blackout.active || below(r), 200);
  r.passBlack();
  r.until(() => below(r) && g.cutscene.playingId === null, 600);
  r.passBlack();
  expect(below(r)).toBe(true);
}

/** At `spot` below (facing its machine), E: what was offered. */
const useBelow = (r: Rig, spot: { x: number; z: number; yaw: number }): string | null => {
  r.at(spot.x, spot.z + 0.6, 0); // a step south of it, facing north to it
  r.tick();
  return (r.use() as { use?: string } | null)?.use ?? null;
};

describe('Write Yourself (`write`, §12.2): all six pages, and the terminal', () => {
  /** The page on `page`'s wall picked up: stood in its cell facing it, E. */
  function takePage(r: Rig, page: number): void {
    const p = r.game.world.pages.find((q) => q.page === page)!;
    expect(r.useAt(anchorOf(p.cell, p.side), cellCenter(p.cell))).toEqual({ kind: 'page', page });
  }
  /**
   * Pages 3 and 4 in vault 1 on night 2 (its door open from 00:00 to 03:00), out again before it shuts; pages 5 and 6 in
   * the sealed zone's small maze (stood at their walls: the ways in are the world beat's own tests'); `skip` left.
   */
  function pages(r: Rig, skip?: number): void {
    daysTo(r, 2, '20:30');
    r.to(tpAt(2, '01:00'));
    for (const page of [3, 4, 5, 6]) if (page !== skip) takePage(r, page);
    r.atCell(r.game.world.vaults[1]!.cell);
    r.run(5);
  }
  /** Day 3: down the lift, the terminal, the name and line typed and PRINT. */
  function terminal(r: Rig): string | null {
    daysTo(r, 3, '14:00');
    goDown(r);
    expect(useBelow(r, TERMINAL_SPOT)).toBe('terminal');
    const pad = fakes.Terminal.last!;
    expect(pad.isOpen).toBe(true);
    const said = pad.type('Ash', 'I wanted to see the sea.');
    r.run(3);
    return said;
  }

  test('pocket pages 1-2, vault 1\'s 3-4 and the sealed zone\'s 5-6; the terminal takes a name; up, and Walk out at the // TODO cell', () => {
    const r = start();
    expect(r.game.run.pages).toEqual([true, true, false, false, false, false]); // pages 1 and 2 in your pocket (§10.5)
    pages(r);
    expect(r.game.run.pages.every(Boolean)).toBe(true);
    expect(r.deaths).toEqual([]);
    expect(terminal(r)).toBe('term.ok');
    expect([r.game.story.name, r.game.story.lift.door]).toEqual(['Ash', true]);
    // Up the way you came down: the car waits below for you (sent down by the terminal).
    r.at(upSpot().x, upSpot().z, 0);
    expect(r.use()).toMatchObject({ use: 'climbUp' });
    r.run(5);
    expect(below(r)).toBe(false);
    const todo = worldSpots(r.game.world).todo, mid = cellCenter(todo.cell), d = Math.hypot(mid.x - todo.at.x, mid.z - todo.at.z);
    expect(r.useAt(todo.at, { x: todo.at.x + ((mid.x - todo.at.x) / d) * 0.8, z: todo.at.z + ((mid.z - todo.at.z) / d) * 0.8 })).toMatchObject({ use: 'writeOut' });
    r.run(3);
    expect(r.ids).toEqual(['write']);
    expect(r.black()).toBe(endingTitle('write'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('negative: page 6 never found: the terminal is locked at five, no name is taken, and the // TODO cell has no door', () => {
    const r = start();
    pages(r, 6);
    expect(terminal(r)).toBeNull();
    expect((fakes.Terminal.last!.view as { locked: number }).locked).toBe(5);
    expect([r.game.story.name, r.game.story.lift.door]).toEqual([null, false]);
    r.at(upSpot().x, upSpot().z, 0);
    r.use();
    r.run(5);
    const todo = worldSpots(r.game.world).todo, mid = cellCenter(todo.cell);
    r.useAt(todo.at, { x: (todo.at.x + mid.x) / 2, z: (todo.at.z + mid.z) / 2 });
    r.run(5);
    expect(r.ids).toEqual([]);
  });
});

describe('Swap (`swap`, §12.2): day 5+, Humanity ≤ 14, at the console 03:00-05:00', () => {
  function atConsole(r: Rig, day: number): void {
    daysTo(r, day, '20:00');
    goDown(r);
    r.at(BOTTOM.x, BOTTOM.z, 0);
    r.to(tpAt(day, '03:05'));
    r.run(3);
    expect(useBelow(r, CONSOLE_SPOT)).toBe('console');
  }

  test('day 5, 03:00: the console offers Take over, and pressing it is Swap; then Reinstall', () => {
    const r = start();
    atConsole(r, 5);
    expect(r.game.betaLog.humanity().n).toBeLessThanOrEqual(14);
    const pad = fakes.Console.last!;
    expect([pad.isOpen, pad.view, pad.offered]).toEqual([true, 'console.open', true]);
    pad.press(true);
    r.run(3);
    expect(r.ids).toEqual(['swap']);
    expect(r.black()).toBe(endingTitle('swap'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('negative: day 4, 03:00: the console is open but offers no Take over, and no ending comes', () => {
    const r = start();
    atConsole(r, 4);
    const pad = fakes.Console.last!;
    expect([pad.isOpen, pad.view, pad.offered]).toEqual([true, 'console.open', false]);
    pad.press(true); // a press the real panel never shows: the beat asks again, and it is no
    r.run(10);
    expect(r.ids).toEqual([]);
  });
});

describe('Stand-In (`double`, §12.2): NPC_10\'s empty bed at night', () => {
  /** Down on day 1, and at `hhmm` at your own bed (NPC_10's, a shirt like yours on the pillow), E. */
  function atOwnBed(r: Rig, hhmm: string): string | null {
    daysTo(r, 1, '20:00');
    goDown(r);
    r.at(BOTTOM.x, BOTTOM.z, 0);
    r.to(tpAt(1, hhmm));
    r.run(3);
    const own = bedsOf(r.game.story.husks.extra).find((b) => b.owner === 'you')!;
    r.at(own.spot.x, own.spot.z, 0);
    return (r.use() as { use?: string } | null)?.use ?? null;
  }

  test('night 1, 22:00: your Husk is out, and lying down in its bed is Stand-In; then Reinstall', () => {
    const r = start();
    expect(atOwnBed(r, '22:00')).toBe('bedSleep');
    r.run(3);
    expect(r.ids).toEqual(['double']);
    expect(r.black()).toBe(endingTitle('double'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('negative: the same bed at 20:40, before night: it is not offered, and no ending comes', () => {
    const r = start();
    expect(atOwnBed(r, '20:40')).not.toBe('bedSleep');
    r.run(10);
    expect(r.ids).toEqual([]);
  });
});

describe('Recycle Bin (`bin`, §12.2): in `_cut/` at 21:00 on night 7', () => {
  function belowAtNine(r: Rig, day: number): void {
    daysTo(r, day, '20:00');
    goDown(r);
    r.at(BOTTOM.x, BOTTOM.z, 0);
    r.to(tpAt(day, '20:58'));
    r.until(() => r.ids.length > 0 || (r.game.clock.timePoint().phase === 'night' && r.game.clock.t > 3), 200);
  }

  test('down on day 7 before 21:00 and not up again: night 7\'s 21:00 is Recycle Bin; then the rollback', () => {
    const r = start();
    belowAtNine(r, 7);
    expect(r.ids).toEqual(['bin']);
    expect(r.black()).toBe(endingTitle('bin'));
    expect(r.deaths).toHaveLength(1);
  });

  test('negative: the same on day 6: night 6\'s 21:00 below is no ending', () => {
    const r = start();
    belowAtNine(r, 6);
    expect(below(r)).toBe(true);
    expect(r.ids).toEqual([]);
  });
});

void use;
