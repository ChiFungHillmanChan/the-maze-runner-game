// Which motion a Husk figure plays (motionDriver.ts's HuskMotion), decided each frame from what the sim and the night say
// of its Husk: the seam between core/husk.ts and the figure. Pure: no three.js, no clock of its own, nothing allocated per
// call. render/husk.ts's HuskMesh asks it once a frame and plays what it says; when it says nothing, the driver runs on
// (a one-shot ends and chains on to its `next` by itself).
//
// What it reads (MotionCue), and where each comes from:
//   mode     the sim's HuskMode (core/husk.ts Husk.mode)
//   hold     seconds left of the sim's spot hold (Husk.hold: CONFIG.HUSK.spotHold as it starts, its mode already 'chase')
//   rising   the figure is not yet all the way out of its burrow: HuskMesh's rise < 1 after emerge(), which nightFlow
//            calls as a Husk comes out (its spawn at NIGHTS.riseAt, or a debug spawn)
//   sinking  the figure sinks at dawn (HuskMesh.sink(), from nightFlow.dawn())
//   caught   its Husk caught the player (nightFlow.step's 'caught', HuskMesh.seize())
//   burning  the story holds its Husk for the trap's burn: from the huskBurns scene's start until the story lets go
//            (StorySystem, nightFlow.burnHusk, HuskMesh.burn); the figure still hides at the first flash (burnHideAt)
//   jumped   the figure was put straight on its Husk this frame (a gap over render/husk.ts's SNAP), not walked there
//
// The rules, the first that matches wins:
//   burning        burn, once as it starts; nothing else while it lasts. Let go of and still about (the story removes
//                  it, so only a reload's leftover), it cuts hard to its mode's state: it was hidden at the flash
//   caught         caught, once; nothing else after (the run fades out on it)
//   sinking        sink, once; nothing else (render/husk.ts gives the figure back to the pool once buried: SINK_BURIED)
//   rising         rise, hard, at RISE_RATE as it starts, so its 2.3 s fit the sim's emerge; nothing else while it rises
//   a hold starts  spot, which chains spot (0.85 s) -> drop (0.35 s) -> chase by itself: the sim's 1.2 s hold. A longer
//                  hold rears that much slower, so it drops as the hold ends; one longer than REAR_MAX (nightFlow's
//                  FIRST_STARE) stands and looks at you first (investigate, stood still), then rears over its last REAR_MAX
//   holding        nothing: the chain runs on
//   a new mode     the mode's state (STATE_FOR), unless the figure is in it already; a hold cut short goes straight there
//   otherwise      nothing while a one-shot runs (it chains on by itself); a loop that is not the mode's (where a chain
//                  left it) goes to the mode's loop. A one-shot is never played again for a mode that stays.
// A jump makes whatever it plays a hard cut; with nothing to play, a loop is cut hard to itself (no blend across a jump).

import { CONFIG } from '../../../config';
import type { HuskMode } from '../../../core/husk';
import { STATES, type MotionState } from './motion';
import { DROP_GAME, SPOT_GAME } from './motionDriver';

/** What a frame tells motionFor about one figure's Husk (see the head of this file for where each comes from). */
export interface MotionCue {
  mode: HuskMode;
  hold: number;
  rising: boolean;
  sinking: boolean;
  caught: boolean;
  burning: boolean;
  jumped: boolean;
}

/** What motionFor keeps of the last frame's cue: the edges it plays on. One per figure, made once (newMemo). */
export interface MotionMemo {
  mode: HuskMode;
  holding: boolean;
  /** In a hold, it stands and looks, and has yet to rear (REAR_MAX). */
  staring: boolean;
  rising: boolean;
  sinking: boolean;
  caught: boolean;
  burning: boolean;
}

/** What to play: HuskMotion.play(state, hard, rate). One per figure, made once, rewritten when motionFor says to play. */
export interface MotionPlay {
  state: MotionState;
  hard: boolean;
  rate: number;
}

/**
 * The motion state each sim mode plays when the mode begins.
 * - The sim's flush is its run to the hide spot at chase speed (core/husk.ts flush()): on all fours, as the chase.
 * - The sim's stunned is its stand at the spot once there, as the player is thrown out (flushOut): the tear (motion
 *   flush), which chains on to the stagger (motion stunned) by itself. The sim chases again after CONFIG.HUSK.flushStun.
 */
export const STATE_FOR: Readonly<Record<HuskMode, MotionState>> = Object.freeze({
  patrol: 'patrol',
  investigate: 'investigate',
  chase: 'chase',
  search: 'search',
  sniff: 'sniff',
  flush: 'chase',
  stunned: 'flush',
  flee: 'flee',
  called: 'investigate', // beta stage 06: following you, an upright walk
  raid: 'investigate',
  struck: 'stunned', // beta 15e: the axe's hit, the stagger itself (no tear first)
  reach: 'caught', // beta 15e: NPC_05 swung at stops and reaches out, the grab's arms out
});

/** The rise's clock rate: its 2.3 s of mockup in the sim's CONFIG.HUSK.emerge (2.0 s), so it stands as the Husk starts to hunt. */
export const RISE_RATE = STATES.rise.dur / CONFIG.HUSK.emerge;

/** The longest a rear is drawn out (s): slower than this it reads as a figure stuck. */
export const REAR_MAX = 3.5;

/** The tear's clock rate: its 1.7 s of mockup in the sim's CONFIG.HUSK.flushStun (1.0 s), so the vines are torn open as the
 *  Husk chases again, not cut off halfway. */
export const FLUSH_RATE = STATES.flush.dur / CONFIG.HUSK.flushStun;

/**
 * Seconds into the dawn sink (played at rate 1) from which the figure is buried: motion.ts's sinkPose takes its sink
 * channel to 1 by here (ss(0.8, 2.8, t)). render/husk.ts sinks the figure over this long and frees it then, so it ends
 * buried and never reaches the sink's chain on to a rise (3.6 s).
 */
export const SINK_BURIED = 2.8;

/** A memo as a figure stands before its first frame: `mode` (a new Husk's patrol), with no edge seen. Allocates: once per figure. */
export function newMemo(mode: HuskMode = 'patrol'): MotionMemo {
  return { mode, holding: false, staring: false, rising: false, sinking: false, caught: false, burning: false };
}

/** A play to write into. Allocates: once per figure. */
export function newPlay(): MotionPlay {
  return { state: 'patrol', hard: false, rate: 1 };
}

// ---- per call
/** `memo` as newMemo(mode) makes it, in place: a figure taken from the pool afresh (HuskMesh.emerge, idle). */
export function resetMemo(memo: MotionMemo, mode: HuskMode = 'patrol'): MotionMemo {
  memo.mode = mode;
  memo.holding = memo.staring = memo.rising = memo.sinking = memo.caught = memo.burning = false;
  return memo;
}

/** A state that runs once and goes on to its `next` (a loop's dur is 0). */
function oneShot(s: MotionState): boolean {
  return STATES[s].dur > 0;
}

/**
 * What the figure, now in `current`, plays this frame for `cue`: true with it written into `out`, false to let the driver
 * run on. `memo` is the last frame's cue, and is rewritten to this one's.
 */
export function motionFor(cue: MotionCue, memo: MotionMemo, current: MotionState, out: MotionPlay): boolean {
  let play: MotionState | null = null, rate = 1;
  const letGo = memo.burning && !cue.burning;
  if (cue.burning) {
    if (!memo.burning) play = 'burn';
  } else if (cue.caught) {
    if (!memo.caught) play = 'caught';
  } else if (cue.sinking) {
    if (!memo.sinking) play = 'sink';
  } else if (cue.rising) {
    if (!memo.rising) { play = 'rise'; rate = RISE_RATE; }
  } else if (cue.hold > 0 && cue.mode === 'chase') {
    const stares = cue.hold > REAR_MAX;
    if (stares) {
      if (!memo.holding && current !== 'investigate') play = 'investigate';
    } else if (!memo.holding || memo.staring) {
      play = 'spot';
      if (cue.hold > CONFIG.HUSK.spotHold) rate = SPOT_GAME / (cue.hold - DROP_GAME);
    }
    memo.staring = stares;
  } else {
    const want = STATE_FOR[cue.mode];
    if (want !== current && (cue.mode !== memo.mode || letGo || (!oneShot(current) && !oneShot(want)))) {
      play = want;
      if (want === 'flush') rate = FLUSH_RATE;
    }
  }
  if (play === null && cue.jumped && !oneShot(current) && !cue.burning && !cue.caught && !cue.sinking) play = current;
  const hard = cue.jumped || play === 'rise' || (letGo && play !== null);
  memo.mode = cue.mode;
  memo.holding = cue.hold > 0;
  memo.rising = cue.rising;
  memo.sinking = cue.sinking;
  memo.caught = cue.caught;
  memo.burning = cue.burning;
  if (play === null) return false;
  out.state = play;
  out.hard = hard;
  out.rate = rate;
  return true;
}
// ---- end of per call
