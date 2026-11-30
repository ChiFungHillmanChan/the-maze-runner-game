import type { TimePoint } from './clock';
import { rngFor } from './rng';

/**
 * When the roots glow (spec 7.2): on about one night in four, once in that night, every Husk shows in green for 45 s.
 * The start is a whole second between t 15 and t 100 of the night, so the glow always comes after the Husks have risen
 * (NIGHTS.riseAt + HUSK.emerge) and ends before dawn. It fades in over 2 s and out over the last 3 s; the roots pulse
 * at 0.5 Hz under it. Nothing here is saved: the nights come from the seed and the clock alone.
 */
export const GLOW = { chance: 0.25, seconds: 45, fadeIn: 2, fadeOut: 3, earliest: 15, latest: 100, pulseHz: 0.5 } as const;

export const GLOW_GREEN = 0x7dff5a;

/** One Husk as the glow draws it and the map marks it: where, which way, how big (1 is the rest figure). */
export interface GlowFigure { x: number; z: number; heading: number; size: number }

/** The night-phase t the glow starts on `day`'s night, or null for none: rngFor(seed, 'glow', day). */
export function glowStart(seed: number, day: number): number | null {
  if (!Number.isInteger(day) || day < 1) return null;
  const r = rngFor(seed, 'glow', day);
  return r.next() < GLOW.chance ? GLOW.earliest + r.int(GLOW.latest - GLOW.earliest + 1) : null;
}

/** 0..1: 0 outside a glow; up over fadeIn, 1, down over the last fadeOut. */
export function glowLevel(seed: number, tp: TimePoint): number {
  if (tp.phase !== 'night') return 0;
  const start = glowStart(seed, tp.day);
  if (start === null) return 0;
  const s = tp.t - start;
  if (s < 0 || s >= GLOW.seconds) return 0;
  if (s < GLOW.fadeIn) return s / GLOW.fadeIn;
  if (s > GLOW.seconds - GLOW.fadeOut) return (GLOW.seconds - s) / GLOW.fadeOut;
  return 1;
}

/** The roots' pulse: level × (0.6 + 0.4 sin(2π · pulseHz · seconds)). */
export function rootPulse(level: number, seconds: number): number {
  return level * (0.6 + 0.4 * Math.sin(2 * Math.PI * GLOW.pulseHz * seconds));
}
