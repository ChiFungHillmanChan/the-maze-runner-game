import * as THREE from 'three';
import type { AudioEngine } from '../audio/audio';
import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { cellCenter } from '../core/grid';
import type { World } from '../core/world';
import { BASE_BREAKABLES, BREAK_RULES, clearBroken, lookOf, setBroken, type BreakKind, type Breakable, type Breaker } from '../people/breakables';
import {
  MEND_LOGS, MENDER, STRIKE_FORGET, axeFor, breakToast, chargeBreak, mendAtDawn, mendDue, mendToast, newStrikes, ramHits, strike, witnesses,
} from '../people/breakRules';
import { npcDef, type NpcId } from '../people/cast';
import { coverOf } from '../people/cover';
import { ownPace } from '../people/gait';
import { isAlive } from '../people/lives';
import type { Spot } from '../people/places';
import type { NpcPose } from '../people/routine';
import type { PeopleState } from '../people/state';
import type { StagePose } from '../story/director';
import { AXE_STRIKES, type AxeId } from '../story/lift';
import { SALVAGE_TOAST, WRECK_BURNT_TOAST, WRECK_ID, lastWreck, salvage, wreckCell, wreckLook } from '../story/wreckSite';
import { BreakablesView, type PieceShown, type WreckShown } from '../render/breakables';
import { BreakFire } from '../render/breakFire';
import { Debris } from '../render/debris';
import type { Interaction, UseAnchor } from './interact';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';

// Breaking things in the run (spec 11.1; the plan's Decisions 7-17): the player's strikes, asking Bram or Cass to swing an
// axe, setting a piece alight with the firebrand, the truck's ram (stage 9's hook) and any other fire (stage 6's), and
// Ewan at work on what is broken, mending it at dawn. The rules are pure (people/breakRules); this system carries them
// out on the run's clock, poses and sounds, and keeps the pieces' layer, the chips and the fire in the scene. Stage 6's
// root walls (host.roots) only burn, through ignite: no anchor, no part in the view, no ram, no mend and no charge.

/** Seconds a piece burns before it is burnt. */
export const BURN_SECONDS = 6;
/** Seconds an axe-holder chops at a piece before it breaks. */
export const AXE_SECONDS = 3;
/** Seconds between an axe's chop sounds. */
export const AXE_KNOCK = 0.8;
/** Seconds the axe-holder stands after the break. */
export const AFTER_AXE = 2;
/** Seconds a staged person waits to be unseen before they go back regardless. */
export const RELEASE_MAX = 20;
/** Seconds between Ewan's hammer knocks as he mends. */
export const MEND_KNOCK = 1.5;
/** Metres from the piece within which the player hears Ewan's hammer. */
export const MEND_HEAR = 30;
/** Chips a strike throws, a break, and a burn's end (charcoal). */
export const CHIPS = { strike: 2, break: 16, burnt: 10 } as const;
/** What an axe-holder says when asked. */
export const ASK_LINES: Readonly<Record<'bram' | 'cass', string>> = { bram: 'Stand back.', cass: 'Stand clear.' };

/** The wreck's use reaches this far from its cell's centre. */
const WRECK_REACH = 2.4;
/** How the prompts name the wreck. */
const WRECK_NAME = 'the wreck';
/** The heights chips fly from: a base piece's, and the low wreck's. */
const CHIP_Y = 1.0;
const WRECK_CHIP_Y = 0.5;
/** A timer at or under this has run out (steps of 0.1 s do not sum exactly). */
const EPS = 1e-6;

/** What the run system needs of a run (Game). */
export interface BreakHost {
  readonly seed: number;
  readonly world: World;
  readonly scene: THREE.Object3D;
  readonly people: PeopleState;
  readonly player: Pick<PlayerState, 'x' | 'z' | 'crouched'>;
  /** The people system: the routine's poses (sim), everyone as shown, who is in view, and the work layer. */
  readonly crowd: {
    readonly sim: { readonly poses: readonly NpcPose[] };
    readonly poses: readonly NpcPose[];
    inView(id: NpcId): boolean;
    stage(layer: 'work', poses: readonly StagePose[] | null): void;
  };
  timePoint(): TimePoint;
  /** The firebrand's swings (story.items.swings). */
  readonly brand: { count(): number; spend(): void };
  /** Whether an axe-holder remembers their axe (stage 5's remembers; Task 7 passes it). */
  remembers(id: NpcId): boolean;
  readonly audio: Pick<AudioEngine, 'tool' | 'story'>;
  notify(text: string): void;
  journalOpen(): boolean;
  /** Stage 6's root walls by the sealed zone (story/rootWalls' rootBreakables): set alight only by ignite. */
  readonly roots?: readonly Breakable[];
  /**
   * A house's door shows broken (or burnt) or whole (base detail part 6.3): the house's hinged leaves are hidden while
   * its door is broken, so the breakables' look shows alone. Told for every house's door each time the view is applied.
   */
  doorShown?(prop: string, broken: boolean): void;
  /** Whether a house's door stands open: standing, you walk through it; only crouched is it broken. None: every door is shut. */
  doorOpen?(prop: string): boolean;
  /** A base piece broke, by `by` (the dev log's P10: a house door). */
  onBroken?(piece: Breakable, by: Breaker): void;
  /** Beta 15a: whether `id` is in the base today (the roster's presence): Ewan mends only then. None: everyone is. */
  inBase?(id: NpcId): boolean;
  /**
   * Beta stage 07: the axe in the player's hand (story/lift heldAxe), or null. Its strikes (AXE_STRIKES) break a fence, a
   * gate or a wreck sooner, and people cannot see it (§8.2): no witnesses and no trust charged for what it breaks.
   */
  axe?(): AxeId | null;
  /** One accepted tool interaction, after the strike debounce. */
  toolStroke?(): void;
  /** Beta 15d, P10's patch ("Doors too weak"): how many times as many strikes a piece of `kind` takes now. None: 1. */
  strikesScale?(kind: BreakKind): number;
  /** Whether a build of day `day`'s night fixed the doors (P10): the ones broken are whole at its dawn. None: never. */
  doorsFixed?(day: number): boolean;
}

type Pt = { x: number; z: number };

/** Something that can be broken here: a base piece (with its Breakable), or the maze's current wreck. */
interface Target {
  id: string;
  kind: BreakKind;
  name: string;
  at: Pt;
  spot: Spot;
  piece: Breakable | null;
}

/** A piece burning: its target and the seconds left. */
interface Burn {
  target: Target;
  left: number;
}

/** An axe-holder's job: where they set out from, how long the walk takes, their time on it, and the next chop sound. */
interface AxeJob {
  holder: NpcId;
  target: Target;
  from: Pt;
  walk: number;
  t: number;
  knock: number;
  /** The piece broke (by the axe or otherwise): from `free` s they go once unseen. */
  done: boolean;
  free: number;
  pose: StagePose;
}

/** Ewan at a piece: its id, the pose, seconds to his next knock, and how long he has waited to step off unseen. */
interface Mending {
  target: Target;
  pose: StagePose;
  knock: number;
  waiting: number;
}

const yawToward = (from: Pt, to: Pt): number => Math.atan2(to.x - from.x, -(to.z - from.z)) + 0;
const nameOf = (id: NpcId): string => npcDef(id).name;
const baseTarget = (b: Breakable): Target => ({ id: b.id, kind: b.kind, name: b.name, at: b.at, spot: b.spot, piece: b });
const BASE_TARGETS: ReadonlyMap<string, Target> = new Map(BASE_BREAKABLES.map((b) => [b.id, baseTarget(b)]));
/** The base's pieces as a list, for the every-step walk over them (no iterator made). */
const BASE_LIST: readonly Target[] = [...BASE_TARGETS.values()];
/** What anchors() hands back with nothing in reach: the one empty list, never a new one. */
const NO_ANCHORS: readonly UseAnchor[] = Object.freeze([]);
const isAxeHolder = (id: NpcId): id is 'bram' | 'cass' => id === 'bram' || id === 'cass';

export class BreakSystem implements RunSystem {
  /** 'breakables': the pieces' layer, the chips and the fire, in host.scene from construction. */
  readonly root = new THREE.Group();
  readonly view: BreakablesView;
  readonly debris: Debris;
  readonly fire: BreakFire;
  /** Real seconds of play: the strikes' clock. */
  private now = 0;
  private readonly strikes = newStrikes();
  private readonly burns = new Map<string, Burn>();
  private readonly jobs: AxeJob[] = [];
  private mending: Mending | null = null;
  /** The latest wreck day the wreck was found for (undefined before the first), and its target there. */
  private wreckDay: number | null | undefined = undefined;
  private wreck: Target | null = null;
  private wreckCell: number | null = null;
  /** Moves on whatever changes what the view shows; the view is reapplied when it differs from `applied`. */
  private changed = 1;
  private applied = 0;
  /** The root walls as targets, by id: made once, at construction. */
  private readonly roots: ReadonlyMap<string, Target>;
  /** The people staged at work, handed to the crowd while there are any: one list, refilled each step. */
  private readonly staged: StagePose[] = [];

  constructor(readonly host: BreakHost) {
    this.roots = new Map((host.roots ?? []).map((b) => [b.id, baseTarget(b)]));
    this.root.name = 'breakables';
    this.view = new BreakablesView();
    this.debris = new Debris();
    this.fire = new BreakFire();
    this.root.add(this.view, this.debris.mesh, this.fire.root);
    host.scene.add(this.root);
    // Shown now, not at the first step: a run that starts paused, or under a fade, steps nothing while its first frames
    // draw, and the base no longer draws the pen's gate and front fences itself.
    const { day } = host.timePoint();
    this.wreckOn(day);
    this.show(day);
  }

  /**
   * A break use at each piece in the player's reach that is shown and can be used (open); none while the journal is
   * open. Called every step, so a piece out of reach is passed over before anything is built for it (its anchor, its
   * prompt, the search for an axe-holder): findInteraction would drop it by the same test. Out of reach of them all,
   * which is nearly always, it hands back the one empty list.
   */
  anchors(tp: TimePoint): readonly UseAnchor[] {
    if (this.host.journalOpen()) return NO_ANCHORS;
    let out: UseAnchor[] | null = null;
    for (let i = 0; i < BASE_LIST.length; i++) {
      const t = BASE_LIST[i], reach = t.piece!.reach;
      if (this.inReach(t, reach) && this.open(t)) (out ??= []).push(this.anchor(t, reach, tp.day));
    }
    const w = this.wreckOn(tp.day);
    if (w && this.inReach(w, WRECK_REACH) && this.open(w)) (out ??= []).push(this.anchor(w, WRECK_REACH, tp.day));
    return out ?? NO_ANCHORS;
  }

  /** E or Use at a piece: strike it, ask an axe-holder, or set it alight. A root wall is never used here. */
  use(t: Interaction, f: StepFrame): boolean {
    if (t.kind !== 'break') return false;
    const target = this.targetOf(t.id, f.tp.day, false);
    if (!target || !this.open(target)) return true;
    const day = f.tp.day;
    if (t.act === 'burn') {
      if (this.host.brand.count() > 0 && BREAK_RULES[target.kind].fire) {
        this.host.brand.spend();
        this.light(target, day, f.player, true);
      }
    } else if (t.act === 'ask') {
      const holder = target.piece ? axeFor(this.host.crowd.poses, this.host.people, target.piece, day, this.knows) : null;
      if (holder) this.ask(holder, target);
    } else {
      this.strike(target, day, f.player);
    }
    return true;
  }

  step(f: StepFrame): void {
    const dt = Number.isFinite(f.dt) && f.dt > 0 ? f.dt : 0;
    this.now += dt;
    const day = f.tp.day;
    this.wreckOn(day);
    for (const [id, b] of [...this.burns]) {
      b.left -= dt;
      if (b.left <= EPS) this.burnOut(id, day);
    }
    this.axes(dt, day, f.player);
    this.ewan(dt, f.tp, f.player);
    const staged = this.staged;
    staged.length = 0;
    if (this.mending) staged.push(this.mending.pose);
    for (let i = 0; i < this.jobs.length; i++) staged.push(this.jobs[i].pose);
    this.host.crowd.stage('work', staged.length > 0 ? staged : null);
    this.show(day);
  }

  /**
   * Every burn still going ends now, as fire; then the house doors are whole again if the night's build fixed them
   * ("FIXED Doors" over a door still in pieces read as a bug: blind round 6), and Ewan mends one piece, if he can (and is
   * in the base: a Husk mends nothing).
   */
  onDawn(cycle: number): void {
    for (const id of [...this.burns.keys()]) this.burnOut(id, cycle);
    if (this.host.doorsFixed?.(cycle)) for (const b of BASE_BREAKABLES) if (b.kind === 'house') clearBroken(this.host.people, b.id);
    const mended = this.host.inBase?.(MENDER) === false ? null : mendAtDawn(this.host.people, cycle);
    if (mended) this.host.notify(mendToast(mended));
    this.changed++;
  }

  draw(dt: number): void {
    this.debris.update(dt);
  }

  /**
   * Stage 6's root walls, and any other fire: sets piece `id` (a base piece, the wreck, or a root wall) alight, costing
   * as the player's act when `blame` (a root wall has no owners, so it costs nobody). False when it is broken, burning or
   * unburnable.
   */
  ignite(id: string, blame = false): boolean {
    const day = this.host.timePoint().day;
    const t = this.targetOf(id, day, true);
    if (!t || !BREAK_RULES[t.kind].fire || !this.whole(t) || this.burns.has(t.id)) return false;
    this.light(t, day, this.host.player, blame);
    return true;
  }

  /**
   * Stage 9's truck: breaks every ramHits piece at once, each costing as a strike does (witnesses from where the player
   * is). Returns their ids.
   */
  ram(x: number, z: number, radius: number): string[] {
    const day = this.host.timePoint().day;
    const hit = ramHits(x, z, radius, this.host.people.story.flags).filter((b) => !this.burns.has(b.id));
    for (const b of hit) this.breakIt(BASE_TARGETS.get(b.id)!, 'truck', day, this.host.player);
    return hit.map((b) => b.id);
  }

  /**
   * Beta stage 06's raid (story/raid): a Husk smashes base piece `id`, a fence or the gate. Broken as a strike breaks it,
   * but nobody is charged and nothing is said: no one saw who, and the dev's log has no break of yours. False when it is
   * not whole (or burning).
   */
  smash(id: string): boolean {
    const t = BASE_TARGETS.get(id);
    if (!t?.piece || !this.whole(t) || this.burns.has(t.id)) return false;
    setBroken(this.host.people, t.id, this.host.timePoint().day, 'broken');
    this.host.audio.story('timber', t.at);
    this.debris.burst(t.at.x, CHIP_Y, t.at.z, CHIPS.break, false);
    this.changed++;
    return true;
  }

  dispose(): void {
    this.host.crowd.stage('work', null);
    this.root.removeFromParent();
    this.view.dispose();
    this.debris.dispose();
    this.fire.dispose();
  }

  // ---- what is here ----

  /** stage 5's remembers, held to the axe-holders not already at a job. */
  private readonly knows = (id: NpcId): boolean => this.host.remembers(id) && !this.jobs.some((j) => j.holder === id);

  /** The current wreck on `day` (lastWreck, wreckCell), found once a wreck day; a new wreck day moves the view's counter. */
  private wreckOn(day: number): Target | null {
    const w = lastWreck(day);
    if (w !== this.wreckDay) {
      this.wreckDay = w;
      const cell = w === null ? null : wreckCell(this.host.world, this.host.seed, w);
      this.wreckCell = cell;
      if (cell === null) this.wreck = null;
      else {
        const at = cellCenter(cell);
        this.wreck = { id: WRECK_ID, kind: 'wreck', name: WRECK_NAME, at, spot: { x: at.x, z: at.z, yaw: 0 }, piece: null };
      }
      this.changed++;
    }
    return this.wreck;
  }

  /** The target `id`: the wreck, a base piece, or with `roots` a root wall too. */
  private targetOf(id: string, day: number, roots: boolean): Target | null {
    if (id === WRECK_ID) return this.wreckOn(day);
    return BASE_TARGETS.get(id) ?? (roots ? this.roots.get(id) ?? null : null);
  }

  /** Whether `t` stands whole: intact by the flags (the wreck's for its wreck day). */
  private whole(t: Target): boolean {
    const flags = this.host.people.story.flags;
    return t.piece ? lookOf(flags, t.id) === 'intact' : this.wreckDay != null && wreckLook(flags, this.wreckDay) === 'intact';
  }

  /** Whether the player stands within `reach` of `t`: findInteraction's own test of an anchor's reach. */
  private inReach(t: Target, reach: number): boolean {
    const p = this.host.player;
    return !(Math.hypot(t.at.x - p.x, t.at.z - p.z) > reach);
  }

  /**
   * Whether `t` can be used: whole, not burning, not under an axe, and no open door unless the player crouches. The doors
   * open by themselves as you near them, so a break is meant, never the E of someone walking in.
   */
  private open(t: Target): boolean {
    return this.whole(t) && !this.burns.has(t.id) && !this.jobs.some((j) => j.target.id === t.id && !j.done)
      && !(t.kind === 'house' && !this.host.player.crouched && this.host.doorOpen?.(t.piece!.prop));
  }

  /** `t`'s use, with the act Use does there now: burn, then ask, then strike. */
  private anchor(t: Target, reach: number, day: number): UseAnchor {
    const fire = BREAK_RULES[t.kind].fire, brand = this.host.brand.count() > 0;
    const base = { x: t.at.x, z: t.at.z, reach, priority: -1 };
    if (this.host.player.crouched && brand && fire) {
      return { ...base, target: { kind: 'break', id: t.id, act: 'burn', prompt: `Set ${t.name} alight`, verb: 'Burn' } };
    }
    const holder = t.piece ? axeFor(this.host.crowd.poses, this.host.people, t.piece, day, this.knows) : null;
    if (holder) {
      return { ...base, target: { kind: 'break', id: t.id, act: 'ask', prompt: `Ask ${nameOf(holder)} to break ${t.name}`, verb: 'Ask' } };
    }
    const s = this.strikes;
    const counting = s.id === t.id && s.hits > 0 && this.now - s.at <= STRIKE_FORGET;
    const prompt = counting
      ? `Break ${t.name} (${s.hits}/${this.strikesFor(t.kind)})`
      : brand && fire ? `Break ${t.name} (crouch to set it alight)` : `Break ${t.name}`;
    return { ...base, target: { kind: 'break', id: t.id, act: 'strike', prompt, verb: 'Break' } };
  }

  // ---- the acts ----

  /** A strike: counted ones sound a chop and throw chips; the last breaks the piece. */
  private strike(t: Target, day: number, player: BreakHost['player']): void {
    const s = this.strikes, before = { id: s.id, hits: s.hits, at: s.at };
    const done = strike(s, t.id, this.now, this.strikesFor(t.kind));
    const counted = done || s.id !== before.id || s.hits !== before.hits || s.at !== before.at;
    if (!counted) return;
    if (this.axeOn(t.kind)) this.host.toolStroke?.();
    this.host.audio.tool('chop', t.at);
    this.debris.burst(t.at.x, CHIP_Y, t.at.z, CHIPS.strike);
    if (done) this.breakIt(t, 'you', day, player, null, this.axeOn(t.kind));
  }

  /** Beta stage 07: whether the player's own axe swings at a piece of `kind` (one it breaks sooner, and unseen). */
  private axeOn(kind: BreakKind): boolean {
    return (this.host.axe?.() ?? null) !== null && AXE_STRIKES[kind] !== undefined;
  }

  /** Strikes to break a piece of `kind`: by hand, or fewer with the player's axe (AXE_STRIKES). */
  private strikesFor(kind: BreakKind): number {
    const base = this.axeOn(kind) ? AXE_STRIKES[kind]! : BREAK_RULES[kind].strikes;
    return Math.round(base * (this.host.strikesScale?.(kind) ?? 1));
  }

  /** Sets `t` alight for BURN_SECONDS; the cost lands now, when `blame`. */
  private light(t: Target, day: number, player: BreakHost['player'], blame: boolean): void {
    this.burns.set(t.id, { target: t, left: BURN_SECONDS });
    this.host.audio.story('fire', t.at);
    this.fire.show((t.at.x + t.spot.x) / 2, (t.at.z + t.spot.z) / 2);
    if (blame && t.piece && t.kind !== 'root') {
      const news = chargeBreak(this.host.people, t.piece, day, this.seen(player), null);
      this.host.notify(breakToast(t.piece, 'fire', news));
    }
    this.changed++;
  }

  /** A burn ends: the piece is burnt, and the fire moves to another still burning, or goes out. */
  private burnOut(id: string, day: number): void {
    const b = this.burns.get(id);
    if (!b) return;
    this.burns.delete(id);
    this.breakIt(b.target, 'fire', day, this.host.player);
    let last: Target | null = null;
    for (const o of this.burns.values()) last = o.target;
    if (last) this.fire.show((last.at.x + last.spot.x) / 2, (last.at.z + last.spot.z) / 2);
    else this.fire.hide();
  }

  /**
   * `t` breaks by `by`: its flag, the sound and the chips. A base piece costs its trust now unless fire broke it (the
   * cost came at the lighting); the wreck costs nobody and gives its salvage, or nothing burnt.
   */
  private breakIt(t: Target, by: Breaker, day: number, player: BreakHost['player'], exempt: NpcId | null = null, unseen = false): void {
    const burnt = by === 'fire';
    setBroken(this.host.people, t.id, day, burnt ? 'burnt' : 'broken');
    this.host.audio.story('timber', t.at);
    this.debris.burst(t.at.x, t.piece ? CHIP_Y : WRECK_CHIP_Y, t.at.z, burnt ? CHIPS.burnt : CHIPS.break, burnt);
    if (t.piece) this.host.onBroken?.(t.piece, by);
    if (t.piece) {
      if (!burnt) {
        // Beta stage 07: the player's axe is invisible to people, so what it breaks costs nobody's trust (§8.2).
        const news = unseen ? { owners: [], seen: [] } : chargeBreak(this.host.people, t.piece, day, this.seen(player), exempt);
        this.host.notify(breakToast(t.piece, by, news, exempt ?? undefined));
      }
    } else if (burnt) {
      this.host.notify(WRECK_BURNT_TOAST);
    } else {
      salvage(this.host.people);
      this.host.notify(SALVAGE_TOAST);
    }
    this.changed++;
  }

  /** Who sees the player now. */
  private seen(player: BreakHost['player']): NpcId[] {
    return witnesses(this.host.crowd.poses, player, coverOf(this.host.people.beds));
  }

  // ---- the axes ----

  /** `holder` is asked: they say their line and set out from where the routine has them. */
  private ask(holder: NpcId, t: Target): void {
    const sim = this.host.crowd.sim.poses.find((p) => p.id === holder) ?? this.host.crowd.poses.find((p) => p.id === holder);
    const from = sim ? { x: sim.x, z: sim.z } : { x: t.spot.x, z: t.spot.z };
    const walk = Math.hypot(t.spot.x - from.x, t.spot.z - from.z) / ownPace(npcDef(holder)); // at their own pace (people/gait)
    const pose: StagePose = { id: holder, x: from.x, z: from.z, yaw: sim?.yaw ?? t.spot.yaw, motion: 'walk' };
    this.jobs.push({ holder, target: t, from, walk, t: 0, knock: walk, done: false, free: Infinity, pose });
    if (isAxeHolder(holder)) this.host.notify(`${nameOf(holder)}: ${ASK_LINES[holder]}`);
  }

  /** Each job on: the walk, the chopping and the break, the stand after, and the going once unseen. */
  private axes(dt: number, day: number, player: BreakHost['player']): void {
    for (let i = 0; i < this.jobs.length; ) {
      const j = this.jobs[i];
      j.t += dt;
      const { spot } = j.target, chopEnd = j.walk + AXE_SECONDS;
      if (!j.done) {
        if (!this.whole(j.target) || this.burns.has(j.target.id)) {
          // Broken some other way meanwhile: the job ends with no break, and they stand where they are.
          j.done = true;
          j.free = j.t;
          j.pose = { ...j.pose, motion: 'idle' };
        } else if (j.t < j.walk) {
          const k = j.t / j.walk;
          const x = j.from.x + (spot.x - j.from.x) * k, z = j.from.z + (spot.z - j.from.z) * k;
          j.pose = { id: j.holder, x, z, yaw: yawToward(j.from, spot), motion: 'walk' };
        } else if (j.t < chopEnd - EPS) {
          j.pose = { id: j.holder, x: spot.x, z: spot.z, yaw: spot.yaw, motion: 'chop' };
          if (j.t >= j.knock - EPS) {
            this.host.audio.tool('chop', j.target.at);
            j.knock += AXE_KNOCK;
          }
        } else {
          j.done = true;
          j.free = chopEnd + AFTER_AXE;
          j.pose = { id: j.holder, x: spot.x, z: spot.z, yaw: spot.yaw, motion: 'idle' };
          this.breakIt(j.target, 'axe', day, player, j.holder);
        }
      }
      if (j.done && j.t >= j.free - EPS && (!this.host.crowd.inView(j.holder) || j.t >= j.free + RELEASE_MAX)) {
        this.jobs.splice(i, 1);
        continue;
      }
      i++;
    }
  }

  // ---- Ewan at work ----

  /** The piece Ewan works at now: by day, at his work, with a log to spare and something due; else null. */
  private ewanDue(tp: TimePoint): Target | null {
    const st = this.host.people;
    if (tp.phase !== 'day' || st.stores.logs < MEND_LOGS || !isAlive(st, 'ewan')) return null;
    const sim = this.host.crowd.sim.poses.find((p) => p.id === 'ewan');
    if (!sim || sim.activity !== 'work') return null;
    const due = mendDue(st, tp.day);
    return due ? BASE_TARGETS.get(due.id)! : null;
  }

  /** Ewan steps onto the due piece's spot (and off it) only while unseen; on it he knocks every MEND_KNOCK s within earshot. */
  private ewan(dt: number, tp: TimePoint, player: Pt): void {
    const due = this.ewanDue(tp), unseen = !this.host.crowd.inView('ewan');
    const m = this.mending;
    if (m && m.target.id !== due?.id) {
      m.waiting += dt;
      if (unseen || m.waiting >= RELEASE_MAX) this.mending = null;
    }
    if (!this.mending && due && unseen) {
      const { spot } = due;
      this.mending = { target: due, pose: { id: 'ewan', x: spot.x, z: spot.z, yaw: spot.yaw, motion: 'chop' }, knock: MEND_KNOCK, waiting: 0 };
      return;
    }
    const w = this.mending;
    if (!w || w.target.id !== due?.id) return;
    w.waiting = 0;
    w.knock -= dt;
    if (w.knock > EPS) return;
    w.knock += MEND_KNOCK;
    if (Math.hypot(player.x - w.target.at.x, player.z - w.target.at.z) <= MEND_HEAR) this.host.audio.tool('hammer', w.target.at);
  }

  // ---- the view ----

  /** Reapplies the view when the counter has moved. */
  private show(day: number): void {
    if (this.changed === this.applied) return;
    this.applied = this.changed;
    const flags = this.host.people.story.flags;
    const pieces: PieceShown[] = BASE_BREAKABLES.map((b) => ({ id: b.id, look: lookOf(flags, b.id) }));
    const w = this.wreckOn(day);
    const wreck: WreckShown | null =
      w && this.wreckDay != null && this.wreckCell !== null ? { cell: this.wreckCell, look: wreckLook(flags, this.wreckDay) } : null;
    this.view.apply(pieces, wreck);
    const door = this.host.doorShown;
    if (door) for (const b of BASE_BREAKABLES) if (b.kind === 'house') door(b.prop, lookOf(flags, b.id) !== 'intact');
  }
}

