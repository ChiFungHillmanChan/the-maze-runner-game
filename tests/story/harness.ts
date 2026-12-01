import { CONFIG } from '../../src/config';
import { SPAWN } from '../../src/core/baseLayout';
import { GameClock, PHASE_LENGTH, type TimePoint } from '../../src/core/clock';
import { CELL_COUNT, cellCenter, worldToCell } from '../../src/core/grid';
import { newRun, type RunState } from '../../src/core/rules';
import { deathSave, loadSlot, saveSlot, type KV, type SaveData } from '../../src/core/save';
import { isYard } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld, type World } from '../../src/core/world';
import { canSleep } from '../../src/game/interact';
import { continueTime, dawnCrossed, dawnSave, startSave } from '../../src/game/runFlow';
import { setBroken } from '../../src/people/breakables';
import { npcDef, type NpcId } from '../../src/people/cast';
import { historyOf } from '../../src/people/history';
import { absentAt, isAlive } from '../../src/people/lives';
import { scriptFor } from '../../src/people/lines';
import type { NpcPose } from '../../src/people/routine';
import { rotaOfDay, zoneOf } from '../../src/people/rota';
import { copyRunner, grantForecast, pellForecastDue, runnerStatusOn, becomeRunner, type RunnerSave } from '../../src/people/runner';
import { testOpen } from '../../src/people/runnerTest';
import { PeopleSim } from '../../src/people/sim';
import { applyTrust, livePeople, peopleAtDawn, setFlag, type PeopleState, type Stores } from '../../src/people/state';
import { TalkSession, applyEffects, offers, openTalk, type TalkCtx } from '../../src/people/talk';
import type { Ending, HuskView, StageCall, StoryCtx, StoryCue, StoryInput, StoryPlayer, StoryUseKind } from '../../src/story/beat';
import { makeBeats, runBeats, type BeatsOut } from '../../src/story/beats';
import { RESOLVE_SECONDS } from '../../src/story/beats/exit';
import type { EndingsBook } from '../../src/story/book';
import { ROUTE, TOP, lookAt } from '../../src/story/climbRoute';
import { MISSION_IDS, mission, type MissionId, type SceneId, type StorySignal } from '../../src/story/ids';
import { actFor, openMissions, rescueOutcome } from '../../src/story/missions';
import { copyStory, newStory, type StorySave } from '../../src/story/state';
import { offerTest } from '../../src/story/testHooks';

// The story rig (Phase 4, Task 33): the real beats, scripts and runner life driven through whole playthroughs with no
// game. It holds the run's people, runner block and story, a clock, the people's sim and the player, and stands in for
// the systems around the beats: Phase 3's RunnerSystem (the player's zone from the day's rota; Pell's forecast at each
// dawn and each day's first step), the talk panel (a talk opened, counted and followed reply by reply through the
// script), the scene queue (every scene ends, skipped and watched in turn), the name entry, the escort (staged people
// stand where their role puts them), and the dawn's autosave, which a death reloads through the real save code.

/** The save slot the rig's deaths go through: storage here is a map of the rig's own, never a browser's. */
const SLOT = 3;
/** At most this many frames of scenes and entries one after another: a cue that never stops coming is a bug. */
const SETTLE_MAX = 30;
/** At most this many frames of RESOLVE_SECONDS from the stand's end to its ending: it comes within RESOLVE_MAX, the second frame, with room to spare. */
const RESOLVE_FRAMES = 4;
/** Real seconds after a talk opens at which its replies are pressed: past TALK.openGrace. */
const PRESS_AT = 1;

/** What a talk is asked to give: a flag its replies set, or a signal they send. */
export type Want = string | { signal: StorySignal };

/** One dawn as the rig saw it: the day it begins, and the missions open then. */
export interface DawnLog {
  day: number;
  open: MissionId[];
}

/** A map standing in for storage, so a death's save round-trips through the real save code. */
function memoryKv(): KV {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

/** One world per seed (P4-PF18), shared by every rig on it: the maze's days are planned once. */
const WORLDS = new Map<number, World>();
function worldFor(seed: number): World {
  let w = WORLDS.get(seed);
  if (!w) {
    w = createWorld(seed);
    WORLDS.set(seed, w);
  }
  return w;
}

/** A time point's place in the run: the day, then its phases in turn (dawn ends the day's cycle), then the second. */
const PHASES: readonly TimePoint['phase'][] = ['day', 'dusk', 'night', 'dawn'];
const LONGEST = Math.max(...Object.values(PHASE_LENGTH));
const order = (tp: TimePoint): number => (tp.day * PHASES.length + PHASES.indexOf(tp.phase)) * LONGEST + tp.t;

const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

export class StoryRig {
  readonly world: World;
  people!: PeopleState;
  runner!: RunnerSave;
  story!: StorySave;
  run!: RunState;
  /** The player: where they stand and how. Their cell and whether they are in the base follow from x and z. */
  readonly player = { x: 0, z: 0, yaw: 0, pitch: 0, crouched: false, sprinting: false, hidden: false };
  /** Where the story's rules held the player at the last frame (its `perch` rule: Kit's route up the wall), as Game holds them there. */
  private perch: { x: number; z: number } | null = null;
  husks: HuskView[] = [];
  /** The browser's endings book the beats read (StoryCtx.book) and GameHooks.book hands the missions whose needs name an ending: empty unless a test fills it. */
  book: EndingsBook = {};
  /** The save a death reloads: the latest dawn's (stage 6 writes no dusk save). */
  latest!: SaveData;
  /** The scenes cued and the missions done, in order, over the rig's whole life (a reload drops the missions it undoes). */
  readonly scenes: SceneId[] = [];
  readonly doneOrder: MissionId[] = [];
  readonly dawns: DawnLog[] = [];
  /** Every dawn's save, by the cycle it ends: a playthrough can be taken up again from any morning. */
  readonly saves = new Map<number, SaveData>();
  /** The last talk a beat asked to open, until it is had. */
  asked: NpcId | null = null;
  /** The talks a beat asked for that could not open (the game's talkTo refuses: they lay hurt, were away or off stage), in order. */
  readonly refused: NpcId[] = [];
  /** The roll call the story ended on, once it has. */
  ending: Ending | null = null;
  /** The days Pell's forecast was granted on, as RunnerSystem would grant it. */
  readonly pellGrants: number[] = [];

  private readonly kv = memoryKv();
  private clock!: GameClock;
  private sim!: PeopleSim;
  private beats = makeBeats();
  private stageCalls: readonly StageCall[] = [];
  private poses: NpcPose[] = [];
  /** Inputs for the next frame: the answers to the last frame's cues, and what talks sent. */
  private pending: StoryInput[] = [];
  /** Scenes waiting to play, in order, as SceneQueue holds them (a duplicate is dropped while it waits). */
  private queue: SceneId[] = [];
  private naming: string | null = null;
  private skipNext = false;
  private stepDay = 0;
  private gatesHeld = false;
  /** Whether the story let the player sleep at the last frame (its `sleep` rule): a jump to a dawn needs it. */
  private sleepOk = true;
  private huskId = 1;
  /** While true a frame's seconds pass for the beats alone and the clock stands (resolveStand). */
  private clockHeld = false;

  /** A New Game on `seed`, or a run taken up from `from` as it stands. */
  constructor(readonly seed: number, from?: SaveData) {
    this.world = worldFor(seed);
    this.load(from ? structuredClone(from) : startSave(seed));
  }

  /** A Continue from `save`, as the title menu's: stored in a slot and read back through the real save code. */
  static continueFrom(seed: number, save: SaveData): StoryRig {
    const kv = memoryKv();
    if (!saveSlot(kv, SLOT, save, [])) throw new Error('the save would not store');
    const back = loadSlot(kv, SLOT);
    if (!back) throw new Error('the save did not load');
    return new StoryRig(seed, back);
  }

  get tp(): TimePoint {
    return this.clock.timePoint();
  }

  get day(): number {
    return this.clock.day;
  }

  /** The player as a beat sees them. */
  private get storyPlayer(): StoryPlayer {
    const cell = worldToCell(this.player.x, this.player.z);
    return { ...this.player, cell, inBase: cell >= 0 && isYard(cell) };
  }

  /** Everyone where the sim and the staging put them at the last frame. */
  get staged(): readonly NpcPose[] {
    return this.poses;
  }

  /** The player's zone on today's rota, as RunnerSystem's rota gives it (null on a day they do not run). */
  get zone(): number | null {
    return zoneOf(rotaOfDay(this.world, historyOf(this.runner, this.people), this.day), 'player');
  }

  done(id: MissionId): boolean {
    return Object.hasOwn(this.people.story.flags, mission(id));
  }

  // ---- moving about ----

  at(x: number, z: number): this {
    this.player.x = x;
    this.player.z = z;
    return this;
  }

  atCell(c: number): this {
    const p = cellCenter(c);
    return this.at(p.x, p.z);
  }

  /** A Husk standing at (x, z), chasing; its id. Every Husk goes at dawn. */
  huskAt(x: number, z: number): number {
    const id = this.huskId++;
    this.husks.push({ id, x, z, mode: 'chase' });
    return id;
  }

  // ---- time ----

  /** One frame: the clock runs `dt` s (none for 0), then the beats step with these inputs and the answers to the last frame's cues. */
  step(inputs: readonly StoryInput[] = [], dt = 1): BeatsOut {
    const from = this.tp;
    if (!this.clockHeld) this.clock.advance(dt);
    return this.frame(inputs, dt, dawnCrossed(from, this.tp));
  }

  /**
   * One frame of `dt` s with the clock standing still, as the game holds a held night at its mark (runFlow holdClock):
   * the beats step with these inputs, and the clock does not run.
   */
  held(dt = 1, inputs: readonly StoryInput[] = []): BeatsOut {
    return this.frame(inputs, dt, null);
  }

  /**
   * A jump of the clock to `tp` (a sleep, a wake or a debug jump): no frame passes between. Like the game, it does the
   * work of the last dawn it crosses (runFlow dawnCrossed), then one frame stands at `tp`. A jump that reaches a dawn
   * sleeps the night away, so the story must allow sleep (its `sleep` rule at the last frame): a night it keeps the bed
   * from the player (Ivo out in the maze, the final run) is sat out awake, frame by frame (`awake`).
   */
  jump(tp: TimePoint): BeatsOut {
    const from = this.tp;
    if (order(tp) < order(from)) throw new Error(`the clock runs only on: from ${JSON.stringify(from)} to ${JSON.stringify(tp)}`);
    const dawn = dawnCrossed(from, tp);
    if (dawn !== null && !this.sleepOk) throw new Error(`the story keeps the bed from the player on day ${this.day}: the night is sat out awake`);
    this.clock.jumpTo(tp);
    return this.frame([], 0, dawn);
  }

  /** Awake until the clock reaches `tp`: frames of `dt` s, so every rule of the time between runs as it does in play. */
  awake(tp: TimePoint, dt = 1): BeatsOut {
    if (order(tp) < order(this.tp)) throw new Error(`the clock runs only on: from ${JSON.stringify(this.tp)} to ${JSON.stringify(tp)}`);
    let out: BeatsOut | null = null;
    while (order(this.tp) < order(tp)) out = this.step([], dt);
    return out ?? this.step([], 0);
  }

  /** Lies down on the bedroll, as the game offers it: in the base, once the night allows (canSleep) and the story does; then the dawn. */
  sleep(): BeatsOut {
    const out = this.step([], 0);
    if (!this.storyPlayer.inBase || !canSleep(this.tp) || !out.rules.sleep) {
      throw new Error(`no bed is offered on day ${this.day} (${this.tp.phase} ${this.tp.t})`);
    }
    return this.jump({ day: this.day, phase: 'dawn', t: 0 });
  }

  /** Frames of no time until no scene waits and no name is asked for. */
  settle(): this {
    for (let i = 0; i < SETTLE_MAX; i++) {
      if (this.queue.length === 0 && this.naming === null && this.pending.length === 0) return this;
      this.step([], 0);
    }
    throw new Error(`the story never settled: ${this.queue.join(', ')}`);
  }

  // ---- what the player does ----

  /** Phase 3's pass at the post: the runner block records it (becomeRunner) and the story hears of it. */
  passTest(seconds: number): BeatsOut {
    if (!offerTest(this.people.story.flags) || !testOpen(this.day, this.tp.phase)) throw new Error(`the post offers no test on day ${this.day}`);
    becomeRunner(this.runner, this.day, seconds);
    return this.step([{ kind: 'test', e: { kind: 'pass', seconds } }], 0);
  }

  /** A sprint slam into a wall (Phase 3's onSlam). */
  slam(inBase: boolean): BeatsOut {
    return this.step([{ kind: 'slam', inBase }], 0);
  }

  /** A story use, as the game's interact gives it: only when a beat offers it within reach of where the player stands. */
  use(kind: StoryUseKind): BeatsOut {
    const offered = this.step([], 0).uses.find((u) => u.use === kind && dist(this.player, u) <= u.reach);
    if (!offered) throw new Error(`no ${kind} is offered here on day ${this.day}`);
    return this.step([{ kind: 'use', use: kind }], 0);
  }

  /**
   * Kit's route (ending 14) as a player climbs it from the Use at its foot: the look put on the next mark, a Use once
   * the reach before it has run out, and a rest on each ledge gained, up to mark `to` (the rim by default, which is the
   * ending). Frames of a tenth of a second.
   */
  climbRoute(to: number = TOP): BeatsOut {
    let out = this.use('climbWall');
    for (let at = 0; at < to; at++) {
      Object.assign(this.player, lookAt(at, at + 1));
      for (let i = 0; i < 40 && !out.uses.some((u) => u.use === 'wallReach'); i++) out = this.step([], 0.1);
      if (ROUTE.ledges.includes(at)) out = this.step([], ROUTE.rest);
      out = this.use('wallReach');
    }
    for (let i = 0; i < 12; i++) out = this.step([], 0.1); // the last reach runs out
    return out;
  }

  /** The exit's panel takes the code: the pages must all be found and the final run must have armed the exit. */
  openExit(): BeatsOut {
    if (!this.run.pages.every(Boolean) || !this.step([], 0).rules.exitLive) throw new Error('the exit is not live');
    return this.step([{ kind: 'panel', result: 'win' }], 0);
  }

  /** A shot at the exit's stand: the look from the player's eye at (x, z), `y` m up (a Husk's chest by default). */
  fire(x: number, z: number, y = 1.2): BeatsOut {
    const dx = x - this.player.x, dz = z - this.player.z;
    return this.step([{ kind: 'fire', yaw: Math.atan2(dx, -dz), pitch: Math.atan2(y - CONFIG.PLAYER.eye, Math.hypot(dx, dz)) }], 0);
  }

  /**
   * The exit's stand is over: frames of RESOLVE_SECONDS until its ending is cued (an `end`, or ending 10's `ending`).
   * The ending waits for the lines said at the stand, RESOLVE_MAX at the most (beats/exit), so it is a second frame
   * away when Husks went down. The clock runs for the first frame alone and stands for the rest, as the stand's night
   * is held (rules.holdNight), so the wait for the lines moves nobody's day on. At most RESOLVE_FRAMES, where no
   * ending comes; the last frame's answer.
   */
  resolveStand(): BeatsOut {
    const over = (o: BeatsOut): boolean => o.cues.some((c) => c.kind === 'end' || c.kind === 'ending');
    let out = this.step([], RESOLVE_SECONDS);
    this.clockHeld = true;
    try {
      for (let i = 1; i < RESOLVE_FRAMES && !over(out); i++) out = this.step([], RESOLVE_SECONDS);
    } finally {
      this.clockHeld = false;
    }
    return out;
  }

  /**
   * A duty worked beside `npc` (people/tasks' end): their duty trust, once a day, and `duty.<npc>`; `gives` stands in
   * for what the task brought the stores.
   */
  duty(npc: NpcId, gives: Partial<Stores> = {}): this {
    applyTrust(this.people, npc, 'duty', this.day);
    setFlag(this.people, `duty.${npc}`, this.day);
    for (const [k, n] of Object.entries(gives) as [keyof Stores, number][]) this.people.stores[k] += n;
    return this;
  }

  /** RunnerSystem's mark at dusk for a run done: Pell's duty trust, once a day, and no duty flag. */
  runMark(): this {
    applyTrust(this.people, 'pell', 'duty', this.day);
    return this;
  }

  /** Whether `npc` can be walked up to and talked to now: on stage, and not lying hurt (PeopleSystem.use). */
  canTalk(npc: NpcId): boolean {
    const pose = this.poses.find((p) => p.id === npc);
    return pose !== undefined && pose.onStage && pose.activity !== 'away' && !(pose.activity === 'hurt' && pose.gait === 'still');
  }

  /** What a talk with `npc` is gated on now. The act, the rescue and the name come from the story, as Task 12 must give them. */
  talkCtx(npc: NpcId): TalkCtx {
    const st = this.people, day = this.day;
    return {
      npc, trust: st.trust[npc], day, act: actFor(st.story.flags, day, runnerStatusOn(this.runner, day) !== 'none'), phase: this.tp.phase,
      // No duty board here: no talk opens or offers on dutyToday, which only words a reply or two.
      flags: st.story.flags, carrying: st.hands, meeting: this.sim.atMeeting(npc), dutyToday: false,
      name: this.story.name, rescue: rescueOutcome(st.story.flags), stores: st.stores,
    };
  }

  /**
   * Walks up to `npc` and talks, as PeopleSystem.use does: a talk that opens counts once a day, then the replies that
   * lead to `want` (people/talk offers) are pressed one by one, each one's effects applied as it is chosen. A signal a
   * reply sends goes to the story on the next frame, and a scene it asks for plays. With no `want` the talk opens and
   * the player walks away. It fails when `npc` cannot be talked to, or the script cannot give `want` now.
   */
  talk(npc: NpcId, want?: Want): this {
    if (!this.canTalk(npc)) throw new Error(`${npc} is not there to talk to on day ${this.day} (${this.tp.phase} ${this.tp.t})`);
    const script = scriptFor(npc), day = this.day;
    const opened = openTalk(script, this.talkCtx(npc));
    if (opened?.kind !== 'talk') {
      if (want !== undefined) throw new Error(`${npc} says nothing on day ${day}, so cannot give ${JSON.stringify(want)}`);
      if (opened?.kind === 'silent' && !Object.hasOwn(this.people.story.flags, `met.${npc}`)) setFlag(this.people, `met.${npc}`, day);
      return this;
    }
    applyTrust(this.people, npc, 'talk', day);
    const session = new TalkSession(script, this.talkCtx(npc), 0);
    if (want !== undefined) {
      const path = offers(script, this.talkCtx(npc), typeof want === 'string' ? { flag: want } : want);
      if (!path) throw new Error(`${npc} cannot give ${JSON.stringify(want)} on day ${day} (opens on ${session.view?.node})`);
      for (const index of path) {
        const shown = session.view?.replies.findIndex((r) => r.index === index) ?? -1;
        const effects = session.press(shown, PRESS_AT);
        if (!effects) throw new Error(`${npc}'s reply ${index} would not press`);
        const told = applyEffects(this.people, npc, effects, day);
        if (told.breakMeeting) this.sim.breakMeeting();
        for (const signal of told.signals) this.pending.push({ kind: 'signal', signal, npc });
        for (const id of told.scenes) this.cue({ kind: 'scene', id });
      }
    }
    session.close();
    const story = this.asked === npc; // the talk the story opened, and not a press on them
    if (story) this.asked = null;
    this.pending.push({ kind: 'talkClosed', npc, scene: this.queue.length > 0, story }); // a scene its reply asked for waits, as in Game
    this.logMissions();
    return this;
  }

  // ---- saves ----

  /** The save a death would reload now (the latest dawn's), copied. */
  snapshot(): SaveData {
    return structuredClone(this.latest);
  }

  /** A death: the reload goes through the real death save (one more catch) and back out of storage, and the run starts afresh from it. */
  restore(s: SaveData): this {
    deathSave(this.kv, SLOT, s, []);
    const back = loadSlot(this.kv, SLOT);
    if (!back) throw new Error('the death save did not load');
    this.load(back);
    return this;
  }

  // ---- inside ----

  /** Starts a run from `s`, as Game does for a New Game, a Continue or a death's reload: fresh beats, sim and queue. */
  private load(s: SaveData): void {
    this.latest = s;
    this.people = livePeople(s.people);
    this.runner = copyRunner(s.runner);
    this.story = s.story ? copyStory(s.story) : newStory();
    this.run = { ...newRun(), pages: [...s.pages], caught: s.caught, nightsOutside: s.nightsOutside, coreDoorOpen: s.coreDoorOpen };
    this.clock = new GameClock(this.world.vaults, continueTime(s.cycle, s.resume));
    const at = s.pos ?? SPAWN;
    Object.assign(this.player, { x: at.x, z: at.z, yaw: at.yaw, crouched: false, sprinting: false, hidden: false });
    this.sim = new PeopleSim(this.seed);
    this.sim.absent = (id, day, cs) => absentAt(this.people, id, day, cs);
    this.beats = makeBeats();
    this.stageCalls = [];
    this.pending = [];
    this.queue = [];
    this.naming = null;
    this.stepDay = 0;
    this.gatesHeld = false;
    this.sleepOk = true;
    this.perch = null;
    this.husks = [];
    this.asked = null;
    // Missions undone by the reload leave the log; the rest keep their order.
    for (let i = this.doneOrder.length - 1; i >= 0; i--) if (!this.done(this.doneOrder[i])) this.doneOrder.splice(i, 1);
  }

  private frame(inputs: readonly StoryInput[], dt: number, dawnCycle: number | null): BeatsOut {
    const tp = this.tp;
    if (this.perch) this.at(this.perch.x, this.perch.z); // on the wall the game holds the player on the perch
    if (tp.day !== this.stepDay) {
      // RunnerSystem's first step of a day: Pell hands over her forecast once it is due.
      this.stepDay = tp.day;
      this.pell(tp.day);
    }
    this.sim.step(tp, dt, this.player);
    this.poses = this.stage(this.sim.poses);
    const all: StoryInput[] = [...this.pending, ...inputs];
    this.pending = [];
    const playing = this.queue.shift();
    if (playing !== undefined) {
      all.push({ kind: 'sceneDone', id: playing, skipped: this.skipNext });
      this.skipNext = !this.skipNext;
    }
    if (this.naming !== null) {
      all.push({ kind: 'named', name: this.naming });
      this.naming = null;
    }
    if (dawnCycle !== null) all.push({ kind: 'dawn', cycle: dawnCycle });
    const run = this.run;
    const ctx: StoryCtx = {
      seed: this.seed, world: this.world, tp, dt, people: this.people, runner: this.runner, zone: this.zone, story: this.story, run,
      walls: wallsAt(this.world, tp, { coreDoorOpen: run.coreDoorOpen, gatesHeld: this.gatesHeld }), player: this.storyPlayer,
      // Talks are had between frames, and the player keeps out of the whisperers' sight.
      poses: this.poses, husks: this.husks, seenBy: () => false, talking: null, book: this.book,
    };
    const out = runBeats(this.beats, ctx, all);
    this.stageCalls = out.stage;
    this.gatesHeld = out.rules.gatesHeld;
    this.sleepOk = out.rules.sleep;
    this.perch = out.rules.perch ?? null;
    for (const cue of out.cues) this.cue(cue);
    this.logMissions();
    if (dawnCycle !== null) this.dawnWork(dawnCycle);
    return out;
  }

  /** Answers a cue as the game would: scenes queue, the name entry is filled in, pages and the core door open, Husks go. */
  private cue(cue: StoryCue): void {
    switch (cue.kind) {
      case 'scene':
        if (!this.queue.includes(cue.id)) this.queue.push(cue.id);
        this.scenes.push(cue.id);
        break;
      case 'nameEntry':
        this.naming = cue.suggestion;
        break;
      case 'talk':
        // As the game's talkTo: the talk opens now or never. Refused, the story does not ask again.
        if (this.canTalk(cue.npc)) this.asked = cue.npc;
        else this.refused.push(cue.npc);
        break;
      case 'page':
        this.run.pages[cue.page - 1] = true;
        break;
      case 'coreDoor':
        this.run.coreDoorOpen = true;
        break;
      case 'ignite':
        // As BreakSystem would, a burn later: the piece is burnt, on today's day (a root wall costs nobody).
        setBroken(this.people, cue.id, this.day, 'burnt');
        break;
      case 'removeHusk':
        this.husks = this.husks.filter((h) => h.id !== cue.id);
        break;
      case 'place':
        this.at(cue.spot.x, cue.spot.z);
        this.player.yaw = cue.spot.yaw;
        if (cue.level) this.player.pitch = 0;
        break;
      case 'end':
        this.ending = cue.ending;
        break;
      default:
        break;
    }
  }

  /** The dawn that ends `cycle`: the fields grow, Pell's forecast for the coming day, the Husks go, then the dawn's save. */
  private dawnWork(cycle: number): void {
    peopleAtDawn(this.people, cycle);
    this.pell(cycle + 1);
    this.husks = [];
    this.latest = dawnSave(this.seed, cycle, this.run, this.player, this.seen0(), this.people, this.runner, this.story);
    this.saves.set(cycle, this.latest);
    this.dawns.push({ day: cycle + 1, open: openMissions(this.people.story.flags, cycle + 1, this.book) });
  }

  private pell(day: number): void {
    if (!pellForecastDue(this.runner, this.people, day)) return;
    grantForecast(this.runner, 'pell');
    this.pellGrants.push(day);
  }

  /** The map as seen: nothing, as far as the story cares. */
  private seen0(): number[] {
    return new Array<number>(CELL_COUNT).fill(-1);
  }

  /**
   * Where the escort puts the staged, standing in for it: held at their spot, following or in the column behind the
   * player (a guide walks with them), or out of sight. Someone the sim leaves out (a runner kept out) is put there too.
   */
  private stage(poses: readonly NpcPose[]): NpcPose[] {
    const out = poses.map((p) => ({ ...p }));
    const p = this.player, back = { x: -Math.sin(p.yaw), z: Math.cos(p.yaw) };
    for (const { id, role } of this.stageCalls) {
      const found = out.find((q) => q.id === id);
      if (role.kind === 'hidden') {
        if (found) found.onStage = false;
        continue;
      }
      if (!isAlive(this.people, id)) continue;
      const pose = found ?? { id, x: p.x, z: p.z, yaw: p.yaw, gait: 'still', speed: 0, activity: 'idle', place: npcDef(id).work, onStage: true };
      if (!found) out.push(pose);
      pose.onStage = true;
      if (pose.activity === 'away' || pose.activity === 'sleep') pose.activity = 'idle'; // with the player now, and awake
      if (role.kind === 'hold') {
        Object.assign(pose, { x: role.spot.x, z: role.spot.z, yaw: role.spot.yaw, gait: 'still' });
        continue;
      }
      const m = role.kind === 'follow' ? role.spacing : role.kind === 'column' ? CONFIG.ESCORT.columnSpacing * (role.index + 1) : CONFIG.ESCORT.spacing;
      pose.x = p.x + back.x * m;
      pose.z = p.z + back.z * m;
    }
    return out;
  }

  private logMissions(): void {
    for (const id of MISSION_IDS) if (this.done(id) && !this.doneOrder.includes(id)) this.doneOrder.push(id);
  }
}
