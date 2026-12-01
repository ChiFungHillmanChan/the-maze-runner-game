import type { HuskMode } from '../core/husk';

// Calling a name (beta spec §7.6, §17.8): hold Call near a Husk, a ring of the names you have learned, the look (or the
// finger) picks one, release calls it. Pure: which Husk hears, where each name sits on the ring, and which the look picks.

/** Metres within which a Husk hears its name called (§7.6). */
export const CALL_RANGE = 12;
/** Metres past which a Husk being called is out of earshot and the ring closes with no call. */
export const CALL_LOST = CALL_RANGE * 1.5;
/** Pixels of look travel (or of finger from the ring's centre) before a name is picked: less picks none. */
export const RING_DEAD = 28;
/** Look travel is kept within this many pixels of the centre, so a turn back picks the other side at once. */
export const RING_HOLD = 120;

/** A Husk as calling sees it. */
export interface CallHusk {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly mode: HuskMode;
}

/** The Husk a call reaches from (px, pz): the nearest within CALL_RANGE not following you already; null for none. */
export function callTarget(husks: readonly CallHusk[], px: number, pz: number): number | null {
  let best: number | null = null, bestD = CALL_RANGE;
  for (const h of husks) {
    if (h.mode === 'called') continue;
    const d = Math.hypot(h.x - px, h.z - pz);
    if (d <= bestD) {
      best = h.id;
      bestD = d;
    }
  }
  return best;
}

/** Name `i` of `n`'s place on the ring: radians clockwise from the top (the oldest is at the top). */
export function ringAngle(i: number, n: number): number {
  return n > 0 ? (2 * Math.PI * i) / n : 0;
}

/**
 * The name the look picks, of `n` on the ring, from its travel (dx right, dy down, in pixels): the one whose place is
 * nearest the direction travelled; null within RING_DEAD of the centre, or with no names.
 */
export function ringPick(n: number, dx: number, dy: number): number | null {
  if (n <= 0 || Math.hypot(dx, dy) < RING_DEAD) return null;
  const a = Math.atan2(dx, -dy); // clockwise from up
  const step = (2 * Math.PI) / n;
  return ((Math.round(a / step) % n) + n) % n;
}

/** Look travel summed and held within RING_HOLD of the centre: the ring's pointer. */
export function steer(at: { x: number; y: number }, dx: number, dy: number): void {
  at.x += dx;
  at.y += dy;
  const d = Math.hypot(at.x, at.y);
  if (d > RING_HOLD) {
    at.x *= RING_HOLD / d;
    at.y *= RING_HOLD / d;
  }
}
