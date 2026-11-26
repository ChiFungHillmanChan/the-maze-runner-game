import { CONFIG } from '../config';
import type { Phase } from '../core/clock';
import { worldToCell } from '../core/grid';
import { isYard } from '../core/sectors';
import { COURSE } from './runnerPlaces';

// The runner test's rules (spec §7 beat 5): Mara's course along the south wall, timed from the start line, between each
// pair of posts and into the east wall at a sprint. Pure: the game feeds the player's position each step (game/runner).

const T = CONFIG.RUNNER_TEST;
/** A player within this many metres of COURSE.wallX is at the east wall. */
export const AT_WALL = 0.05;
/**
 * A step at the wall that takes the player no further east than this is held against it. A sprint's last free step, or
 * the part step that meets the wall, always lands at the wall a step before its slam, so only a held step can say the
 * player arrived without one.
 */
const HELD = 1e-3;

/** Whether the post offers the test: from RUNNER_TEST.day, by day. */
export function testOpen(day: number, phase: Phase): boolean {
  return day >= T.day && phase === 'day';
}

/**
 * Watches the player for a sprint slam: a sprinting step that moves under `slamShare` of a sprint's step, right after a
 * sprinting step that moved at least that share. So a sprint met by a wall slams whatever part of a frame it meets it
 * in, while walking into a wall, sliding along one, or setting off at a sprint from against one does not. A step with
 * dt 0 is skipped.
 */
export class SlamWatch {
  private last: { x: number; z: number } | null = null;
  /** The last step was a sprint that moved freely. */
  private free = false;

  /** Feeds one step's end position; true when that step was a slam. */
  step(x: number, z: number, sprinting: boolean, dt: number): boolean {
    if (dt <= 0) return false;
    const from = this.last;
    this.last = { x, z };
    if (!sprinting || !from) {
      this.free = false;
      return false;
    }
    const share = Math.hypot(x - from.x, z - from.z) / (CONFIG.PLAYER.sprint * dt);
    const slam = this.free && share < T.slamShare;
    this.free = share >= T.slamShare;
    return slam;
  }

  /** Forgets the last step, as after a jump in the player's position. */
  reset(): void {
    this.last = null;
    this.free = false;
  }
}

export type FailReason = 'slow' | 'flag' | 'strayed' | 'dropped';

export type TestEvent =
  | { kind: 'go' }
  | { kind: 'flag'; n: number }
  | { kind: 'wallWalking' }
  | { kind: 'pass'; seconds: number }
  | { kind: 'fail'; reason: FailReason; seconds: number; flag?: number };

/**
 * One go at the test, from the moment it is armed. It waits for the player to cross the start line (`go`) and drops if
 * they have not within `armFor` s; from then the clock runs. Each pair of posts (`flag`, n from 1) must be passed within
 * `halfWidth` of the line, and the run ends in a pass with a slam into the east wall once all three are, or in a fail
 * that names what was missing. Arriving at the wall without a slam says so once (`wallWalking`), and the clock runs on.
 */
export class TestRun {
  private _seconds = 0;
  private _flags = 0;
  private _started = false;
  private _over = false;
  private armedFor = 0;
  private lastX = 0;
  private lastZ = 0;
  private toldWall = false;

  /** Seconds on the clock since the start line. */
  get seconds(): number { return this._seconds; }
  /** Pairs of posts passed. */
  get flags(): number { return this._flags; }
  get started(): boolean { return this._started; }
  get over(): boolean { return this._over; }

  /**
   * Feeds one step's end position, whether that step was a slam (SlamWatch) and its dt; returns what it brought. A step
   * with dt 0 is skipped, as SlamWatch skips it: it moved nobody, so it is neither a held step at the wall nor a stop.
   */
  step(x: number, z: number, slam: boolean, dt: number): TestEvent | null {
    if (this._over || dt <= 0) return null;
    if (!this._started) {
      if (x >= COURSE.startX) {
        this._started = true;
        this.lastX = x;
        this.lastZ = z;
        return { kind: 'go' };
      }
      this.armedFor += dt;
      return this.armedFor > T.armFor ? this.fail('dropped') : null;
    }

    this._seconds += dt;
    const fromX = this.lastX, fromZ = this.lastZ;
    this.lastX = x;
    this.lastZ = z;
    const cell = worldToCell(x, z);
    const inYard = cell >= 0 && isYard(cell);
    if (Math.abs(z - COURSE.line) > T.stray || x < COURSE.startX - T.stray || !inYard) return this.fail('strayed');

    let passed: TestEvent | null = null;
    while (this._flags < COURSE.flags.length && fromX < COURSE.flags[this._flags] && x >= COURSE.flags[this._flags]) {
      const fx = COURSE.flags[this._flags];
      const atZ = fromZ + ((z - fromZ) * (fx - fromX)) / (x - fromX);
      const n = this._flags + 1;
      if (Math.abs(atZ - COURSE.line) > T.halfWidth) return this.fail('flag', n);
      this._flags = n;
      passed = { kind: 'flag', n };
    }

    if (this._seconds > T.limit) return this.fail('slow');
    if (x >= COURSE.wallX - AT_WALL) {
      if (slam && this._flags === COURSE.flags.length) {
        this._over = true;
        return { kind: 'pass', seconds: this._seconds };
      }
      if (!slam && !this.toldWall && x - fromX <= HELD) {
        this.toldWall = true;
        return { kind: 'wallWalking' };
      }
    }
    return passed;
  }

  /** Ends the run where it stands, as a clock jump or the end of the day does. */
  drop(): TestEvent {
    return this.fail('dropped');
  }

  private fail(reason: FailReason, flag?: number): TestEvent {
    this._over = true;
    const seconds = this._seconds;
    return flag === undefined ? { kind: 'fail', reason, seconds } : { kind: 'fail', reason, seconds, flag };
  }
}
