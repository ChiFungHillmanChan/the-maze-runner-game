import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase, TimePoint } from '../../src/core/clock';
import { CELL_COUNT, EDGE_COUNT, YARD_CENTRE, cellCenter, type Walls } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { loadSlot, saveSlot, type KV } from '../../src/core/save';
import { wallsAt } from '../../src/core/timeline';
import { createWorld, type World } from '../../src/core/world';
import { dawnSave } from '../../src/game/runFlow';
import { CAST, type NpcId } from '../../src/people/cast';
import { becomeRunner, newRunner } from '../../src/people/runner';
import type { NpcPose } from '../../src/people/routine';
import { CHART_BOARD, COURSE } from '../../src/people/runnerPlaces';
import type { TestEvent } from '../../src/people/runnerTest';
import { SPECIALS, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput, StoryPlayer } from '../../src/story/beat';
import { makeAct1Beats } from '../../src/story/beats/act1';
import { missionStatus } from '../../src/story/missions';
import { runBeats } from '../../src/story/beats';
import { F, GATE_PAIRS, GATE_SCENES, mission, type MissionId, type SceneId } from '../../src/story/ids';
import { firstRunRoute, firstRunSeconds, gateLines, gatesShutIn, insideGate } from '../../src/story/sites';
import { newStory } from '../../src/story/state';

// Act 1's beats: the first night, your place, the gate blocks, the runner test's story, your name and the first run.

const T = CONFIG.RUNNER_TEST;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const tpAt = (day: number, phase: Phase, t: number): TimePoint => ({ day, phase, t });
const pass = (seconds = 25): StoryInput => ({ kind: 'test', e: { kind: 'pass', seconds } });
const sceneDone = (id: SceneId): StoryInput => ({ kind: 'sceneDone', id, skipped: false });

const worlds = new Map<number, World>();
const worldOf = (seed: number): World => {
  let w = worlds.get(seed);
  if (!w) worlds.set(seed, (w = createWorld(seed)));
  return w;
};

/** One run of the beats: the people, the runner block and the story they act on, stepped frame by frame. */
class Rig {
  readonly beats = makeAct1Beats();
  readonly runner = newRunner();
  readonly story = newStory();
  talking: NpcId | null = null;
  poses: NpcPose[] = [];
  player: StoryPlayer = { x: COURSE.post.x, z: COURSE.post.z, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true };
  tp: TimePoint = tpAt(1, 'day', 100);
  /** The walls the beats see, in place of the clock's (`wallsAt`) when set. */
  walls: Walls | null = null;
  last: ReturnType<typeof runBeats> | null = null;

  constructor(readonly seed = 1, readonly people: PeopleState = livePeople(newPeople())) {}

  get flags(): Record<string, number> { return this.people.story.flags; }

  done(...ids: MissionId[]): this {
    for (const id of ids) setFlag(this.people, mission(id), 1);
    return this;
  }

  at(day: number, phase: Phase, t: number): this {
    this.tp = tpAt(day, phase, t);
    return this;
  }

  moveTo(x: number, z: number, inBase = this.player.inBase): this {
    this.player = { ...this.player, x, z, inBase };
    return this;
  }

  step(...inputs: StoryInput[]): StoryCue[] {
    const world = worldOf(this.seed);
    const c: StoryCtx = {
      seed: this.seed, world, tp: this.tp, dt: 1 / 60, people: this.people, runner: this.runner,
      zone: null, story: this.story, run: {} as StoryCtx['run'], walls: this.walls ?? wallsAt(world, this.tp, { coreDoorOpen: false }),
      player: this.player, poses: this.poses, husks: [], seenBy: () => false, talking: this.talking, book: {},
    };
    this.last = runBeats(this.beats, c, inputs);
    return this.last.cues;
  }

  scenes(cues: readonly StoryCue[]): string[] {
    return cues.flatMap((c) => (c.kind === 'scene' ? [c.id] : []));
  }
}

/** A step across gate `i`'s trigger line, heading out, from a frame inside it. */
function crossGate(rig: Rig, i: number): StoryCue[] {
  const g = gateLines()[i];
  rig.moveTo(g.x - g.out.x * 0.1, g.z - g.out.z * 0.1, true);
  rig.step();
  rig.moveTo(g.x + g.out.x * 0.1, g.z + g.out.z * 0.1, true);
  return rig.step();
}

describe('the first night', () => {
  test('plays once, on night 1 only, and its end is the night survived', () => {
    const rig = new Rig().done('trailer');
    rig.at(1, 'night', CONFIG.NIGHTS.riseAt - 1);
    expect(rig.scenes(rig.step())).toEqual([]);
    rig.at(1, 'night', CONFIG.NIGHTS.riseAt);
    expect(rig.scenes(rig.step())).toEqual(['firstNight']);
    expect(rig.scenes(rig.step())).toEqual([]);
    expect(rig.flags[mission('night1')]).toBeUndefined();
    rig.step(sceneDone('firstNight'));
    expect(rig.flags[mission('night1')]).toBe(1);

    const later = new Rig().done('trailer').at(2, 'night', CONFIG.NIGHTS.riseAt + 5);
    expect(later.scenes(later.step())).toEqual([]);
    const day = new Rig().done('trailer').at(1, 'day', 200);
    expect(day.scenes(day.step())).toEqual([]);
  });
});

describe('earn your place', () => {
  const partners = CAST.map((d) => d.id).filter((id) => id !== 'rook');

  test('three duty partners complete place; two do not', () => {
    const rig = new Rig().done('trailer', 'arrival');
    setFlag(rig.people, `duty.${partners[0]}`, 2);
    setFlag(rig.people, `duty.${partners[1]}`, 2);
    rig.step();
    expect(rig.flags[mission('place')]).toBeUndefined();
    setFlag(rig.people, `duty.${partners[2]}`, 3);
    rig.at(3, 'day', 100).step();
    expect(rig.flags[mission('place')]).toBe(3);
  });

  test('the guide points by day at the nearest partner not yet worked beside, in the Yard, saying who, what and how many', () => {
    const mid = cellCenter(YARD_CENTRE);
    const at = (id: NpcId, dx: number, onStage = true): NpcPose =>
      ({ id, x: mid.x + dx, z: mid.z, yaw: 0, onStage }) as unknown as NpcPose;
    const rig = new Rig().done('trailer', 'arrival').moveTo(mid.x, mid.z, true).at(1, 'day', 400);
    setFlag(rig.people, 'duty.bram', 1);
    rig.poses = [at('bram', 2), at('fen', 4, false), at('tamsin', 10), at('juno', 20)];
    rig.step();
    expect(rig.last!.hud.target).toMatchObject({
      x: mid.x + 10, z: mid.z, label: 'Tamsin', mission: 'place', step: 'Work beside Tamsin: cook at the cookhouse (1 / 3 people)',
    });
    setFlag(rig.people, 'duty.tamsin', 1);
    rig.step();
    expect(rig.last!.hud.target).toMatchObject({ label: 'Juno', step: 'Work beside Juno: pick herbs or bandage at the healer (2 / 3 people)' });
    rig.at(1, 'night', 20).step();
    expect(rig.last!.hud.target).toBeUndefined(); // by night, no one to work beside
    rig.at(2, 'day', 100);
    rig.poses = [at('bram', 2)];
    rig.step();
    expect(rig.last!.hud.target).toBeUndefined(); // nobody left to work beside is about
  });

  test('the same partner twice, and a flag that is no partner, count for nothing', () => {
    const rig = new Rig().done('trailer', 'arrival');
    setFlag(rig.people, `duty.${partners[0]}`, 2);
    setFlag(rig.people, `duty.${partners[0]}`, 3);
    setFlag(rig.people, 'duty.nobody', 3);
    setFlag(rig.people, `duty.${partners[1]}`, 3);
    rig.step();
    expect(rig.flags[mission('place')]).toBeUndefined();
  });
});

describe('the gate blocks', () => {
  /** The trust a person has with the newcomer, lifted clear of the floor so a drop shows. */
  function lifted(rig: Rig): void {
    for (const id of Object.keys(rig.people.trust)) rig.people.trust[id as NpcId] = 50;
  }

  test('the gate scenes take turns and cost rule trust once a day each', () => {
    const rig = new Rig().done('trailer', 'arrival').at(2, 'day', 200);
    lifted(rig);
    const seen: string[] = [];
    for (let k = 0; k < GATE_SCENES.length; k++) {
      const cues = crossGate(rig, k);
      const scene = cues.find((c) => c.kind === 'scene');
      expect(scene).toMatchObject({ kind: 'scene', id: GATE_SCENES[k] });
      seen.push(GATE_SCENES[k]);
      // Nothing else is crossed while the scene waits to play.
      expect(rig.scenes(crossGate(rig, (k + 1) % 4))).toEqual([]);
      const done = rig.step(sceneDone(GATE_SCENES[k]));
      expect(done).toEqual([{ kind: 'place', spot: insideGate(gateLines()[k], CONFIG.GATES.placeIn) }]);
    }
    expect(seen).toEqual([...GATE_SCENES]);
    expect(rig.story.gateBlocks).toBe(4);
    // Rook is in two pairs, yet loses the rule's trust only once that day; everyone else in a pair once.
    const rule = CONFIG.TRUST.rule;
    for (const id of new Set(GATE_PAIRS.flat())) expect(rig.people.trust[id], id).toBe(50 + rule);
    expect(GATE_PAIRS.flat().filter((id) => id === 'rook')).toHaveLength(2);
    // The next day each is charged again.
    rig.at(3, 'day', 200);
    crossGate(rig, 0);
    expect(rig.people.trust.rook).toBe(50 + 2 * rule);
    expect(rig.people.trust.bram).toBe(50 + 2 * rule);
    expect(rig.story.gateBlocks).toBe(5);
    // The once a day is applyTrust's own: a block writes no flag of its own into the save.
    expect(Object.keys(rig.flags).filter((f) => f.startsWith('block.'))).toEqual([]);
  });

  test("a save holding an older build's block.* flags still loads and plays: the flags are ignored", () => {
    // An older build marked each gate block's charge with `block.<npc>`, the day it was made. Such a save loads through
    // the real save code with the flags as they were, and they change nothing: today's charge is still made, once.
    const old = livePeople(newPeople());
    const pair = GATE_PAIRS[0];
    for (const id of new Set(GATE_PAIRS.flat())) setFlag(old, `block.${id}`, 2);
    const store = new Map<string, string>();
    const kv: KV = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) };
    const save = dawnSave(1, 1, newRun(), { x: 0, z: 0, yaw: 0 }, new Array<number>(CELL_COUNT).fill(-1), old, newRunner(), newStory());
    expect(saveSlot(kv, 3, save, [])).toBe(true);
    const back = loadSlot(kv, 3)!;
    expect(back.people.story.flags[`block.${pair[0]}`]).toBe(2);
    const rig = new Rig(1, livePeople(back.people)).done('trailer', 'arrival').at(2, 'day', 200);
    lifted(rig);
    expect(rig.scenes(crossGate(rig, 0))).toEqual([GATE_SCENES[0]]);
    for (const id of pair) expect(rig.people.trust[id], id).toBe(50 + CONFIG.TRUST.rule);
    rig.step(sceneDone(GATE_SCENES[0]));
    expect(rig.story.gateBlocks).toBe(1);
    // Nothing new is written beside them, and they stand as loaded.
    const blocks = Object.entries(rig.flags).filter(([f]) => f.startsWith('block.'));
    expect(blocks.map(([f]) => f).sort()).toEqual([...new Set(GATE_PAIRS.flat())].map((id) => `block.${id}`).sort());
    expect(blocks.every(([, d]) => d === 2)).toBe(true);
  });

  test('a rule charge that stands at a special\'s level toasts the special it unlocks, once', () => {
    const rig = new Rig().done('trailer', 'arrival').at(2, 'day', 200);
    lifted(rig);
    // Tamsin and Ewan hold gate 3. Ewan's sharpening is a live special at level 2; the charge leaves him at trust 50, level 2.
    rig.people.trust.ewan = 50 - CONFIG.TRUST.rule;
    rig.story.gateBlocks = 2; // the third pair's turn, at whichever gate is crossed
    expect(SPECIALS.ewan).toMatchObject({ live: true });
    expect(rig.flags['special.ewan']).toBeUndefined();
    const cues = crossGate(rig, 0);
    expect(cues.filter((c) => c.kind === 'toast')).toEqual([{ kind: 'toast', text: SPECIALS.ewan!.label }]);
    expect(rig.flags['special.ewan']).toBe(2);
    rig.step(sceneDone('gate3'));
    // The same pair on another day: the special is already unlocked, so nothing is told.
    rig.at(3, 'day', 200);
    rig.story.gateBlocks = 2;
    expect(crossGate(rig, 0).filter((c) => c.kind === 'toast')).toEqual([]);
  });

  test('the scene is filmed at the gate that was crossed', () => {
    const rig = new Rig().done('trailer', 'arrival').at(2, 'day', 200);
    for (const i of [2, 0]) {
      const cues = crossGate(rig, i);
      const scene = cues.find((c) => c.kind === 'scene');
      const g = gateLines()[i];
      const at = insideGate(g, 0);
      expect(scene && 'site' in scene ? scene.site?.gate : undefined).toMatchObject({ x: at.x, z: at.z });
      rig.step(sceneDone(scene && scene.kind === 'scene' ? scene.id : 'gate1'));
    }
  });

  test('gate blocks run through the pass day and stop on the "first" day', () => {
    const rig = new Rig().done('trailer', 'arrival');
    becomeRunner(rig.runner, T.day, 25);
    rig.at(T.day, 'day', 200);
    expect(rig.scenes(crossGate(rig, 0))).toEqual(['gate1']);
    rig.step(sceneDone('gate1'));
    rig.at(T.day, 'dusk', 10);
    expect(rig.scenes(crossGate(rig, 1))).toEqual(['gate2']);
    rig.step(sceneDone('gate2'));
    // At night nobody turns you back; on the next day you are a runner, and the gate is yours.
    rig.at(T.day, 'night', 100);
    expect(rig.scenes(crossGate(rig, 2))).toEqual([]);
    rig.at(T.day + 1, 'day', 200);
    expect(rig.scenes(crossGate(rig, 2))).toEqual([]);
    rig.at(T.day + 2, 'day', 200);
    expect(rig.scenes(crossGate(rig, 2))).toEqual([]);
    expect(rig.story.gateBlocks).toBe(2);
  });

  test('walking in, or a jump across the line, is no block', () => {
    const rig = new Rig().done('trailer', 'arrival').at(2, 'day', 200);
    const g = gateLines()[0];
    rig.moveTo(g.x + g.out.x, g.z + g.out.z, true).step();
    rig.moveTo(g.x - g.out.x, g.z - g.out.z, true);
    expect(rig.scenes(rig.step())).toEqual([]);
    rig.moveTo(g.x - g.out.x * 5, g.z - g.out.z * 5, true).step();
    rig.moveTo(g.x + g.out.x * 5, g.z + g.out.z * 5, true);
    expect(rig.scenes(rig.step())).toEqual([]);
  });
});

describe('the runner test', () => {
  const ready = (): Rig => new Rig().done('trailer', 'arrival', 'place').at(T.day, 'day', 100);

  test('testIntro plays at the post once Mara has set the test and the mission is open', () => {
    const early = new Rig().done('trailer', 'arrival', 'place').at(T.day - 1, 'day', 100);
    setFlag(early.people, F.test, T.day - 1);
    expect(early.scenes(early.step())).toEqual([]);

    const rig = ready();
    expect(rig.scenes(rig.step())).toEqual([]);
    setFlag(rig.people, F.test, T.day);
    const cues = rig.step();
    expect(cues).toEqual([{ kind: 'scene', id: 'testIntro', site: { site: COURSE.post } }]);
    expect(rig.step()).toEqual([]);
  });

  test('a pass heard through onTestResult completes test and plays the flash if unnamed; a rerun\'s pass plays nothing', () => {
    const rig = ready();
    const cues = rig.step(pass(25));
    expect(rig.flags[mission('test')]).toBe(T.day);
    expect(rig.flags[F.fast]).toBeUndefined();
    expect(rig.scenes(cues)).toEqual(['nameFlash']);
    // The flash, then the entry, then the name, then the welcome.
    expect(rig.step(sceneDone('nameFlash'))).toEqual([{ kind: 'nameEntry', suggestion: expect.any(String) }]);
    const welcome = rig.step({ kind: 'named', name: 'Robin' });
    expect(rig.scenes(welcome)).toEqual(['welcome']);
    // The welcome is placed from the course's finish, fixed (the player's own finish pose can be anywhere in the lane), and the crowd is the Yard's people.
    const cue = welcome[0];
    if (cue.kind !== 'scene') throw new Error('not a scene');
    expect(cue.site?.site).toEqual({ x: COURSE.wallX, z: COURSE.line, yaw: Math.PI / 2 });
    expect(cue.site?.crowd).toBeDefined();
    expect(rig.story.name).toBe('Robin');
    expect(rig.flags[F.named]).toBe(T.day);
    // A rerun, fast: the pass is told to nobody, but Oren comes round.
    const again = rig.step(pass(CONFIG.STORY.fastTest));
    expect(again).toEqual([]);
    expect(rig.flags[F.fast]).toBe(T.day);
  });

  test('a named newcomer\'s pass plays testPass at the post', () => {
    const rig = ready();
    rig.story.name = 'Robin';
    expect(rig.step(pass(CONFIG.STORY.fastTest))).toEqual([{ kind: 'scene', id: 'testPass', site: { site: COURSE.post } }]);
    expect(rig.flags[F.fast]).toBe(T.day);
    expect(rig.flags[mission('test')]).toBe(T.day);
  });

  test('a pass in the runner block alone completes test with no scene, and a named newcomer hears nothing', () => {
    const rig = ready();
    rig.story.name = 'Robin';
    becomeRunner(rig.runner, T.day, 25);
    expect(rig.step()).toEqual([]);
    expect(rig.flags[mission('test')]).toBe(T.day);
    // The pass heard in the same step is then a rerun: nothing plays.
    expect(rig.step(pass())).toEqual([]);
  });

  test('a test completed silently still asks for a name, with the entry alone and no scene', () => {
    const rig = ready();
    becomeRunner(rig.runner, T.day, 25);
    expect(rig.step()).toEqual([{ kind: 'nameEntry', suggestion: expect.any(String) }]);
    expect(rig.flags[mission('test')]).toBe(T.day);
    // It asks once; the name, when given, plays no welcome.
    expect(rig.step()).toEqual([]);
    expect(rig.step({ kind: 'named', name: 'Robin' })).toEqual([]);
    expect(rig.story.name).toBe('Robin');
  });

  test('every pass reaches the name step, whether or not its scene is skipped', () => {
    const rig = ready();
    expect(rig.scenes(rig.step(pass()))).toEqual(['nameFlash']);
    // A skipped flash goes on to the entry as a watched one does.
    expect(rig.step({ kind: 'sceneDone', id: 'nameFlash', skipped: true })).toEqual([{ kind: 'nameEntry', suggestion: expect.any(String) }]);
    expect(rig.scenes(rig.step({ kind: 'named', name: 'Robin' }))).toEqual(['welcome']);
    // A pass with the test not yet open, and the runner block alone later: the entry still comes.
    const late = new Rig().done('trailer', 'arrival').at(2, 'day', 100);
    late.step(pass());
    becomeRunner(late.runner, 2, 25);
    late.done('place').at(T.day, 'day', 100);
    expect(late.step()).toEqual([{ kind: 'nameEntry', suggestion: expect.any(String) }]);
  });

  test('a pass whose test is not open yet is not the story\'s', () => {
    const rig = new Rig().done('trailer', 'arrival').at(2, 'day', 100);
    expect(rig.step(pass())).toEqual([]);
    expect(rig.flags[mission('test')]).toBeUndefined();
  });
});

describe('your name', () => {
  const slam: StoryInput = { kind: 'slam', inBase: true };

  test('an early slam in the base gives the flash, and the test then plays testPass', () => {
    const rig = new Rig().done('trailer', 'arrival', 'place').at(T.day, 'day', 100);
    expect(rig.scenes(rig.step({ kind: 'slam', inBase: false }))).toEqual([]);
    expect(rig.scenes(rig.step(slam))).toEqual(['nameFlash']);
    // A second slam while the flash is under way does not queue another.
    expect(rig.step(slam)).toEqual([]);
    expect(rig.step(sceneDone('nameFlash'))).toEqual([{ kind: 'nameEntry', suggestion: expect.any(String) }]);
    // The name entered early plays no welcome.
    expect(rig.step({ kind: 'named', name: 'Quinn' })).toEqual([]);
    expect(rig.story.name).toBe('Quinn');
    expect(rig.flags[F.named]).toBe(T.day);
    expect(rig.step(slam)).toEqual([]);
    expect(rig.step(pass())).toEqual([{ kind: 'scene', id: 'testPass', site: { site: COURSE.post } }]);
  });

  test('the slam that ends the test belongs to the pass: one flash, from the pass', () => {
    const rig = new Rig().done('trailer', 'arrival', 'place').at(T.day, 'day', 100);
    expect(rig.scenes(rig.step(slam, pass()))).toEqual(['nameFlash']);
  });

  test('after the test, a slam gives no flash', () => {
    const rig = new Rig().done('trailer', 'arrival', 'place', 'test').at(T.day, 'day', 100);
    expect(rig.step(slam)).toEqual([]);
  });

  test('a name that is no name asks again; a good one is trimmed', () => {
    const rig = new Rig().done('trailer', 'arrival', 'place').at(T.day, 'day', 100);
    rig.step(slam);
    rig.step(sceneDone('nameFlash'));
    expect(rig.step({ kind: 'named', name: '  ' })).toEqual([{ kind: 'nameEntry', suggestion: expect.any(String) }]);
    expect(rig.story.name).toBeNull();
    rig.step({ kind: 'named', name: '  Mary   Ann ' });
    expect(rig.story.name).toBe('Mary Ann');
  });
});

describe('the first run', () => {
  const DAY = T.day + 1;
  const { waitUntil, margin } = CONFIG.FIRST_RUN;
  const closeAt = CONFIG.DUSK - CONFIG.GATE_CLOSE;
  const signal: StoryInput = { kind: 'signal', signal: 'firstRun', npc: 'mara' };

  /** A runner on her 'first' day, with the run still to make. */
  function firstDay(seed = 1): Rig {
    const rig = new Rig(seed).done('trailer', 'arrival', 'place', 'test').at(DAY, 'day', 100);
    becomeRunner(rig.runner, T.day, 25);
    rig.moveTo(COURSE.post.x, COURSE.post.z, true);
    return rig;
  }
  const routeOf = (rig: Rig) => {
    const world = worldOf(rig.seed);
    return firstRunRoute(world, wallsAt(world, rig.tp, { coreDoorOpen: false }))!;
  };

  test('with no way out to the landmark nothing throws: Mara does not wait at a gate, and says it is too late', () => {
    const rig = firstDay();
    rig.walls = new Uint8Array(EDGE_COUNT).fill(1); // every wall shut: no route from any gate
    expect(() => rig.step()).not.toThrow();
    expect(rig.last!.stage).toEqual([]);
    expect(rig.step(signal)).toEqual([{ kind: 'say', who: 'mara', text: expect.stringContaining('Too late') }]);
    for (let i = 0; i < 3; i++) expect(rig.step()).toEqual([]);
    expect(rig.last!.stage).toEqual([]);
    expect(missionStatus('firstrun', rig.flags, DAY)).toBe('open');
  });

  test('Mara holds at the route\'s gate until waitUntil, then is released', () => {
    const rig = firstDay();
    rig.step();
    const route = routeOf(rig);
    const call = rig.last!.stage.find((s) => s.id === 'mara');
    expect(call?.role.kind).toBe('hold');
    if (call?.role.kind !== 'hold') throw new Error('not held');
    const g = route.gate;
    // On the gate's line, a few metres inside its opening, facing out.
    const at = insideGate(g, 0);
    const back = (call.role.spot.x - at.x) * -g.out.x + (call.role.spot.z - at.z) * -g.out.z;
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(CONFIG.GATES.trigger + 2);
    expect(Math.hypot(call.role.spot.x - at.x, call.role.spot.z - at.z)).toBeCloseTo(back);
    rig.at(DAY, 'day', waitUntil).step();
    expect(rig.last!.stage).toEqual([]);
    // Not on other days either.
    const other = new Rig().done('trailer', 'arrival', 'place', 'test').at(T.day, 'day', 100);
    other.step();
    expect(other.last!.stage).toEqual([]);
  });

  test('the offer is made while the round trip and the margin fit before the gates close, across seeds 1 to 10', () => {
    let boundaries = 0;
    for (const seed of SEEDS) {
      const rig = firstDay(seed);
      const seconds = firstRunSeconds(routeOf(rig));
      // The latest second of the day phase at which the offer fits.
      const latest = Math.floor(CONFIG.DAY + closeAt - seconds - margin);
      expect(gatesShutIn(tpAt(DAY, 'day', Math.min(latest, CONFIG.DAY))) - seconds - margin, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      if (latest < 0) {
        rig.at(DAY, 'day', 0);
        expect(rig.step(signal).map((c) => c.kind), `seed ${seed}`).toEqual(['say']);
        continue;
      }
      const t = Math.min(latest, CONFIG.DAY);
      rig.at(DAY, 'day', t);
      expect(rig.scenes(rig.step(signal)), `seed ${seed} at ${t}`).toEqual(['firstRun']);
      if (latest + 1 > CONFIG.DAY) continue;
      boundaries++;
      const late = firstDay(seed).at(DAY, 'day', latest + 1);
      const cues = late.step(signal);
      expect(late.scenes(cues), `seed ${seed} at ${latest + 1}`).toEqual([]);
      expect(cues).toEqual([{ kind: 'say', who: 'mara', text: expect.stringContaining('Too late') }]);
    }
    // The cut-off falls inside the day for the seeds' routes, so the boundary itself was tested.
    expect(boundaries).toBeGreaterThan(0);
  });

  test('a signal in dusk, or on another day, starts nothing', () => {
    const dusk = firstDay().at(DAY, 'dusk', 1);
    expect(dusk.scenes(dusk.step(signal))).toEqual([]);
    const runs = firstDay().at(DAY + 1, 'day', 100);
    expect(runs.scenes(runs.step(signal))).toEqual([]);
  });

  test('the run ends on re-entry after the landmark, not before', () => {
    const rig = firstDay();
    const route = routeOf(rig);
    const landmark = cellCenter(route.cells.at(-1)!);
    expect(rig.scenes(rig.step(signal))).toEqual(['firstRun']);
    // While the scene waits to play, she keeps her place.
    expect(rig.last!.stage.map((s) => s.role.kind)).toEqual(['hold']);
    rig.step(sceneDone('firstRun'));
    const guide = rig.last!.stage.find((s) => s.id === 'mara');
    expect(guide?.role.kind).toBe('guide');
    if (guide?.role.kind !== 'guide') throw new Error('not guiding');
    // Out to the landmark first.
    expect(guide.role.route[0]).toEqual(cellCenter(route.cells[0]));
    expect(guide.role.route.at(-1)).toEqual(landmark);
    // Out and back in again before the landmark: no run yet.
    rig.moveTo(landmark.x + 200, landmark.z, false);
    expect(rig.step()).toEqual([]);
    rig.moveTo(COURSE.post.x, COURSE.post.z, true).step();
    expect(rig.flags[mission('firstrun')]).toBeUndefined();
    // Out to the landmark: she says a line, once, and the run is not over.
    rig.moveTo(landmark.x, landmark.z, false);
    const said = rig.step();
    expect(said).toEqual([{ kind: 'say', who: 'mara', text: expect.any(String) }]);
    expect(rig.step()).toEqual([]);
    expect(rig.flags[mission('firstrun')]).toBeUndefined();
    const trust = rig.people.trust.mara;
    // Back in the base: the run is made, and Mara is stood down.
    rig.moveTo(COURSE.post.x, COURSE.post.z, true).step();
    expect(rig.flags[mission('firstrun')]).toBe(DAY);
    expect(rig.people.trust.mara).toBeGreaterThan(trust);
    expect(rig.last!.stage).toEqual([]);
  });

  /** A guided first run made to its end: the scene, out to the landmark, back into the base. The last step's cues. */
  function guidedRun(rig: Rig): StoryCue[] {
    const landmark = cellCenter(routeOf(rig).cells.at(-1)!);
    rig.step(signal);
    rig.step(sceneDone('firstRun'));
    rig.moveTo(landmark.x, landmark.z, false).step();
    return rig.moveTo(COURSE.post.x, COURSE.post.z, true).step();
  }

  test('a guided run unlocks Mara\'s route special, with one toast of its label, even at her starting trust', () => {
    const rig = firstDay();
    expect(rig.people.trust.mara).toBeLessThan(50);
    expect(rig.flags['special.mara']).toBeUndefined();
    expect(guidedRun(rig)).toEqual([{ kind: 'toast', text: SPECIALS.mara!.label }]);
    expect(rig.flags['special.mara']).toBe(DAY);
    expect(rig.flags[mission('firstrun')]).toBe(DAY);
  });

  test('a run when the special is already unlocked toasts nothing', () => {
    const rig = firstDay();
    setFlag(rig.people, 'special.mara', T.day);
    expect(guidedRun(rig)).toEqual([]);
    expect(rig.flags['special.mara']).toBe(T.day);
    expect(rig.flags[mission('firstrun')]).toBe(DAY);
  });

  test('a fallback return unlocks nothing', () => {
    const rig = firstDay().at(DAY + 1, 'day', 100);
    rig.step();
    rig.moveTo(COURSE.post.x + 200, COURSE.post.z, false).step();
    expect(rig.moveTo(COURSE.post.x, COURSE.post.z, true).step()).toEqual([]);
    expect(rig.flags[mission('firstrun')]).toBe(DAY + 1);
    expect(rig.flags['special.mara']).toBeUndefined();
  });

  test('Mara goes out to the landmark first, and turns back only once you are within reach: a player trailing at 7 m still counts', () => {
    const rig = firstDay();
    const route = routeOf(rig);
    const there = route.cells.map(cellCenter);
    const landmark = there.at(-1)!;
    const { reach } = CONFIG.FIRST_RUN;
    expect(reach).toBeLessThan(7);
    rig.step(signal);
    rig.step(sceneDone('firstRun'));
    const leg = (): readonly { x: number; z: number }[] => {
      const call = rig.last!.stage.find((s) => s.id === 'mara');
      if (call?.role.kind !== 'guide') throw new Error('not guiding');
      return call.role.route;
    };
    // Mara is at the landmark, waiting; you are 7 m behind her, out of reach of it: she has not turned back.
    rig.moveTo(landmark.x + 7, landmark.z, false);
    expect(rig.step()).toEqual([]);
    expect(leg().at(-1)).toEqual(landmark);
    rig.moveTo(landmark.x + reach + 0.5, landmark.z, false);
    expect(rig.step()).toEqual([]);
    expect(leg().at(-1)).toEqual(landmark);
    // You come on to within reach: she speaks, and the leg she walks is the way back to the gate.
    rig.moveTo(landmark.x + reach - 0.1, landmark.z, false);
    expect(rig.step()).toEqual([{ kind: 'say', who: 'mara', text: expect.any(String) }]);
    expect(leg()[0]).toEqual(there.at(-2));
    expect(leg().at(-1)).toEqual(there[0]);
    // The legs are the same arrays frame after frame, so the game sees one route till she turns.
    expect(leg()).toBe(leg());
    rig.moveTo(COURSE.post.x, COURSE.post.z, true).step();
    expect(rig.flags[mission('firstrun')]).toBe(DAY);
  });

  test('dusk ends the run; the next return from the maze then ends it on its own', () => {
    const rig = firstDay();
    const landmark = cellCenter(routeOf(rig).cells.at(-1)!);
    rig.step(signal);
    rig.step(sceneDone('firstRun'));
    rig.moveTo(landmark.x, landmark.z, false).step();
    rig.at(DAY, 'dusk', 20).step();
    expect(rig.last!.stage).toEqual([]);
    rig.moveTo(COURSE.post.x, COURSE.post.z, true).step();
    expect(rig.flags[mission('firstrun')]).toBeUndefined();
  });

  test('missed on the "first" day, it ends on the next return from the maze', () => {
    const rig = firstDay();
    // The first day goes by with the run unmade.
    rig.at(DAY, 'day', waitUntil + 10).step();
    rig.moveTo(COURSE.post.x + 200, COURSE.post.z, false).step();
    rig.moveTo(COURSE.post.x, COURSE.post.z, true).step();
    expect(rig.flags[mission('firstrun')]).toBeUndefined();
    // Next day, in the base: nothing until you have been out.
    rig.at(DAY + 1, 'day', 100).step();
    expect(rig.flags[mission('firstrun')]).toBeUndefined();
    rig.moveTo(COURSE.post.x + 200, COURSE.post.z, false).step();
    expect(rig.flags[mission('firstrun')]).toBeUndefined();
    const trust = rig.people.trust.mara;
    rig.moveTo(COURSE.post.x, COURSE.post.z, true).step();
    expect(rig.flags[mission('firstrun')]).toBe(DAY + 1);
    expect(rig.people.trust.mara).toBe(trust);
    expect(rig.last!.stage).toEqual([]);
  });

  test('a save loaded inside the base does not count as a return', () => {
    const rig = firstDay();
    rig.at(DAY + 1, 'day', 100).step();
    expect(rig.flags[mission('firstrun')]).toBeUndefined();
  });
});

describe('Pell\'s board', () => {
  const board: StoryInput = { kind: 'signal', signal: 'board', npc: 'pell' };
  const reach = CONFIG.MAP.boardReach;

  test('the signal opens the board once you stand within reach of it, and not before', () => {
    const rig = new Rig().done('trailer', 'arrival', 'place', 'test').at(T.day + 2, 'day', 100);
    rig.moveTo(CHART_BOARD.x + reach + 3, CHART_BOARD.z);
    expect(rig.step()).toEqual([]);
    expect(rig.step(board)).toEqual([]);
    const call = rig.last!.stage.find((s) => s.id === 'pell');
    expect(call?.role).toEqual({ kind: 'guide', route: [{ x: CHART_BOARD.x, z: CHART_BOARD.z }] });
    rig.moveTo(CHART_BOARD.x + reach + 0.5, CHART_BOARD.z);
    expect(rig.step()).toEqual([]);
    rig.moveTo(CHART_BOARD.x + reach - 0.1, CHART_BOARD.z);
    expect(rig.step()).toEqual([{ kind: 'board' }]);
    expect(rig.step()).toEqual([]);
    expect(rig.last!.stage).toEqual([]);
  });

  test('it waits for the talk to close, and lapses at dusk', () => {
    const rig = new Rig().done('trailer', 'arrival', 'place', 'test').at(T.day + 2, 'day', 100);
    rig.moveTo(CHART_BOARD.x, CHART_BOARD.z);
    rig.talking = 'pell';
    expect(rig.step(board)).toEqual([]);
    rig.talking = null;
    expect(rig.step({ kind: 'talkClosed', npc: 'pell', scene: false, story: false })).toEqual([{ kind: 'board' }]);

    const late = new Rig().done('trailer', 'arrival', 'place', 'test').at(T.day + 2, 'day', 100);
    late.moveTo(CHART_BOARD.x + reach + 5, CHART_BOARD.z).step(board);
    late.at(T.day + 2, 'dusk', 5).moveTo(CHART_BOARD.x, CHART_BOARD.z);
    expect(late.step()).toEqual([]);
  });
});

describe('the registry', () => {
  test('the beats have unique ids', () => {
    const ids = makeAct1Beats().map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
