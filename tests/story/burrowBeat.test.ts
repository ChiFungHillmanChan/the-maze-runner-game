import { describe, expect, test } from 'vitest';
import { worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { isYard } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { hasFlag, newPeople, setFlag } from '../../src/people/state';
import type { PropView, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse, StoryUseKind } from '../../src/story/beat';
import {
  CLIMB_UP, DOWN_REACH, GO_DOWN_AFTER, GO_DOWN_ROOTS, HEART_REACH, OIL_OUT, PELL_WAY, SHOOT_HEART, burrowBeat, mouthOpen,
} from '../../src/story/beats/burrow';
import type { EndingsBook } from '../../src/story/book';
import { BURROW_ORIGIN, burrowStart, heartSpot, mouthAt, sleeperSpots, upSpot } from '../../src/story/burrow';
import { newDeep, type DeepState } from '../../src/story/deep';
import { newGunLine, type GunLine } from '../../src/story/gunLine';
import { F, memoryId, mission } from '../../src/story/ids';
import { propYawFromScene } from '../../src/story/scene';
import { newStory } from '../../src/story/state';

// Below the roots (stage 10, Task 7; Review Focus 3, 4 and 5): the ways down and up, the sleepers and the oil, and the
// heart's shot on the gun line's flight. The old line's endings here (7, 10, 13, 20) retired with it (beta stage 01): a
// sleeper woken is a catch, and the mouth needs only Pell's map.

const world = createWorld(1);
const MOUTH = mouthAt(world);
const PELL = { [mission(memoryId('pell'))]: 30 };
const flight = (bullets: number): GunLine => ({ ...newGunLine(), phase: 'flight', bullets });

const use = (kind: StoryUseKind): StoryInput => ({ kind: 'use', use: kind });
const rootsUse: StoryUse = { use: 'goDown', x: MOUTH.x, z: MOUTH.z, reach: DOWN_REACH, priority: 2, ...GO_DOWN_ROOTS };
const upUse: StoryUse = { use: 'climbUp', x: upSpot().x, z: upSpot().z, reach: DOWN_REACH, priority: 2, ...CLIMB_UP };
const shootUse: StoryUse = { use: 'shootHeart', x: heartSpot().x, z: heartSpot().z, reach: HEART_REACH, priority: 3, ...SHOOT_HEART };

interface Out {
  cues: StoryCue[];
  rules: Partial<StoryRules>;
  hud: Partial<StoryHud>;
  uses: readonly StoryUse[];
  props: readonly PropView[];
}

interface Opts {
  flags?: Record<string, number>;
  book?: EndingsBook;
  gun?: GunLine | null;
  deep?: DeepState;
}

function rig(o: Opts = {}) {
  const people = newPeople();
  for (const [k, v] of Object.entries(o.flags ?? {})) setFlag(people, k, v);
  const story = newStory();
  const deep = o.deep ?? newDeep();
  const r = {
    people,
    deep,
    gun: o.gun ?? null,
    at: { x: MOUTH.x, z: MOUTH.z },
    crouched: false,
    lantern: false,
    hidden: false,
    talking: null as string | null,
    step(dt = 0.1, ...inputs: StoryInput[]): Out {
      const cell = worldToCell(r.at.x, r.at.z);
      const c = {
        seed: 1, world, tp: { day: 31, phase: 'night', t: 60 }, dt, people, story, run: {} as RunState, book: o.book ?? {},
        player: {
          x: r.at.x, z: r.at.z, yaw: 0, cell, crouched: r.crouched, sprinting: false, hidden: r.hidden, inBase: cell >= 0 && isYard(cell),
          lantern: r.lantern,
        },
        poses: [], husks: [], seenBy: () => false, talking: r.talking,
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      return { cues, rules: beat.rules?.(c) ?? {}, hud: beat.hud?.(c) ?? {}, uses: beat.uses?.(c) ?? [], props: beat.props?.(c) ?? [] };
    },
    /** `n` steps of 0.1 s, and every cue they gave. */
    run(n: number): StoryCue[] {
      const all: StoryCue[] = [];
      for (let i = 0; i < n; i++) all.push(...r.step().cues);
      return all;
    },
  };
  const beat = burrowBeat(deep, () => r.gun);
  return r;
}

/** Down from the mouth (Pell's toast already given), standing where the way down lands you. */
function below(o: Opts = {}, at: { x: number; z: number } = burrowStart()) {
  const r = rig({ ...o, flags: { ...PELL, [F.pellWay]: 30, ...o.flags }, book: o.book ?? {} });
  expect(r.step(0.1, use('goDown')).cues).toEqual([{ kind: 'place', spot: burrowStart() }]);
  r.at = { x: at.x, z: at.z };
  return r;
}

describe('the way down', () => {
  test('with Pell remembering, the mouth offers it; going down lands you at the start', () => {
    const r = rig({ flags: { ...PELL, [F.pellWay]: 30 } });
    expect(r.step().uses).toEqual([rootsUse]);
    expect(r.step(0.1, use('goDown')).cues).toEqual([{ kind: 'place', spot: burrowStart() }]);
  });

  test("not without Pell (the old line's gates on endings 13 and 20 are gone)", () => {
    const r = rig({});
    expect(r.step().uses).toEqual([]);
    expect(r.step(0.1, use('goDown')).cues).toEqual([]);
    expect(mouthOpen({ people: r.people } as unknown as StoryCtx)).toBe(false);
  });

  test('not in a talk, not while hidden, and not out of reach', () => {
    const r = rig({ flags: { ...PELL, [F.pellWay]: 30 } });
    r.talking = 'pell';
    expect(r.step().uses).toEqual([]);
    r.talking = null;
    r.hidden = true;
    expect(r.step(0.1, use('goDown'))).toMatchObject({ cues: [], uses: [] });
    r.hidden = false;
    r.at = { x: MOUTH.x + DOWN_REACH + 0.5, z: MOUTH.z };
    expect(r.step(0.1, use('goDown')).cues).toEqual([]);
  });

  test("Pell's toast is given once, with pell.way set", () => {
    const r = rig({ flags: PELL });
    expect(r.step().cues).toEqual([{ kind: 'toast', text: PELL_WAY }]);
    expect(hasFlag(r.people, F.pellWay)).toBe(true);
    expect(r.run(5)).toEqual([]);
    // Not before Pell remembers.
    const early = rig({});
    expect(early.run(3)).toEqual([]);
    expect(hasFlag(early.people, F.pellWay)).toBe(false);
  });

  test('a sunk Husk: go down after it within 2 m, and going down clears it', () => {
    const deep = newDeep();
    deep.sunk = { x: 5, z: 5, left: 20 };
    const r = rig({ deep });
    r.at = { x: 6.5, z: 5 };
    expect(r.step().uses).toEqual([{ use: 'goDown', x: 5, z: 5, reach: 2, priority: 3, ...GO_DOWN_AFTER }]);
    r.at = { x: 7.5, z: 5 };
    expect(r.step(0.1, use('goDown')).cues).toEqual([]);
    expect(deep.sunk).not.toBeNull();
    r.at = { x: 6.5, z: 5 };
    expect(r.step(0.1, use('goDown')).cues).toEqual([{ kind: 'place', spot: burrowStart() }]);
    expect(deep.sunk).toBeNull();
  });
});

describe('below', () => {
  test('quiet: crouched and dark at the start, the night is held, nothing is saved, and nothing is cued', () => {
    const r = below();
    r.crouched = true;
    let last = r.step();
    for (let i = 1; i < 100; i++) {
      last = r.step();
      expect(last.cues).toEqual([]);
    }
    expect(last.rules).toEqual({ holdNight: true, sleep: false, lantern: true });
    expect(last.hud).toEqual({ objective: null, meter: { label: 'Oil', value: 1 }, items: null });
    expect(r.deep.below).toBe(true);
  });

  test('the oil: lit for 90 s it runs dry, with one toast, and the lantern may not be lit; unlit, it keeps', () => {
    const r = below();
    r.lantern = true;
    const cues = r.run(901);
    expect(cues).toEqual([{ kind: 'toast', text: OIL_OUT }]);
    const dry = r.step();
    expect(dry.rules.lantern).toBe(false);
    expect(dry.hud.meter).toEqual({ label: 'Oil', value: 0 });
    expect(r.run(20)).toEqual([]);

    const dark = below();
    dark.run(901);
    expect(dark.step().hud.meter).toEqual({ label: 'Oil', value: 1 });
  });

  test('a sleeper wakes: standing 1 m from it for 1.6 s is a catch, once', () => {
    const s = sleeperSpots()[0];
    const r = below({}, { x: s.x + Math.sin(s.yaw), z: s.z - Math.cos(s.yaw) });
    const near = r.step();
    expect(near.hud.meter?.label).toBe('Stirring');
    expect(near.hud.meter?.value).toBeCloseTo(0.1 / 1.5, 9);
    expect(near.cues).toEqual([]);
    expect(r.run(15)).toEqual([{ kind: 'caught' }]);
    // Woken does nothing more, but the cave stays held and drawn while you are in it.
    const after = r.step(0.1, use('climbUp'));
    expect(after.cues).toEqual([]);
    expect(after.uses).toEqual([]);
    expect(after.rules.holdNight).toBe(true);
    expect(after.props.find((p) => p.key === 's0')?.state).toBe('stirring');
    expect(r.run(30)).toEqual([]);
  });

  test('crouched, dark and past its reach, a sleeper settles again', () => {
    const s = sleeperSpots()[0];
    const r = below({}, { x: s.x + Math.sin(s.yaw), z: s.z - Math.cos(s.yaw) });
    r.run(10);
    r.crouched = true;
    r.at = { x: s.x + 2 * Math.sin(s.yaw), z: s.z - 2 * Math.cos(s.yaw) };
    expect(r.run(40)).toEqual([]);
    expect(r.step().hud.meter?.label).toBe('Oil');
  });

  test('the way up puts you back at the mouth, with nothing held or drawn', () => {
    const r = below({}, upSpot());
    expect(r.step().uses).toEqual([upUse]);
    expect(r.step(0.1, use('climbUp')).cues).toEqual([{ kind: 'place', spot: mouthAt(world) }]);
    r.at = { x: MOUTH.x, z: MOUTH.z };
    const up = r.step();
    expect(up.props).toEqual([]);
    expect(up.rules).toEqual({});
    expect(up.hud).toEqual({});
    expect(up.uses).toEqual([rootsUse]);
    expect(r.deep.below).toBe(false);
  });

  test('out of the burrow by other means, the beat is above again', () => {
    const r = below();
    r.at = { x: MOUTH.x, z: MOUTH.z };
    const up = r.step();
    expect([up.props, up.rules, up.hud]).toEqual([[], {}, {}]);
  });

  test('props only below: the burrow, five sleepers and the heart', () => {
    const above = rig({ flags: PELL });
    expect(above.step().props).toEqual([]);
    const r = below();
    const heart = heartSpot();
    expect(r.step().props).toEqual([
      { id: 'burrow', state: 'on', x: BURROW_ORIGIN.x, z: BURROW_ORIGIN.z, yaw: 0 },
      ...sleeperSpots().map((s, k) => ({ id: 'sleeper', key: `s${k}`, state: 'asleep', x: s.x, z: s.z, yaw: propYawFromScene(s.yaw) })),
      { id: 'heart', state: 'alive', x: heart.x, z: heart.z, yaw: 0 },
    ]);
  });
});

describe('the heart', () => {
  test('on the flight with a bullet left, the shot is a sound and nothing more; then nothing is offered', () => {
    const r = below({ gun: flight(19), deep: { ...newDeep(), withHollis: true } }, heartSpot());
    expect(r.step().uses).toEqual([upUse, shootUse]);
    expect(r.step(0.1, use('touchHeart')).cues).toEqual([]);
    expect(r.step(0.1, use('shootHeart')).cues).toEqual([{ kind: 'sound', id: 'shot', at: heartSpot() }]);
    expect(r.step(0.1, use('shootHeart'))).toMatchObject({ cues: [], uses: [] });
  });

  test('the shot needs the gun: no use with an empty gun, with no line, or off the flight', () => {
    for (const gun of [flight(0), null, newGunLine(), { ...newGunLine(), phase: 'done' } as GunLine]) {
      const r = below({ gun }, heartSpot());
      expect(r.step().uses).toEqual([upUse]);
      expect(r.step(0.1, use('shootHeart')).cues).toEqual([]);
    }
  });

  test("Hollis's touch is no longer offered (the old line's ending 20 retired)", () => {
    const r = below({ gun: null, deep: { ...newDeep(), withHollis: true } }, heartSpot());
    expect(r.step().uses).toEqual([upUse]);
    expect(r.step(0.1, use('touchHeart')).cues).toEqual([]);
  });

  test('out of reach of the heart, neither use does anything', () => {
    const r = below({ gun: flight(3) }, burrowStart());
    expect(r.step(0.1, use('shootHeart')).cues).toEqual([]);
  });
});

describe('the endings it cues', () => {
  test('none: a sleeper woken is a catch, and the shot is a sound', () => {
    const s = sleeperSpots()[2];
    const a = below({}, { x: s.x, z: s.z });
    const b = below({ gun: flight(1) }, heartSpot());
    const cues = [...b.step(0.1, use('shootHeart')).cues, ...a.run(20)];
    expect(cues.some((c) => c.kind === 'ending')).toBe(false);
    expect(cues.filter((c) => c.kind === 'caught')).toHaveLength(1);
  });
});
