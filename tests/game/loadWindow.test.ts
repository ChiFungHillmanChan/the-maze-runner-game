import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { cellCenter, edgeCenter } from '../../src/core/grid';
import type { KV } from '../../src/core/save';
import { createWorld } from '../../src/core/world';
import { BUILDING_KEY, type Broken } from '../../src/game/buildGuard';
import { liveBoxSource } from '../../src/game/collision';
import { LoadWindow, WINDOW_SECONDS, type LoadWindowHost } from '../../src/game/loadWindow';
import type { PlayerState } from '../../src/game/player';
import type { StepFrame } from '../../src/game/system';
import type { NoteSlip } from '../../src/story/dutyBoard';
import type { BookId } from '../../src/story/ids';
import { brokenLift } from '../../src/render/maze';

// A broken Continue's two minutes (beta stage 10, game/loadWindow), and the build mark it keeps for the next load.

const WORLD = createWorld(3);
const SEALED = WORLD.base.sealed;
const DAYTIME: TimePoint = { day: 2, phase: 'day', t: 30 };

function rig(broken: Broken | null) {
  const map = new Map<string, string>();
  const kv: KV = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
  const out = { learned: [] as string[], endings: [] as BookId[], pinned: [] as (readonly NoteSlip[])[], board: false, map };
  const player = { x: 0, z: 0 } as PlayerState;
  const host: LoadWindowHost = {
    broken, kv, slot: 2, seed: 41, player, sealed: SEALED,
    learn: (s) => void out.learned.push(s), reachEnding: (id) => void out.endings.push(id), boardOpen: () => out.board,
    pin: (slips) => void out.pinned.push(slips),
  };
  const win = new LoadWindow(host);
  const step = (dt = 1, tp: TimePoint = DAYTIME): void => win.step({ dt, tp } as StepFrame);
  return { ...out, out, win, step, player };
}

describe('Disconnected', () => {
  test(`${WINDOW_SECONDS} real seconds with the maze broken and the clock held, then the ending, once`, () => {
    const r = rig('dc');
    expect([r.win.active, r.win.broken, r.win.secondsLeft]).toEqual([true, true, WINDOW_SECONDS]);
    for (let i = 0; i < WINDOW_SECONDS - 1; i++) r.step();
    expect([r.out.endings, r.win.broken, r.win.secondsLeft]).toEqual([[], true, 1]);
    r.step();
    // Over, and the ending reached; the maze stays broken for its scene (beta stage 12), until the run restarts.
    expect([r.out.endings, r.win.active, r.win.broken, r.win.secondsLeft]).toEqual([['dc'], false, true, 0]);
    r.step();
    expect(r.out.endings).toEqual(['dc']);
  });

  test("standing in the sealed zone learns Arlo's name (arlo.dc), once; outside it, nothing", () => {
    const r = rig('dc');
    const out = cellCenter(SEALED.outside);
    Object.assign(r.player, out);
    r.step();
    expect(r.out.learned).toEqual([]);
    Object.assign(r.player, cellCenter(SEALED.inside));
    r.step();
    r.step();
    expect(r.out.learned).toEqual(['arlo.dc']);
  });

  test('the shift walls and the sealed door have no box while broken (the gates and vaults stand as ever)', () => {
    const sw = WORLD.shiftWalls[0];
    const on = edgeCenter(sw.edges[0]), door = edgeCenter(SEALED.door);
    const solidAt = (p: { x: number; z: number }, broken: boolean): boolean =>
      liveBoxSource(WORLD, DAYTIME, 1, false, undefined, broken)(p.x, p.z).some((b) => b.moving && p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ);
    expect([solidAt(on, false), solidAt(door, false)]).toEqual([true, true]);
    expect([solidAt(on, true), solidAt(door, true)]).toEqual([false, false]);
    // Drawn mid-slide, some floating, some sunk.
    const lifts = WORLD.shiftWalls.slice(0, 5).map((w) => brokenLift(w.id));
    expect(lifts.some((y) => y > 0) && lifts.some((y) => y < 0)).toBe(true);
  });
});

describe('A Week Late', () => {
  test('the seven slips are pinned at the start; the ending comes as the board is put away after a read', () => {
    const r = rig('late');
    expect(r.out.pinned).toHaveLength(1);
    expect(r.out.pinned[0].map((s) => s.header)).toEqual(['Patch 0.7.1', 'Patch 0.7.2', 'Patch 0.7.3', 'Patch 0.7.4', 'Patch 0.7.5', 'Patch 0.7.6', 'Patch 0.7.7']);
    expect(r.out.pinned[0][6].lines).toEqual([{ text: 'REMOVED  Test bot (unresponsive 7 days).', mine: false }]);
    expect(r.win.broken).toBe(false); // a week late, the maze is whole
    r.step();
    r.out.board = true;
    r.step();
    expect(r.out.endings).toEqual([]);
    r.out.board = false;
    r.step();
    expect([r.out.endings, r.win.active]).toEqual([['late'], false]);
  });

  test('left unread, it comes at two minutes', () => {
    const r = rig('late');
    for (let i = 0; i < WINDOW_SECONDS; i++) r.step();
    expect(r.out.endings).toEqual(['late']);
  });
});

describe('the run as saved', () => {
  test('no window: never active, never broken, no ending', () => {
    const r = rig(null);
    for (let i = 0; i < WINDOW_SECONDS + 5; i++) r.step();
    expect([r.win.active, r.win.broken, r.out.endings, r.out.pinned]).toEqual([false, false, [], []]);
  });

  test("the build mark is set as a build's 10 s start and cleared as they end, or at the run's end", () => {
    const r = rig(null);
    const at = CONFIG.WAVE_TIMES[0];
    r.step(1, { day: 2, phase: 'night', t: at - 1 });
    expect(r.out.map.has(BUILDING_KEY)).toBe(false);
    r.step(1, { day: 2, phase: 'night', t: at + 1 });
    expect(JSON.parse(r.out.map.get(BUILDING_KEY)!)).toEqual({ slot: 2, seed: 41 });
    r.step(1, { day: 2, phase: 'night', t: at + CONFIG.SHIFT_DURATION + 1 });
    expect(r.out.map.has(BUILDING_KEY)).toBe(false);
    r.step(1, { day: 2, phase: 'night', t: at + 2 });
    expect(r.out.map.has(BUILDING_KEY)).toBe(true);
    r.win.dispose(); // a quit mid-build is no close: the run put itself away
    expect(r.out.map.has(BUILDING_KEY)).toBe(false);
  });
});
