import { afterEach, describe, expect, test } from 'vitest';
import { rig, type Rig } from './gameRig';
import { BASE_PROPS, ROOM_WAKE, toWorld } from '../../src/core/baseLayout';
import { N, SIDE_UNIT, anchorOf, cellCenter, type Dir } from '../../src/core/grid';
import { tpAt } from '../../src/core/hours';
import type { DutyBoardView } from '../../src/story/dutyBoard';
import { endingTitle } from '../../src/story/endings';
import { FIVE, GREY_ENTRY, MAZE_CELL, greyWorld, heroSpot } from '../../src/story/grey';
import { WEST } from '../../src/story/sunset';
import { pinkStretch } from '../../src/story/worldEdits';
import { worldSpots } from '../../src/story/worldSpots';

// The Out endings (beta spec §12.3), each reached in the real run from the conditions its trigger reads, and each with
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

/**
 * Out through the pink stretch at 03:00 on night 1 (no climb needed, §12.3): stood in its cell facing out, the stick
 * held forward until you are off the grid and on the grey, the trip begun.
 */
function outThroughPink(r: Rig): void {
  const g = r.game;
  r.atCell(g.world.vaults[1]!.cell);
  r.to(tpAt(1, '20:30'));
  r.to(tpAt(1, '03:01'));
  const pink = pinkStretch(g.world, g.worldSys.pinkZone());
  const s = pink[pink.length >> 1]!, [ux, uz] = SIDE_UNIT[s.side];
  r.atCell(s.cell, Math.atan2(ux, -uz));
  r.tick();
  r.until(() => g.grey.inside, 80, 100);
  for (let i = 0; i < 80 && !g.grey.inside; i++) r.walk(Math.atan2(ux, -uz), 1);
  expect(g.grey.inside).toBe(true);
  expect(g.grey.trip).toMatchObject({ shut: false });
  expect([g.player.x, g.player.z]).toEqual([GREY_ENTRY.x, GREY_ENTRY.z]);
}

/** A step into each of `ids`' worlds (out on the grey), a few frames in each. */
function visit(r: Rig, ids: readonly string[]): void {
  for (const id of ids) {
    const w = greyWorld(id as (typeof FIVE)[number]);
    r.at(w.x, w.z);
    r.run(3);
  }
}

describe('Off the Map (`out`, §12.3): outside the outer wall when its hole closes', () => {
  test('out through the pink stretch at 03:00, and still by the wall at 05:00: Off the Map; then the rollback', () => {
    const r = start();
    outThroughPink(r);
    r.to(tpAt(1, '04:59'));
    r.until(() => r.ids.length > 0, 100);
    expect(r.ids).toEqual(['out']);
    expect(r.game.betaLog.dev.log.filter((e) => e.kind === 'gray').map((e) => e.subject)).toEqual(['out']);
    expect(r.black()).toBe(endingTitle('out'));
    expect(r.deaths).toHaveLength(1);
  });

  test('negative: out, then far off into the grey (40 m) as it shuts, and not back to the wall: no ending', () => {
    const r = start();
    outThroughPink(r);
    r.at(GREY_ENTRY.x, GREY_ENTRY.z - 40);
    r.to(tpAt(1, '04:59'));
    r.run(100);
    expect(r.game.grey.trip).toMatchObject({ shut: true });
    expect(r.ids).toEqual([]);
  });
});

describe('Keep Them Company (`stay`, §12.3): sit next to a protagonist in one of the five worlds', () => {
  test('out on the grey, to the first world\'s protagonist, Sit: Keep Them Company; then Reinstall', () => {
    const r = start();
    outThroughPink(r);
    const h = heroSpot(greyWorld(FIVE[0]))!;
    expect(r.useAt(h, { x: h.x, z: h.z + 1.5 })).toMatchObject({ kind: 'story', use: 'greySit' });
    r.run(3);
    expect(r.ids).toEqual(['stay']);
    expect(r.black()).toBe(endingTitle('stay'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('negative: the same world walked into and stood in beside them, never Sit: no ending', () => {
    const r = start();
    outThroughPink(r);
    const h = heroSpot(greyWorld(FIVE[0]))!;
    r.at(h.x, h.z + 1.5, 0);
    r.run(40);
    expect(r.game.story.grey.seen).toContain(FIVE[0]);
    expect(r.ids).toEqual([]);
  });
});

describe('The First Game (`first`, §12.3): all five worlds visited without sitting; then MAZE!!, three steps', () => {
  /** MAZE!!'s cell (column, row) as a world spot: column 0 west, row 0 north, MAZE_CELL apart about its centre. */
  const mazeCell = (col: number, row: number): { x: number; z: number } => {
    const m = greyWorld('maze');
    return { x: m.x + (col - 1) * MAZE_CELL, z: m.z + (row - 1) * MAZE_CELL };
  };
  /** In at MAZE!!'s south (1, 2), then north, east, north: its exit (2, 0). */
  function threeSteps(r: Rig): void {
    for (const [c, w] of [[1, 2], [1, 1], [2, 1], [2, 0]] as const) {
      const at = mazeCell(c, w);
      r.at(at.x, at.z);
      r.run(2);
    }
  }

  test('the five walked into, none sat with: the sixth stands, and its exit, three steps in, is The First Game; then Reinstall', () => {
    const r = start();
    outThroughPink(r);
    visit(r, FIVE);
    expect(r.game.story.grey.seen).toEqual([...FIVE]);
    threeSteps(r);
    expect(r.ids).toEqual(['first']);
    expect(r.black()).toBe(endingTitle('first'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('negative: four of the five: no sixth, and its exit\'s spot is only grey: no ending', () => {
    const r = start();
    outThroughPink(r);
    visit(r, FIVE.slice(0, 4));
    threeSteps(r);
    expect(r.ids).toEqual([]);
  });
});

describe('White (`white`, §12.3): out of the `// TODO` exit with no name ("Let me go." on night 6)', () => {
  const BOARD = BASE_PROPS.find((p) => p.kind === 'board')!;
  const BOARD_AT = toWorld(BOARD, 0, BOARD.d / 2), BOARD_FROM = toWorld(BOARD, 0, BOARD.d / 2 + 1);
  function openBoard(r: Rig): DutyBoardView {
    expect(r.useAt(BOARD_AT, BOARD_FROM)).toEqual({ kind: 'board' });
    return r.ui.missionBoard.view as DutyBoardView;
  }
  /**
   * Days 1 to 5, each afternoon out and back for a sunset watched in the base (+2 each, §6); on day 5, at Humanity 10,
   * "I'm human." left on the board (+5: the dev knows) unless `quiet`. Day 6 to 21:00 (out in the maze till then).
   */
  function toNightSix(r: Rig, quiet = false): void {
    for (let day = 1; day <= 5; day++) {
      if (day > 1) r.sleepTo(day);
      r.atCell(r.game.world.vaults[1]!.cell);
      r.to(tpAt(day, '18:30'));
      r.at(ROOM_WAKE.x, ROOM_WAKE.z + 3, WEST);
      r.run(320);
    }
    expect(r.game.betaLog.humanity().n).toBe(10);
    if (!quiet) {
      openBoard(r);
      r.ui.missionBoard.onMessage('human');
      r.ui.missionBoard.clickClose();
      expect(r.game.betaLog.humanity().knows).toBe(true);
    }
    r.sleepTo(6);
    r.atCell(r.game.world.vaults[1]!.cell);
    r.to(tpAt(6, '21:01'));
    r.run(20); // the build's ten seconds
  }
  /** A step back into the exit cell from the `// TODO` wall, facing it, and E. */
  function atTodo(r: Rig): unknown {
    const todo = worldSpots(r.game.world).todo, mid = cellCenter(todo.cell), d = Math.hypot(mid.x - todo.at.x, mid.z - todo.at.z);
    return r.useAt(todo.at, { x: todo.at.x + ((mid.x - todo.at.x) / d) * 0.8, z: todo.at.z + ((mid.z - todo.at.z) / d) * 0.8 });
  }

  test('the dev knows by day 5; night 6 asks, "Let me go." is picked, and Walk out at the // TODO cell is White; then the rollback', () => {
    const r = start();
    toNightSix(r);
    const v = openBoard(r); // by night: it lights up for the question (§11.1)
    expect(v.question?.choices.map((c) => c.id)).toContain('white');
    r.ui.missionBoard.onPick('white');
    r.ui.missionBoard.clickClose();
    expect(atTodo(r)).toMatchObject({ kind: 'story', use: 'letGoOut' });
    r.run(3);
    expect(r.ids).toEqual(['white']);
    expect(r.black()).toBe(endingTitle('white'));
    expect(r.deaths).toHaveLength(1);
  });

  /** A step back into `cell` from its `side` wall, facing it, and E. */
  function atWall(r: Rig, cell: number, side: Dir): unknown {
    const at = anchorOf(cell, side), mid = cellCenter(cell), d = Math.hypot(mid.x - at.x, mid.z - at.z);
    return r.useAt(at, { x: at.x + ((mid.x - at.x) / d) * 0.8, z: at.z + ((mid.z - at.z) / d) * 0.8 });
  }
  /** The door tool from vault 2 on night 2 (open 00:00-03:00), out before it shuts; day 3's afternoon out in the maze. */
  function doorTool(r: Rig): void {
    for (const day of [1, 2]) {
      if (day > 1) r.sleepTo(day);
      r.atCell(r.game.world.vaults[0]!.cell);
      r.to(tpAt(day, '20:30'));
    }
    r.to(tpAt(2, '01:00'));
    const tool = worldSpots(r.game.world).tool;
    expect(r.useAt(tool, { x: tool.x, z: tool.z + 1 })).toMatchObject({ use: 'toolTake' });
    expect(r.game.story.world.tool).toBe(true);
    r.atCell(r.game.world.vaults[0]!.cell);
    r.sleepTo(3);
    r.to(tpAt(3, '14:00'));
  }

  test('or the door tool (vault 2, night 2) on the // TODO wall on day 3, with no name: White; then the rollback', () => {
    const r = start();
    doorTool(r);
    expect(r.game.story.name).toBeNull();
    expect(atTodo(r)).toMatchObject({ kind: 'story', use: 'doorMake' });
    r.run(3);
    expect(r.ids).toEqual(['white']);
    expect(r.black()).toBe(endingTitle('white'));
    expect(r.deaths).toHaveLength(1);
  });

  test('negative: the door tool on the outer wall a cell along from the // TODO cell: a door (P8\'s), and no ending', () => {
    const r = start();
    doorTool(r);
    const todo = worldSpots(r.game.world).todo, along = todo.side === 'N' || todo.side === 'S' ? 1 : N;
    expect(atWall(r, todo.cell - along, todo.side)).toMatchObject({ use: 'doorMake' });
    r.run(5);
    expect(r.game.story.world.doors).toEqual([`b${todo.cell - along}${todo.side}`]);
    expect(r.ids).toEqual([]);
  });

  test('negative: no "I\'m human." (the dev never knows): night 6 asks nothing (the board stays shut), and the // TODO cell lets nobody out', () => {
    const r = start();
    toNightSix(r, true);
    expect(r.useAt(BOARD_AT, BOARD_FROM)).toBeNull();
    expect(r.ui.missionBoard.isOpen).toBe(false);
    expect(atTodo(r)).not.toMatchObject({ use: 'letGoOut' });
    r.run(10);
    expect(r.ids).toEqual([]);
  });
});
