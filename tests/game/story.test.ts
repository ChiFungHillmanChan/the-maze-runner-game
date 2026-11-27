import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { YARD_CENTRE, cellCenter, worldToCell } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { isYard } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import type { CutscenePlayer } from '../../src/game/cutscene';
import { PeopleSystem, type PeopleHost, type TalkPanel } from '../../src/game/people';
import { newPlayer } from '../../src/game/player';
import { StorySystem, mergeProps } from '../../src/game/story';
import type { StoryParts } from '../../src/game/storyHost';
import type { StepFrame } from '../../src/game/system';
import type { NpcId } from '../../src/people/cast';
import { placeSpot } from '../../src/people/places';
import { becomeRunner, newRunner, type RunnerSave } from '../../src/people/runner';
import { hasFlag, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { TalkView } from '../../src/people/talk';
import type { Beat, HuskView, PropView, StageCall, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { makeOpeningBeats } from '../../src/story/beats/opening';
import { makeRescueBeats } from '../../src/story/beats/rescue';
import { F, mission, type SceneId } from '../../src/story/ids';
import { rescueOutcome } from '../../src/story/missions';
import type { SceneCall, SceneFrame } from '../../src/story/scene';
import { newStory, type StorySave } from '../../src/story/state';
import { TOUR_STOPS } from '../../src/story/tour';

// The story system (Task 12) on a real world and a real crowd (PeopleSystem, its figures never loaded), with the rest of
// the run stood in for: the cutscene player, the night, Phase 3's runner system, the UI and the name entry.

const SEED = 5;
const WORLD = createWorld(SEED);
const STEP = 1 / 60;

afterEach(() => {
  vi.restoreAllMocks();
});

/** The talk panel: what it was last opened on. */
class Panel implements TalkPanel {
  isOpen = false;
  view: TalkView | null = null;
  onChoose: (shown: number) => void = () => {};
  onClose: () => void = () => {};
  open(_name: string, view: TalkView): void {
    this.isOpen = true;
    this.view = view;
  }
  close(): void {
    this.isOpen = false;
  }
}

/** The cutscene player as the story drives it: the scenes it was asked for, which one plays, and what the story said. */
class Cutscene {
  readonly played: SceneCall[] = [];
  readonly said: { who: NpcId | null; text: string }[] = [];
  playing: SceneId | null = null;
  acting: SceneFrame['actors'] | null = null;
  props: { apply(scene: readonly PropView[]): void } | null = null;
  onDone: ((id: SceneId, skipped: boolean, ended: SceneFrame['actors']) => void) | null = null;
  onStart: ((id: SceneId) => void) | null = null;
  play(c: SceneCall): void {
    this.played.push(c);
  }
  filming(): boolean {
    return this.playing !== null;
  }
  get playingId(): SceneId | null {
    return this.playing;
  }
  actors(): SceneFrame['actors'] | null {
    return this.acting;
  }
  say(who: NpcId | null, text: string): void {
    this.said.push({ who, text });
  }
  setProps(v: { apply(scene: readonly PropView[]): void }): void {
    this.props = v;
  }
  /** The scene starts (CutscenePlayer.start), then later ends where it stands its actors. */
  start(id: SceneId): void {
    this.playing = id;
    this.onStart?.(id);
  }
  end(ended: SceneFrame['actors'] = []): void {
    const id = this.playing!;
    this.playing = this.acting = null;
    this.onDone?.(id, false, ended);
  }
}

/** The name entry: open on a suggestion until a test types the name. */
class Names {
  isOpen = false;
  suggestion: string | null = null;
  private done: ((name: string) => void) | null = null;
  opened = 0;
  open(suggestion: string, onDone: (name: string) => void): void {
    this.isOpen = true;
    this.suggestion = suggestion;
    this.done = onDone;
    this.opened++;
  }
  type(name: string): void {
    this.isOpen = false;
    this.done?.(name);
  }
}

interface RigOptions {
  tp?: TimePoint;
  beats?: Beat[];
  story?: StorySave;
  people?: PeopleState;
  runner?: RunnerSave;
}

/** A run on SEED at `tp` (day 2's morning by default), its crowd and its story; `step` is one step of play. */
function rig(o: RigOptions = {}) {
  const tp: TimePoint = { ...(o.tp ?? { day: 2, phase: 'day', t: 30 }) };
  const people = o.people ?? livePeople(newPeople());
  const runner = o.runner ?? newRunner();
  const story = o.story ?? newStory();
  const player = newPlayer(YARD_CENTRE);
  const panel = new Panel();
  const host: PeopleHost = {
    seed: SEED, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(70, 1.6, 0.1, 130), characters: new Promise(() => {}),
    compile: () => {}, timePoint: () => tp, timeScale: () => 1, tier: () => 'high', player, people, dialogue: panel,
    audio: { murmur: () => {}, hush: () => {} }, notify: () => {}, touch: () => false, freeLock: () => {}, requestLock: () => {}, journalOpen: () => false,
  };
  const crowd = new PeopleSystem(host);
  const runnerSys = {
    onSlam: (_inBase: boolean) => {}, onTestResult: (_e: unknown) => {}, canOfferTest: (_tp: TimePoint) => true,
    rotaOn: (day: number) => ({ day, entries: [], unrun: [] }),
  };
  const night = { hiddenIn: -1, husks: [] as HuskView[], views() { return this.husks; }, hideHusk: vi.fn(), remove: vi.fn() };
  const cutscene = new Cutscene();
  const ui = { notify: vi.fn(), storyView: null as unknown };
  const props = { apply: vi.fn(), dispose: vi.fn() };
  const names = new Names();
  const parts = {
    seed: SEED, world: WORLD, clock: { timePoint: () => ({ ...tp }) }, run: newRun(), player, people: crowd, runner, runnerSys, night, doors: {},
    ui, audio: { story: vi.fn() }, cutscene, kit: {}, props, names, touch: () => false, writeFinal: vi.fn(), endRun: vi.fn(),
    rewriteStart: vi.fn(), takePage: vi.fn(),
  } as unknown as StoryParts;
  const system = new StorySystem(parts, story, o.beats);
  const frame = (dt: number, jumped: boolean): StepFrame =>
    ({ dt, tp: { ...tp }, jumped, input: {} as StepFrame['input'], player, target: null });
  /** One step of play as Game runs it: the people first, then the story (and the systems between, none here). */
  const step = (dt = STEP, jumped = false): void => {
    const f = frame(dt, jumped);
    crowd.step(f);
    system.step(f);
  };
  return { tp, people, runner, story, player, panel, crowd, runnerSys, night, cutscene, ui, props, names, parts, system, step };
}

/** A point `m` metres west of the Yard's edge, on the row through its centre: out in the maze. */
function westOfYard(m: number): { x: number; z: number } {
  const centre = cellCenter(YARD_CENTRE);
  let x = centre.x;
  while (isYard(worldToCell(x, centre.z))) x -= 0.5;
  return { x: x - m, z: centre.z };
}

/** A beat that only listens: the inputs of each step, and the poses it was handed. */
function probe(stage: (c: StoryCtx) => readonly StageCall[] = () => []) {
  const heard: StoryInput[][] = [];
  const poses: StoryCtx['poses'][] = [];
  const cues: StoryCue[][] = [];
  const beat: Beat = {
    id: 'probe',
    step(c, inputs, out) {
      heard.push([...inputs]);
      poses.push(c.poses);
      for (const cue of cues.shift() ?? []) out.push(cue);
    },
    stage,
  };
  return { beat, heard, poses, cues };
}

const at = (poses: StoryCtx['poses'], id: NpcId) => poses.find((p) => p.id === id && p.onStage);

test("story inputs from a frame, Phase 3's slams and test results among them, reach the beats on the next step, once", () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  r.step();
  expect(p.heard.at(-1)).toEqual([]);
  // One frame's worth: a slam and the pass (Phase 3's hooks), a use, a signal from a talk, a scene ending, a clock event.
  r.runnerSys.onSlam(true);
  r.runnerSys.onTestResult({ kind: 'pass', seconds: 22 });
  r.runnerSys.onTestResult({ kind: 'fail', reason: 'dropped', seconds: 9 }); // heard too: the beats act on a pass alone
  expect(r.system.use({ kind: 'story', use: 'cache', prompt: 'Settle Ivo in the cache', verb: 'Settle' })).toBe(true);
  expect(r.system.use({ kind: 'talk', npc: 'rook' })).toBe(false); // not the story's
  r.crowd.onStory!('pell', [], ['board']);
  r.cutscene.start('arrival');
  r.cutscene.end();
  r.system.onClock({ type: 'phase', phase: 'dusk', day: 2 });
  expect(p.heard).toHaveLength(1); // nothing ran in between: they wait for the step
  r.step();
  // All of them, in the order they came, in one batch (a pass and a slam together: Task 14's earlyFlash sees both).
  expect(p.heard.at(-1)).toEqual([
    { kind: 'slam', inBase: true },
    { kind: 'test', e: { kind: 'pass', seconds: 22 } },
    { kind: 'test', e: { kind: 'fail', reason: 'dropped', seconds: 9 } },
    { kind: 'use', use: 'cache' },
    { kind: 'signal', signal: 'board', npc: 'pell' },
    { kind: 'sceneDone', id: 'arrival', skipped: false },
    { kind: 'clock', e: { type: 'phase', phase: 'dusk', day: 2 } },
  ]);
  r.step();
  expect(p.heard.at(-1)).toEqual([]); // once
  // A talk's scenes go to the player's queue.
  r.crowd.onStory!('rook', ['testIntro'], []);
  expect(r.cutscene.played.at(-1)).toEqual({ id: 'testIntro' });
  // The test is offered on the story's flags: once Mara has set it.
  expect(r.runnerSys.canOfferTest(r.tp)).toBe(false);
  setFlag(r.people, F.test, 2);
  expect(r.runnerSys.canOfferTest(r.tp)).toBe(true);
});

test('a dawn runs the beats at once, on the dawn alone, before anything else in the queue', () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  r.runnerSys.onSlam(false);
  r.system.onDawn(4);
  expect(p.heard.at(-1)).toEqual([{ kind: 'dawn', cycle: 4 }]);
  r.step();
  expect(p.heard.at(-1)).toEqual([{ kind: 'slam', inBase: false }]);
});

test('the act follows actFor after a mission completes, and turns 2 the day after the pass, not on it', () => {
  const runner = newRunner();
  becomeRunner(runner, 3, 25);
  const r = rig({ beats: [], runner, tp: { day: 3, phase: 'day', t: 30 } });
  r.step();
  expect(r.people.story.act).toBe(1); // the pass's own day
  r.tp.day = 4;
  r.step();
  expect(r.people.story.act).toBe(2); // the day after: a runner
  // The rescue done, the whisperers' mission opens on its day: Act 3.
  r.tp.day = CONFIG.STORY.windows.whisper;
  setFlag(r.people, mission('trailer'), 1);
  for (const id of ['arrival', 'place', 'test', 'firstrun', 'rescue'] as const) setFlag(r.people, mission(id), 4);
  r.step();
  expect(r.people.story.act).toBe(3);
  // The code and the way out found, on the council's day: Act 4.
  r.tp.day = CONFIG.STORY.windows.council;
  for (const id of ['whisper', 'ready', 'kill', 'code', 'exit'] as const) setFlag(r.people, mission(id), 30);
  r.step();
  expect(r.people.story.act).toBe(4);
  // On load too, before any step: a run built on these flags starts in Act 4, whatever its save said.
  r.people.story.act = 1;
  rig({ beats: [], runner, people: r.people, tp: { ...r.tp } });
  expect(r.people.story.act).toBe(4);
});

test('while the rescue holds Ivo the sim leaves him out, and the director stands him where the beat says', () => {
  const runner = newRunner();
  becomeRunner(runner, 3, 25);
  const ivoCell = worldToCell(westOfYard(40).x, westOfYard(40).z); // well out in the maze: the beat stands him in its middle
  const story: StorySave = { ...newStory(), rescue: { day: 16, ivo: ivoCell, cache: ivoCell, slab: ivoCell, phase: 'calling' } };
  const r = rig({ beats: makeRescueBeats(), runner, story, tp: { day: 16, phase: 'day', t: 30 } });
  Object.assign(r.player, westOfYard(10)); // out of the base, far from him
  r.step();
  // Calling: he is not held, and Phase 3's answer stands (here, nobody is kept out).
  expect(r.crowd.sim.absent('ivo', 16, 30)).toBe(false);
  expect(r.crowd.sim.poses.some((q) => q.id === 'ivo')).toBe(true);
  // Found: pinned where he lies. The sim leaves him out; the story stands him there, hurt.
  story.rescue!.phase = 'pinned';
  r.step();
  r.step();
  expect(r.crowd.sim.absent('ivo', 16, 30)).toBe(true);
  expect(r.crowd.sim.poses.some((q) => q.id === 'ivo')).toBe(false);
  const site = cellCenter(ivoCell);
  expect(at(r.crowd.poses, 'ivo')).toMatchObject({ x: site.x, z: site.z, motion: 'hurt', onStage: true });
  // Lost: hidden, wherever the sim would have him; home, the hold is over.
  story.rescue!.phase = 'lost';
  r.step();
  expect(at(r.crowd.poses, 'ivo')).toBeUndefined();
  story.rescue = null;
  expect(r.crowd.sim.absent('ivo', 16, 30)).toBe(false);
});

test('a full tour through the story system: Rook guides, stays staged in the poses, and says every stop in turn', () => {
  const people = livePeople(newPeople());
  for (const id of ['trailer', 'arrival'] as const) setFlag(people, mission(id), 1);
  setFlag(people, F.rules, 1);
  setFlag(people, F.tour, 2); // the talk set it today
  const p = probe();
  const r = rig({ beats: [...makeOpeningBeats(), p.beat], people });
  // The player keeps at Rook's shoulder, as one following a guide does.
  for (let i = 0; i < 3000 && r.cutscene.said.length < TOUR_STOPS.length; i++) {
    r.step(0.1);
    const rook = at(r.crowd.poses, 'rook');
    expect(rook, `step ${i}`).toBeDefined();
    Object.assign(r.player, { x: rook!.x, z: rook!.z });
  }
  expect(r.cutscene.said).toEqual(TOUR_STOPS.map((s) => ({ who: 'rook', text: s.line })));
  // The beats saw him where the director stood him: at the last stop's spot as its line was said.
  const last = placeSpot(TOUR_STOPS.at(-1)!.place, TOUR_STOPS.at(-1)!.slot);
  const seen = at(p.poses.at(-1)!, 'rook')!;
  expect(Math.hypot(seen.x - last.x, seen.z - last.z)).toBeLessThanOrEqual(CONFIG.ESCORT.tourReach);
  // Over: no guide any more; he holds a moment where he stopped (unseen, since no figure is drawn), then goes.
  r.step(0.1);
  r.step(CONFIG.SCENES.releaseUnseen);
  r.step(0.1);
  expect(r.crowd.poses.find((q) => q.id === 'rook')?.motion).toBeUndefined();
});

test("walking Ivo in through the story system brings him home: his staged pose is in the beats' poses each frame", () => {
  const runner = newRunner();
  becomeRunner(runner, 3, 25);
  const outside = westOfYard(3);
  const cell = worldToCell(outside.x, outside.z);
  const story: StorySave = { ...newStory(), rescue: { day: 16, ivo: cell, cache: cell, slab: cell, phase: 'carried' } };
  const p = probe();
  const r = rig({ beats: [...makeRescueBeats(), p.beat], runner, story, tp: { day: 16, phase: 'day', t: 300 } });
  Object.assign(r.player, outside, { yaw: Math.PI / 2 }); // facing east, toward the Yard
  r.step();
  expect(story.rescue?.phase).toBe('carried');
  const ivo: { x: number; z: number }[] = [];
  for (let i = 0; i < 600 && !hasFlag(r.people, F.home); i++) {
    r.player.x += CONFIG.PLAYER.walk * 0.5 * STEP * 6; // carrying him: half pace
    r.step(STEP * 6);
    const seen = at(p.poses.at(-1)!, 'ivo');
    if (seen) ivo.push({ x: seen.x, z: seen.z });
  }
  expect(hasFlag(r.people, F.home)).toBe(true);
  expect(rescueOutcome(r.people.story.flags)).toBe('home');
  expect(r.cutscene.played.some((c) => c.id === 'rescueHome')).toBe(true);
  // He walked in behind the player, frame by frame, as the beats saw him.
  expect(ivo.length).toBeGreaterThan(10);
  expect(ivo.at(-1)!.x).toBeGreaterThan(ivo[0].x + 2);
});

test("the final column's live poses reach the beats: the last follower's pose moves with the column", () => {
  const column = ['mara', 'kit', 'rook', 'pell'] as const;
  const p = probe(() => column.map((id, index) => ({ id, role: { kind: 'column', index } })));
  const r = rig({ beats: [p.beat] });
  const start = placeSpot('campfire', 0);
  Object.assign(r.player, { x: start.x, z: start.z });
  // Each comes from where the routine had them, faster than a walk, and falls in; then the column walks on.
  for (let i = 0; i < 1500; i++) {
    r.player.x += CONFIG.PLAYER.walk * STEP;
    r.step();
  }
  const lastAt = (k: number) => at(p.poses[k], 'pell')!;
  const a = lastAt(p.poses.length - 120), b = lastAt(p.poses.length - 1);
  expect(b.x - a.x).toBeGreaterThan(CONFIG.PLAYER.walk * 1.5);
  expect(r.player.x - b.x).toBeCloseTo(column.length * CONFIG.ESCORT.columnSpacing, 0);
});

test('a wake clears the trail: a follower waits on a fresh one rather than walk the jump through walls', () => {
  const follow = (c: StoryCtx): readonly StageCall[] => (c.dt >= 0 ? [{ id: 'ivo', role: { kind: 'follow', spacing: CONFIG.ESCORT.spacing } }] : []);
  const walk = (jumped: boolean) => {
    const r = rig({ beats: [probe(follow).beat] });
    r.step();
    const start = at(r.crowd.poses, 'ivo')!; // the player starts beside him, so he is in step from the start
    Object.assign(r.player, { x: start.x, z: start.z });
    for (let i = 0; i < 120; i++) {
      r.player.z -= CONFIG.PLAYER.walk * STEP;
      r.step();
    }
    const before = at(r.crowd.poses, 'ivo')!;
    // The dawn's wake: the player stands where they lay (a step's walk away), the clock jumped.
    r.player.z -= 1;
    r.step(STEP, jumped);
    return { before, after: at(r.crowd.poses, 'ivo')! };
  };
  const woke = walk(true);
  expect(woke.after).toMatchObject({ x: woke.before.x, z: woke.before.z, motion: 'idle' });
  const walked = walk(false); // the same step as a walk: he keeps up
  expect(walked.after.z).toBeLessThan(walked.before.z);
});

test("the Husk in the trap is hidden from the burn's first frame until its scene is over (P4-X36)", () => {
  const trap = placeSpot('campfire', 0);
  const p = probe();
  const r = rig({ beats: [p.beat], tp: { day: 22, phase: 'night', t: 40 } });
  r.night.husks = [
    { id: 3, x: trap.x + CONFIG.FIRE.burnRadius * 2, z: trap.z, mode: 'chase' },
    { id: 7, x: trap.x + 0.4, z: trap.z, mode: 'chase' },
  ];
  p.cues.push([], [{ kind: 'scene', id: 'huskBurns', site: { trap } }]);
  r.step();
  r.step();
  expect(r.cutscene.played.at(-1)).toEqual({ id: 'huskBurns', site: { trap } });
  expect(r.night.hideHusk).not.toHaveBeenCalled(); // visible until the scene starts
  r.cutscene.start('huskBurns');
  expect(r.night.hideHusk).toHaveBeenLastCalledWith(7);
  r.cutscene.end();
  r.step(); // the beat's removeHusk comes with this step; the hide is let go of
  expect(r.night.hideHusk).toHaveBeenLastCalledWith(null);
});

test("a scene's props lie over the beats' by id: the scene's win for what it names, and the rest stay", () => {
  const core: PropView = { id: 'core', state: 'ground', x: 1, z: 2, yaw: 0 };
  const trap: PropView = { id: 'trap', state: 'set', x: 3, z: 4, yaw: 0 };
  expect(mergeProps([core, trap], [])).toEqual([core, trap]);
  const burning = { ...trap, state: 'burning' };
  expect(mergeProps([core, trap], [burning])).toEqual([core, burning]);
  // Through the story system: the cutscene's frame is merged with the beats' props of the last step.
  const beat: Beat = { id: 'props', step() {}, props: () => [core, trap] };
  const r = rig({ beats: [beat] });
  r.step();
  r.system.draw();
  expect(r.props.apply).toHaveBeenLastCalledWith([core, trap]);
  r.cutscene.playing = 'huskBurns';
  r.system.draw(); // filming: the beats' props are the scene's to draw
  expect(r.props.apply).toHaveBeenCalledTimes(1);
  r.cutscene.props!.apply([burning]);
  expect(r.props.apply).toHaveBeenLastCalledWith([core, burning]);
  r.system.dispose();
  expect(r.props.dispose).toHaveBeenCalledOnce();
});

test('the name entry opens when a beat asks, holds time, and its name reaches the beats as a named input', () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  p.cues.push([{ kind: 'nameEntry', suggestion: 'Ash' }]);
  r.step();
  expect(r.names.opened).toBe(1);
  expect(r.names.suggestion).toBe('Ash');
  expect(r.system.holding()).toBe(true);
  r.names.type('Sable-Ash');
  expect(r.system.holding()).toBe(false);
  r.step();
  expect(p.heard.at(-1)).toEqual([{ kind: 'named', name: 'Sable-Ash' }]);
});

test("a page the story hands over shows one toast, the story's, with the count folded in by the page's taking", () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  p.cues.push([{ kind: 'page', page: 3 }, { kind: 'toast', text: 'A page, handed over at last.' }, { kind: 'toast', text: 'Next.' }]);
  r.step();
  expect(r.parts.takePage).toHaveBeenCalledExactlyOnceWith(3, 'A page, handed over at last.');
  expect(r.ui.notify.mock.calls).toEqual([['Next.']]); // the story's page toast is not shown a second time
});

test('once the arrival is done the start save is written again, once; a run past it never writes it', () => {
  const r = rig({ beats: [] });
  r.step();
  expect(r.parts.rewriteStart).not.toHaveBeenCalled();
  setFlag(r.people, mission('trailer'), 1);
  setFlag(r.people, mission('arrival'), 1);
  r.step();
  r.step();
  expect(r.parts.rewriteStart).toHaveBeenCalledOnce();
  const past = rig({ beats: [], people: r.people });
  past.step();
  expect(past.parts.rewriteStart).not.toHaveBeenCalled();
});

test('the talks read the live story: Rook offers the council in Act 4, and his Act 2 talk knows Ivo came home', () => {
  const runner = newRunner();
  becomeRunner(runner, 3, 25);
  const people = livePeople(newPeople());
  for (const flag of ['met.rook', F.rules]) setFlag(people, flag, 1);
  people.trust.rook = CONFIG.TRUST.levels[1]; // level 2
  setFlag(people, F.home, 16);
  const r = rig({ beats: [], runner, people, tp: { day: 17, phase: 'day', t: 30 } });
  r.system.story.name = 'Ash';
  r.step();
  expect(r.crowd.talkTo('rook')).toBe(true);
  expect(r.panel.view?.node).toBe('ivoBack');
  r.crowd.endTalk();
  // Act 4: the code and the way out found, and the council's day.
  r.tp.day = CONFIG.STORY.windows.council;
  for (const id of ['trailer', 'arrival', 'place', 'test', 'firstrun', 'rescue', 'whisper', 'ready', 'kill', 'code', 'exit'] as const) {
    setFlag(r.people, mission(id), 5);
  }
  r.step();
  expect(r.people.story.act).toBe(4);
  expect(r.crowd.talkTo('rook')).toBe(true);
  expect(r.panel.view?.node).toBe('councilOffer');
  expect(r.panel.view?.lines[0]).toContain(', Ash.'); // the name the player gave
});

test('Alt+X marks the first open mission done and says which; the act follows at once', () => {
  const r = rig({ beats: [], tp: { day: 1, phase: 'day', t: 30 } });
  expect(r.system.nextMission()).toBe('Mission done: trailer (debug)');
  expect(hasFlag(r.people, mission('trailer'))).toBe(true);
  expect(r.system.nextMission()).toBe('Mission done: arrival (debug)');
});
