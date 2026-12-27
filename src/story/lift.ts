import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { BASE_PROPS } from '../core/baseLayout';
import type { BreakKind } from '../people/breakables';
import type { HuskOwner } from '../people/husks';
import { WRECK_AT, wreckDay } from '../people/wrecks';
import type { RosterSave } from '../people/roster';
import type { Spot } from '../people/places';
import type { Pt } from './beat';
import type { DevSave } from './devlog';
import { timesFired } from './patches';
import { failingNow } from './threeAm';

// The lift (beta spec §8.1–§8.3): the run's world state of it, which a save keeps, and its rules, which are read from
// that state and the dev's notes. Pure: no three, no DOM, no clock of its own.
//  - What the player changed in the world rides on the story block (`StorySave.lift`), so a rollback puts it back with
//    the world (§7.2): the chain on the door, the fire case's glass, the axes taken, the terminal's typed line and Write
//    Yourself's door. The dev's notes (the log, which a rollback keeps) say what was patched: P14 the button gone, P15 the
//    lid; P13 and P16 put a thick chain and new glass into the world at the build that prints them (applyBuild).
//  - The 03:00 rule (§7.1) for the lift's four things: a thing patched tonight fails from 03:00 to 05:00 (threeAm failingNow).
//  - Where the car is is the session's (LiftMotion): a reload finds it at the top. A trip is CAGE.liftSeconds each way;
//    a spawn trip turns at the bottom; left at the bottom, the car comes back up after LIFT.back seconds.

/** The chain on the lift's door: the first one, none, or the thick one P13 put on. */
export type ChainState = 'thin' | 'none' | 'thick';
/** Bram's axe (the woodpile's) and Cass's fire axe (the kitchen's case). */
export type AxeId = 'bram' | 'cass';
export const AXE_IDS: readonly AxeId[] = Object.freeze(['bram', 'cass'] as const);

/** One accepted interaction, for presentation only. The beat commits the outcome on Use as before. */
export type LiftEvent =
  | { action: 'take'; item: AxeId }
  | { action: 'chain' | 'blocked' | 'release'; thick: boolean }
  | { action: 'glass' | 'work' };
export type LiftAction = LiftEvent['action'];
/** Time in seconds shared by the figure, hand, sounds and world props. */
export const LIFT_CONTACT = 0.22, LIFT_DURATION = 0.64;

/** The run's lift, as its story block keeps it. */
export interface LiftSave {
  v: 1;
  chain: ChainState;
  /** The thick chain was cut (P14's cut): no chain is put on again. */
  thickCut: boolean;
  /** The fire case's glass is broken (P16 replaces it at the build). */
  glassBroken: boolean;
  /** The axes taken, which the player holds from then on. */
  axes: AxeId[];
  /** The line typed at the terminal (page 7's background), null before Write Yourself's success. */
  background: string | null;
  /** Write Yourself's door: the `// TODO` cell shows a door only named characters see (stage 08 draws it). */
  door: boolean;
}

export function newLift(): LiftSave {
  return { v: 1, chain: 'thin', thickCut: false, glassBroken: false, axes: [], background: null, door: false };
}

export function copyLift(l: LiftSave): LiftSave {
  return { ...l, axes: [...l.axes] };
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const CHAINS: readonly unknown[] = ['thin', 'none', 'thick'];
/** The most of the typed line a save keeps (§10.3: up to 80). */
export const BACKGROUND_MAX = 80;

/** A saved block, never a reason to refuse a save: each field that is damaged takes its blank value on its own. */
export function readLift(raw: unknown): LiftSave {
  const out = newLift();
  if (!isObject(raw)) return out;
  if (CHAINS.includes(raw.chain)) out.chain = raw.chain as ChainState;
  out.thickCut = raw.thickCut === true;
  out.glassBroken = raw.glassBroken === true;
  if (Array.isArray(raw.axes)) out.axes = AXE_IDS.filter((a) => (raw.axes as unknown[]).includes(a));
  if (typeof raw.background === 'string') out.background = raw.background.slice(0, BACKGROUND_MAX);
  out.door = raw.door === true;
  return out;
}

// ---- where ----

const HATCH = BASE_PROPS.find((p) => p.kind === 'cage')!;
/** The lift's numbers: seconds a way, back to the top after, strikes to cut a chain, the car's half side, reaches. */
export const LIFT = Object.freeze({
  /** Seconds a trip takes each way (§8.1: the build's liftSeconds). */
  way: CONFIG.CAGE.liftSeconds,
  /** Left at the bottom, it comes back up after this (§8.1). */
  back: 60,
  /** A spawn trip waits this long at the bottom before it comes back up: long enough to step off (§8.1). */
  dwell: 4,
  /** Axe strikes to cut a chain (§8.2). */
  strikes: 5,
  /** The car's half side (render/base CAR_HALF): standing within it is standing in the car. */
  car: 1.02,
  /** The hatch's half side: its rim's box (core/baseLayout's cage prop, 3 m square). */
  hatch: HATCH.w / 2,
  /** Reach of the chain's use from its anchor, and of the button's from the car's middle. */
  chainReach: 1.6,
  buttonReach: 0.9,
  /**
   * A following Husk this near the car's middle walks in by itself, with the car up and its door open (§8.6): it keeps
   * 1.6 m from you (core FOLLOW_GAP), and beside you at the door it stood out of reach of the car for good.
   */
  huskSees: 6,
  /** And this near the middle it is in: the car takes it down. */
  huskIn: 1.1,
});

/** The car's middle at the top: the hatch's centre. */
export const LIFT_SPOT: Readonly<Pt> = Object.freeze({ x: HATCH.x, z: HATCH.z });
/** The door is on the south side (+z, toward SPAWN): the chain's anchor, just outside the rim. */
export const CHAIN_AT: Readonly<Pt> = Object.freeze({ x: HATCH.x, z: HATCH.z + HATCH.d / 2 + 0.35 });
/** Where you step out at the top, facing south: a step outside the door. */
export const LIFT_OUT: Readonly<Spot> = Object.freeze({ x: HATCH.x, z: HATCH.z + HATCH.d / 2 + 1.2, yaw: Math.PI });

/** Whether (x, z) stands in the car at the top. */
export function inCarTop(x: number, z: number): boolean {
  return Math.abs(x - LIFT_SPOT.x) < LIFT.car && Math.abs(z - LIFT_SPOT.z) < LIFT.car;
}

/** Whether (x, z) stands in the car at the bottom, round `bottom` (the `_cut/` landing). */
export function inCarBottom(x: number, z: number, bottom: Pt): boolean {
  return Math.abs(x - bottom.x) < LIFT.car && Math.abs(z - bottom.z) < LIFT.car;
}

// ---- the 03:00 rule and the patches ----

/** The lift's things the dev patches: the chain (P13), the button (P14), the lid (P15) and the glass (P16). */
export type LiftThing = 'chain' | 'button' | 'lid' | 'glass';

/** The door opens: no chain on it, or a thick one that fails tonight. */
export function doorOpen(lift: LiftSave, dev: Pick<DevSave, 'tonight'> | undefined, tp: TimePoint): boolean {
  if (lift.chain === 'none') return true;
  return lift.chain === 'thick' && failingNow(dev, tp, 'chain');
}

/** The button is there: never removed (P14), or removed and failing tonight (it is removed again every build). */
export function buttonHere(dev: Pick<DevSave, 'tonight' | 'notes'> | undefined, tp: TimePoint): boolean {
  if (!dev || timesFired(dev, 'P14') === 0) return true;
  return failingNow(dev, tp, 'button');
}

/** A lid is on the shaft's top (P15), and it holds tonight. */
export function lidShut(dev: Pick<DevSave, 'tonight' | 'notes'> | undefined, tp: TimePoint): boolean {
  return dev !== undefined && timesFired(dev, 'P15') > 0 && !failingNow(dev, tp, 'lid');
}

/** The glass stands in the case: whole, or broken and failing tonight's patch (which put new glass in). */
export function glassWhole(lift: LiftSave, dev: Pick<DevSave, 'tonight'> | undefined, tp: TimePoint): boolean {
  return !lift.glassBroken && !failingNow(dev, tp, 'glass');
}

/**
 * A build's patch lines put into the world (`changed`, the ids its lines changed): P13 a thick chain on the door (unless
 * the thick one was cut already), P16 new glass in the case. What changed is said (none for nothing).
 */
export function applyBuild(lift: LiftSave, changed: readonly string[]): LiftThing[] {
  const out: LiftThing[] = [];
  if (changed.includes('chain') && lift.chain === 'none' && !lift.thickCut) {
    lift.chain = 'thick';
    out.push('chain');
  }
  if (changed.includes('glass') && lift.glassBroken) {
    lift.glassBroken = false;
    out.push('glass');
  }
  return out;
}

// ---- the axes ----

/** The axe held: the fire axe over Bram's, or none. */
export function heldAxe(lift: Pick<LiftSave, 'axes'>): AxeId | null {
  return lift.axes.includes('cass') ? 'cass' : lift.axes.includes('bram') ? 'bram' : null;
}

/**
 * Strikes an axe takes to break a piece (§8.2: fences, gates and wrecks, by the build's rules), or null for one it cannot
 * break (a house, the box, a root wall): the hand's strikes go on there.
 */
export const AXE_STRIKES: Readonly<Partial<Record<BreakKind, number>>> = Object.freeze({ fence: 1, gate: 2, wreck: 2 });

/** Whether `axe` cuts `chain`: Bram's cuts only the first; the fire axe cuts both. */
export function axeCuts(axe: AxeId | null, chain: ChainState): boolean {
  if (axe === null || chain === 'none') return false;
  return chain === 'thin' || axe === 'cass';
}

/** Logs a tree felled with an axe gives (§8.2). */
export const LOGS_A_TREE = 2;

// ---- the car's motion (the session's) ----

/** What a trip brings up: a person to the roster (Tove, an unnamed character), the stores, or someone restored. */
export type Cargo =
  | { kind: 'tove' }
  | { kind: 'supplies' }
  | { kind: 'unnamed' }
  | { kind: 'restored'; owner: HuskOwner };

export type LiftAt = 'top' | 'down' | 'bottom' | 'up';

/** The car: where, the seconds it has been there (or on the way), and the spawn trip's cargo it turns at the bottom with. */
export interface LiftMotion {
  at: LiftAt;
  t: number;
  /** A spawn trip's: it comes back up after LIFT.dwell at the bottom, with this. */
  cargo: Cargo | null;
  /** Spawn trips due while the car was away, oldest first. */
  queue: Cargo[];
  /** Sent down to wait for you (the terminal's page 7, §10.3): it stays at the bottom until it is ridden up. */
  wait: boolean;
}

export function newMotion(): LiftMotion {
  return { at: 'top', t: 0, cargo: null, queue: [], wait: false };
}

/** How high the car is, 0 at the bottom and 1 at the top (render/base CageView.storyPose's `lift`). */
export function liftHeight(m: Pick<LiftMotion, 'at' | 't'>): number {
  const f = Math.min(1, Math.max(0, m.t / LIFT.way));
  return m.at === 'top' ? 1 : m.at === 'bottom' ? 0 : m.at === 'down' ? 1 - f : f;
}

/** The car sets off: down from the top, or up from the bottom. False when it is not there to go. */
export function send(m: LiftMotion, way: 'down' | 'up', cargo: Cargo | null = null): boolean {
  if (way === 'down' ? m.at !== 'top' : m.at !== 'bottom') return false;
  m.at = way;
  m.t = 0;
  if (way === 'down') m.cargo = cargo;
  else m.wait = false;
  return true;
}

/** A spawn trip is due: it goes now if the car is at the top, else waits for it there. */
export function spawn(m: LiftMotion, cargo: Cargo): void {
  if (m.at === 'top' && m.queue.length === 0) send(m, 'down', cargo);
  else m.queue.push(cargo);
}

/** What a step of the car did: arrived at the bottom, or at the top with a spawn trip's cargo (null for none). */
export type Arrival = { at: 'bottom' } | { at: 'top'; cargo: Cargo | null } | null;

/**
 * The car on `dt` s: a trip arrives after LIFT.way; at the bottom a spawn trip turns after LIFT.dwell and an empty car
 * after LIFT.back, unless `stay` (you are below in `_cut/`: it waits for your day rescue, §8.6; beta 15a); at the top, a
 * spawn trip waiting goes. What arrived this step, if anything.
 */
export function stepMotion(m: LiftMotion, dt: number, stay = false): Arrival {
  m.t += Number.isFinite(dt) && dt > 0 ? dt : 0;
  switch (m.at) {
    case 'down':
      if (m.t < LIFT.way) return null;
      m.at = 'bottom';
      m.t = 0;
      return { at: 'bottom' };
    case 'bottom':
      if (m.wait || (stay && !m.cargo) || m.t < (m.cargo ? LIFT.dwell : LIFT.back)) return null;
      m.at = 'up';
      m.t = 0;
      return null;
    case 'up': {
      if (m.t < LIFT.way) return null;
      const cargo = m.cargo;
      m.at = 'top';
      m.t = 0;
      m.cargo = null;
      return { at: 'top', cargo };
    }
    case 'top': {
      const next = m.queue.shift();
      if (next) send(m, 'down', next);
      return null;
    }
  }
}

// ---- the trips (§8.1) ----

/** Seconds into the day phase each morning trip sets off: it is up LIFT.way * 2 + LIFT.dwell later. */
export const TRIP_AT = Object.freeze({
  unnamed: 20,
  tove: 30,
  /** So the stores are up at the build's WRECK_AT (people/wrecks), when they come in. */
  supplies: Math.max(0, WRECK_AT - 2 * CONFIG.CAGE.liftSeconds - 4),
});
/** Tove's day (§7.5: her slot is empty until day 2). */
export const TOVE_DAY = 2;
/** Seconds into the day a trip that set off at `at` is up. */
export const upAt = (at: number): number => at + 2 * LIFT.way + LIFT.dwell;

/** A time as seconds into the day phase, or Infinity past it (dusk, night and dawn come after it: no trip starts then). */
const dayT = (tp: TimePoint): number => (tp.phase === 'day' ? tp.t : Infinity);

/**
 * The spawn trips that set off in (from, to]: Tove on day 2, the stores on a wreck day, and an unnamed character on a
 * morning one took a slot (the roster's `since`, stage 04's fillUnnamed). Only within one day: a jump of days brings no
 * trip (their arrivals are caught up by their own flags).
 */
export function tripsDue(from: TimePoint, to: TimePoint, roster: Pick<RosterSave, 'slots'>, toveDue: boolean): Cargo[] {
  if (from.day !== to.day) return [];
  const a = dayT(from), b = dayT(to), out: Cargo[] = [];
  const due = (at: number): boolean => a < at && b >= at;
  if (roster.slots.some((s) => s.who === 'unnamed' && s.since === to.day) && due(TRIP_AT.unnamed)) out.push({ kind: 'unnamed' });
  if (toveDue && to.day === TOVE_DAY && due(TRIP_AT.tove)) out.push({ kind: 'tove' });
  if (wreckDay(to.day) && due(TRIP_AT.supplies)) out.push({ kind: 'supplies' });
  return out;
}

/** Whether Tove is up by `tp`: on a later day, or on hers once her trip is up. */
export function toveUp(tp: TimePoint): boolean {
  return tp.day > TOVE_DAY || (tp.day === TOVE_DAY && (tp.phase !== 'day' || tp.t >= upAt(TRIP_AT.tove)));
}

// ---- the session's lift, shared by the beats and the game ----

/** A call at a bed in `_cut/` (HuskSystem's ring on a sleeper, §7.6): whose Husk, and whether the name was right. */
export interface BedCall {
  husk: number;
  owner: HuskOwner;
  right: boolean;
}

/** A bed's plate as the plate card shows it, with what its sleeper says now (null when its bed is empty). */
export interface PlateView {
  name: string;
  removed: string;
  line: string | null;
}

/**
 * What the lift's two beats (beats/lift, beats/burrow) and the game share for the session: the car's motion, the ride
 * playing, the plate by you in `_cut/`, the sleeper at your side for the call ring and the calls made there, the Husks
 * woken calmly and following you below, and the chain's strikes. None of it is saved: a reload starts it anew.
 */
export interface LiftRun {
  motion: LiftMotion;
  /** The ride scene playing, by its way: its end puts the car where the ride took it. */
  riding: 'down' | 'up' | null;
  plate: PlateView | null;
  bedside: { husk: number; owner: HuskOwner } | null;
  calls: BedCall[];
  /** The reason shown on a bedside catch. Only lasts until the rollback. */
  wrongCall: boolean;
  followers: HuskOwner[];
  /** Where each follower stands, by owner, as the beat walks them behind you. */
  trail: Map<HuskOwner, Pt>;
  strikes: number;
}

export function newLiftRun(): LiftRun {
  return { motion: newMotion(), riding: null, plate: null, bedside: null, calls: [], wrongCall: false, followers: [], trail: new Map(), strikes: 0 };
}
