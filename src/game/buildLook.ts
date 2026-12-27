import { SHELTER, footprint, roomAt } from '../core/baseLayout';
import type { TimePoint } from '../core/clock';
import { worldToCell } from '../core/grid';
import { isYard } from '../core/sectors';
import { absOf, buildTime, ctOf } from '../story/devlog';
import { gateLines } from '../story/sites';
import type { InputFrame } from './input';

// The first build (design 2026-12-26, Design 3): at 21:00 on day 1 the walls move for the first time, and more than a
// quarter of the players tested were looking at a page, a person or their own floor. The view turns to the nearest gate
// and the walls round it (from your room, out of its open front). It stays the player's: a step, a look or an orbit of
// theirs ends it. With a page up it waits, for as long as the walls still move. Pure over the player's look.

/** Seconds the turn takes. */
export const TURN_SECS = 1.6;
/** Real seconds after the build begins that a turn may still start: the walls move for ten. */
export const LATE_SECS = 6;
/** The eye rises to this pitch, radians: over the gate, to the tops. */
const PITCH = 0.12;

const ROOM = footprint(SHELTER);
/** The gate to look at from (x, z): the north one from your room; null out of the base or inside a house. */
function gateFrom(x: number, z: number): { x: number; z: number } | null {
  const cell = worldToCell(x, z);
  if (cell < 0 || !isYard(cell) || roomAt(x, z) >= 0) return null;
  const gates = gateLines(), far = (g: { x: number; z: number }): number => Math.hypot(g.x - x, g.z - z);
  if (x >= ROOM.minX && x <= ROOM.maxX && z >= ROOM.minZ && z <= ROOM.maxZ) return gates.find((g) => g.gate === 'N')!;
  return gates.reduce((a, b) => (far(b) < far(a) ? b : a));
}

const smooth = (u: number): number => u * u * (3 - 2 * u);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class BuildLook {
  private prev: number | null = null;
  /** Seconds a turn may still wait for a free view, or null: none is due. */
  private due: number | null = null;
  private turn: { t: number; yaw: number; by: number; pitch: number } | null = null;

  /**
   * One step at `tp`, `dt` real seconds long. `free`: nothing hides the world and the player has the view. `jumped`: the
   * clock did not walk here (a sleep, a load), so no build is seen to begin.
   */
  step(tp: TimePoint, dt: number, input: InputFrame, player: { x: number; z: number; yaw: number; pitch: number }, free: boolean, jumped: boolean): void {
    const now = absOf(tp.day, ctOf(tp)), first = buildTime(1, 1), from = this.prev;
    this.prev = now;
    if (jumped) this.due = this.turn = null;
    else if (from !== null && from < first && now >= first) this.due = LATE_SECS;
    if (this.due === null && this.turn === null) return;
    const theirs = input.forward !== 0 || input.strafe !== 0 || input.lookDX !== 0 || input.lookDY !== 0;
    if (input.orbitHeld === true || (theirs && free)) {
      this.due = this.turn = null;
      return;
    }
    if (this.due !== null) {
      this.due -= dt;
      if (this.due <= 0) this.due = null;
      else if (free) {
        const g = gateFrom(player.x, player.z);
        this.turn = g && { t: 0, yaw: player.yaw, by: wrap(Math.atan2(g.x - player.x, -(g.z - player.z)) - player.yaw), pitch: player.pitch };
        this.due = null;
      }
    }
    if (this.turn === null || !free) return;
    const l = this.turn;
    l.t = Math.min(l.t + dt, TURN_SECS);
    const u = smooth(l.t / TURN_SECS);
    player.yaw = l.yaw + l.by * u;
    player.pitch = l.pitch + (PITCH - l.pitch) * u;
    if (l.t >= TURN_SECS) this.turn = null;
  }
}
