import type { TimePoint } from '../core/clock';
import { gatesShutIn } from '../story/sites';
import { dayLabel, hudDay } from './hud';

// The board's heading (spec 9.8), over the duty board (ui/dutyBoard, beta stage 04), which took the plain mission
// board's place in its shell: the day the HUD shows, and the gates. The missions themselves are on the journal's
// Missions tab (story/missionBoard).

/** Whole seconds, rounded up, as `M:SS`. */
const mss = (seconds: number): string => {
  const s = Math.max(0, Math.ceil(seconds - 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * The board's heading: the day the HUD shows, and the gates. `Day 12 · gates close in 7:20` by day and at dusk until
 * they start to close, then `gates closing`; `gates shut` by night, and `gates opening` at dawn, which reads as the
 * coming day (hudDay).
 */
export function boardHeading(tp: TimePoint): string {
  const day = dayLabel(hudDay(tp));
  if (tp.phase === 'night') return `${day} · gates shut`;
  if (tp.phase === 'dawn') return `${day} · gates opening`;
  const left = gatesShutIn(tp);
  return left > 0 ? `${day} · gates close in ${mss(left)}` : `${day} · gates closing`;
}
