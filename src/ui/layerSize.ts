// A screen layer's size (CSS px) without a layout read each frame (perf, 2026-12-17). The name tags, the Husk plates and
// Remy's tag each read their layer's clientWidth and clientHeight every drawn frame, after the HUD's writes of the same
// frame, so each read could force a style and layout pass. Here the size is read once, then kept up to date by a
// ResizeObserver, whose callback runs after layout, when the read is free. Where there is no ResizeObserver (a test's
// plain DOM) the layer is read each time, as before.

interface Size {
  w: number;
  h: number;
}

const kept = new WeakMap<Element, Size>();

/** `el`'s clientWidth and clientHeight as they stand: kept between frames, refreshed by a ResizeObserver. */
export function layerSize(el: HTMLElement): Readonly<Size> {
  const have = kept.get(el);
  if (have) return have;
  const size = { w: el.clientWidth, h: el.clientHeight };
  const Observer = el.ownerDocument?.defaultView?.ResizeObserver;
  if (typeof Observer !== 'function') return size; // no observer: read each time
  new Observer(() => {
    size.w = el.clientWidth;
    size.h = el.clientHeight;
  }).observe(el);
  kept.set(el, size);
  return size;
}
