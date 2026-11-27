// The failure drill (dev server only: main.ts runs it for ?drill=lose-context): 5 s into the first run it makes the
// browser lose the graphics context, and gives it back 2 s later, as a driver reset would, so the lost-context guard can be
// watched working. Pure but for the timers and the context handed in, so Node tests it (tests/dev/drill.test.ts).

/** How long after a run starts drawing the context is taken, and how long after that it is given back. */
export const LOSE_AFTER_MS = 5000;
export const RESTORE_AFTER_MS = 2000;

/** The one drill there is: the page asked for ?drill=lose-context. */
export function drillRequested(search: string): 'lose-context' | null {
  return new URLSearchParams(search).get('drill') === 'lose-context' ? 'lose-context' : null;
}

/** The part of a WebGL context the drill uses. */
export interface LoseContextHost {
  getExtension(name: 'WEBGL_lose_context'): { loseContext(): void; restoreContext(): void } | null;
}

/** Timers, so a test can run the drill without waiting. */
export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
}

/**
 * Loses `gl` after LOSE_AFTER_MS and restores it RESTORE_AFTER_MS after that. Returns false, and schedules nothing, where
 * the browser has no WEBGL_lose_context (the drill cannot run there).
 */
export function loseContextSoon(gl: LoseContextHost, timers: Timers = globalThis): boolean {
  const ext = gl.getExtension('WEBGL_lose_context');
  if (!ext) return false;
  timers.setTimeout(() => {
    console.info('[shiftwall] drill: losing the graphics context');
    ext.loseContext();
    timers.setTimeout(() => {
      console.info('[shiftwall] drill: restoring the graphics context');
      ext.restoreContext();
    }, RESTORE_AFTER_MS);
  }, LOSE_AFTER_MS);
  return true;
}
