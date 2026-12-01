import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import type { AudioEngine } from '../../src/audio/audio';
import { YARD_CENTRE, anchorOf, cellCenter, worldToCell } from '../../src/core/grid';
import { segmentClear } from '../../src/core/los';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { isYard } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { CutscenePlayer } from '../../src/game/cutscene';
import { Doors } from '../../src/game/doors';
import { findInteraction, talkAnchors } from '../../src/game/interact';
import type { NightFlow } from '../../src/game/nightFlow';
import { PeopleSystem, type PeopleHost, type TalkPanel } from '../../src/game/people';
import { newPlayer } from '../../src/game/player';
import { StorySystem, burnHideAt, mergeProps } from '../../src/game/story';
import type { StoryView } from '../../src/game/gameUi';
import { buildCtx, runCue, type StoryParts } from '../../src/game/storyHost';
import type { StepFrame } from '../../src/game/system';
import { boardView, type BoardView } from '../../src/people/board';
import { setBroken } from '../../src/people/breakables';
import { CAST, npcDef, type NpcId } from '../../src/people/cast';
import { cameFlag } from '../../src/people/lives';
import { placeSpot } from '../../src/people/places';
import { movedLastNight, rotaFor } from '../../src/people/rota';
import { becomeRunner, mapStage, newRunner, type RunnerSave } from '../../src/people/runner';
import { CHART_BOARD } from '../../src/people/runnerPlaces';
import { applyTrust, hasFlag, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import { wreckArrive } from '../../src/people/wrecks';
import type { TalkView } from '../../src/people/talk';
import type { ExitProp } from '../../src/render/props';
import { TWENTY_FIRST } from '../../src/story/husks';
import type { Beat, Ending, HuskView, PropView, StageCall, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { makeAct1Beats } from '../../src/story/beats/act1';
import { makeFireBeats } from '../../src/story/beats/fire';
import { gunLineBeat } from '../../src/story/beats/gunLine';
import { makeOpeningBeats } from '../../src/story/beats/opening';
import { makeRescueBeats } from '../../src/story/beats/rescue';
import { makeRootBeats } from '../../src/story/beats/roots';
import { truckBeat } from '../../src/story/beats/truck';
import { rootWalls } from '../../src/story/rootWalls';
import type { EndingsBook } from '../../src/story/book';
import { overheard } from '../../src/story/beats/whisper';
import { foundToast } from '../../src/story/falseName';
import { F, MISSION_IDS, heard, mission, type SceneId } from '../../src/story/ids';
import { missionsTab, pinTarget, pinnedCard } from '../../src/story/missionBoard';
import { CARDS_EVERY_S } from '../../src/story/peopleCards';
import { GRAPH, rescueOutcome } from '../../src/story/missions';
import { suggestName } from '../../src/story/names';
import { sceneMayStart, type SceneCall, type SceneFrame } from '../../src/story/scene';
import { sceneFor } from '../../src/story/scenes/index';
import { newStory, type StorySave } from '../../src/story/state';
import { HAUL_CARD, HAUL_CRATES, HAUL_STORE, haul, haulStep } from '../../src/story/truck';
import { TOUR_STOPS } from '../../src/story/tour';
import { boardLines } from '../../src/ui/chartBoard';
import { missionsHtml } from '../../src/ui/missionsTab';

// The story system (Tasks 12 and 34) on a real world, a real crowd (PeopleSystem, its figures never loaded) and the real
// doors, with the rest of the run stood in for: the cutscene player (or the real one, on fakes), the night, Phase 3's
// runner system, the UI and the name entry.

const SEED = 5;
const WORLD = createWorld(SEED);
const STEP = 1 / 60;
/** The days these tests play the whisper and the council on: Act 3's and Act 4's. */
const DAYS = { whisper: 20, council: 40 } as const;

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
  /** Whether each was asked for ahead of the scenes waiting (CutscenePlayer.play's `first`). */
  readonly firsts: boolean[] = [];
  readonly said: { who: NpcId | null; text: string }[] = [];
  playing: SceneId | null = null;
  /** How far into the playing scene it is (CutscenePlayer.sceneTime): a test moves it on. */
  at = 0;
  acting: SceneFrame['actors'] | null = null;
  props: { apply(scene: readonly PropView[]): void } | null = null;
  onDone: ((id: SceneId, skipped: boolean, ended: SceneFrame['actors']) => void) | null = null;
  onStart: ((id: SceneId) => void) | null = null;
  play(c: SceneCall, first = false): void {
    this.played.push(c);
    this.firsts.push(first);
  }
  filming(): boolean {
    return this.playing !== null;
  }
  /** None waits here: a test starts the scenes it wants by hand. */
  waiting(): boolean {
    return false;
  }
  get playingId(): SceneId | null {
    return this.playing;
  }
  sceneTime(): number | null {
    return this.playing ? this.at : null;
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
    this.at = 0;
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

/** The box's keypad (stage 7): open until a test keys a code or steps away. */
class Keypad {
  isOpen = false;
  opened = 0;
  private done: ((code: string | null) => void) | null = null;
  open(onDone: (code: string | null) => void): void {
    this.isOpen = true;
    this.done = onDone;
    this.opened++;
  }
  key(code: string | null): void {
    this.isOpen = false;
    this.done?.(code);
  }
}

/** The Chart House board as Phase 3's runner system reads it at `at` (RunnerSystem.knowledge's board), with no forecast. */
const boardAt = (at: TimePoint): BoardView =>
  boardView(WORLD, at, rotaFor(SEED, at.day, movedLastNight(WORLD, at.day), 'none', () => true), 0, null);

interface RigOptions {
  tp?: TimePoint;
  beats?: Beat[];
  story?: StorySave;
  people?: PeopleState;
  runner?: RunnerSave;
  /** The real cutscene player, on fakes, whose scenes wait on the story's name entry and the crowd's talk (Game's gate). */
  realCutscene?: boolean;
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
    compile: () => Promise.resolve(), timePoint: () => tp, timeScale: () => 1, tier: () => 'high', player, people, dialogue: panel,
    audio: { murmur: () => {}, hush: () => {} }, notify: () => {}, touch: () => false, freeLock: () => {}, requestLock: () => {}, journalOpen: () => false,
  };
  const crowd = new PeopleSystem(host);
  const runnerSys = {
    onSlam: (_inBase: boolean) => {}, onTestResult: (_e: unknown) => {}, canOfferTest: (_tp: TimePoint) => true,
    rotaOn: (day: number) => ({ day, entries: [], unrun: [] }),
    knowledge: (at: TimePoint) => ({ stage: mapStage(runner, run.coreDoorOpen), memory: new MapMemory(), board: boardAt(at) }),
  };
  const night = {
    hiddenIn: -1, husks: [] as HuskView[], views() { return this.husks; }, hideHusk: vi.fn(), burnHusk: vi.fn(), remove: vi.fn(), repel: vi.fn(),
    lure: vi.fn(), watch: vi.fn(), setWalls: vi.fn(), stand: vi.fn(), lanternOn: false, send: vi.fn(), sinkAway: vi.fn(),
  };
  const cutscene = new Cutscene();
  /** The Chart House board's panel (GameUi.board): the lines it was last opened on, and how often it was opened. */
  const board = {
    isOpen: false, lines: [] as readonly string[], opened: 0,
    open(lines: readonly string[]) {
      Object.assign(board, { isOpen: true, lines, opened: board.opened + 1 });
    },
    close() {
      board.isOpen = false;
    },
  };
  const journal = { isOpen: false, close: vi.fn(() => void (journal.isOpen = false)) };
  const ui = {
    notify: vi.fn(), storyView: null as unknown, board, journal, pageOverlay: { isOpen: false }, exitPanel: { isOpen: false }, blackout: { active: false },
    /** GameUi.openBoard: Phase 3's panel, on Phase 3's lines for the board's view at `at`. */
    openBoard: vi.fn((view: BoardView, at: TimePoint) => board.open(boardLines(view, at, WORLD))),
  };
  const run = newRun();
  const clock = { timePoint: () => ({ ...tp }) };
  const doors = new Doors({
    world: WORLD, run, night: night as unknown as NightFlow, exitProp: {} as ExitProp, audio: {} as AudioEngine, viewSeconds: () => 0,
    timePoint: clock.timePoint, notify: (text) => ui.notify(text), won: vi.fn(),
  });
  const kit = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(70, 1.6, 0.1, 130) };
  const props = { apply: vi.fn(), dispose: vi.fn() };
  const names = new Names();
  const keypad = new Keypad();
  const built: { system: StorySystem | null } = { system: null }; // the story system, for the real player's gate
  const real = o.realCutscene
    ? new CutscenePlayer({
      kit, overlay: { show: () => {}, hide: () => {} }, fade: () => {}, people: crowd, audio: { story: vi.fn(), hushStory: vi.fn(), filmFrom: vi.fn() },
      cage: Object.assign(new THREE.Object3D(), { storyPose: vi.fn() }), player, input: () => ({ skipHeld: false }), name: () => story.name,
      anchors: () => ({
        player: { x: player.x, z: player.z, yaw: player.yaw }, npc: (id) => { throw new Error(`${id} is not placed here`); }, place: placeSpot, site: {},
      }),
      // Game's gate: a run system holding time (a talk, the name entry) holds every scene.
      gate: () => ({ talking: crowd.holding() || (built.system?.holding() ?? false), menuOpen: false, blackout: false, hidden: false, tabHidden: false }),
    })
    : null;
  const parts = {
    seed: SEED, world: WORLD, clock, run, player, people: crowd, runner, runnerSys, night, doors,
    ui, audio: { story: vi.fn() }, cutscene: real ?? cutscene, kit, props, names, touch: () => false, endRun: vi.fn(),
    rewriteStart: vi.fn(), takePage: vi.fn(), book: () => ({}), reachEnding: vi.fn(),
    ignite: vi.fn(() => true), husks: vi.fn(), huskDown: vi.fn(), cut: vi.fn(), keypad, lastBullet: vi.fn(),
  } as unknown as StoryParts;
  const system = (built.system = new StorySystem(parts, story, o.beats));
  const frame = (dt: number, jumped: boolean): StepFrame =>
    ({ dt, tp: { ...tp }, jumped, input: {} as StepFrame['input'], player, target: null });
  /** One step of play as Game runs it: the people first, then the story (and the systems between, none here). */
  const step = (dt = STEP, jumped = false): void => {
    const f = frame(dt, jumped);
    crowd.step(f);
    system.step(f);
  };
  /**
   * A flag written by itself is on the step's board within CARDS_EVERY_S (NF-8: the flags are walked a few times a
   * second, not every step): one step that long has it there, whenever in the quarter it was written.
   */
  const settle = (): void => step(CARDS_EVERY_S);
  return { tp, people, runner, story, player, panel, crowd, runnerSys, night, cutscene, real, ui, run, kit, props, names, keypad, parts, system, step, settle };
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
/** The player's own press on `npc`: a talk opens as in ordinary play, and not as the story opens one (talkTo). */
const press = (r: ReturnType<typeof rig>, npc: NpcId): boolean => {
  r.crowd.use({ kind: 'talk', npc }, { tp: { ...r.tp } } as StepFrame);
  return r.crowd.talkingTo === npc;
};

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
  r.cutscene.start('found');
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
    { kind: 'sceneDone', id: 'found', skipped: false },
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

test("stage 5: the beats' context carries the endings book, and a talk's close reaches the beats on the next step, once", () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  const book = { 12: { firstDay: 5, times: 1 } };
  r.parts.book = () => book;
  expect(buildCtx(r.parts, r.story, 0).book).toBe(book);
  r.step();
  expect(press(r, 'bram')).toBe(true);
  r.crowd.endTalk();
  expect(p.heard).toHaveLength(1); // it waits for the step
  r.step();
  expect(p.heard.at(-1)).toEqual([{ kind: 'talkClosed', npc: 'bram', scene: false, story: false }]);
  r.step();
  expect(p.heard.at(-1)).toEqual([]); // once
});

test('BS-3: a talk that closes with a scene waiting says so to the beats, so nobody asks for a keepsake over its first lines', () => {
  const p = probe();
  const r = rig({ beats: [p.beat], realCutscene: true });
  const cut = r.real!;
  r.step();
  expect(cut.waiting()).toBe(false);
  expect(press(r, 'fen')).toBe(true);
  r.crowd.onStory!('fen', ['storyFen'], []); // her last reply's scene (people/lines/fen): it waits for the talk to close
  expect(cut.waiting()).toBe(true);
  cut.startNext(); // the end of a step: the talk holds it
  expect(cut.filming()).toBe(false);
  r.crowd.endTalk();
  r.step();
  expect(p.heard.at(-1)).toEqual([{ kind: 'talkClosed', npc: 'fen', scene: true, story: false }]);
  // A talk that closes with none waiting is ordinary play.
  const plain = rig({ beats: [p.beat], realCutscene: true });
  plain.step();
  expect(press(plain, 'fen')).toBe(true);
  plain.crowd.endTalk();
  plain.step();
  expect(p.heard.at(-1)).toEqual([{ kind: 'talkClosed', npc: 'fen', scene: false, story: false }]);
});

test("NG-6: a talk's close says whether the story opened it, so a talk of the story's that was refused holds nobody's keepsake ask back", () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const p = probe();
  const r = rig({ beats: [p.beat] });
  const closed = (): StoryInput[] | undefined => {
    r.crowd.endTalk();
    r.step();
    return p.heard.at(-1);
  };
  r.step();
  // The story asks for a talk with Mara while the player's own with Rook is open: refused, and only logged.
  expect(press(r, 'rook')).toBe(true);
  p.cues.push([{ kind: 'talk', npc: 'mara' }]);
  r.step();
  expect(warn).toHaveBeenCalledOnce();
  expect(r.crowd.talkingTo).toBe('rook');
  expect(closed()).toEqual([{ kind: 'talkClosed', npc: 'rook', scene: false, story: false }]);
  // The next talk with Mara is the player's own, and closes as ordinary play: nothing of the refused one clings to it.
  expect(press(r, 'mara')).toBe(true);
  expect(closed()).toEqual([{ kind: 'talkClosed', npc: 'mara', scene: false, story: false }]);
  // A talk the story does open says so as it closes; the one after it is the player's again.
  p.cues.push([{ kind: 'talk', npc: 'mara' }]);
  r.step();
  expect(r.crowd.talkingTo).toBe('mara');
  expect(closed()).toEqual([{ kind: 'talkClosed', npc: 'mara', scene: false, story: true }]);
  expect(press(r, 'mara')).toBe(true);
  expect(closed()).toEqual([{ kind: 'talkClosed', npc: 'mara', scene: false, story: false }]);
  expect(warn).toHaveBeenCalledOnce();
});

test('a dawn runs the beats at once on what was already queued, then the dawn, in one batch: nothing is lost or put after it', () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  r.step();
  // The night's last second: a slam, and a talk that closed on a signal, both still waiting for the next step.
  r.runnerSys.onSlam(false);
  r.crowd.onStory!('pell', [], ['board']);
  r.system.onDawn(4);
  expect(p.heard.at(-1)).toEqual([{ kind: 'slam', inBase: false }, { kind: 'signal', signal: 'board', npc: 'pell' }, { kind: 'dawn', cycle: 4 }]);
  r.step();
  expect(p.heard.at(-1)).toEqual([]); // heard once, with the old day's inputs ahead of the new day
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
  r.tp.day = DAYS.whisper;
  setFlag(r.people, mission('trailer'), 1);
  for (const id of ['arrival', 'place', 'test', 'firstrun', 'rescue'] as const) setFlag(r.people, mission(id), 4);
  r.step();
  expect(r.people.story.act).toBe(3);
  // The code and the way out found, on the council's day: Act 4.
  r.tp.day = DAYS.council;
  for (const id of ['whisper', 'ready', 'kill', 'code', 'exit', 'box'] as const) setFlag(r.people, mission(id), 30);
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

test('a wake clears the trail: a follower starts again just behind the player rather than walk the jump through walls', () => {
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
    return { before, after: at(r.crowd.poses, 'ivo')!, player: { x: r.player.x, z: r.player.z } };
  };
  const woke = walk(true);
  // Stage 10: a jump stands him just behind the player (the player faces north), waiting on the fresh trail.
  expect(woke.after).toMatchObject({ motion: 'idle' });
  expect(woke.after.x).toBeCloseTo(woke.player.x, 9);
  expect(woke.after.z).toBeCloseTo(woke.player.z + CONFIG.ESCORT.spacing, 9);
  const walked = walk(false); // the same step as a walk: he keeps up
  expect(walked.after.z).toBeLessThan(walked.before.z);
});

test("the Husk the burn names is seen in the fire until the blaze's flash, then hidden under it until the scene is over (P4-X36)", () => {
  const trap = placeSpot('campfire', 0);
  const p = probe();
  const r = rig({ beats: [p.beat], tp: { day: 22, phase: 'night', t: 40 } });
  r.night.husks = [
    { id: 3, x: trap.x + CONFIG.FIRE.burnRadius * 2, z: trap.z, mode: 'chase' },
    { id: 7, x: trap.x + 0.4, z: trap.z, mode: 'chase' },
  ];
  // The cue's own Husk, whichever stands nearest the trap: the beat's pick is the one rule (Task 12 review, Minor 1).
  p.cues.push([], [{ kind: 'scene', id: 'huskBurns', site: { trap }, husk: 3 }]);
  r.step();
  r.step();
  expect(r.cutscene.played.at(-1)).toEqual({ id: 'huskBurns', site: { trap } });
  expect(r.cutscene.firsts.at(-1)).toBe(false); // a scene's cue waits its turn: only an ending's movie goes first (stage 10)
  expect(r.night.hideHusk).not.toHaveBeenCalled(); // visible until the scene starts
  expect(r.night.burnHusk).not.toHaveBeenCalled(); // and not burning yet
  // The scene's own flash says when: the blaze, as the whole dead end goes up.
  const flash = burnHideAt(sceneFor('huskBurns'));
  expect(flash).toBe(sceneFor('huskBurns').cues.find((c) => c.kind === 'flash')!.t);
  expect(flash).toBeGreaterThan(sceneFor('huskBurns').lines[0].t); // after "It's right there"
  r.cutscene.start('huskBurns');
  expect(r.night.burnHusk).toHaveBeenCalledExactlyOnceWith(3); // held for the burn from the scene's start: its figure burns
  r.system.draw();
  expect(r.night.hideHusk).not.toHaveBeenCalled(); // in the fire for its first line
  r.cutscene.at = flash - 0.05;
  r.system.draw();
  expect(r.night.hideHusk).not.toHaveBeenCalled();
  r.cutscene.at = flash;
  r.system.draw(); // the frame the flash is full white
  expect(r.night.hideHusk).toHaveBeenCalledExactlyOnceWith(3);
  r.cutscene.at = flash + 1;
  r.system.draw();
  expect(r.night.hideHusk).toHaveBeenCalledOnce(); // hidden once, and it stays hidden
  r.cutscene.end();
  r.step(); // the beat's removeHusk comes with this step; the hide is let go of
  expect(r.night.hideHusk).toHaveBeenLastCalledWith(null);
  expect(r.night.burnHusk).toHaveBeenLastCalledWith(null); // and so is the burn
  expect(r.night.burnHusk).toHaveBeenCalledTimes(2);

  // Skipped before the flash: hidden as the scene ends, so no frame shows it standing in the spent trap.
  p.cues.push([{ kind: 'scene', id: 'huskBurns', site: { trap }, husk: 7 }]);
  r.step();
  r.night.hideHusk.mockClear();
  r.cutscene.start('huskBurns');
  r.cutscene.at = 1;
  r.system.draw();
  expect(r.night.hideHusk).not.toHaveBeenCalled();
  r.cutscene.end();
  expect(r.night.hideHusk).toHaveBeenCalledExactlyOnceWith(7);
  r.step();
  expect(r.night.hideHusk).toHaveBeenLastCalledWith(null);
});

test('burnHideAt is the scene\'s first flash, and its first frame when it has none', () => {
  const plain = { ...sceneFor('huskBurns'), cues: sceneFor('huskBurns').cues.filter((c) => c.kind !== 'flash') };
  expect(burnHideAt(plain)).toBe(0);
  const twice = { ...plain, cues: [...plain.cues, { t: 5, kind: 'flash' as const, over: 0.2 }, { t: 2, kind: 'flash' as const, over: 0.2 }] };
  expect(burnHideAt(twice)).toBe(2);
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

test("a scene's last frame of props stays laid over the beats' until they have heard it end: a beam it put in never blinks out (Task 35)", () => {
  const mine: PropView = { id: 'timber', state: 'jammed', x: 1, z: 2, yaw: 0 };
  const theirs: PropView = { ...mine, key: 'timber.gateN' };
  let over = false;
  const beat: Beat = {
    id: 'beams',
    step(_c, inputs) {
      if (inputs.some((i) => i.kind === 'sceneDone' && i.id === 'finalStart')) over = true;
    },
    props: () => (over ? [theirs] : []),
  };
  const r = rig({ beats: [beat] });
  r.step();
  r.cutscene.start('finalStart');
  r.cutscene.props!.apply([mine]); // its last frame: the beam in
  expect(r.props.apply).toHaveBeenLastCalledWith([mine]);
  // It ends in a draw, before the beats can hear it: its props cleared and the beats' drawn, the beam stays.
  r.cutscene.end();
  r.cutscene.props!.apply([]);
  expect(r.props.apply).toHaveBeenLastCalledWith([mine]);
  r.system.draw();
  expect(r.props.apply).toHaveBeenLastCalledWith([mine]);
  // The next step the beats have heard it, and their own beam takes over.
  r.step();
  r.system.draw();
  expect(r.props.apply).toHaveBeenLastCalledWith([theirs]);
  r.step();
  r.system.draw();
  expect(r.props.apply).toHaveBeenLastCalledWith([theirs]);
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

test("once Found is over the start save is written again, before Rook's rules are heard: a day-1 reload never plays it twice", () => {
  // Rook's first talk can be left by Esc, with the arrival still open: the scene was seen all the same.
  const r = rig({ beats: [] });
  r.step();
  expect(r.parts.rewriteStart).not.toHaveBeenCalled();
  setFlag(r.people, mission('trailer'), 1);
  r.step();
  r.step();
  expect(r.parts.rewriteStart).toHaveBeenCalledOnce();
  // The arrival, done later, is written too, once.
  setFlag(r.people, mission('arrival'), 1);
  r.step();
  r.step();
  expect(r.parts.rewriteStart).toHaveBeenCalledTimes(2);
  // A run that starts with Found seen writes nothing until the arrival is done.
  const seen = newPeople();
  setFlag(seen, mission('trailer'), 1);
  const back = rig({ beats: [], people: livePeople(seen) });
  back.step();
  expect(back.parts.rewriteStart).not.toHaveBeenCalled();
  setFlag(back.people, mission('arrival'), 1);
  back.step();
  expect(back.parts.rewriteStart).toHaveBeenCalledOnce();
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
  // Act 4: the code and the way out found, and the council's day, at the evening fire (SE-2: he calls it at dusk).
  r.tp.day = DAYS.council;
  r.tp.phase = 'dusk';
  for (const id of ['trailer', 'arrival', 'place', 'test', 'firstrun', 'rescue', 'whisper', 'ready', 'kill', 'code', 'exit', 'box'] as const) {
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

// --- The story acting on the world (Task 34) -------------------------------------------------------------------------

/** No pause but what the story's own system holds: Game's scene gate with nothing else up. */
const gateWith = (talking: boolean) => ({ talking, menuOpen: false, blackout: false, hidden: false, tabHidden: false });

test('a page cue sets the page and toasts once: the run takes it once, with its own count toast, and nothing else says it', () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  p.cues.push([{ kind: 'page', page: 5 }]);
  r.step();
  r.step();
  // Game.takePage marks the page held, opens it on the overlay and toasts "Page n/6" (null: no story toast of its own).
  expect(r.parts.takePage).toHaveBeenCalledExactlyOnceWith(5, null);
  expect(r.ui.notify).not.toHaveBeenCalled();
});

test("a board cue opens Phase 3's board with today's lines, only within reach of it (P4-PF11): Pell's walk there, end to end", () => {
  const r = rig({ beats: makeAct1Beats().filter((b) => b.id === 'act1.board') });
  Object.assign(r.player, westOfYard(5)); // nowhere near it
  r.crowd.onStory!('pell', [], ['board']); // her reply asks for the board
  r.step();
  r.step();
  expect(r.ui.board.opened).toBe(0);
  // At the board, with the journal open: the journal is put away, as an E press puts it, and the board opens.
  r.ui.journal.isOpen = true;
  Object.assign(r.player, { x: CHART_BOARD.x, z: CHART_BOARD.z });
  r.step();
  const today = { ...r.tp };
  expect(r.ui.journal.isOpen).toBe(false);
  expect(r.ui.openBoard).toHaveBeenCalledExactlyOnceWith(boardAt(today), today);
  expect(r.ui.board.lines).toEqual(boardLines(boardAt(today), today, WORLD));
  expect(r.ui.board.lines[0]).toMatch(new RegExp(`^Night ${today.day} \\(tonight\\): `));
  r.step();
  expect(r.ui.board.opened).toBe(1); // once
  // A board cue that comes with the player away from the board opens nothing.
  const p = probe();
  const away = rig({ beats: [p.beat] });
  Object.assign(away.player, westOfYard(5));
  p.cues.push([{ kind: 'board' }]);
  away.step();
  expect(away.ui.board.opened).toBe(0);
});

test('a name entry blocks scenes until named: a scene asked for with it waits, and plays once the name is given', () => {
  const p = probe();
  const r = rig({ beats: [p.beat], realCutscene: true });
  const cut = r.real!;
  p.cues.push([{ kind: 'nameEntry', suggestion: 'Ash' }, { kind: 'scene', id: 'nameFlash' }]);
  r.step();
  expect(r.names.isOpen).toBe(true);
  expect(sceneMayStart(gateWith(r.system.holding()))).toBe(false);
  for (let i = 0; i < 3; i++) cut.startNext(); // the end of each step: the scene waits its turn
  expect(cut.filming()).toBe(false);
  r.names.type('Sable');
  cut.startNext();
  expect(cut.playingId).toBe('nameFlash');
});

test('a name entry asked for during a talk or a scene waits, and opens once neither is up (P4-X17)', () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  r.step();
  expect(r.crowd.talkTo('rook')).toBe(true);
  p.cues.push([{ kind: 'nameEntry', suggestion: 'Ash' }]);
  r.step();
  r.step();
  expect(r.names.opened).toBe(0);
  r.crowd.endTalk();
  r.step();
  expect(r.names.opened).toBe(1);
  expect(r.names.suggestion).toBe('Ash');
  r.names.type('Sable');
  // A talk the same step opened (a talk cue ahead of it) holds it too.
  p.cues.push([{ kind: 'talk', npc: 'rook' }, { kind: 'nameEntry', suggestion: 'Robin' }]);
  r.step();
  expect(r.crowd.talkingTo).toBe('rook');
  expect(r.names.opened).toBe(1);
  r.crowd.endTalk();
  r.step();
  expect(r.names.opened).toBe(2);
  expect(r.names.suggestion).toBe('Robin');
  r.names.type('Sable');
  // A scene up.
  r.cutscene.playing = 'found';
  p.cues.push([{ kind: 'nameEntry', suggestion: 'Sam' }]);
  r.step();
  expect(r.names.opened).toBe(2);
  r.cutscene.end();
  r.step();
  expect(r.names.opened).toBe(3);
  expect(r.names.suggestion).toBe('Sam');
  // One already open is not opened again.
  p.cues.push([{ kind: 'nameEntry', suggestion: 'Jo' }]);
  r.step();
  r.step();
  expect(r.names.opened).toBe(3);
});

test('an old save that passed the test unnamed is asked for a name once, at the first safe moment: by day, in the base, nothing up (P4-X17)', () => {
  const people = livePeople(newPeople());
  for (const id of ['trailer', 'arrival', 'place', 'test'] as const) setFlag(people, mission(id), 2);
  const p = probe();
  const nameBeat = makeAct1Beats().find((b) => b.id === 'act1.name')!; // the beat the name goes to
  const r = rig({ beats: [p.beat, nameBeat], people, tp: { day: 3, phase: 'night', t: 40 } });
  r.step();
  expect(r.names.opened).toBe(0); // at night
  r.tp.phase = 'day';
  Object.assign(r.player, westOfYard(5));
  r.step();
  expect(r.names.opened).toBe(0); // out of the base
  Object.assign(r.player, cellCenter(YARD_CENTRE));
  for (const up of [r.ui.journal, r.ui.board, r.ui.pageOverlay, r.ui.exitPanel]) {
    up.isOpen = true;
    r.step();
    up.isOpen = false;
  }
  r.ui.blackout.active = true;
  r.step();
  r.ui.blackout.active = false;
  expect(r.names.opened).toBe(0); // a menu or a fade up
  r.cutscene.playing = 'found';
  r.step();
  r.cutscene.end();
  expect(r.crowd.talkTo('rook')).toBe(true);
  r.step();
  r.crowd.endTalk();
  expect(r.names.opened).toBe(0); // a scene, then a talk
  r.step();
  expect(r.names.opened).toBe(1);
  expect(r.names.suggestion).toBe(suggestName(SEED));
  r.names.type('Sable');
  r.step();
  expect(p.heard.at(-1)).toContainEqual({ kind: 'named', name: 'Sable' });
  expect(r.story.name).toBe('Sable');
  expect(hasFlag(r.people, F.named)).toBe(true);
  for (let i = 0; i < 5; i++) r.step();
  expect(r.names.opened).toBe(1); // once
  // A save with a name, or one short of the test, is never asked.
  const named = rig({ beats: [], people, story: { ...newStory(), name: 'Ash' } });
  const fresh = rig({ beats: [] });
  for (const s of [named, fresh]) for (let i = 0; i < 3; i++) s.step();
  expect(named.names.opened + fresh.names.opened).toBe(0);
});

test("the Husk and end cues reach the night and the run's end with the cue's own values", () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  const fire = placeSpot('campfire', 0), gate = placeSpot('gateN', 0);
  const ending: Ending = { out: ['rook', 'mara'], stayed: ['sol'], lost: ['ivo'] };
  p.cues.push([
    { kind: 'repel', x: fire.x, z: fire.z, yaw: fire.yaw, reach: CONFIG.FIRE.repelReach, seconds: CONFIG.FIRE.repelSeconds },
    { kind: 'lure', x: gate.x, z: gate.z, radius: CONFIG.FIRE.hear, nearest: false },
    { kind: 'watch', at: { x: gate.x, z: gate.z } },
    { kind: 'removeHusk', id: 9 },
    { kind: 'end', n: 3, ending },
  ]);
  r.step();
  expect(r.night.repel).toHaveBeenCalledExactlyOnceWith(fire.x, fire.z, fire.yaw, CONFIG.FIRE.repelReach, CONFIG.FIRE.repelSeconds);
  expect(r.night.lure).toHaveBeenCalledExactlyOnceWith(gate.x, gate.z, CONFIG.FIRE.hear, false);
  expect(r.night.watch).toHaveBeenCalledExactlyOnceWith({ x: gate.x, z: gate.z });
  expect(r.night.remove).toHaveBeenCalledExactlyOnceWith(9);
  expect(r.parts.endRun).toHaveBeenCalledExactlyOnceWith(3, ending);
});

test("stage 6's cues reach their parts: ignite, the stood Husks, one sunk, and the cut", () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  const stand = [{ id: 4, x: 1, z: 2, yaw: 0.5 }, { id: 7, x: -1, z: 2, yaw: -0.5 }];
  p.cues.push([{ kind: 'ignite', id: 'root.2' }, { kind: 'husks', stand }, { kind: 'huskDown', id: 4 }, { kind: 'cut' }]);
  r.step();
  expect(r.parts.ignite).toHaveBeenCalledExactlyOnceWith('root.2');
  expect(r.parts.husks).toHaveBeenCalledExactlyOnceWith(stand);
  expect(r.parts.huskDown).toHaveBeenCalledExactlyOnceWith(4);
  expect(r.parts.cut).toHaveBeenCalledExactlyOnceWith();
});

test('NG-3: a cut that is black at once tells its part so, and a place that lands level puts the look on the horizon; plain ones do as they did', () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  Object.assign(r.parts.player, { pitch: 1.1 });
  p.cues.push([{ kind: 'cut', atOnce: true }, { kind: 'place', spot: { x: 3, z: -4, yaw: 0.5 }, level: true }]);
  r.step();
  expect(r.parts.cut).toHaveBeenCalledExactlyOnceWith(true);
  expect(r.parts.player).toMatchObject({ x: 3, z: -4, yaw: 0.5, pitch: 0 });
  Object.assign(r.parts.player, { pitch: 0.7 });
  p.cues.push([{ kind: 'place', spot: { x: 5, z: -6, yaw: 1 } }]);
  r.step();
  expect(r.parts.player).toMatchObject({ x: 5, z: -6, yaw: 1, pitch: 0.7 }); // the gun line's place: the look left as it was
});

test('a host lacking the stage 6 parts does nothing on their cues', () => {
  const lacking = {} as unknown as StoryParts;
  for (const cue of [{ kind: 'ignite', id: 'root.0' }, { kind: 'husks', stand: [] }, { kind: 'huskDown', id: 1 }, { kind: 'cut' }] as const) {
    expect(() => runCue(lacking, cue)).not.toThrow();
  }
});

test("stage 7: a keypad cue opens the box's keypad once, holds time while it is up, and what is keyed reaches the beats as a keyed input", () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  p.cues.push([{ kind: 'keypad' }]);
  r.step();
  expect(r.keypad.opened).toBe(1);
  expect(r.system.holding()).toBe(true);
  r.step();
  expect(r.keypad.opened).toBe(1);
  r.keypad.key('SLICO');
  expect(r.system.holding()).toBe(false);
  r.step();
  expect(p.heard.at(-1)).toEqual([{ kind: 'keyed', code: 'SLICO' }]);
  r.step();
  expect(p.heard.at(-1)).toEqual([]);
  // Stepped away: null.
  p.cues.push([{ kind: 'keypad' }]);
  r.step();
  expect(r.keypad.opened).toBe(2);
  r.keypad.key(null);
  r.step();
  expect(p.heard.at(-1)).toEqual([{ kind: 'keyed', code: null }]);
});

test('stage 7: a keypad cue with one already open, or with no keypad, answers null on the next step and does not throw', () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  p.cues.push([{ kind: 'keypad' }]);
  r.step();
  p.cues.push([{ kind: 'keypad' }]);
  r.step();
  expect(r.keypad.opened).toBe(1);
  r.step();
  expect(p.heard.at(-1)).toEqual([{ kind: 'keyed', code: null }]);
  r.keypad.key('SLICO');
  r.step();
  expect(p.heard.at(-1)).toEqual([{ kind: 'keyed', code: 'SLICO' }]);
  // A host with no keypad.
  const q = probe();
  const bare = rig({ beats: [q.beat] });
  delete (bare.parts as { keypad?: unknown }).keypad;
  q.cues.push([{ kind: 'keypad' }]);
  expect(() => bare.step()).not.toThrow();
  expect(bare.system.holding()).toBe(false);
  bare.step();
  expect(q.heard.at(-1)).toEqual([{ kind: 'keyed', code: null }]);
});

test("stage 7: the last bullet's cue calls the run's lastBullet once, and a host lacking it does nothing", () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  p.cues.push([{ kind: 'lastBullet' }]);
  r.step();
  expect(r.parts.lastBullet).toHaveBeenCalledExactlyOnceWith();
  r.step();
  expect(r.parts.lastBullet).toHaveBeenCalledOnce();
  expect(() => runCue({} as unknown as StoryParts, { kind: 'lastBullet' })).not.toThrow();
  expect(() => runCue({} as unknown as StoryParts, { kind: 'keypad' })).not.toThrow();
});

test("a shot (fire) reaches the next step's inputs with its yaw and pitch", () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  r.step();
  r.system.fire(0.5, -0.1);
  r.step();
  expect(p.heard.at(-1)).toContainEqual({ kind: 'fire', yaw: 0.5, pitch: -0.1 });
  r.step();
  expect(p.heard.at(-1)).not.toContainEqual({ kind: 'fire', yaw: 0.5, pitch: -0.1 });
});

test("a freed cue tells the host whose Husk was shot at the exit, and a host lacking the part does nothing (SP-3)", () => {
  const freed = vi.fn();
  runCue({ freed } as unknown as StoryParts, { kind: 'freed', who: 'cass' });
  expect(freed).toHaveBeenCalledExactlyOnceWith('cass');
  expect(() => runCue({} as unknown as StoryParts, { kind: 'freed', who: 'you' })).not.toThrow();
});

test("an ending cue reaches the run's reachEnding once, with its number (stage 3, Task 6)", () => {
  const reachEnding = vi.fn();
  runCue({ reachEnding } as unknown as StoryParts, { kind: 'ending', n: 17 });
  expect(reachEnding).toHaveBeenCalledExactlyOnceWith(17, undefined); // no site: the ending's own defaults (stage 10)
  // Through the story system, as a beat cues it.
  const p = probe();
  const r = rig({ beats: [p.beat] });
  p.cues.push([{ kind: 'ending', n: 17 }]);
  r.step();
  expect(r.parts.reachEnding).toHaveBeenCalledExactlyOnceWith(17, undefined);
});

test("stage 10: an ending's cue carries its movie's site, and a Husk is sent home and sunk through the night", () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  const S = { site: { x: 3, z: 4, yaw: 0.5 }, crowd: ['tove' as const] };
  const P = { x: 10, z: -6 };
  p.cues.push([{ kind: 'ending', n: 13, site: S }, { kind: 'home', id: 3, at: P }, { kind: 'sinkHusk', id: 3 }]);
  r.step();
  expect(r.parts.reachEnding).toHaveBeenCalledExactlyOnceWith(13, S);
  expect(r.night.send).toHaveBeenCalledExactlyOnceWith(3, P);
  expect(r.night.sinkAway).toHaveBeenCalledExactlyOnceWith(3);
  r.step();
  expect(r.night.send).toHaveBeenCalledOnce();
});

test("NG-1: the beats see a thumb's look as coarse, from the touch controls being the ones in use", () => {
  const r = rig();
  expect(buildCtx(r.parts, r.story, 0).player.coarse).toBe(false);
  r.parts.touch = () => true;
  expect(buildCtx(r.parts, r.story, 0).player.coarse).toBe(true);
});

test("stage 10: the beats see the lantern lit or not, as the night has it", () => {
  const r = rig();
  expect(buildCtx(r.parts, r.story, 0).player.lantern).toBe(false);
  r.night.lanternOn = true;
  expect(buildCtx(r.parts, r.story, 0).player.lantern).toBe(true);
});

test("stage 10: the story system owns the endings' movies: a movie's scene done lets its ending go on, and the beats still hear it", () => {
  const p = probe();
  const r = rig({ beats: [p.beat] });
  r.step();
  const S = { site: { x: 3, z: 4, yaw: 0 } };
  const then = vi.fn();
  expect(r.system.movies.reach(13, then, S)).toBe(true);
  expect(r.cutscene.played).toEqual([{ id: 'end13', site: S }]);
  expect(r.cutscene.firsts).toEqual([true]); // Task 9: ahead of any scene waiting, for the ending is reached now
  expect(r.system.movies.pending).toBe(13);
  r.cutscene.start('found'); // another scene ends first: the movie still waits
  r.cutscene.end();
  expect(then).not.toHaveBeenCalled();
  r.cutscene.start('end13');
  expect(then).not.toHaveBeenCalled();
  r.cutscene.onDone!('end13', false, []);
  expect(then).toHaveBeenCalledOnce();
  expect(r.system.movies.pending).toBeNull();
  r.step();
  expect(p.heard.at(-1)).toContainEqual({ kind: 'sceneDone', id: 'end13', skipped: false });
  // In the book, nothing plays: the run goes on as it did before the movies.
  (r.parts as { book: () => EndingsBook }).book = () => ({ 13: { firstDay: 2, times: 1 } });
  expect(r.system.movies.reach(13, then, S)).toBe(false);
  expect(r.cutscene.played).toHaveLength(1);
});

test("the core door's cue opens it through the doors, for Phase 3's map stage: the root wall over it burnt, end to end", () => {
  const runner = newRunner();
  becomeRunner(runner, 3, 25);
  const people = livePeople(newPeople());
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('ready') + 1)) setFlag(people, mission(id), 1);
  const r = rig({ beats: makeRootBeats(), runner, people, tp: { day: DAYS.whisper, phase: 'day', t: 300 } });
  r.story.items.swings = 6;
  const right = rootWalls(WORLD)[0];
  Object.assign(r.player, { x: right.at.x, z: right.at.z, crouched: true }); // crouched at the root wall over the door
  r.step();
  expect(mapStage(runner, r.run.coreDoorOpen)).toBe(1);
  const burn = r.system.anchors(r.tp).find((a) => a.target.kind === 'story' && a.target.use === 'burnRoot');
  expect(r.system.use(burn!.target)).toBe(true);
  r.step();
  expect(r.parts.ignite).toHaveBeenCalledExactlyOnceWith('root.0');
  expect(r.story.items.swings).toBe(5);
  setBroken(r.people, 'root.0', DAYS.whisper, 'burnt'); // as BreakSystem does when the burn is done
  r.step();
  expect(r.cutscene.played.at(-1)?.id).toBe('coreDoor');
  expect(r.run.coreDoorOpen).toBe(false); // its scene plays first
  r.cutscene.start('coreDoor');
  r.cutscene.end();
  r.step();
  expect(r.run.coreDoorOpen).toBe(true);
  expect(hasFlag(r.people, mission('kill'))).toBe(true);
  expect(r.night.setWalls).toHaveBeenCalledOnce(); // the Husks path through it at once
  expect(r.ui.notify).toHaveBeenCalledWith('The sealed door grinds open.');
  expect(mapStage(runner, r.run.coreDoorOpen)).toBe(3);
});

test('the swing outranks hiding and talking only while a Husk is within reach, and its anchor sits at the nearest Husk', () => {
  const { swingReach, repelReach, repelSeconds } = CONFIG.FIRE;
  const r = rig({ beats: makeFireBeats(), tp: { day: DAYS.whisper, phase: 'day', t: 300 } });
  r.story.items.swings = 3;
  const target = (extra: ReturnType<typeof talkAnchors> = []) => findInteraction(r.player, WORLD, r.run, r.tp, [...r.system.anchors(r.tp), ...extra]);
  const swings = () => r.system.anchors(r.tp).filter((a) => a.target.kind === 'story' && a.target.use === 'swing');
  const husk = (id: number, at: { x: number; z: number }): HuskView => ({ id, x: at.x, z: at.z, mode: 'chase' });

  // A hiding spot: the player in its cell, a metre short of its wall and facing it.
  const spot = WORLD.hideSpots[0];
  const wall = anchorOf(spot.cell, spot.side), mid = cellCenter(spot.cell);
  const len = Math.hypot(wall.x - mid.x, wall.z - mid.z);
  const ux = (wall.x - mid.x) / len, uz = (wall.z - mid.z) / len;
  Object.assign(r.player, { x: wall.x - ux, z: wall.z - uz, yaw: Math.atan2(ux, -uz) });
  r.step();
  expect(target()).toEqual({ kind: 'hide', spot: spot.id });
  // A Husk between the player and the wall: E swings, and the swing's anchor is where the Husk stands.
  r.night.husks = [husk(4, { x: r.player.x + ux * 0.5, z: r.player.z + uz * 0.5 })];
  r.step();
  expect(target()).toMatchObject({ kind: 'story', use: 'swing' });
  expect(swings()).toEqual([expect.objectContaining({ x: r.night.husks[0].x, z: r.night.husks[0].z, reach: swingReach })]);
  // It backs off past the swing's reach: E hides again.
  r.night.husks = [husk(4, { x: r.player.x - ux * (swingReach + 0.5), z: r.player.z - uz * (swingReach + 0.5) })];
  r.step();
  expect(swings()).toEqual([]);
  expect(target()).toEqual({ kind: 'hide', spot: spot.id });

  // Someone in the base: the player a metre short of them and facing them, with Husks on that line, in view and clear.
  const who = r.crowd.poses.find((q) => q.onStage && q.activity !== 'away' && isYard(worldToCell(q.x, q.z)))!;
  Object.assign(r.player, { x: who.x - 1, z: who.z, yaw: Math.PI / 2 }); // looking along +x, at them
  const ahead = (m: number) => ({ x: r.player.x + m, z: r.player.z });
  for (const m of [swingReach - 0.2, swingReach + 0.5]) {
    expect(segmentClear(wallsAt(WORLD, r.tp, r.run), r.player.x, r.player.z, ahead(m).x, ahead(m).z)).toBe(true);
  }
  r.night.husks = [];
  r.step();
  expect(target(talkAnchors(r.crowd.poses))).toMatchObject({ kind: 'talk' });
  r.night.husks = [husk(5, ahead(swingReach + 0.5))]; // in view and on a clear line, but out of reach
  r.step();
  expect(target(talkAnchors(r.crowd.poses))).toMatchObject({ kind: 'talk' });
  r.night.husks = [husk(6, ahead(swingReach - 0.1)), husk(5, ahead(swingReach - 0.2))];
  r.step();
  const press = target(talkAnchors(r.crowd.poses));
  expect(press).toMatchObject({ kind: 'story', use: 'swing' });
  expect(swings()).toEqual([expect.objectContaining({ x: r.night.husks[1].x, z: r.night.husks[1].z })]); // at the nearer
  // The press is the swing's alone: the night drives back what is ahead for the fire's seconds, and one swing is spent.
  expect(r.system.use(press!)).toBe(true);
  r.step();
  expect(r.night.repel).toHaveBeenCalledExactlyOnceWith(r.player.x, r.player.z, r.player.yaw, repelReach, repelSeconds);
  expect(r.story.items.swings).toBe(2);
});

test('the slope beyond the exit is in the scene from the start, hidden; the ending shows it, and it stays for the run that ends there', () => {
  const r = rig({ beats: [] });
  const beyond = r.kit.scene.getObjectByName('beyond');
  expect(beyond?.visible).toBe(false);
  r.step();
  r.system.draw();
  expect(beyond?.visible).toBe(false);
  // The ending's frame names it: it shows, and the story's props view (which draws no slope) gets the frame as ever.
  const shown: PropView = { id: 'beyond', state: 'on', ...placeSpot('gateN', 0) };
  r.cutscene.playing = 'ending';
  r.cutscene.props!.apply([shown]);
  expect(beyond?.visible).toBe(true);
  expect(r.props.apply).toHaveBeenLastCalledWith([shown]);
  // Over: the scene's props are cleared, but the run is won out on the grass, so the slope stays to its end.
  r.cutscene.end();
  r.cutscene.props!.apply([]);
  r.system.draw();
  expect(beyond?.visible).toBe(true);
  r.system.dispose();
  expect(beyond?.parent).toBeNull();
});

test("a talk the story cues that cannot open is logged with the person's id, and one that opens says nothing", () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const p = probe();
  const r = rig({ beats: [p.beat] });
  r.step();
  expect(r.crowd.talkTo('rook')).toBe(true); // a talk already open: no other opens
  p.cues.push([{ kind: 'talk', npc: 'mara' }]);
  r.step();
  expect(warn).toHaveBeenCalledOnce();
  expect(String(warn.mock.calls[0][0])).toContain('"mara"');
  r.crowd.endTalk();
  p.cues.push([{ kind: 'talk', npc: 'mara' }]);
  r.step();
  expect(r.crowd.talkingTo).toBe('mara');
  expect(warn).toHaveBeenCalledOnce();
});

test('each step gives the UI the board (stage 2, Task 9): the warnings up, the pin while its mission is open, and the tab from the board', () => {
  const people = livePeople(newPeople());
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('whisper') + 1)) setFlag(people, mission(id), 1); // ready and code open
  const story = newStory();
  story.outRow = 1; // last night out
  const r = rig({ beats: [], people, story });
  const view = () => r.ui.storyView as StoryView;
  r.step();
  expect(view().board.warnings.map((c) => c.id)).toEqual(['rest']);
  expect([view().board.main?.id, view().board.pinned]).toEqual(['ready', 'ready']);
  expect(view().missions).toEqual(missionsTab(view().board, people.story.flags));
  r.system.pin('code');
  expect(story.pin).toBe('code');
  r.step();
  expect(view().board.pinned).toBe('code');
  expect(view().missions).toEqual(missionsTab(view().board, people.story.flags));
  expect(view().missions.pinned).toBe('code');
  // Done: no longer on the board, so the pin comes off at the next step, and the main card is pinned again.
  setFlag(people, mission('code'), 2);
  r.settle();
  expect(story.pin).toBeNull();
  expect(view().board.pinned).toBe('ready');
  // boardView passes the Today and Tonight lines through.
  const board = r.system.boardView('Today: Farming with Bram.', 'Night 2 (tonight): zone A moves.');
  expect([board.today, board.tonight, board.main?.id]).toEqual(['Today: Farming with Bram.', 'Night 2 (tonight): zone A moves.', 'ready']);
});

test("a request past the board's three keeps its pin, and its guide arrow works while pinned (SP-1)", () => {
  // The review's scenario: ending 9 in the book, Lio's and Hollis's memories given back, Rook's and Mara's cards carried.
  const people = livePeople(newPeople());
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('firstrun') + 1)) setFlag(people, mission(id), 3);
  for (const npc of ['rook', 'mara', 'lio', 'hollis']) setFlag(people, `ask.${npc}`, 5);
  for (const id of ['memlio', 'memhollis'] as const) setFlag(people, mission(id), 9);
  const story = newStory();
  const r = rig({ beats: [truckBeat()], people, story, tp: { day: 10, phase: 'day', t: 30 } });
  (r.parts as { book: () => EndingsBook }).book = () => ({ 9: { firstDay: 8, times: 1 } });
  const view = () => r.ui.storyView as StoryView;
  r.step();
  expect(view().board.requests.map((c) => c.id)).toEqual(['falsename', 'memrook', 'memmara']);
  expect(view().missions.more.map((c) => c.id)).toEqual(['oldcamp', 'truck']);
  r.system.pin('truck');
  for (let i = 0; i < 3; i++) r.step();
  expect(story.pin).toBe('truck');
  expect([view().board.pinned, view().missions.pinned]).toEqual(['truck', 'truck']);
  // The truck's beat points the pin at the first part still lying out.
  expect(view().hud?.target).toMatchObject({ mission: 'truck', label: 'the dead tree' });
  // Done: the pin comes off as any done mission's does.
  setFlag(people, mission('truck'), 10);
  r.settle();
  expect(story.pin).toBeNull();
});

test('a memory card you were following stays listed and pinned when Tove is found, and when ending 9 opens the false name (UI-3)', () => {
  const people = livePeople(newPeople());
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('firstrun') + 1)) setFlag(people, mission(id), 3);
  for (const npc of ['rook', 'mara', 'ivo']) setFlag(people, `ask.${npc}`, 5);
  const story = newStory();
  const r = rig({ beats: [], people, story, tp: { day: 6, phase: 'day', t: 30 } });
  let book: EndingsBook = {};
  (r.parts as { book: () => EndingsBook }).book = () => book;
  const view = () => r.ui.storyView as StoryView;
  const ids = (cards: readonly { id: string }[]): string[] => cards.map((c) => c.id);
  /** Ivo's memory card as the Missions tab draws it now: on the page, and reading Pinned in place of its button. */
  const ivoPinned = (): boolean => {
    const card = missionsHtml(view().missions).split('<div class="journal-mission ').find((c) => c.includes(GRAPH.def('memivo').title));
    return card !== undefined && card.includes('>Pinned<') && !card.includes('data-pin');
  };
  r.system.pin('memivo');
  r.step();
  expect(ids(view().board.requests)).toEqual(['memrook', 'memmara', 'memivo']);
  expect(ivoPinned()).toBe(true);
  // Tove is found at her gate: her card takes the board's first place, and Ivo's memory is left off it.
  setFlag(people, cameFlag('tove'), 6);
  r.settle();
  for (let i = 0; i < 3; i++) r.step();
  expect(ids(view().board.requests)).toEqual(['meettove', 'memrook', 'memmara']);
  expect(ids(view().missions.more)).toEqual(['memivo']);
  expect([story.pin, view().board.pinned]).toEqual(['memivo', 'memivo']);
  expect(ivoPinned()).toBe(true);
  // Ending 9 in the book opens the false name as well: two memory cards are left off now, both listed, the pin where it was.
  book = { 9: { firstDay: 6, times: 1 } };
  for (let i = 0; i < 3; i++) r.step();
  expect(ids(view().board.requests)).toEqual(['meettove', 'falsename', 'memrook']);
  expect(ids(view().missions.more)).toEqual(['memmara', 'memivo']);
  expect([story.pin, view().board.pinned]).toEqual(['memivo', 'memivo']);
  expect(ivoPinned()).toBe(true);
  const html = missionsHtml(view().missions);
  for (const id of ['memmara', 'memivo'] as const) expect(html, id).toContain(GRAPH.def(id).title);
  expect(html).toContain('data-pin="memmara"');
});

test('a step with nothing changed builds no board, no Missions tab and no overheard lines; a flag, the day, the book, the pin, trust or a night out builds them again, once (GM-11)', () => {
  const people = livePeople(newPeople());
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('firstrun') + 1)) setFlag(people, mission(id), 3);
  for (const npc of ['rook', 'mara']) setFlag(people, `ask.${npc}`, 5);
  const story = newStory();
  const r = rig({ beats: [], people, story, tp: { day: 6, phase: 'day', t: 30 } });
  let book: EndingsBook = {};
  (r.parts as { book: () => EndingsBook }).book = () => ({ ...book }); // a new object at every call, as the session's book is
  const view = () => r.ui.storyView as StoryView;
  const built = () => [view().board, view().missions, view().overheard] as const;
  /** Steps on: the views are the very objects of the step before, so nothing was built. */
  const still = (why: string): void => {
    const was = built();
    for (let i = 0; i < 4; i++) r.step();
    built().forEach((v, i) => expect(v, `${why}: view ${i}`).toBe(was[i]));
  };
  /** `change` is seen at the next step: all three views are new objects; then nothing is built until the next change. */
  const rebuilt = (why: string, change: () => void, next: () => void = r.step): void => {
    const was = built();
    change();
    next();
    built().forEach((v, i) => expect(v, `${why}: view ${i}`).not.toBe(was[i]));
    still(`after ${why}`);
  };
  /** A flag written by itself is seen within a quarter second (NF-8), and builds the views once, as any change does. */
  const within = (why: string, change: () => void): void => rebuilt(why, change, r.settle);
  r.step();
  expect(view().board.requests.map((c) => c.id)).toEqual(['memrook', 'memmara']);
  still('nothing changed');
  // A flag: a fragment overheard.
  within('a flag', () => setFlag(people, heard(1), 6));
  expect(view().overheard).toHaveLength(1);
  // A flag's day alone: the same names, one of them set again later.
  within("a flag's day", () => setFlag(people, heard(1), 7));
  // The pin: Mara's memory, then a pin whose card is gone, which is taken off and built once, not twice.
  rebuilt('the pin', () => r.system.pin('memmara'));
  expect([view().board.pinned, view().missions.pinned]).toEqual(['memmara', 'memmara']);
  within('a pinned mission done', () => setFlag(people, mission('memmara'), 6));
  expect([story.pin, view().board.pinned]).toEqual([null, 'rescue']);
  expect(view().missions.done.map((d) => d.id)).toContain('memmara');
  // The book: ending 9 opens the false name.
  rebuilt('the book', () => (book = { 9: { firstDay: 6, times: 1 } }));
  expect(view().board.requests.map((c) => c.id)).toEqual(['falsename', 'memrook']);
  // The false name found: the journal keeps the box's password (SL-9), which is made of the player's name, so a name builds too.
  within('the false name found', () => setFlag(people, mission('falsename'), 6));
  expect(view().overheard).toEqual([...overheard(people.story.flags), foundToast(null)]);
  rebuilt('the name', () => (story.name = 'Sam'));
  expect(view().overheard[1]).toBe(foundToast('Sam'));
  expect(view().board.requests.map((c) => c.id)).toEqual(['memrook']);
  // The day: the rescue's day is past, so its card says so (or goes), whatever the graph rules; the views are new.
  rebuilt('the day', () => (r.tp.day = 7));
  // A night out: Rest goes up.
  rebuilt('a night out', () => (story.outRow = 1));
  expect(view().board.warnings.map((c) => c.id)).toEqual(['rest']);
  // Trust: the people met stop trusting you, and Mend fences goes up.
  rebuilt('trust', () => {
    for (const d of CAST) people.trust[d.id] = 0;
    for (const d of CAST.slice(0, CONFIG.STORY.mendMet)) setFlag(people, `met.${d.id}`, 7);
  });
  expect(view().board.warnings.map((c) => c.id)).toEqual(['rest', 'mend']);
  // The board read at the duty board is built for that reading, with its two lines, and the step's is left as it was.
  const was = built();
  const read = r.system.boardView('Today: Farming with Bram.', 'Night 7 (tonight): zone A moves.');
  expect([read.today, read.tonight]).toEqual(['Today: Farming with Bram.', 'Night 7 (tonight): zone A moves.']);
  expect(read).not.toBe(was[0]);
  r.step();
  expect(view().board).toBe(was[0]);
  expect([view().board.today, view().board.tonight]).toEqual([null, null]);
});

test('the flags are walked a few times a second, not every step (NF-8): ten seconds with 200 flags and nothing changing walk them no more than 40 times, a flag written is on the board within a quarter second, and a gate, the pin or the day in the same step', () => {
  const people = livePeople(newPeople());
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('firstrun') + 1)) setFlag(people, mission(id), 1);
  for (const npc of ['juno', 'fen'] as const) setFlag(people, `met.${npc}`, 1);
  for (let i = 0; i < 200; i++) setFlag(people, `seen.thing.${i}`, 1 + (i % 2)); // a long game's flags
  people.trust.juno = 25;
  // A for…in over the flags asks for their keys once: the count of the walks.
  let walks = 0;
  people.story.flags = new Proxy(people.story.flags, { ownKeys: (t) => (walks++, Reflect.ownKeys(t)) });
  const story = newStory();
  const r = rig({ beats: [gunLineBeat()], people, story });
  const view = () => r.ui.storyView as StoryView;
  const requests = (): string[] => view().board.requests.map((c) => c.id);
  const listed = (): string[] => [...view().missions.cards, ...view().missions.more].map((c) => c.id);
  r.step();
  expect(requests()).toEqual(['story.juno', 'bowl.any', 'herbs.juno']);
  // Ten seconds of play with nothing changing: the same board, and the flags walked four times a second, not sixty.
  const board = view().board;
  walks = 0;
  for (let i = 0; i < 600; i++) r.step();
  expect(view().board).toBe(board);
  expect(walks).toBeLessThanOrEqual(40);
  expect(walks).toBeGreaterThanOrEqual(36);
  // A flag written by itself is on the board within a quarter second (15 steps), whenever in the quarter it is written.
  for (const [offset, npc] of [[0, 'rook'], [7, 'mara'], [14, 'ivo']] as const) {
    for (let i = 0; i < offset; i++) r.step();
    setFlag(people, `ask.${npc}`, 2);
    let steps = 0;
    do {
      r.step();
      steps++;
    } while (!requests().includes(`mem${npc}`) && steps < 100);
    expect(steps, `written ${offset} steps on`).toBeLessThanOrEqual(15);
    expect(steps * STEP).toBeLessThanOrEqual(CARDS_EVERY_S + 1e-9);
  }
  expect(requests()).toEqual(['memrook', 'memmara', 'memivo']);
  // The board read by hand at the duty board has a flag at once, and the step's board has it at the next step.
  setFlag(people, mission('memrook'), 2);
  expect(r.system.boardView(null, null).requests.map((c) => c.id)).toEqual(['memmara', 'memivo', 'story.juno']);
  r.step();
  expect(requests()).toEqual(['memmara', 'memivo', 'story.juno']);
  // The pin is on the board in the same step, and a flag written with it is read with it.
  for (let i = 0; i < 3; i++) r.step(); // into the quarter
  r.system.pin('memivo');
  setFlag(people, 'ask.lio', 2);
  r.step();
  expect([view().board.pinned, view().missions.pinned]).toEqual(['memivo', 'memivo']);
  expect(listed()).toContain('memlio');
  // The day too.
  for (let i = 0; i < 3; i++) r.step();
  r.tp.day = 3;
  setFlag(people, 'ask.hollis', 3);
  r.step();
  expect(listed()).toContain('memhollis');
  // And the gate (NF-5): the gun line live takes the people's cards off in that very step, with the flags read afresh.
  for (let i = 0; i < 3; i++) r.step();
  expect(listed()).toContain('story.juno');
  r.cutscene.start('gunTaken');
  r.cutscene.end();
  setFlag(people, 'ask.kit', 3);
  r.step();
  expect(r.crowd.gunOut()).toBe(true);
  expect(listed().filter((id) => /\./.test(id))).toEqual([]);
  expect(listed()).toContain('memkit');
  // Quiet again for ten seconds: still four walks a second.
  walks = 0;
  for (let i = 0; i < 600; i++) r.step();
  expect(walks).toBeLessThanOrEqual(40);
});

test("the people's cards reach the board (SP-6): a story step and the daily asks, pinned by their own ids, the pin's place the person's, and nothing of the talks changed", () => {
  const people = livePeople(newPeople());
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('firstrun') + 1)) setFlag(people, mission(id), 1);
  for (const npc of ['juno', 'fen'] as const) setFlag(people, `met.${npc}`, 1);
  people.trust.juno = 25;
  const story = newStory();
  const r = rig({ beats: [], people, story });
  const view = () => r.ui.storyView as StoryView;
  const before = JSON.stringify(people.story.flags);
  r.step();
  // Juno's story, a bowl for Fen (who trusts you least) and herbs for Juno: view-only cards after the graph's requests (none here).
  expect(view().board.requests.map((c) => [c.id, c.kind, c.who])).toEqual([
    ['story.juno', 'story', 'Juno'], ['bowl.any', 'daily', 'Fen'], ['herbs.juno', 'daily', 'Juno'],
  ]);
  expect(view().board.pinned).toBe('rescue');
  expect(view().pinAt ?? null).toBeNull();
  // Pinned: the pin holds, and its place is where Juno stands in the Yard now.
  r.system.pin('story.juno');
  for (let i = 0; i < 3; i++) r.step();
  expect(story.pin).toBe('story.juno');
  expect([view().board.pinned, view().missions.pinned]).toEqual(['story.juno', 'story.juno']);
  const juno = at(buildCtx(r.parts, r.story, 0).poses, 'juno')!;
  expect(isYard(worldToCell(juno.x, juno.z))).toBe(true);
  expect(view().pinAt).toEqual({ x: juno.x, z: juno.z, label: 'Juno' });
  // Reading the cards changed nothing: no flag set, nobody's trust moved.
  expect(JSON.stringify(people.story.flags)).toBe(before);
  expect(people.trust.juno).toBe(25);
  // Her step heard (the talk's own flag): the card is gone, and the pin with it.
  setFlag(people, 'story.juno.1', 2);
  setFlag(people, 'story.juno.2', 2);
  r.settle();
  expect(view().board.requests.map((c) => c.id)).toEqual(['bowl.any', 'herbs.juno']);
  expect(story.pin).toBeNull();
  expect(view().pinAt ?? null).toBeNull();
  // A memory mission asked for goes ahead of them on the board.
  setFlag(people, 'ask.rook', 2);
  r.settle();
  expect(view().board.requests.map((c) => c.id)).toEqual(['memrook', 'bowl.any', 'herbs.juno']);
});

test("no people's cards while nobody will talk (NF-5): with the stolen gun out, and through the exit night's stand, they leave the board and the tab, and a pin on one falls back as a gone card's does", () => {
  const start = () => {
    const people = livePeople(newPeople());
    for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('firstrun') + 1)) setFlag(people, mission(id), 1);
    for (const npc of ['juno', 'fen'] as const) setFlag(people, `met.${npc}`, 1);
    setFlag(people, 'ask.rook', 1);
    people.trust.juno = 25;
    const story = newStory();
    const r = rig({ beats: [gunLineBeat()], people, story });
    const view = () => r.ui.storyView as StoryView;
    /** The cards of the board and of the tab (the board's, then the ones it leaves off). */
    const ids = (): string[][] => [view().board.requests.map((c) => c.id), [...view().missions.cards, ...view().missions.more].map((c) => c.id)];
    r.step();
    expect(ids()[0]).toEqual(['memrook', 'story.juno', 'bowl.any']);
    expect(ids()[1]).toEqual(['rescue', 'memrook', 'story.juno', 'bowl.any', 'herbs.juno']);
    r.system.pin('story.juno');
    r.step();
    expect([story.pin, view().board.pinned, view().pinAt?.label]).toEqual(['story.juno', 'story.juno', 'Juno']);
    return { r, story, view, ids };
  };
  /** Nobody talks now: only the graph's own cards are left, and the pin is the main mission's again, with no arrow to Juno. */
  const quiet = ({ r, story, view, ids }: ReturnType<typeof start>): void => {
    r.step();
    expect(ids()).toEqual([['memrook'], ['rescue', 'memrook']]);
    expect([story.pin, view().board.pinned, view().missions.pinned, view().pinAt ?? null]).toEqual([null, 'rescue', 'rescue', null]);
    // The board read at the duty board says the same.
    expect(r.system.boardView(null, null).requests.map((c) => c.id)).toEqual(['memrook']);
    // And it stays so, step after step, with nothing built again.
    const board = view().board;
    for (let i = 0; i < 3; i++) r.step();
    expect(view().board).toBe(board);
  };
  // The stolen gun: the right password's scene ends, and everyone "keeps away from the gun, and says nothing" (gunToast).
  const gun = start();
  gun.r.cutscene.start('gunTaken');
  gun.r.cutscene.end();
  gun.r.step();
  expect(gun.r.crowd.gunOut()).toBe(true);
  expect(gun.r.crowd.talkTo('juno')).toBe(false);
  quiet(gun);
  // The exit night's stand: the night is live (beats/exit), and the people are in the column, not at their talks.
  const stand = start();
  stand.story.final = { day: 2, live: true, column: [], taken: [] };
  quiet(stand);
  // The night over, the cards are back; the pin is not put back by itself.
  stand.story.final.live = false;
  stand.r.step();
  expect(stand.ids()[0]).toEqual(['memrook', 'story.juno', 'bowl.any']);
  expect(stand.story.pin).toBeNull();
});

test("a pinned haul card leads to the wreck's crates, then to the store, and never to Lio, with a story objective up or not (NG-8)", () => {
  const WRECK: TimePoint = { day: 7, phase: 'day', t: 100 };
  const people = livePeople(newPeople());
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('firstrun') + 1)) setFlag(people, mission(id), 1);
  setFlag(people, 'met.lio', 1);
  setFlag(people, mission('truck'), 3); // she runs
  expect(wreckArrive(people, WRECK.day)).toBe(true); // the wreck's stores are in: its crates stand in the yard
  const story = newStory();
  /** Some other mission's objective, with a place of its own, while `up.on`. */
  const up = { on: false };
  const other: Beat = {
    id: 'other', step() {},
    hud: () => (up.on ? { objective: 'Find the north gate.', target: { x: 9, z: -60, label: 'north gate', mission: 'rescue' } } : {}),
  };
  const r = rig({ beats: [other, truckBeat()], people, story, tp: WRECK });
  const view = () => r.ui.storyView as StoryView;
  /** Where the HUD's pin points now, as GameUi works it out. */
  const arrow = () => pinTarget(pinnedCard(view().board), view().hud?.target, view().pinAt);
  const CRATES = { x: HAUL_CRATES.x, z: HAUL_CRATES.z, label: "the wreck's crates" };
  const STORE = { x: HAUL_STORE.x, z: HAUL_STORE.z, label: 'the store' };
  r.step();
  r.system.pin(HAUL_CARD);
  for (let i = 0; i < 3; i++) r.step();
  expect([story.pin, view().board.pinned]).toEqual([HAUL_CARD, HAUL_CARD]);
  // Lio is about in the Yard, and the card names him: the arrow still goes to the crates.
  const lio = at(buildCtx(r.parts, r.story, 0).poses, 'lio')!;
  expect(isYard(worldToCell(lio.x, lio.z))).toBe(true);
  expect(arrow()).toEqual(CRATES);
  // A story objective comes up, with its own place for the guide: the pin's arrow is the haul's all the same.
  up.on = true;
  r.step();
  expect(view().hud?.target).toMatchObject({ label: 'north gate' });
  expect(arrow()).toEqual(CRATES);
  // Loaded: the store, objective or none.
  expect(haul(people, WRECK, HAUL_CRATES)).toBe('load');
  r.step();
  expect(arrow()).toEqual(STORE);
  up.on = false;
  r.step();
  expect(arrow()).toEqual(STORE);
  // Set down: the card is gone, and the pin with it, as any gone card's.
  expect(haul(people, WRECK, HAUL_STORE)).toBe('unload');
  r.step();
  expect([story.pin, view().board.pinned, view().pinAt ?? null]).toEqual([null, 'rescue', null]);
});

test("the haul's card is under the same gate as the other people's cards (NG-7, by NF-5): on the stolen-gun line, which can run by day, and through the exit night's stand, it leaves the board and the tab, and its pin and its arrow go with it", () => {
  const WRECK: TimePoint = { day: 7, phase: 'day', t: 100 };
  const start = () => {
    const people = livePeople(newPeople());
    for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('firstrun') + 1)) setFlag(people, mission(id), 1);
    setFlag(people, 'met.lio', 1);
    setFlag(people, mission('truck'), 3); // she runs
    expect(wreckArrive(people, WRECK.day)).toBe(true); // the wreck's crates stand in the yard
    const story = newStory();
    const r = rig({ beats: [gunLineBeat(), truckBeat()], people, story, tp: WRECK });
    const view = () => r.ui.storyView as StoryView;
    /** Whether the board, or the Missions tab, holds the haul's card. */
    const listed = (): boolean => [...view().board.requests, ...view().missions.cards, ...view().missions.more].some((c) => c.id === HAUL_CARD);
    r.step();
    expect(listed()).toBe(true);
    r.system.pin(HAUL_CARD);
    r.step();
    expect([story.pin, view().board.pinned, view().pinAt?.label]).toEqual([HAUL_CARD, HAUL_CARD, "the wreck's crates"]);
    return { r, people, story, view, listed };
  };
  /** Nobody talks now, and nobody asks for a haul: the card is off both lists, the pin is the main mission's again, and no arrow leads to the crates. */
  const quiet = ({ r, people, story, view, listed }: ReturnType<typeof start>): void => {
    r.step();
    expect(r.tp.phase).toBe('day'); // by day, with the wreck's crates still in the yard and the job still open
    expect(haulStep(people, r.tp)).toBe('load');
    expect(listed()).toBe(false);
    expect([story.pin, view().board.pinned, view().missions.pinned, view().pinAt ?? null]).toEqual([null, 'rescue', 'rescue', null]);
    expect(r.system.boardView(null, null).requests.some((c) => c.id === HAUL_CARD)).toBe(false); // the board read at the duty board too
    for (let i = 0; i < 3; i++) r.step();
    expect([listed(), view().pinAt ?? null]).toEqual([false, null]);
  };
  // The stolen gun, taken by day: the right password's scene ends, and the line is live from then on.
  const gun = start();
  gun.r.cutscene.start('gunTaken');
  gun.r.cutscene.end();
  gun.r.step();
  expect(gun.r.crowd.gunOut()).toBe(true);
  quiet(gun);
  // The exit night's stand is live.
  const stand = start();
  stand.story.final = { day: WRECK.day, live: true, column: [], taken: [] };
  quiet(stand);
  // Over, the card is back while there is still a haul to do; the pin is not put back by itself.
  stand.story.final.live = false;
  stand.r.step();
  expect([stand.listed(), stand.story.pin]).toEqual([true, null]);
});

test("a pinned bowl card keeps its pin when trust shifts, and its arrow goes to whoever the bowl is for now (NF-7)", () => {
  const people = livePeople(newPeople());
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('firstrun') + 1)) setFlag(people, mission(id), 1);
  for (const npc of ['juno', 'rook'] as const) setFlag(people, `met.${npc}`, 1);
  setFlag(people, 'rook.rules', 1);
  people.trust.juno = 10;
  people.trust.rook = 30;
  const story = newStory();
  const r = rig({ beats: [], people, story });
  const view = () => r.ui.storyView as StoryView;
  const bowl = () => [...view().missions.cards, ...view().missions.more].find((c) => c.id === 'bowl.any');
  const where = (npc: NpcId) => {
    const pose = at(buildCtx(r.parts, r.story, 0).poses, npc)!;
    return { x: pose.x, z: pose.z, label: npcDef(npc).name };
  };
  r.step();
  expect(bowl()?.title).toBe('A bowl for Juno');
  r.system.pin('bowl.any');
  for (let i = 0; i < 3; i++) r.step();
  expect([story.pin, view().board.pinned, view().missions.pinned]).toEqual(['bowl.any', 'bowl.any', 'bowl.any']);
  expect(view().pinAt).toEqual(where('juno'));
  // Juno comes to trust you more than Rook does: the bowl is Rook's now. The pin holds, and its arrow goes to Rook.
  people.trust.juno = 55;
  for (let i = 0; i < 3; i++) r.step();
  expect(bowl()?.title).toBe('A bowl for Rook');
  expect([story.pin, view().board.pinned, view().missions.pinned]).toEqual(['bowl.any', 'bowl.any', 'bowl.any']);
  expect(view().pinAt).toEqual(where('rook'));
  // The bowl given: the card is gone until tomorrow, and the pin with it, as any gone card's.
  applyTrust(people, 'rook', 'meal', r.tp.day);
  r.step();
  expect(bowl()).toBeUndefined();
  expect([story.pin, view().board.pinned, view().pinAt ?? null]).toEqual([null, 'rescue', null]);
});

test("each step gives the journal what it keeps (SL-9): the fragments overheard, and after them the box's real password once the false name is found, never before", () => {
  const people = livePeople(newPeople());
  const story = newStory();
  story.name = 'Sam';
  const r = rig({ beats: [], people, story });
  const kept = () => (r.ui.storyView as StoryView).overheard;
  r.step();
  expect(kept()).toEqual([]);
  // Both clues held, and a fragment heard: the card is not done yet, so nothing of the password shows.
  setFlag(people, heard(1), 3);
  setFlag(people, F.clueHusk, 3);
  setFlag(people, F.clueJacket, 3);
  r.settle();
  expect(kept()).toEqual(overheard(people.story.flags));
  expect(kept()).toHaveLength(1);
  setFlag(people, mission('falsename'), 3);
  r.settle();
  expect(kept()).toEqual([...overheard(people.story.flags), foundToast('Sam')]);
  expect(kept()[1]).toContain('SLICO');
});

test('nobody talks to someone holding the stolen gun (SL-12): the people are told by the gun line itself, from the gun taken on', () => {
  const r = rig({ beats: [gunLineBeat()] });
  r.step();
  expect(r.crowd.gunOut()).toBe(false);
  expect(r.crowd.talkTo('rook')).toBe(true);
  r.crowd.endTalk();
  // The right password's scene ends: the line is live, and it stays so to the run's end.
  r.cutscene.start('gunTaken');
  r.cutscene.end();
  r.step();
  expect(r.crowd.gunOut()).toBe(true);
  expect(r.crowd.talkTo('rook')).toBe(false);
  expect(r.crowd.talkingTo).toBeNull();
  // A story with no gun line in it (a test's own beats) never holds one.
  expect(rig({ beats: [] }).crowd.gunOut()).toBe(false);
});

test('the ctx carries the endings book as the parts hold it (stage 4, Task 1)', () => {
  const r = rig({ beats: [] });
  const book: EndingsBook = { 11: { firstDay: 3, times: 1 } };
  (r.parts as { book: () => EndingsBook }).book = () => book;
  expect(buildCtx(r.parts, r.story, 0).book).toBe(book);
});

test("the twenty-first (stage 4, Task 8): a beat's husk21 prop stands Sol's Husk where it says at the draw, and none sinks it", () => {
  const spot = { x: 4, z: -3, yaw: 0.7 };
  let shown = true;
  const beat: Beat = { id: 'twentyfirst', step() {}, props: () => (shown ? [{ id: 'husk21', state: 'standing', ...spot }] : []) };
  const r = rig({ beats: [beat] });
  r.step();
  r.system.draw();
  expect(r.night.stand).toHaveBeenLastCalledWith(TWENTY_FIRST, spot);
  expect(TWENTY_FIRST).toBe(13);
  shown = false;
  r.step();
  r.system.draw();
  expect(r.night.stand).toHaveBeenLastCalledWith(13, null);
  // The sink is sent once: the exit's twenty (stage 6) stand Sol's Husk under the same id, and a draw with no husk21 leaves it.
  const calls = vi.mocked(r.night.stand).mock.calls.length;
  r.step();
  r.system.draw();
  expect(r.night.stand).toHaveBeenCalledTimes(calls);
});
