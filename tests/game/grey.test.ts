import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { GreySystem, type GreyDeps, type GreyLook } from '../../src/game/grey';
import type { InputFrame } from '../../src/game/input';
import { newRun } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { findInteraction, type Interaction } from '../../src/game/interact';
import { newPlayer, type PlayerState } from '../../src/game/player';
import type { StepFrame } from '../../src/game/system';
import type { SceneSite } from '../../src/story/beat';
import {
  FIVE, GREY_ENTRY, GREY_ORIGIN, MAZE_EXIT, OUT_NEAR, greySite, greyWorld, heroSpot, isGray, type GreyFrom, type GreyShape,
} from '../../src/story/grey';
import { newStory } from '../../src/story/state';

const FROM: GreyFrom = { x: 0, z: -306, yaw: Math.PI, way: 'hole' };
const night = (day: number, t: number): TimePoint => ({ day, phase: 'night', t });

interface Rig {
  sys: GreySystem;
  player: PlayerState;
  story: ReturnType<typeof newStory>;
  logs: [string, string?, string?][];
  endings: [string, SceneSite][];
  shapes: GreyShape[];
  tp: { now: TimePoint };
  step(at?: { x: number; z: number }): void;
  use(t: Interaction): boolean;
}

function rig(extra: Partial<GreyDeps> = {}): Rig {
  const player = newPlayer(0);
  const story = newStory();
  const logs: Rig['logs'] = [], endings: Rig['endings'] = [], shapes: GreyShape[] = [];
  const tp = { now: night(1, 120) };
  const look: GreyLook = { update: (_eye, shape) => void shapes.push({ ...shape }), dispose() {} };
  const deps: GreyDeps = {
    player, story, timePoint: () => tp.now, log: (k, s, p) => void logs.push([k, s, p]), reachEnding: (id, site) => void endings.push([id, site]),
    eye: () => ({ x: player.x, y: 1.7, z: player.z }), look, ...extra,
  };
  const sys = new GreySystem(deps);
  const frame = (): StepFrame => ({ dt: 1 / 60, tp: tp.now, jumped: false, input: {} as InputFrame, player, target: null });
  return {
    sys, player, story, logs, endings, shapes, tp,
    step(at) {
      if (at) Object.assign(player, at);
      sys.step(frame());
    },
    use: (t) => sys.use(t, frame()),
  };
}

const SIT: Interaction = { kind: 'story', use: 'greySit', prompt: 'Stay with them', verb: 'Stay' };

describe('out through the wall (enterGrey: stage 08\'s call)', () => {
  test('you stand on the grey 4.5 m from the wall facing away, and the trip begins', () => {
    const r = rig();
    expect(r.sys.inside).toBe(false);
    r.player.pitch = 0.4;
    r.sys.enterGrey(FROM);
    expect(r.player).toMatchObject({ x: GREY_ENTRY.x, z: GREY_ENTRY.z, yaw: 0, pitch: 0 });
    expect(r.sys.inside).toBe(true);
    expect(r.sys.trip).toMatchObject({ from: FROM, shut: false, shutsAt: { day: 1, phase: 'dawn', t: 0 } });
    expect(r.sys.shape()).toEqual({ way: 'hole', shut: false, sixth: false });
  });

  test('home through the open opening: back at the spot you left from, facing in; the log has gray', () => {
    const r = rig();
    r.sys.enterGrey(FROM);
    r.step();
    expect(r.logs).toEqual([]);
    r.step({ x: GREY_ORIGIN.x, z: GREY_ORIGIN.z });
    expect(r.player).toMatchObject({ x: FROM.x, z: FROM.z, yaw: FROM.yaw + Math.PI });
    expect(r.logs).toEqual([['gray', 'home', 'hole']]);
    expect(r.sys.trip).toBeNull();
    expect(r.endings).toEqual([]);
  });

  test('the hole shuts at the 05:00 hotfix with you near the wall: Off the Map, once, filmed at the opening', () => {
    const r = rig();
    r.sys.enterGrey(FROM);
    r.step({ x: GREY_ORIGIN.x + 50, z: GREY_ORIGIN.z - OUT_NEAR + 5 });
    r.tp.now = { day: 1, phase: 'dawn', t: 0.02 };
    r.step();
    expect(r.endings).toEqual([['out', greySite('out')]]);
    expect(r.logs).toEqual([['gray', 'out', 'hole']]);
    r.step();
    expect(r.endings.length).toBe(1);
  });

  test('far out when it shuts: nothing yet; back at the wall later: Off the Map', () => {
    const r = rig();
    r.sys.enterGrey(FROM);
    r.step({ x: GREY_ORIGIN.x, z: GREY_ORIGIN.z - 200 });
    r.tp.now = { day: 2, phase: 'day', t: 100 };
    r.step();
    expect(r.endings).toEqual([]);
    expect(r.sys.shape().shut).toBe(true);
    r.step({ x: GREY_ORIGIN.x - 80, z: GREY_ORIGIN.z - 1.2 });
    expect(r.endings.map((e) => e[0])).toEqual(['out']);
  });

  test('a door shuts at the next build; a given end is kept', () => {
    const r = rig();
    r.tp.now = night(3, 10);
    r.sys.enterGrey({ ...FROM, way: 'door' });
    expect(r.sys.trip!.shutsAt).toEqual(night(3, 56));
    r.sys.enterGrey({ ...FROM, way: 'door' }, night(3, 12));
    r.tp.now = night(3, 12);
    r.step();
    expect(r.endings.map((e) => e[0])).toEqual(['out']);
    expect(r.logs).toEqual([['gray', 'out', 'door']]);
  });

  test('a door stands until a build takes it: on a night with no build (held) it shuts at the next build that runs (beta 15d)', () => {
    const r = rig();
    r.tp.now = night(3, 10);
    r.story.world.doors.push('5:N'); // the door-tool door you came through
    r.sys.enterGrey({ ...FROM, way: 'door' });
    r.step({ x: GREY_ORIGIN.x + 50, z: GREY_ORIGIN.z - OUT_NEAR + 5 });
    r.tp.now = night(3, 56.1); // 00:00's build held: the doors still stand
    r.step();
    expect(r.endings).toEqual([]);
    expect(r.sys.trip).toMatchObject({ shut: false, shutsAt: night(3, 113) });
    r.story.world.doors.length = 0; // 03:00's build runs and takes them
    r.tp.now = night(3, 113.1);
    r.step();
    expect(r.endings.map((e) => e[0])).toEqual(['out']);
  });

  test('a reload or any way back that is not the opening ends the trip with nothing logged', () => {
    const r = rig();
    r.sys.enterGrey(FROM);
    r.step({ x: 20, z: 12 }); // the room
    expect(r.sys.trip).toBeNull();
    expect(r.sys.inside).toBe(false);
    r.tp.now = { day: 1, phase: 'dawn', t: 1 };
    r.step();
    expect(r.endings).toEqual([]);
    expect(r.logs).toEqual([]);
  });
});

describe('the worlds', () => {
  test('walking into the five sees them on the run\'s save; then MAZE!! is there, and its boxes with it', () => {
    const r = rig();
    r.sys.enterGrey(FROM);
    const m = greyWorld('maze');
    expect(r.sys.boxes(m.x, m.z)).toEqual([]);
    for (const id of FIVE) r.step({ x: greyWorld(id).x, z: greyWorld(id).z + 5 });
    expect(r.story.grey.seen).toEqual(FIVE);
    expect(r.sys.shape().sixth).toBe(true);
    expect(r.sys.boxes(m.x, m.z).length).toBeGreaterThan(0);
  });

  test('three steps through MAZE!!: The First Game, filmed at its exit', () => {
    const r = rig();
    r.sys.enterGrey(FROM);
    const m = greyWorld('maze'), exit = greySite('first').site!;
    r.step({ x: exit.x, z: exit.z }); // not there yet: nothing seen
    expect(r.endings).toEqual([]);
    r.story.grey.seen = [...FIVE];
    r.step();
    expect(r.endings).toEqual([['first', greySite('first')]]);
    expect(Math.floor((exit.x - m.x + 2.4) / 1.6)).toBe(MAZE_EXIT[0]);
  });

  test('Sit beside a protagonist: offered near them, Keep Them Company filmed there; MAZE!! never comes after', () => {
    const r = rig();
    r.sys.enterGrey(FROM);
    expect(r.sys.anchors()).toEqual([]);
    const w = greyWorld('rally'), h = heroSpot(w)!;
    r.step({ x: h.x, z: h.z + 1.5 });
    const a = r.sys.anchors();
    expect(a.length).toBeGreaterThan(0);
    expect(a.find((x) => x.x === h.x && x.z === h.z)?.target).toEqual(SIT);
    expect(r.use(SIT)).toBe(true);
    expect(r.endings).toEqual([['stay', greySite('stay', w)]]);
    expect(r.story.grey.sat).toBe(true);
    expect(r.sys.anchors()).toEqual([]); // once: nothing more is offered out here
    expect(r.use(SIT)).toBe(true);
    expect(r.endings.length).toBe(1);
  });

  test('Sit is answered only out here, beside someone; other uses are not this system\'s', () => {
    const r = rig();
    expect(r.use({ kind: 'story', use: 'nameRead', prompt: '', verb: '' })).toBe(false);
    expect(r.use({ kind: 'board' })).toBe(false);
    r.sys.enterGrey(FROM);
    expect(r.use(SIT)).toBe(true); // nobody near: nothing happens
    expect(r.endings).toEqual([]);
  });
});

describe('the look and the collision', () => {
  test('the look is told the eye and the shape each frame; no trip draws the wall shut', () => {
    const r = rig();
    r.sys.draw(0.016, 0.016);
    expect(r.shapes.at(-1)).toEqual({ way: 'hole', shut: true, sixth: false });
    r.sys.enterGrey({ ...FROM, way: 'door' });
    r.sys.draw(0.016, 0.016);
    expect(r.shapes.at(-1)).toEqual({ way: 'door', shut: false, sixth: false });
  });

  test('the boxes follow the shape: the plug comes with the shut', () => {
    const r = rig();
    r.sys.enterGrey(FROM);
    const open = r.sys.boxes(GREY_ORIGIN.x, GREY_ORIGIN.z - 1).length;
    r.tp.now = { day: 2, phase: 'day', t: 0 };
    r.step({ x: GREY_ORIGIN.x, z: GREY_ORIGIN.z - 300 });
    expect(r.sys.boxes(GREY_ORIGIN.x, GREY_ORIGIN.z - 1).length).toBe(open + 1);
    expect(isGray(GREY_ORIGIN.x, GREY_ORIGIN.z - 300)).toBe(true);
  });
});

test('each visit chimes once with a count, the fifth reveals a direction even without playing', () => {
  const notes: string[] = [];
  const r = rig({ notify: (note) => notes.push(note) });
  r.sys.enterGrey(FROM);
  for (const id of FIVE) {
    r.step(greyWorld(id));
    r.step();
  }
  expect(notes).toHaveLength(5);
  expect(notes[0]).toContain('Jump Bun');
  expect(notes[0]).toContain('1/5');
  expect(notes[4]).toContain('5/5');
  expect(notes[4]).toContain('Pocket Pal');
  expect(r.sys.shape().sixth).toBe(true);
  expect(r.story.grey.memories).toBeUndefined();
});

test('warning as the way back closes, including if it shuts far away, without ending the trip early', () => {
  const notes: string[] = [];
  const r = rig({ notify: (note) => notes.push(note) });
  r.sys.enterGrey(FROM, night(1, 134));
  r.step();
  r.step();
  expect(notes).toHaveLength(1);
  expect(notes[0]).toContain('more than 30 m');
  r.tp.now = night(1, 134);
  r.step(greyWorld('jump'));
  expect(notes.at(-1)).toContain('shut');
  expect(r.endings).toEqual([]);
});

test('Play is offered on entry. Leaving is free, winning once keeps a memory and never sits', () => {
  let close!: () => void, clear!: () => void;
  const calls: unknown[] = [];
  const r = rig({ arcade: (id, owned, win, leave) => {
    calls.push([id, owned]);
    clear = win;
    close = leave;
    return { draw() {}, dispose() {} };
  } });
  r.sys.enterGrey(FROM);
  const w = greyWorld('pal');
  r.step({ x: w.x, z: w.z + 5.5 });
  const play = r.sys.anchors().find(a => a.target.kind === 'story' && a.target.use === 'greyPlay')!.target;
  r.use(play);
  expect(r.sys.holding()).toBe(true);
  close();
  expect(r.sys.holding()).toBe(false);
  expect(r.story.grey.memories).toBeUndefined();
  r.use(play);
  clear();
  clear();
  close();
  r.use(play);
  close();
  expect(calls).toEqual([['pal', false], ['pal', false], ['pal', true]]);
  expect(r.story.grey.memories).toEqual(['pal']);
  expect(r.story.grey.sat).toBe(false);
  expect(r.endings).toEqual([]);
});

test('facing the hero always offers the original ending over Play, turning away restores Play', () => {
  const r = rig({ arcade: () => ({ draw() {}, dispose() {} }) });
  r.sys.enterGrey(FROM);
  const world = createWorld(7), run = newRun();
  const target = () => findInteraction(r.player, world, run, r.tp.now, r.sys.anchors());
  for (const id of FIVE) {
    const hero = heroSpot(greyWorld(id))!;
    r.step({ x: hero.x, z: hero.z + 1.5 });
    r.player.yaw = 0;
    expect(target()).toEqual(SIT);
    r.player.yaw = Math.PI;
    expect(target()).toMatchObject({ kind: 'story', use: 'greyPlay' });
  }
  r.step(greyWorld('maze'));
  expect(target()).toBeNull();
});
