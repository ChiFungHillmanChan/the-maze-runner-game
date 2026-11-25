import { CONFIG } from '../config';
import { N } from '../core/grid';
import { eraseAt, extendStroke, startStroke, type Stroke } from '../core/mapMarks';

// The journal map's pen, without the DOM: where a point on the map canvas falls in the maze, and what each press,
// drag and tool button does to the marks. The journal feeds it pointer events and draws what it holds.

/** Map margin around the grid, in CSS px. */
export const PAD = 16;

/** Map canvas CSS px to grid units (0..N across the grid), for a map `size` px square. */
export function canvasToGrid(px: number, py: number, size: number): { x: number; y: number } {
  const cell = (size - 2 * PAD) / N;
  return { x: (px - PAD) / cell, y: (py - PAD) / cell };
}

/** Grid units to map canvas CSS px: the inverse of canvasToGrid. */
export function gridToCanvas(x: number, y: number, size: number): { x: number; y: number } {
  const cell = (size - 2 * PAD) / N;
  return { x: PAD + x * cell, y: PAD + y * cell };
}

export type PenTool = 'pen' | 'eraser';

/** How a pen session ended: the Done button, M, or Esc (which leaves the pointer free, so the run pauses). */
export type PenDone = 'button' | 'key' | 'esc';

/**
 * What ending a pen session does: Done and M close the journal and take the run back (the pointer lock, or in touch
 * mode engagement), straight back to the maze; Esc only leaves draw mode, and the run lands on its pause menu.
 */
export function penExit(how: PenDone): { closeJournal: boolean; relock: boolean } {
  const back = how !== 'esc';
  return { closeJournal: back, relock: back };
}

/** The marks and the tool in hand. Points are in grid units; times are ms on one clock. */
export class PenState {
  tool: PenTool = 'pen';
  strokes: Stroke[] = [];
  /** When Clear was first tapped; -Infinity while it is not armed. */
  clearArmedAt = -Infinity;
  /** The stroke the pen is laying down, or null. */
  private stroke: Stroke | null = null;
  /** The eraser is pressed. */
  private erasing = false;
  /** This eraser press has rubbed something out. */
  private erased = false;

  /** A press at (x, y): the pen starts a stroke (a dot until it moves), the eraser rubs out what it touches. */
  down(x: number, y: number, now: number): void {
    this.up();
    if (this.clearArmed(now)) this.clearArmedAt = -Infinity; // drawing between the two taps cancels the Clear
    if (this.tool === 'pen') this.stroke = startStroke(this.strokes, x, y);
    else {
      this.erasing = true;
      this.rubOut(x, y);
    }
  }

  /** The press moved to (x, y). Nothing happens with nothing pressed, or past a limit. */
  move(x: number, y: number): void {
    if (this.stroke) extendStroke(this.stroke, x, y);
    else if (this.erasing) this.rubOut(x, y);
  }

  /** The press ended. True when it finished a stroke or rubbed one out, so the marks should be saved. */
  up(): boolean {
    const changed = this.stroke !== null || this.erased;
    this.stroke = null;
    this.erasing = this.erased = false;
    return changed;
  }

  /** Removes the last stroke. True when there was one. */
  undo(): boolean {
    this.up();
    return this.strokes.pop() !== undefined;
  }

  /** The first tap arms Clear; a second within CONFIG.MARKS.clearWindowMs wipes every stroke and returns true. */
  clear(now: number): boolean {
    if (!this.clearArmed(now)) {
      this.clearArmedAt = now;
      return false;
    }
    this.up();
    this.strokes = [];
    this.clearArmedAt = -Infinity;
    return true;
  }

  /** Whether a tap of Clear at `now` would wipe the marks. */
  clearArmed(now: number): boolean {
    return now - this.clearArmedAt < CONFIG.MARKS.clearWindowMs;
  }

  private rubOut(x: number, y: number): void {
    const left = eraseAt(this.strokes, x, y);
    if (left.length === this.strokes.length) return;
    this.strokes = left;
    this.erased = true;
  }
}
