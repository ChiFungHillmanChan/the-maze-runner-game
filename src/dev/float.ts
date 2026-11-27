// The half-float override (dev server only: main.ts reads it behind import.meta.env.DEV): ?float=0 makes the renderer
// report no half-float render targets, as a weak device does, so the direct-only path and the Graphics menu's greyed rows
// can be shot and tried on a machine that has them. Pure, so Node tests it (tests/dev/float.test.ts).

/** The page asked for ?float=0. */
export function floatOffRequested(search: string): boolean {
  return new URLSearchParams(search).get('float') === '0';
}
