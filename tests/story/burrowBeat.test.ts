import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { rescuedFlag } from '../../src/people/husks';
import { newPeople, setFlag } from '../../src/people/state';
import type { PropView, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse, StoryUseKind } from '../../src/story/beat';
import { CLIMB_UP, DOWN_REACH, OIL_OUT, burrowBeat } from '../../src/story/beats/burrow';
import { OIL_SECONDS, STIR, burrowStart, mouthAt, upSpot } from '../../src/story/burrow';
import { BEDSIDE, CONSOLE_SPOT, JUNO_CROUCH, TERMINAL_SPOT, bedsOf } from '../../src/story/cutBeds';
import { newDeep } from '../../src/story/deep';
import { newDev, type DevSave } from '../../src/story/devlog';
import { LIFT_OUT, newLiftRun, type LiftRun } from '../../src/story/lift';
import { patchLine } from '../../src/story/patches';
import { LIFT_TOAST } from '../../src/story/script/s18lift';
import { S10 } from '../../src/story/script/s10';
import { newStory } from '../../src/story/state';

// `_cut/` (beta stage 07, spec §8.4–§8.6, §10.3, §10.4, §12.2): the build's burrow under the lift. Its way in is the
// lift's bottom (beats/lift); the old ways down are gone. Time runs below; the beds, the plates and the sleep talk, the
// stir, the bedside call, the way up and the shaft, the heart room's machines, and the endings found here.

const world = createWorld(1);
const START = burrowStart();
const BEDS = bedsOf([]);
const bed = (o: string) => BEDS.find((b) => b.owner === o)!;
const use = (kind: StoryUseKind): StoryInput => ({ kind: 'use', use: kind });
const DAY: TimePoint = { day: 3, phase: 'day', t: 100 };
const NIGHT: TimePoint = { day: 3, phase: 'night', t: 60 };

interface Out {
  cues: StoryCue[];
  rules: Partial<StoryRules>;
  hud: Partial<StoryHud>;
  uses: readonly StoryUse[];
  props: readonly PropView[];
}

function rig(tp: TimePoint = DAY, dev: DevSave = newDev(), lift: LiftRun = newLiftRun()) {
  const people = newPeople();
  const story = newStory();
  const deep = newDeep();
  const r = {
    people, story, deep, lift, dev, tp,
    at: { x: START.x, z: START.z },
    crouched: false,
    lantern: false,
    step(dt = 0.1, ...inputs: StoryInput[]): Out {
      const cell = worldToCell(r.at.x, r.at.z);
      const c = {
        seed: 1, world, tp: r.tp, dt, people, story, run: {} as RunState, book: {}, dev: r.dev,
        player: { x: r.at.x, z: r.at.z, yaw: 0, cell, crouched: r.crouched, sprinting: false, hidden: false, inBase: false, lantern: r.lantern },
        poses: [], husks: [], seenBy: () => false, talking: null,
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      return { cues, rules: beat.rules?.(c) ?? {}, hud: beat.hud?.(c) ?? {}, uses: beat.uses?.(c) ?? [], props: beat.props?.(c) ?? [] };
    },
    run(n: number, dt = 0.1): StoryCue[] {
      const all: StoryCue[] = [];
      for (let i = 0; i < n; i++) all.push(...r.step(dt).cues);
      return all;
    },
  };
  const beat = burrowBeat(deep, lift);
  return r;
}

describe('in and out', () => {
  test('above there is no way down any more; below is the lift\'s bottom, and going down logs cutdown', () => {
    const r = rig();
    r.at = { x: 0, z: 0 };
    expect(r.step().uses).toEqual([]);
    r.at = { x: START.x, z: START.z };
    const out = r.step();
    expect(out.cues).toEqual([{ kind: 'log', log: 'cutdown' }]);
    expect(r.deep.below).toBe(true);
    expect(out.rules).toEqual({ sleep: false, lantern: true }); // time runs below: no held night
  });

  test('the branch\'s way up comes out at the sealed zone\'s mouth', () => {
    const r = rig();
    r.step();
    r.at = upSpot();
    const up: StoryUse = { use: 'climbUp', x: upSpot().x, z: upSpot().z, reach: DOWN_REACH, priority: 2, ...CLIMB_UP };
    expect(r.step().uses).toContainEqual(up);
    expect(r.step(0.1, use('climbUp')).cues).toEqual([{ kind: 'place', spot: mouthAt(world) }]);
  });

  test('the shaft: climbed to the top beside the lift (P15 logged), or held by the lid', () => {
    const r = rig();
    r.step();
    expect(r.step(0.1, use('shaftClimb')).cues).toEqual([
      { kind: 'cut', atOnce: true }, { kind: 'place', spot: { ...LIFT_OUT } }, { kind: 'scene', id: 'liftClimb' }, { kind: 'log', log: 'shaft' },
    ]);
    const lid = newDev();
    lid.notes.push({ day: 2, build: 1, lines: [patchLine('patch.lid', {}, { rule: 'P15' })] });
    const held = rig(DAY, lid);
    held.step();
    expect(held.step(0.1, use('shaftClimb')).cues).toEqual([{ kind: 'toast', text: LIFT_TOAST.lid }]);
  });
});

describe('the beds (§8.4, §8.5)', () => {
  test('by day ten sleepers in their beds; by night the beds are empty, NPC_10\'s with the shirt; night 7 they stay', () => {
    const day = rig().step().props;
    expect(day.filter((p) => p.id === 'bed')).toHaveLength(10);
    expect(day.filter((p) => p.id === 'sleeper')).toHaveLength(10);
    const night = rig(NIGHT).step().props;
    expect(night.filter((p) => p.id === 'sleeper')).toHaveLength(0);
    expect(night.find((p) => p.id === 'bed' && p.key === 'NPC_10')?.state).toBe('shirt');
    expect(rig({ day: 7, phase: 'night', t: 10 }).step().props.filter((p) => p.id === 'sleeper')).toHaveLength(10);
  });

  test('a rescued Husk\'s bed is empty for good; a person cut this run has a bed of their own', () => {
    const r = rig();
    setFlag(r.people, rescuedFlag('ivo'), 2);
    r.story.husks.extra.push('pell');
    setFlag(r.people, 'dropped.pell', 2);
    const props = r.step().props;
    expect(props.filter((p) => p.id === 'bed')).toHaveLength(11);
    expect(props.filter((p) => p.id === 'sleeper').map((p) => p.key)).not.toContain('NPC_01');
    expect(props.filter((p) => p.id === 'sleeper').map((p) => p.key)).toContain('NPC_11');
  });

  test('a bed\'s plate and its sleep talk, said once a visit', () => {
    const r = rig();
    r.step();
    r.crouched = true;
    const juno = bed('juno');
    r.at = { x: juno.spot.x, z: juno.spot.z };
    const said = r.step().cues;
    expect(said).toContainEqual({ kind: 'say', who: null, text: S10.juno.old[0] });
    expect(r.lift.plate).toEqual({ name: 'NPC_04', removed: 'Removed: before v0.3', line: S10.juno.old[0] });
    expect(r.step().cues.filter((c) => c.kind === 'say')).toEqual([]);
  });

  test('crouched still at Juno\'s side ten seconds: the rest of her sleep talk, and her name learned', () => {
    const r = rig();
    r.step();
    r.crouched = true;
    const juno = bed('juno');
    r.at = { x: juno.spot.x, z: juno.spot.z };
    const cues = r.run(JUNO_CROUCH * 10 + 2);
    expect(cues).toContainEqual({ kind: 'say', who: null, text: S10.juno.sleep[0] });
    expect(cues).toContainEqual({ kind: 'learn', source: 'juno.crouch' });
    expect(cues).not.toContainEqual({ kind: 'caught' }); // crouched and still never stirs her
  });

  test('walking past a sleeper wakes it: a catch', () => {
    const r = rig();
    r.step();
    const ivo = bed('ivo');
    r.at = { x: ivo.spot.x + 0.5, z: ivo.spot.z };
    let caught = false;
    for (let i = 0; i < 40 && !caught; i++) {
      r.at = { x: r.at.x + (i % 2 ? 0.05 : -0.05), z: r.at.z }; // moving about beside the bed
      caught = r.step().cues.some((c) => c.kind === 'caught');
    }
    expect(caught).toBe(true);
    expect(STIR.wake).toBeLessThan(4);
  });

  test('Ewan\'s bedpost gives his name', () => {
    const r = rig();
    r.step();
    r.at = { x: bed('ewan').spot.x, z: bed('ewan').spot.z };
    r.crouched = true;
    expect(r.step().uses.map((u) => u.use)).toContain('bedPost');
    expect(r.step(0.1, use('bedPost')).cues).toContainEqual({ kind: 'learn', source: 'ewan.bedpost' });
  });
});

describe('the bedside call (§7.6, §8.6)', () => {
  test('crouched at a sleeper\'s side it is the ring\'s; right, it follows you; wrong, a catch', () => {
    const r = rig();
    r.step();
    r.crouched = true;
    const fen = bed('fen');
    r.at = { x: fen.spot.x, z: fen.spot.z };
    r.step();
    expect(r.lift.bedside).toEqual({ husk: fen.husk, owner: 'fen' });
    r.lift.calls.push({ husk: fen.husk, owner: 'fen', right: true });
    r.step();
    expect(r.lift.followers).toEqual(['fen']);
    r.crouched = false;
    r.at = { x: START.x, z: START.z };
    r.run(30);
    const props = r.step().props;
    expect(props.find((p) => p.id === 'follower')?.key).toBe('fen');
    expect(props.filter((p) => p.id === 'sleeper').map((p) => p.key)).not.toContain(fen.plate);
    // Out by the branch: she goes back to bed.
    r.at = upSpot();
    r.step(0.1, use('climbUp'));
    r.at = { x: 0, z: 0 };
    r.step();
    expect(r.lift.followers).toEqual([]);

    const w = rig();
    w.step();
    w.crouched = true;
    w.at = { x: fen.spot.x, z: fen.spot.z };
    w.step();
    w.lift.calls.push({ husk: fen.husk, owner: 'fen', right: false });
    expect(w.step().cues).toContainEqual({ kind: 'caught' });
  });

  test('no one is at your side standing up, or by an empty bed', () => {
    const r = rig(NIGHT);
    r.step();
    r.crouched = true;
    r.at = { x: bed('fen').spot.x, z: bed('fen').spot.z };
    r.step();
    expect(r.lift.bedside).toBeNull();
    expect(BEDSIDE).toBeGreaterThan(1);
  });
});

describe('the heart room and the endings found below', () => {
  test('the terminal and the console open; a typed character is kept with its door, and the lift comes down to wait', () => {
    const r = rig();
    r.step();
    r.at = { x: TERMINAL_SPOT.x, z: TERMINAL_SPOT.z };
    expect(r.step(0.1, use('terminal')).cues).toEqual([{ kind: 'terminal' }]);
    r.at = { x: CONSOLE_SPOT.x, z: CONSOLE_SPOT.z };
    expect(r.step(0.1, use('console')).cues).toEqual([{ kind: 'console' }, { kind: 'log', log: 'console' }]); // seen at it by day (S4.0)
    r.step(0.1, { kind: 'typed', name: 'Ada', line: 'Grew up here.' });
    expect(r.story.name).toBe('Ada');
    expect(r.story.lift).toMatchObject({ background: 'Grew up here.', door: true });
    expect(r.lift.motion).toMatchObject({ at: 'down', wait: true });
  });

  test('Take over is Swap only while the console offers it', () => {
    const at3 = { day: 5, phase: 'night', t: CONFIG.WAVE_TIMES[2] + 1 } as TimePoint;
    const r = rig(at3);
    r.step();
    expect(r.step(0.1, { kind: 'takeOver' }).cues).toContainEqual({ kind: 'ending', id: 'swap' });
    const early = rig({ day: 4, phase: 'night', t: CONFIG.WAVE_TIMES[2] + 1 });
    early.step();
    expect(early.step(0.1, { kind: 'takeOver' }).cues).not.toContainEqual({ kind: 'ending', id: 'swap' });
  });

  test('Stand-In: lying down in NPC_10\'s empty bed at night', () => {
    const r = rig(NIGHT);
    r.step();
    r.at = { x: bed('you').spot.x, z: bed('you').spot.z };
    expect(r.step().uses.map((u) => u.use)).toContain('bedSleep');
    expect(r.step(0.1, use('bedSleep')).cues).toEqual([{ kind: 'ending', id: 'double' }]);
    expect(rig().step().uses.map((u) => u.use)).not.toContain('bedSleep');
  });

  test('Recycle Bin: below as night 7\'s 21:00 comes, once', () => {
    const r = rig({ day: 7, phase: 'dusk', t: 59 });
    r.step();
    r.tp = { day: 7, phase: 'night', t: 0.1 };
    expect(r.step().cues).toContainEqual({ kind: 'ending', id: 'bin' });
    expect(r.step().cues).not.toContainEqual({ kind: 'ending', id: 'bin' });
  });

  test('Recycle Bin only on Release\'s night (beta 15d): after "Everyone, together." or the editor, `_cut/` is never emptied', () => {
    for (const choice of ['n6.all', 'n6.coop'] as const) {
      const r = rig({ day: 7, phase: 'dusk', t: 59 });
      setFlag(r.people, choice, 6);
      r.step();
      r.tp = { day: 7, phase: 'night', t: 0.1 };
      expect(r.step().cues, choice).not.toContainEqual({ kind: 'ending', id: 'bin' });
    }
    const r = rig({ day: 7, phase: 'dusk', t: 59 });
    setFlag(r.people, 'n6.ship', 6); // "You decide.": Release's night
    r.step();
    r.tp = { day: 7, phase: 'night', t: 0.1 };
    expect(r.step().cues).toContainEqual({ kind: 'ending', id: 'bin' });
  });

  test('the lantern burns its oil below, and says when it is dry', () => {
    const r = rig();
    r.step();
    r.lantern = true;
    const cues = r.run(OIL_SECONDS + 2, 1);
    expect(cues).toContainEqual({ kind: 'toast', text: OIL_OUT });
    expect(r.step().rules.lantern).toBe(false);
  });
});
