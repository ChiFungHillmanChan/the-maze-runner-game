import type { Dir } from '../core/grid';
import { GATE_MOUTHS, nearestGate, outOfYard, wrapAngle } from '../core/truck';
import type { NpcId } from '../people/cast';
import { OWN_HUSK } from '../people/husks';
import type { Spot } from '../people/places';
import { boxSite } from './box';
import type { StandLayout } from './exitStand';
import { GUN_BULLETS, type ShotTarget } from './gun';
import { mission } from './ids';
import type { Flags } from './missions';

// The stolen-gun line (stage 7, spec 6.3, 6.4, 7.1 and 10.3): the right password opens the box early, you take the gun,
// and Ivo blocks you; past him, Mara does, in the gate you leave the base by. Where you and they stand, the line's
// state, and what a shot does to it. The line ends only in ending 5, 6 or 9; ending 6 is never shown, and never a choice:
// it follows only when there is no way on. Nothing of the line is saved. Pure.

/**
 * Who blocks you on the line, in order. Ivo is the "first to block you" (spec 6.3); Mara, who "guards the gun so
 * fiercely" so that nobody leaves the others behind again (6.4), is the second.
 */
export const BLOCKERS: readonly NpcId[] = ['ivo', 'mara'];
/** The first of them. */
export const BLOCKER: NpcId = BLOCKERS[0];
/** Metres from you to whoever blocks you. */
export const BLOCK_GAP = 4;
/** Metres inside a gate's mouth at which the second blocker stands, and from the mouth, inside the base, at which she meets you. */
export const GATE_IN = 3;
export const GATE_NEAR = 8;
/** Seconds with no way on before the last bullet. */
export const TRAPPED_SECONDS = 3;

/** The yaw that faces along (x, z): forward is (sin yaw, -cos yaw). `+ 0` keeps a yaw of -0 at 0. */
const yawAlong = (x: number, z: number): number => Math.atan2(x, -z) + 0;

/** A block's ground: where you stand with the gun up, and where whoever is in your way stands, BLOCK_GAP m ahead, facing you. */
export interface BlockSpots {
  you: Spot;
  blocker: Spot;
}

/**
 * Where you stand with the gun: boxSite().spot turned round to face the yard. And where Ivo stands in your way:
 * BLOCK_GAP m ahead of you, facing you. Copies, made afresh.
 */
export function blockSpots(): BlockSpots {
  const { spot } = boxSite();
  const fx = -Math.sin(spot.yaw), fz = Math.cos(spot.yaw); // your forward once turned round: away from the box
  return {
    you: { x: spot.x, z: spot.z, yaw: yawAlong(fx, fz) },
    blocker: { x: spot.x + fx * BLOCK_GAP, z: spot.z + fz * BLOCK_GAP, yaw: yawAlong(-fx, -fz) },
  };
}

/**
 * The block in gate `gate`: she stands on the way through, GATE_IN m inside the mouth and facing in; you BLOCK_GAP m
 * further in, facing out at her. Copies, made afresh.
 */
export function gateSpots(gate: Dir): BlockSpots {
  const m = GATE_MOUTHS[gate];
  const inside = (d: number, yaw: number): Spot => ({ x: m.x - m.ox * d + 0, z: m.z - m.oz * d + 0, yaw });
  return { you: inside(GATE_IN + BLOCK_GAP, m.yaw), blocker: inside(GATE_IN, wrapAngle(m.yaw + Math.PI)) };
}

/** The gate whose mouth (x, z) has come within GATE_NEAR of, from inside the base; null for none, and once outside. */
export function gateReached(x: number, z: number): Dir | null {
  if (outOfYard(x, z)) return null;
  const gate = nearestGate(x, z), m = GATE_MOUTHS[gate];
  return Math.hypot(m.x - x, m.z - z) <= GATE_NEAR ? gate : null;
}

/** The way out is known: the exit found and its code read (m.exit and m.code done). */
export function wayOut(flags: Flags): boolean {
  return Object.hasOwn(flags, mission('exit')) && Object.hasOwn(flags, mission('code'));
}

export type GunPhase = 'block' | 'flight' | 'door' | 'trapped' | 'caught' | 'out' | 'done';

export interface GunLine {
  phase: GunPhase;
  bullets: number;
  /** People shot, in order: hidden for the rest of the line. */
  shot: NpcId[];
  /** Your own Husk is down (at the door). */
  ownDown: boolean;
  /** Seconds spent trapped. */
  trappedFor: number;
  /** The gate the block stands in (meetAtGate); null while it stands at the box. */
  gate: Dir | null;
}

export function newGunLine(): GunLine {
  return { phase: 'block', bullets: GUN_BULLETS, shot: [], ownDown: false, trappedFor: 0, gate: null };
}

/** The block's ground: at the box, or in the gate where the next blocker met you. Copies, made afresh. */
export function spotsOf(g: GunLine): BlockSpots {
  return g.gate === null ? blockSpots() : gateSpots(g.gate);
}

/** Who is in your way next: the first of BLOCKERS not shot, or null once nobody is left to block you. */
export function blockerOf(g: GunLine): NpcId | null {
  return BLOCKERS.find((id) => !g.shot.includes(id)) ?? null;
}

/**
 * A shot, in the block or at the door with bullets left (else ignored). It spends a bullet, then:
 * - block: a person hit is shot. With `way`, the line goes to flight (the next blocker meets you at the gate:
 *   meetAtGate). Without it, the next blocker is in your way at once, where you stand, and once nobody is left to
 *   block you the line is trapped: people shot, and no way on. The last bullet, hit or miss, leaves an empty gun,
 *   which is caught;
 * - door: Husk OWN_HUSK hit sets ownDown. The gun fires while it has a bullet: one bullet with your own Husk standing
 *   is still a way on. A miss that empties it with ownDown false is caught, as an empty gun is in the block.
 */
export function fireLine(g: GunLine, hit: ShotTarget | null, way: boolean): void {
  if ((g.phase !== 'block' && g.phase !== 'door') || g.bullets <= 0) return;
  g.bullets--;
  if (g.phase === 'block') {
    if (hit?.kind === 'person') {
      if (!g.shot.includes(hit.id)) g.shot.push(hit.id);
      g.phase = g.bullets === 0 ? 'caught' : way ? 'flight' : blockerOf(g) === null ? 'trapped' : 'block';
    } else if (g.bullets === 0) g.phase = 'caught';
    return;
  }
  if (hit?.kind === 'husk' && hit.id === OWN_HUSK) g.ownDown = true;
  else if (g.bullets === 0 && !g.ownDown) g.phase = 'caught';
}

/**
 * Flight only: the door opened. With a bullet it is the door: one is enough to free your own Husk. An empty gun is
 * caught, so nobody is ever left standing at the door with nothing to do.
 */
export function reachDoor(g: GunLine): void {
  if (g.phase !== 'flight') return;
  g.phase = g.bullets >= 1 ? 'door' : 'caught';
}

/** Flight only, while someone is still to block you: they stand in gate `gate`, and it is the block again, there. */
export function meetAtGate(g: GunLine, gate: Dir): void {
  if (g.phase !== 'flight' || blockerOf(g) === null) return;
  g.gate = gate;
  g.phase = 'block';
}

/**
 * Flight only: the way on has shut. Whoever is still to block you is in your way at once, where the first stood (the
 * block at the box, as when there was no way on from the start); with nobody left to block you it is trapped.
 */
export function wayShut(g: GunLine): void {
  if (g.phase !== 'flight') return;
  g.gate = null;
  g.phase = blockerOf(g) === null ? 'trapped' : 'block';
}

/** Block only: the gun put down is caught. */
export function putDown(g: GunLine): void {
  if (g.phase === 'block') g.phase = 'caught';
}

/** Door only, with ownDown: out. */
export function leaveAlone(g: GunLine): void {
  if (g.phase === 'door' && g.ownDown) g.phase = 'out';
}

/** The block's target: whoever is in your way, where the block stands them; nobody outside a block, or once nobody is left. */
export function blockTargets(g: GunLine): ShotTarget[] {
  const who = g.phase === 'block' ? blockerOf(g) : null;
  if (who === null) return [];
  const { blocker } = spotsOf(g);
  return [{ kind: 'person', id: who, x: blocker.x, z: blocker.z }];
}

/** The door's target: your own Husk where the layout stands it, size 1, until it is down. */
export function doorTargets(g: GunLine, layout: StandLayout): ShotTarget[] {
  if (g.ownDown) return [];
  const own = layout.husks.find((h) => h.id === OWN_HUSK);
  return own ? [{ kind: 'husk', id: OWN_HUSK, x: own.x, z: own.z, size: 1 }] : [];
}

/** The ending the line has come to: out is 5, caught is 9, else null (trapped is the last bullet, not a numbered cue). */
export function lineEnding(g: GunLine): 5 | 9 | null {
  return g.phase === 'out' ? 5 : g.phase === 'caught' ? 9 : null;
}
