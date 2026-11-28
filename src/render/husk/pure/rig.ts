// The Husk's idle layer, as numbers: the mockup's HuskFig.update, each figure on its own clock. Pure (no three, no DOM, no
// clock of its own: the caller hands in the time), so the rig's tests and the shader's uniforms read the same lines.
// Radians. The arms swing about z (outward is today's sign, H3), the sway leans the whole body, the head nods and turns.

export interface Idle {
  /** Each arm's swing, added to its rest angle (SPLAY outward). */
  armL: number;
  armR: number;
  /** Both arms' share of outward spread, on top of SPLAY. */
  splay: number;
  /** The body's lean about x and z. */
  swayX: number;
  swayZ: number;
  /** The head's nod about x, and its small sharp turn about z. */
  headX: number;
  headZ: number;
}

/** Today's arm.rotation.z, each arm outward (H3). The mockup's 0.04 base of uSway.z is this: its idle layer adds only the wobble. */
export const SPLAY = 0.08;

/** What an exhibit holds a still figure at: the pulse's mean, and a clock. */
export const EXHIBIT_PULSE = 0.82, EXHIBIT_CLOCK = 1.7;

/** Figure i's phase, fixed: ((i · 0.618034) mod 1) · 10. The golden ratio spreads any run of figures round the clock. */
export function idlePhase(i: number): number {
  const x = i * 0.618034;
  return (x - Math.floor(x)) * 10;
}

/**
 * The idle layer at time `t` (seconds) for a figure of phase `phase`, written into `out`, which is returned. The head holds
 * still, then turns sharply: jerk saturates at ±1 once |sin(0.37 t + phase)| passes a third.
 */
export function idleLayer(t: number, phase: number, out: Idle): Idle {
  const ph = phase;
  out.armL = 0.05 * Math.sin(0.7 * t + ph) + 0.02 * Math.sin(2.3 * t + ph);
  out.armR = 0.05 * Math.sin(0.7 * t + ph + 1.7) + 0.02 * Math.sin(1.9 * t + ph);
  out.splay = 0.02 * Math.sin(0.5 * t + ph);
  out.swayX = 0.035 * Math.sin(0.43 * t + ph);
  out.swayZ = 0.02 * Math.sin(0.31 * t + ph + 1);
  out.headX = 0.06 * Math.sin(0.29 * t + ph);
  const tw = Math.sin(0.37 * t + ph);
  out.headZ = 0.12 * Math.sign(tw) * Math.min(1, Math.abs(tw) * 3);
  return out;
}
