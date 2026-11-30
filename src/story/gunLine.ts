import type { NpcId } from '../people/cast';
import { OWN_HUSK } from '../people/husks';
import type { Spot } from '../people/places';
import { boxSite } from './box';
import type { StandLayout } from './exitStand';
import { GUN_BULLETS, type ShotTarget } from './gun';
import { mission } from './ids';
import type { Flags } from './missions';

// The stolen-gun line (stage 7, spec 6.3, 7.1 and 10.3): the right password opens the box early, you take the gun, and
// Ivo blocks you. Where you and he stand, the line's state, and what a shot does to it. The line ends only in ending 5,
// 6 or 9; ending 6 is never shown, and never a choice: it follows only when there is no way on. Nothing of the line is
// saved. Pure.

/** Who blocks you on the line (spec 6.3). */
export const BLOCKER: NpcId = 'ivo';
/** Metres from you to Ivo at the block. */
export const BLOCK_GAP = 4;
/** Seconds with no way on before the last bullet. */
export const TRAPPED_SECONDS = 3;

/** The yaw that faces along (x, z): forward is (sin yaw, -cos yaw). `+ 0` keeps a yaw of -0 at 0. */
const yawAlong = (x: number, z: number): number => Math.atan2(x, -z) + 0;

/**
 * Where you stand with the gun: boxSite().spot turned round to face the yard. And where Ivo stands in your way:
 * BLOCK_GAP m ahead of you, facing you. Copies, made afresh.
 */
export function blockSpots(): { you: Spot; blocker: Spot } {
  const { spot } = boxSite();
  const fx = -Math.sin(spot.yaw), fz = Math.cos(spot.yaw); // your forward once turned round: away from the box
  return {
    you: { x: spot.x, z: spot.z, yaw: yawAlong(fx, fz) },
    blocker: { x: spot.x + fx * BLOCK_GAP, z: spot.z + fz * BLOCK_GAP, yaw: yawAlong(-fx, -fz) },
  };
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
}

export function newGunLine(): GunLine {
  return { phase: 'block', bullets: GUN_BULLETS, shot: [], ownDown: false, trappedFor: 0 };
}

/**
 * A shot, in the block or at the door with bullets left (else ignored). It spends a bullet, then:
 * - block: a person hit is shot, and the line goes to flight when `way`, else trapped; the last bullet, hit or miss,
 *   leaves an empty gun, which is caught;
 * - door: Husk OWN_HUSK hit sets ownDown. The gun fires while it has a bullet: one bullet with your own Husk standing
 *   is still a way on. A miss that empties it with ownDown false is caught, as an empty gun is in the block.
 */
export function fireLine(g: GunLine, hit: ShotTarget | null, way: boolean): void {
  if ((g.phase !== 'block' && g.phase !== 'door') || g.bullets <= 0) return;
  g.bullets--;
  if (g.phase === 'block') {
    if (hit?.kind === 'person') {
      if (!g.shot.includes(hit.id)) g.shot.push(hit.id);
      g.phase = g.bullets === 0 ? 'caught' : way ? 'flight' : 'trapped';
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

/** Block only: the gun put down is caught. */
export function putDown(g: GunLine): void {
  if (g.phase === 'block') g.phase = 'caught';
}

/** Door only, with ownDown: out. */
export function leaveAlone(g: GunLine): void {
  if (g.phase === 'door' && g.ownDown) g.phase = 'out';
}

/** The block's target: Ivo where blockSpots puts him, until he is shot. */
export function blockTargets(g: GunLine): ShotTarget[] {
  if (g.shot.includes(BLOCKER)) return [];
  const { blocker } = blockSpots();
  return [{ kind: 'person', id: BLOCKER, x: blocker.x, z: blocker.z }];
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
