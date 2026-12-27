import { CONFIG } from '../config';
import { edgeCenter } from '../core/grid';
import type { Layout } from '../core/layout';

// TODO 2a by hand (beta 15d, spec §5.1 day 2: "Open and close the north gate 5 times."): a wheel beside the north gate,
// in the Yard, turned by day. Each Use sends the gate the other way; it takes GATE_TURN s to swing all the way, and the
// wheel answers again only then (settled), so every turn counts. Shut and then open again is one of the five. The hand's pose goes on the world (BaseMaze.northHand),
// which the timeline's gatePoseOf, the walls, the render and the collision read. By night the clock has the gates: the
// wheel is not offered and the hand lets go. Pure.

/** Seconds the wheel takes to swing the gate all the way, shut or open. */
export const GATE_TURN = 1.6;
/** The times the gate is shut and opened again by hand that day 2's line asks for. */
export const GATE_PAIRS = 5;
/** How near (m) the wheel you can turn it, and the guide says `here` (game/guideCoach): the two are one distance. */
export const WHEEL_REACH = 1.8;
/** Where the wheel stands: by the gate's east post, this far in from the gate, in the Yard. */
const WHEEL_ALONG = CONFIG.CELL / 2 - 0.6;
const WHEEL_IN = 0.8;

export interface NorthGate {
  /** 0 open, 1 shut. */
  hand: number;
  /** Where the hand is swinging it to. */
  target: 0 | 1;
  /** Shut all the way since it was last all the way open. */
  shut: boolean;
  /** Times shut and opened again, this day. */
  pairs: number;
  /** The day these are for. */
  day: number;
}

export const newNorthGate = (): NorthGate => ({ hand: 0, target: 0, shut: false, pairs: 0, day: -1 });

/** The wheel's spot and its facing (toward the gate, north), fixed for the world. */
export function wheelSpot(layout: Pick<Layout, 'base'>): { x: number; z: number; yaw: number } {
  const c = edgeCenter(layout.base.gateEdges.N);
  return { x: c.x + WHEEL_ALONG, z: c.z + WHEEL_IN, yaw: 0 };
}

/** Whether the gate stands still, all the way open or shut: the wheel takes no turn while it swings. */
export const settled = (g: NorthGate): boolean => g.hand === g.target;

/** A Use on the wheel: the gate swings the other way (back, if it was swinging). */
export function turnWheel(g: NorthGate): void {
  g.target = g.target === 1 ? 0 : 1;
}

/**
 * The hand swings `dt` s toward its target on day `day` (a new day starts the count afresh); `byDay` false (dusk, the
 * night) lets the gate go back open to the clock. True on the step a pair is finished: open again after shut.
 */
export function stepGate(g: NorthGate, dt: number, day: number, byDay: boolean): boolean {
  if (day !== g.day) {
    g.day = day;
    g.pairs = 0;
    g.shut = false;
  }
  if (!byDay) g.target = 0;
  const step = dt / GATE_TURN;
  g.hand = g.target === 1 ? Math.min(1, g.hand + step) : Math.max(0, g.hand - step);
  if (g.hand >= 1) g.shut = true;
  if (g.hand <= 0 && g.shut) {
    g.shut = false;
    if (byDay) {
      g.pairs++;
      return true;
    }
  }
  return false;
}
