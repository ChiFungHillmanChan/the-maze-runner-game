// Full screen and a landscape lock, where the browser allows them: Android and iPad do; iPhone Safari has neither, and
// there the rotate card (rotateGate.ts) does the asking.

/** screen.orientation.lock is missing from some browsers and from TypeScript's DOM types. */
type Lockable = { lock?: (orientation: 'landscape') => Promise<void> | void };

/**
 * Asks for full screen, then for the screen to stay sideways. Call it inside a tap's handler: full screen needs the
 * gesture, so the request goes out before anything awaits. Each is skipped where the browser lacks it, and a refusal
 * is shrugged off: it never throws or rejects.
 */
export async function goFullscreenLandscape(doc: Document): Promise<void> {
  const root = doc.documentElement;
  try {
    if (!doc.fullscreenElement && typeof root.requestFullscreen === 'function') await root.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    // Refused, or not from a gesture: the game plays in the page.
  }
  try {
    const orientation = doc.defaultView?.screen?.orientation as Lockable | undefined;
    if (typeof orientation?.lock === 'function') await orientation.lock('landscape');
  } catch {
    // No lock outside full screen, or none on this device: the rotate card covers it.
  }
}
