// A change of the screen's pixel ratio (M11). Moving the window to a screen of another ratio, or zooming the page, fires
// no 'resize' in some browsers, so the view stays blurry or oversized. A media query for the current ratio stops
// matching when it changes, and fires once; the watch then calls back and re-arms for the new ratio. Pure: it takes the
// window, so it runs in Node, and a window without matchMedia (or one that throws) is simply not watched.

export interface RatioWindow {
  readonly devicePixelRatio: number;
  matchMedia?(query: string): {
    addEventListener(t: 'change', fn: () => void, o: { once: true }): void;
    removeEventListener(t: 'change', fn: () => void): void;
  };
}

const NOOP = (): void => {};

/**
 * Calls `onChange` each time the window's devicePixelRatio changes, until the returned stop is called. `onChange` runs
 * after the watch has read the new ratio, so it sees the new window.devicePixelRatio. Stop does nothing if there is no
 * matchMedia, and is safe to call twice.
 */
export function watchPixelRatio(win: RatioWindow, onChange: () => void): () => void {
  if (typeof win.matchMedia !== 'function') return NOOP;
  let stopped = false;
  let detach = NOOP;

  const arm = (): boolean => {
    try {
      const mq = win.matchMedia!(`(resolution: ${win.devicePixelRatio}dppx)`);
      const handler = (): void => {
        if (stopped) return;
        // The query has fired once and is spent; watch the new ratio first, then tell the caller.
        arm();
        onChange();
      };
      mq.addEventListener('change', handler, { once: true });
      detach = () => {
        try { mq.removeEventListener('change', handler); } catch { /* nothing to remove */ }
      };
      return true;
    } catch {
      // Deliberate: if matchMedia throws on a re-arm, watching ends for the session (onChange still ran for the change
      // that fired); nothing is retried.
      detach = NOOP;
      return false;
    }
  };
  if (!arm()) return NOOP;

  return () => {
    stopped = true;
    detach();
    detach = NOOP;
  };
}
