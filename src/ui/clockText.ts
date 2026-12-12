import { CONFIG } from '../config';
import { PHASE_LENGTH, type Phase } from '../core/clock';

/** The clock chip's countdown line, and whether it shows in the warning colour. */
export interface Countdown {
  text: string;
  warn: boolean;
}

/** Whole seconds as `M:SS`. */
export const mss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * The line under the day on the clock chip (spec §5.4), from how far through its phase the clock is:
 * - by day, "Dusk in M:SS";
 * - at dusk, "Gates close in M:SS" until the gates start to close (the last GATE_CLOSE s), then "Gates closing";
 * - by night, "Dawn in M:SS";
 * - at dawn, "Gates opening".
 * Dusk's lines are warnings. Seconds round up, so the line reads 0:01 until the moment itself. Null while the story
 * holds the night (`clockHeld`, the final run), when no dawn is coming to count down to.
 */
export function countdownText(phase: Phase, phaseProgress: number, clockHeld = false): Countdown | null {
  if (clockHeld) return null;
  if (phase === 'dawn') return { text: 'Gates opening', warn: false };
  const p = Math.min(1, Math.max(0, phaseProgress));
  let left = (1 - p) * PHASE_LENGTH[phase];
  if (phase === 'dusk') left -= CONFIG.GATE_CLOSE;
  // A hair under, so a progress that is a whole second in floating point (410/600) is not read as the next one up.
  const s = Math.max(0, Math.ceil(left - 1e-6));
  if (phase === 'dusk') return s > 0 ? { text: `Gates close in ${mss(s)}`, warn: true } : { text: 'Gates closing', warn: true };
  return { text: phase === 'day' ? `Dusk in ${mss(s)}` : `Dawn in ${mss(s)}`, warn: false };
}
