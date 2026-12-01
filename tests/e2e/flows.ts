import { expect } from 'vitest';
import type { Rig } from './gameRig';
import { BASE_PROPS, ROOM_WAKE, toWorld } from '../../src/core/baseLayout';
import { anchorOf, cellCenter, type Dir } from '../../src/core/grid';
import { tpAt } from '../../src/core/hours';
import { AXE_SPOT } from '../../src/story/beats/lift';
import { isBelow } from '../../src/story/burrow';
import type { DutyBoardView } from '../../src/story/dutyBoard';
import { CHAIN_AT, LIFT, LIFT_SPOT } from '../../src/story/lift';
import { WEST } from '../../src/story/sunset';
import { worldSpots } from '../../src/story/worldSpots';

// The play the ending flows share (tests/e2e/endings*.test.ts): days spent out in the maze, the duty board, a sunset
// watched, the lift down, a wall faced. Each moves the player and presses E as play does; none sets the story's state.

/** You are in `_cut/`. */
export const below = (r: Rig): boolean => isBelow(r.game.player.x, r.game.player.z);

/** Each day to `day`'s morning, its afternoon out in the maze to `hhmm` (no day spent in the base: no Shelved). */
export function daysTo(r: Rig, day: number, hhmm: string): void {
  for (let d = r.game.clock.day; d <= day; d++) {
    if (d > r.game.clock.day) r.sleepTo(d);
    r.atCell(r.game.world.vaults[1]!.cell);
    r.to(tpAt(d, d === day ? hhmm : '20:30'));
  }
}

const BOARD = BASE_PROPS.find((p) => p.kind === 'board')!;
/** The duty board's face, and a step back from it facing it. */
export const BOARD_AT = toWorld(BOARD, 0, BOARD.d / 2), BOARD_FROM = toWorld(BOARD, 0, BOARD.d / 2 + 1);

/** Up to the duty board and E: its panel is open. */
export function openBoard(r: Rig): DutyBoardView {
  expect(r.useAt(BOARD_AT, BOARD_FROM)).toEqual({ kind: 'board' });
  expect(r.ui.missionBoard.isOpen).toBe(true);
  return r.ui.missionBoard.view as DutyBoardView;
}

/**
 * The afternoon out in the maze (so the day is not one spent in the base: no Shelved), then back in the base for
 * thirty-odd still seconds at dusk facing west: a sunset watched (+2 Humanity, once a day).
 */
export function watchSunset(r: Rig, day: number): void {
  r.atCell(r.game.world.vaults[0]!.cell);
  r.to(tpAt(day, '18:30'));
  r.at(ROOM_WAKE.x, ROOM_WAKE.z + 3, WEST);
  r.run(320);
}

/**
 * Down to `_cut/` the way §8.2 has it: Bram's axe from its block, five strikes at the chain, into the car and its
 * button; the ride (its cut and scene) to the bottom.
 */
export function goDown(r: Rig): void {
  const g = r.game;
  // The car runs on play's seconds, not the clock's: a trip under way when the hours were jumped is still under way.
  r.atCell(g.world.vaults[1]!.cell);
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

/** A step back into `cell` from its `side` wall (0.8 m), facing it, and E: what was offered. */
export function atWall(r: Rig, cell: number, side: Dir): unknown {
  const at = anchorOf(cell, side), mid = cellCenter(cell), d = Math.hypot(mid.x - at.x, mid.z - at.z);
  return r.useAt(at, { x: at.x + ((mid.x - at.x) / d) * 0.8, z: at.z + ((mid.z - at.z) / d) * 0.8 });
}

/** The same at the `// TODO` cell's exit wall. */
export function atTodo(r: Rig): unknown {
  const todo = worldSpots(r.game.world).todo;
  return atWall(r, todo.cell, todo.side);
}
