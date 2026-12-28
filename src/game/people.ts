import type * as THREE from 'three';
import type { AudioEngine } from '../audio/audio';
import { clockJumped, type TimePoint } from '../core/clock';
import { npcDef, type NpcId } from '../people/cast';
import { coverOf } from '../people/cover';
import { scriptFor } from '../people/lines';
import { homeScript } from '../people/lines/home';
import { PLACE_IDS, PLACE_SLOTS, placeSpot, type PlaceId } from '../people/places';
import { PeopleSim } from '../people/sim';
import { applyTrust, hasFlag, peopleAtDawn, setFlag, specialNews, type PeopleState, type TrustChange } from '../people/state';
import { NOTHING_NEW, TalkSession, applyEffects, openTalk, type TalkCtx, type TalkView } from '../people/talk';
import type { Heard } from '../story/heard';
import type { NpcPose } from '../people/routine';
import { EYE_LINE, type CharacterKit } from '../render/characters';
import { QUIET_TIMEOUT_MS, settleWithin } from '../render/gfx/startup';
import { PeopleView, type ShownPose } from '../render/people';
import type { Tier } from '../render/quality';
import type { StagePose } from '../story/director';
import type { SceneId, StorySignal } from '../story/ids';
import { rescueOutcome } from '../story/missions';
import type { DialoguePanel } from '../ui/dialogue';
import { faced, talkAnchors, type Interaction, type UseAnchor } from './interact';
import { MAX_PITCH } from './player';
import type { RunSystem, StepFrame } from './system';

/**
 * Beta stage 04 (game/cast CastSystem.talk): the name each person goes by (the unnamed character's "Unnamed"), the view
 * a talk opens on (a lead line, the "Don't move tonight." option, or the unnamed's own talk), the replies that are the
 * beta's own, and a silent approach, which still counts as an interaction.
 */
export interface TalkBeta {
  nameOf(id: NpcId): string;
  /** A talk of the beta's own in place of `id`'s script (the unnamed's), with no trust and no contact; null: theirs. */
  own(id: NpcId): TalkView | null;
  opening(id: NpcId, view: TalkView): TalkView;
  /** Reply `shown` of `view`: the beta's, the view to show next or null to end the talk; undefined: the session's. */
  pick(id: NpcId, view: TalkView, shown: number): TalkView | null | undefined;
  silent(id: NpcId): void;
}

/** What a talk needs of its panel (ui/dialogue DialoguePanel). */
export type TalkPanel = Pick<DialoguePanel, 'open' | 'close' | 'isOpen' | 'onChoose' | 'onClose'>;

/**
 * The longest the figures wait for the kit's compile, in ms of page time: the graphics load test's bound (R22c), so a
 * compile that never settles holds the people no longer than it holds the load's test.
 */
export const COMPILE_DEADLINE_MS = QUIET_TIMEOUT_MS;

/** What the people need of a run (Game). */
export interface PeopleHost {
  readonly seed: number;
  /** The run's scene, which the figures join, and the camera they are seen through. */
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  /** The characters, loading since the page opened (ruling C8). The figures join once they are in; a failure leaves none. */
  readonly characters: Promise<CharacterKit>;
  /**
   * Compiles every material in the scene (Game.compileAll), so the figures' first sight doesn't stall; settles once the
   * programs are built. Nobody is shown until it has (ruling (a)), or COMPILE_DEADLINE_MS on.
   */
  compile(): Promise<unknown>;
  /** The clock's time now. */
  timePoint(): TimePoint;
  /** Game seconds per real second (Game.timeScale): a step's dt is real seconds. */
  timeScale(): number;
  /** The graphics tier the view draws at. */
  tier(): Tier;
  /** Where the player stands, and their eye's pitch (rad, up positive), which a talk turns to the talker's eyes. */
  readonly player: { readonly x: number; readonly z: number; pitch: number };
  /**
   * The height a talk's look is measured from (meetEyes): the player's eye, which in third person is not where the
   * camera stands. Without it, the camera's world y.
   */
  eyeY?(): number;
  /**
   * The camera's place when this frame is drawn from the chase camera (third person), else null: the people's view hides
   * anyone it passes through (render/people PeopleView.update, R19). Without it, none.
   */
  chaseAt?(): Readonly<THREE.Vector3> | null;
  /** Trust, the story's flags and what the player carries (Game.people): a talk reads them and its replies change them. */
  readonly people: PeopleState;
  /** What was heard in this game (story/heard): nobody opens a talk with words the player has had in full. */
  readonly heard?: Heard;
  /** The talk panel (GameUi.dialogue). */
  readonly dialogue: TalkPanel;
  /** The partner murmurs under each node's lines, a phrase a line; a talk's end hushes the murmur still playing. */
  readonly audio: Pick<AudioEngine, 'murmur' | 'hush'> & { readonly murmurOpen?: number };
  /** A toast on the next HUD update. */
  notify(text: string): void;
  /** ...of a person's words: it stays longer, and the dev waits for it. None: a plain toast. */
  notifyWords?(text: string): void;
  /** Touch mode now: the replies carry no digit, and leaving a talk goes straight back to play (walkAway). */
  touch(): boolean;
  /** Frees the pointer lock, if the page holds it (desktop), so the replies can be clicked. */
  freeLock(): void;
  /**
   * Takes the run's input back (Game.requestLock). Called inside the click or keydown that picked the last reply, and
   * in touch mode inside the tap that left the talk.
   */
  requestLock(): void;
  /** The journal is open: nobody can be talked to until it closes. */
  journalOpen(): boolean;
}

/** Someone stood where the story says (story/director): a scene's actor, or a beat's role, or off stage. */
export type { StagePose } from '../story/director';

/**
 * Who stages people: a playing scene (the cutscene player), the story's beats (their roles), the truck (game/truck: Lio
 * at the wheel, or by her door after a drive) and work (game/breaks: Ewan mending, an axe-holder chopping). The scene's
 * wins, then the story's, then the truck's, then work's.
 */
export type StageLayer = 'scene' | 'story' | 'work' | 'drive';

/**
 * A staged person as the figures and the talk anchors see them: on stage unless `hidden`, at work (so they can be talked
 * to), walking or jogging when that is their motion, else still. `sim` is their own pose, if the sim has them: its place
 * is kept. A scene moves its people itself and names no speed (0 here): their motion plays at its own rate.
 */
function stagedPose(s: StagePose, sim: NpcPose | undefined): ShownPose {
  const gait = s.motion === 'walk' || s.motion === 'jog' ? s.motion : 'still';
  return {
    id: s.id, x: s.x, z: s.z, yaw: s.yaw, gait, speed: 0, activity: 'work', place: sim?.place ?? npcDef(s.id).work, onStage: s.hidden !== true,
    motion: s.motion, staged: true,
  };
}

/** Within this many metres of one of their place's spots, someone stands at that place (a talk's Cond.at). */
const AT_REACH = 1.5;

/**
 * The place `pose` stands at, for a talk's `at`: the one whose spot they stand on (within AT_REACH), the place their
 * routine has them bound for first, then any other (someone the story stood elsewhere); none between places.
 */
export function placeAt(pose: Pick<NpcPose, 'x' | 'z' | 'place'>): PlaceId | undefined {
  const near = (place: PlaceId): boolean => {
    for (let slot = 0; slot < PLACE_SLOTS[place]; slot++) {
      const s = placeSpot(place, slot);
      if (Math.hypot(s.x - pose.x, s.z - pose.z) <= AT_REACH) return true;
    }
    return false;
  };
  if (near(pose.place)) return pose.place;
  return PLACE_IDS.find((place) => place !== pose.place && near(place));
}

/** What a try at talking to someone lying hurt says: the healer is with them, and no conversation opens. */
export const hurtToast = (name: string): string => `${name} is hurt. Juno is seeing to them.`;
/** What a try at talking says while the stolen gun is in your hand (SL-12): nobody has an ordinary word for you. */
export const gunToast = (name: string): string => `${name} keeps away from the gun, and says nothing.`;

/** Real seconds now: the talk's clock (TalkSession), since the talk pause holds the game's. */
const realNow = (): number => performance.now() / 1000;

/** Metres a person's face stands ahead of the feet it is drawn over (about 0.15 with the fitted heads), which a talk's look aims at. */
const FACE_AHEAD = 0.15;
/** Allow for an eye line 8 cm below average and an open lower lip another 14 cm down. */
const LOWEST_LIP = EYE_LINE.stand - 0.08 - 0.14;
/** Radians below centre. At 70 degrees vertical this is 57% down the frame, above the panel starting at 60%. */
const LIP_ANGLE = 0.1;
/**
 * Real seconds a talk's look takes to reach the talker's eyes (meetEyes): about a glance, eased in and out
 * (smoothstep). The same as CONFIG.TALK.openGrace, so it settles before a reply can be picked.
 */
export const LOOK_EASE = 0.25;

/** A person's voice for their murmur: a hash of their id (FNV-1a), the same every run. */
export function voiceOf(id: NpcId): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * The people as a run system: the pure sim (people/sim) steps with the run, and the figures (render/people) draw what
 * it says. It adds no collision (ruling C2: people are not solid). Once the figures are in, everyone on stage is a use
 * target (talkAnchors) while the journal is shut; E or Use on one opens a talk (people/talk) in the panel, which holds
 * time still (ruling C1) until a last reply or Esc. The whisperers watch for the player from their meeting (ruling
 * C4), and a reply can break it up.
 */
export class PeopleSystem implements RunSystem {
  readonly sim: PeopleSim;
  readonly view = new PeopleView();
  private ended = false;
  /** Clears the compile deadline's timer (compiledWithin), so an ended run hears nothing from it. */
  private stopDeadline: () => void = () => {};
  /** The figures are in (ruling C8): until then, and for good after a failed load, nobody is there to see or be seen. */
  private figuresIn = false;
  /** The talk open now: who with, its session, where they stand, and whether the story opened it (talkTo). */
  private talk: { npc: NpcId; session: TalkSession; x: number; z: number; story: boolean; view?: TalkView; opening?: number } | null = null;
  /** Beta stage 04's part in talks (TalkBeta); null: as before. */
  beta: TalkBeta | null = null;
  /** A talk's look easing in (meetEyes): the pitch from `from` to `to` over LOOK_EASE, `t` real seconds in; t < 0 when still. */
  private readonly look = { from: 0, to: 0, t: -1 };
  /** Who today's duty is worked beside, or null: the duties (DutySystem) say, and a talk with them knows it (dutyToday). */
  dutyNpc: NpcId | null = null;
  /** Who each layer stands where (stage), null for nobody. */
  private readonly staged: Record<StageLayer, readonly StagePose[] | null> = { scene: null, story: null, work: null, drive: null };
  /**
   * The story's part in a talk (Phase 4): a reply's scenes and signals, as the reply is picked, for the story to play and
   * hear (game/story). None until the story is wired in.
   */
  onStory: ((npc: NpcId, scenes: SceneId[], signals: StorySignal[]) => void) | null = null;
  /**
   * A talk with `npc` has closed, however it ended (end): the story hears it as a `talkClosed` input. `story`: the
   * story itself had opened it (talkTo), and not a press on them.
   */
  onTalkClosed: ((npc: NpcId, story: boolean) => void) | null = null;
  /** The name the player gave, for `{name}` in talks and in a whisperer's caught line: null before one (the story sets it). */
  storyName: () => string | null = () => null;
  /** Whether the stolen gun is in the player's hand (the story's gun line): nobody talks to them then (gunToast), and the truck offers no use (Game). */
  gunOut: () => boolean = () => false;

  constructor(private readonly host: PeopleHost) {
    this.sim = new PeopleSim(host.seed);
    host.scene.add(this.view);
    // A failed load is logged once, where it started (main.ts); the run plays on without figures.
    host.characters.then((kit) => {
      if (this.ended) return;
      this.view.setKit(kit);
      // Nobody is drawn, or answers, until the kit's programs are built (ruling (a)): their compile would hitch in play.
      const ready = this.compiledWithin(host);
      this.view.holdUntil(ready);
      void ready.then(() => {
        if (!this.ended) this.figuresIn = true;
      });
    }, () => {});
    host.dialogue.onChoose = (shown) => this.choose(shown);
    host.dialogue.onClose = (back) => this.walkAway(back);
  }

  /**
   * The kit's compile (host.compile), settled, or COMPILE_DEADLINE_MS of page time on, whichever comes first: a compile
   * that never settles must not keep the people away for the run. A compile that throws counts as settled at once. Either
   * is logged, once; the figures then show and answer, their programs built as they are first drawn.
   */
  private compiledWithin(host: PeopleHost): Promise<void> {
    let compiled: Promise<unknown>;
    try {
      compiled = host.compile();
    } catch (e) {
      console.error('people: the kit\'s compile threw; the figures show without it', e);
      return Promise.resolve();
    }
    return settleWithin(compiled, COMPILE_DEADLINE_MS, (fn, ms) => {
      const timer = setTimeout(() => {
        if (!this.ended) console.warn(`people: the kit's compile has not settled in ${ms / 1000} s; the figures show without it`);
        fn();
      }, ms);
      this.stopDeadline = () => clearTimeout(timer);
      return this.stopDeadline;
    });
  }

  /**
   * Stands `poses` on `layer` from now on (null clears it): each of them where it says, in its motion, whatever the sim
   * has them doing, and even when the sim leaves them out (PeopleSim.absent: a runner kept out). A person on
   * more than one layer stands where the scene's says, else the story's, else the truck's, else work's. A staged person
   * can be talked to where they stand.
   */
  stage(layer: StageLayer, poses: readonly StagePose[] | null): void {
    // An empty layer stages nobody: kept as none, so the poses' fast path (the sim's own) holds while nobody is staged.
    this.staged[layer] = poses && poses.length > 0 ? poses : null;
    this.stagedStamp++;
  }

  /** Bumped by every stage(): with the sim's poses (a new array each step), the key the shown poses are kept on. */
  private stagedStamp = 0;
  private shown: { sim: readonly NpcPose[]; stamp: number; poses: readonly ShownPose[] } | null = null;

  /**
   * Everyone as they are drawn and met: the sim's poses, with the staged put where they are staged (stage). Read several
   * times a frame (the figures, the name tags, the talk anchors, the story's context, the lead watch): the merge is made
   * once per sim step or stage() call and kept until then (perf, 2026-12-17).
   */
  get poses(): readonly ShownPose[] {
    const { scene, story, work, drive } = this.staged;
    const simPoses = this.sim.poses;
    if (!scene && !story && !work && !drive) return simPoses;
    const kept = this.shown;
    if (kept && kept.sim === simPoses && kept.stamp === this.stagedStamp) return kept.poses;
    const all = new Map<NpcId, ShownPose>(simPoses.map((p) => [p.id, p]));
    for (const layer of [work, drive, story, scene]) for (const s of layer ?? []) all.set(s.id, stagedPose(s, simPoses.find((p) => p.id === s.id)));
    const poses = [...all.values()];
    this.shown = { sim: simPoses, stamp: this.stagedStamp, poses };
    return poses;
  }

  /** Everyone on stage, once the figures are in and while the journal is shut: nobody answers who cannot be seen. */
  anchors(): readonly UseAnchor[] {
    if (!this.figuresIn || this.host.journalOpen()) return [];
    const beta = this.beta, all = talkAnchors(this.poses);
    return beta ? all.map((a) => (a.target.kind === 'talk' ? { ...a, target: { ...a.target, name: beta.nameOf(a.target.npc) } } : a)) : all;
  }

  /** Draws `ids` faceless (beta stage 04: the unnamed character's actors), everyone else with their own face. */
  setFaceless(ids: readonly NpcId[]): void {
    this.view.faceless.clear();
    for (const id of ids) this.view.faceless.add(id);
  }

  /** Trust, the story's flags and what the player carries: the run's people state (PeopleHost.people). */
  get state(): PeopleState {
    return this.host.people;
  }

  /** Who the talk open now is with, or null. */
  get talkingTo(): NpcId | null {
    return this.talk?.npc ?? null;
  }

  /**
   * Whether the figures are in: the kit came, and its compile settled (or its deadline passed). Until then nobody is
   * drawn or answers; after a failed load, never.
   */
  get figuresReady(): boolean {
    return this.figuresIn;
  }

  /** Where the partner of the talk open now stands, as the talk opened (the talk's own, made then), or null. */
  get talkSpot(): Readonly<{ x: number; z: number }> | null {
    return this.talk;
  }

  /** Whether `id`'s figure was drawn in the last frame's view: false for anyone out of it, off stage, or with no figures. */
  inView(id: NpcId): boolean {
    return this.view.figure(id)?.root.visible ?? false;
  }

  /**
   * E or Use on someone. Their script opens in the panel: the pointer is freed (desktop), and opening counts as a talk
   * with them, once a day (a live special it unlocks is a toast, as one a reply unlocks is), before the first node is
   * chosen, so that node sees the trust the talk just reached. `meeting` tells whether they stand at their meeting,
   * though no script opens on it: walking up, the whisperers see the player and break up first (ruling P2-R19). A
   * silent line (Sol) is a toast that marks them met and opens nothing. Someone lying hurt also gets only a toast (hurtToast): no talk, no trust, not met.
   * So does anyone at all while the stolen gun is out (gunToast).
   */
  use(t: Interaction, f: StepFrame): boolean {
    if (t.kind !== 'talk') return false;
    this.open(t.npc, f.tp);
    return true;
  }

  /**
   * The story opens a talk with `id` (a `talk` cue): wherever they stand, with no reach or view to check, as a press on
   * them would (use). True when a talk opened; false with them not in the base or off stage, a talk already open, a
   * silent line, or someone lying hurt.
   */
  talkTo(id: NpcId): boolean {
    return this.open(id, this.host.timePoint(), true);
  }

  /**
   * Opens `npc`'s talk at `tp`, if they are in the base and no talk is open; true when one opened. The talk's context
   * carries the story's act (written each step by the story), the player's name, how the rescue ended, the stores and
   * the place they stand at (placeAt).
   */
  private open(npc: NpcId, tp: TimePoint, story = false): boolean {
    const pose = this.poses.find((p) => p.id === npc);
    if (!pose || !pose.onStage || this.talk) return false;
    // Someone lying hurt (routine hurtToday) is not up to talking: no script opens, and the toast says why.
    if (pose.activity === 'hurt' && pose.gait === 'still') {
      this.host.notify(hurtToast(npcDef(npc).name));
      return false;
    }
    // Nobody offers ordinary talk to someone holding the stolen gun: no script opens, and the toast says why.
    if (this.gunOut()) {
      this.host.notify(gunToast(npcDef(npc).name));
      return false;
    }
    const st = this.host.people, script = homeScript(npc, st.story.flags) ?? scriptFor(npc), day = tp.day, at = placeAt(pose);
    /** The talk's context, read from the people state as it stands when called. */
    const ctxNow = (): TalkCtx => ({
      npc, trust: st.trust[npc], day, act: st.story.act, phase: tp.phase, flags: st.story.flags, carrying: st.hands,
      meeting: this.sim.atMeeting(npc), dutyToday: this.dutyNpc === npc,
      name: this.storyName(), rescue: rescueOutcome(st.story.flags), stores: st.stores, at, heard: this.host.heard,
    });
    const before = new TalkSession(script, ctxNow(), realNow());
    const own = this.beta?.own(npc) ?? null;
    if (own) {
      // The beta's own talk (the unnamed character's): their script and trust stay out of it; the beta counts it.
      this.talk = { npc, session: before, x: pose.x, z: pose.z, story };
      this.meetEyes(pose);
      this.host.freeLock();
      this.show(own);
      return true;
    }
    if (!before.view) {
      // A silent line, or nothing to say (never so for a sound script: checkScript).
      const opened = openTalk(script, ctxNow());
      if (opened?.kind === 'silent') {
        this.host.notify(opened.line);
        this.host.heard?.add(opened.line);
        if (!hasFlag(st, `met.${npc}`)) setFlag(st, `met.${npc}`, day);
        this.beta?.silent(npc); // Sol never answers, but going to him counts (beta stage 04)
      }
      return false;
    }
    // A talk opens, so it counts; then its first node sees the trust, and any special, that talk just brought. Should
    // the rise turn the opening silent (no script does), the talk keeps the opening it had.
    const change = applyTrust(st, npc, 'talk', day);
    const after = new TalkSession(script, ctxNow(), realNow());
    const session = after.view ? after : before;
    this.talk = { npc, session, x: pose.x, z: pose.z, story };
    this.meetEyes(pose);
    this.tell([change]);
    this.host.freeLock();
    this.show(this.beta?.opening(npc, session.view!) ?? session.view!);
    return true;
  }

  /**
   * Turns the player's eye to `pose`'s eyes as a talk with them opens (stage 4 Task 11), every talk, a press's or the
   * story's (talkTo): the standing eye line (a sitter stands to talk), FACE_AHEAD m nearer than their feet.
   * In first person tilt down just enough to clear the replies while they speak. The chase has its own two-shot.
   * Measured from the eye: host.eyeY, else the camera's own
   * height (in first person the eye's, crouched or not). The pitch eases there over LOOK_EASE (easeLook), within
   * MAX_PITCH; the yaw stays the player's. Nothing else moves the pitch meanwhile: the talk pauses the run ('talk'), and
   * Game steps no player while paused.
   */
  private meetEyes(pose: NpcPose): void {
    const p = this.host.player, eye = this.host.eyeY?.() ?? this.host.camera.matrixWorld.elements[13];
    const along = Math.max(Math.hypot(pose.x - p.x, pose.z - p.z) - FACE_AHEAD, FACE_AHEAD);
    const look = this.look;
    look.from = p.pitch;
    const eyes = Math.atan2(EYE_LINE.stand - eye, along);
    const aim = this.host.chaseAt?.() ? eyes : Math.min(eyes, Math.atan2(LOWEST_LIP - eye, along) + LIP_ANGLE);
    look.to = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, aim));
    look.t = 0;
  }

  /**
   * Steps a talk's look (meetEyes) by `dt` real seconds, a frame's: smoothstep from its start to the talker's eyes, there
   * at LOOK_EASE, and then still. A talk that ends sooner leaves the pitch where it is (end). Makes nothing.
   */
  private easeLook(dt: number): void {
    const look = this.look;
    if (look.t < 0) return;
    look.t = Math.min(look.t + dt, LOOK_EASE);
    const u = look.t / LOOK_EASE;
    this.host.player.pitch = look.from + (look.to - look.from) * u * u * (3 - 2 * u);
    if (look.t >= LOOK_EASE) look.t = -1;
  }

  holding(): boolean {
    return this.talk !== null;
  }

  /** Ends an open talk, applying nothing (Review Focus 4): a catch's fade must not wait under it. Nothing open, nothing. */
  endTalk(): void {
    this.end();
  }

  /** A dawn ends `cycle`: the base's own dawn work (people/state peopleAtDawn: the fields grow), before its save. */
  onDawn(cycle: number): void {
    peopleAtDawn(this.host.people, cycle);
  }

  /**
   * The sim steps on game seconds; then, unless a talk is open (time stands still in one), the whisperers look up
   * (PeopleSim.watch) from behind the base's cover. What they say is one toast.
   */
  step(f: StepFrame): void {
    this.sim.step(f.tp, f.dt * this.host.timeScale(), f.player, faced(f.player, this.sim.poses));
    if (!this.figuresIn || this.talk) return;
    const st = this.host.people;
    const { toasts, changes } = this.sim.watch(f.player, coverOf(st.beds), st, f.tp.day, this.storyName());
    const all = [...toasts, ...specialNews(changes)];
    if (all.length > 0) this.host.notify(all.join(' ')); // one toast shows at a time: the curt line, then why
  }

  /**
   * Draws with the frame's real seconds, so the figures move even while time stands still in a talk (C1); under the
   * pause menu the view holds still and Game gives them none (RunSystem.draw). A clock that jumped with no step since
   * (clockJumped by no seconds: a wake under the black, a debug jump while paused, the frames before the first step) is
   * a jump for the sim too, so the figures always stand where the clock says. The talk partner turns to the player and
   * talks, and the player's look eases to their eyes (easeLook) on the same real seconds, still under the pause menu.
   * The staged stand where they are staged (stage), moving on the same real seconds.
   */
  draw(_dt: number, realDt: number): void {
    this.easeLook(realDt);
    const tp = this.host.timePoint();
    if (clockJumped(this.sim.time, tp, 0)) this.sim.step(tp, 0, this.host.player);
    const { player } = this.host, t = this.talk;
    this.view.day = tp.day;
    const dt = this.frozen ? 0 : realDt;
    if (t && dt > 0) t.opening = this.host.audio.murmurOpen ?? 0;
    this.view.update(this.poses, this.host.camera, dt, this.host.tier(), t && {
      id: t.npc, x: player.x, z: player.z, y: this.host.eyeY?.() ?? this.host.camera.matrixWorld.elements[13],
      opening: t.opening ?? 0,
    }, this.host.chaseAt?.() ?? null);
  }

  /** Everyone held still mid-motion where they stand (beta stage 12: Shelved's scene); their figures get no seconds. */
  frozen = false;

  dispose(): void {
    this.ended = true;
    this.stopDeadline();
    this.end();
    // Out of the scene first: the run's scene disposal frees every geometry it holds, the figures' shared buffers too.
    this.view.removeFromParent();
    this.view.dispose();
  }

  /**
   * The reply at `shown` on screen was picked (inside its click or keydown). Its effects apply to the people state on
   * the clock's day; then the next node shows, or, the talk over, the run takes the player's input back in that same
   * gesture. A pick within the grace of opening, or of nothing, does nothing.
   */
  private choose(shown: number): void {
    const t = this.talk;
    if (!t) return;
    const own = t.view && this.beta ? this.beta.pick(t.npc, t.view, shown) : undefined;
    if (own !== undefined) {
      if (own) return this.show(own);
      this.end();
      this.host.requestLock();
      return;
    }
    const effects = t.session.press(shown, realNow());
    if (!effects) return;
    const { changes, breakMeeting, scenes, signals } = applyEffects(this.host.people, t.npc, effects, this.host.timePoint().day);
    this.tell(changes);
    if (breakMeeting) this.sim.breakMeeting(); // they head off once the talk lets time run again
    if (scenes.length > 0 || signals.length > 0) this.onStory?.(t.npc, scenes, signals);
    const next = t.session.view;
    if (next) {
      this.show(next);
      return;
    }
    const { last } = t.session;
    this.end();
    if (last !== null && !this.host.heard?.has(last)) {
      this.host.heard?.add(last);
      const words = `${this.beta?.nameOf(t.npc) ?? npcDef(t.npc).name}: ${last}`;
      if (this.host.notifyWords) this.host.notifyWords(words);
      else this.host.notify(words);
    }
    this.host.requestLock();
  }

  /**
   * Leaving the talk, X, × or Esc: it ends with nothing applied (Review Focus 4). In touch mode the same tap takes the run
   * back to play (ruling P2-R42), and so does X on a desktop (`back`: it paused the game as Esc does, blind play, round 7);
   * Esc dropped the pointer lock, so there the run lands on its pause menu.
   */
  private walkAway(back = false): void {
    if (!this.talk) return;
    this.end();
    if (back || this.host.touch()) this.host.requestLock();
  }

  /** A toast for each live special these trust changes unlocked (specialNews), as one: a hook's says nothing. */
  private tell(changes: readonly (TrustChange | null)[]): void {
    const news = specialNews(changes);
    if (news.length > 0) this.host.notify(news.join(' '));
  }

  /** A node of the talk on screen, and the partner's murmur under it: a phrase for each line. */
  private show(view: TalkView): void {
    const t = this.talk!;
    t.view = view;
    t.opening = 0;
    const said = view.lines.filter((l) => l !== NOTHING_NEW);
    this.host.heard?.add(...said);
    this.host.dialogue.open(this.beta?.nameOf(t.npc) ?? npcDef(t.npc).name, view, this.host.touch());
    if (said.length > 0) this.host.audio.murmur({ x: t.x, z: t.z }, voiceOf(t.npc), said.length);
  }

  /**
   * Closes the talk, if one is open: the session applies nothing more, the panel goes, the partner's murmur is hushed,
   * and the story hears who it was with (onTalkClosed). Every way a talk ends comes here: × or Esc, the last reply, a
   * catch (endTalk) and the run's end.
   */
  private end(): void {
    const t = this.talk;
    if (!t) return;
    this.talk = null;
    this.look.t = -1;
    t.session.close();
    this.host.dialogue.close();
    this.host.audio.hush();
    this.onTalkClosed?.(t.npc, t.story);
  }
}
