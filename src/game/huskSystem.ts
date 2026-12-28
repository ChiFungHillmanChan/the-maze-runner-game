import type * as THREE from 'three';
import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { worldToCell } from '../core/grid';
import { learnName, loadNames, saveNames, type NamesBook } from '../core/keep';
import type { KV } from '../core/save';
import { huskLook, nameIdOf, ownerOf, plateOf, type HuskOwner } from '../people/husks';
import { hasFlag, setFlag, type PeopleSave } from '../people/state';
import { CALL_LOST, callTarget, ringPick, steer } from '../story/calling';
import type { DevSave, LogKind } from '../story/devlog';
import { LINE_SHOW, lineNow, newHuskLines, type LineHusk, type SpokenLine } from '../story/huskLines';
import { huskName, isNameSource, learnedFlag, ringNames, sourceOwner, spokenHusk, type NameSource } from '../story/huskNames';
import { calledBack, catchOutcome, noteCatch, p6Speed, riseBehind, rollIn } from '../story/huskRun';
import { raidTargets } from '../story/raid';
import { timesFired } from '../story/patches';
import { chaseAsked } from '../story/todos';
import { CALLED_REPLY, CALL_NONE, CALL_PICK, CALL_PICK_TOUCH, CALL_PROMPT, CALL_PROMPT_HUSK, CALL_PROMPT_HUSK_TOUCH, CALL_PROMPT_TOUCH, CALL_RIGHT, CALL_WRONG, NAME_LEARNED, huskScript } from '../story/script/s10';
import type { StorySave } from '../story/state';
import { CallRing } from '../ui/callRing';
import { HuskPlates, type PlatePose, type PlateText } from '../ui/huskPlates';
import type { InputFrame } from './input';
import type { NightFlow } from './nightFlow';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';

// The run's Husks as the beta has them (beta stage 06; spec §7.3, §7.6, §8.5, §17.8): the people cut this run rolled
// in as NPC_11+, the names learned (the run's flags and the names book), their plates and old lines, calling a name,
// the catches toward Stand-In, and the base raid. Game builds it after the dev log; later stages reach it as Game.husks.

/** Under the open ring, until a name is picked: how one is (a number pressed did nothing, and nothing said so). */
export const pickHint = (picked: number | null, touch: boolean): string | null => (picked !== null ? null : touch ? CALL_PICK_TOUCH : CALL_PICK);

/** Seconds a wrong name's pink flash stays on the plate. */
export const FLASH_TIME = 0.9;
/** Seconds the "no names yet" line stays under the middle after a call with none. */
const NONE_SHOW = 2.5;

/** The run's parts the Husk system reads and acts on. */
export interface HuskParts {
  seed: number;
  kv: KV | null;
  story: StorySave;
  people: PeopleSave;
  night: NightFlow;
  player: PlayerState;
  timePoint(): TimePoint;
  notify(text: string): void;
  /** The same, kept up as long as a person's words. */
  notifyWords?(text: string): void;
  /** The dev's log (game/betaLog): calls and catches go in with the Husk's owner as subject. */
  log: { logEvent(kind: LogKind, subject?: string, place?: string, n?: number): void };
  /** The dev's memory (BetaLog.dev): P6's fixes make each night's Husks faster, and the day's tests done. */
  dev(): DevSave;
  /** The run UI's root (GameUi.root, `.game-ui`): the plates and the ring build into it. */
  uiRoot: HTMLElement;
  /** Touch mode: the mouth button, and the finger steers the ring. */
  touch(): boolean;
  /** The base's pieces (game/breaks BreakSystem.smash): a raiding Husk breaks one. */
  smash(piece: string): boolean;
}

/** The hint while a name can be called: to a Husk in earshot, or at a bed. */
const callHint = (husk: boolean, touch: boolean): string =>
  husk ? (touch ? CALL_PROMPT_HUSK_TOUCH : CALL_PROMPT_HUSK) : touch ? CALL_PROMPT_TOUCH : CALL_PROMPT;

export class HuskSystem implements RunSystem {
  /** The plates and the ring on screen: none on a root with no document (a test's stand-in for the run UI). */
  readonly plates: HuskPlates | null;
  readonly callRing: CallRing | null;
  /** The names book as this run knows it: loaded once, written through on every name learned. */
  private book: NamesBook;
  /** Game seconds of play this run (each step's dt): the lines' and the flashes' clock. */
  private now = 0;
  private readonly lines = newHuskLines();
  /** By Husk id: the old line it says now, and the reply of one called right (said once, softly). */
  private readonly said = new Map<number, SpokenLine>();
  /** The Husks called right this run: their plates say their names. */
  private readonly named = new Set<number>();
  /** By Husk id: until when its plate flashes pink (a wrong name). */
  private readonly flashUntil = new Map<number, number>();
  /** The ring: the Husk it calls, the names it offers, and the look's travel that picks. */
  private ringFor: number | null = null;
  private ringOwners: HuskOwner[] = [];
  /** Stage 07: the ring is open on a sleeper at your bedside in `_cut/` (ringFor is its Husk), not on one of the night's. */
  private atBed = false;
  /** Stage 07 (game/liftSystem): the sleeper crouched beside in `_cut/` (story/lift LiftRun.bedside), or null; none above. */
  bedside: (() => { husk: number; owner: HuskOwner } | null) | null = null;
  /** Stage 07: a bedside call made, right or wrong, for `_cut/`'s beat to hear (LiftRun.calls). */
  onBedCall: ((husk: number, owner: HuskOwner, right: boolean) => void) | null = null;
  private readonly pointer = { x: 0, y: 0 };
  private wasHeld = false;
  private noneUntil = -Infinity;
  /** A Husk is near enough to hear a call (the prompt and the mouth button show). */
  private near = false;
  /** What is near is a Husk, not a bed. */
  private nearHusk = false;
  /**
   * The plates and the ring were put away at the last draw (a scene, a pause or talk, the journal open): Q held then is
   * not a call. The journal's own Q turns its tabs while play goes on under it.
   */
  private hidden = false;
  private readonly speakers: LineHusk[] = [];
  private readonly poses: PlatePose[] = [];
  private readonly text: PlateText = { plate: '', named: false, line: null, slow: false, flash: false };

  /** Beta 15e: the owners following you when the save this run loaded was made, until the night brings them back. */
  private pending: HuskOwner[];

  constructor(private readonly p: HuskParts) {
    this.pending = [...(p.story.husks.called ?? [])];
    this.book = loadNames(p.kv);
    rollIn(p.story.husks, p.people);
    p.night.lookOf = (id) => huskLook(id, p.story.husks.extra);
    p.night.nightSpeed = () => p6Speed(timesFired(p.dev(), 'P6'));
    const ui = p.uiRoot.ownerDocument ? p.uiRoot : null;
    this.plates = ui && new HuskPlates(ui);
    this.callRing = ui && new CallRing(ui);
  }

  /** Whose Husk `id` is this run (NPC_11+ from the run's cut list), or null. */
  ownerOf(id: number): HuskOwner | null {
    return ownerOf(id, this.p.story.husks.extra);
  }

  /** The names in the book, as learned. */
  get learned(): readonly string[] {
    return this.book.learned;
  }

  // ---- names ----

  /**
   * A name learned at `source` (§8.5): this stage's six places (beats/huskNames, through the `learn` cue), and every later
   * stage's own (the hooks named in story/huskNames NAME_SOURCES). Sets `learned.<name>` on the run, writes the names
   * book (it survives Reinstall), and says so (S18 name.learned) the first time this run. True when it was new to the run.
   */
  learn(source: NameSource): boolean {
    if (!isNameSource(source)) return false;
    const owner = sourceOwner(source), flag = learnedFlag(owner);
    const fresh = !hasFlag(this.p.people, flag);
    if (fresh) setFlag(this.p.people, flag, this.p.timePoint().day);
    const book = learnName(this.book, nameIdOf(owner));
    if (book !== this.book) {
      this.book = book;
      saveNames(this.p.kv, book);
    }
    if (fresh) (this.p.notifyWords ?? this.p.notify)(NAME_LEARNED.replace('{name}', huskName(owner)));
    return fresh;
  }

  /** What the dev calls `subject`'s Husk in its lines (story/huskNames spokenHusk), or null for no Husk's owner. */
  spoken(subject: string): string | null {
    return spokenHusk(subject, this.book.learned, this.p.story.husks.extra);
  }

  /** The names the call ring offers now (story/huskNames ringNames). */
  ring(): HuskOwner[] {
    return ringNames(this.book.learned, this.p.people, this.p.story.husks.extra);
  }

  // ---- catches (§7.3) ----

  /**
   * A catch by Husk `catcher` (null: the truck's trap, no Husk's): tallied on its owner in the run's Husk block, which a
   * rollback carries (game/carry DAY1_CARRY), and the ending it is. Stand-In (`double`) for the third catch by the same
   * Husk, or NPC_10's touch while you are not sprinting, and then Remy's name is learned (S10's Stand-In source); null
   * for every other catch, a rollback to this morning.
   */
  caught(catcher: number | null, sprinting: boolean): 'double' | null {
    if (catcher === null) return null;
    const owner = this.ownerOf(catcher);
    const count = owner ? noteCatch(this.p.story.husks, owner) : 0;
    const ending = catchOutcome(catcher, sprinting, count);
    if (ending === 'double') this.learn('remy.standin');
    return ending;
  }

  /** How many times `owner`'s Husk has caught you this run (lane 03's dev lines read it). */
  catchesBy(owner: HuskOwner): number {
    return this.p.story.husks.catches[owner] ?? 0;
  }

  // ---- the raid (§7.1) ----

  /**
   * The base raid, stage 08's to start once its 03:00 hole in the base north wall is open (NightFlow.setWalls with the
   * hole): Husks `ids` (default: every one out and awake that is not following you) walk the walls as they stand to the
   * pen's gate and fences still whole (story/raid), ignoring you and the people, never catching, and smash each in turn
   * (SMASH_TIME). Dawn sinks them as it does every Husk (05:00). Returns how many went.
   */
  raid(ids?: readonly number[]): number {
    const night = this.p.night, out = ids ?? night.views().filter((v) => v.mode !== 'called').map((v) => v.id);
    return night.raid(out, raidTargets(this.p.people.story.flags), (piece) => void this.p.smash(piece));
  }

  // ---- calling ----

  /** The ring is open on a Husk now. */
  get ringOpen(): boolean {
    return this.ringFor !== null;
  }

  /**
   * Called each frame before the look turns the view (Game.update): while the ring is open on a desktop, the mouse's
   * travel steers the ring's pick and the view holds still.
   */
  steal(input: InputFrame): void {
    if (this.ringFor === null || this.p.touch()) return;
    steer(this.pointer, input.lookDX, input.lookDY);
    input.lookDX = input.lookDY = 0;
  }

  /**
   * Calls Husk `id` by `name` (§7.6, §17.8). Right: it stops and follows you (NightFlow.call), its plate types the name
   * in, it says its reply once, and the log has `callright` (+2 Humanity the first time for that Husk). Wrong: it lunges,
   * WRONG_SPEED faster till dawn, its plate flashes pink, and the log has `callwrong`. Null when it cannot hear (not out,
   * not awake, or following you already). Stage 07's bedside call in `_cut/` comes here too.
   */
  callName(id: number, name: HuskOwner): 'right' | 'wrong' | null {
    const owner = this.ownerOf(id);
    if (owner === name) {
      if (!this.p.night.call(id)) return null;
      this.named.add(id);
      this.said.set(id, { id, text: huskScript(owner)?.reply ?? CALLED_REPLY, slow: false, until: this.now + LINE_SHOW });
      this.p.log.logEvent('callright', owner);
      return 'right';
    }
    if (!this.p.night.lunge(id, this.p.player.x, this.p.player.z)) return null;
    this.flashUntil.set(id, this.now + FLASH_TIME);
    this.said.delete(id);
    this.p.log.logEvent('callwrong', owner ?? `husk${id}`);
    return 'wrong';
  }

  /** Husk `id`'s plate says `text` for LINE_SHOW s (beta 15e: NPC_05's "Wood…" as the axe is swung at him). */
  speak(id: number, text: string): void {
    this.said.set(id, { id, text, slow: false, until: this.now + LINE_SHOW });
  }

  /** The Husks following you now (NightFlow.following): stage 07's lift reads them, and lets one go as it rises. */
  following(): number[] {
    return this.p.night.following();
  }

  /** Husk `id` let go (NightFlow.letGo): the lift has taken it (stage 07's rescue). */
  letGo(id: number): boolean {
    return this.p.night.letGo(id);
  }

  /**
   * Beta 15e: each dawn (after the night's own, before the dawn's save) the owners following you go on the story block,
   * with any a reload has not yet brought back, so the save keeps them.
   */
  onDawn(_cycle: number): void {
    const owners: HuskOwner[] = [];
    for (const id of this.p.night.following()) {
      const o = this.ownerOf(id);
      if (o !== null && !owners.includes(o)) owners.push(o);
    }
    for (const o of this.pending) if (!owners.includes(o)) owners.push(o);
    if (owners.length > 0) this.p.story.husks.called = owners;
    else delete this.p.story.husks.called;
  }

  /** Beta 15e: at the first night after a load, on the grid, the Husks that followed you rise beside you, following. */
  private bringBack(f: StepFrame): void {
    if (f.tp.phase !== 'night' || f.tp.t < CONFIG.NIGHTS.riseAt || worldToCell(f.player.x, f.player.z) < 0) return;
    const at = riseBehind(f.player.x, f.player.z, f.player.yaw);
    for (const id of calledBack(this.pending, this.p.people.story.flags, this.p.story.husks.extra)) this.p.night.follow(id, at.x, at.z);
    this.pending = [];
  }

  step(f: StepFrame): void {
    rollIn(this.p.story.husks, this.p.people); // anyone stage 04 cut at the night's build joins before the night rises
    if (this.pending.length > 0) this.bringBack(f);
    this.now += f.dt;
    const views = this.p.night.views(), pl = f.player;
    // The old lines: the nearest Husk in range whose cooldown is over (one not following you, nor named).
    const sp = this.speakers;
    sp.length = 0;
    for (const v of views) if (v.mode !== 'called' && !this.named.has(v.id)) sp.push(v);
    const line = lineNow(this.lines, sp, pl.x, pl.z, this.now, this.p.story.husks.extra, this.p.seed);
    if (line) this.said.set(line.id, line);
    // The ring: open on the press, picked while held, called on the release.
    const held = !this.hidden && ((f.input.callHeld ?? false) || (this.callRing?.touchHeld ?? false));
    const bed = this.bedside?.() ?? null;
    if (held && !this.wasHeld) this.open(views, pl, bed);
    else if (held && this.ringFor !== null && this.atBed) {
      if (bed?.husk !== this.ringFor) this.close(); // stood up, or stepped away from the bed
    } else if (held && this.ringFor !== null) {
      const h = views.find((v) => v.id === this.ringFor);
      if (!h || h.mode === 'called' || Math.hypot(h.x - pl.x, h.z - pl.z) > CALL_LOST) this.close();
    } else if (!held && this.ringFor !== null) this.release();
    this.wasHeld = held;
    this.nearHusk = callTarget(views, pl.x, pl.z) !== null;
    this.near = this.nearHusk || bed !== null;
  }

  private open(views: ReturnType<NightFlow['views']>, pl: PlayerState, bed: { husk: number } | null = null): void {
    const id = callTarget(views, pl.x, pl.z) ?? bed?.husk ?? null;
    if (id === null) return;
    this.atBed = bed !== null && id === bed.husk;
    const owners = this.ring();
    if (owners.length === 0) {
      this.noneUntil = this.now + NONE_SHOW;
      return;
    }
    this.ringFor = id;
    this.ringOwners = owners;
    this.pointer.x = this.pointer.y = 0;
  }

  private pick(): number | null {
    const at = this.p.touch() && this.callRing ? this.callRing.finger : this.pointer;
    return ringPick(this.ringOwners.length, at.x, at.y);
  }

  private release(): void {
    const id = this.ringFor, pick = this.pick(), name = pick === null ? null : this.ringOwners[pick], bed = this.atBed;
    this.close();
    if (id !== null && name && bed) this.callBed(id, name);
    else if (id !== null && name) {
      const did = this.callName(id, name);
      if (did) this.p.notify(did === 'right' ? CALL_RIGHT : CALL_WRONG);
    }
  }

  private close(): void {
    this.ringFor = null;
    this.ringOwners = [];
    this.atBed = false;
  }

  /**
   * Stage 07: sleeper `id` called by `name` at its bedside. Right, its plate types the name in and `_cut/`'s beat has it
   * follow you; wrong, its plate flashes and the beat makes it a catch (it wakes). Logged as the night's calls are.
   */
  private callBed(id: number, name: HuskOwner): void {
    const owner = this.ownerOf(id), right = owner === name;
    if (right) this.named.add(id);
    else this.flashUntil.set(id, this.now + FLASH_TIME);
    this.p.log.logEvent(right ? 'callright' : 'callwrong', owner ?? `husk${id}`);
    if (owner) this.onBedCall?.(id, owner, right);
  }

  // ---- the plates and the ring on screen ----

  /** Plate `id`'s text now. */
  private textOf = (id: number): PlateText => {
    const t = this.text, owner = this.ownerOf(id), said = this.said.get(id);
    t.named = this.named.has(id) && owner !== null;
    t.plate = t.named ? huskName(owner!) : plateOf(id);
    const live = said !== undefined && said.until > this.now;
    t.line = live ? said.text : null;
    t.slow = live && said.slow;
    t.flash = (this.flashUntil.get(id) ?? -Infinity) > this.now;
    return t;
  };

  /**
   * The plates over the Husks in sight and the ring, from the camera as just rendered (Game's draw, after the name tags).
   * `hidden` (a scene, a talk, a menu, the journal) puts both away, and closes the ring with no call.
   */
  drawPlates(camera: THREE.Camera, hidden: boolean): void {
    const night = this.p.night, views = night.views(), poses = this.poses;
    poses.length = views.length;
    for (let i = 0; i < views.length; i++) {
      const v = views[i], q = (poses[i] ??= { id: 0, x: 0, z: 0, size: 1, drawn: false });
      q.id = v.id;
      q.x = v.x;
      q.z = v.z;
      q.size = night.lookOf(v.id).size;
      q.drawn = night.drawnAt(i);
    }
    this.plates?.update(poses, camera, night.walls, hidden, this.textOf);
    this.hidden = hidden;
    if (hidden && this.ringFor !== null) this.close();
    const ring = this.callRing;
    if (!ring) return;
    const touch = this.p.touch();
    ring.show(hidden || this.ringFor === null ? null : {
      names: this.ringOwners.map(huskName), pick: this.pick(), plate: this.textOf(this.ringFor).plate,
    });
    const none = this.noneUntil > this.now;
    ring.hint(hidden ? null : this.ringFor !== null ? pickHint(this.pick(), touch) : none ? CALL_NONE : this.near && !(this.nearHusk && chaseAsked(this.p.dev(), this.p.timePoint())) ? callHint(this.nearHusk, touch) : null);
    ring.showMouth(!hidden && touch && (this.near || this.ringFor !== null));
  }

  dispose(): void {
    this.plates?.root.remove();
    this.callRing?.root.remove();
  }
}
