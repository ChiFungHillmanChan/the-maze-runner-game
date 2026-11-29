// The late people kit (dev server only: render/kitLoad reads it behind import.meta.env.DEV): ?latekit=<ms> holds the
// decoded kit back that long before loadKit resolves, so a run started at once (New Game or Continue on the title) is
// built without it and gets it in play, as a slow connection would (C8). Then walk to people: their first frame is the
// late kit's (gfx/finish, afterInPlay). Not with ?shots=1 or ?bench=1, which wait for the kit before their run. Pure,
// so Node tests it (tests/dev/lateKit.test.ts).

/** How long ?latekit alone holds the kit back (ms). */
export const LATE_KIT_MS = 3000;

/** How long the page asked the kit held back (ms): ?latekit=<ms>, ?latekit alone LATE_KIT_MS; null without it, or not a time. */
export function lateKitMs(search: string): number | null {
  const v = new URLSearchParams(search).get('latekit');
  if (v === null) return null;
  const ms = v === '' ? LATE_KIT_MS : Number(v);
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}
