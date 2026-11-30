import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { worldToCell } from '../../src/core/grid';
import type { TimePoint } from '../../src/core/clock';
import type { RunState } from '../../src/core/rules';
import { isYard } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { newPeople, setFlag } from '../../src/people/state';
import type { HuskView, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../../src/story/beat';
import { YOU_FREE } from '../../src/story/beats/exit';
import {
  BELOW_FLIGHT, BLOCK_OBJECTIVE, DOOR_OBJECTIVE, FLIGHT_OBJECTIVE, FOLLOW_OBJECTIVE, LEAVE_ALONE, OUT_OBJECTIVE, PUT_DOWN, ROAD_SHUT_AFTER,
  gunLineBeat, wayDown,
} from '../../src/story/beats/gunLine';
import type { EndingsBook } from '../../src/story/book';
import { mouthAt } from '../../src/story/burrow';
import { newDeep, type DeepState } from '../../src/story/deep';
import { exitSites, standLayout } from '../../src/story/exitStand';
import { blockSpots, blockTargets, newGunLine } from '../../src/story/gunLine';
import { memoryId, mission } from '../../src/story/ids';
import { KEY_PROMPT, KEY_VERB, SELF_TALK, SHUT_TOAST } from '../../src/story/keypad';
import { GUN_SCENES } from '../../src/story/scenes/gun';
import { newStory } from '../../src/story/state';
import { BACK, KEYPAD_HINT, KEYPAD_TITLE, KEY_IT, STEP_AWAY } from '../../src/ui/boxKeypad';

// The stolen-gun line end to end (stage 7, Task 5; Review Focus 3 and 4): the block, the flight, the door, and the three
// ways it ends. Ending 6 is only ever one cue, after a silence: nothing is said, shown or offered on the way to it.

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
const hiddenIvo: StageCall = { id: 'ivo', role: { kind: 'hidden' } };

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

/** At the door with 19 bullets: Ivo shot with the way known, and the panel won. */
function atDoor(): Rig {
  const r = begun(WAY);
  r.step(atIvo);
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

describe('ending 5: Ivo shot, the run for the door, your own Husk down, and out alone', () => {
  test('end to end', () => {
    const r = begun(WAY);
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);

    const flight = r.step();
    expect(flight.cues).toEqual([]);
    expect(flight.rules).toEqual({ holdNight: true, gatesHeld: true, exitLive: true, sleep: false });
    expect(flight.rules.armed).toBeFalsy();
    expect(flight.stage).toEqual([hiddenIvo]);
    const door = exitSites(world.exit).exit!;
    expect(flight.hud).toEqual({ objective: FLIGHT_OBJECTIVE, items: 'Bullets 19', gun: null, target: { x: door.x, z: door.z, label: 'The exit door' } });
    expect(flight.uses).toEqual([]);
    expect(flight.props).toEqual([]);
    noSave(flight);
    // A shot or a use on the run does nothing: the gun is not up.
    expect(r.step(atIvo, putDown, leaveAlone).cues).toEqual([]);

    const opened = r.step(win);
    expect(opened.cues).toEqual([{ kind: 'husks', stand: L.husks }, { kind: 'place', spot: L.you }]);
    const beyond = exitSites(world.exit).beyond!;
    expect(opened.props).toEqual([{ id: 'beyond', state: 'on', x: beyond.x, z: beyond.z, yaw: beyond.yaw }]);
    expect(opened.rules).toEqual({ pace: 0, sprint: false, armed: true, holdNight: true, gatesHeld: true, sleep: false });
    expect(opened.hud).toEqual({
      objective: DOOR_OBJECTIVE, gun: { bullets: 19, targets: [{ kind: 'husk', id: 0, x: L.husks[0].x, z: L.husks[0].z, size: 1 }] }, items: null,
    });
    expect(opened.uses).toEqual([]);
    expect(opened.stage).toEqual([hiddenIvo]);
    noSave(opened);
    r.at = L.you;

    const down = r.step(atOwn);
    expect(down.cues).toEqual([shotAt(L.you), { kind: 'huskDown', id: 0 }, { kind: 'toast', text: YOU_FREE }]);
    expect(down.hud).toEqual({ objective: OUT_OBJECTIVE, gun: { bullets: 18, targets: [] }, items: null });
    expect(down.uses).toEqual([leaveUse]);
    noSave(down);

    const out = r.step(leaveAlone);
    expect(out.cues).toEqual([{ kind: 'ending', n: 5 }]);
    expect(out.uses).toEqual([]);
    expect(out.stage).toEqual([hiddenIvo]);
    expect(r.step(leaveAlone, atOwn, win).cues).toEqual([]);
  });

  test('walking out is not offered, and does nothing, while your own Husk stands', () => {
    const r = atDoor();
    const o = r.step(leaveAlone);
    expect(o.cues).toEqual([]);
    expect(o.uses).toEqual([]);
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
  test('Ivo shot with no way out: 3 s of nothing, then lastBullet once, then nothing', () => {
    const r = begun();
    const hit = r.step(atIvo);
    expect(hit.cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    expect(hit.stage).toEqual([hiddenIvo]);
    silent({ ...hit, cues: [] });
    noSave(hit);
    silent(r.step());
    silent(r.step(putDown, leaveAlone, atIvo, win));
    const last = r.step();
    expect(last.cues).toEqual([{ kind: 'lastBullet' }]);
    expect([last.rules, last.hud, last.uses]).toEqual([{}, {}, []]);
    for (let i = 0; i < 10; i++) expect(r.step(atIvo, putDown).cues).toEqual([]);
  });

  test('no use, prompt or objective of the beat offers it', () => {
    const offered = [BLOCK_OBJECTIVE, FLIGHT_OBJECTIVE, DOOR_OBJECTIVE, OUT_OBJECTIVE, ...Object.values(PUT_DOWN), ...Object.values(LEAVE_ALONE)];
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
    for (let i = 19; i > bullets; i--) expect(r.step(sky).cues).toEqual([shotAt(L.you)]);
    return r;
  }

  test('block, it misses: caught, ending 9', () => {
    const r = lastInBlock();
    expect(r.step(wide).cues).toEqual([shotAt(SPOTS.you), { kind: 'ending', n: 9 }]);
  });

  test('block, it hits Ivo: the cut, and caught, ending 9', () => {
    const r = lastInBlock();
    const o = r.step(atIvo);
    expect(o.cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }, { kind: 'ending', n: 9 }]);
    expect(o.stage).toEqual([hiddenIvo]);
    expect(r.step().cues).toEqual([]);
  });

  test('block, Ivo shot with bullets left and no way on: the silence, then the one cue', () => {
    const r = begun();
    for (let i = 0; i < 18; i++) r.step(wide);
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    silent(r.step());
    silent(r.step());
    expect(r.step().cues).toEqual([{ kind: 'lastBullet' }]);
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
    for (let i = 0; i < 18; i++) r.step(wide);
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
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
    expect(down.cues).toEqual([shotAt(L.you), { kind: 'huskDown', id: 0 }, { kind: 'toast', text: YOU_FREE }]);
    expect(down.hud.gun?.bullets).toBe(0);
    expect(down.uses).toEqual([leaveUse]);
    expect(r.step(leaveAlone).cues).toEqual([{ kind: 'ending', n: 5 }]);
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
    expect(r.step(atOwn).cues).toEqual([shotAt(L.you), { kind: 'huskDown', id: 0 }, { kind: 'toast', text: YOU_FREE }]);
    expect(r.step(leaveAlone).cues).toEqual([{ kind: 'ending', n: 5 }]);
  });

  test('door, the last bullet misses with your own Husk standing: an empty gun and no way on is caught, ending 9, never the one cue', () => {
    const r = doorWith(1);
    expect(r.step(sky).cues).toEqual([shotAt(L.you), { kind: 'ending', n: 9 }]);
    const all: StoryCue[] = [];
    for (let i = 0; i < 12; i++) all.push(...r.step(sky, leaveAlone).cues);
    expect(all).toEqual([]);
  });

  test('door, your own Husk down, then the gun emptied: "Walk out, alone" stays, ending 5', () => {
    const r = atDoor();
    r.step(atOwn);
    for (let i = 0; i < 18; i++) expect(r.step(sky).cues).toEqual([shotAt(L.you)]);
    const empty = r.step();
    expect(empty.hud.gun?.bullets).toBe(0);
    expect(empty.hud.objective).toBe(OUT_OBJECTIVE);
    expect(empty.uses).toEqual([leaveUse]);
    expect(r.step(sky).cues).toEqual([]);
    expect(r.step(leaveAlone).cues).toEqual([{ kind: 'ending', n: 5 }]);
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
    expect(flight.hud).toEqual({ objective: FLIGHT_OBJECTIVE, items: 'Bullets 19', gun: null, target: { x: MOUTH.x, z: MOUTH.z, label: 'The way down' } });
    noSave(flight);
  });

  test('the way out known keeps the exit door as the target, whatever is known of the way down', () => {
    const r = begun({ ...WAY, ...PELL }, THIRTEEN);
    r.step(atIvo);
    const door = exitSites(world.exit).exit!;
    expect(r.step().hud.target).toEqual({ x: door.x, z: door.z, label: 'The exit door' });
  });

  test('below, the flight is for the heart, with no target', () => {
    const deep = newDeep();
    const r = begun(PELL, THIRTEEN, deep);
    r.step(atIvo);
    deep.below = true;
    expect(r.step().hud).toEqual({ objective: BELOW_FLIGHT, items: 'Bullets 19', gun: null });
    deep.below = false;
    expect(r.step().hud.objective).toBe(FLIGHT_OBJECTIVE);
  });

  test('Pell alone is no way on: without 13 in the book there is nothing below to go to', () => {
    const r = begun(PELL);
    r.step(atIvo);
    silent(r.step());
  });

  test('the new objectives offer nothing of ending 6', () => {
    for (const text of [BELOW_FLIGHT, FOLLOW_OBJECTIVE]) expect(text).not.toMatch(/\b(last|bullets?|yourself|end it)\b/i);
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
    for (const flags of [WAY, { [mission(memoryId('pell'))]: 30 }]) {
      const deep = newDeep();
      const r = begun(flags, THIRTEEN, deep);
      r.step(atIvo);
      const o = r.step();
      expect(o.hud.objective).toBe(FLIGHT_OBJECTIVE);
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

  test('held, with the last Husk gone home and no hole: after ROAD_SHUT_AFTER s there is no way on, and the one cue follows the silence', () => {
    expect(ROAD_SHUT_AFTER).toBe(5);
    const r = onTheRoad();
    r.tp = HELD;
    r.husks = [aHusk];
    r.step();
    r.husks = [];
    // Short of it, the flight goes on: a Husk that sank with you close takes a moment to leave its hole.
    for (let i = 0; i < ROAD_SHUT_AFTER - 1; i++) expect(r.step().hud.objective).toBe(FOLLOW_OBJECTIVE);
    const shut = r.step();
    silent(shut);
    noSave(shut);
    silent(r.step());
    silent(r.step(atIvo, putDown, leaveAlone, win));
    expect(r.step().cues).toEqual([{ kind: 'lastBullet' }]);
    expect(r.step().cues).toEqual([]);
  });

  test('a hole left open, or being below, keeps the road open with no Husk out; and the count starts again after it', () => {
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
    silent(r.step());
  });

  test('another way on never shuts: with the way out known, a held night with no Husk out is still the flight', () => {
    const r = begun(WAY, THIRTEEN);
    r.step(atIvo);
    r.tp = HELD;
    for (let i = 0; i < 30; i++) expect(r.step().hud.objective).toBe(FLIGHT_OBJECTIVE);
  });

  test('Ivo shot when the road is already shut (the block stood into a held night, and every Husk went home): no way on', () => {
    const r = begun({}, THIRTEEN);
    r.tp = HELD;
    expect(r.step(atIvo).cues).toEqual([shotAt(SPOTS.you), { kind: 'cut' }]);
    silent(r.step());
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
      BLOCK_OBJECTIVE, FLIGHT_OBJECTIVE, DOOR_OBJECTIVE, OUT_OBJECTIVE, ...Object.values(PUT_DOWN), ...Object.values(LEAVE_ALONE),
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
