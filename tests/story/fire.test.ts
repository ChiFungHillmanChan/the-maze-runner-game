import { beforeEach, describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, DIRS, SIDE_UNIT, canPass, cellCenter, neighbor, type Walls } from '../../src/core/grid';
import { newRun, type RunState } from '../../src/core/rules';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { hasFlag, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import { newRunner } from '../../src/people/runner';
import type { Beat, HuskView, StoryCtx, StoryCue, StoryInput, StoryUseKind } from '../../src/story/beat';
import { runBeats } from '../../src/story/beats';
import { canMakeBrand, makeFireBeats } from '../../src/story/beats/fire';
import { F, mission, type MissionId } from '../../src/story/ids';
import { newStory, type StorySave } from '../../src/story/state';
import { trapCellOk } from '../../src/story/sites';

// The fire beat, re-cut by stage 6: Ewan's brand, its swings, and the exit's completion.

const { resin, logs, brandSwings, swingReach, repelReach, repelSeconds, swingCooldown } = CONFIG.FIRE;
/** The day these tests play on: Act 3's, once the whisperers' mission is open. */
const DAY = 20;
const NIGHT: TimePoint = { day: DAY, phase: 'night', t: 60 };
const NOON: TimePoint = { day: DAY, phase: 'day', t: 300 };
const SHUT = { coreDoorOpen: false };

const world = createWorld(7);
const walls: Walls = wallsAt(world, NOON, SHUT);

/** A dead end: the first cell of the world the story would once have let a trap stand in. */
const ALL_CELLS = Array.from({ length: CELL_COUNT }, (_, i) => i);
const OK_CELL = ALL_CELLS.find((c) => trapCellOk(world, walls, c))!;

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
const build = (r: Rig): StoryCue[] => r.step([{ kind: 'signal', signal: 'makeBrand', npc: 'ewan' }]);

let r: Rig;
beforeEach(() => { r = rig(); });

describe("Ewan's brand (stage 6)", () => {
  test('spends resin 3 and logs 4 and gives 6 swings, completes ready and says so; short stores make nothing', () => {
    r.people.stores.resin = resin;
    r.people.stores.logs = logs;
    const cues = build(r);
    expect(r.people.stores).toMatchObject({ resin: 0, logs: 0 });
    expect(r.story.items).toEqual({ traps: 0, swings: brandSwings });
    expect(brandSwings).toBe(6);
    expect(hasFlag(r.people, F.built)).toBe(true);
    expect(hasFlag(r.people, mission('ready'))).toBe(true);
    expect(cues).toEqual([{ kind: 'toast', text: 'You have a firebrand with 6 swings.' }]);

    // Short of either, nothing is spent or given.
    for (const short of [{ resin: resin - 1, logs }, { resin, logs: logs - 1 }]) {
      const s = rig();
      Object.assign(s.people.stores, short);
      expect(build(s)).toEqual([]);
      expect(s.people.stores).toMatchObject(short);
      expect(s.story.items).toEqual({ traps: 0, swings: 0 });
      expect(hasFlag(s.people, F.built)).toBe(false);
      expect(hasFlag(s.people, mission('ready'))).toBe(false);
    }
  });

  test('canMakeBrand is the stores test, and a later brand costs the same again', () => {
    expect(canMakeBrand({ resin, logs })).toBe(true);
    expect(canMakeBrand({ resin: resin - 1, logs })).toBe(false);
    expect(canMakeBrand({ resin, logs: logs - 1 })).toBe(false);
    Object.assign(r.people.stores, { resin: resin * 2, logs: logs * 2 });
    build(r);
    build(r);
    expect(r.people.stores).toMatchObject({ resin: 0, logs: 0 });
    expect(r.story.items.swings).toBe(brandSwings * 2);
  });

  test('a brand made before the whisper beat is done still gives the swings, and ready completes once it opens', () => {
    const s = rig();
    for (const id of THROUGH_WHISPER) delete s.people.story.flags[mission(id)];
    Object.assign(s.people.stores, { resin, logs });
    build(s);
    expect(s.story.items.swings).toBe(brandSwings);
    expect(hasFlag(s.people, mission('ready'))).toBe(false);
    done(s.people, THROUGH_WHISPER);
    s.step();
    expect(hasFlag(s.people, mission('ready'))).toBe(true);
  });

  test('the trap, the core and the socket are gone from play: no use, no prop', () => {
    Object.assign(r.people.stores, { resin, logs });
    build(r);
    for (const use of ['trapSet', 'trapLight', 'coreTake', 'socket'] as const) {
      expect(r.use(use)).toEqual([]);
      expect(usesOf(r, use)).toEqual([]);
    }
    expect(r.story.trap).toBeNull();
    expect(r.beat.props?.(r.c) ?? []).toEqual([]);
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

  test('items read "Firebrand N", or nothing with no swings', () => {
    const hud = (): string | null => r.beat.hud?.(r.c).items ?? null;
    expect(hud()).toBeNull();
    r.story.items = { traps: 0, swings: brandSwings };
    expect(hud()).toBe('Firebrand 6');
    r.story.items = { traps: 1, swings: 0 };
    expect(hud()).toBeNull();
  });
});

describe('the fire beat in the beats framework', () => {
  test('runBeats gives its uses, props and hud, and one beat has one id', () => {
    const beats = makeFireBeats();
    expect(beats.map((b) => b.id)).toEqual(['fire']);
    const s = rig();
    s.story.items = { traps: 1, swings: 6 };
    const out = runBeats(beats, s.c, []);
    expect(out.uses).toEqual([]);
    expect(out.props).toEqual([]);
    expect(out.hud.items).toBe('Firebrand 6');
  });
});
