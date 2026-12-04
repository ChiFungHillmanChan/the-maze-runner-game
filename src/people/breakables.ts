import { HOUSE_FORMS, WALKIN_KINDS, type WalkInKind } from '../core/houseForm';
import { BASE_PROPS, doorStep, toWorld, type BaseBox, type BaseProp } from '../core/baseLayout';
import { CAST, type NpcId } from './cast';
import type { Spot } from './places';
import { setFlag, type PeopleSave } from './state';

// What can be broken in the base (spec 11.1): the pen's gate, its two front fences and the door of every house, each a
// piece with its rule, its owners, where it is used and the box a ram tests. What is broken is kept in the people block's
// flags (`broke.<id>`, the day it broke, and `burnt.<id>` when fire broke it), so a save keeps it with no new field. The
// big stone walls never break; the maze's wreck (story/wreckSite) uses the same flags under the id `wreck`, and stage 6's
// root walls by the sealed zone (story/rootWalls) are pieces of kind 'root', which only fire takes.

export type BreakKind = 'fence' | 'gate' | 'house' | 'wreck' | 'root';
/** What breaks a piece: you striking it, Bram's or Cass's axe, fire from the firebrand, or the truck. */
export type Breaker = 'you' | 'axe' | 'fire' | 'truck';
export type BreakLook = 'intact' | 'broken' | 'burnt';
/** What Use does at a piece: strike it, ask an axe-holder to break it, or set it alight. */
export type BreakAct = 'strike' | 'ask' | 'burn';
/** The story's flags, as lookOf reads them: each the day it was last set. */
export type Flags = Readonly<Record<string, number>>;

/** A kind's rule: the strikes it takes by hand, whether an axe, fire or the truck can break it, and whether Ewan mends it. */
export interface BreakRule {
  strikes: number;
  axe: boolean;
  fire: boolean;
  truck: boolean;
  mend: boolean;
}

/**
 * The rules by kind (the plan's Decision 6). No axe breaks into a home, no truck reaches the maze's wreck, and nobody
 * mends it. A root wall only burns (stage 6's Decision 4).
 */
export const BREAK_RULES: Readonly<Record<BreakKind, BreakRule>> = Object.freeze({
  fence: Object.freeze({ strikes: 3, axe: true, fire: true, truck: true, mend: true }),
  gate: Object.freeze({ strikes: 5, axe: true, fire: true, truck: true, mend: true }),
  house: Object.freeze({ strikes: 8, axe: false, fire: true, truck: true, mend: true }),
  wreck: Object.freeze({ strikes: 6, axe: true, fire: true, truck: false, mend: false }),
  root: Object.freeze({ strikes: 0, axe: false, fire: true, truck: false, mend: false }),
});

/** One piece of the base that can be broken. */
export interface Breakable {
  /** A flag-safe id: 'pen.gate', 'door.hut3'. */
  id: string;
  kind: BreakKind;
  /** The BaseProp whose frame it is built in. */
  prop: string;
  /** As a prompt says it: 'the pen gate'. */
  name: string;
  /** The use anchor. */
  at: { x: number; z: number };
  reach: number;
  /** Where a person stands to break or mend it, facing it. */
  spot: Spot;
  /** What a ram tests against. */
  box: BaseBox;
  /** Everyone whose work or hut is `prop`, in cast order. */
  owners: readonly NpcId[];
}

/** Pinned to render/base/yard.ts's pen and render/base/houses.ts's doors by Task 2's tests. */
export const PEN_GATE = 2.4;
/** The pen's fence stands this far inside its footprint. */
export const PEN_EDGE = 0.07;
/** Each house kind's door width, both leaves together. */
export const DOOR_W: Readonly<Record<WalkInKind, number>> =
  Object.freeze(Object.fromEntries(WALKIN_KINDS.map((k) => [k, HOUSE_FORMS[k].door.w])) as Record<WalkInKind, number>);

type DoorKind = keyof typeof DOOR_W;
const hasDoor = (p: BaseProp): p is BaseProp & { kind: DoorKind } => Object.hasOwn(DOOR_W, p.kind);

/** Metres from the gate's anchor its use reaches, and a door's. */
const GATE_REACH = 2.2;
const DOOR_REACH = 2.0;
/** A fence run's reach is its half-length and this much more. */
const RUN_REACH = 0.5;
/** Metres out from the pen's front a person stands to break or mend a piece of it. */
const PEN_STEP = 1;
/** A piece's box runs from this far inside its face to this far outside it. */
const BOX_IN = 0.3;
const BOX_OUT = 0.5;
/** A door's box reaches this far past each jamb. */
const DOOR_SIDE = 0.2;

type Pt = { x: number; z: number };

/** The yaw that faces from `from` to `to`, in the people's convention: 0 faces -z, forward (sin yaw, -cos yaw). */
const yawToward = (from: Pt, to: Pt): number => Math.atan2(to.x - from.x, -(to.z - from.z)) + 0;

/** The box spanning `along` a0..a1 and `out` o0..o1 in the prop's frame. */
function boxIn(p: BaseProp, a0: number, a1: number, o0: number, o1: number): BaseBox {
  const a = toWorld(p, a0, o0), b = toWorld(p, a1, o1);
  return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
}

const spotAt = (from: Pt, at: Pt): Spot => ({ x: from.x, z: from.z, yaw: yawToward(from, at) });

/** Everyone whose work or hut is `prop`, in cast order. */
const ownersOf = (prop: string): readonly NpcId[] =>
  Object.freeze(CAST.filter((d) => d.work === prop || d.hut === prop).map((d) => d.id));

/** How a prompt names a house's door. */
function doorName(p: BaseProp & { kind: DoorKind }): string {
  switch (p.kind) {
    case 'chartHouse': return 'the Chart House door';
    case 'bellTower': return 'the bell tower door';
    case 'hut': return `the door of hut ${p.id.replace(/^hut/, '')}`;
    case 'cookhouse': return 'the cookhouse door';
    case 'healer': return "the healer's door";
    case 'workshop': return 'the workshop door';
  }
}

/** The pen's three: its gate, then its front fence west of the gate and east of it. */
function penPieces(p: BaseProp): Breakable[] {
  const hx = p.w / 2 - PEN_EDGE, hz = p.d / 2 - PEN_EDGE, g = PEN_GATE / 2, owners = ownersOf(p.id);
  const gateAt = toWorld(p, 0, hz);
  const gate: Breakable = {
    id: 'pen.gate', kind: 'gate', prop: p.id, name: 'the pen gate', at: gateAt, reach: GATE_REACH,
    spot: spotAt(toWorld(p, 0, hz + PEN_STEP), gateAt), box: boxIn(p, -g, g, hz - BOX_IN, hz + BOX_OUT), owners,
  };
  const half = (hx - g) / 2;
  const run = (side: -1 | 1): Breakable => {
    const c = (side * (g + hx)) / 2, at = toWorld(p, c, hz);
    return {
      id: side < 0 ? 'pen.west' : 'pen.east', kind: 'fence', prop: p.id, name: side < 0 ? "the pen's west fence" : "the pen's east fence",
      at, reach: half + RUN_REACH, spot: spotAt(toWorld(p, c, hz + PEN_STEP), at),
      box: boxIn(p, c - half, c + half, hz - BOX_IN, hz + BOX_OUT), owners,
    };
  };
  return [gate, run(-1), run(1)];
}

/** A house's door: used at the middle of its front, broken from its door step. */
function doorPiece(p: BaseProp & { kind: DoorKind }): Breakable {
  const at = toWorld(p, 0, p.d / 2), hw = DOOR_W[p.kind] / 2 + DOOR_SIDE;
  return {
    id: `door.${p.id.toLowerCase()}`, kind: 'house', prop: p.id, name: doorName(p), at, reach: DOOR_REACH,
    spot: spotAt(doorStep(p), at), box: boxIn(p, -hw, hw, p.d / 2 - BOX_IN, p.d / 2 + BOX_OUT), owners: ownersOf(p.id),
  };
}

/** The base's fourteen pieces, in BASE_PROPS order: the pen's three, and each house's door. */
export const BASE_BREAKABLES: readonly Breakable[] = Object.freeze(
  BASE_PROPS.flatMap((p) => (p.kind === 'pen' ? penPieces(p) : hasDoor(p) ? [doorPiece(p)] : [])),
);

const BY_ID: ReadonlyMap<string, Breakable> = new Map(BASE_BREAKABLES.map((b) => [b.id, b]));

/** The base piece `id`; a RangeError for an id there is not. */
export function breakable(id: string): Breakable {
  const b = BY_ID.get(id);
  if (!b) throw new RangeError(`no breakable piece ${JSON.stringify(id)}`);
  return b;
}

/** The flag holding the day `id` broke. */
export const brokeFlag = (id: string): string => `broke.${id}`;
/** The flag set when fire broke `id`. */
export const burntFlag = (id: string): string => `burnt.${id}`;

/** How `id` looks by the flags: burnt before broken before intact. */
export function lookOf(flags: Flags, id: string): BreakLook {
  if (Object.hasOwn(flags, burntFlag(id))) return 'burnt';
  if (Object.hasOwn(flags, brokeFlag(id))) return 'broken';
  return 'intact';
}

/** Marks `id` broken on `day`, and burnt too when fire broke it; a plain break clears any burn an earlier break left. */
export function setBroken(s: PeopleSave, id: string, day: number, how: 'broken' | 'burnt'): void {
  setFlag(s, brokeFlag(id), day);
  if (how === 'burnt') setFlag(s, burntFlag(id), day);
  else delete s.story.flags[burntFlag(id)];
}

/** Makes `id` whole again: both its flags go. */
export function clearBroken(s: PeopleSave, id: string): void {
  delete s.story.flags[brokeFlag(id)];
  delete s.story.flags[burntFlag(id)];
}

/** Whether `by` can break a piece of `kind`: you always can, by hand; the rest as BREAK_RULES says. */
export function canBreak(kind: BreakKind, by: Breaker): boolean {
  return by === 'you' || BREAK_RULES[kind][by];
}
