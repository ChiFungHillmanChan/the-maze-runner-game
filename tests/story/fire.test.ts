import { beforeEach, describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, DIRS, SIDE_UNIT, anchorOf, canPass, cellCenter, neighbor, type Walls } from '../../src/core/grid';
import { newRun, type RunState } from '../../src/core/rules';
import { wallsAt } from '../../src/core/timeline';
import { coreDoorSide } from '../../src/core/sealed';
import { createWorld, type World } from '../../src/core/world';
import { hasFlag, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import { mapStage, newRunner, becomeRunner, type RunnerSave } from '../../src/people/runner';
import type { Beat, HuskView, StoryCtx, StoryCue, StoryInput, StoryUseKind } from '../../src/story/beat';
import { runBeats } from '../../src/story/beats';
import { makeFireBeats } from '../../src/story/beats/fire';
import { F, mission, type MissionId } from '../../src/story/ids';
import { newStory, type StorySave } from '../../src/story/state';
import { trapCellOk } from '../../src/story/sites';

// The fire beat: Ewan's build, the trap, the Husk's core, the core door and the firebrand.

const { resin, logs, brandSwings, burnRadius, lureEvery, swingReach, repelReach, repelSeconds, swingCooldown, useReach } = CONFIG.FIRE;
/** The day these tests play on: Act 3's, once the whisperers' mission is open. */
const DAY = 20;
const NIGHT: TimePoint = { day: DAY, phase: 'night', t: 60 };
const NOON: TimePoint = { day: DAY, phase: 'day', t: 300 };
const SHUT = { coreDoorOpen: false };

const world = createWorld(7);
const walls: Walls = wallsAt(world, NOON, SHUT);
const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const openSides = (cell: number): number => DIRS.filter((d) => canPass(walls, cell, d)).length;

/** The first cell of the world the story would let a trap stand in. */
const ALL_CELLS = Array.from({ length: CELL_COUNT }, (_, i) => i);
const OK_CELL = ALL_CELLS.find((c) => trapCellOk(world, walls, c))!;

/** A dead end's one open side, and the yaw that faces out through it (forward is (sin yaw, -cos yaw)). */
const OPEN_SIDE = DIRS.find((d) => canPass(walls, OK_CELL, d))!;
const OUT_YAW = Math.atan2(SIDE_UNIT[OPEN_SIDE][0], -SIDE_UNIT[OPEN_SIDE][1]);

const done = (people: PeopleState, ids: readonly MissionId[]): void => {
  for (const id of ids) setFlag(people, mission(id), 1);
};
const THROUGH_WHISPER: readonly MissionId[] = ['trailer', 'arrival', 'place', 'test', 'firstrun', 'rescue', 'whisper'];

interface Rig {
  beat: Beat;
  c: StoryCtx;
  story: StorySave;
  people: PeopleState;
  run: RunState;
  cues: StoryCue[];
  /** One step with `inputs`; the cues it gave. */
  step(inputs?: readonly StoryInput[], dt?: number): StoryCue[];
  use(use: StoryUseKind, dt?: number): StoryCue[];
  at(cell: number): void;
  husks(...h: HuskView[]): void;
}

function rig(tp: TimePoint = NIGHT): Rig {
  const people = livePeople(newPeople());
  done(people, THROUGH_WHISPER);
  const story = newStory();
  const run = newRun();
  const here = cellCenter(OK_CELL);
  const c: StoryCtx = {
    seed: 7, world, tp, dt: 0.1, people, runner: newRunner(), zone: null, story, run, walls,
    player: { x: here.x, z: here.z, yaw: 0, cell: OK_CELL, crouched: false, sprinting: false, hidden: false, inBase: false },
    poses: [], husks: [], seenBy: () => false, talking: null, book: {},
  };
  const beat = makeFireBeats()[0];
  const r: Rig = {
    beat, c, story, people, run, cues: [],
    step(inputs = [], dt = 0.1) {
      const out: StoryCue[] = [];
      (c as { dt: number }).dt = dt;
      beat.step(c, inputs, out);
      r.cues = out;
      return out;
    },
    use: (use, dt) => r.step([{ kind: 'use', use }], dt),
    at(cell) {
      const p = cellCenter(cell);
      Object.assign(c.player, { x: p.x, z: p.z, cell });
    },
    husks(...h) { (c as { husks: readonly HuskView[] }).husks = h; },
  };
  return r;
}

const usesOf = (r: Rig, use: StoryUseKind) => (r.beat.uses?.(r.c) ?? []).filter((u) => u.use === use);
const build = (r: Rig): StoryCue[] => r.step([{ kind: 'signal', signal: 'buildTrap', npc: 'ewan' }]);
const husk = (id: number, near: { x: number; z: number }, away = 0, mode: HuskView['mode'] = 'chase'): HuskView => ({ id, x: near.x + away, z: near.z, mode });

/** A trap set and lit in OK_CELL, at night. */
function lit(r: Rig): void {
  r.story.items.traps = 1;
  r.use('trapSet');
  r.use('trapLight');
}

let r: Rig;
beforeEach(() => { r = rig(); });

describe("Ewan's build", () => {
  test('spends resin 3 and logs 4 and gives a trap and 6 swings; short stores offer no build', () => {
    r.people.stores.resin = resin + 2;
    r.people.stores.logs = logs + 1;
    build(r);
    expect(r.people.stores.resin).toBe(2);
    expect(r.people.stores.logs).toBe(1);
    expect(r.story.items).toEqual({ traps: 1, swings: brandSwings });
    expect(brandSwings).toBe(6);
    expect(hasFlag(r.people, F.built)).toBe(true);

    // Short of either, nothing is spent or given.
    for (const short of [{ resin: resin - 1, logs }, { resin, logs: logs - 1 }]) {
      const s = rig();
      Object.assign(s.people.stores, short);
      build(s);
      expect(s.people.stores).toMatchObject(short);
      expect(s.story.items).toEqual({ traps: 0, swings: 0 });
      expect(hasFlag(s.people, F.built)).toBe(false);
    }
  });

  test('the first build completes ready, and a later build costs the same again', () => {
    expect(hasFlag(r.people, mission('ready'))).toBe(false);
    Object.assign(r.people.stores, { resin: resin * 2, logs: logs * 2 });
    build(r);
    expect(hasFlag(r.people, mission('ready'))).toBe(true);
    build(r);
    expect(r.people.stores).toMatchObject({ resin: 0, logs: 0 });
    expect(r.story.items).toEqual({ traps: 2, swings: brandSwings * 2 });
  });

  test('a build before the whisper beat is done still gives the items, and ready opens once it is', () => {
    const s = rig();
    for (const id of THROUGH_WHISPER) delete s.people.story.flags[mission(id)];
    Object.assign(s.people.stores, { resin, logs });
    build(s);
    expect(s.story.items.traps).toBe(1);
    expect(hasFlag(s.people, mission('ready'))).toBe(false);
    done(s.people, THROUGH_WHISPER);
    s.step();
    expect(hasFlag(s.people, mission('ready'))).toBe(true);
  });
});

describe('setting the trap', () => {
  test("can't be set in a vault, the sealed zone, the exit or a hide cell", () => {
    const barred = [
      ...world.vaults.map((v) => v.cell),
      world.base.sealed.inside, world.base.sealed.outside === world.exit.cell ? -1 : world.exit.cell,
      ...world.hideSpots.map((h) => h.cell),
    ].filter((c) => c >= 0);
    expect(barred.length).toBeGreaterThan(3);
    // At least one of them is a dead end that only its place bars: the barring is what these cells test.
    expect(barred.some((c) => openSides(c) === 1)).toBe(true);
    r.story.items.traps = 1;
    for (const cell of barred) {
      r.at(cell);
      expect(usesOf(r, 'trapSet'), `cell ${cell}`).toEqual([]);
      r.use('trapSet');
      expect(r.story.trap, `cell ${cell}`).toBeNull();
      expect(r.story.items.traps).toBe(1);
    }
    r.at(OK_CELL);
    expect(usesOf(r, 'trapSet')).toHaveLength(1);
    r.use('trapSet');
    expect(r.story.trap).toEqual({ cell: OK_CELL, lit: false });
    expect(r.story.items.traps).toBe(0);
  });

  test('needs a trap in hand, and only one stands at a time', () => {
    expect(usesOf(r, 'trapSet')).toEqual([]);
    r.use('trapSet');
    expect(r.story.trap).toBeNull();
    r.story.items.traps = 2;
    r.use('trapSet');
    expect(r.story.items.traps).toBe(1);
    expect(usesOf(r, 'trapSet')).toEqual([]);
    r.use('trapSet');
    expect(r.story.items.traps).toBe(1);
  });

  test('a dead end is needed: a cell with two ways out takes no trap', () => {
    const open = ALL_CELLS.find((c) => openSides(c) >= 2 && c !== world.exit.cell)!;
    r.story.items.traps = 1;
    r.at(open);
    expect(usesOf(r, 'trapSet')).toEqual([]);
    r.use('trapSet');
    expect(r.story.trap).toBeNull();
  });
});

describe('lighting and burning', () => {
  test('a trap lights only at night and beside it', () => {
    r.story.items.traps = 1;
    r.use('trapSet');
    const day = rig(NOON);
    day.story.trap = { cell: OK_CELL, lit: false };
    expect(usesOf(day, 'trapLight')).toEqual([]);
    day.use('trapLight');
    expect(day.story.trap!.lit).toBe(false);

    expect(usesOf(r, 'trapLight')).toHaveLength(1);
    const far = cellCenter(OK_CELL);
    r.at(OK_CELL);
    Object.assign(r.c.player, { x: far.x + useReach + 1 });
    expect(usesOf(r, 'trapLight')).toEqual([]);
    r.use('trapLight');
    expect(r.story.trap!.lit).toBe(false);

    r.at(OK_CELL);
    r.use('trapLight');
    expect(r.story.trap).toEqual({ cell: OK_CELL, lit: true });
    expect(usesOf(r, 'trapLight')).toEqual([]);
  });

  test('an unlit trap burns nothing; a lit trap at night burns a Husk at 1.5 m and drops the core', () => {
    r.story.items.traps = 1;
    r.use('trapSet');
    const at = cellCenter(OK_CELL);
    r.husks(husk(4, at, burnRadius * 0.5));
    expect(r.step().filter((c) => c.kind === 'scene')).toEqual([]);
    expect(r.story.trap).toEqual({ cell: OK_CELL, lit: false });

    r.husks();
    r.use('trapLight');
    // A Husk just outside the radius burns nothing.
    r.husks(husk(4, at, burnRadius + 0.1));
    expect(r.step().filter((c) => c.kind === 'scene')).toEqual([]);

    r.husks(husk(4, at, burnRadius - 0.001));
    const cues = r.step();
    expect(burnRadius).toBe(1.5);
    // The scene names the Husk it burns, so the game hides that one while it plays (P4-X36).
    expect(cues.filter((c) => c.kind === 'scene')).toEqual([
      { kind: 'scene', id: 'huskBurns', site: { trap: { x: at.x, z: at.z, yaw: OUT_YAW }, site: { x: at.x, z: at.z, yaw: OUT_YAW } }, husk: 4 },
    ]);
    // The scene is on: it is asked for once, and nothing is burnt yet.
    expect(r.step().filter((c) => c.kind === 'scene')).toEqual([]);
    expect(r.story.core).toBeNull();

    const after = r.step([{ kind: 'sceneDone', id: 'huskBurns', skipped: false }]);
    expect(after).toContainEqual({ kind: 'removeHusk', id: 4 });
    expect(r.story.core).toEqual({ cell: OK_CELL });
    expect(r.story.trap).toBeNull();
  });

  test('a skipped scene burns the Husk all the same, and the nearest one burns', () => {
    lit(r);
    const at = cellCenter(OK_CELL);
    r.husks(husk(1, at, 1.4), husk(2, at, 0.5));
    expect(r.step().filter((c) => c.kind === 'scene')).toMatchObject([{ id: 'huskBurns', husk: 2 }]); // the one it names is the one it burns
    const after = r.step([{ kind: 'sceneDone', id: 'huskBurns', skipped: true }]);
    expect(after.filter((c) => c.kind === 'removeHusk')).toEqual([{ kind: 'removeHusk', id: 2 }]);
    expect(r.story.core).toEqual({ cell: OK_CELL });
  });

  test('the burn scene names where a core falls (`site`) only on a burn that drops one', () => {
    const burn = (rr: Rig) => {
      lit(rr);
      const here = cellCenter(OK_CELL);
      rr.husks(husk(1, here, 0.5));
      return rr.step().find((c) => c.kind === 'scene') as Extract<StoryCue, { kind: 'scene' }>;
    };
    expect(burn(rig()).site).toHaveProperty('site');
    // A core already about, a core in hand, or the door already open: a later burn drops nothing, so it names no site.
    const about = rig();
    about.story.core = { cell: OK_CELL };
    expect(burn(about).site).toEqual({ trap: expect.anything() });
    const carried = rig();
    carried.story.core = 'carried';
    expect(burn(carried).site).not.toHaveProperty('site');
    const open = rig();
    open.run.coreDoorOpen = true;
    expect(burn(open).site).not.toHaveProperty('site');
  });

  test('a lit trap lures every 10 s at night and burns out at dawn', () => {
    expect(lureEvery).toBe(10);
    r.story.items.traps = 1;
    r.use('trapSet');
    const at = cellCenter(OK_CELL);
    const lures = (cues: StoryCue[]) => cues.filter((c) => c.kind === 'lure');
    // The first lure comes as it is lit, then one every 10 s.
    expect(lures(r.use('trapLight'))).toEqual([{ kind: 'lure', x: at.x, z: at.z, radius: CONFIG.FIRE.hear, nearest: true }]);
    expect(lures(r.step([], 5))).toEqual([]);
    expect(lures(r.step([], 4.8))).toEqual([]);
    expect(lures(r.step([], 0.3))).toHaveLength(1);
    expect(lures(r.step([], 9.9))).toEqual([]);
    expect(lures(r.step([], 0.2))).toHaveLength(1);

    r.step([{ kind: 'dawn', cycle: DAY }]);
    expect(r.story.trap).toEqual({ cell: OK_CELL, lit: false });
    expect(lures(r.step([], 20))).toEqual([]);

    // An unlit trap never lures, and neither does a lit one by day.
    expect(lures(rig().step())).toEqual([]);
    const day = rig(NOON);
    day.story.trap = { cell: OK_CELL, lit: true };
    expect(lures(day.step())).toEqual([]);
  });

  test('the game is told to watch the trap once when it is lit, and to stop once when it ends', () => {
    const watches = (cues: StoryCue[]) => cues.filter((c) => c.kind === 'watch');
    r.story.items.traps = 1;
    expect(watches(r.use('trapSet'))).toEqual([]);
    const at = cellCenter(OK_CELL);
    expect(watches(r.use('trapLight'))).toEqual([{ kind: 'watch', at: { x: at.x, z: at.z } }]);
    for (let i = 0; i < 5; i++) expect(watches(r.step([], 4))).toEqual([]);
    // Burns out at dawn: stop watching, once.
    expect(watches(r.step([{ kind: 'dawn', cycle: DAY }]))).toEqual([{ kind: 'watch', at: null }]);
    expect(watches(r.step([], 1))).toEqual([]);

    // Lit again, then the Husk burns and the trap goes: stop watching once, when it is gone and not when the scene starts.
    expect(watches(r.use('trapLight'))).toHaveLength(1);
    r.husks(husk(5, at));
    expect(watches(r.step())).toEqual([]);
    expect(watches(r.step([{ kind: 'sceneDone', id: 'huskBurns', skipped: false }]))).toEqual([{ kind: 'watch', at: null }]);
    expect(watches(r.step())).toEqual([]);
  });

  test('a trap cleared out of a lit state by a reload stops the watch too', () => {
    lit(r);
    r.story.trap = null;
    expect(r.step().filter((c) => c.kind === 'watch')).toEqual([{ kind: 'watch', at: null }]);
  });

  test('the trap is filmed from its cell centre, facing out of the dead end', () => {
    r.story.items.traps = 1;
    r.use('trapSet');
    const at = cellCenter(OK_CELL);
    r.use('trapLight');
    r.husks(husk(4, at, 0.5));
    const scene = r.step().find((c) => c.kind === 'scene');
    expect(scene).toMatchObject({ site: { trap: { x: at.x, z: at.z, yaw: OUT_YAW } } });
    // Facing out means along the way the dead end is open, never into one of its walls.
    expect(canPass(walls, OK_CELL, OPEN_SIDE)).toBe(true);
    expect(DIRS.filter((d) => canPass(walls, OK_CELL, d))).toEqual([OPEN_SIDE]);
  });

  test('a second Husk burnt in a trap leaves no second core', () => {
    lit(r);
    r.story.core = 'carried';
    const at = cellCenter(OK_CELL);
    r.husks(husk(3, at));
    r.step();
    r.step([{ kind: 'sceneDone', id: 'huskBurns', skipped: false }]);
    expect(r.story.core).toBe('carried');
    expect(r.story.trap).toBeNull();
  });
});

describe('a scene that never ends', () => {
  const SOCKET = anchorOf(world.base.sealed.outside, coreDoorSide(world.base.sealed));

  test('a burn scene lost to a reload frees the beat once the trap is no longer lit', () => {
    lit(r);
    r.story.items.swings = 3;
    r.husks(husk(2, cellCenter(OK_CELL)));
    expect(r.step().some((c) => c.kind === 'scene')).toBe(true);
    // A reload or Continue: the story comes back from a save with the trap set, unlit, and the queue is gone.
    r.story.trap = { cell: OK_CELL, lit: false };
    r.husks();
    r.step();
    r.use('trapLight');
    expect(r.story.trap.lit).toBe(true);
    // The uses are back, and a new burn asks for its scene again.
    r.husks(husk(3, cellCenter(OK_CELL)));
    expect(r.step().filter((c) => c.kind === 'scene')).toHaveLength(1);
  });

  test('a core-door scene lost to a reload frees the socket once the core is carried again', () => {
    r.story.core = 'carried';
    done(r.people, ['ready']);
    Object.assign(r.c.player, { x: SOCKET.x, z: SOCKET.z });
    expect(r.use('socket').filter((c) => c.kind === 'scene')).toHaveLength(1);
    expect(usesOf(r, 'socket')).toEqual([]);
    // The save has the core on the ground again; it is taken, and the socket answers a second time.
    r.story.core = { cell: OK_CELL };
    r.step();
    r.story.core = 'carried';
    expect(usesOf(r, 'socket')).toHaveLength(1);
    expect(r.use('socket').filter((c) => c.kind === 'scene')).toHaveLength(1);
  });
});

describe('the core and the socket', () => {
  const SOCKET = anchorOf(world.base.sealed.outside, coreDoorSide(world.base.sealed));

  test('a loose core is taken by hand, from beside it', () => {
    r.story.core = { cell: OK_CELL };
    expect(usesOf(r, 'coreTake')).toHaveLength(1);
    r.use('coreTake');
    expect(r.story.core).toBe('carried');
    expect(usesOf(r, 'coreTake')).toEqual([]);

    const far = rig();
    far.story.core = { cell: OK_CELL };
    Object.assign(far.c.player, { x: cellCenter(OK_CELL).x + useReach + 1 });
    expect(usesOf(far, 'coreTake')).toEqual([]);
    far.use('coreTake');
    expect(far.story.core).toEqual({ cell: OK_CELL });
  });

  test('the socket opens the door only with the core in hand, and then mapStage is 3', () => {
    const at = (rr: Rig): void => {
      Object.assign(rr.c.player, { x: SOCKET.x, z: SOCKET.z, cell: world.base.sealed.outside });
    };
    at(r);
    // Empty-handed, or with the core still on the ground: nothing to use, nothing happens.
    for (const core of [null, { cell: OK_CELL }] as const) {
      r.story.core = core;
      expect(usesOf(r, 'socket')).toEqual([]);
      expect(r.use('socket')).toEqual([]);
    }

    r.story.core = 'carried';
    done(r.people, ['ready']);
    expect(usesOf(r, 'socket')).toEqual([expect.objectContaining({ use: 'socket', x: SOCKET.x, z: SOCKET.z, reach: useReach })]);
    const cues = r.use('socket');
    expect(cues.find((c) => c.kind === 'scene')).toMatchObject({ kind: 'scene', id: 'coreDoor', site: { socket: { x: SOCKET.x, z: SOCKET.z } } });
    // Not yet: the door opens when the scene is done.
    expect(cues.find((c) => c.kind === 'coreDoor')).toBeUndefined();
    expect(hasFlag(r.people, mission('kill'))).toBe(false);

    const runner: RunnerSave = newRunner();
    becomeRunner(runner, DAY - 1, 90);
    expect(mapStage(runner, r.run.coreDoorOpen)).toBe(1);
    const open = r.step([{ kind: 'sceneDone', id: 'coreDoor', skipped: false }]);
    expect(open.filter((c) => c.kind === 'coreDoor')).toHaveLength(1);
    expect(hasFlag(r.people, mission('kill'))).toBe(true);
    expect(r.story.core).toBeNull();
    // Game's reply to the cue: the run's door opens, and Phase 3's map reaches its third stage.
    r.run.coreDoorOpen = true;
    expect(mapStage(runner, r.run.coreDoorOpen)).toBe(3);
    expect(usesOf(r, 'socket')).toEqual([]);
  });

  test('the socket asks for the scene once, and only from beside it', () => {
    r.story.core = 'carried';
    expect(usesOf(r, 'socket')).toEqual([]);
    Object.assign(r.c.player, { x: SOCKET.x, z: SOCKET.z });
    expect(r.use('socket').filter((c) => c.kind === 'scene')).toHaveLength(1);
    expect(r.use('socket').filter((c) => c.kind === 'scene')).toEqual([]);
  });

  test('a door already open takes no core', () => {
    r.run.coreDoorOpen = true;
    r.story.core = 'carried';
    Object.assign(r.c.player, { x: SOCKET.x, z: SOCKET.z });
    expect(usesOf(r, 'socket')).toEqual([]);
    expect(r.use('socket')).toEqual([]);
  });

  test('props: the trap, the core and the socket show what state they are in', () => {
    const props = (): Record<string, string> =>
      Object.fromEntries((r.beat.props?.(r.c) ?? []).map((p) => [p.id, p.state]));
    expect(props()).toEqual({ socket: 'empty' });
    r.story.items.traps = 1;
    r.use('trapSet');
    expect(props()).toMatchObject({ trap: 'set' });
    r.use('trapLight');
    expect(props()).toMatchObject({ trap: 'lit' });
    r.story.trap = null;
    r.story.core = { cell: OK_CELL };
    expect(props()).toMatchObject({ core: 'loose' });
    expect((r.beat.props!(r.c).find((p) => p.id === 'core'))).toMatchObject(cellCenter(OK_CELL));
    r.story.core = 'carried';
    expect(props()).toMatchObject({ core: 'carried' });
    r.story.core = null;
    r.run.coreDoorOpen = true;
    const socketed = r.beat.props!(r.c);
    expect(socketed.map((p) => [p.id, p.state])).toEqual(expect.arrayContaining([['core', 'socketed'], ['socket', 'filled']]));
    const [ux, uz] = SIDE_UNIT[coreDoorSide(world.base.sealed)];
    const core = socketed.find((p) => p.id === 'core')!;
    expect(core.yaw).toBeCloseTo(Math.atan2(-ux, -uz));
  });

  test('the socket stays out of the world before the whisper beat', () => {
    const s = rig();
    for (const id of THROUGH_WHISPER) delete s.people.story.flags[mission(id)];
    expect(s.beat.props!(s.c)).toEqual([]);
  });
});

describe('the firebrand', () => {
  const FRONT = (c: StoryCtx, ahead: number, side = 0): { x: number; z: number } => ({
    // The player's forward is (sin yaw, -cos yaw), as everything else in the game has it.
    x: c.player.x + Math.sin(c.player.yaw) * ahead + Math.cos(c.player.yaw) * side,
    z: c.player.z - Math.cos(c.player.yaw) * ahead + Math.sin(c.player.yaw) * side,
  });

  /** A player armed and standing in an open cell, facing along an open side. */
  function armed(): Rig {
    const s = rig();
    const cell = ALL_CELLS.find((c) => DIRS.some((d) => canPass(walls, c, d)))!;
    const d = DIRS.find((side) => canPass(walls, cell, side))!;
    const [ux, uz] = SIDE_UNIT[d];
    s.at(cell);
    s.c.player.yaw = Math.atan2(ux, -uz);
    s.story.items.swings = brandSwings;
    return s;
  }

  test('a swing repels Husks ahead within 3.5 m and waits 2 s', () => {
    const s = armed();
    const ahead = FRONT(s.c, swingReach - 0.5);
    s.husks({ id: 1, x: ahead.x, z: ahead.z, mode: 'chase' });
    expect(usesOf(s, 'swing')).toEqual([expect.objectContaining({ use: 'swing', priority: 3, reach: swingReach, x: ahead.x, z: ahead.z })]);

    const first = s.use('swing');
    expect(first).toContainEqual({ kind: 'repel', x: s.c.player.x, z: s.c.player.z, yaw: s.c.player.yaw, reach: repelReach, seconds: repelSeconds });
    expect(repelReach).toBe(3.5);
    expect(repelSeconds).toBe(4);
    expect(first.find((c) => c.kind === 'sound')).toMatchObject({ id: 'swing' });
    expect(s.story.items.swings).toBe(brandSwings - 1);

    // Waits 2 s: no use is offered and a swing does nothing until the wait is out.
    expect(swingCooldown).toBe(2);
    expect(usesOf(s, 'swing')).toEqual([]);
    expect(s.use('swing', 1.9)).toEqual([]);
    expect(s.story.items.swings).toBe(brandSwings - 1);
    s.step([], 0.2);
    expect(usesOf(s, 'swing')).toHaveLength(1);
    expect(s.use('swing', 0.1).filter((c) => c.kind === 'repel')).toHaveLength(1);
    expect(s.story.items.swings).toBe(brandSwings - 2);
  });

  test('no swing without a Husk within 3 m and in front, or without swings left', () => {
    const s = armed();
    const near = (ahead: number, side = 0) => FRONT(s.c, ahead, side);
    const check = (h: { x: number; z: number } | null, expectOffer: boolean): void => {
      s.husks(...(h ? [{ id: 1, x: h.x, z: h.z, mode: 'chase' as const }] : []));
      expect(usesOf(s, 'swing').length > 0).toBe(expectOffer);
      const before = s.story.items.swings;
      const cues = s.use('swing', swingCooldown);
      expect(cues.some((c) => c.kind === 'repel')).toBe(expectOffer);
      expect(s.story.items.swings).toBe(before - (expectOffer ? 1 : 0));
    };
    check(null, false);
    check(near(swingReach + 0.3), false);
    check(near(-1.5), false); // behind
    check(near(swingReach - 0.1), true);
    s.story.items.swings = 0;
    check(near(1), false);
  });

  test('a swing is offered only inside the repel\'s 60 degree arc, and not at a Husk already fleeing', () => {
    const s = armed();
    const at = (deg: number, m = 2) => FRONT(s.c, m * Math.cos((deg * Math.PI) / 180), m * Math.sin((deg * Math.PI) / 180));
    const offered = (h: { x: number; z: number }, mode: HuskView['mode'] = 'chase'): boolean => {
      s.husks({ id: 1, x: h.x, z: h.z, mode });
      return usesOf(s, 'swing').length > 0;
    };
    expect(offered(at(45))).toBe(true);
    expect(offered(at(-45))).toBe(true);
    expect(offered(at(75))).toBe(false);
    expect(offered(at(-75))).toBe(false);
    expect(offered(at(0))).toBe(true);
    // On top of the player: the repel takes it whichever way they look.
    expect(offered({ x: s.c.player.x, z: s.c.player.z })).toBe(true);
    // A Husk fleeing already gains nothing from another swing.
    expect(offered(at(0), 'flee' as HuskView['mode'])).toBe(false);
    s.husks({ id: 1, ...at(0), mode: 'flee' as HuskView['mode'] }, { id: 2, ...at(40), mode: 'chase' });
    expect(usesOf(s, 'swing')).toEqual([expect.objectContaining(at(40))]);
    const cues = s.use('swing');
    expect(cues.some((c) => c.kind === 'repel')).toBe(true);
  });

  test('a Husk behind a wall is not in view', () => {
    const s = armed();
    // A dead end's closed side, with a cell on the far side: the Husk stands in that cell, through the wall.
    const side = DIRS.find((d) => !canPass(walls, OK_CELL, d) && neighbor(OK_CELL, d) >= 0)!;
    const [ux, uz] = SIDE_UNIT[side];
    const p = cellCenter(OK_CELL);
    s.at(OK_CELL);
    s.c.player.yaw = Math.atan2(ux, -uz);
    s.husks({ id: 1, x: p.x + ux * 2.9, z: p.z + uz * 2.9, mode: 'chase' });
    expect(usesOf(s, 'swing')).toEqual([]);
  });
});

describe('the exit and the HUD', () => {
  test('m.exit completes on entering the exit cell after the kill, not before', () => {
    r.at(world.exit.cell);
    r.step();
    expect(hasFlag(r.people, mission('exit'))).toBe(false);
    done(r.people, ['ready', 'kill']);
    r.at(OK_CELL);
    r.step();
    expect(hasFlag(r.people, mission('exit'))).toBe(false);
    r.at(world.exit.cell);
    r.step();
    expect(hasFlag(r.people, mission('exit'))).toBe(true);
  });

  test('items read "Trap · Firebrand N" for what is in hand', () => {
    const hud = (): string | null => r.beat.hud?.(r.c).items ?? null;
    expect(hud()).toBeNull();
    r.story.items = { traps: 1, swings: brandSwings };
    expect(hud()).toBe('Trap · Firebrand 6');
    r.story.items = { traps: 2, swings: 4 };
    expect(hud()).toBe('Trap ×2 · Firebrand 4');
    r.story.items = { traps: 0, swings: 5 };
    expect(hud()).toBe('Firebrand 5');
    r.story.items = { traps: 1, swings: 0 };
    expect(hud()).toBe('Trap');
    r.story.items = { traps: 0, swings: 0 };
    r.story.core = 'carried';
    expect(hud()).toBe('Core');
  });
});

describe('the fire beat in the beats framework', () => {
  test('runBeats gives its uses, props and hud, and one beat has one id', () => {
    const beats = makeFireBeats();
    expect(beats.map((b) => b.id)).toEqual(['fire']);
    const s = rig();
    s.story.items = { traps: 1, swings: 6 };
    const out = runBeats(beats, s.c, []);
    expect(out.uses.map((u) => u.use)).toEqual(['trapSet']);
    expect(out.hud.items).toBe('Trap · Firebrand 6');
    expect(dist({ x: out.uses[0].x, z: out.uses[0].z }, s.c.player)).toBeLessThanOrEqual(out.uses[0].reach);
  });
});
