import { CONFIG } from '../config';
import type { GlowFigure } from '../core/glow';
import { toGrid } from '../core/grid';
import { mapScale, type MapView } from './pen';

// The glow on the maps (spec 7.2): while the roots glow, every Husk shows on the journal map and the corner map as its
// own footprint, at the map's scale, in green. Only once the player carries a map (after the wayfinder trial). The
// corner map redraws them at its tick, so they move there; the journal holds time still.

/** What the maps and the HUD are told of the glow now: its level (0..1), each Husk's figure, and whether a map is carried. */
export interface GlowView {
  level: number;
  marks: readonly GlowFigure[];
  onMap: boolean;
}

/** The HUD's line while the glow lasts. */
export const GLOW_LINE = 'The roots are glowing.';

/** A Husk's footprint at size 1: across, and front to back, in metres. */
export const HUSK_FOOT = { w: 0.8, d: 0.5 } as const;

/** No mark is drawn smaller than this, in CSS px, either way: the whole-grid map's footprints stay seen. */
export const MARK_MIN_PX = 1.5;

/** The glow's green deepened to read on the paper (core/glow's GLOW_GREEN is a light, made for the dark). */
const MARK_INK = 'rgb(46, 160, 30)';

const TAU = Math.PI * 2;

/** One side of a footprint in CSS px: `metres` × size × pxPerCell / CONFIG.CELL, at least MARK_MIN_PX. */
const side = (metres: number, size: number, pxPerCell: number): number => Math.max(MARK_MIN_PX, (metres * size * pxPerCell) / CONFIG.CELL);

/** CSS px: HUSK_FOOT × size × pxPerCell / CONFIG.CELL, each at least MARK_MIN_PX. */
export function markSize(size: number, pxPerCell: number): { w: number; d: number } {
  return { w: side(HUSK_FOOT.w, size, pxPerCell), d: side(HUSK_FOOT.d, size, pxPerCell) };
}

/**
 * Each mark a filled green ellipse at its place, turned by its heading, at globalAlpha v.level; nothing unless level > 0
 * and onMap. `size` is the map canvas's CSS px square and `view` its window; `mini` is the corner map, whose px per cell
 * is size / span (no margin), where the journal's is mapScale. The context is in CSS px (the sketch's dpr transform),
 * and is left as it was found. It makes nothing per mark, as the corner map draws it four times a second.
 */
export function drawGlowMarks(g: CanvasRenderingContext2D, v: GlowView, size: number, view: MapView, mini: boolean): void {
  if (!v.onMap || !(v.level > 0) || v.marks.length === 0) return;
  const cell = mini ? size / view.span : mapScale(size, view);
  const ox = size / 2 - view.cx * cell, oy = size / 2 - view.cy * cell;
  g.save();
  g.globalAlpha = Math.min(1, v.level);
  g.fillStyle = MARK_INK;
  for (const m of v.marks) {
    g.beginPath();
    g.ellipse(
      ox + toGrid(m.x) * cell, oy + toGrid(m.z) * cell,
      side(HUSK_FOOT.w, m.size, cell) / 2, side(HUSK_FOOT.d, m.size, cell) / 2, m.heading, 0, TAU,
    );
    g.fill();
  }
  g.restore();
}
