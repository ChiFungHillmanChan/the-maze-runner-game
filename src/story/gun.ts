import { CONFIG } from '../config';
import { npcDef, type NpcId } from '../people/cast';
import { ownerOf } from '../people/husks';

// The gun at the exit (stage 6, spec 8): twenty bullets, and what a shot can hit. Pure. The aim is a ray from the eye
// along the look (or through the ring of a camera behind you: rayFrom); what it meets first, within range, is what the crosshair names and a shot hits.

/** The bullets the gun holds: one for each Husk. */
export const GUN_BULLETS = 20;
/** How far a shot carries, in metres. */
export const GUN_RANGE = 20;
/** Radians of pitch a shot adds: the muzzle kicks up a little. */
export const GUN_RECOIL = 0.03;
/** A Husk's body as a shot meets it, at size 1 (each one's is times its HUSK_LOOKS size): an upright cylinder, in metres. */
export const HUSK_R = 0.35, HUSK_H = 1.9;
/** A person's body as a shot meets it: an upright cylinder, in metres. */
export const PERSON_R = 0.3, PERSON_H = 1.75;

/** Something a shot can hit: a Husk standing at the exit, or one of the people behind you. */
export type ShotTarget =
  | { kind: 'husk'; id: number; x: number; z: number; size: number }
  | { kind: 'person'; id: NpcId; x: number; z: number };

/** A ray from (x, y, z) along the unit direction (dx, dy, dz). */
export interface Ray { x: number; y: number; z: number; dx: number; dy: number; dz: number }

/** From the eye at (x, eye, z) along yaw (0 faces -z) and pitch (up is +): dir (sin y·cos p, sin p, -cos y·cos p). */
export function aimRay(x: number, z: number, yaw: number, pitch: number, eye: number = CONFIG.PLAYER.eye): Ray {
  const cp = Math.cos(pitch);
  return { x, y: eye, z, dx: Math.sin(yaw) * cp, dy: Math.sin(pitch), dz: -Math.cos(yaw) * cp };
}

/** `ray` from where it comes level with (x, z): what lies between a camera behind you and yourself is not aimed at. */
export function rayFrom(ray: Ray, x: number, z: number): Ray {
  const flat = ray.dx * ray.dx + ray.dz * ray.dz;
  const t = flat < 1e-12 ? 0 : Math.max(0, ((x - ray.x) * ray.dx + (z - ray.z) * ray.dz) / flat);
  return { ...ray, x: ray.x + t * ray.dx, y: ray.y + t * ray.dy, z: ray.z + t * ray.dz };
}

/** A target's cylinder: its radius and height. */
function body(t: ShotTarget): { r: number; h: number } {
  return t.kind === 'husk' ? { r: HUSK_R * t.size, h: HUSK_H * t.size } : { r: PERSON_R, h: PERSON_H };
}

/**
 * The metres along `ray` at which it enters the upright cylinder of radius r and height h standing at (cx, cz), with
 * its height there in [0, h]: the nearer crossing of the circle if that is on the body, else the farther; null for none.
 */
function hitAt(ray: Ray, cx: number, cz: number, r: number, h: number): number | null {
  const ox = ray.x - cx, oz = ray.z - cz;
  const a = ray.dx * ray.dx + ray.dz * ray.dz;
  if (a < 1e-12) return null; // straight up or down: it never crosses the circle
  const b = 2 * (ox * ray.dx + oz * ray.dz);
  const c = ox * ox + oz * oz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  for (const t of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) {
    if (t < 0) continue;
    const y = ray.y + t * ray.dy;
    if (y >= 0 && y <= h) return t;
  }
  return null;
}

/** The nearest upright cylinder the ray enters within `range` with its height at that point in [0, h]; null for none. */
export function aimAt(ray: Ray, targets: readonly ShotTarget[], range: number = GUN_RANGE): ShotTarget | null {
  let best: ShotTarget | null = null, bestT = Infinity;
  for (const tg of targets) {
    const { r, h } = body(tg);
    const t = hitAt(ray, tg.x, tg.z, r, h);
    if (t !== null && t <= range && t < bestT) {
      best = tg;
      bestT = t;
    }
  }
  return best;
}

/** "Cass's Husk", "Your own Husk", 'A Husk' (no owner), a person's name, or '' for null. */
export function aimLabel(t: ShotTarget | null): string {
  if (t === null) return '';
  if (t.kind === 'person') return npcDef(t.id).name;
  const owner = ownerOf(t.id);
  if (owner === null) return 'A Husk';
  if (owner === 'you') return 'Your own Husk';
  return `${npcDef(owner).name}'s Husk`;
}
