import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { DIRS, worldToCell } from '../../src/core/grid';
import type { TimePoint } from '../../src/core/clock';
import type { RunState } from '../../src/core/rules';
import { isYard } from '../../src/core/sectors';
import { GATE_MOUTHS } from '../../src/core/truck';
import { createWorld } from '../../src/core/world';
import { HUSK_HOLDS } from '../../src/people/husks';
import { newPeople, setFlag } from '../../src/people/state';
import type { HuskView, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../../src/story/beat';
import { YOU_FREE } from '../../src/story/beats/exit';
import {
  BELOW_FLIGHT, BLOCK_OBJECTIVE, DOOR_OBJECTIVE, FLIGHT_OBJECTIVE, FOLLOW_OBJECTIVE, LEAVE_ALONE, LINE_GAP, MARA_LINES, MARA_OBJECTIVE, MOUTH_FLIGHT,
  OUT_OBJECTIVE, PUT_DOWN, ROAD_SHUT_AFTER, gunLineBeat, wayDown,
} from '../../src/story/beats/gunLine';
import type { EndingsBook } from '../../src/story/book';
import { mouthAt } from '../../src/story/burrow';
import { newDeep, type DeepState } from '../../src/story/deep';
import { exitSites, standLayout } from '../../src/story/exitStand';
import { blockSpots, blockTargets, gateSpots, newGunLine } from '../../src/story/gunLine';
import { memoryId, mission } from '../../src/story/ids';
import { KEY_PROMPT, KEY_VERB, SELF_TALK, SHUT_TOAST } from '../../src/story/keypad';
import { readFor } from '../../src/story/scene';
import { GUN_SCENES } from '../../src/story/scenes/gun';
import { newStory } from '../../src/story/state';
import { BACK, KEYPAD_HINT, KEYPAD_TITLE, KEY_IT, STEP_AWAY } from '../../src/ui/boxKeypad';

// The stolen-gun line end to end (stage 7, Task 5; Review Focus 3 and 4): the block, the flight, the door, and the three
// ways it ends. Ending 6 is only ever one cue, after a silence: nothing is said, shown or offered on the way to it.
// Two people block you (A2): Ivo at the box, and then Mara, in the gate you leave by, or at once when there is no way on.

const world = createWorld(1);
const SPOTS = blockSpots();
const IVO = blockTargets(newGunLine())[0];
const L = standLayout(world.exit, 1, [0], []);
const WAY = { [mission('exit')]: 30, [mission('code')]: 28 };

const taken: StoryInput = { kind: 'sceneDone', id: 'gunTaken', skipped: false };
const putDown: StoryInput = { kind: 'use', use: 'putDown' };
const leaveAlone: StoryInput = { kind: 'use', use: 'leaveAlone' };
const win: StoryInput = { kind: 'panel', result: 'win' };
const atIvo: StoryInput = { kind: 'fire', yaw: SPOTS.you.yaw, pitch: -0.1 };
const wide: StoryInput = { kind: 'fire', yaw: SPOTS.you.yaw + 0.5, pitch: -0.1 };
const sky: StoryInput = { kind: 'fire', yaw: L.you.yaw, pitch: 1.2 };
const atOwn: StoryInput = { kind: 'fire', yaw: Math.atan2(L.husks[0].x - L.you.x, -(L.husks[0].z - L.you.z)), pitch: -0.05 };

const shotAt = (p: { x: number; z: number }): StoryCue => ({ kind: 'sound', id: 'shot', at: { x: p.x, z: p.z } });
const putDownUse: StoryUse = { use: 'putDown', x: SPOTS.you.x, z: SPOTS.you.z, reach: 3, priority: 10, ...PUT_DOWN };
const leaveUse: StoryUse = { use: 'leaveAlone', x: L.you.x, z: L.you.z, reach: 3, priority: 10, ...LEAVE_ALONE };
/** Your own Husk shot at the door: down, and what it held given back, your line with no speaker and the book told. */
const OWN_DOWN: StoryCue[] = [
  shotAt(L.you), { kind: 'huskDown', id: 0 }, { kind: 'toast', text: YOU_FREE }, { kind: 'freed', who: 'you' }, { kind: 'say', who: null, text: HUSK_HOLDS.you },
];
const hiddenIvo: StageCall = { id: 'ivo', role: { kind: 'hidden' } };
const hiddenMara: StageCall = { id: 'mara', role: { kind: 'hidden' } };

/** The east gate, where the tests leave the base: its block's ground, and a spot 6 m inside its mouth on the way out. */
const GATE = gateSpots('E');
const nearGate = (d: (typeof DIRS)[number], inside = 6) => ({ x: GATE_MOUTHS[d].x - GATE_MOUTHS[d].ox * inside, z: GATE_MOUTHS[d].z - GATE_MOUTHS[d].oz * inside });
const atMara: StoryInput = { kind: 'fire', yaw: GATE.you.yaw, pitch: -0.1 };
const pastMara: StoryInput = { kind: 'fire', yaw: GATE.you.yaw + 0.5, pitch: -0.1 };
const maraAt = (p: { x: number; z: number }) => ({ kind: 'person' as const, id: 'mara' as const, x: p.x, z: p.z });
const heldMara = (p: { x: number; z: number; yaw: number }): StageCall => ({ id: 'mara', role: { kind: 'hold', spot: p, motion: 'idle' } });
const maraSays = (i: number): StoryCue => ({ kind: 'say', who: 'mara', text: MARA_LINES[i] });
const gateBlockRules = { pace: 0, sprint: false, armed: true, holdNight: true, gatesHeld: true, sleep: false };
const gone = (n: 5 | 9, ...shot: string[]): StoryCue => ({ kind: 'ending', n, site: { gone: shot } } as StoryCue);

interface Out {
  cues: StoryCue[];
  rules: Partial<StoryRules>;
  hud: Partial<StoryHud>;
  uses: readonly StoryUse[];
  stage: readonly StageCall[];
  props: readonly PropView[];
}

interface Rig {
  /** Where you stand: the block's spot until the door opens. */
  at: { x: number; z: number };
  /** The clock, and the night's Husks: a day with none out, until a test says otherwise. */
  tp: TimePoint;
  husks: HuskView[];
  step(...inputs: StoryInput[]): Out;
}

function rig(flags: Record<string, number> = {}, book: EndingsBook = {}, deep: DeepState = newDeep()): Rig {
  const people = newPeople();
  for (const [k, v] of Object.entries(flags)) setFlag(people, k, v);
  const story = newStory();
  const beat = gunLineBeat(deep);
  const r: Rig = {
    at: SPOTS.you,
    tp: { day: 31, phase: 'day', t: 100 },
    husks: [],
    step(...inputs) {
      const cell = worldToCell(r.at.x, r.at.z);
      const c = {
        seed: 1, world, tp: r.tp, dt: 1, people, story, run: {} as RunState, book,
        player: { x: r.at.x, z: r.at.z, yaw: 0, cell, crouched: false, sprinting: false, hidden: false, inBase: isYard(cell) },
        poses: [], husks: r.husks, seenBy: () => false, talking: null,
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      return { cues, rules: beat.rules?.(c) ?? {}, hud: beat.hud?.(c) ?? {}, uses: beat.uses?.(c) ?? [], stage: beat.stage?.(c) ?? [], props: beat.props?.(c) ?? [] };
    },
  };
  return r;
}

/** The line begun: `gunTaken` over, you at the block. */
function begun(flags: Record<string, number> = {}, book: EndingsBook = {}, deep: DeepState = newDeep()): Rig {
  const r = rig(flags, book, deep);
  r.step(taken);
  return r;
}

/** On the flight, you make for the east gate: the cut, and you stand before it with Mara in it. */
function toGate(r: Rig): Out {
  r.at = nearGate('E');
  const met = r.step();
  expect(met.cues).toEqual([{ kind: 'cut' }, { kind: 'place', spot: GATE.you }]);
  r.at = GATE.you;
  return met;
}

/** The flight past Mara: met in the east gate, and shot there. */
function shootMara(r: Rig): void {
  toGate(r);
  expect(r.step(atMara).cues).toEqual([maraSays(0), shotAt(GATE.you), { kind: 'cut' }]);
}

/** At the door with 18 bullets: Ivo shot with the way known, Mara shot in the gate, and the panel won. */
function atDoor(): Rig {
  const r = begun(WAY);
  r.step(atIvo);
  shootMara(r);
  r.step(win);
  r.at = L.you;
  return r;
}

/** Every live phase holds the night and refuses sleep, so no save is written on the line (Review Focus 3). */
const noSave = (o: Out): void => {
  expect(o.rules.sleep).toBe(false);
  expect(o.rules.holdNight).toBe(true);
};

describe('before the gun is taken', () => {
  test('the beat shows nothing, and no input cues anything', () => {
    const r = rig(WAY);
    for (const input of [putDown, leaveAlone, win, atIvo, { kind: 'sceneDone', id: 'wrongCode', skipped: false } as StoryInput]) {
      const o = r.step(input);
      expect(o).toEqual({ cues: [], rules: {}, hud: {}, uses: [], stage: [], props: [] });
    }
  });
});

describe('the block', () => {
  test('gunTaken, skipped or not, puts you at the block, armed and still, with Ivo held in your way', () => {
    for (const skipped of [false, true]) {
      const r = rig();
      const o = r.step({ kind: 'sceneDone', id: 'gunTaken', skipped });
      expect(o.cues).toEqual([{ kind: 'place', spot: SPOTS.you }]);
      expect(o.rules).toEqual({ pace: 0, sprint: false, armed: true, holdNight: true, sleep: false });
      expect(o.hud).toEqual({ objective: BLOCK_OBJECTIVE, gun: { bullets: 20, targets: [IVO] }, items: null });
      expect(o.uses).toEqual([putDownUse]);
      expect(o.stage).toEqual([{ id: 'ivo', role: { kind: 'hold', spot: SPOTS.blocker, motion: 'idle' } }]);
      expect(o.props).toEqual([]);
      noSave(o);
    }
  });

  test('ending 9: the gun put down', () => {
    const r = begun();
    const o = r.step(putDown);
    expect(o.cues).toEqual([{ kind: 'ending', n: 9 }]);
    expect([o.rules, o.hud, o.uses]).toEqual([{}, {}, []]);
    expect(r.step(putDown, atIvo).cues).toEqual([]);
  });

  test('ending 9: twenty shots and no hit', () => {
    const r = begun(WAY);
    for (let i = 0; i < 19; i++) {
      const o = r.step(wide);
      expect(o.cues).toEqual([shotAt(SPOTS.you)]);
      expect(o.hud.gun?.bullets).toBe(19 - i);
      noSave(o);
    }
    expect(r.step(wide).cues).toEqual([shotAt(SPOTS.you), { kind: 'ending', n: 9 }]);
    expect(r.step(wide).cues).toEqual([]);
  });
});

describe('ending 5: Ivo shot, Mara shot in the gate, the run for the door, your own Husk down, and out alone', () => {
  test('end to end', () => {
    const r = begun(WAY);
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);

    const flight = r.step();
    expect(flight.cues).toEqual([]);
    expect(flight.rules).toEqual({ holdNight: true, gatesHeld: true, exitLive: true, sleep: false });
    expect(flight.rules.armed).toBeFalsy();
    // Mara has left her day to stand in your way: she is nowhere in the base until the gate.
    expect(flight.stage).toEqual([hiddenIvo, hiddenMara]);
    const door = exitSites(world.exit).exit!;
    expect(flight.hud).toEqual({ objective: FLIGHT_OBJECTIVE, items: 'Bullets 19', gun: null, target: { x: door.x, z: door.z, label: 'The exit door' } });
    expect(flight.uses).toEqual([]);
    expect(flight.props).toEqual([]);
    noSave(flight);
    // A shot or a use on the run does nothing: the gun is not up.
    expect(r.step(atIvo, putDown, leaveAlone).cues).toEqual([]);

    // The gate you leave by: a cut, and you stand before it with the gun up and Mara in it.
    const met = toGate(r);
    expect(met.rules).toEqual(gateBlockRules);
    expect(met.hud).toEqual({ objective: MARA_OBJECTIVE, gun: { bullets: 19, targets: [maraAt(GATE.blocker)] }, items: null });
    expect(met.uses).toEqual([{ ...putDownUse, x: GATE.you.x, z: GATE.you.z }]);
    expect(met.stage).toEqual([hiddenIvo, heldMara(GATE.blocker)]);
    expect(met.props).toEqual([]);
    noSave(met);
    // Her first line as the cut lifts; a shot wide of her spends a bullet and changes nothing.
    expect(r.step(pastMara).cues).toEqual([maraSays(0), shotAt(GATE.you)]);
    const shot = r.step(atMara);
    expect(shot.cues).toEqual([shotAt(GATE.you), { kind: 'cut' }]);
    expect(shot.stage).toEqual([hiddenIvo, hiddenMara]);
    expect(shot.rules).toEqual({ holdNight: true, gatesHeld: true, exitLive: true, sleep: false });
    expect(shot.hud.items).toBe('Bullets 17');
    // Nobody is left to block you: the gate is only a gate, and so is every other.
    for (const d of DIRS) {
      r.at = nearGate(d);
      expect(r.step().cues).toEqual([]);
    }

    const opened = r.step(win);
    expect(opened.cues).toEqual([{ kind: 'husks', stand: L.husks }, { kind: 'place', spot: L.you }]);
    const beyond = exitSites(world.exit).beyond!;
    expect(opened.props).toEqual([{ id: 'beyond', state: 'on', x: beyond.x, z: beyond.z, yaw: beyond.yaw }]);
    expect(opened.rules).toEqual({ pace: 0, sprint: false, armed: true, holdNight: true, gatesHeld: true, sleep: false });
    expect(opened.hud).toEqual({
      objective: DOOR_OBJECTIVE, gun: { bullets: 17, targets: [{ kind: 'husk', id: 0, x: L.husks[0].x, z: L.husks[0].z, size: 1 }] }, items: null,
    });
    expect(opened.uses).toEqual([]);
    expect(opened.stage).toEqual([hiddenIvo, hiddenMara]);
    noSave(opened);
    r.at = L.you;

    const down = r.step(atOwn);
    expect(down.cues).toEqual(OWN_DOWN);
    expect(down.hud).toEqual({ objective: OUT_OBJECTIVE, gun: { bullets: 16, targets: [] }, items: null });
    expect(down.uses).toEqual([leaveUse]);
    noSave(down);

    // The ending names the two who were shot: no movie of this run has them.
    const out = r.step(leaveAlone);
    expect(out.cues).toEqual([gone(5, 'ivo', 'mara')]);
    expect(out.uses).toEqual([]);
    expect(out.stage).toEqual([hiddenIvo, hiddenMara]);
    expect(r.step(leaveAlone, atOwn, win).cues).toEqual([]);
  });

  test('walking out is not offered, and does nothing, while your own Husk stands', () => {
    const r = atDoor();
    const o = r.step(leaveAlone);
    expect(o.cues).toEqual([]);
    expect(o.uses).toEqual([]);
  });

  test("your own Husk, shot at the door, gives back what it held, as at the exit: your line, with no speaker's name, and the book is told it was yours, once; Ivo and Mara, shot on the way, say nothing and are not recorded", () => {
    const r = begun(WAY);
    const cues: StoryCue[] = [];
    const take = (o: Out): Out => (cues.push(...o.cues), o);
    take(r.step(atIvo));
    take(toGate(r));
    take(r.step(atMara));
    take(r.step(win));
    r.at = L.you;
    // Two people shot and the door open: nothing was given back, and the book has heard of nobody.
    expect(cues.filter((c) => c.kind === 'freed' || (c.kind === 'say' && c.who !== 'mara'))).toEqual([]);

    const mine: StoryCue = { kind: 'say', who: null, text: HUSK_HOLDS.you };
    const down = take(r.step(atOwn));
    expect(down.cues).toEqual([shotAt(L.you), { kind: 'huskDown', id: 0 }, { kind: 'toast', text: YOU_FREE }, { kind: 'freed', who: 'you' }, mine]);

    // Once: nothing more of it on the steps after, a wasted shot among them, nor as you walk out.
    take(r.step());
    take(r.step(sky));
    take(r.step(leaveAlone));
    expect(cues.filter((c) => c.kind === 'freed')).toEqual([{ kind: 'freed', who: 'you' }]);
    expect(cues.filter((c) => c.kind === 'say' && c.who !== 'mara')).toEqual([mine]);
    expect(cues[cues.length - 1]).toEqual(gone(5, 'ivo', 'mara'));
  });
});

/** Nothing said, shown or offered (Review Focus 4). */
const silent = (o: Out): void => {
  expect(o.cues).toEqual([]);
  expect(o.uses).toEqual([]);
  expect(o.hud).toEqual({ objective: null, gun: null, items: null });
  expect(o.rules).toEqual({ pace: 0, sprint: false, holdNight: true, sleep: false });
};

describe('ending 6 follows only when there is no way on, and is only ever one cue', () => {
  test('Ivo shot with no way on: Mara is in your way at once, where he stood. She shot too: 3 s of nothing, then lastBullet once, then nothing', () => {
    const r = begun();
    const first = r.step(atIvo);
    expect(first.cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    expect(first.stage).toEqual([hiddenIvo, heldMara(SPOTS.blocker)]);
    expect(first.rules).toEqual({ pace: 0, sprint: false, armed: true, holdNight: true, sleep: false });
    expect(first.hud).toEqual({ objective: MARA_OBJECTIVE, gun: { bullets: 19, targets: [maraAt(SPOTS.blocker)] }, items: null });
    expect(first.uses).toEqual([putDownUse]);
    noSave(first);
    // Nothing follows by itself while she stands there: only her own lines.
    expect(r.step().cues).toEqual([maraSays(0)]);
    const hit = r.step(atIvo);
    expect(hit.cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    expect(hit.stage).toEqual([hiddenIvo, hiddenMara]);
    silent({ ...hit, cues: [] });
    noSave(hit);
    silent(r.step());
    silent(r.step(putDown, leaveAlone, atIvo, win));
    const last = r.step();
    expect(last.cues).toEqual([{ kind: 'lastBullet' }]);
    expect([last.rules, last.hud, last.uses]).toEqual([{}, {}, []]);
    for (let i = 0; i < 10; i++) expect(r.step(atIvo, putDown).cues).toEqual([]);
  });

  test('no use, prompt, objective or line of the beat offers it', () => {
    const offered = [
      BLOCK_OBJECTIVE, MARA_OBJECTIVE, ...MARA_LINES, FLIGHT_OBJECTIVE, DOOR_OBJECTIVE, OUT_OBJECTIVE, ...Object.values(PUT_DOWN), ...Object.values(LEAVE_ALONE),
    ];
    for (const text of offered) expect(text).not.toMatch(/\b(last|bullets?|yourself|end it)\b/i);
  });
});

// The review's table "The last bullet on the stolen-gun line" (SL-2), a test a row. The gun fires while it has a bullet;
// an emptied gun with no way on is caught (stage 7, Decision 14); and the one cue follows only with no way on at all.
describe('the last bullet, row by row', () => {
  /** In the block with one bullet left: nineteen shots wide of Ivo. */
  function lastInBlock(flags: Record<string, number> = WAY): Rig {
    const r = begun(flags);
    for (let i = 0; i < 19; i++) r.step(wide);
    return r;
  }

  /** At the door with `bullets` left and your own Husk standing: the rest fired at the sky. */
  function doorWith(bullets: number): Rig {
    const r = atDoor();
    for (let i = 18; i > bullets; i--) expect(r.step(sky).cues).toEqual([shotAt(L.you)]);
    return r;
  }

  test('block, it misses: caught, ending 9', () => {
    const r = lastInBlock();
    expect(r.step(wide).cues).toEqual([shotAt(SPOTS.you), { kind: 'ending', n: 9 }]);
  });

  test('block, it hits Ivo: the cut, and caught, ending 9, at a fire he is not at', () => {
    const r = lastInBlock();
    const o = r.step(atIvo);
    expect(o.cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }, gone(9, 'ivo')]);
    expect(o.stage).toEqual([hiddenIvo]);
    expect(r.step().cues).toEqual([]);
  });

  test('block, Ivo shot with bullets left and no way on: Mara is in your way; she shot with one left too, the silence, then the one cue', () => {
    const r = begun();
    for (let i = 0; i < 17; i++) r.step(wide);
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    expect(r.step().hud).toEqual({ objective: MARA_OBJECTIVE, gun: { bullets: 2, targets: [maraAt(SPOTS.blocker)] }, items: null });
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    silent(r.step());
    silent(r.step());
    expect(r.step().cues).toEqual([{ kind: 'lastBullet' }]);
  });

  test("Mara's block, the last bullet, hit or miss: caught, ending 9, never the one cue", () => {
    for (const [flags, last, shot] of [[{}, atIvo, ['ivo', 'mara']], [{}, wide, ['ivo']], [WAY, atMara, ['ivo', 'mara']], [WAY, pastMara, ['ivo']]] as const) {
      const r = begun(flags);
      for (let i = 0; i < 18; i++) r.step(wide);
      r.step(atIvo);
      const at = flags === WAY ? GATE.you : SPOTS.you;
      if (flags === WAY) toGate(r);
      r.step();
      expect(r.step(last).cues).toEqual([shotAt(at), ...(shot.length === 2 ? [{ kind: 'cut' }] : []), gone(9, ...shot)]);
      const all: StoryCue[] = [];
      for (let i = 0; i < 12; i++) all.push(...r.step(last, putDown).cues);
      expect(all).toEqual([]);
    }
  });

  test('flight: the gun is not up, and a shot spends nothing', () => {
    const r = begun(WAY);
    r.step(atIvo);
    const o = r.step(atIvo, wide, sky);
    expect(o.cues).toEqual([]);
    expect(o.rules.armed).toBeFalsy();
    expect(o.hud.gun).toBeNull();
    expect(o.hud.items).toBe('Bullets 19');
  });

  test('the door reached with one bullet: the gun is up, and that bullet frees your own Husk: ending 5', () => {
    const r = begun(WAY);
    for (let i = 0; i < 17; i++) r.step(wide);
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    shootMara(r);
    expect(r.step().hud.items).toBe('Bullets 1');
    const opened = r.step(win);
    expect(opened.cues).toEqual([{ kind: 'husks', stand: L.husks }, { kind: 'place', spot: L.you }]);
    expect(opened.rules.armed).toBe(true);
    expect(opened.hud).toEqual({
      objective: DOOR_OBJECTIVE, gun: { bullets: 1, targets: [{ kind: 'husk', id: 0, x: L.husks[0].x, z: L.husks[0].z, size: 1 }] }, items: null,
    });
    noSave(opened);
    r.at = L.you;
    const down = r.step(atOwn);
    expect(down.cues).toEqual(OWN_DOWN);
    expect(down.hud.gun?.bullets).toBe(0);
    expect(down.uses).toEqual([leaveUse]);
    expect(r.step(leaveAlone).cues).toEqual([gone(5, 'ivo', 'mara')]);
  });

  test('door, a miss leaves one with your own Husk standing: still the door, and the bullet fires', () => {
    const r = doorWith(1);
    const o = r.step();
    expect(o.cues).toEqual([]);
    expect(o.rules.armed).toBe(true);
    expect(o.hud.objective).toBe(DOOR_OBJECTIVE);
    expect(o.hud.gun?.bullets).toBe(1);
    expect(o.hud.gun?.targets).toHaveLength(1);
    // Nothing follows by itself, however long you stand there.
    for (let i = 0; i < 12; i++) expect(r.step().cues).toEqual([]);
    expect(r.step(atOwn).cues).toEqual(OWN_DOWN);
    expect(r.step(leaveAlone).cues).toEqual([gone(5, 'ivo', 'mara')]);
  });

  test('door, the last bullet misses with your own Husk standing: an empty gun and no way on is caught, ending 9, never the one cue', () => {
    const r = doorWith(1);
    expect(r.step(sky).cues).toEqual([shotAt(L.you), gone(9, 'ivo', 'mara')]);
    const all: StoryCue[] = [];
    for (let i = 0; i < 12; i++) all.push(...r.step(sky, leaveAlone).cues);
    expect(all).toEqual([]);
  });

  test('door, your own Husk down, then the gun emptied: "Walk out, alone" stays, ending 5', () => {
    const r = atDoor();
    r.step(atOwn);
    for (let i = 0; i < 17; i++) expect(r.step(sky).cues).toEqual([shotAt(L.you)]);
    const empty = r.step();
    expect(empty.hud.gun?.bullets).toBe(0);
    expect(empty.hud.objective).toBe(OUT_OBJECTIVE);
    expect(empty.uses).toEqual([leaveUse]);
    expect(r.step(sky).cues).toEqual([]);
    expect(r.step(leaveAlone).cues).toEqual([gone(5, 'ivo', 'mara')]);
  });
});

// A2: "you shoot whoever blocks you" (ending 5) and "you shoot people" (ending 6) are more than Ivo. Mara, who "guards
// the gun so fiercely" because "she never wants anyone to leave others behind again" (spec 6.4), is the second.
describe('Mara is the second in your way (A2)', () => {
  /** Ivo shot with the way known: the flight, at the box still. */
  function flight(): Rig {
    const r = begun(WAY);
    r.step(atIvo);
    return r;
  }

  test('her words: three short lines, hers by 6.4', () => {
    expect(MARA_OBJECTIVE).toBe('Mara is in your way.');
    expect(MARA_LINES).toEqual([
      "That's far enough.",
      "You'd walk out alone and leave every one of us behind. Not again. Not while I'm standing.",
      'Put it down. Come back to the fire.',
    ]);
  });

  test.each(DIRS)('she is in whichever gate you make for: %s', (d) => {
    const r = flight();
    // The yard is yours to cross: nothing until a gate is near.
    r.at = nearGate(d, 9);
    expect(r.step().cues).toEqual([]);
    r.at = nearGate(d);
    const spots = gateSpots(d);
    const met = r.step();
    expect(met.cues).toEqual([{ kind: 'cut' }, { kind: 'place', spot: spots.you }]);
    expect(met.stage).toEqual([hiddenIvo, heldMara(spots.blocker)]);
    expect(met.hud.gun?.targets).toEqual([maraAt(spots.blocker)]);
    expect(met.rules).toEqual(gateBlockRules);
    // A shot along the way you now face meets her.
    r.at = spots.you;
    expect(r.step({ kind: 'fire', yaw: spots.you.yaw, pitch: -0.1 }).cues).toEqual([maraSays(0), shotAt(spots.you), { kind: 'cut' }]);
  });

  test('she says her lines one after another, each when the last has been read, and then stands silent', () => {
    const r = flight();
    toGate(r);
    expect(r.step().cues).toEqual([maraSays(0)]);
    for (let i = 1; i < MARA_LINES.length; i++) {
      const wait = Math.ceil(readFor(MARA_LINES[i - 1]) + LINE_GAP);
      for (let k = 1; k < wait; k++) expect(r.step().cues, `before line ${i}`).toEqual([]);
      expect(r.step().cues).toEqual([maraSays(i)]);
    }
    for (let i = 0; i < 30; i++) expect(r.step().cues).toEqual([]);
    // The block is still hers: the gun up, and the two ways it ends.
    const o = r.step();
    expect(o.hud.objective).toBe(MARA_OBJECTIVE);
    expect(o.uses).toHaveLength(1);
  });

  test('ending 9: the gun put down before her, at a fire Ivo is not at; and she says no more', () => {
    const r = flight();
    toGate(r);
    r.step();
    const o = r.step(putDown);
    expect(o.cues).toEqual([gone(9, 'ivo')]);
    expect([o.rules, o.hud, o.uses]).toEqual([{}, {}, []]);
    // Let go of where she stands; Ivo stays gone.
    expect(o.stage).toEqual([hiddenIvo]);
    for (let i = 0; i < 12; i++) expect(r.step(putDown, atMara).cues).toEqual([]);
  });

  test('ending 9: the gun put down before her at the box, with no way on', () => {
    const r = begun();
    r.step(atIvo);
    expect(r.step(putDown).cues).toEqual([maraSays(0), gone(9, 'ivo')]);
  });

  test('shot, she says no more, and is in no later frame of the line: the flight, the door, and out', () => {
    const r = flight();
    toGate(r);
    expect(r.step(atMara).cues).toEqual([maraSays(0), shotAt(GATE.you), { kind: 'cut' }]);
    const stages: (readonly StageCall[])[] = [];
    const cues: StoryCue[] = [];
    const take = (o: Out): void => void (stages.push(o.stage), cues.push(...o.cues));
    for (let i = 0; i < 12; i++) take(r.step());
    take(r.step(win));
    r.at = L.you;
    take(r.step(atOwn));
    take(r.step(leaveAlone));
    for (let i = 0; i < 5; i++) take(r.step());
    for (const stage of stages) expect(stage).toEqual([hiddenIvo, hiddenMara]);
    expect(cues.filter((c) => c.kind === 'say' && c.who === 'mara')).toEqual([]);
    expect(cues[cues.length - 1]).toEqual(gone(5, 'ivo', 'mara'));
  });

  test('Ivo shot, a later block of Ivo never comes back: the only one in your way at the gate is Mara', () => {
    const r = flight();
    const met = toGate(r);
    expect(met.hud.gun?.targets.map((t) => t.kind === 'person' && t.id)).toEqual(['mara']);
    // A shot along the box's way meets nobody here.
    expect(r.step(atIvo).cues).toEqual([maraSays(0), shotAt(GATE.you)]);
  });
});

describe('the way down is a way on (stage 10)', () => {
  const PELL = { [mission(memoryId('pell'))]: 30 };
  const THIRTEEN: EndingsBook = { 13: { firstDay: 1, times: 1 } };
  const MOUTH = mouthAt(world);

  test('13 in the book and Pell remembering: both, or it is not known', () => {
    const people = newPeople();
    const known = (book: EndingsBook): boolean => wayDown({ book, people } as unknown as StoryCtx);
    expect(known(THIRTEEN)).toBe(false);
    setFlag(people, mission(memoryId('pell')), 30);
    expect(known(THIRTEEN)).toBe(true);
    expect(known({})).toBe(false);
  });

  test('with no way out but the way down known, Ivo shot is the flight, not the silence: the target is the mouth', () => {
    const r = begun(PELL, THIRTEEN);
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    const all: StoryCue[] = [];
    let flight = r.step();
    for (let i = 0; i < 6; i++) {
      all.push(...flight.cues);
      flight = r.step();
    }
    expect(all).toEqual([]);
    expect(flight.rules).toEqual({ holdNight: true, gatesHeld: true, exitLive: true, sleep: false });
    // The objective names the way you have, the one its target points at: not an exit door you have never found.
    expect(flight.hud).toEqual({ objective: MOUTH_FLIGHT, items: 'Bullets 19', gun: null, target: { x: MOUTH.x, z: MOUTH.z, label: 'The way down' } });
    expect(MOUTH_FLIGHT).toBe('Get to the way down, by the sealed zone.');
    expect(MOUTH_FLIGHT).not.toMatch(/exit|door/i);
    noSave(flight);
  });

  test('the way out known keeps the exit door as the target, whatever is known of the way down', () => {
    const r = begun({ ...WAY, ...PELL }, THIRTEEN);
    r.step(atIvo);
    const door = exitSites(world.exit).exit!;
    const hud = r.step().hud;
    expect(hud.target).toEqual({ x: door.x, z: door.z, label: 'The exit door' });
    expect(hud.objective).toBe(FLIGHT_OBJECTIVE);
    expect(FLIGHT_OBJECTIVE).toBe('Get to the exit door.');
  });

  test('below, the flight is for the heart, with no target', () => {
    const deep = newDeep();
    const r = begun(PELL, THIRTEEN, deep);
    r.step(atIvo);
    deep.below = true;
    expect(r.step().hud).toEqual({ objective: BELOW_FLIGHT, items: 'Bullets 19', gun: null });
    deep.below = false;
    expect(r.step().hud.objective).toBe(MOUTH_FLIGHT);
  });

  test('Pell alone is no way on: without 13 in the book there is nothing below to go to, and Mara is in your way at once', () => {
    const r = begun(PELL);
    r.step(atIvo);
    expect(r.step().hud.objective).toBe(MARA_OBJECTIVE);
    r.step(atIvo);
    silent(r.step());
  });

  test('the new objectives offer nothing of ending 6', () => {
    for (const text of [BELOW_FLIGHT, MOUTH_FLIGHT, FOLLOW_OBJECTIVE]) expect(text).not.toMatch(/\b(last|bullets?|yourself|end it)\b/i);
  });
});

// SL-3: the endings table's own road to ending 7 ("you follow a Husk home to the first root and shoot it", needs 9 and
// 13). With 13 in the book a Husk followed home leaves its hole open (beats/home), so that is a way on before the exit is
// found and before Pell remembers.
describe('a Husk followed home is a way on (SL-3)', () => {
  const THIRTEEN: EndingsBook = { 13: { firstDay: 1, times: 1 } };
  const HELD: TimePoint = { day: 31, phase: 'night', t: CONFIG.FINAL.holdAt };
  const aHusk: HuskView = { id: 3, x: 200, z: 200, mode: 'patrol' };

  /** Ivo shot with only 13 in the book: the flight, out in the maze. */
  function onTheRoad(deep: DeepState = newDeep()): Rig {
    const r = begun({}, THIRTEEN, deep);
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    return r;
  }

  test('13 alone: Ivo shot is the flight, not the silence, and the objective says to follow a Husk home', () => {
    const deep = newDeep();
    const r = onTheRoad(deep);
    const all: StoryCue[] = [];
    let flight = r.step();
    for (let i = 0; i < 12; i++) {
      all.push(...flight.cues);
      flight = r.step();
    }
    expect(all).toEqual([]);
    expect(flight.rules).toEqual({ holdNight: true, gatesHeld: true, exitLive: true, sleep: false });
    expect(flight.hud).toEqual({ objective: FOLLOW_OBJECTIVE, items: 'Bullets 19', gun: null });
    expect(FOLLOW_OBJECTIVE).toBe('Follow a Husk home.');
    noSave(flight);
    // The home beat is told: the Husks keep walking home at this held night's mark.
    expect(deep.followHeld).toBe(true);
  });

  test('with the way out or the way down known too, the objective and target are theirs, and the hold stops the Husks as ever', () => {
    // Each names the way you have (s10-t7): the exit door, or the way down by the sealed zone.
    const ways: [Record<string, number>, string][] = [[WAY, FLIGHT_OBJECTIVE], [{ [mission(memoryId('pell'))]: 30 }, MOUTH_FLIGHT]];
    for (const [flags, objective] of ways) {
      const deep = newDeep();
      const r = begun(flags, THIRTEEN, deep);
      r.step(atIvo);
      const o = r.step();
      expect(o.hud.objective).toBe(objective);
      expect(o.hud.target).toBeDefined();
      expect(deep.followHeld).toBe(false);
    }
  });

  test('below, after the hole, the flight is for the heart', () => {
    const deep = newDeep();
    const r = onTheRoad(deep);
    deep.below = true;
    expect(r.step().hud).toEqual({ objective: BELOW_FLIGHT, items: 'Bullets 19', gun: null });
  });

  test('the road stays open through the day, the dusk, the night and its hold, while a Husk is out', () => {
    const r = onTheRoad();
    for (const tp of [{ day: 31, phase: 'dusk', t: 30 }, { day: 31, phase: 'night', t: 5 }, { day: 31, phase: 'night', t: 120 }] as TimePoint[]) {
      r.tp = tp;
      for (let i = 0; i < 12; i++) expect(r.step().hud.objective).toBe(FOLLOW_OBJECTIVE);
    }
    r.tp = HELD;
    r.husks = [aHusk];
    for (let i = 0; i < 30; i++) expect(r.step().hud.objective).toBe(FOLLOW_OBJECTIVE);
  });

  /** On the road, in the base and away from the box and from every gate, the held night's last Husk gone home un-followed: the road about to shut. */
  function roadShutting(): Rig {
    const r = onTheRoad();
    r.at = nearGate('E', 20);
    r.tp = HELD;
    r.husks = [aHusk];
    r.step();
    r.husks = [];
    // Short of it, the flight goes on: a Husk that sank with you close takes a moment to leave its hole.
    for (let i = 0; i < ROAD_SHUT_AFTER - 1; i++) expect(r.step().hud.objective).toBe(FOLLOW_OBJECTIVE);
    return r;
  }

  test('held, with the last Husk gone home and no hole: after ROAD_SHUT_AFTER s there is no way on, and Mara, not met yet, is in your way where Ivo stood; she shot too, the one cue follows the silence (NF-1)', () => {
    expect(ROAD_SHUT_AFTER).toBe(5);
    const r = roadShutting();
    // The road is shut, and one shot is never the end of it: a cut, and you stand by the box again with her in your way.
    const shut = r.step();
    expect(shut.cues).toEqual([{ kind: 'cut' }, { kind: 'place', spot: SPOTS.you }]);
    r.at = SPOTS.you;
    expect(shut.stage).toEqual([hiddenIvo, heldMara(SPOTS.blocker)]);
    expect(shut.rules).toEqual({ pace: 0, sprint: false, armed: true, holdNight: true, sleep: false });
    expect(shut.hud).toEqual({ objective: MARA_OBJECTIVE, gun: { bullets: 19, targets: [maraAt(SPOTS.blocker)] }, items: null });
    expect(shut.uses).toEqual([putDownUse]);
    noSave(shut);
    // Her block never ends by itself, and nothing comes of it but her own lines.
    expect(r.step().cues).toEqual([maraSays(0)]);
    for (let i = 0; i < 40; i++) {
      const o = r.step();
      expect(o.hud.objective).toBe(MARA_OBJECTIVE);
      expect(o.cues.filter((c) => c.kind !== 'say')).toEqual([]);
    }
    const hit = r.step(atIvo);
    expect(hit.cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    expect(hit.stage).toEqual([hiddenIvo, hiddenMara]);
    silent({ ...hit, cues: [] });
    noSave(hit);
    silent(r.step());
    silent(r.step(atIvo, putDown, leaveAlone, win));
    expect(r.step().cues).toEqual([{ kind: 'lastBullet' }]);
    expect(r.step().cues).toEqual([]);
  });

  test('the road shut and Mara in your way: the gun put down is caught, ending 9, as in any block (NF-1)', () => {
    const r = roadShutting();
    r.step();
    r.at = SPOTS.you;
    expect(r.step(putDown).cues).toEqual([maraSays(0), gone(9, 'ivo')]);
    expect(r.step().cues).toEqual([]);
  });

  test('a hole left open, or being below, keeps the road open with no Husk out; and the count starts again after it, to Mara in your way', () => {
    const deep = newDeep();
    const r = onTheRoad(deep);
    r.tp = HELD;
    for (let i = 0; i < ROAD_SHUT_AFTER - 1; i++) r.step();
    deep.sunk = { x: 0, z: 0, left: 20 };
    for (let i = 0; i < 20; i++) expect(r.step().hud.objective).toBe(FOLLOW_OBJECTIVE);
    deep.sunk = null;
    deep.below = true;
    for (let i = 0; i < 20; i++) expect(r.step().hud.objective).toBe(BELOW_FLIGHT);
    // Up again with nothing left to follow: the whole wait once more, then the silence.
    deep.below = false;
    for (let i = 0; i < ROAD_SHUT_AFTER - 1; i++) expect(r.step().hud.objective).toBe(FOLLOW_OBJECTIVE);
    expect(r.step().cues).toEqual([{ kind: 'cut' }, { kind: 'place', spot: SPOTS.you }]);
  });

  test('another way on never shuts: with the way out known, a held night with no Husk out is still the flight', () => {
    const r = begun(WAY, THIRTEEN);
    r.step(atIvo);
    r.tp = HELD;
    for (let i = 0; i < 30; i++) expect(r.step().hud.objective).toBe(FLIGHT_OBJECTIVE);
  });

  test('Ivo shot when the road is already shut (the block stood into a held night, and every Husk went home): no way on, so Mara at once, and then the silence', () => {
    const r = begun({}, THIRTEEN);
    r.tp = HELD;
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    expect(r.step().hud.objective).toBe(MARA_OBJECTIVE);
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    silent(r.step());
  });

  test('the road shut while Mara stood in the gate: she shot, there is no way on, and the one cue follows the silence', () => {
    const r = onTheRoad();
    toGate(r);
    r.tp = HELD;
    for (let i = 0; i < 40; i++) expect(r.step().hud.objective).toBe(MARA_OBJECTIVE); // her block never ends by itself
    const hit = r.step(atMara);
    expect(hit.cues).toEqual([shotAt(GATE.you), { kind: 'cut' }]);
    silent({ ...hit, cues: [] });
    silent(r.step());
    silent(r.step());
    expect(r.step().cues).toEqual([{ kind: 'lastBullet' }]);
  });
});

describe('the copy', () => {
  /**
   * Stage 7's files that could name ending 6's subject, comments included: the line and its beat, the keypad's rules, beat,
   * scenes, panel and prompt, the last bullet's sequence and the fade it runs on, and the run that wires them. Every one
   * is on the branch now, so none is skipped.
   */
  const FILES = [
    'src/story/gunLine.ts', 'src/story/keypad.ts', 'src/story/falseName.ts',
    'src/story/beats/gunBox.ts', 'src/story/beats/gunLine.ts', 'src/story/beats/falseName.ts', 'src/story/beats/box.ts', 'src/story/scenes/gun.ts',
    'src/game/lastBullet.ts', 'src/game/keypadPrompt.ts', 'src/game/story.ts', 'src/game/storyHost.ts', 'src/game/Game.ts',
    'src/ui/boxKeypad.ts', 'src/ui/overlays.ts', 'src/ui/styles/13-name-end.css',
  ];
  /** The one place that names it (spec 10.6): the content notice, its words and its seen key. */
  const NOTICE = ['src/ui/contentNotice.ts', 'src/core/notice.ts'];
  const SUBJECT = /\b(suicid\w*|self[- ]?(harm|shot|inflicted)|(shoots?|shot|kills?|killed|turns? the gun on)\s+(yourself|myself|himself|herself|themselves))\b/i;
  /** What a text could offer it with: a choice, a prompt or a line about the last bullet. */
  const OFFER = /\b(last bullet|one bullet left|end it|for yourself|on yourself|at yourself)\b/i;

  /** Every file under `dir`, by its path from the repo's root. */
  const filesUnder = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

  test('ending 6 is never named: only "ending 6" and "never shown" (Review Focus 4)', () => {
    for (const f of [...FILES, ...NOTICE]) expect(existsSync(f), f).toBe(true);
    for (const f of FILES) expect(readFileSync(f, 'utf8'), f).not.toMatch(SUBJECT);
  });

  test('the whole game besides: no source file names it but the content notice, which does', () => {
    const sources = filesUnder('src').filter((f) => /\.(ts|css|html|json)$/.test(f));
    expect(sources.length).toBeGreaterThan(200);
    expect(sources).toEqual(expect.arrayContaining([...FILES, ...NOTICE]));
    const naming = [...sources, 'index.html'].filter((f) => SUBJECT.test(readFileSync(f, 'utf8')));
    expect(naming.sort()).toEqual([...NOTICE].sort());
  });

  test('no text the player reads offers it: no prompt, verb, toast, objective, subtitle or button of the line, the keypad or the box', () => {
    const read = [
      BLOCK_OBJECTIVE, MARA_OBJECTIVE, ...MARA_LINES, FLIGHT_OBJECTIVE, MOUTH_FLIGHT, BELOW_FLIGHT, FOLLOW_OBJECTIVE, DOOR_OBJECTIVE, OUT_OBJECTIVE,
      ...Object.values(PUT_DOWN), ...Object.values(LEAVE_ALONE),
      KEY_PROMPT, KEY_VERB, SHUT_TOAST, SELF_TALK, KEYPAD_TITLE, KEYPAD_HINT, KEY_IT, STEP_AWAY, BACK,
      ...Object.values(GUN_SCENES).flatMap((s) => s!.lines.map((l) => l.text)),
    ];
    expect(read.length).toBeGreaterThan(18);
    for (const text of read) {
      expect(text).not.toMatch(SUBJECT);
      expect(text).not.toMatch(OFFER);
    }
  });
});
