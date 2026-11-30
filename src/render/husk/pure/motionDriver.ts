// One Husk's motion over time: the approved mockup's driver (its setState and step), pure, with no three.js. It owns
// the figure's stride clock, which advances by the distance moved, so a planted foot never skates. It crossfades
// each state change over STATES[s].blend from the old state's pose; that pose is frozen where it stood when a blend is
// cut by another. One-shots chain on to their `next` when they end, keeping the overshoot, so the chain keeps time
// with the sim at any frame rate. motion.ts holds the maths.
//
// In-game timing (the default) fits spot and drop into the owner's 1.2 s scream pause: SPOT_REMAP and DROP_REMAP map
// the game's seconds onto the mockup's. 'mockup' timing keeps the mockup's own lengths (2.0 + 0.45 s).
//
// Driven by render/husk.ts: one HuskMotion per figure, `figure.pose = motion.packed`, and what to play each frame from
// pure/motionFor.ts, which maps the sim's HuskMode and nightFlow's moments (the rise, the dawn sink, the catch, the burn)
// onto MotionState. The spot -> drop -> chase pause is the sim's CONFIG.HUSK.spotHold, which equals SPOT_GAME + DROP_GAME.

import {
  blendWeight, copyPose, crossfade, cycleLength, huskPose, newPose, packPose, POSE_LEN, STATES,
  type MotionState, type Pose,
} from './motion';

/** A time remap's knots: [game s, mockup s], both rising; linear between them. */
export type Knots = readonly (readonly [number, number])[];

/**
 * Spot in the game: 0.85 s for the mockup's 2.0, from mockup 0.2 s, just before the snap.
 * - Game 0 to 0.27 s (mockup 0.2 to 0.47): the head snap and the little nod after it, at full speed.
 * - Game 0.27 to 0.35 (mockup 0.47 to 0.85): the still beat, cut short. No joint moves in it; only the cracks dim.
 * - Game 0.35 to 0.58 (mockup 0.85 to 1.2): the rear, 1.5 times as fast.
 * - Game 0.58 to 0.85 (mockup 1.2 to 2.0): the scream, 3 times as fast.
 * The first knot ends at the nod's end (0.47), not the snap's (0.4): cut at 0.4, the nod's last 0.07 rad lands in one
 * frame of the quick beat.
 */
export const SPOT_REMAP: Knots = [[0, 0.2], [0.27, 0.47], [0.35, 0.85], [0.58, 1.2], [0.85, 2.0]];
/** Drop in the game: 0.35 s, an even speed-up of the mockup's 0.45. */
export const DROP_REMAP: Knots = [[0, 0], [0.35, 0.45]];
/** How long spot and drop run in the game (s). The sim's scream hold is their sum, 1.2 s. */
export const SPOT_GAME = SPOT_REMAP[SPOT_REMAP.length - 1][0];
export const DROP_GAME = DROP_REMAP[DROP_REMAP.length - 1][0];

/** 'game': spot and drop remapped into the scream pause. 'mockup': the mockup's own timing, as the owner watched it. */
export type Timing = 'game' | 'mockup';

/** Metres of stride per radian turned on the spot, so it steps round (the mockup's vEq = |v| + |w| * 0.45). */
export const TURN_REACH = 0.45;
/** A one-shot ends this close to its length (s): the float dust of summed frame times, so 51 frames of 1/60 s end 0.85 s. */
const END_EPS = 1e-6;
/** One-shots chained in one update at most (the longest chain is two: spot -> drop -> chase). */
const MAX_CHAIN = 8;

// ---- the update path
/** Game seconds t through knots k, in mockup seconds. Past the last knot it runs on at the last stretch's rate. */
export function remapTime(k: Knots, t: number): number {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t < k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]);
  }
  const n = k.length - 1;
  return k[n][1] + (k[n][1] - k[n - 1][1]) * (t - k[n][0]) / (k[n][0] - k[n - 1][0]);
}

/** How long one-shot `state` runs at `rate` in game seconds (0: it loops). */
export function stateLength(state: MotionState, timing: Timing, rate: number): number {
  if (timing === 'game' && state === 'spot') return SPOT_GAME / rate;
  if (timing === 'game' && state === 'drop') return DROP_GAME / rate;
  return STATES[state].dur / rate;
}

/** The mockup's clock for `state` played at `rate`, t game seconds in: the time huskPose takes. */
export function stateClock(state: MotionState, t: number, timing: Timing, rate: number): number {
  const u = t * rate;
  if (timing === 'game' && state === 'spot') return remapTime(SPOT_REMAP, u);
  if (timing === 'game' && state === 'drop') return remapTime(DROP_REMAP, u);
  return u;
}

/**
 * The clock `state`'s tremble runs on, t game seconds in: in the game, the mockup's seconds at the mockup's own rate from
 * where the state's clock starts, so the scream, played about 3 times as fast, still trembles as the mockup's did; with
 * the mockup's timing, the state's own clock.
 */
export function trembleClock(state: MotionState, t: number, timing: Timing, rate: number): number {
  return timing === 'game' ? stateClock(state, 0, timing, rate) + t : stateClock(state, t, timing, rate);
}

/** A finite number or 0. */
function finite(x: number): number { return Number.isFinite(x) ? x : 0; }
// ---- end of the update path

export class HuskMotion {
  /** The figure's own phase (rig.ts idlePhase), so no two figures move in step. */
  readonly seed: number;
  readonly timing: Timing;
  /** The pose update returns: this one object, rewritten every frame. */
  readonly pose: Pose = newPose();
  /** The pose's 20 numbers in POSE_KEYS order (motion.ts P), rewritten at the end of every update: the herd's figure.pose. */
  readonly packed = new Float32Array(POSE_LEN);

  private readonly live: Pose = newPose();
  private readonly fromPose: Pose = newPose();
  private cur: MotionState = 'patrol';
  private time = 0;
  private rate = 1;
  private stride = 0;
  /** The speed of the last update (m/s, turning counted as in update). */
  private speedNow = 0;
  /**
   * The blend: the state it comes from, that state's clock and rate at the cut, the speed it moved at then, whether its
   * pose is frozen, how far in.
   */
  private from: MotionState = 'patrol';
  private fromT = 0;
  private fromRate = 1;
  private fromSpeed = 0;
  private frozen = false;
  private blendT = 0;
  private blendDur = 0;

  /** Starts standing in patrol, its pose already written (play a state hard to start elsewhere). */
  constructor(seed: number, timing: Timing = 'game') {
    this.seed = seed;
    this.timing = timing;
    huskPose(this.cur, 0, 0, 0, seed, this.pose);
    packPose(this.pose, this.packed, 0);
  }

  /** The state it is in. */
  get state(): MotionState { return this.cur; }
  /** Game seconds into the state. */
  get t(): number { return this.time; }
  /** The stride clock, in cycles. */
  get gait(): number { return this.stride; }

  // ---- the update path
  /**
   * Cut to `state`, crossfading over STATES[state].blend from the pose it is in, or at once if `hard`. `rate` runs the
   * state's clock that much faster, its length with it: play('rise', true, 2.3 / 2.0) rises in 2.0 s. The state it
   * chains on to runs at 1.
   */
  play(state: MotionState, hard = false, rate = 1): void {
    this.cut(state, hard, rate, 0);
  }

  /**
   * One frame: dt seconds, the metres the figure moved and the radians it turned in them. Returns this.pose, also
   * written into this.packed.
   */
  update(dt: number, moved: number, turned: number): Pose {
    const d = dt > 0 ? finite(dt) : 0;
    const travel = Math.abs(finite(moved)) + Math.abs(finite(turned)) * TURN_REACH;
    this.time += d;
    this.blendT += d;
    // One-shots end and go on, the overshoot carried into the next.
    for (let i = 0; i < MAX_CHAIN; i++) {
      const len = stateLength(this.cur, this.timing, this.rate), next = STATES[this.cur].next;
      if (len <= 0 || next === null || this.time < len - END_EPS) break;
      this.cut(next, false, 1, Math.max(0, this.time - len));
    }
    const speed = d > 0 ? travel / d : 0;
    this.stride += travel / cycleLength(this.cur, speed);
    huskPose(this.cur, stateClock(this.cur, this.time, this.timing, this.rate), this.stride, speed, this.seed, this.live,
      trembleClock(this.cur, this.time, this.timing, this.rate));
    if (this.blendT < this.blendDur) {
      if (!this.frozen) {
        // In the game the state it leaves keeps the speed it had at the cut: the sim stops a Husk dead as it spots, and
        // posed at the new speed (0) the walk it fades from would stand feet together in that first frame. The mockup's
        // own driver eased its speed and posed both at the live one, which its timing keeps.
        const fromT = this.fromT + this.blendT;
        huskPose(this.from, stateClock(this.from, fromT, this.timing, this.fromRate), this.stride,
          this.timing === 'game' ? this.fromSpeed : speed, this.seed, this.fromPose, trembleClock(this.from, fromT, this.timing, this.fromRate));
      }
      // Both poses are clamped, so their blend is inside POSE_LIMITS too.
      crossfade(this.fromPose, this.live, blendWeight(this.blendT, this.blendDur), this.pose);
    } else copyPose(this.live, this.pose);
    packPose(this.pose, this.packed, 0);
    this.speedNow = speed;
    return this.pose;
  }

  /** The cut, `over` s ago (a one-shot's overshoot; 0 for play). */
  private cut(state: MotionState, hard: boolean, rate: number, over: number): void {
    if (hard || this.blendT - over < this.blendDur) {
      // A hard cut, or a blend cut short: fade from the pose as it stands, frozen.
      copyPose(this.pose, this.fromPose);
      this.frozen = true;
    } else {
      this.frozen = false;
      this.from = this.cur;
      this.fromT = this.time - over;
      this.fromRate = this.rate;
      this.fromSpeed = this.speedNow;
    }
    this.blendT = over;
    this.blendDur = hard ? 0 : STATES[state].blend;
    this.cur = state;
    this.time = over;
    this.rate = rate > 0 && Number.isFinite(rate) ? rate : 1;
  }
  // ---- end of the update path
}
