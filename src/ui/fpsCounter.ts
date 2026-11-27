// Show frame rate: a small counter in the corner, of the frames the game draws. It runs its own animation-frame loop
// only while it is shown, reads the renderer's frame count, and changes its text at most twice a second. Nothing in
// its loop allocates (design §7.6). FpsWindow, the arithmetic, is pure and tested in Node.

/** How long each reading is taken over. */
export const FPS_WINDOW_MS = 500;

export const fpsText = (fps: number): string => `${fps} fps`;

/** Frames per second over windows of FPS_WINDOW_MS or more. Allocates nothing. */
export class FpsWindow {
  /** When the window began (ms); -1 before the first look. */
  private from = -1;
  private fromFrames = 0;

  /**
   * A look at `now` (ms) with `frames` drawn so far: the frame rate over the window just ended, whole, once it has run
   * FPS_WINDOW_MS, and a new window begins; null before then.
   */
  sample(now: number, frames: number): number | null {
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

  /** The next look starts a fresh window, so time spent hidden is not counted. */
  reset(): void {
    this.from = -1;
  }
}

export class FpsCounter {
  private readonly root: HTMLElement;
  private readonly win: Window;
  private readonly reading = new FpsWindow();
  private raf = 0;
  /** The reading on screen; -1 for none yet. */
  private shown = -1;

  /** `frames`: how many frames the game has drawn so far (the renderer's count). */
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
