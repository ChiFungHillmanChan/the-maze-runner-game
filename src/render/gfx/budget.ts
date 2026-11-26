// The pixel budget: how many pixels a frame may draw, which caps the renderer's pixel ratio on large screens. Pure, so it
// runs in Node: no three.js, no DOM. It is called on every resize, so it never divides by zero or returns a non-finite
// value. Shrinking the ratio on big screens keeps high presets playable; small windows still get the screen's own ratio.

/**
 * The renderer's pixel ratio for a window of `cssW` x `cssH` CSS pixels on a screen of device pixel ratio `dpr`.
 * The ratio is the largest that keeps the window within `budgetMpx` million pixels, never above the screen's own
 * `dpr` and never below 0.5, then multiplied by the dynamic-resolution `scale`.
 */
export function pixelRatioForBudget(cssW: number, cssH: number, dpr: number, budgetMpx: number, scale: number): number {
  const ratioFromBudget = Math.sqrt((budgetMpx * 1e6) / Math.max(1, cssW * cssH));
  return Math.max(0.5, Math.min(dpr, ratioFromBudget)) * scale;
}
