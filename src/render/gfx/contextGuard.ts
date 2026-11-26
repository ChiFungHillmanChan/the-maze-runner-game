// Watches a canvas for a lost graphics context. Needs only an EventTarget, so it runs (and is tested) in Node.

/**
 * On `webglcontextlost`: stops the browser's default (which would make the loss final), calls `h.lost()` and starts a
 * timer. On `webglcontextrestored`: stops the timer and calls `h.restored()`. If `giveUpMs` pass first: calls
 * `h.gaveUp()`, once. A second loss while already lost (until a restore) starts no second timer and calls `lost()` no second time; a restore
 * after the guard gave up still calls `restored()`.
 * Returns a function that removes both listeners and stops the timer.
 */
export function guardContext(
  canvas: EventTarget,
  h: { lost(): void; restored(): void; gaveUp(): void },
  giveUpMs = 5000,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let isLost = false;
  const clear = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const onLost = (e: Event): void => {
    e.preventDefault();
    if (isLost) return;
    isLost = true;
    h.lost();
    timer = setTimeout(() => {
      timer = null;
      h.gaveUp();
    }, giveUpMs);
  };
  const onRestored = (): void => {
    isLost = false;
    clear();
    h.restored();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  return () => {
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
    clear();
  };
}
