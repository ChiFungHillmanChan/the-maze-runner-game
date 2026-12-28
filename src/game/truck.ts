import type * as THREE from 'three';
import type { AudioEngine } from '../audio/audio';
import { CONFIG } from '../config';
import { listOf } from '../core/i18n';
import type { TimePoint } from '../core/clock';
import { DIRS, type Dir } from '../core/grid';
import {
  BAY_REACH, BAY_STOP, GATE_MOUTHS, HALF_L, LESSON_POSTS, POST_REACH, SEAT_ALONG, SEAT_SIDE, TRUCK_HOME, TRUCK_JOIN, TRUCK_REACH,
  TRUCK_RULES, doorSpot, gateOuter, jamPose, nearestGate, outOfYard, seatOf, shutOutSpot, truckPoint, wrapAngle,
  type Seat, type TruckAct,
} from '../core/truck';
import type { World } from '../core/world';
import { npcDef, type NpcId } from '../people/cast';
import { isAlive } from '../people/lives';
import { mission } from '../story/ids';
import type { NpcPose } from '../people/routine';
import { applyTrust, setFlag, type PeopleState } from '../people/state';
import type { StagePose } from '../story/director';
import { completeMission, missionStatus } from '../story/missions';
import { GATE_NAMES } from '../story/targets';
import { HAUL_NEAR, HAUL_REACH, HAUL_THANKS, RODE, canDrive, haul, haulPlace, haulUse, truckFixed } from '../story/truck';
import { baseMaterials, type BaseMaterials } from '../render/base/materials';
import type { StoryCam } from '../render/scene';
import { TruckView } from '../render/truck';
import { overlapsAny, resolveCircle, type BoxSource } from './collision';
import type { Interaction, UseAnchor } from './interact';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';
import { DRIVE, chaseCam, inTruck, pushOutOfTruck, stepTruck, type DriveInput, type TruckState } from './truckDrive';

// The old truck in the run (stage 9, spec 11.2 and 6.5): the truck's use, your own driving, Lio's rides and his
// lesson, the gate trap, the night lure, the ram, and the chase camera. The shape and the rules are pure (core/truck),
// the maths is game/truckDrive, the fix mission is the story's (beats/truck); this system carries them out on the
// run's clock, poses and walls. Where she stands, the jam and the bar are runtime only: a load, a death or a dawn puts
// her back in her bay with every gate open to you.

// ---- the words ----

export const LIO_RIDE = "Hold on. Look where you want to go and I'll take her there.";
export const LIO_GATE = "Not through there. She won't fit.";
export const LIO_DUSK = "Light's going. That's enough for today.";
export const LIO_LESSON = 'Round the three posts, then back to her place. Take it slow.';
export const LIO_PASS = "You'll do. She's yours when you need her.";
export const LIO_AGAIN = "We'll go again when you're ready.";

export const YOU_DRIVE = 'You can drive the truck now.';
export const POST_DONE = (n: number): string =>
  n >= LESSON_POSTS.length ? `Post ${n} of 3. Now bring her back to her place by the workshop.` : `Post ${n} of 3.`;
export const JAMMED = (g: Dir): string =>
  `The truck's wedged in the ${GATE_NAMES[g]}, with you on the maze side. With a gate held ajar, the base bars every gate against the Husks, and nobody will open one for you before dawn.`;
export const BARRED = 'The gates are barred against the Husks. Nobody will open one for you before dawn.';
export const CLOSING = 'Ewan and Lio roll the truck back to the workshop so the gate can shut.';
export const CLOSING_OUT = "Ewan and Lio drag the truck back in from inside and shut the gate. You're still out here.";
export const NO_ROOM = 'No room to get out here.';
export const STOP_SHORT = (name: string): string => `You stop short of ${name}.`;
export const LIO_BRAKES = (name: string): string => `Lio brakes for ${name}.`;
export const LOOK_NIGHT = "Lio won't drive at night.";
export const LOOK_DAY = 'Only Lio drives the truck. Find him by day and ask.';
/** A look at her before the parts are in: she had nothing to press, and looked like a bug (blind play, round 7). */
export const LOOK_BROKEN = "It won't start. It needs a wheel and a battery.";
export const HAUL_LOADED_TOAST = "The wreck's crates are on the truck. Take them to the store by the cookhouse.";
/** What setting the crates down says; `glad` names whoever of the two it pleased is alive to be. */
export const HAUL_DONE_TOAST = (glad: readonly string[]): string => {
  const names = listOf(glad);
  const thanks = glad.length === 0 ? '' : glad.length > 1 ? ` ${names} are glad of it.` : ` ${names} is glad of it.`;
  return `The crates are in the store, with one more of each thing than hands could carry.${thanks}`;
};

// ---- the numbers this system adds to TRUCK_RULES ----

/** The seat's use: reach and priority (above every other use). */
const SEAT_REACH = 1.0;
const SEAT_PRIORITY = 10;
/** The cab's use, when parked. */
const CAB_PRIORITY = 1;
/** Under anything else to use there: the workshop's work, the parts brought to her. */
const BROKEN_PRIORITY = -0.5;
/** The haul's use from a seat: as far as her centre may stand from the crates or the store, and the seat from her centre. */
const HAUL_SEAT_REACH = HAUL_NEAR + Math.hypot(SEAT_ALONG, SEAT_SIDE);
/** Lio steers by the view's heading off hers over this many radians, held to ±1. */
const LIO_STEER = 0.6;
/** The stick's dead band for Lio: forward above it goes, below its negative reverses. */
const LIO_STICK = 0.2;
/** Lio says LIO_GATE when the nose is within this many metres of a mouth. */
const LIO_GATE_NEAR = 14;
/** A bump faster than this (m/s) sounds, at most once in BUMP_EVERY s. */
const BUMP_SOUND = 1.5;
const BUMP_EVERY = 1;
/** The bar's toast, at most once in this many seconds. */
const BARRED_EVERY = 10;
/** A person's stop toast, at most once in this many seconds each. */
const STOP_EVERY = 5;
/** Where you are set down behind her: this far past her tail. */
const TAIL_OUT = 0.6;
/** The gates start closing this far into dusk (CONFIG.DUSK - CONFIG.GATE_CLOSE). */
const GATES_CLOSE = CONFIG.DUSK - CONFIG.GATE_CLOSE;
const LIO: NpcId = 'lio';

type Pt = { x: number; z: number };

export interface TruckHost {
  readonly world: World;
  readonly scene: THREE.Object3D;
  readonly people: PeopleState;
  readonly player: PlayerState;
  /** The people system: everyone as shown, who is in view, and the drive layer. */
  readonly crowd: {
    readonly poses: readonly NpcPose[];
    inView(id: NpcId): boolean;
    stage(layer: 'drive', poses: readonly StagePose[] | null): void;
  };
  timePoint(): TimePoint;
  /** The live wall boxes at this step's time (Game: liveBoxSource with the core door and the held gates). */
  boxes(): BoxSource;
  /** Stage 8's BreakSystem.ram. */
  ram(x: number, z: number, radius: number): readonly string[];
  /** NightFlow.lure, nearest false. */
  lure(x: number, z: number, radius: number): void;
  /** Barred out at night: a catch (ending 10). */
  die(): void;
  say(who: NpcId, text: string): void;
  notify(text: string): void;
  readonly touch: { setDriving(on: boolean): void };
  readonly audio: Pick<AudioEngine, 'story'>;
  journalOpen(): boolean;
  /** She hit a wall at speed (the bump's sound): the dev log's P11. */
  onBump?(): void;
  /** Beta 15d, P11's patch ("Truck top speed −20%"): the share of her top speed left. None: all of it. */
  topSpeed?(): number;
}

export type TruckMode = 'parked' | 'driving' | 'riding' | 'lesson';

/** Whether she runs: fixed from the morning after the fix, or the lesson passed (which needs her fixed). */
const runs = (flags: Readonly<Record<string, number>>, day: number): boolean => truckFixed(flags, day) || canDrive(flags);

/** The view's materials: the base's set, its own instances, with glass that never glows (no lit-window glow on her windscreen). */
function truckMaterials(): BaseMaterials {
  const m = baseMaterials();
  m.glass.emissive.setHex(0x000000);
  return m;
}

export class TruckSystem implements RunSystem {
  readonly host: TruckHost;
  readonly view: TruckView;
  /** Starts at TRUCK_HOME, speed 0. */
  readonly pose: TruckState = { ...TRUCK_HOME, speed: 0 };
  mode: TruckMode = 'parked';
  jammed: Dir | null = null;
  /** Set at the jam, cleared only at dawn, never saved: no walk takes you into the base while it is set. */
  barred = false;
  /** 0..3: the next post; 3 is back to the bay. */
  lessonNext = 0;

  private readonly materials: BaseMaterials;
  /** Seconds of steps since the run began: the toasts' and the bump's clocks. */
  private now = 0;
  private bumpAt = -Infinity;
  private barredAt = -Infinity;
  private readonly stopAt = new Map<NpcId, number>();
  /** Seconds to the next lure; 0 lures on the next step at night. */
  private lureIn = 0;
  /** Lio has said LIO_GATE, until his look point is back inside the base. */
  private gateSaid = false;
  /** Where Lio is in the drive's stage: aboard (hidden in `lioSeat`), idle by his door, or not staged. */
  private lio: 'aboard' | 'idle' | null = null;
  private lioSeat: Seat = 'driver';
  /** Lio was put idle since the last step's end: his inView is still the last frame's, when he was hidden. */
  private lioFresh = false;
  /** The player's place at the end of the last step, or null before the first. */
  private last: Pt | null = null;

  constructor(host: TruckHost) {
    this.host = host;
    this.materials = truckMaterials();
    this.view = new TruckView(this.materials);
    this.view.place(this.pose.x, this.pose.z, this.pose.yaw);
    host.scene.add(this.view);
  }

  get seated(): boolean {
    return this.mode !== 'parked';
  }

  /** The seat you sit in: the driver's, except beside Lio. */
  private get seat(): Seat {
    return this.mode === 'riding' ? 'passenger' : 'driver';
  }

  // ---- uses ----

  /** Decision 9: Lio on stage, not asleep, away or hurt, alive, and within lioReach of her centre. */
  private lioReady(): boolean {
    if (!isAlive(this.host.people, LIO)) return false;
    const p = this.host.crowd.poses.find((q) => q.id === LIO);
    if (!p || !p.onStage || p.activity === 'sleep' || p.activity === 'away' || p.activity === 'hurt') return false;
    return Math.hypot(p.x - this.pose.x, p.z - this.pose.z) <= TRUCK_RULES.lioReach;
  }

  /** The act the parked truck's use offers now (Review Focus 2's order), or null for no use at all. */
  private offer(tp: TimePoint): Exclude<TruckAct, 'out'> | null {
    const flags = this.host.people.story.flags;
    if (this.jammed !== null) return null;
    if (!runs(flags, tp.day)) return Object.hasOwn(flags, mission('truck')) ? null : 'broken'; // the parts in, she runs in the morning
    if (canDrive(flags)) return 'drive';
    const day = tp.phase === 'day';
    if (day && missionStatus('drivelesson', flags, tp.day) === 'open' && this.lioReady()) return 'lesson';
    if (day && this.lioReady()) return 'ride';
    return 'look';
  }

  anchors(tp: TimePoint): readonly UseAnchor[] {
    if (this.host.journalOpen()) return [];
    const flags = this.host.people.story.flags;
    if (this.jammed !== null) return [];
    const job = runs(flags, tp.day) ? this.haulAnchor(tp) : [];
    if (this.seated) {
      const s = seatOf(this.pose, this.seat);
      return [{ x: s.x, z: s.z, reach: SEAT_REACH, priority: SEAT_PRIORITY, target: { kind: 'truck', act: 'out', prompt: 'Get out', verb: 'Get out' } }, ...job];
    }
    const act = this.offer(tp);
    if (act === null) return job;
    const at = truckPoint(this.pose, SEAT_ALONG);
    return [{ x: at.x, z: at.z, reach: TRUCK_REACH, priority: act === 'broken' ? BROKEN_PRIORITY : CAB_PRIORITY, target: { kind: 'truck', act, ...ACT_TEXT[act] } }, ...job];
  }

  /**
   * Her job on a wreck day (SP-7; the rules are story/truck's): with her standing at the crates, or loaded and at the
   * store, the Use that loads or unloads them, at the crates or the store. From the seat it reaches as far as she may
   * stand from them and comes ahead of Get out, so looking at them offers it and nobody has to climb down (which would
   * end Lio's drive); looking away, the seat still offers the way out. On foot it reaches a step or two, ahead of her cab.
   */
  private haulAnchor(tp: TimePoint): UseAnchor[] {
    const step = haulUse(this.host.people, tp, this.pose);
    if (step === null) return [];
    const at = haulPlace(step), seated = this.seated;
    return [{
      x: at.x, z: at.z, reach: seated ? HAUL_SEAT_REACH : HAUL_REACH, priority: (seated ? SEAT_PRIORITY : CAB_PRIORITY) + 1,
      target: { kind: 'truck', act: step, ...ACT_TEXT[step] },
    }];
  }

  use(t: Interaction, f: StepFrame): boolean {
    if (t.kind !== 'truck') return false;
    if (t.act === 'load' || t.act === 'unload') {
      const h = this.host, done = haul(h.people, f.tp, this.pose);
      if (done === 'load') h.notify(HAUL_LOADED_TOAST);
      else if (done === 'unload') h.notify(HAUL_DONE_TOAST(HAUL_THANKS.filter((id) => isAlive(h.people, id)).map((id) => npcDef(id).name)));
      return true;
    }
    if (this.seated) {
      if (t.act === 'out') this.getOut(false);
      return true;
    }
    const act = this.offer(f.tp);
    if (act === null || act !== t.act) return true;
    const h = this.host;
    if (act === 'broken') {
      h.notify(LOOK_BROKEN);
      return true;
    }
    if (act === 'look') {
      h.notify(f.tp.phase === 'day' ? LOOK_DAY : LOOK_NIGHT);
      return true;
    }
    if (act === 'ride') {
      this.sitIn('riding');
      this.lioAboard('driver');
      setFlag(h.people, RODE, f.tp.day);
      h.say(LIO, LIO_RIDE);
      return true;
    }
    this.sitIn(act === 'lesson' ? 'lesson' : 'driving');
    if (act === 'lesson') {
      this.lessonNext = 0;
      this.view.showPosts(true);
      h.say(LIO, LIO_LESSON);
      this.lioAboard('passenger');
    }
    return true;
  }

  // ---- the step ----

  step(f: StepFrame): void {
    const h = this.host, p = h.player, t = this.pose, tp = f.tp;
    this.now += f.dt;

    // 1. A jump: a scene, a sleep or a reload moved the player out of the seat.
    if (this.seated) {
      const s = seatOf(t, this.seat);
      if (Math.hypot(p.x - s.x, p.z - s.z) > TRUCK_RULES.jumpEnds) this.endDrive();
    }
    // 2. Dusk ends Lio's day at the wheel.
    if ((this.mode === 'riding' || this.mode === 'lesson') && tp.phase !== 'day') {
      h.say(LIO, LIO_DUSK);
      this.getOut(true);
    }

    if (this.seated) this.drive(f);
    this.bar();
    this.gatesClose(tp);
    // 11. Barred and outside at night: you die, once (a catch: ending 10).
    if (this.barred && outOfYard(p.x, p.z) && tp.phase === 'night' && tp.t >= TRUCK_RULES.shutOutAt) {
      this.barred = false;
      h.die();
    }
    this.lure(f);
    if (this.mode === 'lesson') this.lesson(tp);

    // 14. The seat.
    if (this.seated) {
      const s = seatOf(t, this.seat);
      p.x = s.x;
      p.z = s.z;
    } else {
      this.keepOut();
    }
    this.lioAfter();
    this.lioFresh = false;
    // Where you stand as this step ends, written in place: no new object each step (GM-13).
    const last = this.last;
    if (last) {
      last.x = p.x;
      last.z = p.z;
    } else {
      this.last = { x: p.x, z: p.z };
    }
  }

  /** Steps 3–8: the input, the drive, people, reversing, the jam and the ram. */
  private drive(f: StepFrame): void {
    const h = this.host, t = this.pose, p = h.player;
    const before: TruckState = { ...t };
    const input = this.input(f), top = h.topSpeed?.() ?? 1;
    const bump = stepTruck(t, top === 1 ? input : { ...input, throttle: input.throttle * top }, f.dt, h.boxes());
    if (bump.bumped && Math.abs(before.speed) > BUMP_SOUND && this.now - this.bumpAt >= BUMP_EVERY) {
      this.bumpAt = this.now;
      h.audio.story('slab', truckPoint(t, before.speed >= 0 ? HALF_L : -HALF_L));
      h.onBump?.();
    }
    const undo = (): void => {
      t.x = before.x;
      t.z = before.z;
      t.yaw = before.yaw;
      t.speed = 0;
    };

    // 5. People stop her: someone on stage in her leading half, grown.
    const dx = t.x - before.x, dz = t.z - before.z;
    if (dx !== 0 || dz !== 0) {
      const ahead = dx * Math.sin(before.yaw) - dz * Math.cos(before.yaw) >= 0;
      for (const q of h.crowd.poses) {
        if (!q.onStage || (q.id === LIO && this.lio === 'aboard')) continue;
        if (!inTruck(t, q.x, q.z, TRUCK_RULES.personGrow, ahead ? 'front' : 'rear')) continue;
        undo();
        const at = this.stopAt.get(q.id) ?? -Infinity;
        if (this.now - at >= STOP_EVERY) {
          this.stopAt.set(q.id, this.now);
          const name = npcDef(q.id).name;
          h.notify(this.mode === 'riding' ? LIO_BRAKES(name) : STOP_SHORT(name));
        }
        break;
      }
    }

    // 6. Backing out never leaves the base.
    if (t.speed < 0) {
      const tail = truckPoint(t, -HALF_L);
      if (outOfYard(tail.x, tail.z)) undo();
    }

    // 7. The jam: driving forward, the join crosses the base's edge (only a gateway lets it).
    const join = truckPoint(t, TRUCK_JOIN);
    if (t.speed > 0 && outOfYard(join.x, join.z)) {
      if (this.mode === 'riding') {
        undo();
      } else {
        const g = nearestGate(join.x, join.z);
        Object.assign(t, jamPose(g), { speed: 0 });
        this.jammed = g;
        this.barred = true;
        this.endDrive();
        const out = shutOutSpot(g);
        p.x = out.x;
        p.z = out.z;
        p.yaw = out.yaw;
        h.notify(JAMMED(g));
        return;
      }
    }

    // 8. The ram.
    if (Math.abs(t.speed) >= TRUCK_RULES.ramSpeed) {
      const at = truckPoint(t, t.speed > 0 ? TRUCK_RULES.ramLead : -TRUCK_RULES.ramLead);
      h.ram(at.x, at.z, TRUCK_RULES.ramR);
    }

    // 14. Driving yourself, the view turns with her.
    if (this.mode !== 'riding') p.yaw += wrapAngle(t.yaw - before.yaw);
  }

  /** Step 3: the throttle and steering, yours or Lio's. */
  private input(f: StepFrame): DriveInput {
    if (this.mode !== 'riding') return { throttle: f.input.forward, steer: f.input.strafe };
    const t = this.pose, h = this.host;
    const steer = Math.max(-1, Math.min(1, wrapAngle(h.player.yaw - t.yaw) / LIO_STEER));
    const fwd = f.input.forward;
    let throttle = fwd > LIO_STICK ? TRUCK_RULES.lioSpeed / DRIVE.max : fwd < -LIO_STICK ? -TRUCK_RULES.lioReverse / DRIVE.reverse : 0;
    const look = truckPoint(t, HALF_L + TRUCK_RULES.lioLook);
    if (outOfYard(look.x, look.z)) {
      if (throttle >= 0) {
        throttle = 0;
        const b = DRIVE.brake * f.dt;
        t.speed = t.speed > 0 ? Math.max(0, t.speed - b) : Math.min(0, t.speed + b);
      }
      const nose = truckPoint(t, HALF_L);
      if (!this.gateSaid && DIRS.some((d) => Math.hypot(GATE_MOUTHS[d].x - nose.x, GATE_MOUTHS[d].z - nose.z) <= LIO_GATE_NEAR)) {
        this.gateSaid = true;
        h.say(LIO, LIO_GATE);
      }
    } else {
      this.gateSaid = false;
    }
    return { throttle, steer };
  }

  /** Step 9: while barred, a walk from outside the base into it is refused. */
  private bar(): void {
    const p = this.host.player, last = this.last;
    if (!this.barred || !last || outOfYard(p.x, p.z) || !outOfYard(last.x, last.z)) return;
    if (Math.hypot(p.x - last.x, p.z - last.z) > TRUCK_RULES.jumpEnds) return;
    p.x = last.x;
    p.z = last.z;
    if (this.now - this.barredAt >= BARRED_EVERY) {
      this.barredAt = this.now;
      this.host.notify(BARRED);
    }
  }

  /** Step 10: as the gates close, a truck near a mouth is dragged back to her bay from inside. */
  private gatesClose(tp: TimePoint): void {
    if (!((tp.phase === 'dusk' && tp.t >= GATES_CLOSE) || tp.phase === 'night')) return;
    const t = this.pose;
    if (!DIRS.some((d) => Math.hypot(GATE_MOUTHS[d].x - t.x, GATE_MOUTHS[d].z - t.z) <= TRUCK_RULES.gateClear)) return;
    if (this.seated) {
      this.endDrive();
      const door = doorSpot(TRUCK_HOME, 'driver');
      this.setDown(door);
    }
    Object.assign(t, TRUCK_HOME, { speed: 0 });
    this.jammed = null;
    this.host.notify(this.barred ? CLOSING_OUT : CLOSING);
  }

  /** Step 12: at night, while you sit in her, her engine calls the Husks to the gate nearest her. */
  private lure(f: StepFrame): void {
    if (!this.seated || f.tp.phase !== 'night') {
      this.lureIn = 0;
      return;
    }
    this.lureIn -= f.dt;
    if (this.lureIn > 0) return;
    const at = gateOuter(nearestGate(this.pose.x, this.pose.z));
    this.host.lure(at.x, at.z, TRUCK_RULES.lureRadius);
    this.lureIn += TRUCK_RULES.lureEvery;
  }

  /** Step 13: the posts in order, then back to the bay at a stop. */
  private lesson(tp: TimePoint): void {
    const t = this.pose, h = this.host;
    if (this.lessonNext < LESSON_POSTS.length) {
      const post = LESSON_POSTS[this.lessonNext]!;
      if (Math.hypot(t.x - post.x, t.z - post.z) <= POST_REACH) {
        this.lessonNext++;
        h.notify(POST_DONE(this.lessonNext));
      }
      return;
    }
    if (Math.hypot(t.x - TRUCK_HOME.x, t.z - TRUCK_HOME.z) > BAY_REACH || Math.abs(t.speed) >= BAY_STOP) return;
    completeMission(h.people, 'drivelesson', tp.day);
    applyTrust(h.people, LIO, 'storyStep', tp.day);
    h.say(LIO, LIO_PASS);
    h.notify(YOU_DRIVE);
    this.getOut(true);
  }

  /** Step 15: parked, the player is kept out of her (she plugs her own gateway when jammed). */
  private keepOut(): void {
    const p = this.host.player, r = CONFIG.PLAYER.radius, t = this.pose;
    const out = pushOutOfTruck(t, p.x, p.z, r);
    if (out.x === p.x && out.z === p.z) return;
    const res = resolveCircle(out.x, out.z, r, this.host.boxes()(out.x, out.z));
    if (inTruck(t, res.x, res.z, r - 0.01) && this.last) {
      p.x = this.last.x;
      p.z = this.last.z;
      return;
    }
    p.x = res.x;
    p.z = res.z;
  }

  /** Step 16: Lio stands by his door after a drive until he is out of view, then goes back to his day. */
  private lioAfter(): void {
    if (this.lio !== 'idle' || this.lioFresh) return;
    if (!this.host.crowd.inView(LIO)) this.lioGo();
  }

  // ---- getting in and out ----

  private sitIn(mode: Exclude<TruckMode, 'parked'>): void {
    const p = this.host.player, t = this.pose;
    this.mode = mode;
    t.speed = 0;
    p.crouched = false;
    p.yaw = t.yaw;
    const s = seatOf(t, this.seat);
    p.x = s.x;
    p.z = s.z;
    this.last = { x: p.x, z: p.z };
    this.gateSaid = false;
    this.host.touch.setDriving(true);
  }

  /**
   * Decision 23: out by your door, the other door, or behind her tail, the first clear of every box. With none clear you
   * stay in (NO_ROOM), unless `force` (dusk, the lesson passed), which sets you down at your door all the same.
   */
  private getOut(force: boolean): boolean {
    const t = this.pose, r = CONFIG.PLAYER.radius, src = this.host.boxes();
    const mine = this.seat, other: Seat = mine === 'driver' ? 'passenger' : 'driver';
    const spots = [doorSpot(t, mine), doorSpot(t, other), truckPoint(t, -HALF_L - TAIL_OUT)];
    const spot = spots.find((s) => !overlapsAny(s.x, s.z, r, src(s.x, s.z))) ?? (force ? spots[0]! : null);
    if (!spot) {
      this.host.notify(NO_ROOM);
      return false;
    }
    const unpassed = this.mode === 'lesson';
    this.endDrive();
    this.setDown(spot);
    if (unpassed && !force) this.host.say(LIO, LIO_AGAIN);
    return true;
  }

  private setDown(at: Pt): void {
    const p = this.host.player;
    p.x = at.x;
    p.z = at.z;
    this.last = { x: at.x, z: at.z };
  }

  /**
   * The drive ends where you are, with no set-down: she stops, the touch controls and the posts go back, Lio stands
   * down. Nothing when parked. Game's too, each step the story holds the gun up (stage 6's `armed`): the gun wins over
   * the seat, so nobody is ever seated and armed at once.
   */
  endDrive(): void {
    if (this.mode === 'parked') return;
    this.mode = 'parked';
    this.pose.speed = 0;
    this.lureIn = 0;
    this.host.touch.setDriving(false);
    this.view.showPosts(false);
    if (this.lio === 'aboard') this.lioIdle();
  }

  // ---- Lio on the drive layer ----

  private lioAboard(seat: Seat): void {
    const s = seatOf(this.pose, seat);
    this.lio = 'aboard';
    this.lioSeat = seat;
    this.host.crowd.stage('drive', [{ id: LIO, x: s.x, z: s.z, yaw: this.pose.yaw, motion: 'sit', hidden: true }]);
  }

  /** Lio by the door of the seat he sat in, facing her; let go at once if that spot is in a wall. */
  private lioIdle(): void {
    const t = this.pose, at = doorSpot(t, this.lioSeat);
    if (overlapsAny(at.x, at.z, CONFIG.PEOPLE.radius, this.host.boxes()(at.x, at.z))) {
      this.lioGo();
      return;
    }
    const yaw = wrapAngle(t.yaw + (this.lioSeat === 'driver' ? Math.PI / 2 : -Math.PI / 2));
    this.lio = 'idle';
    this.lioFresh = true;
    this.host.crowd.stage('drive', [{ id: LIO, x: at.x, z: at.z, yaw, motion: 'idle' }]);
  }

  private lioGo(): void {
    this.lio = null;
    this.lioFresh = false;
    this.host.crowd.stage('drive', null);
  }

  // ---- the run's other hooks ----

  onDawn(_cycle: number): void {
    Object.assign(this.pose, TRUCK_HOME, { speed: 0 });
    this.jammed = null;
    this.barred = false;
    this.mode = 'parked';
    this.lessonNext = 0;
    this.lureIn = 0;
    this.view.showPosts(false);
    if (this.lio !== null) this.lioGo();
    this.host.touch.setDriving(false);
  }

  draw(_dt: number): void {
    const tp = this.host.timePoint();
    this.view.setLook(runs(this.host.people.story.flags, tp.day) ? 'fixed' : 'broken');
    this.view.place(this.pose.x, this.pose.z, this.pose.yaw);
    this.view.showPosts(this.mode === 'lesson');
  }

  /** The chase camera while seated, else null (Decision 6). */
  camera(): StoryCam | null {
    if (!this.seated) return null;
    const p = this.host.player;
    return chaseCam(this.pose, p.yaw, p.pitch, this.host.boxes());
  }

  dispose(): void {
    this.view.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
  }
}

const ACT_TEXT: Readonly<Record<Exclude<TruckAct, 'out'>, { prompt: string; verb: string }>> = {
  drive: { prompt: 'Drive the truck', verb: 'Drive' },
  lesson: { prompt: 'Ask Lio for a driving lesson', verb: 'Ask' },
  ride: { prompt: 'Ask Lio to drive', verb: 'Ride' },
  look: { prompt: 'The truck', verb: 'Look' },
  broken: { prompt: 'The truck', verb: 'Look' },
  load: { prompt: "Load the wreck's crates onto the truck", verb: 'Load' },
  unload: { prompt: 'Unload the crates at the store', verb: 'Unload' },
};
