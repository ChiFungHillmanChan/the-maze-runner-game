import { isRingEdge, pieceSites } from '../../src/story/setPieces';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { EDGE_COUNT, cellCenter, cellIdx, edgeBetween } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { sideKey } from '../../src/core/wallEdits';
import { createWorld } from '../../src/core/world';
import { WorldSystem, type OutWay, type WorldLog } from '../../src/game/worldSystem';
import type { StepFrame } from '../../src/game/system';
import { newDev, type DevSave, type PatchNote } from '../../src/story/devlog';
import { defaultPinkZone } from '../../src/story/patches';
import { isShortcut } from '../../src/story/shortcuts';
import { newStory } from '../../src/story/state';
import { pinkStretch } from '../../src/story/worldEdits';

const world = createWorld(7);
const three = CONFIG.WAVE_TIMES[2];

function rig() {
  const run = newRun(), story = newStory();
  let dev: DevSave = newDev(10);
  const log: WorldLog = { onBuild: null, pinkZone: null };
  const builds: string[][] = [];
  log.onBuild = (_n, changed) => void builds.push([...changed]); // an earlier system's hook, chained
  const player = { ...cellCenter(cellIdx(40, 40)) };
  const calls = { walls: 0, raids: 0, grey: [] as OutWay[], at: [] as [number, string][] };
  let husksOut = 3;
  const sys = new WorldSystem({
    world, seed: 7, run, story, dev: () => dev, log, player,
    setWalls: () => void calls.walls++,
    raid: () => (calls.raids++, husksOut),
    enterGrey: (how, cell, dir) => void (calls.grey.push(how), calls.at.push([cell, dir])),
  });
  const step = (tp: TimePoint) => sys.step({ dt: 0.1, tp, jumped: false, input: {} as StepFrame['input'], player: player as StepFrame['player'], target: null });
  return {
    sys, run, story, log, player, calls, builds, step,
    setDev(d: DevSave) { dev = d; },
    setOut(n: number) { husksOut = n; },
  };
}

const night = (t: number, day = 2): TimePoint => ({ day, phase: 'night', t });
const noon: TimePoint = { day: 2, phase: 'day', t: 300 };

describe('the world system (game/worldSystem)', () => {
  test('puts the edits on the run, and hands the Husks new walls only when they change', () => {
    const r = rig();
    r.story.world.doors = ['e40'];
    r.step(noon);
    expect(r.run.edits).toEqual({ open: [40], closed: [], sides: [] });
    expect(r.calls.walls).toBe(1);
    r.step(noon);
    expect(r.calls.walls).toBe(1);
    r.step(night(three + 1));
    expect(r.run.edits!.sides.length).toBe(3); // the pink stretch, every night 03:00-05:00
    expect(r.calls.walls).toBe(2);
  });

  test('a 03:00 hole in the base north wall sends the raid, once a night, and marks it for Rook', () => {
    const r = rig();
    const x = CONFIG.YARD_MIN + 4, y = CONFIG.YARD_MIN;
    const e = edgeBetween(cellIdx(x, y), cellIdx(x, y - 1));
    expect(world.fixed[e]).toBe(1);
    r.setDev({ ...newDev(10), tonight: { day: 2, ids: [`wall:e${e}`] } });
    r.step(night(three - 1));
    expect(r.calls.raids).toBe(0);
    r.setOut(0);
    r.step(night(three + 1));
    expect(r.story.world.raid).toBeNull(); // nobody out yet: tried again next step
    r.setOut(2);
    r.step(night(three + 2));
    expect(r.story.world.raid).toEqual({ day: 2, said: false });
    const raids = r.calls.raids;
    r.step(night(three + 3));
    expect(r.calls.raids).toBe(raids);
  });

  test('a build clears the doors and seals P3s shortcuts, chained after the hook before it', () => {
    const r = rig();
    let e = -1;
    for (let k = 0; k < EDGE_COUNT && e < 0; k += 7) if (isShortcut(world, [], k)) e = k;
    r.story.world.doors = ['e40', 'b8W'];
    const note: PatchNote = { day: 2, build: 1, lines: [] };
    r.log.onBuild!(note, [`shortcut:e${e}`, 'shortcut:e-1', 'door:e40']);
    expect(r.builds).toEqual([[`shortcut:e${e}`, 'shortcut:e-1', 'door:e40']]);
    expect(r.story.world.doors).toEqual([]);
    expect(r.story.world.sealed).toEqual([e]);
    r.log.onBuild!(note, [`shortcut:e${e}`]);
    expect(r.story.world.sealed).toEqual([e]);
    r.sys.dispose();
    expect(r.run.edits).toBeUndefined();
    r.log.onBuild!(note, []);
    expect(r.builds).toHaveLength(3);
  });

  test("S20: P24's corridor fix seals the ring's edge as P3's seals go in, never one that would cut a cell off", () => {
    const r = rig();
    const seal = pieceSites(world).find((s) => s.id === 'corridor')!.seal!;
    const note: PatchNote = { day: 2, build: 1, lines: [] };
    r.log.onBuild!(note, ['piece:corridor']);
    expect(r.story.world.sealed).toEqual([seal]);
    const r2 = rig();
    const ring = pieceSites(world).find((s) => s.id === 'corridor')!.edges.filter((e) => e !== seal);
    r2.story.world.sealed = [ring[0]!]; // a seal already on the ring: the ring's own seal goes in only if it is still a shortcut
    r2.log.onBuild!(note, ['piece:corridor']);
    expect(r2.story.world.sealed).toEqual(isShortcut(world, [ring[0]!], seal) ? [ring[0], seal] : [ring[0]]);
  });

  test('S20: a corridor ring edge is no shortcut to log (P3 never seals the ring P24 owns)', () => {
    const ring = pieceSites(world).find((s) => s.id === 'corridor')!.edges;
    for (const e of ring) expect(isRingEdge(world, e)).toBe(true);
  });

  test('stepping out past the outer wall calls the grey zone once, naming the way', () => {
    const r = rig();
    const pink = pinkStretch(world, defaultPinkZone(7))[1];
    const c = cellCenter(pink.cell), out = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[pink.side];
    Object.assign(r.player, c);
    r.step(night(three + 1));
    Object.assign(r.player, { x: c.x + out[0] * CONFIG.CELL, z: c.z + out[1] * CONFIG.CELL });
    r.step(night(three + 1));
    r.step(night(three + 1));
    expect(r.calls.grey).toEqual(['pink']);
    expect(r.calls.at).toEqual([[pink.cell, pink.side]]); // the cell and side it went through, for the grey's way home
    // Moved off the grid far from the last cell (the burrow below, the grey zone itself): no walk out, no call.
    Object.assign(r.player, c);
    r.step(night(three + 1));
    Object.assign(r.player, { x: -1000, z: 0 });
    r.step(night(three + 1));
    expect(r.calls.grey).toEqual(['pink']);
    expect(r.sys.wayOut(cellIdx(0, 5), 'W')).toBe('hole');
    r.story.world.doors = [`b${cellIdx(0, 5)}W`];
    expect(r.sys.wayOut(cellIdx(0, 5), 'W')).toBe('door');
    expect(sideKey(cellIdx(0, 5), 'W')).toBeGreaterThan(0);
  });
});

describe('what the world shows', () => {
  test('the look state: doors, seals, the pink stretch and its ghosts at 03:00, the notes and the TODO sign', () => {
    const r = rig();
    r.story.world.doors = ['e40'];
    r.story.world.sealed = [500];
    r.step(noon);
    const s = r.sys.lookState(noon);
    expect(s.doors).toEqual({ edges: [40], sides: [] });
    expect(s.seals).toEqual([500]);
    expect(s.pink.sides).toHaveLength(3);
    expect(s.pink.on).toBe(false);
    expect(s.plates.map((p) => p.text)).toEqual(['// Juno waited too long. cut.', '// Arlo came in too late. cut.', '// TODO']);
    const at3 = r.sys.lookState(night(three + 1));
    expect(at3.holes.sides).toEqual(s.pink.sides);
  });
});
