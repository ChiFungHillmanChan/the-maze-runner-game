// Show frame rate: a small counter in the corner, of the frames of play (R22q): the frames GraphicsController.frame saw
// with time passing, so a pause, whose held view redraws four times a second, is never read as 4 fps. It runs its own
// animation-frame loop only while it is shown, and changes its text at most twice a second. Nothing in its loop
// allocates (design §7.6). FpsWindow, the arithmetic, is pure and tested in Node.

/** How long each reading is taken over, at least. */
export const FPS_WINDOW_MS = 500;
/** No frame of play for this long is no play (a pause): the window waits for the next frame, and the reading stays. */
const NO_PLAY_MS = FPS_WINDOW_MS;

export const fpsText = (fps: number): string => `${fps} fps`;

/**
 * Frames of play per second, over windows of FPS_WINDOW_MS or more. A window runs from one look that saw a new frame
 * to another, so it holds only time that frames were drawn in: one with no frame of play for NO_PLAY_MS ends unread,
 * the reading on screen stays (a pause shows the last play rate), and the next window starts at the next frame (the
 * resume does not average the pause in). Before any play, no reading. Allocates nothing.
 */
export class FpsWindow {
  /** The look where the window began, at a new frame (ms); -1 while waiting for one (the first look, a pause). */
  private from = -1;
  private fromFrames = 0;
  /** The count at the last look, and when it last went up; -1 before the first look. */
  private seen = -1;
  private seenAt = 0;

  /** A look at `now` (ms) with `frames` of play so far: the rate over the window just ended, whole; null when none ended. */
  sample(now: number, frames: number): number | null {
    if (this.seen < 0) {
      this.seen = frames;
      this.seenAt = now;
      return null;
    }
    if (frames === this.seen) {
      if (now - this.seenAt >= NO_PLAY_MS) this.from = -1; // a pause: this window is dropped, unread
      return null;
    }
    this.seen = frames;
    this.seenAt = now;
    if (this.from < 0) {
      this.from = now;
      this.fromFrames = frames;
      return null;
    }
    const dt = now - this.from;
    if (dt < FPS_WINDOW_MS) return null;
    const fps = Math.round(((frames - this.fromFrames) * 1000) / dt);
    this.from = now;
    this.fromFrames = frames;
    return fps;
  }

  /** The next look starts afresh, so time spent hidden is not counted. */
  reset(): void {
    this.from = -1;
    this.seen = -1;
  }
}

export class FpsCounter {
  private readonly root: HTMLElement;
  private readonly win: Window;
  private readonly reading = new FpsWindow();
  private raf = 0;
  /** The reading on screen; -1 for none yet. */
  private shown = -1;

  /** `frames`: how many frames of play there have been so far (GraphicsController.framesPlayed). */
  constructor(uiRoot: HTMLElement, private readonly frames: () => number) {
    const doc = uiRoot.ownerDocument;
    this.win = doc.defaultView!;
    this.root = Object.assign(doc.createElement('div'), { className: 'fps-counter' });
    this.root.setAttribute('aria-hidden', 'true');
    this.root.hidden = true;
    uiRoot.append(this.root);
  }

  setVisible(on: boolean): void {
    if (on === (this.raf !== 0)) return;
    this.root.hidden = !on;
    if (!on) {
      this.win.cancelAnimationFrame(this.raf);
      this.raf = 0;
      return;
    }
    this.reading.reset();
    this.shown = -1;
    this.root.textContent = '';
    this.raf = this.win.requestAnimationFrame(this.tick);
  }

  /** A run closed: the reading goes, and the next one is of the next run's play. */
  clear(): void {
    this.reading.reset();
    this.shown = -1;
    this.root.textContent = '';
  }

  dispose(): void {
    this.setVisible(false);
    this.root.remove();
  }

  /** One function for the whole session, so the loop makes no closure per frame. */
  private readonly tick = (now: number): void => {
    this.raf = this.win.requestAnimationFrame(this.tick);
    const fps = this.reading.sample(now, this.frames());
    if (fps === null || fps === this.shown) return;
    this.shown = fps;
    this.root.textContent = fpsText(fps);
  };
}
