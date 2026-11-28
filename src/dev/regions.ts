import { luma } from '../render/gfx/tone';

// The measured regions of the maze look page (exhibit.ts's LookRegion): where a world box lands in a frame, and what its
// pixels read. Pure, with no three and no DOM, so the shots tool's page and the tests share it; the page does the
// projecting (Vector3.project) and hands the corners here as normalised device coordinates.

/** A pixel box in a frame: top-down rows, x1 and y1 exclusive. */
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** What a region's pixels read: luma as shots' lumaOf has it (mean and 10th percentile, 0..1), the mean colour (display, 0..1) and the pixel count. */
export interface RegionReading { mean: number; p10: number; rgb: [number, number, number]; px: number }

/** Absorbs the float noise of a projected edge that lies exactly on a pixel line, so it does not take in the next pixel. */
const EDGE_EPS = 1e-6;

const round4 = (x: number): number => Math.round(x * 1e4) / 1e4;

/** The eight corners of the world box `min`..`max`. */
export function boxCorners(
  min: readonly [number, number, number],
  max: readonly [number, number, number],
): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push([x, y, z]);
  return out;
}

/**
 * The pixel box round the corners (normalised device coordinates: x and y -1..1, y up; z as Vector3.project leaves it) that
 * are in front of the eye, clamped to w × h; null when none is, or the box is empty. A corner behind the eye (z > 1, which
 * also takes one past the far plane) is dropped, not clipped: a box that crosses the eye's plane gets a smaller rect than
 * its true one. No region of the maze exhibits crosses it, so none is clipped.
 */
export function rectOf(corners: readonly (readonly [number, number, number])[], w: number, h: number): Rect | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [nx, ny, nz] of corners) {
    if (nz > 1) continue;
    const px = ((nx + 1) / 2) * w;
    const py = ((1 - ny) / 2) * h;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  if (minX === Infinity) return null;
  const x0 = Math.max(0, Math.floor(minX + EDGE_EPS)), x1 = Math.min(w, Math.ceil(maxX - EDGE_EPS));
  const y0 = Math.max(0, Math.floor(minY + EDGE_EPS)), y1 = Math.min(h, Math.ceil(maxY - EDGE_EPS));
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
}

/**
 * Within `r` of a w × h RGBA frame: Rec.709 luma of display values / 255 (as shots' lumaOf), its 10th percentile (lumaOf's
 * rank, ceil(n·p/100) − 1), the mean colour and the pixel count; all to 4 places. `r` is clamped to the frame; no pixels
 * read as zeros with px 0.
 */
export function regionStats(rgba: ArrayLike<number>, w: number, h: number, r: Rect): RegionReading {
  return statsOf(rgba, w, h, r, null);
}

/**
 * regionStats over the ellipse inscribed in `r` (the core's disc, C4): a pixel counts when its centre is inside it or on
 * its rim. The page passes rectOf's rect, already clamped to the frame, so a disc region must lie wholly in the frame
 * (tests/dev/huskExhibits.test.ts pins that every region does): one cut by the frame's edge would read the clamped rect's ellipse.
 */
export function discStats(rgba: ArrayLike<number>, w: number, h: number, r: Rect): RegionReading {
  return statsOf(rgba, w, h, r, { cx: (r.x0 + r.x1) / 2, cy: (r.y0 + r.y1) / 2, rx: (r.x1 - r.x0) / 2, ry: (r.y1 - r.y0) / 2 });
}

/** A region's pixels in `r` as the page reads them: by its disc when it has `disc` (discStats), else its whole rect (regionStats). */
export function readRegion(region: { readonly disc?: true }, rgba: ArrayLike<number>, w: number, h: number, r: Rect): RegionReading {
  return region.disc ? discStats(rgba, w, h, r) : regionStats(rgba, w, h, r);
}

/** The reading of the pixels of `r` (clamped to the frame) whose centres are in `disc`, or all of them without one. */
function statsOf(
  rgba: ArrayLike<number>, w: number, h: number, r: Rect, disc: { cx: number; cy: number; rx: number; ry: number } | null,
): RegionReading {
  const x0 = Math.max(0, r.x0), y0 = Math.max(0, r.y0), x1 = Math.min(w, r.x1), y1 = Math.min(h, r.y1);
  const most = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const none: RegionReading = { mean: 0, p10: 0, rgb: [0, 0, 0], px: 0 };
  if (most === 0) return none;
  const values = new Float64Array(most);
  let sum = 0, sr = 0, sg = 0, sb = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (disc) {
        const u = (x + 0.5 - disc.cx) / disc.rx, v = (y + 0.5 - disc.cy) / disc.ry;
        if (u * u + v * v > 1) continue;
      }
      const i = 4 * (y * w + x);
      const red = rgba[i], green = rgba[i + 1], blue = rgba[i + 2];
      const l = luma([red, green, blue]) / 255;
      values[n++] = l;
      sum += l;
      sr += red;
      sg += green;
      sb += blue;
    }
  }
  if (n === 0) return none;
  const read = values.subarray(0, n).sort();
  const p10 = read[Math.max(0, Math.ceil((n * 10) / 100) - 1)];
  return {
    mean: round4(sum / n),
    p10: round4(p10),
    rgb: [round4(sr / n / 255), round4(sg / n / 255), round4(sb / n / 255)],
    px: n,
  };
}
