import { CONFIG } from '../config';
import { N } from './grid';

// The strokes a player pens on the journal map. Pure model: the pen UI draws them, save.ts stores them.

/** One stroke: flat [x0, y0, x1, y1, ...] in grid units (the map's toGrid space, 0..N), rounded to 0.01. */
export type Stroke = number[];

const clampRound = (v: number): number => Math.round(Math.min(N, Math.max(0, v)) * 100) / 100;

/** Begins a stroke at (x, y), pushes it onto `strokes` and returns it; null once there are maxStrokes. */
export function startStroke(strokes: Stroke[], x: number, y: number): Stroke | null {
  if (strokes.length >= CONFIG.MARKS.maxStrokes) return null;
  const s: Stroke = [clampRound(x), clampRound(y)];
  strokes.push(s);
  return s;
}

/** Appends (x, y) unless it is closer than minStep to the last point or the stroke is full. True when it grew. */
export function extendStroke(s: Stroke, x: number, y: number): boolean {
  if (s.length >= CONFIG.MARKS.maxPoints * 2) return false;
  const px = clampRound(x);
  const py = clampRound(y);
  if (Math.hypot(px - s[s.length - 2], py - s[s.length - 1]) < CONFIG.MARKS.minStep) return false;
  s.push(px, py);
  return true;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function touches(s: Stroke, x: number, y: number, r: number): boolean {
  if (s.length === 2) return Math.hypot(x - s[0], y - s[1]) <= r;
  for (let i = 0; i + 3 < s.length; i += 2) {
    if (distToSegment(x, y, s[i], s[i + 1], s[i + 2], s[i + 3]) <= r) return true;
  }
  return false;
}

/** A new array without every stroke that passes within `radius` grid units of (x, y). */
export function eraseAt(strokes: Stroke[], x: number, y: number, radius: number = CONFIG.MARKS.eraseRadius): Stroke[] {
  return strokes.filter((s) => !touches(s, x, y, radius));
}
