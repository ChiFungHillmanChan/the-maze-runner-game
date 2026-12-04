import type { Walls } from '../core/grid';
import { segmentClear } from '../core/los';
import { huskOf } from '../people/husks';
import type { HuskView } from './beat';

// The axe on a Husk (beta 15e, spec §8.2: "Hitting a Husk with it = P6. Swinging at NPC_05 (Bram) makes it stop and
// reach out: 'Wood…'"). Which Husk a swing goes to; game/axeSwing offers it and acts on it. Pure.

export const AXE_SWING = {
  /** Metres from you to the Husk's centre. */
  reach: 2.2,
  /** Radians either side of the look: the firebrand's arc (story/beats/fire REPEL_HALF_ARC). */
  halfArc: Math.PI / 3,
  /** Seconds between swings. */
  cooldown: 1,
  /** The Use's priority: above the firebrand's swing (3). */
  priority: 4,
} as const;

/** NPC_05: Bram's Husk, one of the ten (people/husks). */
export const BRAM_HUSK = huskOf('bram');

/** Modes a swing passes over: one following you, one already struck, one reaching out, one driven off by fire. */
const PASSED: ReadonlySet<string> = new Set(['called', 'struck', 'reach', 'flee']);

/**
 * The Husk a swing from `p` (looking along yaw: forward is (sin yaw, -cos yaw)) goes to: of those within AXE_SWING.reach,
 * inside its arc (or on top of you) and on a clear line through `walls`, not passed over, Bram's when he is one of them
 * (he stops and reaches out), else the nearest. Null with none.
 */
export function axeTarget(p: { x: number; z: number; yaw: number }, husks: readonly HuskView[], walls: Walls): HuskView | null {
  const fx = Math.sin(p.yaw), fz = -Math.cos(p.yaw), cos = Math.cos(AXE_SWING.halfArc);
  let best: HuskView | null = null, bestD = Infinity;
  for (const h of husks) {
    if (PASSED.has(h.mode)) continue;
    const dx = h.x - p.x, dz = h.z - p.z, d = Math.hypot(dx, dz);
    if (d > AXE_SWING.reach) continue;
    if (d > 1e-6 && (dx * fx + dz * fz) / d < cos) continue;
    if (!segmentClear(walls, p.x, p.z, h.x, h.z)) continue;
    if (h.id === BRAM_HUSK) return h;
    if (d < bestD) {
      best = h;
      bestD = d;
    }
  }
  return best;
}
